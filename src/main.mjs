import { createApp } from "./httpApp.mjs";
import { loadConfig } from "./config.mjs";
import { createPool, closePool } from "./db.mjs";
import { EventBus, NotificationService } from "./notifications.mjs";
import { Store } from "./store.mjs";
import { WebSocketServer } from "ws";
import { GroqSTT } from "./groq-stt.mjs";
import { GeminiLLM } from "./gemini-llm.mjs";
import { GoogleTTS } from "./google-tts.mjs";
import { normalizeTranscript } from "./retell.mjs";

const config = loadConfig();
const pool = createPool(config);
const store = await new Store({ pool }).init();
const eventBus = new EventBus();
const notificationService = new NotificationService({
  store,
  config,
  eventBus,
});

const app = createApp({
  config,
  store,
  notificationService,
  eventBus,
});

// Initialize AI services
const stt = new GroqSTT({
  apiKey: config.sttApiKey,
  model: config.sttModel,
});

const llm = new GeminiLLM({
  apiKey: config.geminiApiKey,
  model: config.geminiModel,
});

const tts = new GoogleTTS({ apiKey: config.geminiApiKey });

// Create HTTP server from Express app
const server = app.listen(config.port, () => {
  console.log(`FixCall inbox listening on ${config.publicBaseUrl}`);
  console.log(`Health check: ${config.publicBaseUrl}/healthz`);
  console.log(`Twilio phone: ${config.twilioPhoneNumber}`);
  console.log(`Voice agent mode: ${config.voiceAgentMode}`);
  if (!config.databaseUrl) {
    console.warn("DATABASE_URL is not set.");
  }
  if (config.finalizeOrphans) {
    notificationService
      .reconcile()
      .catch((error) => console.error("Reconcile failed", error));
  }
  registerTelegramWebhook();
});

// WebSocket server for Twilio Media Streams
const wss = new WebSocketServer({ server, path: "/api/voice/twilio-stream" });

// Store active call sessions
const callSessions = new Map();

wss.on("connection", (websocket, req) => {
  // Extract callSid from URL path: /api/voice/twilio-stream/:callSid
  const pathParts = req.url.split("/");
  const callSid = pathParts[pathParts.length - 1];

  console.log(`WebSocket connected for call ${callSid}`);

  let conversationHistory = [];
  let currentLanguage = config.defaultLanguage || "hy-AM";
  let audioChunks = [];
  let isProcessing = false;
  let callStartTime = Date.now();
  let transcript = [];

  websocket.on("message", (data) => {
    try {
      const message = JSON.parse(data);
      const event = message.event;

      if (event === "connected") {
        console.log(`Media stream connected: ${callSid}`);
      } else if (event === "start") {
        console.log(`Media stream started: ${callSid}`);
        currentLanguage =
          message.start?.custom_parameters?.language ||
          config.defaultLanguage ||
          "hy-AM";
      } else if (event === "media") {
        // Receive mulaw audio from Twilio
        const payload = message.media.payload;
        audioChunks.push(payload);

        // Process every 15 chunks (roughly 1.5 seconds of audio at 8kHz)
        if (audioChunks.length >= 15 && !isProcessing) {
          const chunksToProcess = [...audioChunks];
          audioChunks = [];
          processAudioChunk(chunksToProcess, websocket, callSid);
        }
      } else if (event === "stop") {
        console.log(`Media stream stopped: ${callSid}`);
        // Process any remaining audio
        if (audioChunks.length > 0) {
          const chunksToProcess = [...audioChunks];
          audioChunks = [];
          processAudioChunk(chunksToProcess, websocket, callSid, true);
        }
        // Finalize the call
        finalizeCall(callSid, transcript);
      }
    } catch (error) {
      console.error("WebSocket message error:", error.message);
    }
  });

  websocket.on("close", () => {
    console.log(`WebSocket closed: ${callSid}`);
    callSessions.delete(callSid);
  });

  websocket.on("error", (error) => {
    console.error(`WebSocket error for ${callSid}:`, error.message);
  });

  callSessions.set(callSid, {
    websocket,
    conversationHistory,
    currentLanguage,
    transcript,
  });
});

async function processAudioChunk(chunks, websocket, callSid, isFinal = false) {
  const session = callSessions.get(callSid);
  if (!session || isProcessing) return;

  isProcessing = true;

  try {
    // Convert mulaw base64 chunks to a buffer
    const mulawBuffer = Buffer.from(chunks.join(""), "base64");

    // Skip if audio is too short (less than 0.5 seconds)
    if (mulawBuffer.length < 400) {
      isProcessing = false;
      return;
    }

    // Step 1: STT - Transcribe audio using Groq Whisper
    let callerText = "";
    try {
      callerText = await stt.transcribeAudio({
        audioBuffer: mulawBuffer,
        contentType: "audio/mulaw",
      });
    } catch (sttError) {
      console.error("STT error:", sttError.message);
      isProcessing = false;
      return;
    }

    if (!callerText || callerText.trim().length < 2) {
      isProcessing = false;
      return;
    }

    console.log(`Caller (${callSid}): ${callerText}`);

    // Detect language from transcript
    const detectedLanguage = llm.detectLanguage
      ? llm.detectLanguage(callerText)
      : currentLanguage;
    if (detectedLanguage) {
      currentLanguage = detectedLanguage;
    }

    // Add to transcript
    transcript.push({ role: "user", content: callerText, at: Date.now() });
    session.transcript = transcript;

    // Step 2: LLM - Generate response using Gemini
    const systemPrompt = await llm.generateSystemPrompt({
      companyName: config.companyName,
      language: currentLanguage,
    });

    const agentResponse = await llm.generateResponse({
      systemPrompt,
      conversationHistory: session.conversationHistory,
      language: currentLanguage,
    });

    console.log(`Seda (${callSid}): ${agentResponse}`);

    // Add to conversation history
    session.conversationHistory.push({ role: "user", content: callerText });
    session.conversationHistory.push({ role: "agent", content: agentResponse });

    // Keep history manageable (last 10 turns)
    if (session.conversationHistory.length > 20) {
      session.conversationHistory = session.conversationHistory.slice(-20);
    }

    transcript.push({ role: "agent", content: agentResponse, at: Date.now() });

    // Step 3: TTS - Synthesize response using Google Gemini TTS
    let audioBuffer = null;
    try {
      audioBuffer = await tts.synthesizeText({
        text: agentResponse,
        language: currentLanguage,
      });
    } catch (ttsError) {
      console.error("TTS error:", ttsError.message);
    }

    // Step 4: Send audio back to Twilio via Media Stream
    if (audioBuffer && websocket.readyState === 1) {
      const audioBase64 = audioBuffer.toString("base64");
      // Send in chunks of reasonable size for Twilio
      const chunkSize = 160; // ~20ms of mulaw at 8kHz
      for (let i = 0; i < audioBuffer.length; i += chunkSize) {
        const chunk = audioBuffer.slice(i, i + chunkSize);
        const mediaMessage = {
          event: "media",
          streamSid: callSid,
          media: {
            payload: chunk.toString("base64"),
          },
        };
        websocket.send(JSON.stringify(mediaMessage));
        // Small delay between chunks to simulate real-time streaming
        await new Promise((resolve) => setTimeout(resolve, 20));
      }
    }

    // Send mark to indicate end of response
    if (websocket.readyState === 1) {
      websocket.send(
        JSON.stringify({
          event: "mark",
          streamSid: callSid,
          mark: { name: "response_end" },
        }),
      );
    }
  } catch (error) {
    console.error("Audio processing error:", error.message);
  } finally {
    isProcessing = false;
  }
}

async function finalizeCall(callSid, transcript) {
  const session = callSessions.get(callSid);
  if (!session) return;

  try {
    // Build call object for notification service
    const call = {
      call_id: callSid,
      start_timestamp: new Date(callStartTime).toISOString(),
      end_timestamp: new Date().toISOString(),
      call_analysis: null,
      transcript_object: transcript,
    };

    // Store the call
    await store.upsertCall(call);

    // Finalize the call through notification service (generates notification + Telegram)
    const notification = await notificationService.finalizeCall(call);
    console.log(`Call finalized: ${callSid}`, notification?.summary || "no summary");

    // Send Telegram notification if configured
    if (config.telegramBotToken && config.telegramChatId) {
      console.log(`Telegram notification sent for call ${callSid}`);
    }
  } catch (error) {
    console.error("Call finalization error:", error.message);
  } finally {
    callSessions.delete(callSid);
  }
}

async function registerTelegramWebhook() {
  try {
    if (!config.telegramBotToken) return;
    if (!config.publicBaseUrl || !config.publicBaseUrl.startsWith("https://")) return;
    const url = `${config.publicBaseUrl.replace(/\/+$/, "")}/api/telegram/webhook`;
    const body = { url };
    if (config.telegramWebhookSecret) {
      body.secret_token = config.telegramWebhookSecret;
    }
    const response = await fetch(
      `https://api.telegram.org/bot${config.telegramBotToken}/setWebhook`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(10000),
      },
    );
    const data = await response.json().catch(() => null);
    if (data?.ok) {
      console.log("Telegram webhook registered");
    } else if (data) {
      console.warn(`Telegram webhook registration failed: ${data.description || "unknown"}`);
    }
  } catch (error) {
    console.warn("Telegram webhook registration error:", error.message);
  }
}

function shutdown(signal) {
  console.log(`${signal} received, shutting down`);
  eventBus.close();
  wss.close();
  server.close(() => {
    closePool(pool).finally(() => process.exit(0));
  });
  setTimeout(() => process.exit(1), 8000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

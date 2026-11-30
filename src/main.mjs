import { createApp } from "./httpApp.mjs";
import { loadConfig } from "./config.mjs";
import { createPool, closePool } from "./db.mjs";
import { EventBus, NotificationService } from "./notifications.mjs";
import { Store } from "./store.mjs";
import { WebSocketServer } from "ws";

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

// Create HTTP server from Express app
const server = app.listen(config.port, () => {
  console.log(`FixCall inbox listening on ${config.publicBaseUrl}`);
  console.log(`Health check: ${config.publicBaseUrl}/healthz`);
  if (!config.retellAgentId) {
    console.warn("RETELL_AGENT_ID is not set; browser calls are disabled.");
  }
  if (!config.twilioAccountSid || !config.twilioAuthToken) {
    console.warn("Twilio credentials not set; Twilio calls are disabled.");
  }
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

  websocket.on("message", (data) => {
    try {
      const message = JSON.parse(data);
      const event = message.event;

      if (event === "connected") {
        console.log(`Media stream connected: ${callSid}`);
      } else if (event === "start") {
        console.log(`Media stream started: ${callSid}`);
        currentLanguage = message.start?.custom_parameters?.language || config.defaultLanguage || "hy-AM";
      } else if (event === "media") {
        // Receive mulaw audio from Twilio
        const payload = message.media.payload;
        audioChunks.push(payload);

        // Process every 10 chunks (roughly 1 second of audio at 8kHz)
        if (audioChunks.length >= 10) {
          processAudioChunk(audioChunks, websocket, callSid);
          audioChunks = [];
        }
      } else if (event === "stop") {
        console.log(`Media stream stopped: ${callSid}`);
        // Process any remaining audio
        if (audioChunks.length > 0) {
          processAudioChunk(audioChunks, websocket, callSid);
        }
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

  callSessions.set(callSid, { websocket, conversationHistory, currentLanguage });
});

async function processAudioChunk(chunks, websocket, callSid) {
  try {
    // Convert mulaw base64 chunks to a buffer
    const mulawBuffer = Buffer.from(chunks.join(""), "base64");

    // For now, we'll send a placeholder response
    // In a full implementation, we'd send this to Groq STT, then Gemini, then TTS
    const session = callSessions.get(callSid);
    if (!session) return;

    // Send a simple text response back via Twilio Media Stream
    const responseText = "I received your message. How can I help you?";
    const responseAudio = await synthesizeText(responseText, currentLanguage);

    if (responseAudio) {
      const audioBase64 = responseAudio.toString("base64");
      // Send audio back to Twilio via Media Stream
      const mediaMessage = {
        event: "media",
        streamSid: callSid,
        media: {
          payload: audioBase64,
        },
      };
      if (websocket.readyState === 1) {
        websocket.send(JSON.stringify(mediaMessage));
      }
    }
  } catch (error) {
    console.error("Audio processing error:", error.message);
  }
}

async function synthesizeText(text, language) {
  try {
    // Use Google Gemini TTS
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash-tts:generateContent?key=${config.geminiApiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts: [{ text }] }],
          generationConfig: {
            responseModalities: ["AUDIO"],
          },
        }),
        signal: AbortSignal.timeout(15000),
      },
    );

    if (!response.ok) {
      const text = await response.text();
      console.error("TTS error:", text);
      return null;
    }

    const data = await response.json();
    const candidate = data.candidates?.[0];
    if (!candidate || !candidate.content?.parts?.[0]?.inlineData?.data) {
      return null;
    }

    return Buffer.from(candidate.content.parts[0].inlineData.data, "base64");
  } catch (error) {
    console.error("TTS error:", error.message);
    return null;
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

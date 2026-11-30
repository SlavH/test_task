import { GeminiLLM } from "./gemini-llm.mjs";
import { GroqSTT } from "./groq-stt.mjs";
import { GoogleTTS } from "./google-tts.mjs";

const VOICE_PROVIDER = process.env.TTS_PROVIDER || "elevenlabs";

export class VoiceAgent {
  constructor({ config, store, notificationService } = {}) {
    this.config = config;
    this.store = store;
    this.notificationService = notificationService;

    this.llm = new GeminiLLM({
      apiKey: config.geminiApiKey,
      model: config.geminiModel,
    });

    this.stt = new GroqSTT({
      apiKey: config.sttApiKey,
      model: config.sttModel,
    });

    // TTS provider selection
    this.tts = null;
    this.ttsProvider = config.ttsProvider || "elevenlabs";

    if (this.ttsProvider === "google") {
      this.tts = new GoogleTTS({ apiKey: config.geminiApiKey });
    } else if (this.ttsProvider === "elevenlabs") {
      // ElevenLabs TTS - lazy loaded when needed
      this.elevenlabsApiKey = config.elevenlabsApiKey;
      this.elevenlabsVoiceId = config.elevenlabsVoiceId || "11labs-Adrian";
      this.elevenlabsModel = config.elevenlabsModel || "eleven_v3";
    }

    this.language = config.defaultLanguage || "hy-AM";
    this.companyName = config.companyName || "FixCall Appliance Repair";
  }

  async processTurn({ callerTranscript, conversationHistory, language }) {
    // 1. Generate response using Gemini
    const systemPrompt = await this.llm.generateSystemPrompt({
      companyName: this.companyName,
      language: language || this.language,
    });

    const agentResponse = await this.llm.generateResponse({
      systemPrompt,
      conversationHistory,
      language: language || this.language,
    });

    // 2. Synthesize speech using TTS
    let audioBuffer = null;
    try {
      if (this.ttsProvider === "google" && this.tts) {
        audioBuffer = await this.tts.synthesizeText({
          text: agentResponse,
          language: language || this.language,
        });
      } else if (this.ttsProvider === "elevenlabs" && this.elevenlabsApiKey) {
        audioBuffer = await this.synthesizeElevenLabs({
          text: agentResponse,
          language: language || this.language,
        });
      }
    } catch (ttsError) {
      console.error("TTS error:", ttsError.message);
    }

    return {
      text: agentResponse,
      audio: audioBuffer,
      language: language || this.language,
    };
  }

  async synthesizeElevenLabs({ text, language }) {
    if (!this.elevenlabsApiKey) {
      throw new Error("ELEVENLABS_API_KEY is required for ElevenLabs TTS");
    }

    const modelMap = {
      "hy-AM": "eleven_v3",
      "ru-RU": "eleven_v3",
      "en-US": "eleven_v3",
    };

    const response = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${this.elevenlabsVoiceId}`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "xi-api-key": this.elevenlabsApiKey,
        },
        body: JSON.stringify({
          text,
          model_id: this.elevenlabsModel || modelMap[language] || "eleven_v3",
          voice_settings: {
            stability: 0.5,
            similarity_boost: 0.75,
          },
        }),
        signal: AbortSignal.timeout(15000),
      },
    );

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`ElevenLabs TTS error (${response.status}): ${text}`);
    }

    return Buffer.from(await response.arrayBuffer());
  }

  async detectLanguage(text) {
    // Simple language detection based on script
    const hasArmenian = /[\u0530-\u058F]/.test(text);
    const hasCyrillic = /[\u0400-\u04FF]/.test(text);

    if (hasArmenian) return "hy-AM";
    if (hasCyrillic) return "ru-RU";
    return "en-US";
  }
}

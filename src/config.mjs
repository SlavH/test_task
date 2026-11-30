import "dotenv/config";
import path from "node:path";

function bool(value, fallback = false) {
  if (value === undefined || value === null || value === "") return fallback;
  return ["1", "true", "yes", "on"].includes(String(value).toLowerCase());
}

function number(value, fallback) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function loadConfig(env = process.env) {
  const port = number(env.PORT, 3000);
  const publicBaseUrl = String(
    env.PUBLIC_BASE_URL ||
      env.RENDER_EXTERNAL_URL ||
      `http://localhost:${port}`,
  ).replace(/\/+$/, "");

  return {
    port,
    publicBaseUrl,
    databaseUrl:
      env.DATABASE_URL ||
      env.POSTGRES_PRISMA_URL ||
      env.POSTGRES_URL ||
      "",
    migrationDatabaseUrl:
      env.MIGRATION_DATABASE_URL ||
      env.POSTGRES_URL_NON_POOLING ||
      env.POSTGRES_URL ||
      env.DATABASE_URL ||
      env.POSTGRES_PRISMA_URL ||
      "",
    companyName: env.COMPANY_NAME || "AI Calling Agency",
    timezone: env.TIMEZONE || "America/Los_Angeles",
    dashboardTitle: env.DASHBOARD_TITLE || "FixCall Inbox",
    dashboardUser: env.DASHBOARD_USER || "admin",
    dashboardPassword: env.DASHBOARD_PASSWORD || "",
    adminSessionSecret:
      env.ADMIN_SESSION_SECRET ||
      env.DASHBOARD_PASSWORD ||
      "fixcall-local-session-secret",
    dataDir: path.resolve(env.DATA_DIR || "./data"),
    retellApiKey: env.RETELL_API_KEY || "",
    retellAgentId: env.RETELL_AGENT_ID || "",
    retellPhoneNumber: env.RETELL_PHONE_NUMBER || "",
    retellApiBase: (env.RETELL_API_BASE || "https://api.retellai.com").replace(
      /\/+$/,
      "",
    ),
    telegramBotToken: env.TELEGRAM_BOT_TOKEN || "",
    telegramChatId: env.TELEGRAM_CHAT_ID || "",
    telegramChatIds: (() => {
      const raw = env.TELEGRAM_CHAT_ID || "";
      if (!raw) return [];
      return String(raw)
        .split(/[\s,;]+/)
        .map((id) => id.trim())
        .filter(Boolean);
    })(),
    allowUnsignedRetell: bool(env.ALLOW_UNSIGNED_RETELL),
    webCallRateLimit: number(env.WEB_CALL_RATE_LIMIT, 5),
    finalizeOrphans: bool(env.FINALIZE_ORPHANS, true),
    maxWebCallNameLength: 80,
    telegramWebhookSecret: env.TELEGRAM_WEBHOOK_SECRET || "",
    // Twilio (replaces Retell phone number)
    twilioAccountSid: env.TWILIO_ACCOUNT_SID || "",
    twilioAuthToken: env.TWILIO_AUTH_TOKEN || "",
    twilioPhoneNumber: env.TWILIO_PHONE_NUMBER || "",
    // Gemini LLM (replaces Retell LLM)
    geminiApiKey: env.GEMINI_API_KEY || "",
    geminiModel: env.GEMINI_MODEL || "gemini-3.8-flash",
    // STT (Groq Whisper)
    sttApiKey: env.STT_API_KEY || "",
    sttModel: env.STT_MODEL || "whisper-large-v3-turbo",
    sttApiUrl: env.STT_API_URL || "https://api.groq.com/openai/v1",
    // TTS
    ttsProvider: env.TTS_PROVIDER || "elevenlabs",
    elevenlabsApiKey: env.ELEVENLABS_API_KEY || "",
    elevenlabsVoiceId: env.ELEVENLABS_VOICE_ID || "11labs-Adrian",
    elevenlabsModel: env.ELEVENLABS_MODEL || "eleven_v3",
    // Voice agent mode
    voiceAgentMode: env.VOICE_AGENT_MODE || "retell",
    // Default language
    defaultLanguage: env.DEFAULT_LANGUAGE || "hy-AM",
  };
}

export function safeConfigSummary(config) {
  return {
    companyName: config.companyName,
    timezone: config.timezone,
    agentConfigured: Boolean(config.retellApiKey && config.retellAgentId),
    telegramConfigured: Boolean(
      config.telegramBotToken && config.telegramChatId,
    ),
  };
}

const GOOGLE_TTS_API_BASE = "https://generativelanguage.googleapis.com/v1beta";

// Voice mapping by language for Gemini TTS models
const TTS_MODEL_MAP = {
  "hy-AM": "gemini-3.8-flash-tts",
  "ru-RU": "gemini-3.8-flash-tts",
  "en-US": "gemini-3.8-flash-tts",
};

export class GoogleTTS {
  constructor({ apiKey, model } = {}) {
    this.apiKey = apiKey || process.env.GEMINI_API_KEY;
    this.model = model || process.env.GEMINI_TTS_MODEL || "gemini-3.8-flash-tts";
    if (!this.apiKey) {
      throw new Error("API key is required for Google TTS");
    }
  }

  async synthesizeText({ text, language = "hy-AM" }) {
    const modelName = TTS_MODEL_MAP[language] || this.model;

    const response = await fetch(
      `${GOOGLE_TTS_API_BASE}/models/${modelName}:generateContent?key=${this.apiKey}`,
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

    const responseText = await response.text();
    if (!response.ok) {
      throw new Error(`Google TTS error (${response.status}): ${responseText}`);
    }

    const data = JSON.parse(responseText);
    const candidate = data.candidates?.[0];
    if (!candidate || !candidate.content?.parts?.[0]) {
      throw new Error("Google TTS returned no response content");
    }

    const part = candidate.content.parts[0];
    if (!part.inlineData || !part.inlineData.data) {
      throw new Error("Google TTS returned no audio data");
    }

    return Buffer.from(part.inlineData.data, "base64");
  }

  async getAvailableVoices({ languageCode } = {}) {
    const url = languageCode
      ? `${GOOGLE_TTS_API_BASE}/voices?key=${this.apiKey}&languageCode=${languageCode}`
      : `${GOOGLE_TTS_API_BASE}/voices?key=${this.apiKey}`;

    const response = await fetch(url, {
      signal: AbortSignal.timeout(15000),
    });

    if (!response.ok) {
      const text = await response.text();
      throw new Error(`Google TTS list voices error (${response.status}): ${text}`);
    }

    return response.json();
  }
}

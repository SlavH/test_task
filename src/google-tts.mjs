const GOOGLE_TTS_API_BASE = "https://texttospeech.googleapis.com/v1";

// Voice mapping by language for Google Cloud TTS
const VOICE_MAP = {
  "hy-AM": { languageCode: "hy-AM", name: "hy-AM-Wavenet-A", ssmlGender: "FEMALE" },
  "ru-RU": { languageCode: "ru-RU", name: "ru-RU-Wavenet-C", ssmlGender: "FEMALE" },
  "en-US": { languageCode: "en-US", name: "en-US-Wavenet-F", ssmlGender: "FEMALE" },
};

export class GoogleTTS {
  constructor({ apiKey } = {}) {
    this.apiKey = apiKey || process.env.GEMINI_API_KEY;
    if (!this.apiKey) {
      throw new Error("API key is required for Google TTS");
    }
  }

  async synthesizeText({ text, language = "hy-AM" }) {
    const voiceConfig = VOICE_MAP[language] || VOICE_MAP["hy-AM"];

    const response = await fetch(
      `${GOOGLE_TTS_API_BASE}/text:synthesize?key=${this.apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: { text },
          voice: voiceConfig,
          audioConfig: {
            audioEncoding: "MP3",
            speakingRate: 1.0,
            pitch: 0,
            volumeGainDb: 0,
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
    if (!data.audioContent) {
      throw new Error("Google TTS returned no audio content");
    }

    return Buffer.from(data.audioContent, "base64");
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

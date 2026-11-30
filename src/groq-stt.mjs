const GROQ_API_BASE = "https://api.groq.com/openai/v1";

export class GroqSTT {
  constructor({ apiKey, model } = {}) {
    this.apiKey = apiKey || process.env.STT_API_KEY;
    this.model = model || process.env.STT_MODEL || "whisper-large-v3-turbo";
    if (!this.apiKey) {
      throw new Error("STT_API_KEY is required for Groq STT");
    }
  }

  async transcribeAudio({ audioBuffer, contentType = "audio/wav" }) {
    const formData = new FormData();
    const blob = new Blob([audioBuffer], { type: contentType });
    formData.append("file", blob, "audio." + contentType.split("/")[1]);
    formData.append("model", this.model);
    formData.append("language", "hy"); // Armenian

    const response = await fetch(`${GROQ_API_BASE}/audio/transcriptions`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${this.apiKey}`,
      },
      body: formData,
      signal: AbortSignal.timeout(30000),
    });

    const responseText = await response.text();
    if (!response.ok) {
      throw new Error(`Groq STT error (${response.status}): ${responseText}`);
    }

    const data = JSON.parse(responseText);
    return data.text || "";
  }
}

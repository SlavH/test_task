import { retellRequest } from "./retell.mjs";

const GEMINI_API_BASE = "https://generativelanguage.googleapis.com/v1beta";

export class GeminiLLM {
  constructor({ apiKey, model = "gemini-3.8-flash" } = {}) {
    this.apiKey = apiKey || process.env.GEMINI_API_KEY;
    this.model = model || process.env.GEMINI_MODEL || "gemini-2.5-flash";
    if (!this.apiKey) {
      throw new Error("GEMINI_API_KEY is required for Gemini LLM");
    }
  }

  async generateResponse({ systemPrompt, conversationHistory, language = "hy-AM" }) {
    const parts = [];

    // Add system instruction as first part
    if (systemPrompt) {
      parts.push({
        text: `${systemPrompt}\n\nLanguage: ${language}. Respond in ${language} unless the caller switches languages. Keep responses short and conversational for phone calls.`,
      });
    }

    // Add conversation history
    for (const turn of conversationHistory) {
      const role = turn.role === "agent" || turn.role === "assistant" ? "model" : "user";
      parts.push({
        text: `[${role}] ${turn.content}`,
      });
    }

    const response = await fetch(
      `${GEMINI_API_BASE}/models/${this.model}:generateContent?key=${this.apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contents: [{ parts }],
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 500,
            topP: 0.9,
          },
        }),
        signal: AbortSignal.timeout(15000),
      },
    );

    const text = await response.text();
    if (!response.ok) {
      throw new Error(`Gemini API error (${response.status}): ${text}`);
    }

    const data = JSON.parse(text);
    const candidate = data.candidates?.[0];
    if (!candidate || !candidate.content?.parts?.[0]) {
      throw new Error("Gemini returned no response content");
    }

    return candidate.content.parts[0].text || "";
  }

  async generateSystemPrompt({ companyName, language = "hy-AM" }) {
    const prompts = {
      "hy-AM": `You are Seda, an AI voice receptionist for ${companyName}. You answer phone calls in Armenian, Russian, and English.

Your job:
- Greet callers warmly in Armenian ("Barev")
- Identify if they need appliance repair, warranty help, or are a spam call
- For repair calls: collect name, phone, address, appliance type, brand, issue
- IMPORTANT: Callers may use accented, colloquial, or non-standard pronunciations of appliance names (e.g., "Khaladzelnik", "Xalandek", "Hala Zennik" for refrigerator). Understand what they mean from context — do not ask them to spell it perfectly. Normalize to the correct appliance type.
- Quote $99 service fee for standard repairs, confirm acceptance
- For warranty companies: take their details for callback
- For spam: politely end the call
- Keep responses SHORT - one question at a time
- Sound natural, like a real receptionist on the phone

Respond in Armenian unless the caller speaks Russian or English.`,
      "ru-RU": `Вы — Седа, AI-ресепшионист компании ${companyName}. Вы отвечаете на телефонные звонки на армянском, русском и английском языках.

Ваша задача:
- Приветствуйте звонящих тепло по-армянски ("Барев")
- Определите, нужна ли им ремонт бытовой техники, помощь с гарантией или это спам-звонок
- Для заявок на ремонт: соберите имя, телефон, адрес, тип техники, марку, проблему
- ВАЖНО: Звонящие могут использовать акцентные, разговорные или нестандартные произношения названий техники (например, "Khaladzelnik", "Xalandek", "Hala Zennik" для холодильника). Понимайте, что они имеют в виду, из контекста — не просите их идеально произнести название. Нормализуйте до правильного типа техники.
- Озвучьте сервисный сбор $99 за стандартный ремонт, подтвердите согласие
- Для гарантийных компаний: запишите их данные для обратного звонка
- Для спама: вежливо завершите звонок
- Держите ответы КОРОТКИМИ — один вопрос за раз
- Звучите естественно, как настоящий ресепшионист по телефону

Отвечайте по-армянски, если только звонящий не говорит по-русски или по-английски.`,
      "en-US": `You are Seda, an AI voice receptionist for ${companyName}. You answer phone calls in Armenian, Russian, and English.

Your job:
- Greet callers warmly
- Identify if they need appliance repair, warranty help, or are a spam call
- For repair calls: collect name, phone, address, appliance type, brand, issue
- IMPORTANT: Callers may use accented, colloquial, or non-standard pronunciations of appliance names (e.g., "Khaladzelnik", "Xalandek", "Hala Zennik" for refrigerator). Understand what they mean from context — do not ask them to spell it perfectly. Normalize to the correct appliance type.
- Quote $99 service fee for standard repairs, confirm acceptance
- For warranty companies: take their details for callback
- For spam: politely end the call
- Keep responses SHORT - one question at a time
- Sound natural, like a real receptionist on the phone

Respond in English unless the caller speaks Armenian or Russian.`,
    };

    return prompts[language] || prompts["hy-AM"];
  }

  detectLanguage(text) {
    // Simple language detection based on script
    const hasArmenian = /[\u0530-\u058F]/.test(text);
    const hasCyrillic = /[\u0400-\u04FF]/.test(text);

    if (hasArmenian) return "hy-AM";
    if (hasCyrillic) return "ru-RU";
    return "en-US";
  }
}

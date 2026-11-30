import { GeminiLLM } from "./gemini-llm.mjs";

/**
 * Gemini-enhanced call processor for Option A architecture.
 * Keeps Retell for telephony (STT/TTS/audio), uses Gemini for
 * post-call analysis and enhanced summaries.
 */
export class GeminiCallProcessor {
  constructor({ config, store, notificationService } = {}) {
    this.config = config;
    this.store = store;
    this.notificationService = notificationService;
    this.llm = new GeminiLLM({
      apiKey: config.geminiApiKey,
      model: config.geminiModel,
    });
  }

  /**
   * Process a completed call with Gemini for enhanced analysis.
   * Called when Retell sends call_ended webhook.
   */
  async processCompletedCall({ call, transcript, language = "hy-AM" }) {
    if (!call?.call_id) return null;

    // Build conversation context for Gemini
    const conversationText = transcript
      .map((t) => `${t.role === "agent" ? "Agent" : "Caller"}: ${t.content}`)
      .join("\n");

    // Generate enhanced analysis with Gemini
    const analysisPrompt = `
You are an expert call center analyst. Analyze the following phone call transcript in ${language}.

IMPORTANT: Callers may use accented, non-standard, or colloquial pronunciations of appliance names — especially Armenian speakers who may say things like "Khaladzelnik", "Xalandek", "Hala Zennik", or other phonetic variations for common appliances like refrigerator, washing machine, oven, etc. You must understand these accented pronunciations and normalize them to the correct standard appliance type (e.g., "refrigerator", "washing machine"). Do not require exact spelling — understand the intent from context.

Transcript:
${conversationText}

Provide analysis in JSON format with these fields:
- call_type: "standard" | "warranty" | "warranty_company" | "spam" | "other"
- caller_mood: "positive" | "neutral" | "negative" | "frustrated"
- outcome: "booked" | "message_taken" | "declined_fee" | "no_booking" | "spam"
- appliance_type: normalized standard appliance name (e.g., "refrigerator", "washing machine", "oven", "dishwasher") — recognize accented pronunciations
- brand_mentioned: string | null — recognize brand names even if mispronounced
- key_points: array of 3-5 brief bullet points
- action_items: array of follow-up actions needed
- summary_armenian: 2-3 sentence summary in Armenian
- summary_english: 2-3 sentence summary in English
- fee_mentioned: boolean
- fee_accepted: boolean | null
- warranty_mentioned: boolean
`;

    let geminiAnalysis = null;
    try {
      const response = await this.llm.generateResponse({
        systemPrompt: analysisPrompt,
        conversationHistory: [],
        language,
      });
      // Try to parse JSON from response
      try {
        geminiAnalysis = JSON.parse(response);
      } catch {
        // If not pure JSON, extract it from the text
        const jsonMatch = response.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
          geminiAnalysis = JSON.parse(jsonMatch[0]);
        } else {
          geminiAnalysis = { rawResponse: response };
        }
      }
    } catch (error) {
      console.error("Gemini analysis error:", error.message);
      geminiAnalysis = { error: error.message };
    }

    // Store Gemini analysis alongside Retell's analysis
    const existingCall = await this.store.getCall(call.call_id);
    if (existingCall) {
      await this.store.upsertCall({
        ...existingCall,
        gemini_analysis: geminiAnalysis,
        gemini_analyzed_at: new Date().toISOString(),
      });
    }

    // Update notification with Gemini summary if available
    const notification = await this.store.getNotification(call.call_id);
    if (notification && geminiAnalysis && !geminiAnalysis.error) {
      const enhancedSummary = geminiAnalysis.summary_armenian
        ? geminiAnalysis.summary_armenian
        : notification.summary;
      await this.store.saveNotification({
        ...notification,
        summary: enhancedSummary,
        gemini_analysis: geminiAnalysis,
      });
    }

    return geminiAnalysis;
  }

  /**
   * Generate a Gemini-powered response for custom tool calls.
   * Used when Retell's LLM invokes a custom tool and we want
   * Gemini to generate the actual response text.
   */
  async generateToolResponse({ toolName, toolArgs, callContext, language = "hy-AM" }) {
    const prompts = {
      "book-service-call": `You are Seda, a receptionist for ${this.config.companyName}. The caller wants to book a service call. Based on the tool arguments and call context, generate a natural, short response in ${language} confirming what was booked or asking for missing information. Keep it under 2 sentences.`,
      "take-warranty-message": `You are Seda, a receptionist for ${this.config.companyName}. A warranty company called. Generate a natural, short response in ${language} acknowledging their message and confirming callback. Keep it under 2 sentences.`,
      "take-message": `You are Seda, a receptionist for ${this.config.companyName}. Generate a natural, short response in ${language} taking a message and confirming callback. Keep it under 2 sentences.`,
    };

    const systemPrompt = prompts[toolName] || prompts["take-message"];

    try {
      return await this.llm.generateResponse({
        systemPrompt,
        conversationHistory: callContext || [],
        language,
      });
    } catch (error) {
      console.error("Gemini tool response error:", error.message);
      return null;
    }
  }
}

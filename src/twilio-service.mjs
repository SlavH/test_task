import { VoiceAgent } from "./voice-agent.mjs";

const TWILIO_API_BASE = "https://api.twilio.com/2010-04-01";

export class TwilioService {
  constructor({ config, store, notificationService } = {}) {
    this.config = config;
    this.store = store;
    this.notificationService = notificationService;
    this.voiceAgent = new VoiceAgent({ config, store, notificationService });
    this.auth = Buffer.from(
      `${config.twilioAccountSid}:${config.twilioAuthToken}`,
    ).toString("base64");
  }

  /**
   * Generate TwiML response for incoming call.
   * Connects the call to a Media Stream WebSocket for real-time audio.
   */
  generateTwiml({ callSid, streamUrl }) {
    return `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Start>
    <Stream url="${streamUrl}" track="both_tracks"/>
  </Start>
  <Say language="hy-AM">
    Barev. FixCall Appliance Repair-ov, Seda em. Zangvum emenq hanrapetutyun.
  </Say>
  <Pause length="30"/>
</Response>`;
  }

  /**
   * Handle incoming call webhook from Twilio.
   * Returns TwiML to connect the call to our Media Stream.
   */
  async handleIncomingCall({ callSid, from, to }) {
    const streamUrl = `wss://${new URL(this.config.publicBaseUrl).host}/api/voice/twilio-stream/${callSid}`;
    return this.generateTwiml({ callSid, streamUrl });
  }

  /**
   * Handle Media Stream WebSocket connection from Twilio.
   * Streams audio between Twilio and our Gemini voice pipeline.
   */
  async handleMediaStream({ websocket, callSid }) {
    let conversationHistory = [];
    let currentLanguage = this.config.defaultLanguage || "hy-AM";
    let audioBuffer = [];

    websocket.on("message", async (data) => {
      const message = JSON.parse(data);
      const event = message.event;

      if (event === "connected") {
        console.log(`Media stream connected for call ${callSid}`);
      } else if (event === "start") {
        console.log(`Media stream started for call ${callSid}`);
      } else if (event === "media") {
        // Receive audio from Twilio (mulaw encoded)
        const payload = message.media.payload;
        audioBuffer.push(payload);

        // Process audio chunks - in a real implementation, we'd buffer
        // and send to STT when we have enough audio
      } else if (event === "stop") {
        console.log(`Media stream stopped for call ${callSid}`);
      }
    });

    websocket.on("close", () => {
      console.log(`Media stream closed for call ${callSid}`);
    });
  }

  /**
   * Make an outbound call using Twilio.
   */
  async makeOutboundCall({ to, from, callSid }) {
    const response = await fetch(
      `${TWILIO_API_BASE}/Accounts/${this.config.twilioAccountSid}/Calls.json`,
      {
        method: "POST",
        headers: {
          Authorization: `Basic ${this.auth}`,
          "Content-Type": "application/x-www-form-urlencoded",
        },
        body: new URLSearchParams({
          To: to,
          From: from,
          Url: `${this.config.publicBaseUrl}/api/voice/twilio-twiml/${callSid}`,
        }),
      },
    );
    return response.json();
  }
}

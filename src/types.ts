// ── Client configuration ──

export interface ClientConfig {
  id: string;
  name: string;
  brand: string;
  personality: string;
  voice: {
    elevenLabsVoiceId: string;
    stability: number;
    similarityBoost: number;
    style: number;
  };
  instagram: {
    accessToken: string;
    accountId: string;
  };
  offers: Offer[];
  audience: string;
  socialProof: string[];
  objectionHandling: Record<string, string>;
  bookingUrl: string;
  rules: {
    maxSentencesPerMessage: number;
    lowercase: boolean;
    useEmojis: boolean;
    maxWordsPerPart: number;
  };
}

export interface Offer {
  name: string;
  price: string;
  duration: string;
  description: string;
  bookingUrl: string;
  spotsPerMonth: number;
  spotsBooked: number;
  sellingPoints: string[];
}

// ── Webhook payload from ManyChat ──

export interface WebhookPayload {
  subscriber_id: string;
  first_name?: string;
  last_name?: string;
  last_input_text?: string;
  ig_scoped_id?: string;
  phone?: string;
  custom_fields?: Record<string, string | number | boolean | null>;
  tags?: string[];
}

// ── Conversation ──

export type MessageHistory = Array<{ role: "user" | "assistant"; content: string }>;

export type MessageCategory = "casual" | "potential" | "hot";

export interface ConversationResult {
  reply: string;
  intent: string;
  shouldShowBookingLink: boolean;
  useVoice: boolean;
}

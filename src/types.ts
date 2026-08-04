// ── Client Playbook ──
// Every field is optional except id, name, and personality.
// The prompt builder skips missing sections. Clients can add whatever they need.

export interface ClientConfig {
  id: string;
  name: string;
  brand: string;
  personality: string;           // free text: how they talk, their vibe, their energy

  audience?: string;             // free text: who they sell to, what problems they have

  // Offers — could be 1 or 10, each with its own context
  offers?: Array<{
    name: string;
    price?: string;
    description: string;
    link?: string;
    spotsAvailable?: string;     // e.g. "3 per month", "limited", "open"
    whenToOffer?: string;        // e.g. "when they're ready to commit", "for budget-conscious leads"
    sellingPoints?: string[];
  }>;

  // Qualification — what to find out before pitching (list of questions or criteria)
  qualification?: string[];      // e.g. ["Can they commit 90 days?", "What's their current revenue?"]

  // Objection handling — key = what they say, value = how to respond
  objections?: Record<string, string>;

  // Social proof — stories, testimonials, results
  socialProof?: string[];

  // Links — send these at the right moments (all optional)
  links?: {
    leadMagnet?: { url: string; description: string };
    vsl?: { url: string; description: string };
    booking?: { url: string; description: string };
    payment?: { url: string; description: string };
    [key: string]: { url: string; description: string } | undefined;  // extensible
  };

  // Custom instructions — anything else the client wants the AI to do or not do
  customInstructions?: string;   // free text, injected directly into prompt

  // Voice cloning
  voice?: {
    elevenLabsVoiceId: string;
    stability: number;
    similarityBoost: number;
    style: number;
  };

  // Instagram API
  instagram?: {
    accessToken: string;
    accountId: string;
  };

  // Trigger keywords — if set, only respond to DMs containing one of these words
  triggerKeywords?: string[];

  // Conversation rules
  rules?: {
    maxSentencesPerMessage?: number;   // default 3
    lowercase?: boolean;               // default true
    useEmojis?: boolean;               // default false
    maxWordsPerPart?: number;          // default 15
  };

  // Hard rules — non-negotiable constraints the AI must never break
  // e.g. ["Minimum budget is $2k — disqualify below that", "No cursing", "Never discount"]
  hardRules?: string[];

  // Smart escalation — when the AI isn't confident, it stops, flags the
  // conversation for a human, and drafts a suggested reply instead of sending.
  escalation?: {
    enabled?: boolean;            // default true
    keywords?: string[];          // extra phrases that always escalate
    priceObjectionLimit?: number; // escalate after N price pushbacks (default 3)
  };

  // Percentage-based distribution — route only a slice of NEW leads to AI.
  // The rest stay human-handled so you can compare performance. Default 100.
  aiDistribution?: {
    percentage?: number;          // 0-100
  };

  // Tag-triggered AI — decide which lead types the AI handles.
  // If aiHandles is set (non-empty), AI only handles conversations carrying one
  // of those tags. Any conversation with a humanHandles tag is always skipped.
  tagRules?: {
    aiHandles?: string[];         // e.g. ["nurture", "time_waster"]
    humanHandles?: string[];      // e.g. ["hot"]
  };
}

// ── Webhook payload ──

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

export interface ConversationResult {
  reply: string;
  intent: string;
  shouldShowBookingLink: boolean;
  useVoice: boolean;
  suggestions: string[];
}

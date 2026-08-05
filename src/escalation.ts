import Anthropic from "@anthropic-ai/sdk";
import { config } from "./config";
import { logger } from "./logger";
import { ClientConfig, MessageHistory } from "./types";
import { updateConvoMeta, listConvoMeta, ConvoMeta } from "./convo-meta";
import { logEvent, supabase } from "./supabase";

const anthropic = new Anthropic({ apiKey: config.anthropic.apiKey });

// ── Smart escalation ──
// The AI knows when to hand off. When confidence drops below the bar, it
// stops, flags the conversation for a human, and drafts exactly what the
// setter could say next — instead of winging it.

export interface EscalationCheck {
  escalate: boolean;
  reason?: string;
}

// Phrases that always require a human — no model call needed.
const HARD_ESCALATION_SIGNALS: Array<{ pattern: RegExp; reason: string }> = [
  { pattern: /\b(talk|speak) to (a |the )?(real |actual )?(human|person|someone real)\b/i, reason: "Lead asked for a real person" },
  { pattern: /\b(refund|money back|chargeback|dispute|charge( was)? wrong)\b/i, reason: "Refund / billing issue" },
  { pattern: /\b(lawyer|legal action|sue|lawsuit|report (you|this)|bbb|ftc)\b/i, reason: "Legal threat" },
  { pattern: /\b(scam(mer)?|fraud|fake|catfish)\b/i, reason: "Lead is calling this a scam" },
  { pattern: /\b(kill myself|suicide|self.harm|end it all|don'?t want to (live|be here))\b/i, reason: "Crisis language — human required immediately" },
  { pattern: /\b(f\*?u?ck (you|off)|piss(ed)? off|leave me (the .*)?alone|stop (messaging|texting) me)\b/i, reason: "Lead is angry" },
];

const PRICE_OBJECTION = /\b(too expensive|can'?t afford|how much|price|cost|cheaper|discount|payment plan|no money|broke)\b/i;

function countPriceObjections(history: MessageHistory): number {
  return history.filter((m) => m.role === "user" && PRICE_OBJECTION.test(m.content)).length;
}

// Assess whether the AI should hand this exchange to a human.
// Cheap tiers first (regex + counters), Haiku only for ambiguous pushback.
export async function assessEscalation(
  client: ClientConfig,
  userMessage: string,
  draftReply: string,
  history: MessageHistory
): Promise<EscalationCheck> {
  const settings = client.escalation || {};
  if (settings.enabled === false) return { escalate: false };

  // Tier 1: hard signals
  for (const signal of HARD_ESCALATION_SIGNALS) {
    if (signal.pattern.test(userMessage)) {
      return { escalate: true, reason: signal.reason };
    }
  }

  // Client-defined always-escalate keywords
  for (const kw of settings.keywords || []) {
    if (userMessage.toLowerCase().includes(kw.toLowerCase())) {
      return { escalate: true, reason: `Keyword "${kw}" hit` };
    }
  }

  // Tier 2: repeated price pushback — lead keeps circling on price
  const priceLimit = settings.priceObjectionLimit ?? 3;
  if (countPriceObjections(history) >= priceLimit && PRICE_OBJECTION.test(userMessage)) {
    return { escalate: true, reason: `Lead pushed back on price ${priceLimit}+ times` };
  }

  // Tier 3: Haiku confidence check — only for long conversations where the
  // lead seems to be pushing back (keeps cost near zero on the happy path)
  const pushback = /\b(but|not sure|don'?t (think|know|believe)|already|why|convince|prove|really\?)\b/i;
  if (history.length >= 8 && pushback.test(userMessage)) {
    try {
      const response = await anthropic.messages.create({
        model: config.anthropic.classifierModel,
        max_tokens: 60,
        system: `You review an AI sales setter's draft reply before it's sent. Decide if the AI is out of its depth and a human setter should take over instead.
Escalate ONLY for: complex negotiation, the lead is clearly frustrated, the draft reply dodges a direct question, or the situation needs judgment the AI can't safely make.
Do NOT escalate for normal objections the playbook covers.
Reply ONLY with JSON: {"escalate":true|false,"reason":"one short line"}`,
        messages: [
          {
            role: "user",
            content: `Lead's last message: "${userMessage}"\n\nAI's draft reply: "${draftReply.replace(/\|\|\|/g, " ")}"`,
          },
        ],
      });
      const raw = response.content[0].type === "text" ? response.content[0].text : "";
      const parsed = JSON.parse(raw);
      if (parsed.escalate === true) {
        return { escalate: true, reason: parsed.reason || "AI confidence low" };
      }
    } catch (err: any) {
      logger.warn("Escalation confidence check failed", { error: err.message });
    }
  }

  return { escalate: false };
}

// Flag the conversation: needs a human, here's why, here's what to say.
export async function escalateConversation(
  clientId: string,
  subscriberId: string,
  reason: string,
  suggestedReply: string
): Promise<void> {
  updateConvoMeta(clientId, subscriberId, {
    needsHuman: true,
    escalationReason: reason,
    suggestedReply,
    escalatedAt: new Date().toISOString(),
  });

  // Pause the AI on this conversation so the human has the floor
  if (supabase) {
    await supabase
      .from("conversations")
      .update({ ai_paused: true, paused_at: new Date().toISOString(), paused_by: "ai_escalation" })
      .eq("client_id", clientId)
      .eq("subscriber_id", subscriberId);
  }

  logger.info("Conversation escalated to human", { clientId, subscriberId, reason });
}

export function resolveEscalation(clientId: string, subscriberId: string): void {
  updateConvoMeta(clientId, subscriberId, {
    needsHuman: false,
    escalationReason: undefined,
    suggestedReply: undefined,
    escalatedAt: undefined,
  });
}

export function listEscalations(clientId: string): ConvoMeta[] {
  return listConvoMeta(clientId).filter((m) => m.needsHuman);
}

// Generate a fresh suggested reply on demand (dashboard copilot).
// `instruction` lets the setter steer the draft ("handle the price objection",
// "be more direct") — Mochi's "prompt a new suggestion" flow.
export async function generateSuggestedReply(
  client: ClientConfig,
  history: MessageHistory,
  instruction?: string
): Promise<string> {
  const recent = history.slice(-10).map((m) => `${m.role === "user" ? "Lead" : "Setter"}: ${m.content}`).join("\n");
  const response = await anthropic.messages.create({
    model: config.anthropic.model,
    max_tokens: 150,
    thinking: { type: "disabled" },
    system: `You are an expert sales setter coach for ${client.name} (${client.brand}). Personality: ${client.personality}
Draft ONE reply the human setter could send next to move this lead forward. Match the personality. Casual DM style. No commas. Lowercase. Max 2 short sentences. Reply with the message text only.`,
    messages: [{
      role: "user",
      content: `Conversation so far:\n${recent}\n\n${instruction ? `The setter wants the reply to do this: ${instruction}\n\n` : ""}What should the setter say next?`,
    }],
  });
  return response.content[0].type === "text" ? response.content[0].text.trim() : "";
}

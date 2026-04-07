import { MessageHistory } from "./types";

export type ConversationPhase = "opening" | "qualifying" | "pitching" | "closing";

// ── Detect conversation phase from history + latest message ──

export function detectPhase(
  history: MessageHistory,
  lastUserMessage: string,
  previousPhase?: ConversationPhase
): ConversationPhase {
  const msgCount = history.length;
  const m = lastUserMessage.toLowerCase();

  // Intent-based acceleration — skip phases if signals are clear
  const closingSignals = /\b(yes|yeah|send it|i'?m in|book|sign me up|let'?s do it|go ahead|ready)\b/i;
  const pricingSignals = /\b(how much|price|cost|expensive|afford|investment|money|pay)\b/i;
  const offerSignals = /\b(program|offer|coaching|course|help me|work with you|what do you do|services)\b/i;
  const buyingSignals = /\b(1.on.1|one.on.one|private|personal|custom|tailored|specific|instead of|rather than|what.s included|what do I get|sign up|join|enroll|start|worth it)\b/i;

  // If they're saying "send it" or "I'm in" — they're closing
  if (closingSignals.test(m) && msgCount >= 4) return "closing";

  // If they ask about price or show buying intent — jump to pitching
  if (pricingSignals.test(m) && msgCount >= 2) return "pitching";
  if (buyingSignals.test(m) && msgCount >= 4) return "pitching";

  // If they ask about the offer in msg 1-2 — jump to qualifying
  if (offerSignals.test(m) && msgCount <= 4) return "qualifying";

  // Default phase boundaries
  let phase: ConversationPhase;
  if (msgCount <= 4) phase = "opening";
  else if (msgCount <= 10) phase = "qualifying";
  else if (msgCount <= 16) phase = "pitching";
  else phase = "closing";

  // Never regress to a previous phase
  if (previousPhase) {
    const order: ConversationPhase[] = ["opening", "qualifying", "pitching", "closing"];
    const prevIndex = order.indexOf(previousPhase);
    const newIndex = order.indexOf(phase);
    if (newIndex < prevIndex) return previousPhase;
  }

  return phase;
}

// ── Phase-based reply delays (ms) ──

export interface PhaseDelay {
  minDelay: number;
  maxDelay: number;
}

export function getPhaseDelay(phase: ConversationPhase): PhaseDelay {
  switch (phase) {
    case "opening":
      return { minDelay: 30_000, maxDelay: 60_000 };    // 30-60s
    case "qualifying":
      return { minDelay: 60_000, maxDelay: 120_000 };   // 1-2 min
    case "pitching":
      return { minDelay: 120_000, maxDelay: 180_000 };  // 2-3 min
    case "closing":
      return { minDelay: 60_000, maxDelay: 90_000 };    // 1-1.5 min
  }
}

// Pick a random delay within the phase range, with optional rate limit multiplier
export function calculateDelay(phase: ConversationPhase, rateLimitMultiplier: number = 1): number {
  const { minDelay, maxDelay } = getPhaseDelay(phase);
  const base = minDelay + Math.random() * (maxDelay - minDelay);
  return Math.round(base * rateLimitMultiplier);
}

// ── Should this phase use voice instead of text? ──

export function shouldUseVoiceForPhase(
  phase: ConversationPhase,
  partCount: number,
  hasVoice: boolean
): boolean {
  if (!hasVoice) return false;

  switch (phase) {
    case "opening":
      return false; // text only — don't scare them with a VN from a stranger
    case "qualifying":
      return partCount > 1; // voice only for multi-part replies
    case "pitching":
      return true; // voice-heavy — pitch hits harder as audio
    case "closing":
      return true; // objection handling feels more genuine as voice
  }
}

import { ConversationPhase } from "./phase";
import { MessageHistory } from "./types";

// ── 7-stage conversation flow ──
// Opener → Nurture → CTA → Objection Handling → Follow-up → Booked
// The AI knows where each lead is in the funnel and what to do next.
// Internally the prompt builder still uses the 4 phases (opening/qualifying/
// pitching/closing) — the funnel stage is the lead-facing state we track,
// display, and use for escalation/debrief logic.

export type FunnelStage =
  | "opener"
  | "nurture"
  | "cta"
  | "objection_handling"
  | "follow_up"
  | "booked";

export const STAGE_ORDER: FunnelStage[] = [
  "opener",
  "nurture",
  "cta",
  "objection_handling",
  "follow_up",
  "booked",
];

const OBJECTION_SIGNALS =
  /\b(too expensive|can'?t afford|no money|not right now|need to think|think about it|talk to my (wife|husband|partner|spouse)|not sure (it|this|if)|is (this|it) (legit|a scam|real)|scam|sounds like a scam|why should i|what makes (you|this) different|already (have|tried|working with)|tried (this|that|it) before|didn'?t work|i'?m broke|maybe later|not interested but|convince me|prove it|guarantee)\b/i;

export function detectObjection(userMessage: string): boolean {
  return OBJECTION_SIGNALS.test(userMessage);
}

// Derive the funnel stage from everything we know about the conversation.
export function deriveStage(input: {
  phase: ConversationPhase;
  userMessage: string;
  history: MessageHistory;
  bookingLinkSent?: boolean;
  bookedConfirmed?: boolean;
  followUpActive?: boolean;
}): FunnelStage {
  if (input.bookedConfirmed) return "booked";
  if (input.followUpActive) return "follow_up";
  if (detectObjection(input.userMessage)) return "objection_handling";
  if (input.bookingLinkSent) return "cta";

  switch (input.phase) {
    case "opening":
      return "opener";
    case "qualifying":
      return "nurture";
    case "pitching":
    case "closing":
      return "cta";
  }
}

// Never let a lead's stage regress (except objection_handling, which can
// interrupt any stage and later resolve back to cta).
export function advanceStage(previous: FunnelStage | undefined, next: FunnelStage): FunnelStage {
  if (!previous) return next;
  if (next === "objection_handling" || previous === "objection_handling") return next;
  const prevIdx = STAGE_ORDER.indexOf(previous);
  const nextIdx = STAGE_ORDER.indexOf(next);
  return nextIdx >= prevIdx ? next : previous;
}

// Human-readable "what to do next" per stage — used in the away-mode debrief.
export function stageNextAction(stage: FunnelStage): string {
  switch (stage) {
    case "opener":
      return "Keep them talking — ask about their situation";
    case "nurture":
      return "Qualify — dig into goals and blockers";
    case "cta":
      return "Ready for the pitch or booking link";
    case "objection_handling":
      return "Handle the objection — may need a human touch";
    case "follow_up":
      return "Ghosted — follow-up sequence active";
    case "booked":
      return "Call booked — confirm attendance";
  }
}

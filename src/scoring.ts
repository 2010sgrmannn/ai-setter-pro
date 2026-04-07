import { LeadScore } from "./filter";
import { RateLimitStatus } from "./rate-limiter";
import { ConversationPhase } from "./phase";

export interface RoutingDecision {
  action: "ignore" | "haiku_ack" | "sonnet_normal" | "sonnet_fasttrack";
  model: "skip" | "haiku" | "sonnet";
  startPhase?: ConversationPhase;
  reason: string;
}

export function routeLead(
  score: LeadScore,
  hasHistory: boolean,
  rateStatus: RateLimitStatus
): RoutingDecision {
  const s = score.score;

  // Critical rate limit — only serve hot leads
  if (rateStatus.level === "critical") {
    if (s >= 7) {
      return {
        action: "sonnet_fasttrack",
        model: "sonnet",
        startPhase: "qualifying",
        reason: "hot_lead_critical_rate",
      };
    }
    return { action: "ignore", model: "skip", reason: "rate_limit_critical" };
  }

  // Red rate limit — skip cold leads
  if (rateStatus.level === "red" && s <= 3 && !hasHistory) {
    return { action: "ignore", model: "skip", reason: "cold_lead_rate_pressure" };
  }

  // Score 1-3: Cold / casual
  if (s <= 3) {
    if (hasHistory) {
      // Don't ghost active conversations — cheap Haiku ack
      return { action: "haiku_ack", model: "haiku", reason: "cold_returning_ack" };
    }
    return { action: "ignore", model: "skip", reason: "cold_new_lead" };
  }

  // Score 4-6: Warm — normal flow
  if (s <= 6) {
    if (rateStatus.level === "red" && !hasHistory) {
      return { action: "ignore", model: "skip", reason: "warm_new_rate_pressure" };
    }
    return {
      action: "sonnet_normal",
      model: "sonnet",
      reason: "warm_lead_normal_flow",
    };
  }

  // Score 7-10: Hot — fast-track to qualifying
  return {
    action: "sonnet_fasttrack",
    model: "sonnet",
    startPhase: hasHistory ? undefined : "qualifying",
    reason: "hot_lead_fasttrack",
  };
}

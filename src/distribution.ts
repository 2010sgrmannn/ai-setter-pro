import { ClientConfig } from "./types";
import { readJson, writeJson } from "./store";
import { getConvoMeta, updateConvoMeta, listConvoMeta } from "./convo-meta";
import { logger } from "./logger";

// ── Percentage-based distribution ──
// Give the AI a slice of new leads (e.g. 5%) and let humans handle the rest.
// Assignment is deterministic per subscriber and sticky for the life of the
// conversation, so you can compare AI vs human performance honestly.

export function getAiPercentage(client: ClientConfig): number {
  const override = readJson<number | null>(["settings", client.id, "ai-percentage"], null);
  if (override !== null && override !== undefined) return clamp(override);
  return clamp(client.aiDistribution?.percentage ?? 100);
}

export function setAiPercentage(clientId: string, percentage: number): number {
  const value = clamp(percentage);
  writeJson(["settings", clientId, "ai-percentage"], value);
  logger.info("AI distribution updated", { clientId, percentage: value });
  return value;
}

function clamp(n: number): number {
  return Math.max(0, Math.min(100, Math.round(n)));
}

// Deterministic 0-99 bucket from the subscriber id
function bucket(subscriberId: string): number {
  let hash = 0;
  for (let i = 0; i < subscriberId.length; i++) {
    hash = (hash * 31 + subscriberId.charCodeAt(i)) >>> 0;
  }
  return hash % 100;
}

// Decide (or recall) whether this lead belongs to the AI or a human setter.
// Existing conversations keep their original assignment even if the
// percentage changes later.
export function getAssignment(client: ClientConfig, subscriberId: string): "ai" | "human" {
  const meta = getConvoMeta(client.id, subscriberId);
  if (meta.assignment) return meta.assignment;

  const percentage = getAiPercentage(client);
  const assignment: "ai" | "human" = bucket(subscriberId) < percentage ? "ai" : "human";
  updateConvoMeta(client.id, subscriberId, { assignment });
  logger.info("Lead assigned", { clientId: client.id, subscriberId, assignment, percentage });
  return assignment;
}

// ── AI vs human performance comparison ──

export interface DistributionStats {
  percentage: number;
  ai: { leads: number; booked: number; bookingRate: number };
  human: { leads: number; booked: number; bookingRate: number };
}

export function getDistributionStats(client: ClientConfig): DistributionStats {
  const all = listConvoMeta(client.id);
  const ai = all.filter((m) => m.assignment === "ai");
  const human = all.filter((m) => m.assignment === "human");

  const count = (list: typeof all) => ({
    leads: list.length,
    booked: list.filter((m) => !!m.bookedAt || m.stage === "booked").length,
    bookingRate: list.length
      ? Math.round((list.filter((m) => !!m.bookedAt || m.stage === "booked").length / list.length) * 1000) / 10
      : 0,
  });

  return {
    percentage: getAiPercentage(client),
    ai: count(ai),
    human: count(human),
  };
}

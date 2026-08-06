import { readJson, writeJson } from "./store";
import { logger } from "./logger";

// ── Observe mode: a hard per-client kill switch on ALL AI-initiated sends ──
// When on, every DM is logged and visible in the dashboard, but the AI never
// replies — regardless of trigger keywords, pause state, Supabase health,
// away mode, follow-up settings, or dashboard "Handover to AI" clicks.
// Manual sends by a human from the dashboard remain allowed.
// Stored in the file store (persistent volume), so it survives deploys.

export function isObserveMode(clientId: string): boolean {
  return readJson<boolean>(["settings", clientId, "observe-mode"], false);
}

export function setObserveMode(clientId: string, enabled: boolean): boolean {
  writeJson(["settings", clientId, "observe-mode"], enabled);
  logger.info("Observe mode toggled", { clientId, enabled });
  return enabled;
}

import crypto from "crypto";
import { readJson, writeJson } from "./store";
import { getConvoMeta, updateConvoMeta, listConvoMeta } from "./convo-meta";
import { logger } from "./logger";

// ── A/B testing ──
// Run experiments on different openers, objection handlers, or CTAs.
// Each experiment defines 2+ variants; leads are deterministically split
// between them and we track which variant actually converts.

export type ExperimentTarget = "opener" | "objection" | "cta" | "custom";

export interface ExperimentVariant {
  id: string;           // "a", "b", ...
  name: string;
  instruction: string;  // injected into the system prompt for assigned leads
}

export interface Experiment {
  id: string;
  name: string;
  target: ExperimentTarget;
  status: "running" | "stopped";
  variants: ExperimentVariant[];
  createdAt: string;
  stoppedAt?: string;
}

interface ExperimentFile {
  experiments: Experiment[];
}

function loadFile(clientId: string): ExperimentFile {
  return readJson<ExperimentFile>(["experiments", clientId], { experiments: [] });
}

function saveFile(clientId: string, file: ExperimentFile): void {
  writeJson(["experiments", clientId], file);
}

export function listExperiments(clientId: string): Experiment[] {
  return loadFile(clientId).experiments;
}

export function createExperiment(
  clientId: string,
  input: { name: string; target?: ExperimentTarget; variants: Array<{ name?: string; instruction: string }> }
): Experiment {
  if (!input.variants || input.variants.length < 2) {
    throw new Error("An experiment needs at least 2 variants");
  }
  const experiment: Experiment = {
    id: crypto.randomBytes(4).toString("hex"),
    name: input.name,
    target: input.target || "custom",
    status: "running",
    variants: input.variants.map((v, i) => ({
      id: String.fromCharCode(97 + i), // a, b, c...
      name: v.name || `Variant ${String.fromCharCode(65 + i)}`,
      instruction: v.instruction,
    })),
    createdAt: new Date().toISOString(),
  };

  const file = loadFile(clientId);
  file.experiments.push(experiment);
  saveFile(clientId, file);
  logger.info("Experiment created", { clientId, id: experiment.id, name: experiment.name });
  return experiment;
}

export function stopExperiment(clientId: string, experimentId: string): Experiment | null {
  const file = loadFile(clientId);
  const exp = file.experiments.find((e) => e.id === experimentId);
  if (!exp) return null;
  exp.status = "stopped";
  exp.stoppedAt = new Date().toISOString();
  saveFile(clientId, file);
  logger.info("Experiment stopped", { clientId, experimentId });
  return exp;
}

// ── Assignment ──
// Deterministic: hash(experimentId + subscriberId) → variant index.
// Stored in convo meta so stats can be computed later even after the
// experiment definition changes.

function pickVariant(experiment: Experiment, subscriberId: string): ExperimentVariant {
  const hash = crypto.createHash("md5").update(`${experiment.id}:${subscriberId}`).digest();
  const idx = hash.readUInt32BE(0) % experiment.variants.length;
  return experiment.variants[idx];
}

export interface VariantAssignment {
  experimentId: string;
  experimentName: string;
  target: ExperimentTarget;
  variantId: string;
  variantName: string;
  instruction: string;
}

// Get (or create) this lead's variant assignments across all running experiments.
export function assignVariants(clientId: string, subscriberId: string): VariantAssignment[] {
  const running = listExperiments(clientId).filter((e) => e.status === "running");
  if (!running.length) return [];

  const meta = getConvoMeta(clientId, subscriberId);
  const assignments: VariantAssignment[] = [];
  let changed = false;

  for (const exp of running) {
    let variantId = meta.experiments[exp.id];
    if (!variantId) {
      variantId = pickVariant(exp, subscriberId).id;
      meta.experiments[exp.id] = variantId;
      changed = true;
    }
    const variant = exp.variants.find((v) => v.id === variantId);
    if (variant) {
      assignments.push({
        experimentId: exp.id,
        experimentName: exp.name,
        target: exp.target,
        variantId: variant.id,
        variantName: variant.name,
        instruction: variant.instruction,
      });
    }
  }

  if (changed) {
    updateConvoMeta(clientId, subscriberId, { experiments: meta.experiments });
  }
  return assignments;
}

// Build the prompt section for this lead's assigned variants.
export function buildExperimentInstructions(assignments: VariantAssignment[]): string | null {
  if (!assignments.length) return null;
  const lines = assignments.map(
    (a) => `- [${a.experimentName} / ${a.variantName}] ${a.instruction}`
  );
  return `ACTIVE EXPERIMENTS — follow these exact style/tactic instructions for this lead:\n${lines.join("\n")}`;
}

// ── Stats ──
// Conversions come from convo meta: a lead "converted" when it booked.

export interface VariantStats {
  variantId: string;
  variantName: string;
  leads: number;
  booked: number;
  bookingRate: number;
}

export interface ExperimentStats {
  experiment: Experiment;
  variants: VariantStats[];
}

export function getExperimentStats(clientId: string): ExperimentStats[] {
  const experiments = listExperiments(clientId);
  if (!experiments.length) return [];

  const allMeta = listConvoMeta(clientId);

  return experiments.map((exp) => {
    const variants: VariantStats[] = exp.variants.map((v) => {
      const assigned = allMeta.filter((m) => m.experiments[exp.id] === v.id);
      const booked = assigned.filter((m) => !!m.bookedAt || m.stage === "booked").length;
      return {
        variantId: v.id,
        variantName: v.name,
        leads: assigned.length,
        booked,
        bookingRate: assigned.length ? Math.round((booked / assigned.length) * 1000) / 10 : 0,
      };
    });
    return { experiment: exp, variants };
  });
}

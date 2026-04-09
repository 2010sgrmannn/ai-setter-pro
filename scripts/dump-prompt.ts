// Dump the actual system prompt the AI sees for a given client + phase
// Usage: npx tsx scripts/dump-prompt.ts [clientId] [phase]
// Example: npx tsx scripts/dump-prompt.ts bigcae opening

import { loadClient } from "../src/clients";
import { buildSystemPrompt } from "../src/prompt";
import { ConversationPhase } from "../src/phase";

const clientId = process.argv[2] || "example";
const phase = (process.argv[3] || "all") as ConversationPhase | "all";

const client = loadClient(clientId);
if (!client) {
  console.error(`Client not found: ${clientId}`);
  console.error(`Available clients: check the clients/ folder`);
  process.exit(1);
}

const phases: ConversationPhase[] =
  phase === "all" ? ["opening", "qualifying", "pitching", "closing"] : [phase as ConversationPhase];

for (const p of phases) {
  const prompt = buildSystemPrompt(client, "there", p, null);
  console.log("\n" + "=".repeat(80));
  console.log(`CLIENT: ${clientId} | PHASE: ${p.toUpperCase()}`);
  console.log("=".repeat(80));
  console.log(prompt);
  console.log("\n" + "=".repeat(80));
  console.log(`Token estimate: ~${Math.ceil(prompt.length / 4)} tokens`);
}

import crypto from "crypto";
import { readJson, writeJson } from "./store";
import { logger } from "./logger";
import { config } from "./config";
import { updateConvoMeta } from "./convo-meta";

// ── Tracked DM links ──
// Every link the system sends gets wrapped in {BASE_URL}/l/{id}. We record the
// click (or the silence). Unclicked links are the invisible leak — the
// follow-up engine nudges those leads before they're gone.

export interface TrackedLink {
  id: string;
  clientId: string;
  subscriberId: string;
  destination: string;
  label: string;
  createdAt: string;
  clickedAt: string | null;
  clicks: number;
  nudgedAt: string | null;
}

interface LinkFile { links: TrackedLink[]; }

function loadLinks(clientId: string): LinkFile {
  return readJson<LinkFile>(["links", clientId], { links: [] });
}
function saveLinks(clientId: string, file: LinkFile): void {
  writeJson(["links", clientId], file);
}
function loadMap(): Record<string, string> {
  return readJson<Record<string, string>>(["links-map"], {});
}

export function createTrackedLink(
  clientId: string,
  subscriberId: string,
  destination: string,
  label = "link"
): TrackedLink & { url: string } {
  const id = crypto.randomBytes(4).toString("hex");
  const link: TrackedLink = {
    id, clientId, subscriberId, destination, label,
    createdAt: new Date().toISOString(),
    clickedAt: null, clicks: 0, nudgedAt: null,
  };
  const file = loadLinks(clientId);
  file.links.push(link);
  saveLinks(clientId, file);
  const map = loadMap();
  map[id] = clientId;
  writeJson(["links-map"], map);
  logger.info("Tracked link created", { clientId, subscriberId, label, id });
  return { ...link, url: `${config.baseUrl}/l/${id}` };
}

// Record a click and return the destination (or null if unknown id)
export function recordClick(id: string): string | null {
  const clientId = loadMap()[id];
  if (!clientId) return null;
  const file = loadLinks(clientId);
  const link = file.links.find((l) => l.id === id);
  if (!link) return null;
  link.clicks += 1;
  if (!link.clickedAt) {
    link.clickedAt = new Date().toISOString();
    updateConvoMeta(clientId, link.subscriberId, { lastLinkClickedAt: link.clickedAt } as any);
  }
  saveLinks(clientId, file);
  logger.info("Tracked link clicked", { clientId, subscriberId: link.subscriberId, id, clicks: link.clicks });
  return link.destination;
}

export function getLinksBoard(clientId: string): {
  links: TrackedLink[];
  sent: number;
  clicked: number;
  clickRate: number;
  leaking: TrackedLink[]; // unclicked for 6h+ — the leads slipping away
} {
  const { links } = loadLinks(clientId);
  const sent = links.length;
  const clicked = links.filter((l) => l.clickedAt).length;
  const cutoff = Date.now() - 6 * 3600e3;
  const leaking = links.filter((l) => !l.clickedAt && new Date(l.createdAt).getTime() < cutoff);
  return {
    links: [...links].reverse().slice(0, 100),
    sent,
    clicked,
    clickRate: sent ? Math.round((clicked / sent) * 1000) / 10 : 0,
    leaking,
  };
}

// Links that deserve a nudge: unclicked past the wait window, never nudged
export function getNudgeCandidates(clientId: string, hours = 6): TrackedLink[] {
  const cutoff = Date.now() - hours * 3600e3;
  return loadLinks(clientId).links.filter(
    (l) => !l.clickedAt && !l.nudgedAt && new Date(l.createdAt).getTime() < cutoff
  );
}

export function markNudged(clientId: string, id: string): void {
  const file = loadLinks(clientId);
  const link = file.links.find((l) => l.id === id);
  if (link) { link.nudgedAt = new Date().toISOString(); saveLinks(clientId, file); }
}

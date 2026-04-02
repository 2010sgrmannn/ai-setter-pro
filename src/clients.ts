import fs from "fs";
import path from "path";
import { ClientConfig } from "./types";
import { logger } from "./logger";

const CLIENTS_DIR = path.resolve(__dirname, "..", "clients");
const clientCache = new Map<string, ClientConfig>();

export function loadClient(clientId: string): ClientConfig | null {
  // Check cache first
  if (clientCache.has(clientId)) {
    return clientCache.get(clientId)!;
  }

  const filePath = path.join(CLIENTS_DIR, `${clientId}.json`);
  if (!fs.existsSync(filePath)) {
    logger.error("Client config not found", { clientId, filePath });
    return null;
  }

  try {
    const raw = fs.readFileSync(filePath, "utf-8");
    const client = JSON.parse(raw) as ClientConfig;
    clientCache.set(clientId, client);
    logger.info("Client loaded", { clientId, name: client.name });
    return client;
  } catch (err) {
    logger.error("Failed to parse client config", { clientId, error: (err as Error).message });
    return null;
  }
}

export function reloadClient(clientId: string): ClientConfig | null {
  clientCache.delete(clientId);
  return loadClient(clientId);
}

export function listClients(): string[] {
  if (!fs.existsSync(CLIENTS_DIR)) return [];
  return fs
    .readdirSync(CLIENTS_DIR)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.replace(".json", ""));
}

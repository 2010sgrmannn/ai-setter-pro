import fs from "fs";
import path from "path";

// ── Simple JSON file store ──
// Everything works without Supabase. Files live under data/ next to history/.

const DATA_DIR = path.resolve(__dirname, "..", "data");

function filePath(parts: string[]): string {
  const safe = parts.map((p) => p.replace(/[^a-zA-Z0-9_.-]/g, "_"));
  const full = path.join(DATA_DIR, ...safe) + ".json";
  const dir = path.dirname(full);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  return full;
}

export function readJson<T>(parts: string[], fallback: T): T {
  const file = filePath(parts);
  if (!fs.existsSync(file)) return fallback;
  try {
    return JSON.parse(fs.readFileSync(file, "utf-8")) as T;
  } catch {
    return fallback;
  }
}

export function writeJson(parts: string[], data: unknown): void {
  fs.writeFileSync(filePath(parts), JSON.stringify(data, null, 2));
}

export function deleteJson(parts: string[]): void {
  const file = filePath(parts);
  if (fs.existsSync(file)) fs.unlinkSync(file);
}

// List entry names (without .json) inside a data subdirectory
export function listJson(parts: string[]): string[] {
  const dir = path.join(DATA_DIR, ...parts.map((p) => p.replace(/[^a-zA-Z0-9_.-]/g, "_")));
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.replace(/\.json$/, ""));
}

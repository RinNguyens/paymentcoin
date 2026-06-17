// Pluggable address sanctions screening.
//
// Sources, merged in order:
//   1. ./data/sanctions.txt  (one address per line; # comments allowed)
//   2. SANCTIONED_ADDRESSES env (comma-separated)
//   3. SANCTIONS_URL env (optional remote JSON/text list; cached 24h, fail-open)
//
// Fail-open: if no list is loaded, screening is skipped (logged). Wire a real
// list (OFAC SDN digital-currency addresses, Chainalysis, TRM Labs) in production.
//
// Get the OFAC list: https://sanctionslistservice.ofac.treas.gov/ (download the
// SDN advanced CSV, extract the "Digital Currency Address" rows).

import { readFileSync, existsSync, mkdirSync } from "node:fs";
import { join, isAbsolute } from "node:path";

// Statically-scoped default location so bundler tracing stays bounded to ./data.
const DEFAULT_FILE = join(process.cwd(), "data", "sanctions.txt");

function sanctionsFile(): string {
  const f = process.env.SANCTIONS_FILE;
  if (!f) return DEFAULT_FILE;
  return isAbsolute(f) ? f : join(process.cwd(), f);
}

type Store = { addresses: Set<string>; loadedAt: number; source: string };
let store: Store | null = null;
let remoteLoading: Promise<void> | null = null;
const REMOTE_TTL = 24 * 60 * 60 * 1000;

function normalize(a: string): string | null {
  const s = a.split("#")[0]!.trim().toLowerCase();
  return s.length >= 6 ? s : null;
}

function loadLocal(): Set<string> {
  const set = new Set<string>();
  const envList = process.env.SANCTIONED_ADDRESSES ?? "";
  for (const a of envList.split(",")) {
    const n = normalize(a);
    if (n) set.add(n);
  }
  const path = sanctionsFile();
  if (existsSync(path)) {
    for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
      const n = normalize(line);
      if (n) set.add(n);
    }
  }
  return set;
}

async function loadRemote(): Promise<Set<string>> {
  const url = process.env.SANCTIONS_URL;
  if (!url) return new Set();
  const res = await fetch(url, { signal: AbortSignal.timeout(30_000) });
  if (!res.ok) throw new Error(`sanctions fetch ${res.status}`);
  const text = await res.text();
  let raw: string[];
  try {
    const json = JSON.parse(text) as unknown;
    const arr = Array.isArray(json)
      ? json
      : ((json as { addresses?: unknown[]; data?: unknown[] }).addresses ??
        (json as { data?: unknown[] }).data ??
        []);
    raw = arr.map((x) => String(x));
  } catch {
    raw = text.split(/\r?\n/);
  }
  const set = new Set<string>();
  for (const a of raw) {
    const n = normalize(a);
    if (n) set.add(n);
  }
  return set;
}

function ensureStore() {
  if (store && Date.now() - store.loadedAt < REMOTE_TTL) return;
  if (!store) {
    const local = loadLocal();
    store = { addresses: local, loadedAt: Date.now(), source: "local" };
    if (local.size === 0 && process.env.SANCTIONS_URL) {
      console.warn("[sanctions] no local list; trying remote source");
    } else if (local.size === 0) {
      console.warn(
        "[sanctions] no list loaded — screening is INACTIVE. Populate data/sanctions.txt or set SANCTIONS_URL.",
      );
    }
    void refreshRemote();
  }
}

async function refreshRemote(): Promise<void> {
  if (!process.env.SANCTIONS_URL || remoteLoading) return;
  remoteLoading = loadRemote()
    .then((remote) => {
      const merged = new Set([...loadLocal(), ...remote]);
      store = {
        addresses: merged,
        loadedAt: Date.now(),
        source: "local+remote",
      };
      console.info(`[sanctions] loaded ${merged.size} addresses (local+remote)`);
    })
    .catch((e) => {
      console.warn(`[sanctions] remote load failed: ${(e as Error).message}`);
    })
    .finally(() => {
      remoteLoading = null;
    });
  return remoteLoading;
}

export function isSanctioned(address: string | null | undefined): boolean {
  if (!address) return false;
  ensureStore();
  const a = address.trim().toLowerCase();
  return a.length >= 6 && store!.addresses.has(a);
}

export function sanctionsStatus(): { source: string; count: number } {
  ensureStore();
  return { source: store!.source, count: store!.addresses.size };
}

// Ensure the data dir + seed file exist (dev convenience). Statically scoped so
// it doesn't trigger whole-project bundler tracing.
try {
  mkdirSync(join(process.cwd(), "data"), { recursive: true });
} catch {
  /* ignore */
}
void DEFAULT_FILE;

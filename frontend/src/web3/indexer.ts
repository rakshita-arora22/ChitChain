import type { Interface, Log } from "ethers";
import { TARGET_CHAIN } from "../config/chains";
import { DEPLOYMENT } from "../config/contracts";
import { withRead } from "./provider";

/**
 * Event indexer. Scans `eth_getLogs` from the deployment block in chunks of
 * 5,000 blocks (public RPCs cap log ranges), halving the chunk on errors.
 * Results are cached in memory and in localStorage, so later visits only scan
 * new blocks. "Subscribing" is done by re-running the scan from the last
 * indexed block on each poll, which works on every public RPC (HTTP filter
 * subscriptions often don't).
 */
export type ArgValue = string | boolean | string[];

export interface IndexedLog {
  id: string; // txHash:logIndex
  name: string;
  address: string;
  blockNumber: number;
  logIndex: number;
  txHash: string;
  timestamp: number | null;
  /** Event arguments by name. Integers are decimal strings: use BigInt(). */
  args: Record<string, ArgValue>;
}

interface CacheEntry {
  v: 1;
  lastBlock: number;
  logs: IndexedLog[];
}

const CHUNK = 5_000;
const MIN_CHUNK = 250;
const MAX_RETRIES = 4;
const memory = new Map<string, CacheEntry>();
const inflight = new Map<string, Promise<IndexedLog[]>>();
const blockTimes = new Map<number, number>();

// Keyed by deployment too: a redeployed local chain reuses the same addresses.
const storageKey = (address: string) =>
  `chitchain:events:${TARGET_CHAIN.id}:${DEPLOYMENT?.deployedAt ?? "none"}:${address.toLowerCase()}`;

function load(address: string): CacheEntry | null {
  const hit = memory.get(address.toLowerCase());
  if (hit) return hit;
  try {
    const raw = localStorage.getItem(storageKey(address));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CacheEntry;
    if (parsed.v !== 1) return null;
    memory.set(address.toLowerCase(), parsed);
    return parsed;
  } catch {
    return null;
  }
}

function save(address: string, entry: CacheEntry) {
  memory.set(address.toLowerCase(), entry);
  try {
    localStorage.setItem(storageKey(address), JSON.stringify(entry));
  } catch {
    /* quota exceeded or storage unavailable: memory cache still works */
  }
}

function toPlain(v: unknown): ArgValue {
  if (typeof v === "bigint") return v.toString();
  if (typeof v === "boolean") return v;
  if (Array.isArray(v)) return v.map((x) => String(x));
  return String(v);
}

function parse(iface: Interface, log: Log): IndexedLog | null {
  let parsed;
  try {
    parsed = iface.parseLog({ topics: [...log.topics], data: log.data });
  } catch {
    return null;
  }
  if (!parsed) return null;
  const args: Record<string, ArgValue> = {};
  parsed.fragment.inputs.forEach((input, i) => {
    args[input.name || String(i)] = toPlain(parsed!.args[i]);
  });
  return {
    id: `${log.transactionHash}:${log.index}`,
    name: parsed.name,
    address: log.address,
    blockNumber: log.blockNumber,
    logIndex: log.index,
    txHash: log.transactionHash,
    timestamp: null,
    args,
  };
}

async function getLogsAdaptive(address: string, from: number, to: number, onChunk: (logs: Log[], upTo: number) => void) {
  let chunk = CHUNK;
  let start = from;
  let retries = 0;
  while (start <= to) {
    const end = Math.min(start + chunk - 1, to);
    try {
      const logs = await withRead((p) => p.getLogs({ address, fromBlock: start, toBlock: end }));
      onChunk(logs, end);
      start = end + 1;
      retries = 0;
    } catch (err) {
      if (chunk > MIN_CHUNK) {
        chunk = Math.max(MIN_CHUNK, Math.floor(chunk / 2));
      } else if (++retries > MAX_RETRIES) {
        throw err;
      } else {
        await new Promise((r) => setTimeout(r, 500 * retries));
      }
    }
  }
}

async function fillTimestamps(logs: IndexedLog[]) {
  const missing = [...new Set(logs.filter((l) => l.timestamp === null && !blockTimes.has(l.blockNumber)).map((l) => l.blockNumber))];
  // Batched by the provider (batchMaxCount 10); capped to keep the first load quick.
  await Promise.all(
    missing.slice(0, 200).map(async (n) => {
      try {
        const b = await withRead((p) => p.getBlock(n));
        if (b) blockTimes.set(n, b.timestamp);
      } catch {
        /* leave unknown */
      }
    }),
  );
  for (const l of logs) if (l.timestamp === null && blockTimes.has(l.blockNumber)) l.timestamp = blockTimes.get(l.blockNumber)!;
}

/**
 * All events of `address` decoded with `iface`, oldest first. Repeated calls
 * only scan blocks after the last indexed one.
 */
export function indexEvents(address: string, iface: Interface, fromBlock: number): Promise<IndexedLog[]> {
  const key = address.toLowerCase();
  const running = inflight.get(key);
  if (running) return running;
  const job = (async () => {
    const latest = await withRead((p) => p.getBlockNumber());
    let cached = load(address);
    if (cached && cached.lastBlock > latest) cached = null; // chain was reset
    const entry: CacheEntry = cached ? { ...cached, logs: [...cached.logs] } : { v: 1, lastBlock: fromBlock - 1, logs: [] };
    if (latest > entry.lastBlock) {
      await getLogsAdaptive(address, entry.lastBlock + 1, latest, (logs, upTo) => {
        for (const l of logs) {
          const parsed = parse(iface, l);
          if (parsed && !entry.logs.some((x) => x.id === parsed.id)) entry.logs.push(parsed);
        }
        entry.lastBlock = upTo;
      });
      await fillTimestamps(entry.logs);
      entry.logs.sort((a, b) => a.blockNumber - b.blockNumber || a.logIndex - b.logIndex);
      save(address, entry);
    }
    return entry.logs;
  })().finally(() => inflight.delete(key));
  inflight.set(key, job);
  return job;
}

/** Drops every cached event (used if a local chain was reset). */
export function clearEventCache() {
  memory.clear();
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith("chitchain:events:")) localStorage.removeItem(k);
  } catch {
    /* storage unavailable */
  }
}

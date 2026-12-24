import { JsonRpcProvider, Network } from "ethers";
import { TARGET_CHAIN, readRpcUrls } from "../config/chains";

/**
 * Read-only access without a wallet (visitors and judges can browse groups
 * with no MetaMask). One JsonRpcProvider per RPC URL; on a network error the
 * data layer rotates to the next URL and retries.
 */
const network = Network.from({ name: TARGET_CHAIN.name, chainId: TARGET_CHAIN.id });
let urls = readRpcUrls();
let index = 0;
let current: JsonRpcProvider | null = null;

function make(url: string) {
  // staticNetwork: never re-detect the chain (saves a call per request and
  // avoids "network changed" errors on flaky public RPCs).
  return new JsonRpcProvider(url, network, { staticNetwork: network, batchMaxCount: 10, polling: false });
}

export function readProvider(): JsonRpcProvider {
  if (!current) current = make(urls[index]);
  return current;
}

export function currentRpcUrl(): string {
  return urls[index];
}

/** Switch to the next RPC in the list. Returns false if there is only one. */
export function rotateRpc(): boolean {
  if (urls.length < 2) return false;
  current?.destroy();
  index = (index + 1) % urls.length;
  current = make(urls[index]);
  return true;
}

/** Re-read the RPC list (after the user changes the override in Settings). */
export function resetRpc() {
  current?.destroy();
  urls = readRpcUrls();
  index = 0;
  current = null;
}

export function isNetworkError(err: unknown): boolean {
  const e = err as { code?: string; message?: string };
  if (e?.code && ["NETWORK_ERROR", "SERVER_ERROR", "TIMEOUT", "UNKNOWN_ERROR"].includes(e.code)) return true;
  return /failed to fetch|network|timeout|429|rate limit|ECONNREFUSED|503|502/i.test(e?.message ?? "");
}

/** Runs a read with one retry on the next RPC if the first fails for network reasons. */
export async function withRead<T>(fn: (p: JsonRpcProvider) => Promise<T>): Promise<T> {
  try {
    return await fn(readProvider());
  } catch (err) {
    if (isNetworkError(err) && rotateRpc()) return fn(readProvider());
    throw err;
  }
}

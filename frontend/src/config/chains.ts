export interface ChainInfo {
  id: number;
  hexId: string;
  name: string;
  shortName: string;
  nativeCurrency: { name: string; symbol: string; decimals: 18 };
  rpcUrls: string[];
  explorer: string | null;
  faucet: string | null;
}

export const POLYGON_AMOY: ChainInfo = {
  id: 80002,
  hexId: "0x13882",
  name: "Polygon Amoy",
  shortName: "Amoy",
  nativeCurrency: { name: "POL", symbol: "POL", decimals: 18 },
  rpcUrls: ["https://rpc-amoy.polygon.technology", "https://polygon-amoy.drpc.org"],
  explorer: "https://amoy.polygonscan.com",
  faucet: "https://faucet.polygon.technology",
};

export const HARDHAT_LOCAL: ChainInfo = {
  id: 31337,
  hexId: "0x7a69",
  name: "Hardhat Local",
  shortName: "Local",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: ["http://127.0.0.1:8545"],
  explorer: null,
  faucet: null,
};

/** The one chain this build talks to. Set VITE_CHAIN_ID=31337 for local development. */
export const TARGET_CHAIN: ChainInfo = Number(import.meta.env.VITE_CHAIN_ID ?? POLYGON_AMOY.id) === HARDHAT_LOCAL.id ? HARDHAT_LOCAL : POLYGON_AMOY;

const RPC_OVERRIDE_KEY = "chitchain:rpc-override";

/** RPC list for read-only access: Settings override, then env, then the chain defaults. */
export function readRpcUrls(): string[] {
  const urls: string[] = [];
  try {
    const o = localStorage.getItem(RPC_OVERRIDE_KEY);
    if (o) urls.push(o);
  } catch {
    /* storage unavailable */
  }
  const env = import.meta.env.VITE_RPC_URL as string | undefined;
  if (env) urls.push(env);
  urls.push(...TARGET_CHAIN.rpcUrls);
  return [...new Set(urls)];
}

export function setRpcOverride(url: string | null) {
  try {
    if (url) localStorage.setItem(RPC_OVERRIDE_KEY, url);
    else localStorage.removeItem(RPC_OVERRIDE_KEY);
  } catch {
    /* storage unavailable */
  }
}

export function explorerTx(hash: string): string | null {
  return TARGET_CHAIN.explorer ? `${TARGET_CHAIN.explorer}/tx/${hash}` : null;
}

export function explorerAddress(address: string): string | null {
  return TARGET_CHAIN.explorer ? `${TARGET_CHAIN.explorer}/address/${address}` : null;
}

/** Parameters for wallet_addEthereumChain. */
export function addChainParams(c: ChainInfo = TARGET_CHAIN) {
  return {
    chainId: c.hexId,
    chainName: c.name,
    nativeCurrency: c.nativeCurrency,
    rpcUrls: c.rpcUrls,
    ...(c.explorer ? { blockExplorerUrls: [c.explorer] } : {}),
  };
}

/**
 * Overrides for reads that depend on the current time (amount due, late or
 * not). On the local Hardhat chain an idle "latest" block can be minutes old,
 * so these read the pending block, which carries the timestamp the next
 * transaction will get. Public chains produce blocks every few seconds.
 */
export const TIME_READ: { blockTag?: string } = TARGET_CHAIN.id === 31337 ? { blockTag: "pending" } : {};

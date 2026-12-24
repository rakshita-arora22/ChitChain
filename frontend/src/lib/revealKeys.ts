import { AbiCoder, hexlify, isHexString, keccak256 } from "ethers";
import { TARGET_CHAIN } from "../config/chains";

/**
 * Sealed-bid secrets. They never leave the user's device: they are kept in
 * localStorage and in a downloaded JSON file, and the commitment hash is
 * computed locally (no RPC call ever sees the discount or salt before reveal).
 */
export interface RevealKey {
  v: 1;
  app: "ChitChain";
  chainId: number;
  group: string;
  round: number;
  account: string;
  discount: string; // base units
  salt: string; // bytes32 hex
  commitment: string;
  createdAt: string;
}

const PREFIX = "chitchain:reveal:";
const keyId = (group: string, round: number, account: string) =>
  `${PREFIX}${TARGET_CHAIN.id}:${group.toLowerCase()}:${round}:${account.toLowerCase()}`;

export function randomSalt(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return hexlify(bytes);
}

/** keccak256(abi.encode(discount, salt, bidder, group, chainid, round)), same as ChitGroup.revealBid. */
export function computeCommitment(discount: bigint, salt: string, bidder: string, group: string, round: number, chainId = TARGET_CHAIN.id): string {
  return keccak256(
    AbiCoder.defaultAbiCoder().encode(["uint256", "bytes32", "address", "address", "uint256", "uint256"], [discount, salt, bidder, group, chainId, round]),
  );
}

export function makeRevealKey(p: { group: string; round: number; account: string; discount: bigint; salt: string }): RevealKey {
  return {
    v: 1,
    app: "ChitChain",
    chainId: TARGET_CHAIN.id,
    group: p.group,
    round: p.round,
    account: p.account,
    discount: p.discount.toString(),
    salt: p.salt,
    commitment: computeCommitment(p.discount, p.salt, p.account, p.group, p.round),
    createdAt: new Date().toISOString(),
  };
}

export function saveRevealKey(k: RevealKey): boolean {
  try {
    localStorage.setItem(keyId(k.group, k.round, k.account), JSON.stringify(k));
    return true;
  } catch {
    return false;
  }
}

export function loadRevealKey(group: string, round: number, account: string): RevealKey | null {
  try {
    const raw = localStorage.getItem(keyId(group, round, account));
    return raw ? parseRevealKey(raw) : null;
  } catch {
    return null;
  }
}

/** Validates an uploaded or stored key. Returns null if it isn't a ChitChain reveal key. */
export function parseRevealKey(text: string): RevealKey | null {
  try {
    const k = JSON.parse(text);
    if (k?.app !== "ChitChain" || k.v !== 1) return null;
    if (!isHexString(k.salt, 32) || !/^\d+$/.test(k.discount) || typeof k.round !== "number") return null;
    return k as RevealKey;
  } catch {
    return null;
  }
}

export function downloadRevealKey(k: RevealKey) {
  const blob = new Blob([JSON.stringify(k, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `chitchain-reveal-key-${k.group.slice(2, 8).toLowerCase()}-round-${k.round}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function countRevealKeys(): number {
  try {
    return Object.keys(localStorage).filter((k) => k.startsWith(PREFIX)).length;
  } catch {
    return 0;
  }
}

export function clearRevealKeys() {
  try {
    for (const k of Object.keys(localStorage)) if (k.startsWith(PREFIX)) localStorage.removeItem(k);
  } catch {
    /* ignore */
  }
}

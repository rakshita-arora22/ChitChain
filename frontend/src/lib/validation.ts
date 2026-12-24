import { isAddress } from "ethers";
import { parseUSDC } from "./money";

/** Same bounds as contracts/libraries/ChitConfigLib.sol. */
export const LIMITS = {
  minMembers: 3,
  maxMembers: 20,
  maxDiscountBps: 5000,
  maxCommissionBps: 2000,
  maxRetentionBps: 10_000,
  maxDuration: 30 * 86400,
  maxNameBytes: 64,
  maxDescriptionBytes: 512,
  maxInvitees: 100,
  maxAmount: 2n ** 128n - 1n,
} as const;

export const byteLength = (s: string) => new TextEncoder().encode(s).length;

/** "5" -> 500, "0.01" -> 1. Null if not a percentage with at most 2 decimals. */
export function parsePercentToBps(input: string): number | null {
  const s = input.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(s)) return null;
  const [w, f = ""] = s.split(".");
  return Number(w) * 100 + Number((f + "00").slice(0, 2));
}

export const UNITS = { seconds: 1, minutes: 60, hours: 3600, days: 86400 } as const;
export type DurationUnit = keyof typeof UNITS;

export function toSeconds(value: string, unit: DurationUnit): number | null {
  if (!/^\d+$/.test(value.trim())) return null;
  return Number(value) * UNITS[unit];
}

export function parseInvitees(text: string): { addresses: string[]; invalid: string[] } {
  const parts = text
    .split(/[\s,;]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  const invalid = parts.filter((p) => !isAddress(p));
  const addresses = [...new Set(parts.filter((p) => isAddress(p)).map((p) => p.toLowerCase()))];
  return { addresses, invalid };
}

export function amountError(raw: string, opts: { min?: bigint; allowZero?: boolean; label: string }): string | null {
  const v = parseUSDC(raw);
  if (v === null) return `Enter a valid amount (up to 6 decimals).`;
  if (!opts.allowZero && v === 0n) return `${opts.label} must be more than 0.`;
  if (opts.min !== undefined && v < opts.min) return `${opts.label} must be at least the contribution.`;
  if (v > LIMITS.maxAmount) return "That amount is too large.";
  return null;
}

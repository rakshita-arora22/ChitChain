/**
 * Token amounts are always bigint in mUSDC base units (6 decimals).
 * JavaScript numbers never hold money; rounding happens only for display.
 * The settlement math below mirrors ChitGroup._distribute exactly.
 */
export const DECIMALS = 6;
export const UNIT = 10n ** BigInt(DECIMALS);
export const BPS = 10_000n;

export interface FormatOptions {
  /** Fraction digits to show (default 2). Values are truncated, never rounded up. */
  digits?: number;
  /** Append " mUSDC" (default false). */
  symbol?: boolean;
  /** Compact form for large values: 12.5K, 1.2M. */
  compact?: boolean;
  /** Always show a sign: +12.00 / −12.00. */
  signed?: boolean;
}

/** Formats base units for display, e.g. 1234500000n -> "1,234.50". */
export function formatUSDC(value: bigint, opts: FormatOptions = {}): string {
  const { digits = 2, symbol = false, compact = false, signed = false } = opts;
  const negative = value < 0n;
  const abs = negative ? -value : value;
  let out: string;
  if (compact && abs >= 1_000n * UNIT) {
    const units = [
      { v: 1_000_000_000n, s: "B" },
      { v: 1_000_000n, s: "M" },
      { v: 1_000n, s: "K" },
    ];
    const u = units.find((x) => abs >= x.v * UNIT)!;
    const scaled = (abs * 10n) / (u.v * UNIT); // one decimal, truncated
    const whole = scaled / 10n;
    const frac = scaled % 10n;
    out = `${groupThousands(whole.toString())}${frac ? `.${frac}` : ""}${u.s}`;
  } else {
    const whole = abs / UNIT;
    const fracFull = (abs % UNIT).toString().padStart(DECIMALS, "0");
    const frac = fracFull.slice(0, Math.max(0, Math.min(digits, DECIMALS)));
    out = groupThousands(whole.toString()) + (frac.length ? `.${frac}` : "");
  }
  const sign = negative ? "−" : signed && value > 0n ? "+" : "";
  return `${sign}${out}${symbol ? " mUSDC" : ""}`;
}

function groupThousands(s: string): string {
  return s.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

/** Base units -> plain input text with no grouping or trailing zeros: 25500000n -> "25.5". */
export function toInputValue(value: bigint): string {
  const whole = value / UNIT;
  const frac = (value % UNIT).toString().padStart(DECIMALS, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : whole.toString();
}

/**
 * Parses user input ("1,234.5") into base units. Returns null for anything
 * that isn't a non-negative number with at most 6 decimals.
 */
export function parseUSDC(input: string): bigint | null {
  const s = input.trim().replace(/,/g, "");
  if (!/^\d+(\.\d*)?$|^\.\d+$/.test(s)) return null;
  const [w = "0", f = ""] = s.split(".");
  if (f.length > DECIMALS) return null;
  return BigInt(w || "0") * UNIT + BigInt((f + "0".repeat(DECIMALS)).slice(0, DECIMALS));
}

/** "12.5" percent string from basis points. */
export function formatBps(bps: number | bigint): string {
  const n = Number(bps);
  const whole = Math.trunc(n / 100);
  const frac = String(n % 100).padStart(2, "0").replace(/0+$/, ""); // "50" -> "5", "05" -> "05", "00" -> ""
  return `${whole}${frac ? `.${frac}` : ""}%`;
}

export const bpsOf = (amount: bigint, bps: number | bigint) => (amount * BigInt(bps)) / BPS;

export interface RoundPreviewInput {
  memberCount: number;
  contributionAmount: bigint;
  discount: bigint;
  commissionBps: number;
  winnerRetentionBps: number;
  /** Penalties collected this round (default 0). */
  penalties?: bigint;
  /** Dust carried from the previous round (default 0). */
  carriedDust?: bigint;
  /** Uncovered dues this round (default 0). */
  shortfall?: bigint;
  /** Final round: no retention, dust goes to the organizer. */
  isFinal?: boolean;
}

export interface RoundPreview {
  pot: bigint;
  commission: bigint;
  dividendPool: bigint;
  dividendPerMember: bigint;
  dust: bigint;
  grossPayout: bigint;
  retained: bigint;
  claimable: bigint;
  /** What each member pays next round if they have no other credit. */
  nextContribution: bigint;
}

/** Same arithmetic as ChitGroup._distribute / _payWinner (non-defaulted winner). */
export function previewRound(i: RoundPreviewInput): RoundPreview {
  const n = BigInt(i.memberCount);
  const pot = n * i.contributionAmount;
  const available = pot - (i.shortfall ?? 0n);
  const discountFunds = available >= i.discount ? i.discount : available;
  const grossPayout = available >= i.discount ? available - i.discount : 0n;
  const commission = bpsOf(discountFunds, i.commissionBps);
  const dividendPool = discountFunds - commission + (i.penalties ?? 0n) + (i.carriedDust ?? 0n);
  const dividendPerMember = dividendPool / n;
  const dust = dividendPool - dividendPerMember * n;
  const retained = i.isFinal ? 0n : bpsOf(grossPayout, i.winnerRetentionBps);
  const credit = dividendPerMember < i.contributionAmount ? dividendPerMember : i.contributionAmount;
  return {
    pot,
    commission,
    dividendPool,
    dividendPerMember,
    dust,
    grossPayout,
    retained,
    claimable: grossPayout - retained,
    nextContribution: i.contributionAmount - credit,
  };
}

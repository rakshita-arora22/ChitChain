import type { GroupConfig } from "../data/types";
import type { IndexedLog } from "../web3/indexer";

export interface Deduction {
  id: string;
  round: number;
  kind: "Missed dues" | "Late penalty (default)" | "No-reveal penalty" | "Debt repaid";
  fromCollateral: bigint;
  fromRetained: bigint;
  fromBond: bigint;
  toDebt: bigint;
  txHash: string;
  timestamp: number | null;
}

export interface CollateralSummary {
  seizedForDues: bigint; // from own collateral + retained security
  seizedForPenalties: bigint;
  coveredByBond: bigint;
  addedToDebt: bigint;
  deductions: Deduction[];
}

const b = (v: unknown) => BigInt(v as string);

/**
 * Splits each CollateralSeized event into dues and penalty, replaying the
 * contract's waterfall: in each layer dues are taken before the penalty, and
 * the bond covers dues only. Total owed = recovered + remainder; the penalty
 * part is the group's fixed latePenalty, so dues owed = total − latePenalty.
 */
export function collateralSummary(events: IndexedLog[], member: string, cfg: GroupConfig): CollateralSummary {
  const me = member.toLowerCase();
  const out: CollateralSummary = { seizedForDues: 0n, seizedForPenalties: 0n, coveredByBond: 0n, addedToDebt: 0n, deductions: [] };
  for (const e of events) {
    const who = String(e.args.member ?? e.args.account ?? "").toLowerCase();
    if (who !== me) continue;
    const round = Number(e.args.round ?? 0);
    if (e.name === "CollateralSeized") {
      const fc = b(e.args.fromCollateral);
      const fr = b(e.args.fromRetained);
      const fb = b(e.args.fromBond);
      const rest = b(e.args.shortfall);
      const total = fc + fr + fb + rest;
      const penalty = cfg.latePenalty < total ? cfg.latePenalty : total;
      let dues = total - penalty;
      const duesCol = fc < dues ? fc : dues;
      dues -= duesCol;
      const duesRet = fr < dues ? fr : dues;
      const penCol = fc - duesCol;
      const penRet = fr - duesRet;
      out.seizedForDues += duesCol + duesRet;
      out.seizedForPenalties += penCol + penRet;
      out.coveredByBond += fb;
      out.addedToDebt += rest;
      out.deductions.push({ id: `${e.id}:d`, round, kind: "Missed dues", fromCollateral: duesCol, fromRetained: duesRet, fromBond: fb, toDebt: 0n, txHash: e.txHash, timestamp: e.timestamp });
      if (penalty > 0n) out.deductions.push({ id: `${e.id}:p`, round, kind: "Late penalty (default)", fromCollateral: penCol, fromRetained: penRet, fromBond: 0n, toDebt: rest, txHash: e.txHash, timestamp: e.timestamp });
    } else if (e.name === "NoRevealPenalized") {
      const amount = b(e.args.amount);
      const toDebt = b(e.args.toDebt);
      out.seizedForPenalties += amount - toDebt;
      out.addedToDebt += toDebt;
      out.deductions.push({ id: e.id, round, kind: "No-reveal penalty", fromCollateral: amount - toDebt, fromRetained: 0n, fromBond: 0n, toDebt, txHash: e.txHash, timestamp: e.timestamp });
    } else if (e.name === "DebtRepaid") {
      out.deductions.push({ id: e.id, round, kind: "Debt repaid", fromCollateral: 0n, fromRetained: 0n, fromBond: 0n, toDebt: -b(e.args.amount), txHash: e.txHash, timestamp: e.timestamp });
    }
  }
  return out;
}

export type PaymentMark = "on-time" | "late" | "missed" | "pending" | "upcoming";

/** Member × round payment grid from ContributionPaid / MemberDefaulted / CollateralSeized events. */
export function paymentGrid(events: IndexedLog[], members: string[], rounds: number, currentRound: number, settledRounds: number): Map<string, PaymentMark[]> {
  const grid = new Map<string, PaymentMark[]>();
  for (const m of members) {
    grid.set(
      m.toLowerCase(),
      Array.from({ length: rounds }, (_, i) => (i + 1 <= settledRounds ? "missed" : i + 1 === currentRound ? "pending" : "upcoming")),
    );
  }
  for (const e of events) {
    if (e.name !== "ContributionPaid") continue;
    const row = grid.get(String(e.args.member).toLowerCase());
    const r = Number(e.args.round);
    if (row && r >= 1 && r <= rounds) row[r - 1] = e.args.late ? "late" : "on-time";
  }
  return grid;
}

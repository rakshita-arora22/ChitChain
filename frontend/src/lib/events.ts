import type { IndexedLog } from "../web3/indexer";

export type EventCategory = "Contributions" | "Collateral" | "Auctions" | "Dividends" | "Payouts" | "Penalties" | "Refunds" | "Lifecycle";

export interface ActivityRow {
  id: string;
  category: EventCategory;
  label: string;
  member: string | null;
  amount: bigint | null;
  round: number | null;
  timestamp: number | null;
  txHash: string;
  blockNumber: number;
  tone: "neutral" | "primary" | "success" | "warning" | "danger" | "info";
}

const big = (v: unknown) => (v === undefined ? null : BigInt(v as string));
const num = (v: unknown) => (v === undefined ? null : Number(v as string));
const str = (v: unknown) => (v === undefined ? null : String(v));

/** Turns a decoded group event into a row for history tables and feeds. */
export function toActivity(l: IndexedLog): ActivityRow | null {
  const a = l.args;
  const base = { id: l.id, timestamp: l.timestamp, txHash: l.txHash, blockNumber: l.blockNumber };
  switch (l.name) {
    case "MemberJoined":
      return { ...base, category: "Collateral", label: "Joined, collateral locked", member: str(a.member), amount: big(a.collateral), round: null, tone: "primary" };
    case "MemberLeft":
      return { ...base, category: "Refunds", label: "Left the group", member: str(a.member), amount: big(a.refunded), round: null, tone: "neutral" };
    case "MemberInvited":
      return { ...base, category: "Lifecycle", label: "Invited", member: str(a.account), amount: null, round: null, tone: "neutral" };
    case "GroupStarted":
      return { ...base, category: "Lifecycle", label: "Group started", member: null, amount: null, round: 1, tone: "success" };
    case "GroupCancelled":
      return { ...base, category: "Lifecycle", label: "Group cancelled", member: null, amount: null, round: null, tone: "danger" };
    case "GroupCompleted":
      return { ...base, category: "Lifecycle", label: "Cycle completed", member: null, amount: null, round: null, tone: "success" };
    case "ContributionPaid":
      return {
        ...base,
        category: "Contributions",
        label: a.late ? "Paid late (with penalty)" : "Paid contribution",
        member: str(a.member),
        amount: big(a.amount),
        round: num(a.round),
        tone: a.late ? "warning" : "success",
      };
    case "BidCommitted":
      return { ...base, category: "Auctions", label: "Committed a sealed bid", member: str(a.member), amount: null, round: num(a.round), tone: "primary" };
    case "BidRevealed":
      return { ...base, category: "Auctions", label: "Revealed bid", member: str(a.member), amount: big(a.discount), round: num(a.round), tone: "primary" };
    case "NoRevealPenalized":
      return { ...base, category: "Penalties", label: "Penalty: bid not revealed", member: str(a.member), amount: big(a.amount), round: num(a.round), tone: "danger" };
    case "MemberDefaulted":
      return { ...base, category: "Penalties", label: "Defaulted", member: str(a.member), amount: null, round: num(a.round), tone: "danger" };
    case "CollateralSeized": {
      const total = BigInt(a.fromCollateral as string) + BigInt(a.fromRetained as string) + BigInt(a.fromBond as string);
      return { ...base, category: "Collateral", label: "Collateral seized for missed dues", member: str(a.member), amount: total, round: num(a.round), tone: "danger" };
    }
    case "DebtRepaid":
      return { ...base, category: "Collateral", label: "Debt repaid", member: str(a.member), amount: big(a.amount), round: num(a.round), tone: "info" };
    case "RoundSettled":
      return { ...base, category: "Auctions", label: "Round settled", member: str(a.winner), amount: big(a.grossPayout), round: num(a.round), tone: "success" };
    case "DividendCredited":
      return { ...base, category: "Dividends", label: "Dividend credited to every member", member: null, amount: big(a.perMember), round: num(a.round), tone: "success" };
    case "PayoutCredited": {
      const reason = Number(a.reason);
      const labels = ["Winner payout credited", "Organizer commission", "Collateral refund", "Bond refund", "Final dust"];
      return {
        ...base,
        category: reason === 2 || reason === 3 ? "Refunds" : "Payouts",
        label: labels[reason] ?? "Payout credited",
        member: str(a.account),
        amount: big(a.amount),
        round: null,
        tone: "success",
      };
    }
    case "Withdrawn":
      return { ...base, category: "Payouts", label: "Withdrew", member: str(a.account), amount: big(a.amount), round: null, tone: "info" };
    case "FinalClaimed":
      return { ...base, category: "Payouts", label: "Final claim", member: str(a.account), amount: big(a.amount), round: null, tone: "info" };
    case "RoundStarted":
      return null; // shown by the timeline instead
    default:
      return null;
  }
}

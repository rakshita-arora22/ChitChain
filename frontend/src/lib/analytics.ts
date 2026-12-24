import type { GroupDetail } from "../data/types";
import type { IndexedLog } from "../web3/indexer";
import { GroupStatus } from "./phase";

export interface RoundRow {
  label: string;
  group: string;
  round: number;
  pot: bigint;
  gross: bigint;
  discount: bigint;
  dividendPerMember: bigint;
  eligible: number;
  committed: number;
  revealed: number;
}

export interface Analytics {
  totalCollection: bigint;
  paymentsMade: number;
  paymentsExpected: number;
  onTime: number;
  late: number;
  dividendsDistributed: bigint;
  payouts: bigint;
  outstanding: bigint;
  members: number;
  defaulted: number;
  daily: { day: string; t: number; amount: bigint }[];
  rounds: RoundRow[];
}

const initials = (s: string) =>
  s
    .split(/\s+/)
    .map((w) => w[0])
    .join("")
    .slice(0, 3)
    .toUpperCase();

/** Platform or single-group analytics, all from on-chain state and events. */
export function analytics(items: { detail: GroupDetail; events: IndexedLog[] }[], multi: boolean): Analytics {
  const a: Analytics = { totalCollection: 0n, paymentsMade: 0, paymentsExpected: 0, onTime: 0, late: 0, dividendsDistributed: 0n, payouts: 0n, outstanding: 0n, members: 0, defaulted: 0, daily: [], rounds: [] };
  const byDay = new Map<string, { t: number; amount: bigint }>();
  for (const { detail: d, events } of items) {
    const N = d.config.memberCount;
    const started = d.state.status === GroupStatus.Open || d.state.status === GroupStatus.Cancelled ? 0 : d.rounds.length + (d.state.status === GroupStatus.Active ? 1 : 0);
    a.paymentsExpected += started * d.members.length;
    a.members += d.members.length;
    a.defaulted += d.members.filter((m) => m.defaulted).length;
    a.outstanding += d.members.reduce((x, m) => x + m.debt, 0n);
    for (const r of d.rounds) {
      a.dividendsDistributed += r.dividendPerMember * BigInt(N);
      a.payouts += r.grossPayout;
    }
    const paidBy = new Map<number, Set<string>>();
    const committed = new Map<number, Set<string>>();
    const revealed = new Map<number, Set<string>>();
    const defaultedIn = new Map<string, number>();
    const add = (m: Map<number, Set<string>>, r: number, who: string) => (m.get(r) ?? m.set(r, new Set()).get(r)!).add(who.toLowerCase());
    for (const e of events) {
      const r = Number(e.args.round ?? 0);
      if (e.name === "ContributionPaid") {
        const amount = BigInt(e.args.amount as string);
        a.totalCollection += amount;
        a.paymentsMade += 1;
        if (e.args.late) a.late += 1;
        else a.onTime += 1;
        add(paidBy, r, String(e.args.member));
        const t = e.timestamp ?? 0;
        const day = new Date(t * 1000).toISOString().slice(0, 10);
        const cur = byDay.get(day) ?? { t, amount: 0n };
        cur.amount += amount;
        byDay.set(day, cur);
      }
      if (e.name === "BidCommitted") add(committed, r, String(e.args.member));
      if (e.name === "BidRevealed") add(revealed, r, String(e.args.member));
      if (e.name === "MemberDefaulted" && !defaultedIn.has(String(e.args.member).toLowerCase())) defaultedIn.set(String(e.args.member).toLowerCase(), r);
    }
    for (const r of d.rounds) {
      const final = r.round === N;
      const winnersBefore = new Set(d.rounds.filter((x) => x.round < r.round).map((x) => x.winner.toLowerCase()));
      const eligible = final
        ? 0
        : [...(paidBy.get(r.round) ?? [])].filter((who) => !winnersBefore.has(who) && !(defaultedIn.has(who) && defaultedIn.get(who)! < r.round)).length;
      a.rounds.push({
        label: multi ? `${initials(d.config.name)} R${r.round}` : `Round ${r.round}`,
        group: d.config.name,
        round: r.round,
        pot: d.state.pot,
        gross: r.grossPayout,
        discount: r.discount,
        dividendPerMember: r.dividendPerMember,
        eligible,
        committed: committed.get(r.round)?.size ?? 0,
        revealed: revealed.get(r.round)?.size ?? 0,
      });
    }
  }
  a.daily = [...byDay.entries()].sort((x, y) => x[1].t - y[1].t).map(([day, v]) => ({ day, ...v }));
  return a;
}

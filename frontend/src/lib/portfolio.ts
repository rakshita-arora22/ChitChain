import type { GroupDetail, MemberInfo } from "../data/types";
import type { IndexedLog } from "../web3/indexer";
import { toActivity, type ActivityRow } from "./events";
import { sameAddress } from "./groups";
import { GroupStatus } from "./phase";

export interface PortfolioGroup {
  detail: GroupDetail;
  events: IndexedLog[];
  member: MemberInfo | null;
  isOrganizer: boolean;
}

export interface FeedRow extends ActivityRow {
  group: string;
  groupName: string;
}

export interface PortfolioStats {
  totalContributed: bigint;
  payoutsReceived: bigint;
  dividendsEarned: bigint;
  lockedCollateral: bigint;
  /** Cumulative contributions over time, for the chart. */
  series: { t: number; cumulative: bigint; amount: bigint; group: string }[];
}

/** Dashboard figures for one account, all from on-chain state and events. */
export function portfolioStats(groups: PortfolioGroup[], account: string): PortfolioStats {
  let totalContributed = 0n;
  let payoutsReceived = 0n;
  let dividendsEarned = 0n;
  let lockedCollateral = 0n;
  const points: { t: number; amount: bigint; group: string }[] = [];
  for (const { detail, events, member } of groups) {
    for (const e of events) {
      if (e.name === "ContributionPaid" && sameAddress(String(e.args.member), account)) {
        const amount = BigInt(e.args.amount as string);
        totalContributed += amount;
        points.push({ t: e.timestamp ?? 0, amount, group: detail.config.name });
      }
      // Winner payouts credited to this account (claimable part of the gross payout).
      if (e.name === "PayoutCredited" && Number(e.args.reason) === 0 && sameAddress(String(e.args.account), account)) {
        payoutsReceived += BigInt(e.args.amount as string);
      }
    }
    if (member) {
      // Every member receives each settled round's dividend.
      for (const r of detail.rounds) dividendsEarned += r.dividendPerMember;
      if (detail.state.status === GroupStatus.Open || detail.state.status === GroupStatus.Active) {
        lockedCollateral += member.collateral + member.retainedSecurity;
      }
    }
  }
  points.sort((a, b) => a.t - b.t);
  let run = 0n;
  const series = points.map((p) => ((run += p.amount), { ...p, cumulative: run }));
  return { totalContributed, payoutsReceived, dividendsEarned, lockedCollateral, series };
}

export function feed(groups: { detail: GroupDetail; events: IndexedLog[] }[], limit = 12): FeedRow[] {
  const rows: FeedRow[] = [];
  for (const { detail, events } of groups) {
    for (const e of events) {
      const a = toActivity(e);
      if (a) rows.push({ ...a, group: detail.address, groupName: detail.config.name });
    }
  }
  rows.sort((a, b) => b.blockNumber - a.blockNumber || b.id.localeCompare(a.id));
  return rows.slice(0, limit);
}

export type Health = { label: "Healthy" | "Defaults" | "Shortfall"; tone: "success" | "warning" | "danger"; detail: string };

export function groupHealth(g: GroupDetail): Health {
  const defaults = g.members.filter((m) => m.defaulted).length;
  const shortfall = g.rounds.reduce((a, r) => a + r.shortfall, 0n);
  if (shortfall > 0n) return { label: "Shortfall", tone: "danger", detail: `${defaults} defaulted · uncovered dues in past rounds` };
  if (defaults > 0) return { label: "Defaults", tone: "warning", detail: `${defaults} member${defaults === 1 ? "" : "s"} defaulted, fully covered by collateral` };
  return { label: "Healthy", tone: "success", detail: "Every payment made or covered" };
}

export function timeAgo(ts: number | null, now: number): string {
  if (!ts) return "";
  const s = Math.max(0, now - ts);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

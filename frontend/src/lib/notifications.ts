import { formatUSDC } from "./money";
import { phaseAt, sameAddress } from "./groups";
import { GroupStatus, Phase } from "./phase";
import type { PortfolioGroup } from "./portfolio";

export interface Notification {
  id: string;
  kind: "deadline" | "event";
  tone: "primary" | "success" | "warning" | "danger" | "info";
  title: string;
  body: string;
  group: string;
  groupName: string;
  href: string;
  /** Unix seconds: when it happened, or the deadline for live items. */
  at: number;
  /** Deadline items show a countdown to this. */
  deadline?: number;
}

/**
 * Notifications are derived on the client from on-chain state and events:
 * live items from the current phase, history items from events about you.
 */
export function deriveNotifications(groups: PortfolioGroup[], account: string, now: number): Notification[] {
  const out: Notification[] = [];
  for (const g of groups) {
    const d = g.detail;
    const s = d.state;
    const base = `/app/groups/${d.address}`;
    const name = d.config.name;
    const m = g.member;
    const add = (n: Omit<Notification, "group" | "groupName">) => out.push({ ...n, group: d.address, groupName: name });

    if (s.status === GroupStatus.Active) {
      const phase = phaseAt(d, now);
      const r = s.currentRound;
      const mine = d.commits.find((c) => sameAddress(c.account, account));
      if (m && !m.paidCurrentRound && phase === Phase.Contribution)
        add({ id: `${d.address}:${r}:due`, kind: "deadline", tone: "warning", title: "Contribution due", body: `Round ${r}: pay before the window closes to avoid the late penalty.`, href: `${base}?tab=contributions`, at: now, deadline: s.contributionEnd });
      if (m && !m.paidCurrentRound && phase === Phase.Grace)
        add({ id: `${d.address}:${r}:late`, kind: "deadline", tone: "danger", title: "Payment is late", body: `Round ${r}: pay ${formatUSDC(d.config.latePenalty)} mUSDC penalty extra, or you'll default at settlement.`, href: `${base}?tab=contributions`, at: now, deadline: s.graceEnd });
      if (m && phase === Phase.Commit && m.paidCurrentRound && !m.hasWon && !m.defaulted && !mine)
        add({ id: `${d.address}:${r}:commit`, kind: "deadline", tone: "primary", title: "Commit phase open", body: `Round ${r} auction: place a sealed bid for the ${formatUSDC(s.pot, { digits: 0 })} mUSDC pot.`, href: `${base}/auction`, at: now, deadline: s.commitEnd });
      if (mine && !mine.revealed && phase === Phase.Reveal)
        add({ id: `${d.address}:${r}:reveal`, kind: "deadline", tone: "warning", title: "Reveal your bid", body: `Round ${r}: reveal before the window closes or the no-reveal penalty applies.`, href: `${base}/auction`, at: now, deadline: s.revealEnd });
      if (phase === Phase.AwaitingSettlement)
        add({ id: `${d.address}:${r}:settle`, kind: "deadline", tone: "success", title: "Settlement available", body: `Round ${r} is ready. Anyone can settle it.`, href: base, at: s.revealEnd });
    }
    if (s.status === GroupStatus.Open && g.isOrganizer && s.joinedCount === d.config.memberCount)
      add({ id: `${d.address}:full`, kind: "deadline", tone: "success", title: "Every seat is filled", body: "Start the cycle when you're ready.", href: base, at: now });
    if (s.status === GroupStatus.Completed && m && !m.finalClaimed)
      add({ id: `${d.address}:claim`, kind: "deadline", tone: "success", title: "Make your final claim", body: "The cycle is complete. Collect your collateral, retained security and leftover credit.", href: `${base}?tab=payouts`, at: now });

    for (const e of g.events) {
      const who = String(e.args.member ?? e.args.account ?? e.args.winner ?? "");
      const t = e.timestamp ?? 0;
      const r = Number(e.args.round ?? 0);
      if (e.name === "RoundSettled" && sameAddress(String(e.args.winner), account))
        add({ id: e.id, kind: "event", tone: "success", title: `You won round ${r}`, body: `Gross payout ${formatUSDC(BigInt(e.args.grossPayout as string))} mUSDC at a ${formatUSDC(BigInt(e.args.discount as string))} mUSDC discount.`, href: `${base}?tab=payouts`, at: t });
      else if (e.name === "RoundSettled" && m)
        add({ id: e.id, kind: "event", tone: "info", title: `Round ${r} settled`, body: `Dividend of ${formatUSDC(BigInt(e.args.dividendPerMember as string))} mUSDC credited to every member.`, href: `${base}?tab=auctions`, at: t });
      if (e.name === "MemberDefaulted" && sameAddress(who, account))
        add({ id: e.id, kind: "event", tone: "danger", title: `You defaulted in round ${r}`, body: "Your dues were recovered from collateral. You can still pay, but can't bid again this cycle.", href: `${base}?tab=collateral`, at: t });
      if (e.name === "NoRevealPenalized" && sameAddress(who, account))
        add({ id: e.id, kind: "event", tone: "danger", title: "No-reveal penalty charged", body: `${formatUSDC(BigInt(e.args.amount as string))} mUSDC in round ${r}, because a committed bid wasn't revealed.`, href: `${base}?tab=collateral`, at: t });
      if (e.name === "MemberJoined" && g.isOrganizer)
        add({ id: e.id, kind: "event", tone: "primary", title: "New member joined", body: `Seat #${e.args.joinOrder} is taken.`, href: `${base}?tab=members`, at: t });
    }
  }
  return out.sort((a, b) => (a.kind === b.kind ? (a.kind === "deadline" ? (a.deadline ?? a.at) - (b.deadline ?? b.at) : b.at - a.at) : a.kind === "deadline" ? -1 : 1));
}

const key = (account: string) => `chitchain:notifications-read:${account.toLowerCase()}`;

export function readSeen(account: string): Set<string> {
  try {
    return new Set(JSON.parse(localStorage.getItem(key(account)) ?? "[]") as string[]);
  } catch {
    return new Set();
  }
}

export function markSeen(account: string, ids: string[]) {
  const s = readSeen(account);
  ids.forEach((i) => s.add(i));
  try {
    localStorage.setItem(key(account), JSON.stringify([...s].slice(-500)));
  } catch {
    /* storage unavailable */
  }
  window.dispatchEvent(new Event("chitchain:notifications-seen"));
}

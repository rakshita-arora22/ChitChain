import type { GroupSummary } from "../data/types";
import { GroupStatus, Phase } from "./phase";

/** 0..1: share of rounds settled (Open groups: share of seats filled). */
export function groupProgress(g: GroupSummary): number {
  const s = g.state;
  if (s.status === GroupStatus.Open) return s.joinedCount / g.config.memberCount;
  if (s.status === GroupStatus.Completed) return 1;
  if (s.status === GroupStatus.Cancelled) return 0;
  return (s.currentRound - 1) / s.totalRounds;
}

/** Why the connected account can't join, or null if it can. */
export function joinBlockReason(
  g: GroupSummary,
  ctx: { account: string | null; isMember?: boolean; isInvited?: boolean },
): string | null {
  if (g.state.status !== GroupStatus.Open) return g.state.status === GroupStatus.Cancelled ? "Cancelled" : "Already started";
  if (g.state.joinedCount >= g.config.memberCount) return "Group is full";
  if (!ctx.account) return "Connect a wallet to join";
  if (ctx.account.toLowerCase() === g.organizer.toLowerCase()) return "You're the organizer";
  if (ctx.isMember) return "You've joined";
  if (g.config.inviteOnly && ctx.isInvited === false) return "Invite only";
  return null;
}

/** The end of the phase the group is in now (unix seconds), if it has one. */
export function phaseEnd(g: GroupSummary): number | null {
  const s = g.state;
  switch (s.phase) {
    case Phase.Contribution:
      return s.contributionEnd;
    case Phase.Grace:
      return s.graceEnd;
    case Phase.Commit:
      return s.commitEnd;
    case Phase.Reveal:
      return s.revealEnd;
    default:
      return null;
  }
}

/**
 * The phase at chain time `now`. Phases are derived from timestamps, so the
 * UI can move to the next phase the moment a countdown ends, before the next
 * poll arrives.
 */
export function phaseAt(g: GroupSummary, now: number): Phase {
  const s = g.state;
  if (s.status !== GroupStatus.Active) return s.phase;
  const final = s.currentRound === s.totalRounds;
  if (now < s.contributionEnd) return Phase.Contribution;
  if (now < s.graceEnd) return Phase.Grace;
  if (final) return Phase.AwaitingSettlement;
  if (now < s.commitEnd) return Phase.Commit;
  if (now < s.revealEnd) return Phase.Reveal;
  return Phase.AwaitingSettlement;
}

export function sameAddress(a?: string | null, b?: string | null): boolean {
  return !!a && !!b && a.toLowerCase() === b.toLowerCase();
}

/** Mirrors IChitGroup.Phase / Status. */
export enum Phase {
  Open = 0,
  Contribution = 1,
  Grace = 2,
  Commit = 3,
  Reveal = 4,
  AwaitingSettlement = 5,
  Completed = 6,
  Cancelled = 7,
}

export enum GroupStatus {
  Open = 0,
  Active = 1,
  Completed = 2,
  Cancelled = 3,
}

export type Tone = "neutral" | "primary" | "success" | "warning" | "danger" | "info";

export const PHASE_LABEL: Record<Phase, string> = {
  [Phase.Open]: "Recruiting",
  [Phase.Contribution]: "Contribution",
  [Phase.Grace]: "Grace period",
  [Phase.Commit]: "Commit bids",
  [Phase.Reveal]: "Reveal bids",
  [Phase.AwaitingSettlement]: "Ready to settle",
  [Phase.Completed]: "Completed",
  [Phase.Cancelled]: "Cancelled",
};

export const PHASE_TONE: Record<Phase, Tone> = {
  [Phase.Open]: "info",
  [Phase.Contribution]: "primary",
  [Phase.Grace]: "warning",
  [Phase.Commit]: "primary",
  [Phase.Reveal]: "primary",
  [Phase.AwaitingSettlement]: "success",
  [Phase.Completed]: "neutral",
  [Phase.Cancelled]: "danger",
};

export const STATUS_LABEL: Record<GroupStatus, string> = {
  [GroupStatus.Open]: "Open",
  [GroupStatus.Active]: "Active",
  [GroupStatus.Completed]: "Completed",
  [GroupStatus.Cancelled]: "Cancelled",
};

export const STATUS_TONE: Record<GroupStatus, Tone> = {
  [GroupStatus.Open]: "info",
  [GroupStatus.Active]: "success",
  [GroupStatus.Completed]: "neutral",
  [GroupStatus.Cancelled]: "danger",
};

export type MemberStatus = "Active" | "Payment Due" | "Grace Period" | "Defaulted" | "Settled";

export const MEMBER_STATUS_TONE: Record<MemberStatus, Tone> = {
  Active: "success",
  "Payment Due": "warning",
  "Grace Period": "warning",
  Defaulted: "danger",
  Settled: "neutral",
};

/**
 * Per-member status derived from the group phase plus the member's state
 * (spec 4.3: the contract exposes the phase; the frontend derives this).
 */
export function memberStatus(phase: Phase, m: { defaulted: boolean; paidCurrentRound: boolean }): MemberStatus {
  if (m.defaulted) return "Defaulted";
  if (phase === Phase.Completed || phase === Phase.Cancelled) return "Settled";
  if (phase === Phase.Contribution && !m.paidCurrentRound) return "Payment Due";
  if (phase === Phase.Grace && !m.paidCurrentRound) return "Grace Period";
  // Past grace and unpaid: settlement will default them, nothing can change that.
  if (!m.paidCurrentRound && phase >= Phase.Commit && phase <= Phase.AwaitingSettlement) return "Defaulted";
  return "Active";
}

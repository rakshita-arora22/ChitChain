import { parseUnits } from "ethers";

/** mUSDC (6 decimals) */
export const usdc = (n: string | number) => parseUnits(String(n), 6);

/**
 * Demo preset (spec Section 5): contribution 60s, grace 30s, commit 45s,
 * reveal 45s, so one auction round takes 3 minutes and the final round 90s.
 * The frontend's "Demo preset" button must use the same durations.
 */
export const DEMO_DURATIONS = {
  contributionWindow: 60,
  gracePeriod: 30,
  commitDuration: 45,
  revealDuration: 45,
} as const;

export function demoGroupConfig(token: string, memberCount: number) {
  return {
    name: "Demo Circle",
    description: "Seeded demo group on the demo preset: 3-minute rounds.",
    inviteOnly: false,
    token,
    contributionAmount: usdc(100),
    memberCount,
    collateralAmount: usdc(100),
    organizerBond: usdc(50),
    maxDiscountBps: 2000, // 20% of pot
    commissionBps: 500, // 5% of the winning discount
    winnerRetentionBps: 2000, // 20% of gross payout held as security
    latePenalty: usdc(5),
    noRevealPenalty: usdc(10),
    ...DEMO_DURATIONS,
  };
}

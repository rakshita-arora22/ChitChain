import { Contract, ZeroAddress, type JsonRpcSigner } from "ethers";
import { ABIS, DEPLOYMENT, INTERFACES } from "../config/contracts";
import type { GroupConfig } from "../data/types";
import { formatUSDC } from "../lib/money";
import { readProvider } from "./provider";
import { TIME_READ } from "../config/chains";
import type { TxRequest } from "./tx";

/**
 * Builders for every transaction the app sends. Pages pass these to
 * useTx().run(); the tx manager handles review, approval, signing and status.
 */
const usd = (v: bigint) => `${formatUSDC(v)} mUSDC`;
const group = (address: string, s: JsonRpcSigner) => new Contract(address, ABIS.ChitGroup, s);

// Without a deployment (demo mode) requests are still built so the UI can show
// them; the tx manager refuses to send anything in demo mode.
function tokenAddress(): string {
  return DEPLOYMENT?.contracts.MockUSDC.address ?? ZeroAddress;
}

export function joinTx(address: string, cfg: GroupConfig, seat: number): TxRequest {
  return {
    title: "Join group",
    description: `Take seat #${seat} in ${cfg.name}. Your collateral stays in the contract and comes back at the end of the cycle.`,
    review: [
      { label: "Collateral deposit", value: usd(cfg.collateralAmount) },
      { label: "Contribution per round", value: usd(cfg.contributionAmount) },
      { label: "Rounds", value: String(cfg.memberCount) },
    ],
    approve: { token: tokenAddress(), spender: address, amount: cfg.collateralAmount, label: `Approve ${usd(cfg.collateralAmount)} collateral` },
    send: (s) => group(address, s).join(),
    successTitle: "You've joined",
    successMessage: "Your seat is reserved. The cycle starts when every seat is filled and the organizer starts it.",
    confirmLabel: "Join",
  };
}

export function leaveTx(address: string, collateral: bigint): TxRequest {
  return {
    title: "Leave group",
    description: "You can leave only before the group starts. Your collateral is refunded to your withdrawable balance.",
    review: [{ label: "Refund", value: usd(collateral) }],
    send: (s) => group(address, s).leave(),
    successTitle: "You've left the group",
    successMessage: "Withdraw your refund any time.",
    confirmLabel: "Leave",
  };
}

export function startTx(address: string): TxRequest {
  return {
    title: "Start the cycle",
    description: "Round 1's contribution window opens immediately. This can't be undone.",
    send: (s) => group(address, s).start(),
    successTitle: "Round 1 has started",
    confirmLabel: "Start",
  };
}

export function cancelTx(address: string, members: number, bond: bigint): TxRequest {
  return {
    title: "Cancel group",
    description: "Every member's collateral and your bond are refunded. The group can't be reopened.",
    review: [
      { label: "Members refunded", value: String(members) },
      { label: "Bond refunded to you", value: usd(bond) },
    ],
    send: (s) => group(address, s).cancel(),
    successTitle: "Group cancelled",
    confirmLabel: "Cancel group",
  };
}

export function addInviteesTx(address: string, invitees: string[]): TxRequest {
  return {
    title: "Add invitees",
    review: [{ label: "Addresses", value: String(invitees.length) }],
    send: (s) => group(address, s).addInvitees(invitees),
    successTitle: "Invitees added",
    confirmLabel: "Add",
  };
}

export function contributeTx(address: string, account: string, due: bigint, late: boolean, credit: bigint, penalty: bigint): TxRequest {
  return {
    title: late ? "Pay contribution (late)" : "Pay contribution",
    description: late ? "The grace period is on, so the late penalty is added. It's shared with all members as dividend." : undefined,
    review: [
      ...(credit > 0n ? [{ label: "Dividend credit applied", value: `−${usd(credit)}` }] : []),
      ...(late ? [{ label: "Late penalty", value: usd(penalty) }] : []),
      { label: "You pay", value: usd(due) },
    ],
    approve: {
      token: tokenAddress(),
      spender: address,
      // Read fresh at send time: the due grows if grace starts while the dialog is open.
      amount: async () => new Contract(address, ABIS.ChitGroup, readProvider()).amountDue(account, TIME_READ) as Promise<bigint>,
    },
    send: (s) => group(address, s).contribute(),
    successTitle: "Contribution paid",
    confirmLabel: "Pay",
  };
}

export function commitTx(address: string, commitment: string, round: number): TxRequest {
  return {
    title: "Submit sealed bid",
    description: "Only this hash goes on-chain. Your discount stays on your device until you reveal.",
    review: [
      { label: "Round", value: String(round) },
      { label: "Commitment", value: `${commitment.slice(0, 10)}…${commitment.slice(-8)}` },
    ],
    send: (s) => group(address, s).commitBid(commitment),
    successTitle: "Bid sealed",
    successMessage: "Keep your reveal key safe. You'll need it in the reveal phase.",
    confirmLabel: "Submit",
  };
}

export function revealTx(address: string, discount: bigint, salt: string): TxRequest {
  return {
    title: "Reveal bid",
    review: [{ label: "Your discount", value: usd(discount) }],
    send: (s) => group(address, s).revealBid(discount, salt),
    successTitle: "Bid revealed",
    successMessage: "The highest revealed discount wins when the round is settled.",
    confirmLabel: "Reveal",
  };
}

export function settleTx(address: string, round: number): TxRequest {
  return {
    title: `Settle round ${round}`,
    description: "Anyone can settle once the reveal phase ends. This picks the winner, applies penalties and starts the next round.",
    send: (s) => group(address, s).settleRound(),
    successTitle: `Round ${round} settled`,
    confirmLabel: "Settle",
  };
}

export function withdrawTx(address: string, amount: bigint): TxRequest {
  return {
    title: "Withdraw",
    review: [{ label: "Amount", value: usd(amount) }],
    send: (s) => group(address, s).withdraw(),
    successTitle: "Withdrawn",
    successMessage: `${usd(amount)} sent to your wallet.`,
    confirmLabel: "Withdraw",
  };
}

export function claimFinalTx(address: string, estimate: bigint | null): TxRequest {
  return {
    title: "Final claim",
    description: "Moves your remaining collateral, retained security, leftover credit and recovery share to your withdrawable balance.",
    review: estimate !== null ? [{ label: "Estimated", value: usd(estimate) }] : undefined,
    send: (s) => group(address, s).claimFinal(),
    successTitle: "Final claim done",
    successMessage: "Now withdraw it to your wallet.",
    confirmLabel: "Claim",
  };
}

export function faucetTx(): TxRequest {
  return {
    title: "Get test mUSDC",
    description: "Mints 10,000 Mock USD Coin to your wallet. It has no value. Once per hour.",
    send: (s) => new Contract(tokenAddress(), ABIS.MockUSDC, s).faucet(),
    successTitle: "10,000 mUSDC received",
    confirmLabel: "Get mUSDC",
  };
}

export interface CreateGroupInput {
  name: string;
  description: string;
  inviteOnly: boolean;
  contributionAmount: bigint;
  memberCount: number;
  collateralAmount: bigint;
  organizerBond: bigint;
  maxDiscountBps: number;
  commissionBps: number;
  winnerRetentionBps: number;
  latePenalty: bigint;
  noRevealPenalty: bigint;
  contributionWindow: number;
  gracePeriod: number;
  commitDuration: number;
  revealDuration: number;
}

export function createGroupTx(input: CreateGroupInput, invitees: string[], onCreated: (address: string) => void): TxRequest {
  const factory = DEPLOYMENT?.contracts.ChitFactory.address ?? ZeroAddress;
  const cfg = { ...input, token: tokenAddress() };
  return {
    title: "Deploy group contract",
    description: "Creates your chit fund as its own contract. Its rules can never be changed afterwards.",
    review: [
      { label: "Name", value: input.name },
      { label: "Members", value: String(input.memberCount) },
      { label: "Contribution", value: usd(input.contributionAmount) },
      { label: "Your bond", value: usd(input.organizerBond) },
    ],
    approve: input.organizerBond > 0n ? { token: tokenAddress(), spender: factory, amount: input.organizerBond, label: `Approve ${usd(input.organizerBond)} bond` } : undefined,
    send: (s) => new Contract(factory, ABIS.ChitFactory, s).createGroup(cfg, invitees),
    onConfirmed: (rc) => {
      for (const log of rc.logs) {
        try {
          const parsed = INTERFACES.ChitFactory.parseLog(log);
          if (parsed?.name === "GroupCreated") return onCreated(parsed.args.group as string);
        } catch {
          /* other contract's log */
        }
      }
    },
    successTitle: "Group deployed",
    successMessage: "Your chit fund is live. Share the link so members can join.",
    confirmLabel: "Deploy",
  };
}

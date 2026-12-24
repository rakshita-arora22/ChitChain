import { INTERFACES } from "../config/contracts";
import { TARGET_CHAIN } from "../config/chains";

export type ErrorKind = "rejected" | "revert" | "funds" | "network" | "unknown";

export interface DecodedError {
  kind: ErrorKind;
  /** Custom error name when the contract reverted, e.g. "AlreadyPaid". */
  name?: string;
  message: string;
}

/** Plain-English messages for every custom error the contracts can revert with. */
export const ERROR_MESSAGES: Record<string, string> = {
  // configuration
  InvalidToken: "The token address is invalid.",
  InvalidName: "The group name must be 1 to 64 characters.",
  DescriptionTooLong: "The description is too long (512 characters at most).",
  InvalidContribution: "The contribution amount must be greater than zero.",
  InvalidMemberCount: "A group needs between 3 and 20 members.",
  CollateralTooLow: "Collateral must be at least the contribution amount.",
  AmountTooLarge: "One of the amounts is too large.",
  InvalidMaxDiscount: "The maximum discount must be between 0.01% and 50% of the pot.",
  InvalidCommission: "Organizer commission can be at most 20% of the discount.",
  InvalidRetention: "Winner retention can be at most 100%.",
  InvalidDuration: "Each window must be between 1 second and 30 days (grace may be 0).",
  InvalidOrganizer: "The organizer address is invalid.",
  InviteesNotAllowed: "Invitees can only be added to an invite-only group.",
  TooManyInvitees: "Add at most 100 invitees at a time.",
  InvalidInvitee: "An invitee address is invalid (or is the organizer).",
  // lifecycle
  NotOrganizer: "Only the group's organizer can do this.",
  NotMember: "You're not a member of this group.",
  OrganizerCannotJoin: "The organizer can't be a member of their own group.",
  AlreadyMember: "You've already joined this group.",
  GroupFull: "This group is already full.",
  GroupNotFull: "The group can start only when every seat is filled.",
  NotInvited: "This group is invite-only and your address isn't on the list.",
  WrongPhase: "That action isn't available in the current phase. The page will refresh.",
  // contributions and auction
  AlreadyPaid: "You've already paid this round's contribution.",
  AlreadyWon: "You've already won a round, so you can't bid again.",
  NotEligible: "You can't bid this round (unpaid, or defaulted earlier).",
  InvalidCommitment: "The bid commitment is empty.",
  NoCommitment: "You didn't commit a bid this round.",
  AlreadyRevealed: "You've already revealed your bid.",
  CommitmentMismatch: "The amount or secret doesn't match your commitment. Check your reveal key.",
  DiscountTooHigh: "The discount is above the group's maximum.",
  // payouts
  NothingToWithdraw: "You have nothing to withdraw.",
  AlreadyClaimed: "You've already made your final claim.",
  // factory
  NotGroup: "Only a ChitChain group can call this.",
  InvalidImplementation: "The factory implementation is invalid.",
  // token
  FaucetCooldown: "You've used the faucet in the last hour. Try again later.",
  ERC20InsufficientAllowance: "Token approval is too low. Approve first, then try again.",
  ERC20InsufficientBalance: "You don't have enough mUSDC. Use the faucet to get test tokens.",
  OwnableUnauthorizedAccount: "Only the token owner can do this.",
  ReentrancyGuardReentrantCall: "Reentrant call blocked.",
  InvalidInitialization: "This contract is already initialized.",
  SafeERC20FailedOperation: "The token transfer failed.",
};

const PHASE_NAMES = ["Open", "Contribution", "Grace", "Commit", "Reveal", "Awaiting settlement", "Completed", "Cancelled"];

function findRevertData(err: unknown): string | null {
  // ethers v6 puts revert data in different places depending on where it failed.
  const seen = new Set<unknown>();
  const stack: unknown[] = [err];
  while (stack.length) {
    const e = stack.pop() as Record<string, unknown> | null;
    if (!e || typeof e !== "object" || seen.has(e)) continue;
    seen.add(e);
    const d = e.data;
    if (typeof d === "string" && /^0x[0-9a-fA-F]{8}/.test(d)) return d;
    for (const k of ["error", "info", "data", "cause", "revert"]) if (e[k] && typeof e[k] === "object") stack.push(e[k]);
  }
  return null;
}

function decodeData(data: string): { name: string; args: readonly unknown[] } | null {
  for (const iface of [INTERFACES.ChitGroup, INTERFACES.ChitFactory, INTERFACES.MockUSDC]) {
    try {
      const parsed = iface.parseError(data);
      if (parsed) return { name: parsed.name, args: parsed.args };
    } catch {
      /* try next */
    }
  }
  return null;
}

/** Every message string nested anywhere in a wallet/RPC error (MetaMask wraps the node's real reason several levels deep). */
function nestedMessages(err: unknown): string {
  const out: string[] = [];
  const seen = new Set<unknown>();
  const stack: unknown[] = [err];
  while (stack.length) {
    const e = stack.pop() as Record<string, unknown> | null;
    if (!e || typeof e !== "object" || seen.has(e)) continue;
    seen.add(e);
    for (const k of ["shortMessage", "message", "reason"]) if (typeof e[k] === "string") out.push(e[k] as string);
    for (const k of ["error", "info", "data", "cause", "payload", "originalError"]) if (e[k] && typeof e[k] === "object") stack.push(e[k]);
  }
  return out.join(" | ");
}

export function isUserRejection(err: unknown): boolean {
  const e = err as { code?: unknown; info?: { error?: { code?: unknown } }; message?: string };
  return (
    e?.code === "ACTION_REJECTED" ||
    e?.code === 4001 ||
    e?.info?.error?.code === 4001 ||
    /user (rejected|denied)/i.test(e?.message ?? "")
  );
}

export function decodeError(err: unknown): DecodedError {
  if (isUserRejection(err)) return { kind: "rejected", message: "You cancelled the request in your wallet." };

  const data = findRevertData(err);
  if (data) {
    const parsed = decodeData(data);
    if (parsed) {
      let message = ERROR_MESSAGES[parsed.name] ?? `The contract rejected this (${parsed.name}).`;
      if (parsed.name === "WrongPhase") {
        const [, actual] = parsed.args as [bigint, bigint];
        message = `That isn't possible right now: the group is in the ${PHASE_NAMES[Number(actual)] ?? "current"} phase.`;
      }
      if (parsed.name === "FaucetCooldown") {
        const [at] = parsed.args as [bigint];
        message = `Faucet cooldown: try again after ${new Date(Number(at) * 1000).toLocaleTimeString()}.`;
      }
      return { kind: "revert", name: parsed.name, message };
    }
  }

  const e = err as { code?: string; shortMessage?: string; message?: string };
  const text = nestedMessages(err);
  const local = TARGET_CHAIN.faucet === null;
  if (e?.code === "INSUFFICIENT_FUNDS" || /insufficient funds/i.test(text)) {
    const sym = TARGET_CHAIN.nativeCurrency.symbol;
    return {
      kind: "funds",
      message: local
        ? `Not enough ${sym} for gas. Use one of the funded test accounts printed by the local node.`
        : `Not enough ${sym} to pay for gas. Get test ${sym} from the faucet.`,
    };
  }
  // A restarted local chain leaves MetaMask with stale nonces and block numbers.
  if (/nonce too (high|low)|invalid nonce|nonce has already been used/i.test(text)) {
    return {
      kind: "network",
      message: local
        ? "Your wallet's transaction count is from an old chain (the local node was restarted). In MetaMask: Settings → Advanced → Clear activity tab data, then try again."
        : "Your wallet's transaction count is out of sync. In MetaMask: Settings → Advanced → Clear activity tab data, then try again.",
    };
  }
  if (/invalid block tag|unknown block|header not found|block number.*(higher|greater|ahead)|could not coalesce/i.test(text)) {
    return {
      kind: "network",
      message: local
        ? "MetaMask still has the old local chain cached. In MetaMask: Settings → Advanced → Clear activity tab data, switch to another network and back to Hardhat Local, then try again."
        : "Your wallet returned an unexpected error. Switch networks in your wallet and back, then try again.",
    };
  }
  if (/execution reverted|reverted/i.test(text)) {
    return { kind: "revert", message: "The contract rejected this transaction. Refresh the page: the round may have moved on." };
  }
  if (e?.code === "NETWORK_ERROR" || e?.code === "TIMEOUT" || /failed to fetch|network|timeout/i.test(text)) {
    return { kind: "network", message: "Couldn't reach the network. Check your connection and try again." };
  }
  return { kind: "unknown", message: e?.shortMessage || "Something went wrong. Please try again." };
}

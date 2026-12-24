import type { GroupStatus, Phase } from "../lib/phase";
import type { IndexedLog } from "../web3/indexer";

export interface GroupConfig {
  name: string;
  description: string;
  inviteOnly: boolean;
  token: string;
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

export interface GroupState {
  status: GroupStatus;
  phase: Phase;
  currentRound: number;
  totalRounds: number;
  roundStart: number;
  contributionEnd: number;
  graceEnd: number;
  commitEnd: number;
  revealEnd: number;
  joinedCount: number;
  pot: bigint;
  bondRemaining: bigint;
  roundFunds: bigint;
  penaltiesPool: bigint;
  carriedDust: bigint;
  recoveryPool: bigint;
  /** Timestamp of the block the state was read at. */
  blockTimestamp: number;
}

export interface GroupSummary {
  address: string;
  organizer: string;
  config: GroupConfig;
  state: GroupState;
}

export interface MemberInfo {
  account: string;
  joinOrder: number;
  collateral: bigint;
  retainedSecurity: bigint;
  credit: bigint;
  debt: bigint;
  defaulted: boolean;
  hasWon: boolean;
  wonRound: number;
  paidCurrentRound: boolean;
  finalClaimed: boolean;
}

export interface RoundResult {
  round: number;
  winner: string;
  discount: bigint;
  commission: bigint;
  dividendPerMember: bigint;
  grossPayout: bigint;
  retained: bigint;
  shortfall: bigint;
  settled: boolean;
}

/** Commitments for the current round: who committed and in what order, never amounts before reveal. */
export interface CommitView {
  account: string;
  seq: number;
  revealed: boolean;
  /** Only set after reveal. */
  discount: bigint | null;
}

export interface GroupDetail extends GroupSummary {
  members: MemberInfo[];
  rounds: RoundResult[]; // settled rounds, oldest first
  commits: CommitView[]; // current round, by seq
  maxDiscount: bigint;
  recoveryShare: bigint;
  /** Block to start scanning this group's events from. */
  startBlock: number;
}

/** What the connected account can do in a group right now. */
export interface AccountView {
  isMember: boolean;
  isOrganizer: boolean;
  isInvited: boolean;
  amountDue: bigint;
  withdrawable: bigint;
  eligibleToBid: boolean;
  tokenBalance: bigint;
  /** 0 = the mUSDC faucet can be used now; otherwise the unix time it reopens. */
  faucetAvailableAt: number;
  /** Current-round commitment hash (zero hash if none). */
  commitment: string;
}

export interface TokenInfo {
  balance: bigint;
  faucetAvailableAt: number;
}

export interface MyGroups {
  member: string[];
  organizer: string[];
}

/**
 * Pages read data only through this interface. LiveDataSource reads the
 * contracts; DemoDataSource (Settings → Demo mode) serves sample data. The
 * two are never mixed.
 */
export interface ChitDataSource {
  readonly kind: "live" | "demo";
  listGroups(): Promise<GroupSummary[]>;
  getGroup(address: string): Promise<GroupDetail>;
  getAccountView(address: string, account: string): Promise<AccountView>;
  myGroups(account: string): Promise<MyGroups>;
  getEvents(address: string, fromBlock: number): Promise<IndexedLog[]>;
  tokenInfo(account: string): Promise<TokenInfo>;
}

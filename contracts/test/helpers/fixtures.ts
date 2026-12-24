import { expect } from "chai";
import { ethers } from "hardhat";
import { time } from "@nomicfoundation/hardhat-network-helpers";
import type { HardhatEthersSigner } from "@nomicfoundation/hardhat-ethers/signers";
import type { ChitFactory, ChitGroup, MockUSDC } from "../../typechain-types";
import type { IChitGroup } from "../../typechain-types/contracts/ChitGroup";

export type Signer = HardhatEthersSigner;
export type Config = IChitGroup.GroupConfigStruct;

/** mUSDC has 6 decimals: U(1000) = 1,000 mUSDC in token units. */
export const U = (n: number | bigint) => BigInt(n) * 10n ** 6n;

export const Phase = {
  Open: 0n,
  Contribution: 1n,
  Grace: 2n,
  Commit: 3n,
  Reveal: 4n,
  AwaitingSettlement: 5n,
  Completed: 6n,
  Cancelled: 7n,
} as const;

export const Status = { Open: 0n, Active: 1n, Completed: 2n, Cancelled: 3n } as const;

export const Reason = {
  WinnerPayout: 0n,
  Commission: 1n,
  CollateralRefund: 2n,
  BondRefund: 3n,
  FinalDust: 4n,
} as const;

/**
 * Default test group: the README worked example.
 * N = 5, C = 1,000, pot = 5,000; max discount 20% (1,000); commission 5% of
 * the discount; 20% of the winner's gross payout retained.
 */
export function baseConfig(token: string, overrides: Partial<Config> = {}): Config {
  return {
    name: "Test Chit",
    description: "A test group",
    inviteOnly: false,
    token,
    contributionAmount: U(1000),
    memberCount: 5,
    collateralAmount: U(1000),
    organizerBond: U(500),
    maxDiscountBps: 2000,
    commissionBps: 500,
    winnerRetentionBps: 2000,
    latePenalty: U(10),
    noRevealPenalty: U(20),
    contributionWindow: 60,
    gracePeriod: 30,
    commitDuration: 45,
    revealDuration: 45,
    ...overrides,
  };
}

export interface Core {
  deployer: Signer;
  organizer: Signer;
  members: Signer[]; // 20 signers available as members
  outsider: Signer;
  usdc: MockUSDC;
  impl: ChitGroup;
  factory: ChitFactory;
}

/** Deploys MockUSDC, the ChitGroup implementation and the factory; funds 23 accounts. */
export async function deployCore(): Promise<Core> {
  const signers = await ethers.getSigners();
  const [deployer, organizer] = signers;
  const members = signers.slice(2, 22);
  const outsider = signers[22];
  const usdc = await ethers.deployContract("MockUSDC");
  const impl = await ethers.deployContract("ChitGroup");
  const factory = await ethers.deployContract("ChitFactory", [await impl.getAddress()]);
  for (const s of [organizer, ...members, outsider]) await usdc.mint(s.address, U(10_000_000));
  return { deployer, organizer, members, outsider, usdc, impl, factory };
}

/** Organizer approves the bond and creates a group. Returns the group contract. */
export async function createGroup(
  core: Core,
  overrides: Partial<Config> = {},
  invitees: string[] = [],
  organizer: Signer = core.organizer,
): Promise<ChitGroup> {
  const cfg = baseConfig(await core.usdc.getAddress(), overrides);
  await core.usdc.connect(organizer).approve(await core.factory.getAddress(), cfg.organizerBond);
  await core.factory.connect(organizer).createGroup(cfg, invitees);
  const count = await core.factory.groupCount();
  const [addr] = await core.factory.getGroups(count - 1n, 1);
  return ethers.getContractAt("ChitGroup", addr);
}

/** Each signer approves the group (unlimited) and joins. */
export async function joinAll(core: Core, group: ChitGroup, who: Signer[]) {
  const g = await group.getAddress();
  for (const s of who) {
    await core.usdc.connect(s).approve(g, ethers.MaxUint256);
    await group.connect(s).join();
  }
}

/** Creates a group, fills it with the first N members and starts it. */
export async function startedGroup(core: Core, overrides: Partial<Config> = {}) {
  const group = await createGroup(core, overrides);
  const n = Number(overrides.memberCount ?? 5);
  const members = core.members.slice(0, n);
  await joinAll(core, group, members);
  await group.connect(core.organizer).start();
  return { group, members };
}

export function randomSalt(): string {
  return ethers.hexlify(ethers.randomBytes(32));
}

/** keccak256(abi.encode(discount, salt, bidder, group, chainid, round)) — same as the contract. */
export function commitmentOf(
  discount: bigint,
  salt: string,
  bidder: string,
  group: string,
  chainId: bigint,
  round: bigint,
): string {
  return ethers.keccak256(
    ethers.AbiCoder.defaultAbiCoder().encode(
      ["uint256", "bytes32", "address", "address", "uint256", "uint256"],
      [discount, salt, bidder, group, chainId, round],
    ),
  );
}

export async function chainId(): Promise<bigint> {
  return (await ethers.provider.getNetwork()).chainId;
}

export type PhaseKey = "contributionEnd" | "graceEnd" | "commitEnd" | "revealEnd";

/**
 * Mines a block at `getState()[key] + offset`, the start of the next phase,
 * so following transactions land inside that phase. No-op if already past it.
 */
export async function goTo(group: ChitGroup, key: PhaseKey, offset = 0n) {
  const target = (await group.getState())[key] + offset;
  const now = BigInt(await time.latest());
  if (target > now) await time.increaseTo(target);
}

/** Commit a bid and return the data needed to reveal it. */
export async function commit(group: ChitGroup, who: Signer, discount: bigint, salt = randomSalt()) {
  const round = await group.currentRound();
  const h = commitmentOf(discount, salt, who.address, await group.getAddress(), await chainId(), round);
  await group.connect(who).commitBid(h);
  return { who, discount, salt, round };
}

/** Everyone in `who` pays this round's contribution on time. */
export async function payAll(group: ChitGroup, who: Signer[]) {
  for (const s of who) await group.connect(s).contribute();
}

/**
 * Runs one round with the given payers and revealed bids, then settles.
 * `bids` are committed in order, so earlier entries get lower sequence numbers.
 */
export async function runRound(
  group: ChitGroup,
  opts: { payers: Signer[]; bids?: { who: Signer; discount: bigint }[]; settler?: Signer },
) {
  await payAll(group, opts.payers);
  const final = (await group.currentRound()) === (await group.totalRounds());
  if (!final) {
    await goTo(group, "graceEnd");
    const committed = [];
    for (const b of opts.bids ?? []) committed.push(await commit(group, b.who, b.discount));
    await goTo(group, "commitEnd");
    for (const c of committed) await group.connect(c.who).revealBid(c.discount, c.salt);
    await goTo(group, "revealEnd");
  } else {
    await goTo(group, "graceEnd");
  }
  const tx = await group.connect(opts.settler ?? opts.payers[0] ?? (await ethers.getSigners())[0]).settleRound();
  return tx;
}

/** token.balanceOf(group) >= everything the group owes. */
export async function expectSolvent(core: Core, group: ChitGroup) {
  const bal = await core.usdc.balanceOf(await group.getAddress());
  const owed = await group.totalLiabilities();
  expect(bal, "solvency invariant").to.be.gte(owed);
}

/**
 * Tracks every token unit that moves between participants and the group, and
 * asserts solvency after each action.
 */
export class Ledger {
  deposited = 0n;
  withdrawn = 0n;
  constructor(
    private core: Core,
    private group: ChitGroup,
  ) {}

  async act(who: Signer, fn: () => Promise<unknown>) {
    const before = await this.core.usdc.balanceOf(who.address);
    await fn();
    const after = await this.core.usdc.balanceOf(who.address);
    if (after < before) this.deposited += before - after;
    else this.withdrawn += after - before;
    await expectSolvent(this.core, this.group);
  }
}

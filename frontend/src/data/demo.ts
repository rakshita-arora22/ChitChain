/**
 * Demo mode data. Groups are produced by a small simulator that follows the
 * contract's rules (dues, credit, late and no-reveal penalties, the default
 * waterfall, winner selection, dividend, dust, retention), so every number
 * on screen is internally consistent. None of it is on-chain.
 */
import { dataSlice, getAddress, id } from "ethers";
import { GroupStatus, Phase } from "../lib/phase";
import type { IndexedLog } from "../web3/indexer";
import type {
  AccountView,
  ChitDataSource,
  CommitView,
  GroupConfig,
  GroupDetail,
  GroupState,
  GroupSummary,
  MemberInfo,
  MyGroups,
  RoundResult,
  TokenInfo,
} from "./types";

const U = (n: number) => BigInt(Math.round(n * 1e6));
const BPS = 10_000n;
const min = (a: bigint, b: bigint) => (a < b ? a : b);
const addr = (name: string) => getAddress(dataSlice(id(`chitchain-demo:${name}`), 12));

/** "You" in demo mode. */
export const DEMO_ACCOUNT = addr("you");
const DEMO_TOKEN = addr("musdc");
const ZERO_HASH = "0x" + "0".repeat(64);

type Pay = "on-time" | "late" | "miss";
interface Bid {
  who: number;
  discount: number;
  reveal?: boolean;
}
interface RoundScript {
  pays: Pay[];
  bids?: Bid[];
}
interface Current {
  phase: Phase.Contribution | Phase.Grace | Phase.Commit | Phase.Reveal | Phase.AwaitingSettlement;
  paid: (Pay | null)[];
  commits?: { who: number; revealed?: number }[];
}
interface Script {
  name: string;
  description: string;
  inviteOnly?: boolean;
  organizer: string;
  members: string[];
  joined?: number; // Open groups: seats filled
  cfg: Omit<GroupConfig, "name" | "description" | "inviteOnly" | "token" | "memberCount">;
  rounds?: RoundScript[];
  current?: Current;
  /** All members make their final claim (completed groups). */
  claimed?: string[];
}

interface SimMember extends MemberInfo {
  paid: boolean;
}

interface Built {
  detail: GroupDetail;
  events: IndexedLog[];
  withdrawable: Map<string, bigint>;
  myCommitment: string;
}

let block = 1_000_000;
let logIndex = 0;

function simulate(s: Script, address: string, now: number): Built {
  const N = s.members.length;
  const cfg: GroupConfig = { ...s.cfg, name: s.name, description: s.description, inviteOnly: !!s.inviteOnly, token: DEMO_TOKEN, memberCount: N };
  const C = cfg.contributionAmount;
  const pot = BigInt(N) * C;
  const maxDiscount = (pot * BigInt(cfg.maxDiscountBps)) / BPS;
  const accounts = s.members.map((m) => (m === "you" ? DEMO_ACCOUNT : addr(m)));
  const organizer = s.organizer === "you" ? DEMO_ACCOUNT : addr(s.organizer);
  const roundLen = cfg.contributionWindow + cfg.gracePeriod + cfg.commitDuration + cfg.revealDuration;
  const events: IndexedLog[] = [];
  const withdrawable = new Map<string, bigint>();
  const credit = (a: string, v: bigint, reason: number, t: number) => {
    if (v === 0n) return;
    withdrawable.set(a, (withdrawable.get(a) ?? 0n) + v);
    emit("PayoutCredited", { account: a, amount: v, reason }, t);
  };
  const emit = (name: string, args: Record<string, unknown>, t: number) => {
    block += 1;
    const txHash = id(`${address}:${name}:${block}:${logIndex}`);
    const plain: IndexedLog["args"] = {};
    for (const [k, v] of Object.entries(args)) plain[k] = typeof v === "bigint" || typeof v === "number" ? v.toString() : (v as string | boolean);
    events.push({ id: `${txHash}:${logIndex}`, name, address, blockNumber: block, logIndex: logIndex++, txHash, timestamp: t, args: plain });
  };

  const joined = s.joined ?? N;
  const members: SimMember[] = accounts.slice(0, joined).map((a, i) => ({
    account: a,
    joinOrder: i + 1,
    collateral: cfg.collateralAmount,
    retainedSecurity: 0n,
    credit: 0n,
    debt: 0n,
    defaulted: false,
    hasWon: false,
    wonRound: 0,
    paidCurrentRound: false,
    finalClaimed: false,
    paid: false,
  }));

  const pastRounds = s.rounds?.length ?? 0;
  const status: GroupStatus = !s.rounds ? GroupStatus.Open : s.current ? GroupStatus.Active : GroupStatus.Completed;
  // Place the current round so that "now" falls in the middle of the requested phase.
  const phaseOffset = (p: Phase) =>
    p === Phase.Contribution
      ? cfg.contributionWindow * 0.4
      : p === Phase.Grace
        ? cfg.contributionWindow + cfg.gracePeriod * 0.5
        : p === Phase.Commit
          ? cfg.contributionWindow + cfg.gracePeriod + cfg.commitDuration * 0.45
          : p === Phase.Reveal
            ? cfg.contributionWindow + cfg.gracePeriod + cfg.commitDuration + cfg.revealDuration * 0.5
            : roundLen + 600;
  const currentStart = s.current ? Math.floor(now - phaseOffset(s.current.phase)) : Math.floor(now - 3 * 86400);
  const firstStart = currentStart - pastRounds * roundLen;
  const startOf = (r: number) => firstStart + (r - 1) * roundLen;

  members.forEach((m, i) => emit("MemberJoined", { member: m.account, joinOrder: i + 1, collateral: cfg.collateralAmount }, firstStart - 86400 * (joined - i)));
  let bond = cfg.organizerBond;
  let dust = 0n;
  let recoveryPool = 0n;
  let seq = 0;
  const rounds: RoundResult[] = [];

  if (s.rounds) emit("GroupStarted", { startTime: firstStart }, firstStart);

  const contribute = (m: SimMember, late: boolean, r: number, t: number, pen: { v: bigint }, funds: { v: bigint }) => {
    const used = min(m.credit, C);
    m.credit -= used;
    const amount = C - used + (late ? cfg.latePenalty : 0n);
    if (late) pen.v += cfg.latePenalty;
    funds.v += C;
    m.paid = true;
    emit("ContributionPaid", { member: m.account, round: r, amount, creditUsed: used, late }, t);
  };

  for (let r = 1; r <= pastRounds; r++) {
    const sc = s.rounds![r - 1];
    const t0 = startOf(r);
    const final = r === N;
    const pen = { v: 0n };
    const funds = { v: 0n };
    members.forEach((m) => (m.paid = false));
    sc.pays.forEach((p, i) => {
      if (p === "on-time") contribute(members[i], false, r, t0 + 3600 + i * 900, pen, funds);
      if (p === "late") contribute(members[i], true, r, t0 + cfg.contributionWindow + 1800, pen, funds);
    });
    const commits = new Map<number, { seq: number; discount: bigint; reveal: boolean }>();
    if (!final)
      for (const b of sc.bids ?? []) {
        commits.set(b.who, { seq: ++seq, discount: U(b.discount), reveal: b.reveal !== false });
        emit("BidCommitted", { member: members[b.who].account, round: r, seq }, t0 + cfg.contributionWindow + cfg.gracePeriod + 3600 + b.who * 600);
      }
    for (const [who, c] of commits)
      if (c.reveal) emit("BidRevealed", { member: members[who].account, round: r, discount: c.discount }, t0 + cfg.contributionWindow + cfg.gracePeriod + cfg.commitDuration + 1800 + who * 600);

    const tSettle = t0 + roundLen + 300;
    // Defaults and the waterfall.
    for (const m of members) {
      if (m.paid) continue;
      if (!m.defaulted) {
        m.defaulted = true;
        emit("MemberDefaulted", { member: m.account, round: r }, tSettle);
      }
      const used = min(m.credit, C);
      m.credit -= used;
      funds.v += used;
      let dues = C - used;
      let p = cfg.latePenalty;
      const take = (have: bigint) => {
        const d = min(have, dues);
        dues -= d;
        const q = min(have - d, p);
        p -= q;
        funds.v += d;
        pen.v += q;
        return d + q;
      };
      const fc = take(m.collateral);
      m.collateral -= fc;
      const fr = take(m.retainedSecurity);
      m.retainedSecurity -= fr;
      const fb = min(bond, dues);
      bond -= fb;
      dues -= fb;
      funds.v += fb;
      m.debt += dues + p;
      emit("CollateralSeized", { member: m.account, round: r, fromCollateral: fc, fromRetained: fr, fromBond: fb, shortfall: dues + p }, tSettle);
    }
    // No-reveal penalties.
    for (const [who, c] of commits) {
      if (c.reveal) continue;
      const m = members[who];
      const taken = min(m.collateral, cfg.noRevealPenalty);
      m.collateral -= taken;
      pen.v += taken;
      m.debt += cfg.noRevealPenalty - taken;
      emit("NoRevealPenalized", { member: m.account, round: r, amount: cfg.noRevealPenalty, toDebt: cfg.noRevealPenalty - taken }, tSettle);
    }
    // Winner.
    let winner: SimMember | undefined;
    let D = 0n;
    if (final) winner = members.find((m) => !m.hasWon);
    else {
      let best = Infinity;
      for (const [who, c] of commits) {
        if (!c.reveal) continue;
        if (!winner || c.discount > D || (c.discount === D && c.seq < best)) {
          winner = members[who];
          D = c.discount;
          best = c.seq;
        }
      }
      winner ??= members.find((m) => !m.hasWon && !m.defaulted && m.paid) ?? members.find((m) => !m.hasWon);
    }
    // Money.
    const available = funds.v;
    const df = available >= D ? D : available;
    const gross = available >= D ? available - D : 0n;
    const commission = (df * BigInt(cfg.commissionBps)) / BPS;
    const pool = df - commission + pen.v + dust;
    const per = pool / BigInt(N);
    const left = pool - per * BigInt(N);
    members.forEach((m) => (m.credit += per));
    if (final) {
      dust = 0n;
      credit(organizer, left, 4, tSettle);
    } else dust = left;
    credit(organizer, commission, 1, tSettle);
    winner!.hasWon = true;
    winner!.wonRound = r;
    let retained: bigint;
    if (winner!.defaulted) {
      const repay = min(winner!.debt, gross);
      winner!.debt -= repay;
      recoveryPool += repay;
      if (repay) emit("DebtRepaid", { member: winner!.account, round: r, amount: repay }, tSettle);
      retained = gross - repay;
      winner!.retainedSecurity += retained;
    } else {
      retained = final ? 0n : (gross * BigInt(cfg.winnerRetentionBps)) / BPS;
      winner!.retainedSecurity += retained;
      credit(winner!.account, gross - retained, 0, tSettle);
    }
    const res: RoundResult = { round: r, winner: winner!.account, discount: D, commission, dividendPerMember: per, grossPayout: gross, retained, shortfall: pot - available, settled: true };
    rounds.push(res);
    emit("DividendCredited", { round: r, perMember: per }, tSettle);
    emit("RoundSettled", { round: r, winner: res.winner, discount: D, commission, dividendPerMember: per, grossPayout: gross, retained, shortfall: res.shortfall }, tSettle);
    if (!final) emit("RoundStarted", { round: r + 1, startTime: startOf(r + 1) }, startOf(r + 1));
  }

  // Current round (Active groups).
  const currentRound = status === GroupStatus.Open ? 0 : status === GroupStatus.Completed ? N : pastRounds + 1;
  const commits: CommitView[] = [];
  let myCommitment = ZERO_HASH;
  let penaltiesPool = 0n;
  let roundFunds = 0n;
  if (s.current) {
    members.forEach((m) => (m.paid = false));
    const pen = { v: 0n };
    const funds = { v: 0n };
    s.current.paid.forEach((p, i) => {
      if (p === "on-time") contribute(members[i], false, currentRound, currentStart + 1800 + i * 600, pen, funds);
      if (p === "late") contribute(members[i], true, currentRound, currentStart + cfg.contributionWindow + 900, pen, funds);
    });
    penaltiesPool = pen.v;
    roundFunds = funds.v;
    for (const c of s.current.commits ?? []) {
      const m = members[c.who];
      const sq = ++seq;
      emit("BidCommitted", { member: m.account, round: currentRound, seq: sq }, currentStart + cfg.contributionWindow + cfg.gracePeriod + 1200 + c.who * 300);
      if (c.revealed !== undefined) emit("BidRevealed", { member: m.account, round: currentRound, discount: U(c.revealed) }, now - 600);
      commits.push({ account: m.account, seq: sq, revealed: c.revealed !== undefined, discount: c.revealed !== undefined ? U(c.revealed) : null });
      if (m.account === DEMO_ACCOUNT) myCommitment = id(`demo-commitment:${address}`);
    }
  }

  // Completed: settle final claims the way the contract does (debt netted, recovery shared).
  let recoveryShare = 0n;
  if (status === GroupStatus.Completed) {
    let eligible = 0n;
    for (const m of members) {
      for (const k of ["credit", "retainedSecurity", "collateral"] as const) {
        const x = min(m[k], m.debt);
        m[k] -= x;
        m.debt -= x;
        recoveryPool += x;
      }
      if (!m.defaulted) eligible++;
    }
    if (recoveryPool > 0n && eligible > 0n) {
      recoveryShare = recoveryPool / eligible;
      const leftover = recoveryPool - recoveryShare * eligible;
      recoveryPool -= leftover;
      withdrawable.set(organizer, (withdrawable.get(organizer) ?? 0n) + leftover); // dust to the organizer
    }
    emit("GroupCompleted", {}, startOf(N) + roundLen);
    for (const name of s.claimed ?? []) {
      const m = members.find((x) => x.account === (name === "you" ? DEMO_ACCOUNT : addr(name)))!;
      const share = m.defaulted ? 0n : recoveryShare;
      recoveryPool -= share; // as in ChitGroup.claimFinal
      const amount = m.collateral + m.retainedSecurity + m.credit + share;
      m.collateral = m.retainedSecurity = m.credit = 0n;
      m.finalClaimed = true;
      withdrawable.set(m.account, (withdrawable.get(m.account) ?? 0n) + amount);
      emit("FinalClaimed", { account: m.account, amount }, startOf(N) + roundLen + 3600);
    }
  }

  members.forEach((m) => (m.paidCurrentRound = status === GroupStatus.Active && m.paid));
  const cEnd = currentStart + cfg.contributionWindow;
  const gEnd = cEnd + cfg.gracePeriod;
  const finalRound = currentRound === N;
  const state: GroupState = {
    status,
    phase: status === GroupStatus.Open ? Phase.Open : status === GroupStatus.Completed ? Phase.Completed : s.current!.phase,
    currentRound,
    totalRounds: N,
    roundStart: status === GroupStatus.Active ? currentStart : 0,
    contributionEnd: status === GroupStatus.Active ? cEnd : 0,
    graceEnd: status === GroupStatus.Active ? gEnd : 0,
    commitEnd: status === GroupStatus.Active ? (finalRound ? gEnd : gEnd + cfg.commitDuration) : 0,
    revealEnd: status === GroupStatus.Active ? (finalRound ? gEnd : gEnd + cfg.commitDuration + cfg.revealDuration) : 0,
    joinedCount: members.length,
    pot,
    bondRemaining: bond,
    roundFunds,
    penaltiesPool,
    carriedDust: dust,
    recoveryPool,
    blockTimestamp: now,
  };
  events.sort((a, b) => a.blockNumber - b.blockNumber);
  return {
    detail: {
      address,
      organizer,
      config: cfg,
      state,
      members: members.map(({ paid: _p, ...m }) => m),
      rounds,
      commits,
      maxDiscount,
      recoveryShare,
      startBlock: 0,
    },
    events,
    withdrawable,
    myCommitment,
  };
}

const DAY = 86400;
const SCRIPTS: Script[] = [
  {
    name: "Bengaluru Tech Circle",
    description: "Five colleagues saving for big-ticket purchases. The README worked example is round 1.",
    organizer: "priya",
    members: ["ananya", "you", "rahul", "meera", "karthik"],
    cfg: {
      contributionAmount: U(1000),
      collateralAmount: U(1000),
      organizerBond: U(500),
      maxDiscountBps: 2000,
      commissionBps: 500,
      winnerRetentionBps: 2000,
      latePenalty: U(10),
      noRevealPenalty: U(20),
      contributionWindow: 2 * DAY,
      gracePeriod: DAY,
      commitDuration: DAY,
      revealDuration: DAY,
    },
    rounds: [
      { pays: ["on-time", "on-time", "on-time", "on-time", "on-time"], bids: [{ who: 0, discount: 500 }, { who: 2, discount: 300 }] },
      { pays: ["on-time", "on-time", "on-time", "on-time", "late"], bids: [{ who: 2, discount: 350 }, { who: 3, discount: 200 }, { who: 1, discount: 150 }] },
    ],
    current: { phase: Phase.Commit, paid: ["on-time", "on-time", "on-time", "on-time", "late"], commits: [{ who: 3 }, { who: 4 }] },
  },
  {
    name: "Dharwad Family Fund",
    description: "A family savings circle. One member missed round 1; their collateral covered it.",
    organizer: "gowri",
    members: ["you", "suresh", "lakshmi", "vinay"],
    cfg: {
      contributionAmount: U(250),
      collateralAmount: U(250),
      organizerBond: U(100),
      maxDiscountBps: 3000,
      commissionBps: 300,
      winnerRetentionBps: 1500,
      latePenalty: U(5),
      noRevealPenalty: U(10),
      contributionWindow: 3 * DAY,
      gracePeriod: DAY,
      commitDuration: DAY,
      revealDuration: DAY,
    },
    rounds: [{ pays: ["on-time", "on-time", "on-time", "miss"], bids: [{ who: 2, discount: 40 }] }],
    current: { phase: Phase.Contribution, paid: [null, "on-time", null, null] },
  },
  {
    name: "Campus Hostel Savers",
    description: "Three hostel-mates; the cycle is complete.",
    organizer: "rohan",
    members: ["arjun", "you", "neha"],
    cfg: {
      contributionAmount: U(200),
      collateralAmount: U(200),
      organizerBond: U(50),
      maxDiscountBps: 2500,
      commissionBps: 500,
      winnerRetentionBps: 2000,
      latePenalty: U(5),
      noRevealPenalty: U(10),
      contributionWindow: DAY,
      gracePeriod: DAY / 2,
      commitDuration: DAY / 2,
      revealDuration: DAY / 2,
    },
    rounds: [
      { pays: ["on-time", "on-time", "on-time"], bids: [{ who: 1, discount: 30 }] },
      { pays: ["on-time", "on-time", "on-time"], bids: [{ who: 0, discount: 50, reveal: false }, { who: 2, discount: 10 }] },
      { pays: ["on-time", "on-time", "late"] },
    ],
    claimed: ["arjun", "neha"],
  },
  {
    name: "Weekend Investors",
    description: "Six seats, monthly pot. You're the organizer.",
    organizer: "you",
    members: ["farah", "imran", "zoya", "dev", "sana", "kabir"],
    joined: 3,
    cfg: {
      contributionAmount: U(500),
      collateralAmount: U(600),
      organizerBond: U(250),
      maxDiscountBps: 2000,
      commissionBps: 400,
      winnerRetentionBps: 2500,
      latePenalty: U(10),
      noRevealPenalty: U(25),
      contributionWindow: 5 * DAY,
      gracePeriod: 2 * DAY,
      commitDuration: DAY,
      revealDuration: DAY,
    },
  },
  {
    name: "Startup Founders Pool",
    description: "Invite-only circle for early-stage founders.",
    inviteOnly: true,
    organizer: "vikram",
    members: ["a1", "a2", "a3", "a4", "a5", "a6", "a7", "a8", "a9", "a10"],
    joined: 7,
    cfg: {
      contributionAmount: U(2000),
      collateralAmount: U(2500),
      organizerBond: U(2000),
      maxDiscountBps: 3000,
      commissionBps: 300,
      winnerRetentionBps: 3000,
      latePenalty: U(50),
      noRevealPenalty: U(100),
      contributionWindow: 7 * DAY,
      gracePeriod: 2 * DAY,
      commitDuration: 2 * DAY,
      revealDuration: DAY,
    },
  },
];

export class DemoDataSource implements ChitDataSource {
  readonly kind = "demo" as const;
  private built: Built[];

  constructor(now = Math.floor(Date.now() / 1000)) {
    block = 1_000_000;
    logIndex = 0;
    this.built = SCRIPTS.map((s) => simulate(s, addr(`group:${s.name}`), now));
  }

  private find(address: string): Built {
    const b = this.built.find((x) => x.detail.address.toLowerCase() === address.toLowerCase());
    if (!b) throw new Error("This group doesn't exist in demo mode.");
    return b;
  }

  async listGroups(): Promise<GroupSummary[]> {
    return this.built.map(({ detail: d }) => ({ address: d.address, organizer: d.organizer, config: d.config, state: d.state }));
  }

  async getGroup(address: string): Promise<GroupDetail> {
    return this.find(address).detail;
  }

  async getAccountView(address: string, account: string): Promise<AccountView> {
    const b = this.find(address);
    const d = b.detail;
    const m = d.members.find((x) => x.account.toLowerCase() === account.toLowerCase());
    const p = d.state.phase;
    const due = m && !m.paidCurrentRound && (p === Phase.Contribution || p === Phase.Grace) ? d.config.contributionAmount - min(m.credit, d.config.contributionAmount) + (p === Phase.Grace ? d.config.latePenalty : 0n) : 0n;
    return {
      isMember: !!m,
      isOrganizer: d.organizer.toLowerCase() === account.toLowerCase(),
      isInvited: true,
      amountDue: due,
      withdrawable: b.withdrawable.get(account) ?? 0n,
      eligibleToBid: !!m && d.state.status === GroupStatus.Active && d.state.currentRound < d.state.totalRounds && !m.defaulted && !m.hasWon && m.paidCurrentRound,
      tokenBalance: U(10_000),
      faucetAvailableAt: 0,
      commitment: account.toLowerCase() === DEMO_ACCOUNT.toLowerCase() ? b.myCommitment : ZERO_HASH,
    };
  }

  async myGroups(account: string): Promise<MyGroups> {
    const a = account.toLowerCase();
    return {
      member: this.built.filter((b) => b.detail.members.some((m) => m.account.toLowerCase() === a)).map((b) => b.detail.address),
      organizer: this.built.filter((b) => b.detail.organizer.toLowerCase() === a).map((b) => b.detail.address),
    };
  }

  async getEvents(address: string): Promise<IndexedLog[]> {
    return this.find(address).events;
  }

  async tokenInfo(): Promise<TokenInfo> {
    return { balance: U(10_000), faucetAvailableAt: 0 };
  }
}

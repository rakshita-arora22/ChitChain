import { Contract, getAddress } from "ethers";
import { ABIS, DEPLOYMENT, INTERFACES } from "../config/contracts";
import { TIME_READ } from "../config/chains";
import type { GroupStatus, Phase } from "../lib/phase";
import { indexEvents } from "../web3/indexer";
import { withRead } from "../web3/provider";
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

export class NotDeployedError extends Error {
  constructor() {
    super("The ChitChain contracts aren't deployed on this network yet.");
  }
}

/* eslint-disable @typescript-eslint/no-explicit-any */
const n = (v: any) => Number(v);

function toConfig(c: any): GroupConfig {
  return {
    name: c.name,
    description: c.description,
    inviteOnly: c.inviteOnly,
    token: c.token,
    contributionAmount: c.contributionAmount,
    memberCount: n(c.memberCount),
    collateralAmount: c.collateralAmount,
    organizerBond: c.organizerBond,
    maxDiscountBps: n(c.maxDiscountBps),
    commissionBps: n(c.commissionBps),
    winnerRetentionBps: n(c.winnerRetentionBps),
    latePenalty: c.latePenalty,
    noRevealPenalty: c.noRevealPenalty,
    contributionWindow: n(c.contributionWindow),
    gracePeriod: n(c.gracePeriod),
    commitDuration: n(c.commitDuration),
    revealDuration: n(c.revealDuration),
  };
}

function toState(s: any): GroupState {
  return {
    status: n(s.status) as GroupStatus,
    phase: n(s.phase) as Phase,
    currentRound: n(s.currentRound),
    totalRounds: n(s.totalRounds),
    roundStart: n(s.roundStart),
    contributionEnd: n(s.contributionEnd),
    graceEnd: n(s.graceEnd),
    commitEnd: n(s.commitEnd),
    revealEnd: n(s.revealEnd),
    joinedCount: n(s.joinedCount),
    pot: s.pot,
    bondRemaining: s.bondRemaining,
    roundFunds: s.roundFunds,
    penaltiesPool: s.penaltiesPool,
    carriedDust: s.carriedDust,
    recoveryPool: s.recoveryPool,
    blockTimestamp: n(s.blockTimestamp),
  };
}

function toMember(m: any): MemberInfo {
  return {
    account: getAddress(m.account),
    joinOrder: n(m.joinOrder),
    collateral: m.collateral,
    retainedSecurity: m.retainedSecurity,
    credit: m.credit,
    debt: m.debt,
    defaulted: m.defaulted,
    hasWon: m.hasWon,
    wonRound: n(m.wonRound),
    paidCurrentRound: m.paidCurrentRound,
    finalClaimed: m.finalClaimed,
  };
}

function toRound(round: number, r: any): RoundResult {
  return {
    round,
    winner: r.winner,
    discount: r.discount,
    commission: r.commission,
    dividendPerMember: r.dividendPerMember,
    grossPayout: r.grossPayout,
    retained: r.retained,
    shortfall: r.shortfall,
    settled: r.settled,
  };
}

const PAGE = 100;

export class LiveDataSource implements ChitDataSource {
  readonly kind = "live" as const;

  private factory(p: any) {
    if (!DEPLOYMENT) throw new NotDeployedError();
    return new Contract(DEPLOYMENT.contracts.ChitFactory.address, ABIS.ChitFactory, p);
  }

  private group(address: string, p: any) {
    return new Contract(address, ABIS.ChitGroup, p);
  }

  async listGroups(): Promise<GroupSummary[]> {
    return withRead(async (p) => {
      const f = this.factory(p);
      const count = n(await f.groupCount());
      const addrs: string[] = [];
      for (let off = 0; off < count; off += PAGE) addrs.push(...(await f.getGroups(off, PAGE)));
      const groups = await Promise.all(
        addrs.map(async (a) => {
          const g = this.group(a, p);
          const [config, state, organizer] = await Promise.all([g.getConfig(), g.getState(), g.organizer()]);
          return { address: getAddress(a), organizer: getAddress(organizer), config: toConfig(config), state: toState(state) };
        }),
      );
      return groups.reverse(); // newest first
    });
  }

  async getGroup(address: string): Promise<GroupDetail> {
    return withRead(async (p) => {
      if (!DEPLOYMENT) throw new NotDeployedError();
      const f = this.factory(p);
      if (!(await f.isGroup(address))) throw new Error("This address isn't a ChitChain group.");
      const g = this.group(address, p);
      const [config, state, organizer, members, maxDiscount, recoveryShare] = await Promise.all([
        g.getConfig(),
        g.getState(),
        g.organizer(),
        g.getMembers(),
        g.maxDiscount(),
        g.recoveryShare(),
      ]);
      const st = toState(state);
      const memberList = (members as any[]).map(toMember);
      const lastSettled = st.status === 2 ? st.currentRound : Math.max(0, st.currentRound - 1);
      const rounds = await Promise.all(
        Array.from({ length: lastSettled }, (_, i) => g.getRound(i + 1).then((r: any) => toRound(i + 1, r))),
      );
      let commits: CommitView[] = [];
      if (st.status === 1 && st.currentRound < st.totalRounds) {
        const raw = await Promise.all(memberList.map((m) => g.getCommit(st.currentRound, m.account)));
        commits = raw
          .map((c: any, i: number) => ({
            account: memberList[i].account,
            seq: n(c.seq),
            revealed: c.revealed,
            discount: c.revealed ? (c.discount as bigint) : null,
            commitment: c.commitment as string,
          }))
          .filter((c) => c.commitment !== "0x" + "0".repeat(64))
          .map(({ commitment: _c, ...rest }) => rest)
          .sort((a, b) => a.seq - b.seq);
      }
      return {
        address: getAddress(address),
        organizer: getAddress(organizer),
        config: toConfig(config),
        state: st,
        members: memberList,
        rounds,
        commits,
        maxDiscount,
        recoveryShare,
        startBlock: DEPLOYMENT.contracts.ChitFactory.blockNumber,
      };
    });
  }

  async getAccountView(address: string, account: string): Promise<AccountView> {
    return withRead(async (p) => {
      const g = this.group(address, p);
      const [isMember, organizer, isInvited, amountDue, withdrawable, eligible, round] = await Promise.all([
        g.isMember(account),
        g.organizer(),
        g.isInvited(account),
        g.amountDue(account, TIME_READ),
        g.withdrawable(account),
        g.isEligibleToBid(account, TIME_READ),
        g.currentRound(),
      ]);
      const tokenAddr = DEPLOYMENT?.contracts.MockUSDC.address;
      const token = tokenAddr ? new Contract(tokenAddr, ABIS.MockUSDC, p) : null;
      const [tokenBalance, faucetAt, commit] = await Promise.all([
        token ? token.balanceOf(account) : 0n,
        token ? token.faucetAvailableAt(account) : 0n,
        round > 0n ? g.getCommit(round, account) : null,
      ]);
      return {
        isMember,
        isOrganizer: getAddress(organizer) === getAddress(account),
        isInvited,
        amountDue,
        withdrawable,
        eligibleToBid: eligible,
        tokenBalance,
        faucetAvailableAt: n(faucetAt),
        commitment: commit ? (commit.commitment as string) : "0x" + "0".repeat(64),
      };
    });
  }

  async myGroups(account: string): Promise<MyGroups> {
    return withRead(async (p) => {
      const f = this.factory(p);
      const [member, organizer] = await Promise.all([f.groupsOf(account), f.groupsByOrganizer(account)]);
      return { member: [...member].map((a: string) => getAddress(a)), organizer: [...organizer].map((a: string) => getAddress(a)) };
    });
  }

  async tokenInfo(account: string): Promise<TokenInfo> {
    return withRead(async (p) => {
      if (!DEPLOYMENT) throw new NotDeployedError();
      const t = new Contract(DEPLOYMENT.contracts.MockUSDC.address, ABIS.MockUSDC, p);
      const [balance, at] = await Promise.all([t.balanceOf(account), t.faucetAvailableAt(account)]);
      return { balance: balance as bigint, faucetAvailableAt: n(at) };
    });
  }

  getEvents(address: string, fromBlock: number) {
    return indexEvents(address, INTERFACES.ChitGroup, fromBlock);
  }
}

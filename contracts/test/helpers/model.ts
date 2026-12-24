/**
 * Reference model of the ChitChain money rules, written directly from the
 * spec (Sections 4.4–4.6) in plain TypeScript bigint arithmetic. Tests drive
 * the contract and this model with the same actions and then compare every
 * balance. It deliberately tracks the round shortfall the way the spec states
 * it (gross = pot − D − shortfall) rather than the contract's running
 * `roundFunds`, so the two are independent formulations of the same rules.
 */
import { expect } from "chai";
import type { ChitGroup } from "../../typechain-types";

const BPS = 10_000n;
const min = (a: bigint, b: bigint) => (a < b ? a : b);

export interface ModelConfig {
  contributionAmount: bigint;
  memberCount: number;
  collateralAmount: bigint;
  organizerBond: bigint;
  maxDiscountBps: number;
  commissionBps: number;
  winnerRetentionBps: number;
  latePenalty: bigint;
  noRevealPenalty: bigint;
}

interface M {
  addr: string;
  collateral: bigint;
  retained: bigint;
  credit: bigint;
  debt: bigint;
  defaulted: boolean;
  hasWon: boolean;
  wonRound: number;
  finalClaimed: boolean;
}

export interface ModelRound {
  winner: string;
  discount: bigint;
  commission: bigint;
  dividendPerMember: bigint;
  grossPayout: bigint;
  retained: bigint;
  shortfall: bigint;
}

export class ChitModel {
  readonly C: bigint;
  readonly N: number;
  bond: bigint;
  members: M[] = [];
  withdrawable = new Map<string, bigint>();
  round = 0;
  completed = false;
  rounds: ModelRound[] = [];

  private paid = new Set<string>();
  private commits = new Map<string, { seq: number; revealed: boolean; discount: bigint }>();
  private seq = 0;
  penaltiesPool = 0n;
  carriedDust = 0n;
  recoveryPool = 0n;
  recoveryShare = 0n;
  private recoveryForAll = false;
  private organizerClaimed = false;

  constructor(
    private cfg: ModelConfig,
    readonly organizer: string,
  ) {
    this.C = cfg.contributionAmount;
    this.N = cfg.memberCount;
    this.bond = cfg.organizerBond;
  }

  get pot() {
    return BigInt(this.N) * this.C;
  }
  get maxDiscount() {
    return (this.pot * BigInt(this.cfg.maxDiscountBps)) / BPS;
  }
  member(addr: string): M {
    const m = this.members.find((x) => x.addr === addr);
    if (!m) throw new Error(`model: unknown member ${addr}`);
    return m;
  }
  private credit(addr: string, amount: bigint) {
    this.withdrawable.set(addr, (this.withdrawable.get(addr) ?? 0n) + amount);
  }

  join(addr: string) {
    this.members.push({
      addr,
      collateral: this.cfg.collateralAmount,
      retained: 0n,
      credit: 0n,
      debt: 0n,
      defaulted: false,
      hasWon: false,
      wonRound: 0,
      finalClaimed: false,
    });
  }

  start() {
    this.round = 1;
  }

  /** Returns the amount the contract should pull. */
  contribute(addr: string, late: boolean): bigint {
    const m = this.member(addr);
    const creditUsed = min(m.credit, this.C);
    m.credit -= creditUsed;
    let due = this.C - creditUsed;
    if (late) {
      due += this.cfg.latePenalty;
      this.penaltiesPool += this.cfg.latePenalty;
    }
    this.paid.add(addr);
    return due;
  }

  commit(addr: string) {
    this.commits.set(addr, { seq: ++this.seq, revealed: false, discount: 0n });
  }

  reveal(addr: string, discount: bigint) {
    const c = this.commits.get(addr)!;
    c.revealed = true;
    c.discount = discount;
  }

  settle() {
    const r = this.round;
    const final = r === this.N;
    let shortfall = 0n;

    // 4.6 defaults and the recovery waterfall
    for (const m of this.members) {
      if (this.paid.has(m.addr)) continue;
      m.defaulted = true;
      const creditUsed = min(m.credit, this.C);
      m.credit -= creditUsed;
      let dues = this.C - creditUsed;
      let pen = this.cfg.latePenalty;
      for (const layer of ["collateral", "retained"] as const) {
        const d = min(m[layer], dues);
        m[layer] -= d;
        dues -= d;
        const p = min(m[layer], pen);
        m[layer] -= p;
        pen -= p;
        this.penaltiesPool += p;
      }
      const b = min(this.bond, dues);
      this.bond -= b;
      dues -= b;
      m.debt += dues + pen;
      shortfall += dues;
    }

    // 4.5 no-reveal penalties
    if (!final) {
      for (const m of this.members) {
        const c = this.commits.get(m.addr);
        if (!c || c.revealed) continue;
        const take = min(m.collateral, this.cfg.noRevealPenalty);
        m.collateral -= take;
        this.penaltiesPool += take;
        m.debt += this.cfg.noRevealPenalty - take;
      }
    }

    // 4.5 winner
    let winner: M | undefined;
    let D = 0n;
    if (final) {
      winner = this.members.find((m) => !m.hasWon);
    } else {
      let bestSeq = Infinity;
      for (const m of this.members) {
        const c = this.commits.get(m.addr);
        if (!c?.revealed) continue;
        if (!winner || c.discount > D || (c.discount === D && c.seq < bestSeq)) {
          winner = m;
          D = c.discount;
          bestSeq = c.seq;
        }
      }
      winner ??=
        this.members.find((m) => !m.hasWon && !m.defaulted && this.paid.has(m.addr)) ??
        this.members.find((m) => !m.hasWon);
    }
    if (!winner) throw new Error("model: no winner");

    // 4.4 money math. If the shortfall eats into the discount itself, only the
    // funded part of the discount is distributed.
    const available = this.pot - shortfall;
    const fundedD = min(D, available);
    const gross = available > D ? available - D : 0n;
    const commission = (fundedD * BigInt(this.cfg.commissionBps)) / BPS;
    const pool = fundedD - commission + this.penaltiesPool + this.carriedDust;
    const per = pool / BigInt(this.N);
    const dust = pool - per * BigInt(this.N);
    for (const m of this.members) m.credit += per;
    this.penaltiesPool = 0n;
    if (final) {
      this.carriedDust = 0n;
      this.credit(this.organizer, dust);
    } else {
      this.carriedDust = dust;
    }
    this.credit(this.organizer, commission);

    winner.hasWon = true;
    winner.wonRound = r;
    let retained: bigint;
    if (winner.defaulted) {
      const repay = min(winner.debt, gross);
      winner.debt -= repay;
      this.recoveryPool += repay;
      retained = gross - repay;
      winner.retained += retained;
    } else {
      retained = final ? 0n : (gross * BigInt(this.cfg.winnerRetentionBps)) / BPS;
      winner.retained += retained;
      this.credit(winner.addr, gross - retained);
    }
    this.rounds.push({ winner: winner.addr, discount: D, commission, dividendPerMember: per, grossPayout: gross, retained, shortfall });

    this.paid.clear();
    this.commits.clear();
    if (final) {
      this.finalize();
      this.completed = true;
    } else {
      this.round = r + 1;
    }
  }

  private finalize() {
    let eligible = 0n;
    for (const m of this.members) {
      for (const k of ["credit", "retained", "collateral"] as const) {
        const x = min(m[k], m.debt);
        m[k] -= x;
        m.debt -= x;
        this.recoveryPool += x;
      }
      if (!m.defaulted) eligible++;
    }
    if (this.recoveryPool === 0n) return;
    if (eligible === 0n) {
      this.recoveryForAll = true;
      eligible = BigInt(this.members.length);
    }
    this.recoveryShare = this.recoveryPool / eligible;
    const dust = this.recoveryPool - this.recoveryShare * eligible;
    this.recoveryPool -= dust;
    this.credit(this.organizer, dust);
  }

  claimFinal(addr: string) {
    if (addr === this.organizer) {
      this.organizerClaimed = true;
      this.credit(addr, this.bond);
      this.bond = 0n;
      return;
    }
    const m = this.member(addr);
    m.finalClaimed = true;
    let amount = m.collateral + m.retained + m.credit;
    m.collateral = m.retained = m.credit = 0n;
    if (!m.defaulted || this.recoveryForAll) {
      amount += this.recoveryShare;
      this.recoveryPool -= this.recoveryShare;
    }
    this.credit(addr, amount);
  }

  withdraw(addr: string) {
    this.withdrawable.set(addr, 0n);
  }

  /** Asserts every balance in the contract equals the model. */
  async expectMatches(group: ChitGroup) {
    const view = await group.getMembers();
    expect(view.length, "member count").to.equal(this.members.length);
    for (let i = 0; i < view.length; i++) {
      const v = view[i];
      const m = this.members[i];
      const tag = `member ${i + 1} (${m.addr.slice(0, 8)})`;
      expect(v.account, tag).to.equal(m.addr);
      expect(v.collateral, `${tag} collateral`).to.equal(m.collateral);
      expect(v.retainedSecurity, `${tag} retained`).to.equal(m.retained);
      expect(v.credit, `${tag} credit`).to.equal(m.credit);
      expect(v.debt, `${tag} debt`).to.equal(m.debt);
      expect(v.defaulted, `${tag} defaulted`).to.equal(m.defaulted);
      expect(v.hasWon, `${tag} hasWon`).to.equal(m.hasWon);
      expect(v.wonRound, `${tag} wonRound`).to.equal(BigInt(m.wonRound));
      expect(await group.withdrawable(m.addr), `${tag} withdrawable`).to.equal(this.withdrawable.get(m.addr) ?? 0n);
    }
    expect(await group.withdrawable(this.organizer), "organizer withdrawable").to.equal(
      this.withdrawable.get(this.organizer) ?? 0n,
    );
    expect(await group.bondRemaining(), "bond").to.equal(this.bond);
    expect(await group.carriedDust(), "carried dust").to.equal(this.carriedDust);
    expect(await group.recoveryPool(), "recovery pool").to.equal(this.recoveryPool);
    expect(await group.penaltiesPool(), "penalties pool").to.equal(this.penaltiesPool);
    for (let r = 0; r < this.rounds.length; r++) {
      const got = await group.getRound(r + 1);
      const want = this.rounds[r];
      const tag = `round ${r + 1}`;
      expect(got.winner, `${tag} winner`).to.equal(want.winner);
      expect(got.discount, `${tag} discount`).to.equal(want.discount);
      expect(got.commission, `${tag} commission`).to.equal(want.commission);
      expect(got.dividendPerMember, `${tag} dividend`).to.equal(want.dividendPerMember);
      expect(got.grossPayout, `${tag} gross`).to.equal(want.grossPayout);
      expect(got.retained, `${tag} retained`).to.equal(want.retained);
      expect(got.shortfall, `${tag} shortfall`).to.equal(want.shortfall);
    }
  }
}

export function modelConfigFrom(cfg: {
  contributionAmount: unknown;
  memberCount: unknown;
  collateralAmount: unknown;
  organizerBond: unknown;
  maxDiscountBps: unknown;
  commissionBps: unknown;
  winnerRetentionBps: unknown;
  latePenalty: unknown;
  noRevealPenalty: unknown;
}): ModelConfig {
  return {
    contributionAmount: BigInt(cfg.contributionAmount as bigint),
    memberCount: Number(cfg.memberCount),
    collateralAmount: BigInt(cfg.collateralAmount as bigint),
    organizerBond: BigInt(cfg.organizerBond as bigint),
    maxDiscountBps: Number(cfg.maxDiscountBps),
    commissionBps: Number(cfg.commissionBps),
    winnerRetentionBps: Number(cfg.winnerRetentionBps),
    latePenalty: BigInt(cfg.latePenalty as bigint),
    noRevealPenalty: BigInt(cfg.noRevealPenalty as bigint),
  };
}

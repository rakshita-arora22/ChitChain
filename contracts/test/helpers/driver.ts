/**
 * Drives a ChitGroup and the reference model with the same actions, checks
 * that every token amount the contract moves equals what the model predicts,
 * and asserts the solvency invariant after every action.
 */
import { expect } from "chai";
import type { ChitGroup } from "../../typechain-types";
import { ChitModel, modelConfigFrom } from "./model";
import {
  Ledger,
  Phase,
  baseConfig,
  commitmentOf,
  chainId,
  createGroup,
  goTo,
  joinAll,
  randomSalt,
  type Config,
  type Core,
  type PhaseKey,
  type Signer,
} from "./fixtures";

export interface Bid {
  who: Signer;
  discount: bigint;
  salt: string;
}

export class Driver {
  private constructor(
    readonly core: Core,
    readonly group: ChitGroup,
    readonly model: ChitModel,
    readonly members: Signer[],
    readonly ledger: Ledger,
  ) {}

  static async start(core: Core, overrides: Partial<Config> = {}): Promise<Driver> {
    const cfg = baseConfig(await core.usdc.getAddress(), overrides);
    const n = Number(cfg.memberCount);
    const members = core.members.slice(0, n);
    const ledger0 = { deposited: 0n };
    const before = await core.usdc.balanceOf(core.organizer.address);
    const group = await createGroup(core, overrides);
    ledger0.deposited += before - (await core.usdc.balanceOf(core.organizer.address));
    const model = new ChitModel(modelConfigFrom(cfg), core.organizer.address);
    const ledger = new Ledger(core, group);
    ledger.deposited = ledger0.deposited;
    for (const m of members) {
      await ledger.act(m, () => joinAll(core, group, [m]));
      model.join(m.address);
    }
    await group.connect(core.organizer).start();
    model.start();
    const d = new Driver(core, group, model, members, ledger);
    await d.check();
    return d;
  }

  async check() {
    await this.model.expectMatches(this.group);
    const bal = await this.core.usdc.balanceOf(await this.group.getAddress());
    expect(bal, "solvency").to.be.gte(await this.group.totalLiabilities());
  }

  async to(key: PhaseKey, offset = 0n) {
    await goTo(this.group, key, offset);
  }

  /** Pays this round's contribution; late if called during grace. */
  async pay(who: Signer) {
    const late = (await this.group.currentPhase()) === Phase.Grace;
    const expected = this.model.contribute(who.address, late);
    const before = await this.core.usdc.balanceOf(who.address);
    await this.ledger.act(who, () => this.group.connect(who).contribute());
    expect(before - (await this.core.usdc.balanceOf(who.address)), "amount pulled").to.equal(expected);
  }

  async payAll(who: Signer[]) {
    for (const m of who) await this.pay(m);
  }

  async commit(who: Signer, discount: bigint): Promise<Bid> {
    const salt = randomSalt();
    const round = await this.group.currentRound();
    const h = commitmentOf(discount, salt, who.address, await this.group.getAddress(), await chainId(), round);
    await this.ledger.act(who, () => this.group.connect(who).commitBid(h));
    this.model.commit(who.address);
    return { who, discount, salt };
  }

  async reveal(bid: Bid) {
    await this.ledger.act(bid.who, () => this.group.connect(bid.who).revealBid(bid.discount, bid.salt));
    this.model.reveal(bid.who.address, bid.discount);
  }

  async settle(by: Signer = this.core.outsider) {
    let tx: Awaited<ReturnType<ChitGroup["settleRound"]>> | undefined;
    await this.ledger.act(by, async () => {
      tx = await this.group.connect(by).settleRound();
    });
    this.model.settle();
    await this.check();
    return tx!;
  }

  /**
   * One round: `payers` pay on time, `late` pay in grace, `bids` are
   * committed in order; `noReveal` bids are committed but never revealed.
   */
  async round(opts: {
    payers?: Signer[];
    late?: Signer[];
    bids?: { who: Signer; discount: bigint }[];
    noReveal?: { who: Signer; discount: bigint }[];
  }) {
    await this.payAll(opts.payers ?? []);
    if ((opts.late ?? []).length) {
      await this.to("contributionEnd");
      await this.payAll(opts.late!);
    }
    const final = (await this.group.currentRound()) === (await this.group.totalRounds());
    if (final) {
      await this.to("graceEnd");
    } else {
      await this.to("graceEnd");
      const revealed: Bid[] = [];
      for (const b of opts.bids ?? []) revealed.push(await this.commit(b.who, b.discount));
      for (const b of opts.noReveal ?? []) await this.commit(b.who, b.discount);
      await this.to("commitEnd");
      for (const b of revealed) await this.reveal(b);
      await this.to("revealEnd");
    }
    return this.settle();
  }

  async claim(who: Signer) {
    await this.ledger.act(who, () => this.group.connect(who).claimFinal());
    this.model.claimFinal(who.address);
    await this.check();
  }

  async withdraw(who: Signer) {
    if ((await this.group.withdrawable(who.address)) === 0n) return;
    await this.ledger.act(who, () => this.group.connect(who).withdraw());
    this.model.withdraw(who.address);
    await this.check();
  }

  /** Every participant claims and withdraws; the group must end empty. */
  async closeOut() {
    for (const s of [this.core.organizer, ...this.members]) {
      await this.claim(s);
      await this.withdraw(s);
    }
    expect(await this.core.usdc.balanceOf(await this.group.getAddress()), "group balance at end").to.equal(0n);
    expect(await this.group.totalLiabilities(), "liabilities at end").to.equal(0n);
    expect(this.ledger.withdrawn, "sum withdrawn == sum deposited").to.equal(this.ledger.deposited);
  }
}

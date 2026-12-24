import { expect } from "chai";
import { loadFixture } from "@nomicfoundation/hardhat-network-helpers";
import { Phase, U, deployCore } from "./helpers/fixtures";
import { Driver } from "./helpers/driver";

describe("Defaults, collateral and recovery", () => {
  it("a member who hasn't paid by the end of grace defaults at settlement (and only then)", async () => {
    const core = await loadFixture(deployCore);
    const d = await Driver.start(core, { collateralAmount: U(2000) });
    const [, , , , x] = d.members;
    await d.payAll(d.members.slice(0, 4));
    await d.to("graceEnd");
    expect((await d.group.getMember(x.address)).defaulted).to.equal(false);
    await d.to("revealEnd");
    expect(await d.group.currentPhase()).to.equal(Phase.AwaitingSettlement);
    const tx = await d.settle();
    await expect(tx).to.emit(d.group, "MemberDefaulted").withArgs(x.address, 1);
    // Layer 1 only: 1,000 dues + 10 late penalty from 2,000 collateral.
    await expect(tx).to.emit(d.group, "CollateralSeized").withArgs(x.address, 1, U(1010), 0, 0, 0);
    const m = await d.group.getMember(x.address);
    expect(m.defaulted).to.equal(true);
    expect(m.collateral).to.equal(U(990));
    expect(m.debt).to.equal(0n);
    const r = await d.group.getRound(1);
    expect(r.shortfall).to.equal(0n);
    expect(r.grossPayout).to.equal(U(5000)); // recovered dues kept the pot whole
    // the recovered late penalty is shared as dividend: 10 / 5 = 2
    expect(r.dividendPerMember).to.equal(U(2));
  });

  it("MemberDefaulted is emitted only the first time; later misses still seize", async () => {
    const core = await loadFixture(deployCore);
    const d = await Driver.start(core, { collateralAmount: U(3000) });
    const x = d.members[4];
    await d.round({ payers: d.members.slice(0, 4) });
    const tx = await d.round({ payers: d.members.slice(0, 4) });
    await expect(tx).to.not.emit(d.group, "MemberDefaulted");
    await expect(tx).to.emit(d.group, "CollateralSeized");
    expect((await d.group.getMember(x.address)).defaulted).to.equal(true);
  });

  describe("waterfall layers in order: collateral -> retained -> bond -> debt", () => {
    // Shared setup: m0's collateral is wiped by a no-reveal penalty in round 1,
    // then m0 wins round 2 with a bid, then misses round 3.
    const setup = async (overrides: Record<string, unknown>) => {
      const core = await deployCore();
      const d = await Driver.start(core, { noRevealPenalty: U(1000), ...overrides });
      const [m0, m1] = d.members;
      await d.round({ payers: d.members, noReveal: [{ who: m0, discount: U(1) }], bids: [{ who: m1, discount: U(100) }] });
      expect((await d.group.getMember(m0.address)).collateral).to.equal(0n);
      await d.round({ payers: d.members, bids: [{ who: m0, discount: U(500) }] });
      return d;
    };

    it("layer 2: retained security covers dues and penalty when collateral is gone", async () => {
      const d = await setup({ winnerRetentionBps: 5000 });
      const m0 = d.members[0];
      const before = await d.group.getMember(m0.address);
      expect(before.retainedSecurity).to.equal(U(2250)); // 50% of 4,500
      expect(before.credit).to.equal(U(95));
      const tx = await d.round({ payers: d.members.slice(1) });
      // dues 1,000 - 95 = 905, plus 10 penalty, all from retained
      await expect(tx).to.emit(d.group, "CollateralSeized").withArgs(m0.address, 3, 0, U(915), 0, 0);
      expect((await d.group.getMember(m0.address)).retainedSecurity).to.equal(U(2250 - 915));
      expect(await d.group.bondRemaining()).to.equal(U(500));
    });

    it("layers 2 -> 3 -> 4: retained runs out, bond covers the rest of the dues, penalty becomes debt", async () => {
      const d = await setup({ winnerRetentionBps: 2000 });
      const m0 = d.members[0];
      expect((await d.group.getMember(m0.address)).retainedSecurity).to.equal(U(900));
      const tx = await d.round({ payers: d.members.slice(1) });
      // dues 905: 900 from retained, 5 from bond; penalty 10 -> debt (bond never pays penalties)
      await expect(tx).to.emit(d.group, "CollateralSeized").withArgs(m0.address, 3, 0, U(900), U(5), U(10));
      const m = await d.group.getMember(m0.address);
      expect(m.retainedSecurity).to.equal(0n);
      expect(m.debt).to.equal(U(10));
      expect(await d.group.bondRemaining()).to.equal(U(495));
      expect((await d.group.getRound(3)).shortfall).to.equal(0n);
    });
  });

  describe("bond and shortfall", () => {
    // m0 loses collateral to a no-reveal penalty, doesn't win, then misses round 2.
    const setup = async (bond: bigint) => {
      const core = await deployCore();
      const d = await Driver.start(core, { noRevealPenalty: U(1000), organizerBond: bond });
      const [m0, m1] = d.members;
      await d.round({ payers: d.members, noReveal: [{ who: m0, discount: U(1) }], bids: [{ who: m1, discount: U(100) }] });
      // dividend: (100 - 5 + 1,000) / 5 = 219
      expect((await d.group.getMember(m0.address)).credit).to.equal(U(219));
      return d;
    };

    it("bond covers dues only, never the late penalty", async () => {
      const d = await setup(U(5000));
      const m0 = d.members[0];
      const tx = await d.round({ payers: d.members.slice(1) });
      await expect(tx).to.emit(d.group, "CollateralSeized").withArgs(m0.address, 2, 0, 0, U(781), U(10));
      expect(await d.group.bondRemaining()).to.equal(U(5000 - 781));
      expect((await d.group.getMember(m0.address)).debt).to.equal(U(10));
      expect((await d.group.getRound(2)).shortfall).to.equal(0n);
    });

    it("uncovered dues become the round's shortfall and reduce the winner's gross payout", async () => {
      const d = await setup(U(500));
      const [m0, , m2] = d.members;
      const tx = await d.round({ payers: d.members.slice(1), bids: [{ who: m2, discount: U(100) }] });
      // dues 781: 500 from bond, 281 uncovered; debt = 281 + 10 penalty
      await expect(tx).to.emit(d.group, "CollateralSeized").withArgs(m0.address, 2, 0, 0, U(500), U(291));
      const r = await d.group.getRound(2);
      expect(r.shortfall).to.equal(U(281));
      expect(r.grossPayout).to.equal(U(5000 - 100 - 281));
      await expect(tx)
        .to.emit(d.group, "RoundSettled")
        .withArgs(2, m2.address, U(100), U(5), U(19), U(4619), 923_800_000n /* 20% of 4,619 */, U(281));
    });
  });

  it("a defaulted member who receives the pot repays debt first; the rest is locked until cycle end", async () => {
    const core = await loadFixture(deployCore);
    const d = await Driver.start(core, {
      memberCount: 3,
      noRevealPenalty: U(1000),
      organizerBond: 0n,
      maxDiscountBps: 2000,
    });
    const [m0, m1, m2] = d.members;
    // R1: m0 commits and never reveals (collateral -> 0); m1 wins with 100.
    await d.round({ payers: d.members, noReveal: [{ who: m0, discount: U(1) }], bids: [{ who: m1, discount: U(100) }] });
    // R2: m0 misses -> defaults with nothing to seize -> debt.
    await d.round({ payers: [m1, m2] });
    const debt = (await d.group.getMember(m0.address)).debt;
    expect(debt).to.equal(U(1000 - 365 + 10)); // dues net of 365 credit, plus the penalty
    expect((await d.group.getRound(2)).winner).to.equal(m2.address);
    // R3 (final): m0 pays and receives the pot.
    const tx = await d.round({ payers: d.members });
    await expect(tx).to.emit(d.group, "DebtRepaid").withArgs(m0.address, 3, debt);
    const m = await d.group.getMember(m0.address);
    expect(m.debt).to.equal(0n);
    expect(m.retainedSecurity).to.equal(U(3000) - debt);
    expect(await d.group.withdrawable(m0.address)).to.equal(0n); // nothing claimable before cycle end

    // The recovered debt is shared by the two non-defaulted members only.
    expect(await d.group.recoveryShare()).to.equal(debt / 2n);
    await expect(d.group.connect(m0).claimFinal()).to.emit(d.group, "FinalClaimed").withArgs(m0.address, U(3000) - debt);
    d.model.claimFinal(m0.address);
    const m1v = await d.group.getMember(m1.address);
    await expect(d.group.connect(m1).claimFinal())
      .to.emit(d.group, "FinalClaimed")
      .withArgs(m1.address, m1v.collateral + m1v.retainedSecurity + m1v.credit + debt / 2n);
    d.model.claimFinal(m1.address);
    await d.check();
    await d.withdraw(m0);
    await d.withdraw(m1);
    await d.claim(m2);
    await d.withdraw(m2);
    await d.claim(core.organizer);
    await d.withdraw(core.organizer);
    expect(await core.usdc.balanceOf(await d.group.getAddress())).to.equal(0n);
    expect(d.ledger.withdrawn).to.equal(d.ledger.deposited);
  });

  it("outstanding debt is netted against what a member still holds at cycle end", async () => {
    const core = await loadFixture(deployCore);
    // m3's no-reveal penalty exceeds collateral -> debt, while m3 is not defaulted.
    const d = await Driver.start(core, { noRevealPenalty: U(1200), organizerBond: 0n });
    const m3 = d.members[3];
    await d.round({ payers: d.members, noReveal: [{ who: m3, discount: U(1) }], bids: [{ who: d.members[0], discount: U(100) }] });
    expect((await d.group.getMember(m3.address)).debt).to.equal(U(200));
    for (let r = 2; r <= 5; r++) await d.round({ payers: d.members });
    const m = await d.group.getMember(m3.address);
    expect(m.debt).to.equal(0n);
    expect(m.defaulted).to.equal(false);
    expect(await d.group.recoveryPool()).to.be.gt(0n);
    await d.closeOut();
  });

  it("if every member defaulted, the recovery pool is shared among all of them", async () => {
    const core = await loadFixture(deployCore);
    const d = await Driver.start(core, { memberCount: 3, organizerBond: 0n });
    for (let r = 1; r <= 3; r++) await d.round({ payers: [] });
    for (const m of d.members) expect((await d.group.getMember(m.address)).defaulted).to.equal(true);
    const share = await d.group.recoveryShare();
    expect(share).to.be.gt(0n);
    for (const m of d.members) {
      const v = await d.group.getMember(m.address);
      await expect(d.group.connect(m).claimFinal())
        .to.emit(d.group, "FinalClaimed")
        .withArgs(m.address, v.collateral + v.retainedSecurity + v.credit + share);
      d.model.claimFinal(m.address);
    }
    for (const m of d.members) await d.withdraw(m);
    await d.claim(core.organizer);
    await d.withdraw(core.organizer);
    expect(await core.usdc.balanceOf(await d.group.getAddress())).to.equal(0n);
    expect(d.ledger.withdrawn).to.equal(d.ledger.deposited);
  });

  it("shortfall bigger than pot minus discount: payout 0 and only the funded part of the discount is shared", async () => {
    const core = await loadFixture(deployCore);
    const d = await Driver.start(core, {
      contributionAmount: U(100),
      collateralAmount: U(100),
      organizerBond: 0n,
      maxDiscountBps: 5000,
      commissionBps: 1000,
      latePenalty: 0n,
    });
    const [m0, m1, m2, m3, m4] = d.members;
    await d.round({ payers: [m0, m4] }); // m1..m3 default; their collateral pays round 1
    const tx = await d.round({ payers: [m0, m4], bids: [{ who: m4, discount: U(250) }] });
    // funds = 200 (m0 + m4); shortfall 300; discount 250 > funds -> share 200, commission 20, 180/5 = 36
    await expect(tx).to.emit(d.group, "RoundSettled").withArgs(2, m4.address, U(250), U(20), U(36), 0, 0, U(300));
    for (let r = 3; r <= 5; r++) await d.round({ payers: [m0, m4] });
    void [m1, m2, m3];
    await d.closeOut();
  });
});

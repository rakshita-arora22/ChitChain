import { expect } from "chai";
import { loadFixture } from "@nomicfoundation/hardhat-network-helpers";
import { Phase, U, createGroup, deployCore, goTo, payAll, runRound, startedGroup } from "./helpers/fixtures";

describe("Contributions", () => {
  it("due is C with no credit; contribute pulls exactly that and emits ContributionPaid", async () => {
    const core = await loadFixture(deployCore);
    const { group, members } = await startedGroup(core);
    const [a] = members;
    expect(await group.amountDue(a.address)).to.equal(U(1000));
    const before = await core.usdc.balanceOf(a.address);
    await expect(group.connect(a).contribute())
      .to.emit(group, "ContributionPaid")
      .withArgs(a.address, 1, U(1000), 0, false);
    expect(await core.usdc.balanceOf(a.address)).to.equal(before - U(1000));
    expect((await group.getMember(a.address)).paidCurrentRound).to.equal(true);
    expect(await group.amountDue(a.address)).to.equal(0n);
    expect(await group.roundFunds()).to.equal(U(1000));
  });

  it("due is C minus the previous round's dividend credit", async () => {
    const core = await loadFixture(deployCore);
    const { group, members } = await startedGroup(core);
    await runRound(group, { payers: members, bids: [{ who: members[0], discount: U(500) }] });
    const b = members[1];
    expect((await group.getMember(b.address)).credit).to.equal(U(95));
    expect(await group.amountDue(b.address)).to.equal(U(905));
    const before = await core.usdc.balanceOf(b.address);
    await expect(group.connect(b).contribute())
      .to.emit(group, "ContributionPaid")
      .withArgs(b.address, 2, U(905), U(95), false);
    expect(await core.usdc.balanceOf(b.address)).to.equal(before - U(905));
    expect((await group.getMember(b.address)).credit).to.equal(0n);
  });

  it("credit greater than C covers the whole contribution and the rest carries over", async () => {
    const core = await loadFixture(deployCore);
    // Huge late penalty so one late payment produces a dividend bigger than C.
    const { group, members } = await startedGroup(core, {
      memberCount: 3,
      contributionAmount: U(100),
      collateralAmount: U(100),
      latePenalty: U(1000),
    });
    const [a, b, c] = members;
    await payAll(group, [a, b]);
    await goTo(group, "contributionEnd");
    expect(await group.amountDue(c.address)).to.equal(U(1100));
    await expect(group.connect(c).contribute()).to.emit(group, "ContributionPaid").withArgs(c.address, 1, U(1100), 0, true);
    await goTo(group, "revealEnd");
    await group.settleRound(); // no bids: a wins at discount 0; dividend 1000 / 3 = 333.333333 each

    const per = U(1000) / 3n;
    expect((await group.getRound(1)).dividendPerMember).to.equal(per);
    expect(await group.carriedDust()).to.equal(U(1000) - per * 3n);
    expect(await group.amountDue(b.address)).to.equal(0n);

    const before = await core.usdc.balanceOf(b.address);
    await expect(group.connect(b).contribute()).to.emit(group, "ContributionPaid").withArgs(b.address, 2, 0, U(100), false);
    expect(await core.usdc.balanceOf(b.address)).to.equal(before); // nothing pulled
    expect((await group.getMember(b.address)).credit).to.equal(per - U(100));
  });

  it("paying twice in the same round reverts", async () => {
    const core = await loadFixture(deployCore);
    const { group, members } = await startedGroup(core);
    await group.connect(members[0]).contribute();
    await expect(group.connect(members[0]).contribute()).to.be.revertedWithCustomError(group, "AlreadyPaid");
    await goTo(group, "contributionEnd");
    await expect(group.connect(members[0]).contribute()).to.be.revertedWithCustomError(group, "AlreadyPaid");
  });

  it("late payment during grace charges the penalty into the round's penalty pool", async () => {
    const core = await loadFixture(deployCore);
    const { group, members } = await startedGroup(core);
    await goTo(group, "contributionEnd");
    expect(await group.currentPhase()).to.equal(Phase.Grace);
    const a = members[0];
    expect(await group.amountDue(a.address)).to.equal(U(1010));
    const before = await core.usdc.balanceOf(a.address);
    await expect(group.connect(a).contribute()).to.emit(group, "ContributionPaid").withArgs(a.address, 1, U(1010), 0, true);
    expect(await core.usdc.balanceOf(a.address)).to.equal(before - U(1010));
    expect(await group.penaltiesPool()).to.equal(U(10));
    expect(await group.roundFunds()).to.equal(U(1000));
  });

  it("the last second of the contribution window is on time; the first second of grace is late", async () => {
    const core = await loadFixture(deployCore);
    const { group, members } = await startedGroup(core);
    await goTo(group, "contributionEnd", -2n); // next tx lands at contributionEnd - 1
    await expect(group.connect(members[0]).contribute()).to.emit(group, "ContributionPaid").withArgs(members[0].address, 1, U(1000), 0, false);
    await expect(group.connect(members[1]).contribute()).to.emit(group, "ContributionPaid").withArgs(members[1].address, 1, U(1010), 0, true);
  });

  it("payment after the grace period reverts", async () => {
    const core = await loadFixture(deployCore);
    const { group, members } = await startedGroup(core);
    await goTo(group, "graceEnd");
    await expect(group.connect(members[0]).contribute())
      .to.be.revertedWithCustomError(group, "WrongPhase")
      .withArgs(Phase.Contribution, Phase.Commit);
    expect(await group.amountDue(members[0].address)).to.equal(0n);
  });

  it("payment before start, from a non-member, or after completion reverts", async () => {
    const core = await loadFixture(deployCore);
    const { group, members } = await startedGroup(core, { memberCount: 3 });
    await expect(group.connect(core.outsider).contribute()).to.be.revertedWithCustomError(group, "NotMember");
    expect(await group.amountDue(core.outsider.address)).to.equal(0n);
    for (let r = 0; r < 3; r++) await runRound(group, { payers: members });
    await expect(group.connect(members[0]).contribute())
      .to.be.revertedWithCustomError(group, "WrongPhase")
      .withArgs(Phase.Contribution, Phase.Completed);

    const open = await createGroup(core);
    await expect(open.connect(members[0]).contribute())
      .to.be.revertedWithCustomError(open, "WrongPhase")
      .withArgs(Phase.Contribution, Phase.Open);
  });

  it("a defaulted member can (and should) still pay in later rounds, but can't bid", async () => {
    const core = await loadFixture(deployCore);
    const { group, members } = await startedGroup(core);
    const d = members[4];
    await runRound(group, { payers: members.slice(0, 4) });
    expect((await group.getMember(d.address)).defaulted).to.equal(true);

    await expect(group.connect(d).contribute()).to.emit(group, "ContributionPaid");
    expect((await group.getMember(d.address)).paidCurrentRound).to.equal(true);
    expect(await group.isEligibleToBid(d.address)).to.equal(false);
    // Paying keeps them from being charged again this round.
    await payAll(group, members.slice(0, 4));
    await goTo(group, "revealEnd");
    await expect(group.settleRound()).to.not.emit(group, "CollateralSeized");
  });

  it("zero-amount contributions transfer nothing but still count as paid", async () => {
    const core = await loadFixture(deployCore);
    const { group, members } = await startedGroup(core, {
      memberCount: 3,
      contributionAmount: U(100),
      collateralAmount: U(100),
      latePenalty: U(300),
    });
    await payAll(group, members.slice(0, 2));
    await goTo(group, "contributionEnd");
    await group.connect(members[2]).contribute();
    await goTo(group, "revealEnd");
    await group.settleRound(); // dividend 100 each = exactly C
    for (const m of members) expect(await group.amountDue(m.address)).to.equal(0n);
    await payAll(group, members);
    for (const m of members) expect((await group.getMember(m.address)).paidCurrentRound).to.equal(true);
  });
});

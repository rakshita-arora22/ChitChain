import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture } from "@nomicfoundation/hardhat-network-helpers";
import {
  Phase,
  Reason,
  Status,
  U,
  commit,
  createGroup,
  deployCore,
  goTo,
  joinAll,
  payAll,
  runRound,
  startedGroup,
} from "./helpers/fixtures";

describe("Settlement and money math", () => {
  describe("README worked example (N=5, C=1,000, D=500, commission 5%, retention 20%)", () => {
    it("matches every figure to the unit", async () => {
      const core = await loadFixture(deployCore);
      const { group, members } = await startedGroup(core);
      const [w] = members;
      const tx = await runRound(group, { payers: members, bids: [{ who: w, discount: U(500) }] });

      await expect(tx)
        .to.emit(group, "RoundSettled")
        .withArgs(1, w.address, U(500), U(25), U(95), U(4500), U(900), 0)
        .and.to.emit(group, "DividendCredited")
        .withArgs(1, U(95))
        .and.to.emit(group, "PayoutCredited")
        .withArgs(w.address, U(3600), Reason.WinnerPayout)
        .and.to.emit(group, "PayoutCredited")
        .withArgs(core.organizer.address, U(25), Reason.Commission);

      const r = await group.getRound(1);
      expect(r.winner).to.equal(w.address);
      expect(r.discount).to.equal(U(500));
      expect(r.commission).to.equal(U(25)); // 5% of 500
      expect(r.dividendPerMember).to.equal(U(95)); // (500 - 25) / 5
      expect(r.grossPayout).to.equal(U(4500)); // 5,000 - 500
      expect(r.retained).to.equal(U(900)); // 20% of 4,500
      expect(r.shortfall).to.equal(0n);
      expect(r.settled).to.equal(true);

      expect(await group.withdrawable(w.address)).to.equal(U(3600));
      expect(await group.withdrawable(core.organizer.address)).to.equal(U(25));
      const mw = await group.getMember(w.address);
      expect(mw.retainedSecurity).to.equal(U(900));
      expect(mw.credit).to.equal(U(95)); // the winner gets a dividend share too
      expect(mw.hasWon).to.equal(true);
      expect(mw.wonRound).to.equal(1n);
      expect(await group.carriedDust()).to.equal(0n);

      // Round 2: everyone pays 1,000 - 95 = 905.
      const g = await group.getAddress();
      const balBefore = await core.usdc.balanceOf(g);
      for (const m of members) {
        expect(await group.amountDue(m.address)).to.equal(U(905));
        await group.connect(m).contribute();
      }
      expect((await core.usdc.balanceOf(g)) - balBefore).to.equal(U(5 * 905));
      // 5 x 905 cash + 475 dividend already held = 5,000 = pot. The books balance.
      expect(await group.roundFunds()).to.equal(U(5000));
      expect(await group.roundFunds()).to.equal(await group.pot());
    });
  });

  it("indivisible dividend dust is carried into the next round and finally paid to the organizer", async () => {
    const core = await loadFixture(deployCore);
    const { group, members } = await startedGroup(core, {
      memberCount: 3,
      contributionAmount: 1000n,
      collateralAmount: 1000n,
      organizerBond: 0n,
      maxDiscountBps: 5000,
      commissionBps: 0,
      winnerRetentionBps: 0,
      latePenalty: 0n,
      noRevealPenalty: 0n,
    });
    const [a, b] = members;
    await runRound(group, { payers: members, bids: [{ who: a, discount: 10n }] });
    expect((await group.getRound(1)).dividendPerMember).to.equal(3n);
    expect(await group.carriedDust()).to.equal(1n);

    await runRound(group, { payers: members, bids: [{ who: b, discount: 4n }] });
    // pool = 4 + 1 carried = 5 -> 1 each, 2 left over
    expect((await group.getRound(2)).dividendPerMember).to.equal(1n);
    expect(await group.carriedDust()).to.equal(2n);

    const tx = await runRound(group, { payers: members });
    await expect(tx).to.emit(group, "PayoutCredited").withArgs(core.organizer.address, 2n, Reason.FinalDust);
    expect(await group.carriedDust()).to.equal(0n);
  });

  it("final round: pot goes to the one remaining member at discount 0 with no retention", async () => {
    const core = await loadFixture(deployCore);
    const { group, members } = await startedGroup(core, { memberCount: 3, contributionAmount: U(1000) });
    await runRound(group, { payers: members, bids: [{ who: members[1], discount: U(100) }] });
    await runRound(group, { payers: members, bids: [{ who: members[0], discount: U(100) }] });
    await payAll(group, members);
    await goTo(group, "graceEnd");
    expect(await group.currentPhase()).to.equal(Phase.AwaitingSettlement);
    const tx = await group.settleRound();
    await expect(tx).to.emit(group, "GroupCompleted");
    const r = await group.getRound(3);
    expect(r.winner).to.equal(members[2].address);
    expect(r.discount).to.equal(0n);
    expect(r.commission).to.equal(0n);
    expect(r.grossPayout).to.equal(U(3000));
    expect(r.retained).to.equal(0n);
    expect(await group.status()).to.equal(Status.Completed);
    expect(await group.currentPhase()).to.equal(Phase.Completed);
  });

  it("each member wins exactly once over a full cycle", async () => {
    const core = await loadFixture(deployCore);
    const { group, members } = await startedGroup(core);
    // Mix of bid wins and fallback wins.
    await runRound(group, { payers: members, bids: [{ who: members[3], discount: U(200) }] });
    await runRound(group, { payers: members });
    await runRound(group, { payers: members, bids: [{ who: members[4], discount: U(50) }, { who: members[1], discount: U(60) }] });
    await runRound(group, { payers: members });
    await runRound(group, { payers: members });
    const winners = [];
    for (let r = 1; r <= 5; r++) winners.push((await group.getRound(r)).winner);
    expect(new Set(winners).size).to.equal(5);
    expect(winners).to.deep.equal([members[3], members[0], members[1], members[2], members[4]].map((m) => m.address));
    for (const m of members) expect((await group.getMember(m.address)).hasWon).to.equal(true);
  });

  it("settlement is permissionless and starts the next round immediately", async () => {
    const core = await loadFixture(deployCore);
    const { group, members } = await startedGroup(core);
    await payAll(group, members);
    await goTo(group, "revealEnd");
    const tx = await group.connect(core.outsider).settleRound();
    const ts = BigInt((await ethers.provider.getBlock(tx.blockNumber!))!.timestamp);
    await expect(tx).to.emit(group, "RoundStarted").withArgs(2, ts);
    expect(await group.currentRound()).to.equal(2n);
    expect(await group.roundStart(2)).to.equal(ts);
    expect(await group.currentPhase()).to.equal(Phase.Contribution);
  });

  it("phases run Contribution -> Grace -> Commit -> Reveal -> AwaitingSettlement", async () => {
    const core = await loadFixture(deployCore);
    const { group } = await startedGroup(core);
    expect(await group.currentPhase()).to.equal(Phase.Contribution);
    await goTo(group, "contributionEnd");
    expect(await group.currentPhase()).to.equal(Phase.Grace);
    await goTo(group, "graceEnd");
    expect(await group.currentPhase()).to.equal(Phase.Commit);
    await goTo(group, "commitEnd");
    expect(await group.currentPhase()).to.equal(Phase.Reveal);
    await goTo(group, "revealEnd");
    expect(await group.currentPhase()).to.equal(Phase.AwaitingSettlement);
    expect((await group.getState()).phase).to.equal(Phase.AwaitingSettlement);
  });

  it("settling before the reveal phase ends reverts", async () => {
    const core = await loadFixture(deployCore);
    const open = await createGroup(core);
    await expect(open.settleRound())
      .to.be.revertedWithCustomError(open, "WrongPhase")
      .withArgs(Phase.AwaitingSettlement, Phase.Open);

    const { group, members } = await startedGroup(core);
    await expect(group.settleRound())
      .to.be.revertedWithCustomError(group, "WrongPhase")
      .withArgs(Phase.AwaitingSettlement, Phase.Contribution);
    await payAll(group, members);
    await goTo(group, "commitEnd");
    await expect(group.settleRound())
      .to.be.revertedWithCustomError(group, "WrongPhase")
      .withArgs(Phase.AwaitingSettlement, Phase.Reveal);
    await goTo(group, "revealEnd", -1n); // block mined at revealEnd - 1, so the next tx lands exactly at revealEnd
    await expect(group.settleRound()).to.not.be.reverted;
  });

  it("settling twice reverts (the next round has already started); so does settling after completion", async () => {
    const core = await loadFixture(deployCore);
    const { group, members } = await startedGroup(core, { memberCount: 3 });
    await runRound(group, { payers: members });
    await expect(group.settleRound())
      .to.be.revertedWithCustomError(group, "WrongPhase")
      .withArgs(Phase.AwaitingSettlement, Phase.Contribution);
    await runRound(group, { payers: members });
    await runRound(group, { payers: members });
    await expect(group.settleRound())
      .to.be.revertedWithCustomError(group, "WrongPhase")
      .withArgs(Phase.AwaitingSettlement, Phase.Completed);
  });

  it("commission 0 and retention 0: winner can claim the whole gross payout", async () => {
    const core = await loadFixture(deployCore);
    const { group, members } = await startedGroup(core, { commissionBps: 0, winnerRetentionBps: 0 });
    await runRound(group, { payers: members, bids: [{ who: members[0], discount: U(500) }] });
    const r = await group.getRound(1);
    expect(r.commission).to.equal(0n);
    expect(r.dividendPerMember).to.equal(U(100));
    expect(r.retained).to.equal(0n);
    expect(await group.withdrawable(members[0].address)).to.equal(U(4500));
    expect(await group.withdrawable(core.organizer.address)).to.equal(0n);
  });

  it("retention 100%: the whole gross payout is held as security", async () => {
    const core = await loadFixture(deployCore);
    const { group, members } = await startedGroup(core, { winnerRetentionBps: 10000 });
    await runRound(group, { payers: members, bids: [{ who: members[0], discount: U(500) }] });
    expect((await group.getRound(1)).retained).to.equal(U(4500));
    expect(await group.withdrawable(members[0].address)).to.equal(0n);
    expect((await group.getMember(members[0].address)).retainedSecurity).to.equal(U(4500));
  });

  it("commission is a percentage of the discount, never of the pot", async () => {
    const core = await loadFixture(deployCore);
    const { group, members } = await startedGroup(core, { commissionBps: 2000, maxDiscountBps: 5000 });
    await runRound(group, { payers: members, bids: [{ who: members[0], discount: U(2500) }] });
    const r = await group.getRound(1);
    expect(r.commission).to.equal(U(500)); // 20% of 2,500
    expect(r.commission).to.be.lte(r.discount);
    expect(r.dividendPerMember).to.equal(U(400)); // (2,500 - 500) / 5
  });

  describe("withdraw and claimFinal", () => {
    it("withdraw sends the full balance once; a second call reverts", async () => {
      const core = await loadFixture(deployCore);
      const { group, members } = await startedGroup(core);
      await runRound(group, { payers: members, bids: [{ who: members[0], discount: U(500) }] });
      const before = await core.usdc.balanceOf(members[0].address);
      await expect(group.connect(members[0]).withdraw()).to.emit(group, "Withdrawn").withArgs(members[0].address, U(3600));
      expect(await core.usdc.balanceOf(members[0].address)).to.equal(before + U(3600));
      expect(await group.withdrawable(members[0].address)).to.equal(0n);
      await expect(group.connect(members[0]).withdraw()).to.be.revertedWithCustomError(group, "NothingToWithdraw");
      await expect(group.connect(core.outsider).withdraw()).to.be.revertedWithCustomError(group, "NothingToWithdraw");
    });

    it("claimFinal only after completion, once per account, members and organizer only", async () => {
      const core = await loadFixture(deployCore);
      const { group, members } = await startedGroup(core, { memberCount: 3 });
      await expect(group.connect(members[0]).claimFinal())
        .to.be.revertedWithCustomError(group, "WrongPhase")
        .withArgs(Phase.Completed, Phase.Contribution);
      for (let i = 0; i < 3; i++) await runRound(group, { payers: members });

      await expect(group.connect(core.outsider).claimFinal()).to.be.revertedWithCustomError(group, "NotMember");
      // Round 1's fallback winner had 20% of 3,000 retained: collateral + 600 comes back.
      await expect(group.connect(members[0]).claimFinal()).to.emit(group, "FinalClaimed").withArgs(members[0].address, U(1600));
      // The final-round winner has no retention: just the collateral.
      await expect(group.connect(members[2]).claimFinal()).to.emit(group, "FinalClaimed").withArgs(members[2].address, U(1000));
      await expect(group.connect(members[0]).claimFinal()).to.be.revertedWithCustomError(group, "AlreadyClaimed");
      // The organizer gets the whole unused bond back.
      await expect(group.connect(core.organizer).claimFinal()).to.emit(group, "FinalClaimed").withArgs(core.organizer.address, U(500));
      await expect(group.connect(core.organizer).claimFinal()).to.be.revertedWithCustomError(group, "AlreadyClaimed");
      expect((await group.getMember(members[0].address)).finalClaimed).to.equal(true);
    });

    it("final claim includes leftover credit and retained security", async () => {
      const core = await loadFixture(deployCore);
      const { group, members } = await startedGroup(core, { memberCount: 3, latePenalty: U(30) });
      const [a, b, c] = members;
      await runRound(group, { payers: members, bids: [{ who: a, discount: U(300) }] });
      await runRound(group, { payers: members });
      // Final round: c pays late, so 30 of penalties is credited 10 each and never used.
      await payAll(group, [a, b]);
      await goTo(group, "contributionEnd");
      await group.connect(c).contribute();
      await goTo(group, "graceEnd");
      await group.settleRound();
      const ma = await group.getMember(a.address);
      expect(ma.credit).to.equal(U(10));
      expect(ma.retainedSecurity).to.be.gt(0n);
      const expected = ma.collateral + ma.retainedSecurity + ma.credit;
      await expect(group.connect(a).claimFinal()).to.emit(group, "FinalClaimed").withArgs(a.address, expected);
      const after = await group.getMember(a.address);
      expect(after.collateral + after.retainedSecurity + after.credit).to.equal(0n);
    });
  });

  describe("views", () => {
    it("getState, getRound and getMembers report consistent values", async () => {
      const core = await loadFixture(deployCore);
      const group = await createGroup(core);
      let st = await group.getState();
      expect(st.status).to.equal(Status.Open);
      expect(st.currentRound).to.equal(0n);
      expect(st.roundStart).to.equal(0n);
      expect(st.pot).to.equal(U(5000));
      expect(st.bondRemaining).to.equal(U(500));
      expect((await group.getMember(core.outsider.address)).paidCurrentRound).to.equal(false);

      await joinAll(core, group, core.members.slice(0, 5));
      await group.connect(core.organizer).start();
      await group.connect(core.members[0]).contribute();
      st = await group.getState();
      expect(st.joinedCount).to.equal(5n);
      expect(st.roundFunds).to.equal(U(1000));
      expect(st.blockTimestamp).to.be.gt(0n);

      const list = await group.getMembers();
      expect(list.length).to.equal(5);
      expect(list[0].paidCurrentRound).to.equal(true);
      expect(list[1].paidCurrentRound).to.equal(false);
      expect((await group.getRound(1)).settled).to.equal(false);
      expect((await group.getCommit(1, core.members[0].address)).commitment).to.equal(ethers.ZeroHash);
    });

    it("totalLiabilities equals the token balance through a normal round", async () => {
      const core = await loadFixture(deployCore);
      const { group, members } = await startedGroup(core);
      const g = await group.getAddress();
      const check = async () => expect(await group.totalLiabilities()).to.equal(await core.usdc.balanceOf(g));
      await check();
      await payAll(group, members);
      await check();
      await goTo(group, "graceEnd");
      await commit(group, members[0], U(400));
      await goTo(group, "revealEnd");
      await group.settleRound();
      await check();
      await group.connect(members[0]).withdraw();
      await check();
    });
  });
});

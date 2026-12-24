import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture } from "@nomicfoundation/hardhat-network-helpers";
import {
  Phase,
  U,
  chainId,
  commit,
  commitmentOf,
  createGroup,
  deployCore,
  goTo,
  joinAll,
  payAll,
  randomSalt,
  runRound,
  startedGroup,
} from "./helpers/fixtures";

/** Started 5-member group with everyone paid and the clock at the commit phase. */
async function inCommitPhase() {
  const core = await deployCore();
  const { group, members } = await startedGroup(core);
  await payAll(group, members);
  await goTo(group, "graceEnd");
  return { core, group, members };
}

describe("Sealed-bid auction", () => {
  it("valid commit then reveal; nothing about the amount is on-chain before reveal", async () => {
    const { group, members } = await loadFixture(inCommitPhase);
    const a = members[0];
    const salt = randomSalt();
    const h = commitmentOf(U(400), salt, a.address, await group.getAddress(), await chainId(), 1n);

    const tx = await group.connect(a).commitBid(h);
    await expect(tx).to.emit(group, "BidCommitted").withArgs(a.address, 1, 1);
    const receipt = await tx.wait();
    // The commit event carries only member, round and sequence number.
    const parsed = group.interface.parseLog(receipt!.logs[0])!;
    expect(parsed.args.length).to.equal(3);

    let c = await group.getCommit(1, a.address);
    expect(c.commitment).to.equal(h);
    expect(c.seq).to.equal(1n);
    expect(c.revealed).to.equal(false);
    expect(c.discount).to.equal(0n);

    await goTo(group, "commitEnd");
    expect(await group.currentPhase()).to.equal(Phase.Reveal);
    await expect(group.connect(a).revealBid(U(400), salt)).to.emit(group, "BidRevealed").withArgs(a.address, 1, U(400));
    c = await group.getCommit(1, a.address);
    expect(c.revealed).to.equal(true);
    expect(c.discount).to.equal(U(400));
  });

  describe("replay protection: the reveal must match every field of the commitment", () => {
    async function committed() {
      const ctx = await inCommitPhase();
      const [a, b] = ctx.members;
      const salt = randomSalt();
      const g = await ctx.group.getAddress();
      const id = await chainId();
      await ctx.group.connect(a).commitBid(commitmentOf(U(300), salt, a.address, g, id, 1n));
      return { ...ctx, a, b, salt, g, id };
    }

    it("wrong salt", async () => {
      const { group, a } = await loadFixture(committed);
      await goTo(group, "commitEnd");
      await expect(group.connect(a).revealBid(U(300), randomSalt())).to.be.revertedWithCustomError(group, "CommitmentMismatch");
    });

    it("wrong amount", async () => {
      const { group, a, salt } = await loadFixture(committed);
      await goTo(group, "commitEnd");
      await expect(group.connect(a).revealBid(U(301), salt)).to.be.revertedWithCustomError(group, "CommitmentMismatch");
    });

    it("wrong sender (copying someone else's commitment)", async () => {
      const { group, a, b, salt, g, id } = await loadFixture(committed);
      // b copies a's hash and tries to reveal a's values
      await group.connect(b).commitBid(commitmentOf(U(300), salt, a.address, g, id, 1n));
      await goTo(group, "commitEnd");
      await expect(group.connect(b).revealBid(U(300), salt)).to.be.revertedWithCustomError(group, "CommitmentMismatch");
    });

    it("wrong round", async () => {
      const { group, b, g, id } = await loadFixture(committed);
      const salt = randomSalt();
      await group.connect(b).commitBid(commitmentOf(U(300), salt, b.address, g, id, 2n));
      await goTo(group, "commitEnd");
      await expect(group.connect(b).revealBid(U(300), salt)).to.be.revertedWithCustomError(group, "CommitmentMismatch");
    });

    it("wrong group contract", async () => {
      const { group, b, id } = await loadFixture(committed);
      const salt = randomSalt();
      await group.connect(b).commitBid(commitmentOf(U(300), salt, b.address, ethers.Wallet.createRandom().address, id, 1n));
      await goTo(group, "commitEnd");
      await expect(group.connect(b).revealBid(U(300), salt)).to.be.revertedWithCustomError(group, "CommitmentMismatch");
    });

    it("wrong chain id", async () => {
      const { group, b, g } = await loadFixture(committed);
      const salt = randomSalt();
      await group.connect(b).commitBid(commitmentOf(U(300), salt, b.address, g, 80002n, 1n));
      await goTo(group, "commitEnd");
      await expect(group.connect(b).revealBid(U(300), salt)).to.be.revertedWithCustomError(group, "CommitmentMismatch");
    });

    it("abi.encodePacked hashing is not accepted", async () => {
      const { group, b, g, id } = await loadFixture(committed);
      const salt = randomSalt();
      const packed = ethers.solidityPackedKeccak256(
        ["uint256", "bytes32", "address", "address", "uint256", "uint256"],
        [U(300), salt, b.address, g, id, 1n],
      );
      await group.connect(b).commitBid(packed);
      await goTo(group, "commitEnd");
      await expect(group.connect(b).revealBid(U(300), salt)).to.be.revertedWithCustomError(group, "CommitmentMismatch");
    });
  });

  describe("windows", () => {
    it("commit only during the commit phase", async () => {
      const core = await loadFixture(deployCore);
      const { group, members } = await startedGroup(core);
      const a = members[0];
      await group.connect(a).contribute();
      await expect(group.connect(a).commitBid(ethers.id("x")))
        .to.be.revertedWithCustomError(group, "WrongPhase")
        .withArgs(Phase.Commit, Phase.Contribution);
      await goTo(group, "contributionEnd");
      await expect(group.connect(a).commitBid(ethers.id("x")))
        .to.be.revertedWithCustomError(group, "WrongPhase")
        .withArgs(Phase.Commit, Phase.Grace);
      await goTo(group, "commitEnd");
      await expect(group.connect(a).commitBid(ethers.id("x")))
        .to.be.revertedWithCustomError(group, "WrongPhase")
        .withArgs(Phase.Commit, Phase.Reveal);
    });

    it("reveal only during the reveal phase", async () => {
      const { group, members } = await loadFixture(inCommitPhase);
      const c = await commit(group, members[0], U(100));
      await expect(group.connect(c.who).revealBid(c.discount, c.salt))
        .to.be.revertedWithCustomError(group, "WrongPhase")
        .withArgs(Phase.Reveal, Phase.Commit);
      await goTo(group, "revealEnd");
      await expect(group.connect(c.who).revealBid(c.discount, c.salt))
        .to.be.revertedWithCustomError(group, "WrongPhase")
        .withArgs(Phase.Reveal, Phase.AwaitingSettlement);
    });

    it("with a zero grace period, the commit phase follows the contribution window directly", async () => {
      const core = await loadFixture(deployCore);
      const { group } = await startedGroup(core, { gracePeriod: 0 });
      await goTo(group, "contributionEnd");
      expect(await group.currentPhase()).to.equal(Phase.Commit);
    });

    it("the final round has no auction", async () => {
      const core = await loadFixture(deployCore);
      const { group, members } = await startedGroup(core, { memberCount: 3 });
      await runRound(group, { payers: members });
      await runRound(group, { payers: members });
      const st = await group.getState();
      expect(st.commitEnd).to.equal(st.graceEnd);
      expect(st.revealEnd).to.equal(st.graceEnd);
      await payAll(group, members);
      const last = members[2];
      expect(await group.isEligibleToBid(last.address)).to.equal(false);
      await goTo(group, "graceEnd");
      expect(await group.currentPhase()).to.equal(Phase.AwaitingSettlement);
      await expect(group.connect(last).commitBid(ethers.id("x")))
        .to.be.revertedWithCustomError(group, "WrongPhase")
        .withArgs(Phase.Commit, Phase.AwaitingSettlement);
    });
  });

  describe("bid bounds and eligibility", () => {
    it("discount above the maximum reverts on reveal; exactly the maximum is fine", async () => {
      const { group, members } = await loadFixture(inCommitPhase);
      const max = await group.maxDiscount();
      expect(max).to.equal(U(1000)); // 20% of 5,000
      const over = await commit(group, members[0], max + 1n);
      const exact = await commit(group, members[1], max);
      await goTo(group, "commitEnd");
      await expect(group.connect(over.who).revealBid(over.discount, over.salt)).to.be.revertedWithCustomError(
        group,
        "DiscountTooHigh",
      );
      await expect(group.connect(exact.who).revealBid(exact.discount, exact.salt)).to.emit(group, "BidRevealed");
    });

    it("unpaid members cannot bid", async () => {
      const core = await loadFixture(deployCore);
      const { group, members } = await startedGroup(core);
      await payAll(group, members.slice(1));
      await goTo(group, "graceEnd");
      expect(await group.isEligibleToBid(members[0].address)).to.equal(false);
      await expect(group.connect(members[0]).commitBid(ethers.id("x"))).to.be.revertedWithCustomError(group, "NotEligible");
    });

    it("defaulted members cannot bid even after paying", async () => {
      const core = await loadFixture(deployCore);
      const { group, members } = await startedGroup(core);
      await runRound(group, { payers: members.slice(1) }); // members[0] defaults
      await payAll(group, members);
      await goTo(group, "graceEnd");
      expect(await group.isEligibleToBid(members[0].address)).to.equal(false);
      await expect(group.connect(members[0]).commitBid(ethers.id("x"))).to.be.revertedWithCustomError(group, "NotEligible");
    });

    it("previous winners cannot bid", async () => {
      const core = await loadFixture(deployCore);
      const { group, members } = await startedGroup(core);
      await runRound(group, { payers: members, bids: [{ who: members[2], discount: U(10) }] });
      await payAll(group, members);
      await goTo(group, "graceEnd");
      expect(await group.isEligibleToBid(members[2].address)).to.equal(false);
      await expect(group.connect(members[2]).commitBid(ethers.id("x"))).to.be.revertedWithCustomError(group, "AlreadyWon");
    });

    it("outsiders and the organizer cannot bid; empty commitments are rejected", async () => {
      const { core, group, members } = await loadFixture(inCommitPhase);
      await expect(group.connect(core.outsider).commitBid(ethers.id("x"))).to.be.revertedWithCustomError(group, "NotMember");
      await expect(group.connect(core.organizer).commitBid(ethers.id("x"))).to.be.revertedWithCustomError(group, "NotMember");
      await expect(group.connect(members[0]).commitBid(ethers.ZeroHash)).to.be.revertedWithCustomError(
        group,
        "InvalidCommitment",
      );
      expect(await group.isEligibleToBid(core.outsider.address)).to.equal(false);
      expect(await group.isEligibleToBid(members[0].address)).to.equal(true);
    });

    it("reveal without a commitment, or twice, reverts", async () => {
      const { group, members } = await loadFixture(inCommitPhase);
      const c = await commit(group, members[0], U(100));
      await goTo(group, "commitEnd");
      await expect(group.connect(members[1]).revealBid(U(100), c.salt)).to.be.revertedWithCustomError(group, "NoCommitment");
      await group.connect(c.who).revealBid(c.discount, c.salt);
      await expect(group.connect(c.who).revealBid(c.discount, c.salt)).to.be.revertedWithCustomError(group, "AlreadyRevealed");
    });

    it("isEligibleToBid is false while Open", async () => {
      const core = await loadFixture(deployCore);
      const group = await createGroup(core);
      await joinAll(core, group, [core.members[0]]);
      expect(await group.isEligibleToBid(core.members[0].address)).to.equal(false);
    });
  });

  describe("overwriting and winner selection", () => {
    it("re-committing replaces the old commitment and takes a new sequence number", async () => {
      const { group, members } = await loadFixture(inCommitPhase);
      const a = members[0];
      const first = await commit(group, a, U(100));
      const second = await commit(group, a, U(200));
      const c = await group.getCommit(1, a.address);
      expect(c.seq).to.equal(2n);
      await goTo(group, "commitEnd");
      await expect(group.connect(a).revealBid(first.discount, first.salt)).to.be.revertedWithCustomError(
        group,
        "CommitmentMismatch",
      );
      await group.connect(a).revealBid(second.discount, second.salt);
      await goTo(group, "revealEnd");
      await group.settleRound();
      expect((await group.getRound(1)).discount).to.equal(U(200));
    });

    it("highest revealed discount wins, regardless of join or commit order", async () => {
      const { group, members } = await loadFixture(inCommitPhase);
      const bids = [U(100), U(700), U(300)];
      const cs = [];
      for (let i = 0; i < 3; i++) cs.push(await commit(group, members[i], bids[i]));
      await goTo(group, "commitEnd");
      for (const c of cs) await group.connect(c.who).revealBid(c.discount, c.salt);
      await goTo(group, "revealEnd");
      await group.settleRound();
      const r = await group.getRound(1);
      expect(r.winner).to.equal(members[1].address);
      expect(r.discount).to.equal(U(700));
    });

    it("ties go to the earliest commitment (lowest seq), not join order", async () => {
      const { group, members } = await loadFixture(inCommitPhase);
      const [a, b, c] = members;
      const cb = await commit(group, b, U(300)); // seq 1
      const cc = await commit(group, c, U(300)); // seq 2
      const ca = await commit(group, a, U(300)); // seq 3, joined first
      await goTo(group, "commitEnd");
      for (const x of [ca, cc, cb]) await group.connect(x.who).revealBid(x.discount, x.salt);
      await goTo(group, "revealEnd");
      await group.settleRound();
      expect((await group.getRound(1)).winner).to.equal(b.address);
    });

    it("re-committing moves a bidder behind others in a tie", async () => {
      const { group, members } = await loadFixture(inCommitPhase);
      const [a, b] = members;
      await commit(group, a, U(300)); // seq 1
      const cb = await commit(group, b, U(300)); // seq 2
      const ca = await commit(group, a, U(300)); // seq 3 replaces seq 1
      await goTo(group, "commitEnd");
      for (const x of [ca, cb]) await group.connect(x.who).revealBid(x.discount, x.salt);
      await goTo(group, "revealEnd");
      await group.settleRound();
      expect((await group.getRound(1)).winner).to.equal(b.address);
    });

    it("a revealed zero-discount bid beats the fallback", async () => {
      const { group, members } = await loadFixture(inCommitPhase);
      const c = await commit(group, members[3], 0n);
      await goTo(group, "commitEnd");
      await group.connect(c.who).revealBid(0n, c.salt);
      await goTo(group, "revealEnd");
      await group.settleRound();
      expect((await group.getRound(1)).winner).to.equal(members[3].address);
    });

    it("no reveals: first eligible member in join order wins at discount 0", async () => {
      const core = await loadFixture(deployCore);
      const { group, members } = await startedGroup(core);
      // Round 1: members[0] wins with a bid.
      await runRound(group, { payers: members, bids: [{ who: members[0], discount: U(100) }] });
      // Round 2: members[1] doesn't pay (defaults); members[2] commits but never reveals.
      await payAll(group, [members[0], members[2], members[3], members[4]]);
      await goTo(group, "graceEnd");
      await commit(group, members[2], U(50));
      await goTo(group, "revealEnd");
      await group.settleRound();
      const r = await group.getRound(2);
      // [0] already won, [1] defaulted, [2] paid and eligible (committing without revealing doesn't disqualify)
      expect(r.winner).to.equal(members[2].address);
      expect(r.discount).to.equal(0n);
    });

    it("nobody eligible: first non-winner in join order, even if defaulted", async () => {
      const core = await loadFixture(deployCore);
      const { group, members } = await startedGroup(core, { memberCount: 3 });
      await runRound(group, { payers: members, bids: [{ who: members[0], discount: U(100) }] });
      await payAll(group, [members[0]]); // members[1] and [2] both default
      await goTo(group, "revealEnd");
      await group.settleRound();
      expect((await group.getRound(2)).winner).to.equal(members[1].address);
      expect((await group.getMember(members[1].address)).defaulted).to.equal(true);
    });
  });

  describe("no-reveal penalty", () => {
    it("is taken from collateral and shared as dividend", async () => {
      const { group, members } = await loadFixture(inCommitPhase);
      const a = members[0];
      await commit(group, a, U(100));
      await goTo(group, "revealEnd");
      await expect(group.settleRound()).to.emit(group, "NoRevealPenalized").withArgs(a.address, 1, U(20), 0);
      const m = await group.getMember(a.address);
      expect(m.collateral).to.equal(U(980));
      expect(m.debt).to.equal(0n);
      expect(m.defaulted).to.equal(false);
      // fallback winner is a (first eligible); dividend = 20 / 5 = 4 each
      expect((await group.getRound(1)).dividendPerMember).to.equal(U(4));
    });

    it("spills into debt when collateral is short", async () => {
      const core = await loadFixture(deployCore);
      const { group, members } = await startedGroup(core, { noRevealPenalty: U(1500) });
      await payAll(group, members);
      await goTo(group, "graceEnd");
      await commit(group, members[1], U(100));
      await goTo(group, "revealEnd");
      await expect(group.settleRound())
        .to.emit(group, "NoRevealPenalized")
        .withArgs(members[1].address, 1, U(1500), U(500));
      const m = await group.getMember(members[1].address);
      expect(m.collateral).to.equal(0n);
      expect(m.debt).to.equal(U(500));
    });

    it("revealers are not penalized", async () => {
      const { group, members } = await loadFixture(inCommitPhase);
      const c = await commit(group, members[0], U(100));
      await goTo(group, "commitEnd");
      await group.connect(c.who).revealBid(c.discount, c.salt);
      await goTo(group, "revealEnd");
      await expect(group.settleRound()).to.not.emit(group, "NoRevealPenalized");
    });
  });
});

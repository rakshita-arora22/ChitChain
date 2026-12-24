import { expect } from "chai";
import { ethers, artifacts } from "hardhat";
import { loadFixture } from "@nomicfoundation/hardhat-network-helpers";
import { Phase, U, commit, deployCore, goTo, payAll, runRound, startedGroup } from "./helpers/fixtures";

/** Opcodes in runtime bytecode, skipping PUSH data and the CBOR metadata tail. */
function opcodes(hex: string): Set<number> {
  const code = ethers.getBytes(hex);
  const metaLen = (code[code.length - 2] << 8) | code[code.length - 1];
  const end = code.length - metaLen - 2;
  const ops = new Set<number>();
  for (let i = 0; i < end; i++) {
    const op = code[i];
    ops.add(op);
    if (op >= 0x60 && op <= 0x7f) i += op - 0x5f; // PUSH1..PUSH32
  }
  return ops;
}

const SELFDESTRUCT = 0xff;
const DELEGATECALL = 0xf4;
const CALLCODE = 0xf2;

describe("Access control: what the organizer cannot do", () => {
  describe("no hidden powers in the code", () => {
    it("ChitGroup exposes exactly these state-changing functions, none of them admin-only", async () => {
      const { abi } = await artifacts.readArtifact("ChitGroup");
      const mutating = abi
        .filter((f: { type: string; stateMutability: string }) => f.type === "function" && !["view", "pure"].includes(f.stateMutability))
        .map((f: { name: string }) => f.name)
        .sort();
      expect(mutating).to.deep.equal(
        [
          "addInvitees",
          "cancel",
          "claimFinal",
          "commitBid",
          "contribute",
          "initialize",
          "join",
          "leave",
          "removeInvitees",
          "revealBid",
          "settleRound",
          "start",
          "withdraw",
        ].sort(),
      );
      // In particular, nothing like these exists:
      const names = new Set(abi.map((f: { name?: string }) => f.name));
      for (const n of ["pause", "unpause", "upgradeTo", "upgradeToAndCall", "setConfig", "setWinner", "skipMember", "rescue", "sweep", "emergencyWithdraw", "transferOwnership", "owner"]) {
        expect(names.has(n), n).to.equal(false);
      }
    });

    it("ChitFactory has no owner and no admin functions", async () => {
      const { abi } = await artifacts.readArtifact("ChitFactory");
      const mutating = abi
        .filter((f: { type: string; stateMutability: string }) => f.type === "function" && !["view", "pure"].includes(f.stateMutability))
        .map((f: { name: string }) => f.name)
        .sort();
      expect(mutating).to.deep.equal(["createGroup", "onMemberJoined", "onMemberLeft"]);
    });

    it("runtime bytecode contains no SELFDESTRUCT, DELEGATECALL or CALLCODE (no upgrade path, no escape hatch)", async () => {
      for (const name of ["ChitGroup", "ChitFactory"]) {
        const { deployedBytecode } = await artifacts.readArtifact(name);
        const ops = opcodes(deployedBytecode);
        expect(ops.has(SELFDESTRUCT), `${name} SELFDESTRUCT`).to.equal(false);
        expect(ops.has(DELEGATECALL), `${name} DELEGATECALL`).to.equal(false);
        expect(ops.has(CALLCODE), `${name} CALLCODE`).to.equal(false);
      }
    });

    it("each group is a fixed EIP-1167 clone of the factory's immutable implementation", async () => {
      const core = await loadFixture(deployCore);
      const { group } = await startedGroup(core);
      const impl = (await core.factory.implementation()).toLowerCase().slice(2);
      const code = await ethers.provider.getCode(await group.getAddress());
      expect(code).to.equal(`0x363d3d373d3d3d363d73${impl}5af43d82803e903d91602b57fd5bf3`);
    });
  });

  describe("behaviour", () => {
    it("cannot move member funds: withdraw only ever pays the caller's own balance", async () => {
      const core = await loadFixture(deployCore);
      const { group, members } = await startedGroup(core, { organizerBond: 0, commissionBps: 0 });
      await runRound(group, { payers: members, bids: [{ who: members[0], discount: U(500) }] });
      expect(await group.withdrawable(members[0].address)).to.be.gt(0n);
      await expect(group.connect(core.organizer).withdraw()).to.be.revertedWithCustomError(group, "NothingToWithdraw");
      expect(await group.withdrawable(members[0].address)).to.equal(U(3600));
    });

    it("cannot take collateral: organizer's final claim is only the unused bond", async () => {
      const core = await loadFixture(deployCore);
      const { group, members } = await startedGroup(core, { memberCount: 3 });
      for (let i = 0; i < 3; i++) await runRound(group, { payers: members });
      const before = await group.getMembers();
      await expect(group.connect(core.organizer).claimFinal()).to.emit(group, "FinalClaimed").withArgs(core.organizer.address, U(500));
      const after = await group.getMembers();
      for (let i = 0; i < 3; i++) expect(after[i].collateral).to.equal(before[i].collateral);
    });

    it("cannot change any parameter after creation", async () => {
      const core = await loadFixture(deployCore);
      const { group, members } = await startedGroup(core, { memberCount: 3 });
      const cfg = await group.getConfig();
      for (let i = 0; i < 3; i++) await runRound(group, { payers: members });
      expect(await group.getConfig()).to.deep.equal(cfg);
      await expect(group.connect(core.organizer).addInvitees([core.outsider.address])).to.be.revertedWithCustomError(
        group,
        "WrongPhase",
      );
    });

    it("cannot change or reveal anyone's bid", async () => {
      const core = await loadFixture(deployCore);
      const { group, members } = await startedGroup(core);
      await payAll(group, members);
      await goTo(group, "graceEnd");
      const c = await commit(group, members[0], U(300));
      const stored = await group.getCommit(1, members[0].address);
      await expect(group.connect(core.organizer).commitBid(ethers.id("override"))).to.be.revertedWithCustomError(group, "NotMember");
      expect(await group.getCommit(1, members[0].address)).to.deep.equal(stored);
      await goTo(group, "commitEnd");
      await expect(group.connect(core.organizer).revealBid(c.discount, c.salt)).to.be.revertedWithCustomError(group, "NoCommitment");
    });

    it("cannot pick or override the winner: settling as organizer gives the same result as anyone", async () => {
      const core = await loadFixture(deployCore);
      const { group, members } = await startedGroup(core);
      await runRound(group, {
        payers: members,
        bids: [{ who: members[1], discount: U(100) }, { who: members[2], discount: U(400) }],
        settler: core.organizer,
      });
      expect((await group.getRound(1)).winner).to.equal(members[2].address);
    });

    it("cannot block settlement: a stranger can settle every round to completion", async () => {
      const core = await loadFixture(deployCore);
      const { group, members } = await startedGroup(core, { memberCount: 3 });
      for (let i = 0; i < 3; i++) await runRound(group, { payers: members, settler: core.outsider });
      expect(await group.currentPhase()).to.equal(Phase.Completed);
    });

    it("cannot skip a member: every unpaid member is processed, in join order", async () => {
      const core = await loadFixture(deployCore);
      const { group, members } = await startedGroup(core);
      await payAll(group, [members[0], members[2]]);
      await goTo(group, "revealEnd");
      const tx = group.connect(core.organizer).settleRound();
      for (const m of [members[1], members[3], members[4]]) {
        await expect(tx).to.emit(group, "MemberDefaulted").withArgs(m.address, 1);
      }
    });

    it("cannot pause: members can always act in their windows", async () => {
      const core = await loadFixture(deployCore);
      const { group, members } = await startedGroup(core);
      // The organizer has no function that could stop this.
      await expect(group.connect(members[0]).contribute()).to.not.be.reverted;
    });

    it("cannot join, and cannot start or cancel outside the Open phase", async () => {
      const core = await loadFixture(deployCore);
      const { group } = await startedGroup(core);
      await expect(group.connect(core.organizer).join()).to.be.revertedWithCustomError(group, "WrongPhase");
      await expect(group.connect(core.organizer).start()).to.be.revertedWithCustomError(group, "WrongPhase");
      await expect(group.connect(core.organizer).cancel()).to.be.revertedWithCustomError(group, "WrongPhase");
    });

    it("only registered groups can call the factory hooks", async () => {
      const core = await loadFixture(deployCore);
      await expect(core.factory.connect(core.organizer).onMemberJoined(core.organizer.address)).to.be.revertedWithCustomError(
        core.factory,
        "NotGroup",
      );
      await expect(core.factory.connect(core.organizer).onMemberLeft(core.organizer.address)).to.be.revertedWithCustomError(
        core.factory,
        "NotGroup",
      );
    });
  });
});

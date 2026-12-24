import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture } from "@nomicfoundation/hardhat-network-helpers";
import {
  Phase,
  Reason,
  Status,
  U,
  baseConfig,
  createGroup,
  deployCore,
  joinAll,
  type Config,
} from "./helpers/fixtures";

describe("Setup and membership", () => {
  describe("parameter validation (factory.createGroup)", () => {
    const bad: [string, Partial<Config>, string][] = [
      ["token is zero", { token: ethers.ZeroAddress }, "InvalidToken"],
      ["name is empty", { name: "" }, "InvalidName"],
      ["name longer than 64 bytes", { name: "x".repeat(65) }, "InvalidName"],
      ["description longer than 512 bytes", { description: "x".repeat(513) }, "DescriptionTooLong"],
      ["contribution is zero", { contributionAmount: 0 }, "InvalidContribution"],
      ["fewer than 3 members", { memberCount: 2 }, "InvalidMemberCount"],
      ["more than 20 members", { memberCount: 21 }, "InvalidMemberCount"],
      ["collateral below contribution", { collateralAmount: U(999) }, "CollateralTooLow"],
      ["late penalty above 2^128 - 1", { latePenalty: 2n ** 128n }, "AmountTooLarge"],
      ["no-reveal penalty above 2^128 - 1", { noRevealPenalty: 2n ** 128n }, "AmountTooLarge"],
      ["organizer bond above 2^128 - 1", { organizerBond: 2n ** 128n }, "AmountTooLarge"],
      ["collateral above 2^128 - 1", { collateralAmount: 2n ** 128n }, "AmountTooLarge"],
      ["contribution above 2^128 - 1", { contributionAmount: 2n ** 128n, collateralAmount: 2n ** 128n }, "AmountTooLarge"],
      ["max discount 0", { maxDiscountBps: 0 }, "InvalidMaxDiscount"],
      ["max discount above 50%", { maxDiscountBps: 5001 }, "InvalidMaxDiscount"],
      ["commission above 20%", { commissionBps: 2001 }, "InvalidCommission"],
      ["retention above 100%", { winnerRetentionBps: 10001 }, "InvalidRetention"],
      ["contribution window 0", { contributionWindow: 0 }, "InvalidDuration"],
      ["commit duration 0", { commitDuration: 0 }, "InvalidDuration"],
      ["reveal duration 0", { revealDuration: 0 }, "InvalidDuration"],
      ["contribution window above 30 days", { contributionWindow: 30 * 86400 + 1 }, "InvalidDuration"],
      ["grace above 30 days", { gracePeriod: 30 * 86400 + 1 }, "InvalidDuration"],
      ["commit above 30 days", { commitDuration: 30 * 86400 + 1 }, "InvalidDuration"],
      ["reveal above 30 days", { revealDuration: 30 * 86400 + 1 }, "InvalidDuration"],
    ];
    for (const [label, overrides, error] of bad) {
      it(`reverts when ${label}`, async () => {
        const core = await loadFixture(deployCore);
        const cfg = baseConfig(await core.usdc.getAddress(), overrides);
        await expect(core.factory.connect(core.organizer).createGroup(cfg, [])).to.be.revertedWithCustomError(
          core.impl,
          error,
        );
      });
    }

    const good: [string, Partial<Config>][] = [
      ["3 members (lower bound)", { memberCount: 3 }],
      ["20 members (upper bound)", { memberCount: 20 }],
      ["collateral equal to contribution", { collateralAmount: U(1000) }],
      ["max discount exactly 50%", { maxDiscountBps: 5000 }],
      ["max discount 1 bp", { maxDiscountBps: 1 }],
      ["commission exactly 20%", { commissionBps: 2000 }],
      ["commission 0", { commissionBps: 0 }],
      ["retention exactly 100%", { winnerRetentionBps: 10000 }],
      ["grace period 0", { gracePeriod: 0 }],
      ["organizer bond 0", { organizerBond: 0 }],
      ["64-byte name and 512-byte description", { name: "n".repeat(64), description: "d".repeat(512) }],
    ];
    for (const [label, overrides] of good) {
      it(`accepts ${label}`, async () => {
        const core = await loadFixture(deployCore);
        await expect(createGroup(core, overrides)).to.not.be.reverted;
      });
    }

    it("rejects invitees on a public group", async () => {
      const core = await loadFixture(deployCore);
      const cfg = baseConfig(await core.usdc.getAddress());
      await expect(
        core.factory.connect(core.organizer).createGroup(cfg, [core.members[0].address]),
      ).to.be.revertedWithCustomError(core.impl, "InviteesNotAllowed");
    });

    it("rejects more than 100 invitees per call", async () => {
      const core = await loadFixture(deployCore);
      const cfg = baseConfig(await core.usdc.getAddress(), { inviteOnly: true });
      const many = Array.from({ length: 101 }, () => ethers.Wallet.createRandom().address);
      await expect(core.factory.connect(core.organizer).createGroup(cfg, many)).to.be.revertedWithCustomError(
        core.impl,
        "TooManyInvitees",
      );
    });

    it("rejects the zero address or the organizer as an invitee", async () => {
      const core = await loadFixture(deployCore);
      const cfg = baseConfig(await core.usdc.getAddress(), { inviteOnly: true });
      const f = core.factory.connect(core.organizer);
      await expect(f.createGroup(cfg, [ethers.ZeroAddress])).to.be.revertedWithCustomError(core.impl, "InvalidInvitee");
      await expect(f.createGroup(cfg, [core.organizer.address])).to.be.revertedWithCustomError(
        core.impl,
        "InvalidInvitee",
      );
    });

    it("validates again inside initialize (clone created outside the factory)", async () => {
      const core = await loadFixture(deployCore);
      // Hand-made EIP-1167 clone of the implementation.
      const implAddr = (await core.impl.getAddress()).slice(2).toLowerCase();
      const initCode = `0x3d602d80600a3d3981f3363d3d373d3d3d363d73${implAddr}5af43d82803e903d91602b57fd5bf3`;
      const tx = await core.deployer.sendTransaction({ data: initCode });
      const addr = (await tx.wait())!.contractAddress!;
      const clone = await ethers.getContractAt("ChitGroup", addr);
      const token = await core.usdc.getAddress();
      await expect(
        clone.initialize(baseConfig(token, { memberCount: 25 }), core.organizer.address, []),
      ).to.be.revertedWithCustomError(core.impl, "InvalidMemberCount");
      await expect(clone.initialize(baseConfig(token), ethers.ZeroAddress, [])).to.be.revertedWithCustomError(
        core.impl,
        "InvalidOrganizer",
      );
      await expect(
        clone.initialize(baseConfig(token), core.organizer.address, [core.members[0].address]),
      ).to.be.revertedWithCustomError(core.impl, "InviteesNotAllowed");
    });
  });

  describe("creation", () => {
    it("moves the bond from organizer to group, emits GroupCreated and indexes the group", async () => {
      const core = await loadFixture(deployCore);
      const cfg = baseConfig(await core.usdc.getAddress());
      await core.usdc.connect(core.organizer).approve(await core.factory.getAddress(), cfg.organizerBond);
      const before = await core.usdc.balanceOf(core.organizer.address);
      const tx = core.factory.connect(core.organizer).createGroup(cfg, []);
      await expect(tx).to.emit(core.factory, "GroupCreated");
      const [addr] = await core.factory.getGroups(0, 1);
      const group = await ethers.getContractAt("ChitGroup", addr);

      expect(await core.usdc.balanceOf(addr)).to.equal(U(500));
      expect(await core.usdc.balanceOf(core.organizer.address)).to.equal(before - U(500));
      expect(await core.usdc.balanceOf(await core.factory.getAddress())).to.equal(0n);
      expect(await group.organizer()).to.equal(core.organizer.address);
      expect(await group.factory()).to.equal(await core.factory.getAddress());
      expect(await group.bondRemaining()).to.equal(U(500));
      expect(await group.status()).to.equal(Status.Open);
      expect(await group.currentPhase()).to.equal(Phase.Open);
      expect(await core.factory.isGroup(addr)).to.equal(true);
      expect(await core.factory.groupsByOrganizer(core.organizer.address)).to.deep.equal([addr]);
      expect((await group.getConfig()).name).to.equal("Test Chit");
    });

    it("reverts if the organizer has not approved the bond", async () => {
      const core = await loadFixture(deployCore);
      const cfg = baseConfig(await core.usdc.getAddress());
      await expect(core.factory.connect(core.organizer).createGroup(cfg, [])).to.be.revertedWithCustomError(
        core.usdc,
        "ERC20InsufficientAllowance",
      );
    });

    it("enforces rounds == members: totalRounds always equals memberCount", async () => {
      const core = await loadFixture(deployCore);
      for (const n of [3, 7, 20]) {
        const group = await createGroup(core, { memberCount: n });
        expect(await group.totalRounds()).to.equal(BigInt(n));
        expect((await group.getState()).totalRounds).to.equal(BigInt(n));
      }
    });

    it("cannot be initialized twice; the implementation cannot be initialized at all", async () => {
      const core = await loadFixture(deployCore);
      const group = await createGroup(core);
      const cfg = baseConfig(await core.usdc.getAddress());
      await expect(group.initialize(cfg, core.outsider.address, [])).to.be.revertedWithCustomError(
        group,
        "InvalidInitialization",
      );
      await expect(core.impl.initialize(cfg, core.outsider.address, [])).to.be.revertedWithCustomError(
        core.impl,
        "InvalidInitialization",
      );
    });
  });

  describe("join", () => {
    it("pulls collateral, records join order and indexes the member in the factory", async () => {
      const core = await loadFixture(deployCore);
      const group = await createGroup(core);
      const [a, b] = core.members;
      await core.usdc.connect(a).approve(await group.getAddress(), U(1000));
      await expect(group.connect(a).join()).to.emit(group, "MemberJoined").withArgs(a.address, 1, U(1000));
      await joinAll(core, group, [b]);

      expect(await core.usdc.balanceOf(await group.getAddress())).to.equal(U(500 + 2000));
      const ma = await group.getMember(a.address);
      expect(ma.joinOrder).to.equal(1n);
      expect(ma.collateral).to.equal(U(1000));
      expect((await group.getMember(b.address)).joinOrder).to.equal(2n);
      expect(await group.isMember(a.address)).to.equal(true);
      expect(await core.factory.groupsOf(a.address)).to.deep.equal([await group.getAddress()]);
      expect((await group.getState()).joinedCount).to.equal(2n);
    });

    it("organizer cannot join their own group", async () => {
      const core = await loadFixture(deployCore);
      const group = await createGroup(core);
      await core.usdc.connect(core.organizer).approve(await group.getAddress(), U(1000));
      await expect(group.connect(core.organizer).join()).to.be.revertedWithCustomError(group, "OrganizerCannotJoin");
    });

    it("cannot join twice", async () => {
      const core = await loadFixture(deployCore);
      const group = await createGroup(core);
      await joinAll(core, group, [core.members[0]]);
      await expect(group.connect(core.members[0]).join()).to.be.revertedWithCustomError(group, "AlreadyMember");
    });

    it("reverts when the group is full", async () => {
      const core = await loadFixture(deployCore);
      const group = await createGroup(core);
      await joinAll(core, group, core.members.slice(0, 5));
      await core.usdc.connect(core.members[5]).approve(await group.getAddress(), U(1000));
      await expect(group.connect(core.members[5]).join()).to.be.revertedWithCustomError(group, "GroupFull");
    });

    it("reverts without approval", async () => {
      const core = await loadFixture(deployCore);
      const group = await createGroup(core);
      await expect(group.connect(core.members[0]).join()).to.be.revertedWithCustomError(
        core.usdc,
        "ERC20InsufficientAllowance",
      );
    });
  });

  describe("invite-only allowlist", () => {
    it("only invitees can join; organizer can add and remove while Open", async () => {
      const core = await loadFixture(deployCore);
      const [a, b, c] = core.members;
      const group = await createGroup(core, { inviteOnly: true }, [a.address]);
      expect(await group.isInvited(a.address)).to.equal(true);

      await core.usdc.connect(b).approve(await group.getAddress(), ethers.MaxUint256);
      await expect(group.connect(b).join()).to.be.revertedWithCustomError(group, "NotInvited");

      await expect(group.connect(core.organizer).addInvitees([b.address, c.address]))
        .to.emit(group, "MemberInvited")
        .withArgs(b.address);
      await expect(group.connect(b).join()).to.emit(group, "MemberJoined");

      await expect(group.connect(core.organizer).removeInvitees([c.address]))
        .to.emit(group, "InviteeRemoved")
        .withArgs(c.address);
      await core.usdc.connect(c).approve(await group.getAddress(), ethers.MaxUint256);
      await expect(group.connect(c).join()).to.be.revertedWithCustomError(group, "NotInvited");

      // Removing someone who already joined does not remove them.
      await group.connect(core.organizer).removeInvitees([b.address]);
      expect(await group.isMember(b.address)).to.equal(true);
    });

    it("adding an existing invitee or removing a non-invitee is a no-op", async () => {
      const core = await loadFixture(deployCore);
      const [a, b] = core.members;
      const group = await createGroup(core, { inviteOnly: true }, [a.address]);
      await expect(group.connect(core.organizer).addInvitees([a.address])).to.not.emit(group, "MemberInvited");
      await expect(group.connect(core.organizer).removeInvitees([b.address])).to.not.emit(group, "InviteeRemoved");
    });

    it("allowlist management: organizer only, invite-only groups only, Open only, 100 per call", async () => {
      const core = await loadFixture(deployCore);
      const [a] = core.members;
      const pub = await createGroup(core);
      await expect(pub.connect(core.organizer).addInvitees([a.address])).to.be.revertedWithCustomError(
        pub,
        "InviteesNotAllowed",
      );
      await expect(pub.connect(core.organizer).removeInvitees([a.address])).to.be.revertedWithCustomError(
        pub,
        "InviteesNotAllowed",
      );

      const inv = await createGroup(core, { inviteOnly: true });
      await expect(inv.connect(a).addInvitees([a.address])).to.be.revertedWithCustomError(inv, "NotOrganizer");
      await expect(inv.connect(a).removeInvitees([a.address])).to.be.revertedWithCustomError(inv, "NotOrganizer");
      const many = Array.from({ length: 101 }, () => ethers.Wallet.createRandom().address);
      await expect(inv.connect(core.organizer).removeInvitees(many)).to.be.revertedWithCustomError(
        inv,
        "TooManyInvitees",
      );

      await inv.connect(core.organizer).addInvitees(core.members.slice(0, 5).map((m) => m.address));
      await joinAll(core, inv, core.members.slice(0, 5));
      await inv.connect(core.organizer).start();
      await expect(inv.connect(core.organizer).addInvitees([core.outsider.address]))
        .to.be.revertedWithCustomError(inv, "WrongPhase")
        .withArgs(Phase.Open, Phase.Contribution);
      await expect(inv.connect(core.organizer).removeInvitees([a.address])).to.be.revertedWithCustomError(
        inv,
        "WrongPhase",
      );
    });
  });

  describe("leave", () => {
    it("refunds collateral to withdrawable, shifts join order and updates the factory index", async () => {
      const core = await loadFixture(deployCore);
      const group = await createGroup(core);
      const [a, b, c] = core.members;
      await joinAll(core, group, [a, b, c]);

      await expect(group.connect(a).leave())
        .to.emit(group, "MemberLeft")
        .withArgs(a.address, U(1000))
        .and.to.emit(group, "PayoutCredited")
        .withArgs(a.address, U(1000), Reason.CollateralRefund);
      expect(await group.withdrawable(a.address)).to.equal(U(1000));
      expect(await group.isMember(a.address)).to.equal(false);
      expect((await group.getMember(b.address)).joinOrder).to.equal(1n);
      expect((await group.getMember(c.address)).joinOrder).to.equal(2n);
      expect((await group.getMembers()).map((m) => m.account)).to.deep.equal([b.address, c.address]);
      expect(await core.factory.groupsOf(a.address)).to.deep.equal([]);

      const before = await core.usdc.balanceOf(a.address);
      await expect(group.connect(a).withdraw()).to.emit(group, "Withdrawn").withArgs(a.address, U(1000));
      expect(await core.usdc.balanceOf(a.address)).to.equal(before + U(1000));

      // Can rejoin, at the back of the queue.
      await group.connect(a).join();
      expect((await group.getMember(a.address)).joinOrder).to.equal(3n);
      expect(await core.factory.groupsOf(a.address)).to.deep.equal([await group.getAddress()]);
    });

    it("last member leaving needs no shift", async () => {
      const core = await loadFixture(deployCore);
      const group = await createGroup(core);
      const [a, b] = core.members;
      await joinAll(core, group, [a, b]);
      await group.connect(b).leave();
      expect((await group.getMembers()).map((m) => m.account)).to.deep.equal([a.address]);
    });

    it("factory index swaps correctly when a member leaves one of several groups", async () => {
      const core = await loadFixture(deployCore);
      const [a] = core.members;
      const g1 = await createGroup(core);
      const g2 = await createGroup(core);
      const g3 = await createGroup(core);
      for (const g of [g1, g2, g3]) await joinAll(core, g, [a]);
      await g1.connect(a).leave();
      expect([...(await core.factory.groupsOf(a.address))]).to.deep.equal([await g3.getAddress(), await g2.getAddress()]);
      await g2.connect(a).leave();
      expect(await core.factory.groupsOf(a.address)).to.deep.equal([await g3.getAddress()]);
    });

    it("non-members cannot leave; nobody can leave after start", async () => {
      const core = await loadFixture(deployCore);
      const group = await createGroup(core);
      await expect(group.connect(core.outsider).leave()).to.be.revertedWithCustomError(group, "NotMember");
      await joinAll(core, group, core.members.slice(0, 5));
      await group.connect(core.organizer).start();
      await expect(group.connect(core.members[0]).leave())
        .to.be.revertedWithCustomError(group, "WrongPhase")
        .withArgs(Phase.Open, Phase.Contribution);
    });
  });

  describe("cancel", () => {
    it("refunds every member's collateral and the bond", async () => {
      const core = await loadFixture(deployCore);
      const group = await createGroup(core);
      const joined = core.members.slice(0, 3);
      await joinAll(core, group, joined);

      await expect(group.connect(core.organizer).cancel())
        .to.emit(group, "GroupCancelled")
        .and.to.emit(group, "PayoutCredited")
        .withArgs(core.organizer.address, U(500), Reason.BondRefund);
      expect(await group.status()).to.equal(Status.Cancelled);
      expect(await group.currentPhase()).to.equal(Phase.Cancelled);
      for (const m of joined) expect(await group.withdrawable(m.address)).to.equal(U(1000));
      expect(await group.withdrawable(core.organizer.address)).to.equal(U(500));
      expect(await group.bondRemaining()).to.equal(0n);

      for (const s of [...joined, core.organizer]) await group.connect(s).withdraw();
      expect(await core.usdc.balanceOf(await group.getAddress())).to.equal(0n);
      expect(await group.totalLiabilities()).to.equal(0n);

      await expect(group.connect(core.members[4]).join())
        .to.be.revertedWithCustomError(group, "WrongPhase")
        .withArgs(Phase.Open, Phase.Cancelled);
      await expect(group.connect(core.organizer).start()).to.be.revertedWithCustomError(group, "WrongPhase");
    });

    it("cancel with zero bond and no members", async () => {
      const core = await loadFixture(deployCore);
      const group = await createGroup(core, { organizerBond: 0 });
      await expect(group.connect(core.organizer).cancel()).to.not.emit(group, "PayoutCredited");
      expect(await group.status()).to.equal(Status.Cancelled);
    });

    it("organizer only, Open only", async () => {
      const core = await loadFixture(deployCore);
      const group = await createGroup(core);
      await expect(group.connect(core.members[0]).cancel()).to.be.revertedWithCustomError(group, "NotOrganizer");
      await joinAll(core, group, core.members.slice(0, 5));
      await group.connect(core.organizer).start();
      await expect(group.connect(core.organizer).cancel())
        .to.be.revertedWithCustomError(group, "WrongPhase")
        .withArgs(Phase.Open, Phase.Contribution);
    });
  });

  describe("start", () => {
    it("requires a full group", async () => {
      const core = await loadFixture(deployCore);
      const group = await createGroup(core);
      await joinAll(core, group, core.members.slice(0, 4));
      await expect(group.connect(core.organizer).start()).to.be.revertedWithCustomError(group, "GroupNotFull");
    });

    it("organizer only; sets round 1 and its start time", async () => {
      const core = await loadFixture(deployCore);
      const group = await createGroup(core);
      await joinAll(core, group, core.members.slice(0, 5));
      await expect(group.connect(core.members[0]).start()).to.be.revertedWithCustomError(group, "NotOrganizer");
      const tx = await group.connect(core.organizer).start();
      const ts = BigInt((await ethers.provider.getBlock(tx.blockNumber!))!.timestamp);
      await expect(tx).to.emit(group, "GroupStarted").withArgs(ts).and.to.emit(group, "RoundStarted").withArgs(1, ts);

      const st = await group.getState();
      expect(st.status).to.equal(Status.Active);
      expect(st.currentRound).to.equal(1n);
      expect(st.roundStart).to.equal(ts);
      expect(st.contributionEnd).to.equal(ts + 60n);
      expect(st.graceEnd).to.equal(ts + 90n);
      expect(st.commitEnd).to.equal(ts + 135n);
      expect(st.revealEnd).to.equal(ts + 180n);
      expect(await group.roundStart(1)).to.equal(ts);
      await expect(group.connect(core.organizer).start()).to.be.revertedWithCustomError(group, "WrongPhase");
    });
  });
});

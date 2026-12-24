import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";
import { U, baseConfig, createGroup, deployCore, joinAll } from "./helpers/fixtures";

describe("ChitFactory registry", () => {
  it("rejects an implementation without code", async () => {
    const [s] = await ethers.getSigners();
    const F = await ethers.getContractFactory("ChitFactory");
    await expect(F.deploy(s.address)).to.be.revertedWithCustomError(F, "InvalidImplementation");
  });

  it("pages through groups and indexes organizers and members", async () => {
    const core = await loadFixture(deployCore);
    const [other] = core.members.slice(10);
    const g1 = await createGroup(core);
    const g2 = await createGroup(core, {}, [], other);
    const g3 = await createGroup(core);
    const [a1, a2, a3] = await Promise.all([g1, g2, g3].map((g) => g.getAddress()));

    expect(await core.factory.groupCount()).to.equal(3n);
    expect(await core.factory.getGroups(0, 10)).to.deep.equal([a1, a2, a3]);
    expect(await core.factory.getGroups(1, 1)).to.deep.equal([a2]);
    expect(await core.factory.getGroups(2, ethers.MaxUint256)).to.deep.equal([a3]);
    expect(await core.factory.getGroups(3, 10)).to.deep.equal([]);
    expect(await core.factory.getGroups(0, 0)).to.deep.equal([]);
    expect(await core.factory.groupsByOrganizer(core.organizer.address)).to.deep.equal([a1, a3]);
    expect(await core.factory.groupsByOrganizer(other.address)).to.deep.equal([a2]);
    expect(await core.factory.isGroup(a1)).to.equal(true);
    expect(await core.factory.isGroup(core.outsider.address)).to.equal(false);
    expect(await core.factory.implementation()).to.equal(await core.impl.getAddress());

    const m = core.members[0];
    await joinAll(core, g1, [m]);
    await joinAll(core, g3, [m]);
    expect(await core.factory.groupsOf(m.address)).to.deep.equal([a1, a3]);
  });

  it("a zero-bond group needs no approval", async () => {
    const core = await loadFixture(deployCore);
    const cfg = baseConfig(await core.usdc.getAddress(), { organizerBond: 0 });
    await expect(core.factory.connect(core.outsider).createGroup(cfg, [])).to.emit(core.factory, "GroupCreated");
  });

  it("group creation costs a clone, not a full deployment", async () => {
    const core = await loadFixture(deployCore);
    const cfg = baseConfig(await core.usdc.getAddress(), { organizerBond: 0 });
    const tx = await core.factory.connect(core.organizer).createGroup(cfg, []);
    const gas = (await tx.wait())!.gasUsed;
    expect(gas).to.be.lt(1_000_000n);
  });
});

describe("MockUSDC", () => {
  async function deploy() {
    const [owner, user, other] = await ethers.getSigners();
    const usdc = await ethers.deployContract("MockUSDC");
    return { owner, user, other, usdc };
  }

  it("is 'Mock USD Coin' (mUSDC) with 6 decimals", async () => {
    const { usdc } = await loadFixture(deploy);
    expect(await usdc.name()).to.equal("Mock USD Coin");
    expect(await usdc.symbol()).to.equal("mUSDC");
    expect(await usdc.decimals()).to.equal(6n);
  });

  it("faucet mints 10,000 mUSDC with a 1-hour cooldown per address", async () => {
    const { usdc, user, other } = await loadFixture(deploy);
    expect(await usdc.faucetAvailableAt(user.address)).to.equal(0n);
    await expect(usdc.connect(user).faucet()).to.emit(usdc, "FaucetUsed").withArgs(user.address, U(10_000));
    expect(await usdc.balanceOf(user.address)).to.equal(U(10_000));

    const last = BigInt(await time.latest());
    expect(await usdc.faucetAvailableAt(user.address)).to.equal(last + 3600n);
    await expect(usdc.connect(user).faucet())
      .to.be.revertedWithCustomError(usdc, "FaucetCooldown")
      .withArgs(last + 3600n);
    await expect(usdc.connect(other).faucet()).to.not.be.reverted; // per-address

    await time.increaseTo(last + 3600n);
    expect(await usdc.faucetAvailableAt(user.address)).to.equal(0n);
    await usdc.connect(user).faucet();
    expect(await usdc.balanceOf(user.address)).to.equal(U(20_000));
  });

  it("mint is owner-only", async () => {
    const { usdc, owner, user } = await loadFixture(deploy);
    await usdc.connect(owner).mint(user.address, U(5));
    expect(await usdc.balanceOf(user.address)).to.equal(U(5));
    await expect(usdc.connect(user).mint(user.address, U(5)))
      .to.be.revertedWithCustomError(usdc, "OwnableUnauthorizedAccount")
      .withArgs(user.address);
  });
});

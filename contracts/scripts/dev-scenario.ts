/**
 * Local development only: puts the seeded demo group into a mid-round state
 * so every frontend screen has data. Run after deploy + seed on localhost.
 *
 *   npx hardhat run scripts/dev-scenario.ts --network localhost
 *
 * Members 1 and 2 pay; the clock jumps to the commit phase; member 1 commits
 * a sealed bid. Also creates a second, still-recruiting group.
 */
import { ethers, network } from "hardhat";
import { readDeployment } from "./lib/deployments";
import { demoGroupConfig } from "./lib/demo-preset";

async function main() {
  if (network.name !== "localhost") throw new Error("dev-scenario is for --network localhost only");
  const d = readDeployment("localhost");
  if (!d.demoGroup) throw new Error("Run seed-demo first");
  const [, org, m1, m2, , m4] = await ethers.getSigners();
  const token = await ethers.getContractAt("MockUSDC", d.contracts.MockUSDC.address);
  const g = await ethers.getContractAt("ChitGroup", d.demoGroup.address);
  for (const m of [m1, m2]) {
    await (await token.connect(m).approve(g, ethers.MaxUint256)).wait();
    await (await g.connect(m).contribute()).wait();
  }
  const s = await g.getState();
  const now = (await ethers.provider.getBlock("latest"))!.timestamp;
  await network.provider.send("evm_increaseTime", [Number(s.graceEnd) - now + 1]);
  await network.provider.send("evm_mine", []);
  const salt = ethers.hexlify(ethers.randomBytes(32));
  const h = ethers.keccak256(
    ethers.AbiCoder.defaultAbiCoder().encode(
      ["uint256", "bytes32", "address", "address", "uint256", "uint256"],
      [25_000_000n, salt, m1.address, await g.getAddress(), 31337n, 1n],
    ),
  );
  await (await g.connect(m1).commitBid(h)).wait();

  // A second group, still recruiting, with one member.
  const factory = await ethers.getContractAt("ChitFactory", d.contracts.ChitFactory.address);
  const cfg = { ...demoGroupConfig(d.contracts.MockUSDC.address, 5), name: "Weekend Savers", description: "Five friends, one pot a week.", organizerBond: 0n };
  await (await factory.connect(org).createGroup(cfg, [])).wait();
  const groups = await factory.getGroups(0, 100);
  const open = await ethers.getContractAt("ChitGroup", groups[groups.length - 1]);
  await (await token.mint(m4.address, 10_000_000_000n)).wait();
  await (await token.connect(m4).approve(open, cfg.collateralAmount)).wait();
  await (await open.connect(m4).join()).wait();
  console.log("scenario ready: demo group in commit phase, 'Weekend Savers' recruiting");
}

main().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});

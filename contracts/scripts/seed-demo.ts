/**
 * Seeds a demo group for the video.
 *
 *   npx hardhat run scripts/seed-demo.ts --network localhost
 *   npx hardhat run scripts/seed-demo.ts --network amoy
 *
 * Wallets: DEMO_KEYS=orgKey,memberKey1,memberKey2,memberKey3[,...]
 *   The first key is the organizer, the rest are members (3 to 20).
 *   THROWAWAY TEST KEYS ONLY. On localhost, Hardhat's built-in accounts #1-#4
 *   are used when DEMO_KEYS is empty.
 *
 * Options (env):
 *   DEMO_POL=0.05     POL each demo wallet is topped up to (Amoy)
 *   DEMO_USDC=10000   mUSDC each demo wallet is topped up to
 *   SEED_START=0      leave the group Open (full) so you can press Start in the UI
 *                     when you begin recording; by default it starts immediately
 */
import { ethers, network } from "hardhat";
import type { Signer } from "ethers";
import { LOCAL_NETWORKS, readDeployment, writeDeployment } from "./lib/deployments";
import { DEMO_DURATIONS, demoGroupConfig, usdc } from "./lib/demo-preset";

function explorer(addr: string) {
  return network.name === "amoy" ? `https://amoy.polygonscan.com/address/${addr}` : addr;
}

async function demoWallets(): Promise<Signer[]> {
  const keys = (process.env.DEMO_KEYS ?? "")
    .split(",")
    .map((k) => k.trim())
    .filter(Boolean);
  if (keys.length > 0) {
    if (keys.length < 4) throw new Error("DEMO_KEYS needs at least 4 keys: organizer + 3 members.");
    if (keys.length > 21) throw new Error("DEMO_KEYS: at most 20 members (21 keys).");
    return keys.map((k) => new ethers.Wallet(k.startsWith("0x") ? k : `0x${k}`, ethers.provider));
  }
  if (!LOCAL_NETWORKS.has(network.name)) throw new Error("Set DEMO_KEYS in contracts/.env (throwaway test keys).");
  return (await ethers.getSigners()).slice(1, 5);
}

async function main() {
  const d = readDeployment(network.name);
  const isLocal = LOCAL_NETWORKS.has(network.name);
  const [deployer] = await ethers.getSigners();
  const token = await ethers.getContractAt("MockUSDC", d.contracts.MockUSDC.address);
  const factory = await ethers.getContractAt("ChitFactory", d.contracts.ChitFactory.address);
  if ((await token.owner()) !== deployer.address) {
    throw new Error("The deployer key must be the MockUSDC owner (it mints demo funds).");
  }

  const wallets = await demoWallets();
  const [organizer, ...members] = wallets;
  const addrs = await Promise.all(wallets.map((w) => w.getAddress()));
  if (new Set(addrs).size !== addrs.length) throw new Error("DEMO_KEYS contains duplicates.");
  if (addrs.includes(deployer.address)) console.warn("Note: the deployer is also a demo wallet.");

  // 1. Fund wallets with gas and mUSDC.
  const polTarget = ethers.parseEther(process.env.DEMO_POL ?? (isLocal ? "10" : "0.05"));
  const usdcTarget = usdc(process.env.DEMO_USDC ?? "10000");
  console.log(`Funding ${wallets.length} demo wallets (to ${ethers.formatEther(polTarget)} ${isLocal ? "ETH" : "POL"}, ${ethers.formatUnits(usdcTarget, 6)} mUSDC)...`);
  for (const [i, a] of addrs.entries()) {
    const role = i === 0 ? "organizer" : `member ${i}`;
    const bal = await ethers.provider.getBalance(a);
    if (bal < polTarget) await (await deployer.sendTransaction({ to: a, value: polTarget - bal })).wait();
    const ubal = await token.balanceOf(a);
    if (ubal < usdcTarget) await (await token.mint(a, usdcTarget - ubal)).wait();
    console.log(`  ${role.padEnd(10)} ${a}`);
  }

  // 2. Organizer creates the group on the demo preset.
  const cfg = demoGroupConfig(d.contracts.MockUSDC.address, members.length);
  console.log(`\nCreating "${cfg.name}" (${members.length} members, ${ethers.formatUnits(cfg.contributionAmount, 6)} mUSDC per round)...`);
  await (await token.connect(organizer).approve(d.contracts.ChitFactory.address, cfg.organizerBond)).wait();
  const receipt = await (await factory.connect(organizer).createGroup(cfg, [])).wait();
  const created = receipt!.logs
    .map((l) => {
      try {
        return factory.interface.parseLog(l);
      } catch {
        return null;
      }
    })
    .find((e) => e?.name === "GroupCreated");
  if (!created) throw new Error("GroupCreated event not found");
  const groupAddr: string = created.args.group;
  const group = await ethers.getContractAt("ChitGroup", groupAddr);
  console.log(`  group ${groupAddr}`);

  // 3. Members approve the group and join, in order.
  for (const [i, m] of members.entries()) {
    await (await token.connect(m).approve(groupAddr, cfg.collateralAmount)).wait();
    await (await group.connect(m).join()).wait();
    console.log(`  member ${i + 1} joined`);
  }

  // 4. Start (unless asked not to).
  const start = process.env.SEED_START !== "0";
  if (start) await (await group.connect(organizer).start()).wait();

  d.demoGroup = { address: groupAddr, blockNumber: receipt!.blockNumber, organizer: addrs[0], members: addrs.slice(1) };
  writeDeployment(d);

  printGuide({ groupAddr, addrs, started: start, members: members.length, state: await group.getState() });
}

function printGuide(p: {
  groupAddr: string;
  addrs: string[];
  started: boolean;
  members: number;
  state: Awaited<ReturnType<import("../typechain-types").ChitGroup["getState"]>>;
}) {
  const t = DEMO_DURATIONS;
  const line = "─".repeat(72);
  const fmt = (ts: bigint) => new Date(Number(ts) * 1000).toLocaleTimeString();
  console.log(`\n${line}\nDEMO READY: ${explorer(p.groupAddr)}\n${line}`);
  console.log("Wallets (import these throwaway keys into MetaMask as separate accounts):");
  p.addrs.forEach((a, i) => console.log(`  ${i === 0 ? "Organizer" : `Member ${i}`.padEnd(9)}  ${a}`));
  if (p.started) {
    console.log(`\nRound 1 is live. Phase ends (local time):`);
    console.log(`  contribution ${fmt(p.state.contributionEnd)}  grace ${fmt(p.state.graceEnd)}  commit ${fmt(p.state.commitEnd)}  reveal ${fmt(p.state.revealEnd)}`);
    console.log("  If you aren't recording within ~3 minutes, re-seed with SEED_START=0 instead.");
  } else {
    console.log("\nThe group is full but not started. Press Start (as the organizer) when you begin recording.");
  }
  console.log(`
Suggested 3-5 minute video (one round = ${t.contributionWindow + t.gracePeriod + t.commitDuration + t.revealDuration}s):
  0:00  Landing page: "Savings, Without Blind Trust." Click Launch App.
  0:20  Explore Groups → "Demo Circle": rules tab, organizer can/cannot panel,
        verified contract link on Polygonscan.
  0:40  (If seeded with SEED_START=0) Organizer presses Start.
  0:45  Contribution (${t.contributionWindow}s): Member 1 and 2 pay. Show Approve → Pay.
        Leave Member 3 until grace to show the late penalty.
  1:45  Grace (${t.gracePeriod}s): Member 3 pays late (amount includes the penalty).
  2:15  Commit (${t.commitDuration}s): Auction Room. Member 1 commits a discount; show the
        local hash and the reveal-key download. Member 2 commits a smaller one.
        Point out: only addresses are visible, never amounts.
  3:00  Reveal (${t.revealDuration}s): both reveal (auto-filled from the reveal key).
  3:45  Anyone presses Settle Round: winner animation and payout breakdown
        (discount, commission, dividend per member, retained, claimable).
  4:05  Winner withdraws; Payouts page shows where every unit of the pot went.
  4:20  Transactions explorer: every event with Polygonscan links. Round 2 has
        started and each member owes less, because the dividend is applied.
  4:40  Close on the GitHub repo and README.
`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

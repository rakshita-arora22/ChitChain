/**
 * Prints a group's live state: phase, countdown, members, last result.
 * Handy while recording the demo.
 *
 *   npx hardhat run scripts/status.ts --network amoy          # the seeded demo group
 *   GROUP=0x... npx hardhat run scripts/status.ts --network amoy
 */
import { ethers, network } from "hardhat";
import { readDeployment } from "./lib/deployments";

const PHASES = ["Open", "Contribution", "Grace", "Commit", "Reveal", "AwaitingSettlement", "Completed", "Cancelled"];
const fmt = (v: bigint) => ethers.formatUnits(v, 6);

async function main() {
  const addr = process.env.GROUP || readDeployment(network.name).demoGroup?.address;
  if (!addr) throw new Error("No GROUP given and no demo group in the deployment file.");
  const g = await ethers.getContractAt("ChitGroup", addr);
  const [cfg, s, members] = await Promise.all([g.getConfig(), g.getState(), g.getMembers()]);
  const phase = PHASES[Number(s.phase)];
  const ends: Record<string, bigint> = {
    Contribution: s.contributionEnd,
    Grace: s.graceEnd,
    Commit: s.commitEnd,
    Reveal: s.revealEnd,
  };
  const left = ends[phase] !== undefined ? `${ends[phase] - s.blockTimestamp}s left` : "";
  console.log(`${cfg.name}  ${addr}`);
  console.log(`Round ${s.currentRound}/${s.totalRounds}  phase ${phase} ${left}  pot ${fmt(s.pot)} mUSDC`);
  console.log(`Funds this round ${fmt(s.roundFunds)}  penalties ${fmt(s.penaltiesPool)}  bond left ${fmt(s.bondRemaining)}`);
  for (const m of members) {
    const flags = [m.paidCurrentRound ? "paid" : "unpaid", m.hasWon ? `won r${m.wonRound}` : "", m.defaulted ? "DEFAULTED" : ""]
      .filter(Boolean)
      .join(", ");
    console.log(
      `  #${m.joinOrder} ${m.account}  collateral ${fmt(m.collateral)}  retained ${fmt(m.retainedSecurity)}  credit ${fmt(m.credit)}  debt ${fmt(m.debt)}  (${flags})`,
    );
  }
  if (s.currentRound > 1n || s.status === 2n) {
    const last = s.status === 2n ? s.currentRound : s.currentRound - 1n;
    const r = await g.getRound(last);
    console.log(
      `Round ${last}: winner ${r.winner}  discount ${fmt(r.discount)}  commission ${fmt(r.commission)}  dividend/member ${fmt(r.dividendPerMember)}  gross ${fmt(r.grossPayout)}  retained ${fmt(r.retained)}  shortfall ${fmt(r.shortfall)}`,
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});

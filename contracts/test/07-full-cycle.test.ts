import { expect } from "chai";
import { loadFixture } from "@nomicfoundation/hardhat-network-helpers";
import { U, deployCore } from "./helpers/fixtures";
import { Driver } from "./helpers/driver";

describe("Full-cycle integration", () => {
  it("5 members, 5 rounds: late payer, non-revealer, defaulter-after-winning; solvent throughout; withdrawn == deposited", async () => {
    const core = await loadFixture(deployCore);
    const d = await Driver.start(core); // the worked-example configuration
    const [m0, m1, m2, m3, m4] = d.members;

    // R1: m0 wins at 500 (the worked example); m2 commits and never reveals.
    await d.round({
      payers: d.members,
      bids: [{ who: m0, discount: U(500) }, { who: m1, discount: U(300) }],
      noReveal: [{ who: m2, discount: U(900) }],
    });
    expect((await d.group.getRound(1)).winner).to.equal(m0.address);
    await d.withdraw(m0); // winner takes the 3,600 immediately

    // R2: m3 pays late; m1 wins at 200.
    await d.round({ payers: [m0, m1, m2, m4], late: [m3], bids: [{ who: m1, discount: U(200) }] });
    expect((await d.group.getRound(2)).winner).to.equal(m1.address);

    // R3: m0 (already won) stops paying -> defaults; collateral, then retained security, cover it.
    await d.round({ payers: [m1, m2, m3, m4], bids: [{ who: m4, discount: U(100) }] });
    expect((await d.group.getMember(m0.address)).defaulted).to.equal(true);
    await d.withdraw(core.organizer); // organizer takes commission mid-cycle

    // R4: m0 misses again; m3 late again; nobody bids -> fallback to first eligible (m2).
    await d.round({ payers: [m1, m2, m4], late: [m3] });
    expect((await d.group.getRound(4)).winner).to.equal(m2.address);

    // R5 (final): m0 pays again; m3 gets the last pot.
    await d.round({ payers: d.members });
    expect((await d.group.getRound(5)).winner).to.equal(m3.address);

    const winners = new Set<string>();
    for (let r = 1; r <= 5; r++) winners.add((await d.group.getRound(r)).winner);
    expect(winners.size).to.equal(5);

    await d.closeOut();
  });

  it("20 members (the maximum): every loop stays bounded and settlement gas is reported", async function () {
    this.timeout(600_000);
    const core = await loadFixture(deployCore);
    const d = await Driver.start(core, {
      memberCount: 20,
      contributionAmount: U(100),
      collateralAmount: U(150),
      organizerBond: U(1000),
      maxDiscountBps: 3000,
      noRevealPenalty: U(30),
    });
    const ms = d.members;
    const never = ms[19]; // never pays: worst case, processed by the waterfall every round
    let maxGas = 0n;
    for (let r = 1; r <= 20; r++) {
      const late = ms[(r * 7) % 19];
      const payers = ms.filter((m) => m !== never && m !== late);
      const eligible = [];
      for (const m of ms) if (!(await d.group.getMember(m.address)).hasWon && m !== never) eligible.push(m);
      const bidders = eligible.slice(0, 3).filter((m) => m !== late);
      const noReveal = eligible.slice(3, 5).filter((m) => m !== late);
      const tx = await d.round({
        payers,
        late: [late],
        bids: bidders.map((who, i) => ({ who, discount: U(50 + 40 * i) })),
        noReveal: noReveal.map((who) => ({ who, discount: U(1) })),
      });
      const gas = (await tx.wait())!.gasUsed;
      if (gas > maxGas) maxGas = gas;
    }
    console.log(`        max settleRound gas with 20 members: ${maxGas.toLocaleString()}`);
    expect(maxGas).to.be.lt(3_000_000n); // a small fraction of Amoy's 30M block gas limit
    await d.closeOut();
  });
});

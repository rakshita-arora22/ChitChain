// Property test: random configurations and random member behaviour over whole
// cycles. After every single action the contract must match the reference
// model exactly and stay solvent; at the end every deposited unit must have
// been withdrawn. Seeds make failures reproducible: SEEDS=50 runs more.
import { expect } from "chai";
import { loadFixture } from "@nomicfoundation/hardhat-network-helpers";
import { U, deployCore, type Signer } from "./helpers/fixtures";
import { Driver } from "./helpers/driver";

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SEEDS = Number(process.env.SEEDS ?? 20);

describe("Property: random full cycles match the reference model", () => {
  for (let seed = 1; seed <= SEEDS; seed++) {
    it(`seed ${seed}`, async () => {
      const core = await loadFixture(deployCore);
      const rand = mulberry32(seed);
      const int = (lo: number, hi: number) => lo + Math.floor(rand() * (hi - lo + 1));
      const n = int(3, 8);
      const C = U(int(1, 2000)) + BigInt(int(0, 999_999)); // odd amounts to exercise rounding
      const d = await Driver.start(core, {
        memberCount: n,
        contributionAmount: C,
        collateralAmount: C + (C * BigInt(int(0, 200))) / 100n,
        organizerBond: (C * BigInt(int(0, 300))) / 100n,
        maxDiscountBps: int(1, 5000),
        commissionBps: int(0, 2000),
        winnerRetentionBps: int(0, 10000),
        latePenalty: (C * BigInt(int(0, 50))) / 100n,
        noRevealPenalty: (C * BigInt(int(0, 250))) / 100n,
        gracePeriod: int(0, 1) * 30,
      });
      const maxD = await d.group.maxDiscount();
      const hasGrace = (await d.group.getConfig()).gracePeriod > 0n;

      for (let r = 1; r <= n; r++) {
        const payers: Signer[] = [];
        const late: Signer[] = [];
        for (const m of d.members) {
          const x = rand();
          if (x < 0.72) payers.push(m);
          else if (x < 0.87 && hasGrace) late.push(m);
        }
        // Who can bid is only known after payments, so decide bid intent now
        // and filter inside the round below.
        const intents = new Map<string, { discount: bigint; reveal: boolean }>();
        for (const m of d.members) {
          if (rand() < 0.45) intents.set(m.address, { discount: (maxD * BigInt(int(0, 1000))) / 1000n, reveal: rand() < 0.75 });
        }
        await d.payAll(payers);
        if (late.length) {
          await d.to("contributionEnd");
          await d.payAll(late);
        }
        const final = r === n;
        await d.to("graceEnd");
        if (!final) {
          const toReveal = [];
          for (const m of d.members) {
            const intent = intents.get(m.address);
            if (!intent || !(await d.group.isEligibleToBid(m.address))) continue;
            const bid = await d.commit(m, intent.discount);
            if (intent.reveal) toReveal.push(bid);
          }
          await d.to("commitEnd");
          for (const b of toReveal) await d.reveal(b);
          await d.to("revealEnd");
        }
        await d.settle();
        for (const s of [core.organizer, ...d.members]) if (rand() < 0.25) await d.withdraw(s);
      }

      const winners = new Set<string>();
      for (let r = 1; r <= n; r++) winners.add((await d.group.getRound(r)).winner);
      expect(winners.size, "each member wins once").to.equal(n);
      await d.closeOut();
    });
  }
});

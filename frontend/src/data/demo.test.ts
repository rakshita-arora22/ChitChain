import { describe, expect, it } from "vitest";
import { DemoDataSource, DEMO_ACCOUNT } from "./demo";
import { GroupStatus } from "../lib/phase";

describe("demo data follows the contract's books", () => {
  const ds = new DemoDataSource(1_800_000_000);

  it("every demo group conserves money exactly: deposits == what the contract owes", async () => {
    for (const s of await ds.listGroups()) {
      const g = await ds.getGroup(s.address);
      const events = await ds.getEvents(s.address);
      let deposited = g.config.organizerBond;
      for (const e of events) {
        if (e.name === "MemberJoined") deposited += BigInt(e.args.collateral as string);
        if (e.name === "ContributionPaid") deposited += BigInt(e.args.amount as string);
      }
      let owed = g.state.bondRemaining + g.state.carriedDust + g.state.recoveryPool + g.state.roundFunds + g.state.penaltiesPool;
      for (const m of g.members) owed += m.collateral + m.retainedSecurity + m.credit;
      for (const a of [g.organizer, ...g.members.map((m) => m.account)]) owed += (await ds.getAccountView(g.address, a)).withdrawable;
      expect(owed, g.config.name).toBe(deposited);
    }
  });

  it("each settled round's figures add up to the pot", async () => {
    for (const s of await ds.listGroups()) {
      const g = await ds.getGroup(s.address);
      for (const r of g.rounds) expect(r.grossPayout + r.discount + r.shortfall, `${g.config.name} r${r.round}`).toBe(g.state.pot);
    }
  });

  it("matches the README worked example in round 1 of the tech circle", async () => {
    const list = await ds.listGroups();
    const g = await ds.getGroup(list.find((x) => x.config.name === "Bengaluru Tech Circle")!.address);
    const r = g.rounds[0];
    expect([r.discount, r.commission, r.dividendPerMember, r.grossPayout, r.retained]).toEqual([500_000_000n, 25_000_000n, 95_000_000n, 4_500_000_000n, 900_000_000n]);
  });

  it("covers the states the screens need", async () => {
    const list = await ds.listGroups();
    const statuses = new Set(list.map((g) => g.state.status));
    expect(statuses).toEqual(new Set([GroupStatus.Open, GroupStatus.Active, GroupStatus.Completed]));
    const mine = await ds.myGroups(DEMO_ACCOUNT);
    expect(mine.member.length).toBeGreaterThanOrEqual(3);
    expect(mine.organizer.length).toBe(1);
  });
});

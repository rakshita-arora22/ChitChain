# Testing

```bash
cd contracts
npm test                # 168 tests
npm run coverage        # solidity-coverage report in ./coverage
npm run gas             # gas report in ./gas-report.txt
SEEDS=150 npx hardhat test test/08-property-random.test.ts   # more random cycles
```

## Layout

| File | Covers |
|---|---|
| `helpers/fixtures.ts` | Deploy, default config (the README worked example), time travel to phase boundaries, commitment hashing, solvency ledger |
| `helpers/model.ts` | **Reference model**: the money rules of spec 4.4–4.6 re-implemented in plain TypeScript bigint |
| `helpers/driver.ts` | Drives the contract and the model with the same actions; after every action compares every balance and asserts solvency |
| `01-setup-membership` | Every config bound (both sides), validation inside `initialize`, rounds == members, organizer can't join, allowlist, group full, leave refund, cancel refunds, start rules |
| `02-contributions` | Due with and without credit, credit > C carries over, double pay, late penalty, exact window edges, payment after grace, defaulted members can still pay |
| `03-auction` | Commit/reveal, replay protection (salt, amount, sender, round, group, chain id, `encodePacked`), windows, max discount, eligibility, overwrite, tie-break by seq, fallbacks, no-reveal penalty into collateral and debt |
| `04-settlement-math` | Worked example to the unit, dust carry-over, final round, each wins once, permissionless settle, settle timing, double settle, withdraw, claimFinal |
| `05-defaults` | Default timing, every waterfall layer in order, bond pays dues only, shortfall reduces payout, defaulted winner repays debt first, recovery pool sharing, extreme shortfall |
| `06-access-control` | Every "organizer cannot" in spec 4.7, plus ABI and bytecode checks (no admin functions, no SELFDESTRUCT / DELEGATECALL / CALLCODE) |
| `07-full-cycle` | 5-member cycle with a late payer, a non-revealer and a defaulter after winning; 20-member maximum cycle |
| `08-property-random` | 20 seeded random cycles (configurable), each checked against the model after every action |
| `09-factory-token` | Factory registry and paging, MockUSDC faucet and mint |

## Results (Phase 2)

Coverage (`npx hardhat coverage`):

| File | Statements | Branches | Functions | Lines |
|---|---|---|---|---|
| ChitGroup.sol | 100% | 97.96% | 100% | 99.75% |
| ChitFactory.sol | 93.1% | 90% | 100% | 100% |
| ChitConfigLib.sol | 100% | 100% | 100% | 100% |
| MockUSDC.sol | 100% | 100% | 100% | 100% |
| **All files** | 99.35% | 97.79% | 100% | 99.78% |

The one uncovered ChitGroup line is the defensive revert in `_firstNonWinner()`, which can't be reached (round r always has at least one member who hasn't won). The uncovered factory branches are early returns in the index hooks that the group never triggers.

Gas (optimizer on, 200 runs):

| Function | Min | Avg | Max |
|---|---|---|---|
| `createGroup` (clone + init + bond) | 475,460 | 583,422 | 997,930 |
| `join` | 201,888 | 205,844 | 236,088 |
| `contribute` | 75,676 | 101,141 | 137,338 |
| `commitBid` | 61,110 | 99,387 | 112,410 |
| `revealBid` | 53,404 | 73,229 | 73,352 |
| `settleRound` | 202,798 | 511,739 | 1,046,316 |
| `withdraw` | 47,156 | 50,042 | 51,345 |
| `claimFinal` | 40,013 | 65,303 | 92,189 |

The `settleRound` maximum is a 20-member round (the cap) with a defaulter, a late payer and non-revealers: about 3.5% of a 30M block.

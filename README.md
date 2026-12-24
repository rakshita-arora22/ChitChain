# ChitChain

**Savings, without blind trust.**

ChitChain is a blockchain-powered chit fund platform that brings transparency, security and automation to traditional rotating savings systems. Built using Solidity smart contracts, it automates member contributions, sealed-bid auctions, winner selection, dividend distribution and default recovery.

Unlike traditional chit funds, where members depend on a central organizer to manage their money, ChitChain enforces predefined financial rules through independent smart contracts. Organizers cannot arbitrarily access member funds, manipulate auction outcomes or modify group rules after creation. Every transaction is recorded on-chain and independently verifiable.

Built for the **IIT Hyderabad Elan & nVision 2027** online blockchain hackathon.

![ChitChain landing page](docs/screenshots/landing.png)

## The problem

Chit funds are how millions of Indian households save and borrow: N people each pay into a pot every month, and each month, one member receives the pot by bidding a discount. The net discount, after deducting the organizer's commission, is distributed equally among all members, including the winner. The model works, but everything depends on one person. The foreman holds the money, runs an auction nobody can check, decides what happens when someone stops paying, and keeps the only ledger. When a foreman disappears or rigs bids, members lose their savings.

ChitChain keeps the model and removes the trust:

- **The money sits in a contract**, not in anyone's bank account. There is no admin key, no pause, no upgrade path and no owner withdrawal.
- **Auctions are sealed-bid (commit–reveal)**, so nobody can see or react to bids until bidding is over.
- **Defaults are handled automatically** through a fixed collateral waterfall.
- **Every action is a public event**, browsable without a wallet.

## Links

| | |
|---|---|
| Live app | Not hosted for this submission. Run it locally in about five minutes ([setup](#setup)), or open it in **demo mode** with sample data |
| Contracts on Polygon Amoy | Not deployed for this submission. The deploy, verify and seed scripts are ready: [docs/deploy-amoy.md](docs/deploy-amoy.md) |
| Demo video | _add your video link here_ |

## Contents

- [How it works](#how-it-works) · [Architecture](#architecture) · [Round lifecycle](#round-lifecycle) · [Money flow](#money-flow-and-the-worked-example)
- [Security model](#security-model) · [Design decisions](#design-decisions) · [Known limitations](#known-limitations)
- [Setup](#setup) · [Tests, coverage and gas](#tests-coverage-and-gas) · [Screens](#screens) · [Future work](#future-work)

## How it works

1. **Create.** An organizer deploys a group with fixed rules: contribution, number of members (= number of rounds), collateral, an optional organizer bond, maximum discount, commission, winner retention, penalties and the length of each phase.
2. **Join.** Members deposit collateral to take a seat. The organizer starts the cycle when every seat is filled.
3. **Each round:** members pay the contribution (minus any dividend credit) → the late window opens with a penalty → eligible members commit sealed bids → they reveal → **anyone** settles the round.
4. **Settlement** picks the highest revealed discount (ties go to the earliest commitment), recovers missed dues, charges non-revealers, pays the winner, credits the dividend to everyone and starts the next round.
5. **The final round** has no auction: the one member who hasn't won takes the pot. At the end, everyone claims their collateral, retained security and leftover credit.

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[React app] --> DS{Data source}
    DS -->|live| RPC[JsonRpcProvider<br/>read-only, no wallet needed]
    DS -->|demo mode| DEMO[(Sample data<br/>never mixed with live)]
    UI --> W[Wallet / MetaMask<br/>signs transactions]
    UI --> K[(Reveal keys<br/>stay on this device)]
  end
  RPC --> CHAIN
  W --> CHAIN
  subgraph CHAIN[EVM chain: Hardhat local or Polygon Amoy]
    F[ChitFactory] -- EIP-1167 clone --> G1[ChitGroup #1]
    F -- clone --> G2[ChitGroup #2]
    F -. implementation .-> IMPL[ChitGroup implementation]
    G1 --> T[MockUSDC<br/>6-decimal ERC-20]
    G2 --> T
  end
```

| Contract | Role |
|---|---|
| [`ChitGroup.sol`](contracts/contracts/ChitGroup.sol) | One chit fund: membership, contributions, the auction, settlement, defaults and payouts. Deployed once as an implementation; every group is a minimal-proxy clone of it, initialized once. Uses OpenZeppelin `Initializable`, `ReentrancyGuardUpgradeable` and `SafeERC20` |
| [`ChitFactory.sol`](contracts/contracts/ChitFactory.sol) | Clones the implementation, pulls the organizer's bond into the new group in the same transaction, and indexes groups by organizer and by member. No owner |
| [`MockUSDC.sol`](contracts/contracts/MockUSDC.sol) | Test stablecoin "Mock USD Coin" (mUSDC), 6 decimals, with a public `faucet()` (10,000 mUSDC, once per hour) |
| [`ChitConfigLib.sol`](contracts/contracts/libraries/ChitConfigLib.sol) | One copy of every parameter bound, used by both `createGroup` and `initialize` |

The frontend never needs to replay all events to render state: views such as `getState()`, `getMembers()`, `getRound()`, `amountDue()` and `isEligibleToBid()` return everything a screen needs. Events are used for history, scanned in 5,000-block chunks and cached in the browser.

## Round lifecycle

```mermaid
stateDiagram-v2
  [*] --> Open: factory.createGroup
  Open --> Cancelled: organizer cancel()<br/>everyone refunded
  Open --> Contribution: organizer start()<br/>when every seat is filled
  Contribution --> Grace: contribution window ends
  Grace --> Commit: grace period ends
  Commit --> Reveal: commit window ends
  Reveal --> AwaitingSettlement: reveal window ends
  Grace --> AwaitingSettlement: final round<br/>(no auction)
  AwaitingSettlement --> Contribution: anyone settleRound()<br/>next round starts immediately
  AwaitingSettlement --> Completed: settleRound() on the final round
  Completed --> [*]: claimFinal() + withdraw()
```

Phases are derived from timestamps (`roundStart + window lengths`), so nobody has to "advance" the contract. `currentPhase()` exposes the phase; the app derives each member's status from it (Active, Payment Due, Grace Period, Defaulted, Settled).

## Money flow and the worked example

All amounts are integers in token units (6 decimals) with integer division; the app uses `bigint` for every amount and the same formulas as the contract.

**Paying a round.** `due = C − min(credit, C)`, plus `latePenalty` during the grace period. `contribute()` takes no amount: the contract computes it.

**Settling round r (with winning discount D):**

```
commission        = D × commissionBps / 10,000             (a share of the discount, never of the pot)
dividendPool      = (D − commission) + penalties this round + dust carried in
dividendPerMember = dividendPool / N                        (every member, the winner included)
dust carried      = dividendPool − dividendPerMember × N
grossPayout       = pot − D − shortfall                     (floored at 0)
retained          = grossPayout × winnerRetentionBps / 10,000
winner can withdraw now = grossPayout − retained
```

**Worked example** (it is a test, [`04-settlement-math.test.ts`](contracts/test/04-settlement-math.test.ts), and round 1 of the demo-mode "Bengaluru Tech Circle"):

> N = 5 members, C = 1,000 mUSDC, so the pot is **5,000**.
> The winning bid is a discount of **500**. Commission is 5% of the discount = **25**.
> Net dividend 500 − 25 = **475**, so each of the 5 members is credited **95**.
> The winner's gross payout is 5,000 − 500 = **4,500**. 20% retention holds **900** as security, so **3,600** is claimable now.
>
> In round 2 each member pays 1,000 − 95 = **905**. Funds available: 5 × 905 cash + 475 already held as credit = **5,000 = pot**. The books balance.

## Security model

### What the organizer can and cannot do

| The organizer **can** | The organizer **cannot** |
|---|---|
| Create the group and set its rules | Move or withdraw members' money |
| Manage the invite list while recruiting | Change any parameter after creation |
| Start the cycle once every seat is filled | See, change or cancel anyone's bid |
| Cancel before the start (everyone is refunded) | Pick or override a winner |
| Withdraw their own commission and unused bond | Block or delay settlement (`settleRound()` is permissionless) |
| | Skip a member, pause the contract or upgrade it |

There is no admin withdraw, no `selfdestruct`, no upgrade path and no owner-only escape hatch. The tests check every "cannot" in behaviour, and also check the ABI (the exact list of state-changing functions) and the deployed bytecode (no `SELFDESTRUCT`, `DELEGATECALL` or `CALLCODE` opcodes).

### Defaults: the recovery waterfall

At settlement, every member who hasn't paid the round is marked **defaulted** (permanently: they can still pay, but never bid again). Their dues and the late penalty are recovered in this order:

1. their own **collateral** (dues first, then the penalty),
2. their **retained winner security**, if they already won,
3. the **organizer's bond** (dues only, never penalties),
4. anything left becomes **debt**; uncovered dues are that round's **shortfall** and reduce the winner's payout.

A defaulted member who later receives a pot repays their debt first; the recovered amount is shared at the end among members who never defaulted. Committing a bid without revealing it costs `noRevealPenalty` from collateral (spilling into debt if collateral is short).

### Other protections

- **Commit–reveal binding.** `commitment = keccak256(abi.encode(discount, salt, bidder, group, chainId, round))`. A commitment can't be replayed by another member, in another group, on another chain or in another round. The browser computes the hash locally; the discount and salt never reach an RPC before the reveal transaction.
- **Pull payments.** Every payout, commission, refund and release goes to `withdrawable[address]`; `withdraw()` sends the caller's balance. No loop ever transfers tokens.
- **Reentrancy.** `nonReentrant` on every function that moves tokens, checks-effects-interactions, `SafeERC20` everywhere.
- **Bounded loops.** At most 20 members; the worst-case `settleRound()` uses about 1.05M gas.
- **Solvency invariant.** `token.balanceOf(group) ≥ totalLiabilities()` (all withdrawable balances, collateral, retained security, credit, unused bond, pools and current-round funds). The full-cycle and property tests assert it after **every** action, and check that the total withdrawn equals the total deposited, to the unit.

## Design decisions

From the spec, kept and enforced:

1. **Rounds equal members**, and each member wins exactly once. `GroupConfig` has no rounds field, so this holds by construction.
2. **Commission is a percentage of the winning discount**, so it can never exceed the discount or push a round negative. (Traditional chits usually take a percentage of the pot; this is a deliberate difference.)
3. **The organizer can't be a member** of their own group.
4. **A default is permanent** for the rest of the cycle.
5. **No valid bids → deterministic fallback**: the first eligible member in join order, at zero discount (or, if nobody is eligible, the first member who hasn't won). On-chain pseudo-randomness can be manipulated; Chainlink VRF is future work.

Decisions made during the build (the full log, with reasons, is in [docs/decisions.md](docs/decisions.md)):

- Groups are **EIP-1167 clones**; the organizer calls `start()` explicitly (no auto-start).
- If a shortfall is so large that even the discount isn't funded, the payout is 0 and only the funded part of the discount is shared, so the books always balance.
- At cycle end, debt is netted and recovery shares are fixed inside the final settlement, so the order in which members claim can't strand funds.
- The reveal key is saved in the browser **and downloaded before** the commitment transaction is sent.
- Token approvals are for the exact amount needed, never unlimited.
- Demo mode is decided at startup and switching reloads the app, so live and demo data can never appear together.

## Known limitations

- **Local and testnet only.** This submission runs on a local Hardhat chain; the Polygon Amoy scripts are included but the contracts are not deployed there. mUSDC is a mock token with no value.
- **Deterministic fallback** when no bid is revealed (see above); randomness via Chainlink VRF is future work.
- **No identity or KYC.** Anyone with a wallet can join a public group; invite-only groups restrict joining to listed addresses.
- **Standard ERC-20s only.** The accounting assumes a token without transfer fees or rebasing.
- **Not legal or financial advice.** Chit funds in India must be registered under the Chit Funds Act, 1982. ChitChain is positioned as **transparency infrastructure for registered operators**, not as an unregistered chit fund.

## Setup

### Prerequisites

- **Node.js LTS** (20 or 22) and npm
- **Git**
- **MetaMask** (optional: you can browse everything read-only, or use demo mode, without a wallet)

> **Windows:** if PowerShell says "running scripts is disabled", run `Set-ExecutionPolicy -Scope CurrentUser -ExecutionPolicy RemoteSigned` once, or type `npm.cmd` instead of `npm`.

### 1. Install and test the contracts

```bash
git clone <this repo>
cd chitchain/contracts
npm install
npm test            # 168 tests
npm run coverage    # optional: coverage report in contracts/coverage/
```

### 2. Run a local chain with demo groups

```bash
# terminal 1 (leave it running)
cd contracts
npm run node

# terminal 2
cd contracts
npm run deploy:local
npm run seed:local     # creates "Demo Circle" (3-minute rounds) with Hardhat accounts #1–#4
npm run export         # writes ABIs and addresses into frontend/src/config/
```

No `.env` file is needed for the local chain. To see a group mid-round with a sealed bid and a second recruiting group, also run `npx hardhat run scripts/dev-scenario.ts --network localhost`.

### 3. Run the app

```bash
cd frontend
npm install
npm run dev        # http://localhost:5173
```

Before `npm run dev`, point the app at the local chain: create a file `frontend/.env.local` containing the single line `VITE_CHAIN_ID=31337` (or set it for one session: `$env:VITE_CHAIN_ID=31337` in PowerShell, `export VITE_CHAIN_ID=31337` in bash). Without it the app targets Polygon Amoy.

### 4. Connect MetaMask to the local chain (optional)

1. Add a network: name **Hardhat Local**, RPC URL `http://127.0.0.1:8545`, chain ID **31337**, currency **ETH**.
2. Import accounts from the private keys that `npm run node` prints (accounts #1–#4 are the seeded organizer and members). **These keys are public test keys: never send real funds to them or use them on any real network.**
3. If MetaMask shows nonce errors after you restart the node, open *Settings → Advanced → Clear activity tab data*.

Test tokens: on the local chain the seed script funds the demo accounts; any other account can press **Get test mUSDC** (the `faucet()`, 10,000 mUSDC once an hour).

### Demo mode (no chain at all)

Open `http://localhost:5173/app?demo=1`, or turn on **Settings → Demo mode**. You get five sample groups (recruiting, mid-auction, with a default, and completed), produced by a simulator that follows the contract's rules. A permanent **"Demo data — not on-chain"** banner is shown and transactions are disabled.

### Polygon Amoy (optional)

Everything above works unchanged on Amoy. See [docs/deploy-amoy.md](docs/deploy-amoy.md) for wallets, test POL, deploying, verifying on Polygonscan and seeding.

### Recording the demo video

Seed with `SEED_START=0` (set it in `contracts/.env`) so the group waits for the organizer to press **Start**; `npm run seed:local` prints a suggested 3–5 minute script. One auction round on the demo preset takes 3 minutes. To practise without racing the clock, also set `SEED_SLOW=1`: rounds then take 13 minutes (5-minute contribution, 2-minute grace, 3-minute commit and reveal).

## Tests, coverage and gas

**Contracts.** 168 Hardhat tests ([layout and details](docs/testing.md)), including:

- every Section 6 case: parameter bounds, membership, contributions, replay protection, tie-breaks, fallbacks, each waterfall layer, every organizer "cannot";
- a **reference model**: the money rules re-implemented in plain TypeScript and compared with the contract after every single action;
- **property tests**: 20 seeded random full cycles, each checked against the model and for solvency (150 seeds were also run once, all passing);
- full 5-member and 20-member cycles: solvent after every action, total withdrawn = total deposited, to the unit.

| File | Statements | Branches | Functions | Lines |
|---|---|---|---|---|
| ChitGroup.sol | 100% | 97.96% | 100% | **99.75%** |
| ChitFactory.sol | 93.1% | 90% | 100% | 100% |
| ChitConfigLib.sol | 100% | 100% | 100% | 100% |
| MockUSDC.sol | 100% | 100% | 100% | 100% |

Gas (optimizer on, 200 runs):

| Function | Average | Max |
|---|---|---|
| `createGroup` (clone + init + bond) | 583,422 | 997,930 |
| `join` | 205,844 | 236,088 |
| `contribute` | 101,141 | 137,338 |
| `commitBid` | 99,387 | 112,410 |
| `revealBid` | 73,229 | 73,352 |
| `settleRound` | 511,739 | 1,046,316 (20 members) |
| `withdraw` | 50,042 | 51,345 |

**Frontend.** Type-checked; unit tests for the bigint money maths (which mirrors the contract) and for the demo simulator's books. Four headless-Chrome suites, 78 checks in all, run against a local chain:

- `npm run e2e:round`: **a full 3-round cycle through the UI with four wallets**: create (wizard) → join ×3 (one from the faucet) → start → pay (one late) → commit ×2 (reveal keys downloaded) → reveal (one from the browser, one from the uploaded key file) → settle → withdraw → rounds 2–3 → every final claim. The group ends holding exactly 0 mUSDC.
- `npm run e2e`, `npm run e2e:pages`, `npm run e2e:demo`: wallet and network switching, every screen, a real default and no-reveal penalty, demo mode (zero RPC calls), no horizontal scrolling at 360px, no console errors.

**Lighthouse** on the landing page: Accessibility **100**, Best Practices 96, SEO 91, Performance 80.

## Screens

| | |
|---|---|
| ![Overview dashboard](docs/screenshots/overview.png) | ![Create Group review](docs/screenshots/create-review.png) |
| **Overview**: contributions, payouts, dividends, locked collateral, deadlines, live activity | **Create Group**: every rule, an example payout and the round timeline before deploying |
| ![Auction room, commit phase](docs/screenshots/auction-commit.png) | ![Winner announcement](docs/screenshots/auction-winner.png) |
| **Auction room**: sealed bids, addresses and order only | **After settlement**: winner and full breakdown |
| ![Collateral](docs/screenshots/collateral.png) | ![Payouts](docs/screenshots/payouts.png) |
| **Collateral**: dues and penalties shown separately, payment timeline | **Payouts**: where every unit of each pot went |
| ![Analytics](docs/screenshots/analytics.png) | ![Transactions](docs/screenshots/transactions.png) |
| **Analytics** | **Transactions explorer** |

## Repository structure

```
chitchain/
├── contracts/            Hardhat project
│   ├── contracts/        ChitGroup, ChitFactory, MockUSDC, interfaces, ChitConfigLib
│   ├── test/             tests by area + reference model + property tests
│   └── scripts/          deploy, verify, seed-demo, export-abis, status, new-wallets, dev-scenario
├── frontend/             Vite + React + TypeScript + Tailwind
│   ├── src/config/       chains, ABIs, deployment addresses
│   ├── src/web3/         provider, wallet, tx manager, error decoder, event indexer, chain clock
│   ├── src/data/         data-source interface, live and demo implementations, hooks
│   ├── src/components/   design system and feature components
│   ├── src/pages/        screens
│   ├── src/lib/          bigint money maths, phases, events, analytics
│   └── scripts/          headless-browser test suites
└── docs/                 decisions, testing, deployment, frontend, screenshots
```

**Stack.** Solidity 0.8.24, Hardhat 2 (ethers v6, TypeScript), OpenZeppelin Contracts and Contracts Upgradeable 5.4, solidity-coverage, hardhat-gas-reporter, hardhat-verify. React 19, Vite 7, TypeScript, Tailwind CSS 4, React Router 7, ethers v6, Recharts, Framer Motion, Lucide icons. No starter templates or scaffold kits: every application file was written for this project.

## Future work

- **Chainlink VRF** for the no-bid fallback instead of join order.
- **An INR-pegged stablecoin** instead of the mock token.
- **Privacy-preserving identity** (for example zero-knowledge proofs of KYC by a registered operator) for regulated deployments.
- **A subgraph indexer** for history, replacing in-browser log scans.
- **A mobile-first PWA** with deadline push notifications.

## License

MIT

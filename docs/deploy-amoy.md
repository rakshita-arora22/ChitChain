# Deploying to Polygon Amoy

Everything runs from `contracts/`. Commands work the same on Windows, macOS and Linux.

## 0. Prerequisites

- Node.js LTS (20 or 22) and `npm install` done in `contracts/`.
- An Etherscan account for an API key (etherscan.io → API Keys). One Etherscan v2 key verifies on Amoy too; a separate Polygonscan key isn't needed.

## 1. Make throwaway wallets

```bash
npm run wallets
```

This prints a `DEPLOYER_PRIVATE_KEY=` line and a `DEMO_KEYS=` line (organizer plus 3 members) and the addresses. Copy `.env.example` to `.env`, then paste those two lines and your `ETHERSCAN_API_KEY` into it. `.env` is git-ignored. Check with `git status` that it never shows up.

## 2. Get test POL

Send test POL to the **deployer** address from https://faucet.polygon.technology (or another Amoy faucet). You need roughly:

| What | Gas | POL at about 30 gwei |
|---|---|---|
| Deploy all three contracts | ~6M | ~0.2 |
| Seed: top up 4 demo wallets to 0.05 POL | — | 0.2 |
| **Total** | | **~0.4–0.5** |

The deploy script prints its own estimate at the current gas price and stops before spending anything if the balance is too low. If faucets give less, set `DEMO_POL=0.03` in `.env`. Each demo wallet only needs gas for a handful of transactions.

## 3. Deploy, verify, seed, export

```bash
npm run deploy:amoy     # writes deployments/amoy.json (addresses + start block)
npm run verify:amoy     # verifies all three on amoy.polygonscan.com
npm run seed:amoy       # funds demo wallets, creates "Demo Circle", joins, starts
npm run export          # copies ABIs + addresses into frontend/src/config/
```

**Recording later?** Seed with `SEED_START=0` (put it in `.env` or prefix the command). The group stays full but not started, so the 3-minute round clock only begins when the organizer presses Start in the UI. Otherwise round 1 starts the moment seeding finishes.

Check the result:

```bash
npm run status:amoy     # phase, countdown, every member's balances
```

and open the three `#code` links the verify script prints. Each should show a green check. Commit `contracts/deployments/amoy.json` and `frontend/src/config/deployments.json`; they hold no secrets.

## Troubleshooting

| Symptom | Fix |
|---|---|
| `deployments/amoy.json already exists` | You already deployed. Use the existing addresses, or `FORCE=1` to deploy a new set |
| `transaction underpriced` / `gas price below minimum` | Add `AMOY_GAS_PRICE_GWEI=40` (or higher) to `.env` and re-run |
| `invalid opcode` on deploy | Uncomment `evmVersion: "paris"` in `hardhat.config.ts` (the current build already targets paris, so this is unlikely) |
| Verify says the address has no bytecode | The explorer hasn't indexed it yet. The script retries 4 times; run it again a minute later if needed |
| Timeouts / rate limits from the public RPC | Set `AMOY_RPC_URL` to a provider URL, or `https://polygon-amoy.drpc.org` |
| A group page on Polygonscan shows no source | Groups are EIP-1167 clones. On the group's Contract tab, use "More options → Is this a proxy?" once and it links to the verified implementation |

## Running locally instead

```bash
npm run node            # terminal 1: local chain on :8545
npm run deploy:local    # terminal 2
npm run seed:local      # uses Hardhat accounts #1–#4 when DEMO_KEYS is empty
npm run export
```

The local addresses go to `frontend/src/config/deployments.local.json`, which is git-ignored.

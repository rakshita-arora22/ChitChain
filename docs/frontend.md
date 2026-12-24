# Frontend

```bash
cd frontend
npm install
```

## Against Polygon Amoy

Run `npm run export` in `contracts/` after deploying, so `src/config/deployments.json` has the Amoy addresses. Then:

```bash
npm run dev          # http://localhost:5173
npm run build        # production build in dist/
```

Without a wallet the app reads through the public Amoy RPC; with MetaMask it asks to switch to Amoy (and adds the network if it's missing).

## Against a local chain

```bash
# contracts/, terminal 1
npm run node
# contracts/, terminal 2
npm run deploy:local && npm run seed:local
npx hardhat run scripts/dev-scenario.ts --network localhost   # optional: mid-round data
npm run export

# frontend/
VITE_CHAIN_ID=31337 npm run dev
```

On Windows PowerShell, set the variable first: `$env:VITE_CHAIN_ID=31337; npm run dev`.

In MetaMask, add the network "Hardhat Local" (RPC `http://127.0.0.1:8545`, chain ID 31337) and import a Hardhat test account. Never use those keys anywhere else.

## Checks

```bash
npm run typecheck
npm test            # money math (mirrors the contract) and formatting
npm run e2e         # smoke: read-only, wallet + network switch, group page, mobile layout
npm run e2e:pages   # Overview, Transactions, Payouts, Collateral and the landing page (run after e2e)
npm run e2e:round   # a full 3-round cycle through the UI with 4 wallets: create, join, start,
                    # pay (one late), commit, reveal (saved key + uploaded file), settle, withdraw, claim
```

## Demo mode

Open `/app?demo=1` or turn it on in **Settings**. No chain or wallet is needed. A permanent "Demo data — not on-chain" banner is shown, and transactions are disabled. `/app?demo=0` or the banner's **Exit demo** button returns to live data.

`npm run e2e:demo` checks it with only `vite preview` running (no node): every screen renders, the banner is present, and no RPC request is made.

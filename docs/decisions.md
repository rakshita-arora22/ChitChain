# Design decisions log

Decisions taken while building that the spec did not fix. Every item here
goes into the README's "Design decisions" section in Phase 7.

## From the spec (Section 4.2)

1. Rounds equal members; each member wins exactly once. There is no `rounds`
   field in `GroupConfig`, so this holds by construction (`totalRounds()` returns `memberCount`).
2. Commission is a percentage of the winning discount, not of the pot.
3. The organizer cannot join their own group, or be invited to it.
4. A default is permanent: the member can still pay but can never bid again.
5. No valid bids → first eligible member in join order, discount 0; if nobody is eligible, the first non-winner.

## Phase 1

| # | Area | Decision | Why |
|---|------|----------|-----|
| 1 | Dependencies | OpenZeppelin Contracts and Contracts Upgradeable are pinned to **5.4.0** | `ReentrancyGuardUpgradeable` was removed from contracts-upgradeable in 5.5 |
| 2 | Start | Organizer calls `start()` explicitly (no auto-start) | Members can see the final roster before round 1's clock starts |
| 3 | Bond transfer | Bond moves organizer → group in one `transferFrom` inside `createGroup` | Same effect as pull-then-forward, one transfer fewer; organizer still approves the factory |
| 4 | Factory index | Added `onMemberLeft` | Keeps `groupsOf(member)` accurate after `leave()` |
| 5 | Waterfall | Inside each layer, dues are taken before the late penalty | Dues fund the pot; penalties only fund dividends |
| 6 | Extreme shortfall | If round funds (`pot − shortfall`) are below the winning discount, the gross payout is 0 and only the funded part of the discount is split (commission on that part) | Otherwise dividends would be credited with money the contract doesn't have |
| 7 | Cycle end | Debt is netted against each member's remaining balances inside the final `settleRound()`, and the per-member recovery share is fixed there | If netting happened in `claimFinal()`, members who claimed first would miss later recoveries and funds would be stranded |
| 8 | All defaulted | If every member defaulted, the recovery pool is split among all members | The spec only defines the non-defaulted case |
| 9 | Bounds | name 1–64 bytes; description ≤ 512 bytes; every amount ≤ 2¹²⁸−1; contribution, commit and reveal windows 1 s–30 days; grace 0–30 days; ≤ 100 invitees per call; invitees only for invite-only groups | Spec says "validate every bound" without giving these |
| 10 | Events | Added `InviteeRemoved`, `RoundStarted`, `DebtRepaid`. `NoRevealPenalized` has an extra `toDebt` field. `CollateralSeized.shortfall` = amount that went to debt. `GroupCreated` is emitted by the factory | Frontend history needs them |
| 11 | Views | Added `totalLiabilities()`, `totalWithdrawable`, `pot()`, `maxDiscount()`, `totalRounds()`, `isMember()`. No on-chain "compute commitment" helper | Calling such a helper through an RPC would send the bid to the node |
| 12 | Compiler | Stack-too-deep in settlement fixed by refactoring, not `viaIR` | Keeps coverage instrumentation reliable. EVM target is `paris` (Hardhat's default for 0.8.24) |

## Phase 4 (frontend foundation)

| # | Area | Decision | Why |
|---|------|----------|-----|
| 13 | Setup | Project files written by hand (no `create-vite` template); Vite 7, React 19, React Router 7, Tailwind 4 | Hackathon rule: no starter templates. Vite 7 rather than 8 because the Tailwind and Vitest plugins don't all support 8 yet |
| 14 | Design tokens | Defined once in `src/index.css` (`@theme`), used as Tailwind classes and CSS variables; fonts self-hosted with @fontsource | No hex values in components; no dependency on Google Fonts |
| 15 | Local development | `VITE_CHAIN_ID=31337` targets a local Hardhat node; local addresses live in `deployments.local.json` (git-ignored) | The same build runs against Amoy or a local chain |
| 16 | New events | "Subscribing" = re-scanning from the last indexed block on each poll (15 s), in 5,000-block chunks that halve on error | Public Amoy RPCs often reject HTTP filter subscriptions |
| 17 | Chain clock | Countdowns use local time + (latest block time − local time); samples from a block older than 30 s are ignored | Corrects client clock skew without being fooled by an idle local chain |
| 18 | Member status | An unpaid member after grace shows as "Defaulted" before settlement | Settlement will default them and nothing can prevent it |
| 19 | Approvals | Approve exactly the amount needed, never unlimited; skipped if the allowance already covers it | Smaller blast radius if a key is compromised |
| 20 | Wallet rejection | Rejecting in the wallet returns to the confirmation screen silently | Spec: handle user rejection quietly |

## Phase 5 (core flows)

| # | Area | Decision | Why |
|---|------|----------|-----|
| 21 | Deployment | No Amoy deployment for the submission (team decision). Everything runs on a local Hardhat chain; the README leads with local setup and the demo video is recorded locally. The Amoy deploy/verify scripts stay in the repo and work unchanged | The submission is the GitHub repo |
| 22 | Reveal key | The reveal key is saved in the browser **and downloaded before** the commitment transaction is sent; "Submit" is enabled only after the download | A key exists even if the tab closes while the transaction is pending. Spec: download required before the success screen |
| 23 | Privacy | The commitment hash is computed in the browser (ethers `AbiCoder` + `keccak256`); no RPC call ever receives the discount or salt before the reveal transaction. Bidder lists show "Sealed"/"Revealed" only; amounts appear in results after settlement | Spec 4.5 |
| 24 | Reveal check | Before sending a reveal, the app recomputes the hash locally and compares it with `getCommit()`; the button stays disabled on mismatch | Avoids a reverted transaction and a confusing error |
| 25 | Contribution approval | The approval amount is read from `amountDue()` at the moment of sending, not when the dialog opened | The due grows by the late penalty if grace starts while the dialog is open |
| 26 | Join from Explore | A card's "Join" opens the group page and the join dialog together (`?action=join`) | One click from browsing to joining |

## Phase 6 (dashboard, payouts, collateral, explorer, landing)

| # | Area | Decision | Why |
|---|------|----------|-----|
| 27 | Dashboard figures | **Total Contributed** = your `ContributionPaid` amounts (incl. late penalties). **Payouts Received** = winner payouts credited to you (the claimable part). **Dividends Earned** = each settled round's `dividendPerMember` in groups you're a member of. **Locked Collateral** = collateral + retained security in groups that are recruiting or running | All four are computed from on-chain state and events, nothing stored off-chain |
| 28 | Dues vs penalties | `CollateralSeized` reports combined amounts; the app splits them by replaying the contract's waterfall (dues before penalty in each layer; the bond covers dues only) | Spec 9.3.8 asks for dues and penalties shown separately |
| 29 | Chart colours | Four series colours validated with the dataviz checker on the card surface (lightness band, chroma, colour-blind and normal-vision separation, contrast). Shortfall uses the danger red with a text label; every chart has a legend and a table or text alternative | Accessible by construction |
| 30 | Pot breakdown | Each round's pot is split into winner-claimable, held security, dividend, commission and shortfall; the five always add up to the pot. A defaulted winner's payout counts as held | One bar = one pot, no unexplained remainder |
| 31 | Tooltips | Rendered only while open | A hidden tooltip near the right edge widened the page on phones |
| 32 | Landing "transparency" | Links to the contract source on GitHub (`VITE_GITHUB_URL`); explorer links appear only if a deployment exists | No Amoy deployment for this submission |

## Phase 7 (analytics, notifications, settings, demo mode, polish)

33. **Demo mode is fixed at startup.** It is read from localStorage (or `?demo=1` / `?demo=0`) when the app loads, and turning it on or off reloads the page. Live and demo data sources can never be active at the same time, and no live RPC call is made while it is on (the demo e2e suite asserts zero RPC requests).
34. **Demo data comes from a simulator that follows the contract's rules** (dividends, dust, waterfall, retention, recovery), not from hand-typed numbers, so the sample groups balance to the unit. Unit tests check money conservation and that the first round reproduces the README worked example.
35. **Demo mode is read-only.** Every transaction is blocked with a toast; the wallet shows a labelled demo account.
36. **Notifications are derived in the browser** from group state and events (payment due, grace period, commit or reveal open, settlement ready, you won, funds to withdraw, final claim). Nothing is stored on a server; "read" markers are kept per account in localStorage.
37. **Reads share a cache.** Identical reads within 2 seconds share one request, so several widgets on one screen don't multiply RPC calls.
38. **Settings**: demo mode, reduce motion (in addition to the OS setting), a custom read-only RPC URL, and clearing saved reveal keys behind a confirmation that explains the risk.
39. **Accessibility**: solid buttons use a darker violet (#7350ea, 5.2:1 with white text) while #9875ff stays the accent; small "subtle" text was lightened to #8a8cab (≥ 4.5:1 on both backgrounds). Landing-page Lighthouse accessibility: 100.
40. **App screens load lazily**, so the landing page doesn't download chart code (landing Lighthouse performance 63 → 80).

41. **Local chain clock.** `dev-scenario` uses `evm_increaseTime` to jump into the commit phase, which leaves the local chain ahead of the wall clock. An idle chain's latest block can't show that jump, so the app reads the **pending** block on Hardhat Local, both for its countdown clock and for time-dependent views (`amountDue`, `isEligibleToBid`). Without this the app could show the commit phase while transactions were already executing in the reveal phase.
42. **`SEED_SLOW=1`** seeds Demo Circle with 13-minute rounds for practice runs; the default 3-minute preset is kept for the video.

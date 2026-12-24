// Full round through the UI with four wallets (organizer + 3 members), on a
// local Hardhat node with fresh contracts and `vite preview` (VITE_CHAIN_ID=31337).
//
//   create (wizard) → join ×3 (one via the faucet) → start → pay ×2 → pay late
//   → commit ×2 (reveal keys downloaded) → reveal (auto-filled; and from an
//   uploaded key file) → settle (by a non-bidder) → winner withdraws
//
// Then checks the result on-chain. Screenshots go to ./e2e-shots/round-*.png.
import fs from "node:fs";
import path from "node:path";
import puppeteer from "puppeteer-core";
import { Contract, JsonRpcProvider, parseUnits } from "ethers";

const APP = process.env.APP_URL ?? "http://localhost:4173";
const RPC = process.env.RPC_URL ?? "http://127.0.0.1:8545";
const OUT = path.resolve("e2e-shots");
const DL = path.resolve("e2e-shots/downloads");
fs.mkdirSync(DL, { recursive: true });
for (const f of fs.readdirSync(DL)) fs.rmSync(path.join(DL, f), { recursive: true, force: true });

const deployments = JSON.parse(fs.readFileSync("src/config/deployments.local.json", "utf8"))["31337"];
const groupAbi = JSON.parse(fs.readFileSync("src/config/abis/ChitGroup.json", "utf8"));
const tokenAbi = JSON.parse(fs.readFileSync("src/config/abis/MockUSDC.json", "utf8"));
const provider = new JsonRpcProvider(RPC);
const accounts = await provider.send("eth_accounts", []);
// Accounts #5-#8, so this can run on the same chain as the seeded demo (#1-#4).
const [DEPLOYER] = accounts;
const [ORG, M1, M2, M3] = accounts.slice(5, 9);
const U = (n) => parseUnits(String(n), 6);

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};
const rpc = (method, params = []) => provider.send(method, params);
async function travel(seconds) {
  await rpc("evm_increaseTime", [seconds]);
  await rpc("evm_mine", []);
}

// Fund organizer and members 1-2 directly; member 3 uses the faucet in the UI.
const token = new Contract(deployments.contracts.MockUSDC.address, tokenAbi, await provider.getSigner(DEPLOYER));
for (const a of [ORG, M1, M2]) await (await token.mint(a, U(10_000))).wait();

function injectWallet(account, rpcUrl) {
  const store = { get: (k) => sessionStorage.getItem(`mock:${k}`), set: (k, v) => sessionStorage.setItem(`mock:${k}`, v) };
  const chainId = "0x7a69";
  const listeners = {};
  const emit = (ev, v) => (listeners[ev] || []).forEach((f) => f(v));
  let id = 0;
  window.ethereum = {
    isMetaMask: true,
    on: (ev, f) => ((listeners[ev] ||= []).push(f)),
    removeListener: (ev, f) => (listeners[ev] = (listeners[ev] || []).filter((x) => x !== f)),
    async request({ method, params }) {
      if (method === "eth_requestAccounts") {
        store.set("auth", "1");
        setTimeout(() => emit("accountsChanged", [account]), 10);
        return [account];
      }
      if (method === "eth_accounts") return store.get("auth") === "1" ? [account] : [];
      if (method === "eth_chainId") return chainId;
      const res = await fetch(rpcUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) });
      const json = await res.json();
      if (json.error) throw Object.assign(new Error(json.error.message), json.error);
      return json.result;
    },
  };
}

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const errors = [];

async function walletPage(name, account) {
  const ctx = await browser.createBrowserContext();
  const page = await ctx.newPage();
  await page.setViewport({ width: 1366, height: 900 });
  await page.evaluateOnNewDocument(injectWallet, account, RPC);
  page.on("pageerror", (e) => errors.push(`[${name}] ${e.message}`));
  page.on("console", (m) => m.type() === "error" && errors.push(`[${name}] ${m.text()}`));
  const dir = path.join(DL, name);
  fs.mkdirSync(dir, { recursive: true });
  const cdp = await page.createCDPSession();
  await cdp.send("Page.setDownloadBehavior", { behavior: "allow", downloadPath: dir });
  page.downloadDir = dir;
  page.label = name;
  pages.push(page);
  return page;
}

const textOf = (page) => page.evaluate(() => document.body.innerText);
const waitText = (page, t, timeout = 20000) => page.waitForFunction((x) => document.body.innerText.includes(x), { timeout }, t);
async function click(page, xpath, timeout = 20000) {
  const el = await page.waitForSelector(`xpath/${xpath}`, { visible: true, timeout });
  await el.click();
}
const button = (label) => `.//button[not(@disabled) and contains(normalize-space(.), "${label}")]`;
const dialogButton = (label) => `.//div[@role='dialog']//button[not(@disabled) and normalize-space(.)="${label}"]`;
async function confirmTx(page, label, { waitClose = true } = {}) {
  await click(page, dialogButton(label));
  await click(page, dialogButton("Done"), 30000);
  if (waitClose) await page.waitForFunction(() => !document.querySelector("[role=dialog]"), { timeout: 10000 });
}
async function connect(page) {
  await click(page, button("Connect wallet"));
  await waitText(page, "Connected");
}
async function setInput(page, selector, value) {
  const el = await page.waitForSelector(selector, { visible: true });
  await el.click({ clickCount: 3 });
  await el.press("Backspace");
  await el.type(value);
}

let step = "";
const pages = [];
try {
  const org = await walletPage("organizer", ORG);
  const m1 = await walletPage("member1", M1);
  const m2 = await walletPage("member2", M2);
  const m3 = await walletPage("member3", M3);

  // 1. Organizer creates the group with the wizard.
  await org.goto(`${APP}/app/create`, { waitUntil: "networkidle0" });
  await connect(org);
  await setInput(org, "input[placeholder^='e.g.']", "E2E Circle");
  await click(org, button("Continue"));
  await setInput(org, "input[type=number]", "3");
  await click(org, button("Continue"));
  for (const [label, v] of [["Contribution window", "10"], ["Grace period", "5"], ["Commit window (sealed bids)", "5"], ["Reveal window", "5"]]) {
    await setInput(org, `input[aria-label="${label} amount"]`, v);
    await org.select(`select[aria-label="${label} unit"]`, "minutes");
  }
  await click(org, button("Continue"));
  await waitText(org, "Example round");
  await org.screenshot({ path: `${OUT}/round-1-wizard-review.png`, fullPage: true });
  await click(org, button("Approve bond & deploy"));
  await confirmTx(org, "Deploy");
  const created = await org.waitForSelector("[data-testid=created-address]");
  const GROUP = (await created.evaluate((e) => e.textContent)).trim();
  check("wizard deploys a group", /^0x[0-9a-fA-F]{40}$/.test(GROUP), GROUP);
  const groupUrl = `${APP}/app/groups/${GROUP}`;

  // 2. Members join. Member 1 uses the Explore "Join" link (?action=join), member 3 uses the faucet first.
  for (const m of [m1, m2]) {
    await m.goto(`${groupUrl}?action=join`, { waitUntil: "networkidle0" });
    await connect(m);
    await confirmTx(m, "Join");
  }
  await m3.goto(groupUrl, { waitUntil: "networkidle0" });
  await connect(m3);
  if ((await token.balanceOf(M3)) === 0n) {
    await click(m3, button("Get test mUSDC"));
    await confirmTx(m3, "Get mUSDC");
    check("faucet gives a fresh wallet 10,000 mUSDC", (await token.balanceOf(M3)) === U(10_000));
  }
  await click(m3, button("Join group"));
  await confirmTx(m3, "Join");
  const g = new Contract(GROUP, groupAbi, provider);
  check("three members joined", (await g.getMembers()).length === 3);

  // 3. Organizer starts.
  await org.goto(groupUrl, { waitUntil: "networkidle0" });
  await click(org, button("Start cycle"));
  await confirmTx(org, "Start");
  check("cycle started", Number(await g.currentRound()) === 1);

  // 4. Members 1 and 2 pay on time.
  for (const m of [m1, m2]) {
    await m.reload({ waitUntil: "networkidle0" });
    await click(m, button("Pay contribution"));
    await confirmTx(m, "Pay");
  }

  // 5. Member 3 pays late, in the grace period.
  await travel(10 * 60 + 1);
  await m3.reload({ waitUntil: "networkidle0" });
  await click(m3, button("Pay late"));
  await waitText(m3, "Late penalty");
  const reviewText = await textOf(m3);
  check("late payment shows the penalty and 105 mUSDC", reviewText.includes("105.00 mUSDC"));
  await confirmTx(m3, "Pay");

  // 6. Commit phase: member 1 bids 20, member 2 bids 10.
  await travel(5 * 60);
  for (const [m, bid] of [[m1, "20"], [m2, "10"]]) {
    await m.goto(`${groupUrl}/auction`, { waitUntil: "networkidle0" });
    await setInput(m, "input[placeholder='0.00']", bid);
    await click(m, button("Seal bid & download reveal key"));
    await waitText(m, "Commitment, computed on your device");
    await click(m, button("Submit commitment"));
    await confirmTx(m, "Submit");
    await waitText(m, "Your bid is sealed");
  }
  await m1.screenshot({ path: `${OUT}/round-2-commit.png`, fullPage: true });
  const files2 = fs.readdirSync(m2.downloadDir);
  check("reveal key files downloaded", fs.readdirSync(m1.downloadDir).length === 1 && files2.length === 1, files2[0]);
  const c1 = await g.getCommit(1, M1);
  check("only a hash is on-chain before reveal", c1.revealed === false && c1.discount === 0n);

  // 7. Reveal: member 1 from this browser's saved key; member 2 from the uploaded file only.
  await travel(5 * 60);
  await m1.reload({ waitUntil: "networkidle0" });
  await waitText(m1, "Filled in from the reveal key saved on this device");
  await waitText(m1, "Matches your on-chain commitment");
  await click(m1, button("Reveal bid"));
  await confirmTx(m1, "Reveal");

  await m2.evaluate(() => Object.keys(localStorage).filter((k) => k.startsWith("chitchain:reveal:")).forEach((k) => localStorage.removeItem(k)));
  await m2.reload({ waitUntil: "networkidle0" });
  const upload = await m2.waitForSelector("[data-testid=reveal-key-upload]");
  await upload.uploadFile(path.join(m2.downloadDir, files2[0]));
  await waitText(m2, "Matches your on-chain commitment");
  await click(m2, button("Reveal bid"));
  await confirmTx(m2, "Reveal");

  // 8. Settlement by member 3 (who didn't bid); member 1 watches the auction room.
  await travel(5 * 60);
  await m1.reload({ waitUntil: "networkidle0" });
  await m3.goto(`${groupUrl}/auction`, { waitUntil: "networkidle0" });
  await click(m3, button("Settle round 1"));
  // The settler is watching the room too, so the winner announcement opens right after.
  await confirmTx(m3, "Settle", { waitClose: false });
  await waitText(m3, "Round 1 settled");
  check("settler sees the result announcement", true);
  await waitText(m1, "You won this round", 30000);
  check("winner sees the announcement live", true);
  await m1.screenshot({ path: `${OUT}/round-3-winner.png` });
  const winnerText = await textOf(m1);
  check("breakdown shows 280 gross and 224 claimable", winnerText.includes("280.00") && winnerText.includes("224.00"));
  await click(m1, dialogButton("Continue"));

  // 9. Winner withdraws.
  await m1.goto(groupUrl, { waitUntil: "networkidle0" });
  const before = await token.balanceOf(M1);
  await click(m1, button("Withdraw 224.00"));
  await confirmTx(m1, "Withdraw");
  const after = await token.balanceOf(M1);
  check("winner received 224 mUSDC", after - before === U(224), `${after - before}`);

  // 10. On-chain checks.
  const r = await g.getRound(1);
  check("round 1 winner is member 1 at discount 20", r.winner.toLowerCase() === M1.toLowerCase() && r.discount === U(20));
  check("commission 1, dividend 8 per member, retained 56", r.commission === U(1) && r.dividendPerMember === U(8) && r.retained === U(56));
  check("round 2 started", Number(await g.currentRound()) === 2);
  const bal = await token.balanceOf(GROUP);
  check("contract solvent", bal >= (await g.totalLiabilities()));
  await m1.screenshot({ path: `${OUT}/round-4-after.png`, fullPage: true });

  // 11. Rounds 2 and 3 (final) with no bids, settled from the group page's action bar.
  const ROUND = (10 + 5 + 5 + 5) * 60;
  for (const round of [2, 3]) {
    for (const m of [m1, m2, m3]) {
      await m.goto(groupUrl, { waitUntil: "networkidle0" });
      await click(m, button("Pay contribution"));
      await confirmTx(m, "Pay");
    }
    await travel(round === 3 ? 15 * 60 : ROUND);
    await org.goto(groupUrl, { waitUntil: "networkidle0" });
    await click(org, button(`Settle round ${round}`));
    await confirmTx(org, "Settle");
  }
  check("cycle completed after round 3", Number(await g.status()) === 2);
  const winners = await Promise.all([1, 2, 3].map(async (r) => (await g.getRound(r)).winner.toLowerCase()));
  check("each member won exactly once", new Set(winners).size === 3);

  // 12. Everyone makes the final claim and withdraws; the contract ends empty.
  for (const m of [m1, m2, m3]) {
    await m.goto(groupUrl, { waitUntil: "networkidle0" });
    await click(m, button("Make final claim"));
    await confirmTx(m, "Claim");
    await m.reload({ waitUntil: "networkidle0" });
    await click(m, button("Withdraw"));
    await confirmTx(m, "Withdraw");
  }
  await org.goto(groupUrl, { waitUntil: "networkidle0" });
  await click(org, button("Claim bond"));
  await confirmTx(org, "Claim");
  await org.reload({ waitUntil: "networkidle0" });
  await click(org, button("Withdraw"));
  await confirmTx(org, "Withdraw");
  await org.screenshot({ path: `${OUT}/round-5-completed.png`, fullPage: true });
  check("group holds 0 mUSDC after every claim and withdrawal", (await token.balanceOf(GROUP)) === 0n && (await g.totalLiabilities()) === 0n);
  check("no page errors", errors.length === 0, errors.slice(0, 3).join(" | "));
} catch (e) {
  console.error(e.stack?.split("\n").slice(0, 4).join("\n"));
  for (const p of pages) await p.screenshot({ path: `${OUT}/fail-${p.label}.png` }).catch(() => {});
  check("script ran to the end", false, e.message);
} finally {
  await browser.close();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);

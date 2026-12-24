// Phase 6 screens against the seeded demo group (after dev-scenario.ts):
// settles round 1 so the group has a default and a no-reveal penalty, then
// checks Overview, Transactions, Payouts and Collateral and takes screenshots.
//
//   (local node + deploy + seed + dev-scenario + export + vite preview, as in e2e-smoke)
//   node scripts/e2e-pages.mjs
import fs from "node:fs";
import puppeteer from "puppeteer-core";
import { Contract, JsonRpcProvider } from "ethers";

const APP = process.env.APP_URL ?? "http://localhost:4173";
const RPC = process.env.RPC_URL ?? "http://127.0.0.1:8545";
const OUT = "e2e-shots";
const dep = JSON.parse(fs.readFileSync("src/config/deployments.local.json", "utf8"))["31337"];
const abi = JSON.parse(fs.readFileSync("src/config/abis/ChitGroup.json", "utf8"));
const provider = new JsonRpcProvider(RPC);
const accounts = await provider.send("eth_accounts", []);
const MEMBER1 = accounts[2];
const MEMBER3 = accounts[4]; // never paid round 1 -> defaults

const results = [];
const check = (name, ok, detail = "") => {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

// Finish round 1 of the demo group: member 1 committed but can't reveal (its salt was random), member 3 never paid.
const g = new Contract(dep.demoGroup.address, abi, await provider.getSigner(accounts[0]));
const st = await g.getState();
const now = (await provider.getBlock("latest")).timestamp;
if (Number(st.currentRound) === 1) {
  await provider.send("evm_increaseTime", [Math.max(0, Number(st.revealEnd) - now) + 1]);
  await provider.send("evm_mine", []);
  await (await g.settleRound()).wait();
}

function injectWallet(account, rpc) {
  sessionStorage.setItem("mock:auth", "1");
  let id = 0;
  window.ethereum = {
    on() {},
    removeListener() {},
    async request({ method, params }) {
      if (method === "eth_requestAccounts" || method === "eth_accounts") return [account];
      if (method === "eth_chainId") return "0x7a69";
      const r = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) });
      const j = await r.json();
      if (j.error) throw Object.assign(new Error(j.error.message), j.error);
      return j.result;
    },
  };
}

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const errors = [];
const open = async (account, width = 1440) => {
  const ctx = await browser.createBrowserContext();
  const p = await ctx.newPage();
  await p.setViewport({ width, height: 900 });
  if (account) await p.evaluateOnNewDocument(injectWallet, account, RPC);
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  return p;
};
const has = (p, t, timeout = 20000) => p.waitForFunction((x) => document.body.innerText.includes(x), { timeout }, t).then(() => true, () => false);
const tab = async (p, label) => (await p.waitForSelector(`xpath/.//button[@role='tab' and contains(., '${label}')]`)).click();

try {
  const visitor = await open(null);
  await visitor.goto(`${APP}/`, { waitUntil: "networkidle0" });
  check("landing: hero headline", await has(visitor, "Without Blind Trust."));
  check("landing: comparison table", await has(visitor, "Traditional chit funds vs ChitChain"));
  // Scroll through so every scroll-reveal section renders before the screenshot.
  await visitor.evaluate(async () => {
    for (let y = 0; y < document.body.scrollHeight; y += 500) {
      window.scrollTo(0, y);
      await new Promise((r) => setTimeout(r, 120));
    }
    window.scrollTo(0, 0);
  });
  await visitor.screenshot({ path: `${OUT}/p6-landing.png`, fullPage: true });

  await visitor.goto(`${APP}/app`, { waitUntil: "networkidle0" });
  check("overview (visitor): platform stats and live activity", (await has(visitor, "Pots this round")) && (await has(visitor, "Live blockchain activity")));

  const m1 = await open(MEMBER1);
  await m1.goto(`${APP}/app`, { waitUntil: "networkidle0" });
  check("overview: four stat cards", (await has(m1, "Total Contributed")) && (await has(m1, "Payouts Received")) && (await has(m1, "Dividends Earned")) && (await has(m1, "Locked Collateral")));
  check("overview: your groups with health", await has(m1, "Demo Circle"));
  check("overview: health shows the default", await has(m1, "Defaults"));
  check("overview: upcoming deadline", await has(m1, "Contribution due"));
  await new Promise((r) => setTimeout(r, 1200));
  await m1.screenshot({ path: `${OUT}/p6-overview.png`, fullPage: true });

  await m1.goto(`${APP}/app/transactions`, { waitUntil: "networkidle0" });
  check("transactions: rows with tx hashes", (await has(m1, "Paid contribution")) && (await has(m1, "Collateral seized for missed dues")));
  const pen = await m1.waitForSelector("xpath/.//button[normalize-space(.)='Penalties']");
  await pen.click();
  check("transactions: Penalties filter", (await has(m1, "Penalty: bid not revealed")) && !(await m1.evaluate(() => document.body.innerText.includes("Paid contribution"))));
  await m1.screenshot({ path: `${OUT}/p6-transactions.png`, fullPage: true });

  const m3 = await open(MEMBER3);
  await m3.goto(`${APP}/app/groups/${dep.demoGroup.address}?tab=collateral`, { waitUntil: "networkidle0" });
  check("collateral: defaulted member sees their status", await has(m3, "Defaulted"));
  check("collateral: dues and penalties shown separately", (await has(m3, "Seized for missed dues")) && (await has(m3, "Seized for penalties")));
  check("collateral: deduction history", (await has(m3, "Missed dues")) && (await has(m3, "No-reveal penalty")));
  check("collateral: payment timeline", await has(m3, "Payment timeline"));
  await m3.screenshot({ path: `${OUT}/p6-collateral.png`, fullPage: true });

  await tab(m3, "Payouts");
  check("payouts: pot breakdown chart", await has(m3, "Where every unit of each pot went"));
  check("payouts: legend", (await has(m3, "Winner: claimable now")) && (await has(m3, "Organizer commission")));
  await new Promise((r) => setTimeout(r, 800));
  await m3.screenshot({ path: `${OUT}/p6-payouts.png`, fullPage: true });

  // Collateral numbers vs the contract: member 3 owed 100 dues + 5 late penalty; collateral was 100.
  const view = await g.getMember(MEMBER3);
  check("collateral on-chain: member 3 collateral 0, debt 5", view.collateral === 0n && view.debt === 5_000_000n, `${view.collateral} / ${view.debt}`);

  const mob = await open(MEMBER1, 360);
  for (const path of ["/", "/app", "/app/transactions", `/app/groups/${dep.demoGroup.address}?tab=collateral`, `/app/groups/${dep.demoGroup.address}?tab=payouts`]) {
    await mob.goto(`${APP}${path}`, { waitUntil: "networkidle0" });
    const o = await mob.evaluate(() => {
      const inScroller = (el) => {
        for (let q = el.parentElement; q; q = q.parentElement) if (["auto", "scroll", "hidden"].includes(getComputedStyle(q).overflowX)) return true;
        return false;
      };
      let max = 0;
      for (const el of document.querySelectorAll("body *")) {
        if (inScroller(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.width && r.right > max) max = r.right;
      }
      return Math.round(max - window.innerWidth);
    });
    check(`mobile 360px ${path}: no overflow`, o <= 1, `${o}px`);
  }
  await mob.goto(`${APP}/app`, { waitUntil: "networkidle0" });
  await mob.screenshot({ path: `${OUT}/p6-mobile-overview.png`, fullPage: true });
  check("no console errors", errors.length === 0, errors.slice(0, 3).join(" | "));
} catch (e) {
  console.error(e);
  check("script ran to the end", false, e.message);
} finally {
  await browser.close();
}
console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);

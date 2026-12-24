// Browser smoke test against a local Hardhat node and `vite preview`.
//
//   VITE_CHAIN_ID=31337 npm run build && npx vite preview --port 4173 &
//   CHROME=/usr/bin/google-chrome node scripts/e2e-smoke.mjs
//
// Injects a minimal EIP-1193 wallet that forwards to the Hardhat node (whose
// accounts are unlocked), starting on the wrong chain so the switch flow is
// exercised. Screenshots go to ./e2e-shots.
import fs from "node:fs";
import puppeteer from "puppeteer-core";

const APP = process.env.APP_URL ?? "http://localhost:4173";
const RPC = process.env.RPC_URL ?? "http://127.0.0.1:8545";
const ACCOUNT = process.env.ACCOUNT ?? "0x3C44CdDdB6a900fa2b585dd299e03d12FA4293BC"; // Hardhat #2 = demo member 1
const OUT = "e2e-shots";
fs.mkdirSync(OUT, { recursive: true });

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

function injectWallet(account, rpc, startChain) {
  // Persist approval and chain across reloads, like a real wallet.
  const store = { get: (k) => sessionStorage.getItem(`mock:${k}`), set: (k, v) => sessionStorage.setItem(`mock:${k}`, v) };
  let chainId = store.get("chain") ?? startChain;
  const listeners = {};
  const emit = (ev, v) => (listeners[ev] || []).forEach((f) => f(v));
  let id = 0;
  let authorized = store.get("auth") === "1"; // eth_accounts is empty until the site is approved
  window.ethereum = {
    isMetaMask: true,
    on: (ev, f) => ((listeners[ev] ||= []).push(f)),
    removeListener: (ev, f) => (listeners[ev] = (listeners[ev] || []).filter((x) => x !== f)),
    async request({ method, params }) {
      if (method === "eth_requestAccounts") {
        authorized = true;
        store.set("auth", "1");
        setTimeout(() => emit("accountsChanged", [account]), 10);
        return [account];
      }
      if (method === "eth_accounts") return authorized ? [account] : [];
      if (method === "eth_chainId") return chainId;
      if (method === "wallet_switchEthereumChain") {
        if (params[0].chainId !== "0x7a69") throw Object.assign(new Error("Unrecognized chain"), { code: 4902 });
        chainId = "0x7a69";
        store.set("chain", chainId);
        setTimeout(() => emit("chainChanged", chainId), 10);
        return null;
      }
      if (method === "wallet_addEthereumChain") return null;
      const res = await fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) });
      const json = await res.json();
      if (json.error) throw Object.assign(new Error(json.error.message), json.error);
      return json.result;
    },
  };
}

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const consoleErrors = [];
const watch = (page, tag) => {
  page.on("console", (m) => m.type() === "error" && consoleErrors.push(`[${tag}] ${m.text()}`));
  page.on("pageerror", (e) => consoleErrors.push(`[${tag}] ${e.message}`));
};
const hasText = (page, text, timeout = 15000) =>
  page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, text).then(
    () => true,
    () => false,
  );

try {
  // 1. Read-only, no wallet installed
  const ro = await browser.newPage();
  watch(ro, "read-only");
  await ro.setViewport({ width: 1440, height: 900 });
  await ro.goto(`${APP}/app/explore`, { waitUntil: "networkidle0" });
  check("read-only: lists the seeded demo group", await hasText(ro, "Demo Circle"));
  check("read-only: lists the recruiting group", await hasText(ro, "Weekend Savers"));
  check("read-only: shows 'No wallet detected'", await hasText(ro, "No wallet detected"));
  await ro.screenshot({ path: `${OUT}/1-explore-readonly.png` });

  // 2. Wallet on the wrong chain -> connect -> banner -> switch
  const pg = await browser.newPage();
  watch(pg, "wallet");
  await pg.setViewport({ width: 1440, height: 900 });
  await pg.evaluateOnNewDocument(injectWallet, ACCOUNT, RPC, "0x1");
  await pg.goto(`${APP}/app/explore`, { waitUntil: "networkidle0" });
  const connect = await pg.waitForSelector("xpath/.//button[contains(., 'Connect wallet')]");
  await connect.click();
  check("wallet: wrong-network banner appears", await hasText(pg, "wrong network"));
  await pg.screenshot({ path: `${OUT}/2-wrong-network.png` });
  const sw = await pg.waitForSelector("xpath/.//button[contains(., 'Switch to Hardhat Local')]");
  await sw.click();
  const bannerGone = await pg
    .waitForFunction(() => !document.body.innerText.includes("wrong network"), { timeout: 8000 })
    .then(() => true, () => false);
  check("wallet: switching network clears the banner", bannerGone);
  check("wallet: shows the connected network badge", await hasText(pg, "Hardhat Local"));

  // 3. Group details: header, account summary, sealed bids, members, history
  const local = JSON.parse(fs.readFileSync("src/config/deployments.local.json", "utf8"));
  const groupAddr = `/app/groups/${local["31337"].demoGroup.address}`;
  await pg.goto(`${APP}${groupAddr}`, { waitUntil: "networkidle0" });
  check("group: header loads", await hasText(pg, "Demo Circle"));
  check("group: shows you as Member #1", await hasText(pg, "Member #1"));
  // Mine a block so "latest" carries the current time (an idle Hardhat chain doesn't), then reload.
  await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "evm_mine", params: [] }) });
  await pg.reload({ waitUntil: "networkidle0" });
  const LABELS = ["Recruiting", "Contribution", "Grace period", "Commit bids", "Reveal bids", "Ready to settle", "Completed", "Cancelled"];
  const phaseRes = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_call", params: [{ to: local["31337"].demoGroup.address, data: "0x055ad42e" }, "latest"] }),
  }).then((r) => r.json());
  const onChainPhase = LABELS[Number(BigInt(phaseRes.result))];
  check("group: phase label matches the contract's currentPhase()", await hasText(pg, onChainPhase), onChainPhase);
  check("group: sealed bid listed without amount", await hasText(pg, "Sealed"));
  await pg.screenshot({ path: `${OUT}/3-group-overview.png`, fullPage: true });

  const tab = async (label) => {
    const t = await pg.waitForSelector(`xpath/.//button[@role='tab' and contains(., '${label}')]`);
    await t.click();
  };
  await tab("Members");
  check("group: members tab shows this round's payment status", await pg.waitForFunction(() => { const t = document.body.innerText.toLowerCase(); return t.includes("this round") && (t.includes("unpaid") || t.includes("paid")); }, { timeout: 15000 }).then(() => true, () => false));
  await tab("Transactions");
  check("group: event indexer shows contributions and the commit", (await hasText(pg, "Paid contribution")) && (await hasText(pg, "Committed a sealed bid")));
  await pg.screenshot({ path: `${OUT}/4-group-transactions.png`, fullPage: true });
  await tab("Rules");
  check("group: rules panel lists organizer limits", await hasText(pg, "Pick or override a winner"));

  // 4. My Groups
  await pg.goto(`${APP}/app/my-groups`, { waitUntil: "networkidle0" });
  check("my groups: member section lists the demo group", await hasText(pg, "Demo Circle"));

  // 5. Mobile layout, on every main screen
  const mob = await browser.newPage();
  watch(mob, "mobile");
  await mob.setViewport({ width: 360, height: 780, isMobile: true, hasTouch: true });
  for (const p of ["/", "/app/create", "/app/auctions", `${groupAddr}/auction`, "/app/my-groups"]) {
    await mob.goto(`${APP}${p}`, { waitUntil: "networkidle0" });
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
    check(`mobile 360px ${p}: no overflow`, o <= 1, `${o}px`);
  }
  await mob.screenshot({ path: `${OUT}/7-mobile-my-groups.png` });
  await mob.goto(`${APP}${groupAddr}`, { waitUntil: "networkidle0" });
  // Widest element that isn't inside a horizontal scroller (timeline, tabs, tables).
  const overflow = await mob.evaluate(() => {
    const inScroller = (el) => {
      for (let p = el.parentElement; p; p = p.parentElement) {
        const ox = getComputedStyle(p).overflowX;
        if (ox === "auto" || ox === "scroll" || ox === "hidden") return true;
      }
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
  check("mobile 360px: no horizontal page overflow", overflow <= 1, `overflow ${overflow}px`);
  await mob.screenshot({ path: `${OUT}/5-mobile-group.png`, fullPage: true });
  await mob.goto(`${APP}/app/explore`, { waitUntil: "networkidle0" });
  await mob.screenshot({ path: `${OUT}/6-mobile-explore.png` });

  check("no console errors", consoleErrors.length === 0, consoleErrors.slice(0, 5).join(" | "));
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);

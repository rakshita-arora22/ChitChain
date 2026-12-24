// Demo mode and the Phase 7 screens. Needs only `vite preview` (no chain).
//   node scripts/e2e-demo.mjs
import puppeteer from "puppeteer-core";

const APP = process.env.APP_URL ?? "http://localhost:4173";
const OUT = "e2e-shots";
const results = [];
const check = (name, ok, detail = "") => {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
};

const browser = await puppeteer.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", headless: true, args: ["--no-sandbox"] });
const errors = [];
const rpcCalls = [];
const page = await browser.newPage();
await page.setViewport({ width: 1440, height: 900 });
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
page.on("request", (r) => r.method() === "POST" && rpcCalls.push(r.url()));
const has = (t, timeout = 15000) => page.waitForFunction((x) => document.body.innerText.includes(x), { timeout }, t).then(() => true, () => false);
const click = async (xpath) => (await page.waitForSelector(`xpath/${xpath}`, { visible: true })).click();
const go = (path) => page.goto(`${APP}${path}`, { waitUntil: "networkidle0" });

try {
  await go("/app?demo=1");
  check("demo: permanent banner", await has("Demo data — not on-chain"));
  check("demo: dashboard has data for 'you'", (await has("Total Contributed")) && (await has("Bengaluru Tech Circle")));
  check("demo: deadlines show", await has("Commit your bid"));
  await page.screenshot({ path: `${OUT}/p7-demo-overview.png`, fullPage: true });

  await go("/app/explore");
  check("demo: explore lists all sample groups", (await has("Startup Founders Pool")) && (await has("Campus Hostel Savers")));
  check("demo: banner persists across pages", await has("Demo data — not on-chain"));

  await go("/app/auctions");
  await click(".//a[contains(., 'Enter auction room')]");
  await has("Place a sealed bid");
  await new Promise((r) => setTimeout(r, 600)); // let the phase panel's enter animation finish
  await (await page.waitForSelector("input[placeholder='0.00']")).type("120");
  await click(".//button[contains(., 'Seal bid & download reveal key')]");
  await click(".//button[contains(., 'Submit commitment')]");
  check("demo: transactions are refused with a clear message", await has("Demo mode is read-only"));
  await page.screenshot({ path: `${OUT}/p7-demo-auction.png` });

  await go("/app/notifications");
  check("notifications: live items and history", (await has("Needs attention")) && (await has("Commit phase open")) && (await has("You won round 1")));
  const before = await page.evaluate(() => document.querySelectorAll("nav [aria-label$='unread']").length);
  await click(".//button[contains(., 'Mark all as read')]");
  const after = await page.waitForFunction(() => document.querySelectorAll("nav [aria-label$='unread']").length === 0, { timeout: 5000 }).then(() => true, () => false);
  check("notifications: sidebar unread badge clears on mark-all-read", before > 0 && after);
  await page.screenshot({ path: `${OUT}/p7-notifications.png`, fullPage: true });

  await go("/app/analytics");
  check("analytics: KPIs", (await has("Total collection")) && (await has("Contribution completion")) && (await has("Outstanding dues")) && (await has("Defaulted members")));
  check("analytics: charts", (await has("Contributions over time")) && (await has("Payout distribution")) && (await has("Dividend distribution")) && (await has("Auction participation")));
  await new Promise((r) => setTimeout(r, 600));
  await page.screenshot({ path: `${OUT}/p7-analytics.png`, fullPage: true });
  await page.select("select[aria-label='Scope']", await page.evaluate(() => document.querySelector("select[aria-label='Scope'] option:nth-child(2)").value));
  check("analytics: single-group scope", await has("Round 1"));

  await go("/app/settings");
  await click(".//button[@role='switch' and @aria-label='Reduce motion']");
  check("settings: reduce motion sets the class", await page.evaluate(() => document.documentElement.classList.contains("reduce-motion")));
  check("settings: no RPC calls were made in demo mode (data never mixed)", rpcCalls.length === 0, `${rpcCalls.length} calls`);
  await page.screenshot({ path: `${OUT}/p7-settings.png`, fullPage: true });
  check("no console errors in demo mode", errors.length === 0, errors.slice(0, 3).join(" | "));
  await click(".//button[@role='switch' and @aria-label='Demo mode']");
  const off = await page
    .waitForFunction(() => document.readyState === "complete" && document.body.innerText.includes("Settings") && ![...document.querySelectorAll("[role=status]")].some((e) => e.textContent.includes("Demo data — not on-chain")), { timeout: 15000 })
    .then(() => true, () => false);
  check("settings: turning demo off reloads into live mode without the banner", off);
  check("live mode after exit: demo mode stays off", await page.evaluate(() => localStorage.getItem("chitchain:demo-mode") === null));
} catch (e) {
  console.error(e.message);
  await page.screenshot({ path: `${OUT}/p7-fail.png`, fullPage: true }).catch(() => {});
  check("script ran to the end", false, e.message);
} finally {
  await browser.close();
}
console.log(`\n${results.filter(Boolean).length}/${results.length} checks passed`);
process.exit(results.every(Boolean) ? 0 : 1);

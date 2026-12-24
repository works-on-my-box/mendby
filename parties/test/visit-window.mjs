// The contractor's booking window in a real browser, on a phone's screen: another site's page asks
// for a visit through the browser runtime, the window opens, and a finger books it.
//
//   node parties/test/visit-window.mjs [--browser chromium|firefox|webkit] [--shots DIR]
//
// Needs playwright-core and its browsers, found as scenario/run.mjs finds them. It is not part of
// npm test. Exits 1 when a check fails.
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildParties } from "../build.mjs";
import { addDays, todayIn } from "../lib/dates.js";
import { startSite } from "../serve.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const args = process.argv.slice(2);
const option = (flag, fallback) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : fallback);
const BROWSER = option("--browser", "chromium");
const SHOTS = option("--shots", null);
const ASKS = "http://127.0.0.1:18080"; // the page that asks: a site with the runtime, here Thriftwell's
const HASH = "0123456789abcdef".repeat(4);

const out = path.join(ROOT, "dist/test-window");
await buildParties({ out, callers: [ASKS], runtime: path.join(ROOT, "runtime") });
const asks = await startSite(path.join(out, "thriftwell"), { host: "127.0.0.1", port: 18080 });
const larkspur = await startSite(path.join(out, "larkspur"), { host: "127.0.0.1" });
if (SHOTS) await mkdir(SHOTS, { recursive: true });

const playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || "playwright-core");
const browser = await playwright[BROWSER].launch({ headless: true, ...(BROWSER === "chromium" ? { executablePath: process.env.CHROMIUM_PATH } : {}) });
console.log(`${BROWSER} ${browser.version()}`);
let failed = 0;
const check = (name, ok, seen) => {
  if (!ok) failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${ok ? "" : `: ${JSON.stringify(seen)}`}`);
};

const post = async (site, name, body) => (await fetch(`${site.origin}/api/${name}`,
  { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();

// Asks for one visit as the runtime does it: the shared actions are read in a hidden frame, and the
// booking runs in the contractor's own window. inWindow(popup): what the visitor does there.
async function askVisit(visit, inWindow) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, ...(BROWSER === "firefox" ? {} : { isMobile: true }) });
  try {
    const page = await context.newPage();
    await page.goto(`${ASKS}/404.html`);
    const opened = context.waitForEvent("page", { timeout: 20_000 }).then(async (popup) => {
      try {
        await popup.waitForSelector(".visit-window form", { timeout: 20_000 });
        return await inWindow(popup);
      } catch (error) {
        await popup.close(); // the page that asked waits for its window
        return { error: error.message.split("\n")[0] };
      }
    });
    const receipt = await page.evaluate(async ({ base, args }) => {
      const { ActionRegistry } = await import("/runtime/actions.js");
      const { registerRemoteActions, setActionWindowPrompt } = await import("/runtime/action-transport.js");
      setActionWindowPrompt(async ({ url }) => window.open(url, "_blank")); // a phone gives it the whole screen
      const registry = new ActionRegistry();
      const scope = { base, network: "larkspur_repairs" };
      await registerRemoteActions(registry, scope, { brand: "Larkspur", actions: { version: 1, bridge: "./bridge/action-bridge.html" } });
      const entry = [...registry.entries.values()].find((e) => e.name === "book_visit");
      return (await registry.execute([{ entry, args }], async () => true, "visit"))[0];
    }, { base: larkspur.origin, args: visit });
    return { receipt, seen: await opened };
  } finally {
    await context.close();
  }
}

// What the window looks like to somebody who holds the phone.
const look = (popup) => popup.evaluate(() => ({
  layout: document.documentElement.clientWidth, over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  scale: Number(visualViewport.scale.toFixed(2)),
}));

try {
  const offer = await post(larkspur, "offer", { trade: "plaster_paint", borough: "BRONX", correctBy: addDays(todayIn(), 20) });
  const visit = { offerId: offer.offerId, window: offer.windows[0], receiptSha256: HASH };
  let seen;
  const booked = await askVisit(visit, async (popup) => {
    seen = await look(popup);
    if (SHOTS) await popup.screenshot({ path: path.join(SHOTS, `window-${BROWSER}.png`), fullPage: true });
    await popup.fill("input[name=contactName]", "Sample Owner");
    await popup.locator("button[type=submit]").tap({ timeout: 10_000 });
  });
  check("the window is laid out for the phone's own width, and nothing in it is wider", seen.layout === 390 && seen.over === 0 && seen.scale === 1, seen);
  check("a tap on Book this visit books it", booked.receipt.status === "succeeded" && /^LKB-[0-9A-F]{6}$/.test(booked.receipt.result?.reference ?? ""), booked);
} finally {
  await browser.close();
  await asks.close();
  await larkspur.close();
}
console.log(failed ? `${failed} failed` : "all passed");
process.exitCode = failed ? 1 : 0;

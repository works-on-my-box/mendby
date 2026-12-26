// The contractor's booking window in a real browser, on a phone's screen: another site's page asks
// for a visit through the browser runtime, the window opens, and a finger books it. And what a site that
// the contractor does not know can ask it.
//
//   node parties/test/visit-window.mjs [--browser chromium|firefox|webkit] [--shots DIR]
//
// Needs playwright-core and its browsers, found as scenario/run.mjs finds them. It is not part of
// npm test. Exits 1 when a check fails.
import { mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { madeBy } from "../../accord/signed.js";
import { buildParties } from "../build.mjs";
import { addDays, todayIn } from "../lib/dates.js";
import { signStatement } from "../lib/sign.js";
import { time, timeRange } from "../lib/when.js";
import { startSite } from "../serve.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const args = process.argv.slice(2);
const option = (flag, fallback) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : fallback);
const BROWSER = option("--browser", "chromium");
const SHOTS = option("--shots", null);
const ASKS = "http://127.0.0.1:18080";     // the page that asks: a site with the runtime, here Thriftwell's
const STRANGER = "http://localhost:18080"; // the same page at an address the contractor was not built with
const HASH = "0123456789abcdef".repeat(4);
const NO_PLACE = "The booking needs the address and the violation.";

const out = path.join(ROOT, "dist/test-window");
await buildParties({ out, callers: [ASKS], runtime: path.join(ROOT, "runtime") });
const asks = await startSite(path.join(out, "thriftwell"), { host: "127.0.0.1", port: 18080 });
const larkspur = await startSite(path.join(out, "larkspur"), { host: "127.0.0.1" });
const tamarack = await startSite(path.join(out, "tamarack"), { host: "127.0.0.1" });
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

// Asks the contractor's site for one action as the runtime does it: the shared actions are read in a
// hidden frame, a read runs in one too, and the booking runs in the contractor's own window.
// inWindow(popup): what the visitor does there. Gives { shared, result, private }: the actions the
// asking site was shown, what a model there reads of the answer, and what only the page's code gets.
// to: the contractor's site, Larkspur's unless told otherwise.
async function ask(name, args, { from = ASKS, to = larkspur, inWindow = null } = {}) {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, ...(BROWSER === "firefox" ? {} : { isMobile: true }) });
  try {
    const page = await context.newPage();
    await page.goto(`${from}/404.html`);
    let shown = false;
    context.on("page", async (popup) => {
      try {
        await popup.waitForSelector(".visit-window form", { timeout: 20_000 });
        shown = true;
        await inWindow?.(popup);
      } catch (error) {
        // The runtime closes the window when the answer is back; otherwise the page that asked waits for it.
        if (!popup.isClosed() && !/has been closed/.test(error.message)) {
          check(`the window: ${error.message.split("\n")[0]}`, false, null);
          await popup.close();
        }
      }
    });
    const answer = await page.evaluate(async ({ base, network, name, args }) => {
      const { ActionRegistry } = await import("/runtime/actions.js");
      const { registerRemoteActions, setActionWindowPrompt } = await import("/runtime/action-transport.js");
      setActionWindowPrompt(async ({ url }) => window.open(url, "_blank")); // a phone gives it the whole screen
      const registry = new ActionRegistry();
      const scope = { base, network };
      await registerRemoteActions(registry, scope, { brand: "Contractor", actions: { version: 1, bridge: "./bridge/action-bridge.html" } });
      const entries = [...registry.entries.values()];
      const entry = entries.find((e) => e.name === name);
      const receipt = entry && (await registry.execute([{ entry, args }], async () => true, "visit"))[0];
      return { shared: entries.map((e) => e.name), result: receipt?.result ?? receipt?.error ?? null, private: receipt?.slyData ?? null };
    }, { base: to.origin, network: to === larkspur ? "larkspur_repairs" : "tamarack_repairs", name, args });
    return { ...answer, shown };
  } finally {
    await context.close();
  }
}

// What the window shows to somebody who holds the phone: its rows by their labels, the smallest text on
// it, and whether anything is wider than the screen.
const look = (popup) => popup.evaluate(() => {
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  const sizes = [];
  while (texts.nextNode()) {
    const el = texts.currentNode.parentElement;
    if (texts.currentNode.textContent.trim() && el.checkVisibility()) sizes.push([parseFloat(getComputedStyle(el).fontSize), texts.currentNode.textContent.trim().slice(0, 30)]);
  }
  return {
    layout: document.documentElement.clientWidth, over: document.documentElement.scrollWidth - document.documentElement.clientWidth,
    scale: Number(visualViewport.scale.toFixed(2)), top: Math.round(scrollY), smallest: sizes.sort((a, b) => a[0] - b[0])[0],
    rows: Object.fromEntries([...document.querySelectorAll(".visit-window dt")].map((dt) => [dt.textContent, dt.nextElementSibling.textContent])),
    notes: [...document.querySelectorAll(".visit-window form .note")].map((p) => p.textContent),
  };
});
const readable = (seen) => seen.layout === 390 && seen.over === 0 && seen.scale === 1 && seen.smallest[0] >= 16;

try {
  const offer = await post(larkspur, "offer", { trade: "plaster_paint", borough: "BRONX", correctBy: addDays(todayIn(), 20) });
  const window = offer.windows[1];
  const text = "§ 27-2013 ADM CODE PAINT WITH LIGHT COLORED PAINT TO THE SATISFACTION OF THIS DEPARTMENT THE CEILING AND WALLS IN THE BATHROOM LOCATED AT APT 2E, 2nd STORY";
  const doorKey = JSON.parse(await readFile(path.join(out, "tenant-door/private/key.json"), "utf8"));
  const doorTo = ({ windows: [no, yes] }) => signStatement({ format: "accord-signed/1", party: "tenant-door", sample: true, day: todayIn(), terms: [{ kind: "access", answers: { [no]: "no", [yes]: "yes" }, maxHours: 4 }] }, doorKey);
  const door = await doorTo(offer);
  const apartment = { address: "691 Gerard Avenue, Bronx 10451", apartment: "2E", violation: "19371271", text, work: "plaster_paint" };
  const { apartment: _, ...hall } = { ...apartment, text: `${"SEE THE RULE AT HTTPS://WWW.NYC.GOV/".padEnd(140, "X")} `.padEnd(600, "REPAIR THE STAIR. ") };
  const visit = { offerId: offer.offerId, window, receiptSha256: HASH };
  const { keys } = await (await fetch(`${larkspur.origin}/.well-known/accord-party.json`)).json();

  // A visit inside an apartment, one to the common parts of a building, whose text is the longest there can be, and
  // two to places that the city writes in its apartment field with a word of its own.
  const YES = "Yes for this time and for a visit of up to 4 hours, signed by Door times (sample)";
  for (const [kind, place, given, where, whose] of [
    ["an apartment", apartment, { door }, "691 Gerard Avenue, Bronx 10451, apartment 2E", YES],
    ["common parts", hall, {}, "691 Gerard Avenue, Bronx 10451, common parts of the building", "No apartment door: the owner or the super lets us in"],
    ["a private house", { ...apartment, apartment: "PVT" }, { door }, "691 Gerard Avenue, Bronx 10451, private house", YES],
    ["a basement", { ...apartment, apartment: "BASEME" }, { door }, "691 Gerard Avenue, Bronx 10451, basement", YES],
  ]) {
    let seen;
    const booked = await ask("book_visit", { ...visit, place, ...given }, { inWindow: async (popup) => {
      seen = await look(popup);
      if (SHOTS) await popup.screenshot({ path: path.join(SHOTS, `window-${kind.replaceAll(" ", "-")}-${BROWSER}.png`), fullPage: true });
      await popup.fill("input[name=contactName]", "Sample Owner");
      await popup.locator("button[type=submit]").tap({ timeout: 10_000 });
    } });
    check(`${kind}: the window is laid out for the phone's own width, nothing in it is wider, no text is smaller than 16px`, readable(seen), seen);
    check(`${kind}: it opens at its top, where the visit is`, seen.top === 0, seen.top);
    const rows = { Contractor: "Larkspur Repairs", Work: "plaster and paint", "What to fix": place.text, Where: where, When: `${time(window, { year: true })} to ${window.endsWith("T09:00") ? "1\u00a0PM" : "5\u00a0PM"}. This one visit finishes the work.`, "Tenant's door": whose,
      Price: "$310", License: "SAMPLE-HIC-1001 (sample)", Receipt: "01234567…89abcdef" };
    check(`${kind}: it shows the visit, the place, what to fix and the tenant's door`, JSON.stringify(seen.rows) === JSON.stringify(rows), seen.rows);
    check(`${kind}: it says that nothing typed here and no address is stored`, seen.notes.join() === "Sample site: no real contractor gets this booking, and your details and the address are not stored.", seen.notes);
    check(`${kind}: a tap on Book this visit books it`, /^LKB-[0-9A-F]{6}$/.test(booked.result?.reference ?? ""), booked);
    const signed = booked.private?.signed;
    const statement = JSON.parse(signed?.statement ?? "null");
    check(`${kind}: the page's code gets the booking signed with the contractor's key, with the place in it`, signed && await madeBy(signed, keys.slice(0, 1))
      && statement.format === "accord-booked/1" && statement.receiptSha256 === HASH && statement.place.address === place.address && statement.place.apartment === (place.apartment ?? null), booked);
    check(`${kind}: what a model reads of the answer has no address and no signature`, !/Gerard|2E|statement/.test(JSON.stringify(booked.result)), booked.result);
  }

  // The first of two visits, Tamarack's for plaster: the window books this one and says when the work is finished.
  {
    const first = await post(tamarack, "offer", { trade: "plaster_paint", borough: "BRONX", correctBy: addDays(todayIn(), 20) });
    const at = first.windows[1];
    let when;
    const booked = await ask("book_visit", { offerId: first.offerId, window: at, receiptSha256: HASH, place: apartment, door: await doorTo(first) }, { to: tamarack, inWindow: async (popup) => {
      when = (await look(popup)).rows.When;
      if (SHOTS) await popup.screenshot({ path: path.join(SHOTS, `window-two-visits-${BROWSER}.png`), fullPage: true });
      await popup.fill("input[name=contactName]", "Sample Owner");
      await popup.locator("button[type=submit]").tap({ timeout: 10_000 });
    } });
    check("the first of two visits: the window says how long it takes and that the work is finished two days after it",
      when === `${timeRange(at, 2, { year: true })}. The work is finished 2 days after this visit.`, when);
    check("the first of two visits: a tap on Book this visit books it", /^TMB-[0-9A-F]{6}$/.test(booked.result?.reference ?? "") && booked.result.window === at, booked);
    // This contractor's action for an offer has names of its own; the answer is its server's.
    const own = await ask("price_job", { job: "plaster_paint", boro: "BRONX", finish_before: addDays(todayIn(), 20) }, { to: tamarack });
    check("a contractor with names of its own is asked by them, and answers what its server gives", own.shared.join() === "price_job,book_visit" && own.result?.line === first.line, own);
  }

  // A visit that cannot be booked: the reason comes back at once, and the visitor is asked nothing.
  for (const [kind, asked, reason] of [
    ["with no place, as an older site asks", visit, NO_PLACE],
    ["with no tenant's answer", { ...visit, place: apartment }, "This site books a visit inside an apartment only with the tenant's signed yes for that time. None came with this request."],
    ["at a time the tenant said no to", { ...visit, window: offer.windows[0], place: apartment, door }, `The tenant's page said no to ${offer.windows[0]}.`],
    ["at a time that is not in the offer", { ...visit, window: "2030-01-01T09:00", place: apartment, door }, "That window is not part of the offer."],
  ]) {
    const got = await ask("book_visit", asked);
    check(`${kind}: refused with the reason, before any form`, got.result?.ok === false && got.result.reason === reason && !got.shown, got);
  }

  // Another site may read an offer, as anybody can from the server, and is not shown the booking.
  const job = { trade: "plaster_paint", borough: "BRONX", correctBy: addDays(todayIn(), 20) };
  const stranger = await ask("get_offer", job, { from: STRANGER });
  check("a site the contractor does not know reads an offer", stranger.result?.offerId === offer.offerId, stranger);
  check("and is not offered the booking", stranger.shared.join() === "get_offer", stranger.shared);
  const known = await ask("get_offer", job);
  check("the site it knows is offered both", known.shared.join() === "get_offer,book_visit" && known.result?.offerId === offer.offerId, known);
} finally {
  await browser.close();
  await asks.close();
  await larkspur.close();
  await tamarack.close();
}
console.log(failed ? `${failed} failed` : "all passed");
process.exitCode = failed ? 1 : 0;

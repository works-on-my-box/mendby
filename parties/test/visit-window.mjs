// The contractor's booking window in a real browser: another site's page asks for a visit through the browser
// runtime, the window opens, and a finger books it on a phone's screen; on a computer, in a window of the size the
// runtime opens, the visit, the fields and the button are in sight with no scroll. And what a site that the contractor
// does not know can ask it.
//
//   node parties/test/visit-window.mjs [--browser chromium|firefox|webkit] [--shots DIR] [--out DIR]
//
// --out: where the sites are built, dist/test-window unless told otherwise; runs side by side need one each.
// Needs playwright-core and its browsers, found as scenario/run.mjs finds them. It is not part of
// npm test. Exits 1 when a check fails.
import { mkdir, readFile, writeFile } from "node:fs/promises";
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
// How the runtime opens the window on a computer.
const [POPUP, POPUP_WIDTH, POPUP_HEIGHT] = /popup,width=(\d+),height=(\d+)/.exec(await readFile(path.join(ROOT, "runtime/action-transport.js"), "utf8"));

const out = path.resolve(option("--out", path.join(ROOT, "dist/test-window")));
await buildParties({ out, callers: [ASKS], runtime: path.join(ROOT, "runtime") });
// No sample contractor offers work in two visits. A contractor may all the same: here Tamarack's plaster is finished two
// days after the first.
{
  const file = path.join(out, "tamarack/private/terms.json");
  const terms = JSON.parse(await readFile(file, "utf8"));
  Object.assign(terms.trades.walls_ceilings, { hours: 2, finishDays: 2 });
  await writeFile(file, JSON.stringify(terms));
}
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
// to: the contractor's site, Larkspur's unless told otherwise. onComputer: a computer's screen, not a phone's, and the window as
// the runtime opens it there. styles: fn(route), what comes of the window's request for its styles.
async function ask(name, args, { from = ASKS, to = larkspur, inWindow = null, onComputer = false, styles = null } = {}) {
  const context = await browser.newContext(onComputer ? { viewport: { width: 1366, height: 768 } }
    : { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, ...(BROWSER === "firefox" ? {} : { isMobile: true }) });
  try {
    if (styles) await context.route(`${to.origin}/styles.css`, styles);
    const page = await context.newPage();
    await page.goto(`${from}/404.html`);
    let shown = false;
    context.on("page", async (popup) => {
      try {
        if (onComputer) await popup.setViewportSize({ width: Number(POPUP_WIDTH), height: Number(POPUP_HEIGHT) });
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
    const answer = await page.evaluate(async ({ base, network, name, args, popup }) => {
      const { ActionRegistry } = await import("/runtime/actions.js");
      const { registerRemoteActions, setActionWindowPrompt } = await import("/runtime/action-transport.js");
      setActionWindowPrompt(async ({ url }) => window.open(url, "_blank", popup)); // a phone gives it the whole screen
      const registry = new ActionRegistry();
      const scope = { base, network };
      await registerRemoteActions(registry, scope, { brand: "Contractor", actions: { version: 1, bridge: "./bridge/action-bridge.html" } });
      const entries = [...registry.entries.values()];
      const entry = entries.find((e) => e.name === name);
      const receipt = entry && (await registry.execute([{ entry, args }], async () => true, "visit"))[0];
      return { shared: entries.map((e) => e.name), result: receipt?.result ?? receipt?.error ?? null, private: receipt?.slyData ?? null };
    }, { base: to.origin, network: to === larkspur ? "larkspur_repairs" : "tamarack_repairs", name, args, popup: onComputer ? POPUP : "" });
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
    name: document.querySelector("input[name=contactName]").value, phone: document.querySelector("input[name=phone]").value, overFields: document.querySelector(".visit-window .filled").getBoundingClientRect().bottom <= document.querySelector(".visit-window label").getBoundingClientRect().top,
    under: document.querySelector(".visit-window dl:last-of-type + .note")?.textContent,
    // Its rows, fields and buttons from top to bottom, as a finger, a keyboard and a screen reader meet them.
    down: [...document.querySelectorAll(".visit-window :is(dt, input, button)")].map((el) => [el.name || el.textContent, el.getBoundingClientRect().top]),
  };
});
const readable = (seen, width = 390) => seen.layout === width && seen.over === 0 && seen.scale === 1 && seen.smallest[0] >= 16;
// What is not whole in the window as it is scrolled now, or is covered: the two fields, the two buttons, the reason of a
// refusal, and the rows that the visitor decides by.
const outOfSight = (popup) => popup.evaluate(() => {
  const rows = ["Contractor", "When", "Price", "Where"].map((label) => [label, [...document.querySelectorAll(".visit-window dt")].find((dt) => dt.textContent === label)?.nextElementSibling]);
  const parts = [["Contact name", "input[name=contactName]"], ["Phone", "input[name=phone]"], ["Book this visit", "button[type=submit]"], ["Do not book", "button.cancel"]]
    .map(([name, selector]) => [name, document.querySelector(selector)]);
  const error = document.querySelector(".visit-window .error");
  return [...rows, ...parts, ...(error.hidden ? [] : [["the reason", error]])].flatMap(([name, el]) => {
    const { left, right, top, bottom } = el?.getBoundingClientRect() ?? {};
    const whole = el && left >= 0 && right <= innerWidth && top >= 0 && bottom <= innerHeight
      && [[left + 3, top + 3], [right - 3, bottom - 3]].every(([x, y]) => el.contains(document.elementFromPoint(x, y)));
    return whole ? [] : [`${name}: ${Math.round(top)} to ${Math.round(bottom)} of ${innerHeight}`];
  });
});

try {
  const offer = await post(larkspur, "offer", { trade: "plaster_paint", borough: "BRONX", correctBy: addDays(todayIn(), 20) });
  const window = offer.windows[1];
  const text = "§ 27-2013 ADM CODE PAINT WITH LIGHT COLORED PAINT TO THE SATISFACTION OF THIS DEPARTMENT THE CEILING AND WALLS IN THE BATHROOM LOCATED AT APT 2E, 2nd STORY";
  const doorKey = JSON.parse(await readFile(path.join(out, "tenant-door/private/key.json"), "utf8"));
  const doorTo = ({ windows: [no, yes] }) => signStatement({ format: "accord-signed/1", party: "tenant-door", sample: true, day: todayIn(), terms: [{ kind: "access", answers: { [no]: "no", [yes]: "yes" }, maxHours: 4 }] }, doorKey);
  const door = await doorTo(offer);
  const apartment = { address: "691 Gerard Avenue, Bronx 10451", apartment: "2E", violation: "19371271", text };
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
    let seen, away;
    const booked = await ask("book_visit", { ...visit, place, ...given }, { inWindow: async (popup) => {
      [seen, away] = [await look(popup), await outOfSight(popup)];
      if (SHOTS) await popup.screenshot({ path: path.join(SHOTS, `window-${kind.replaceAll(" ", "-")}-${BROWSER}.png`), fullPage: true });
      // Nothing is typed: the sample name and phone are there already.
      await popup.locator("button[type=submit]").tap({ timeout: 10_000 });
    } });
    check(`${kind}: the window is laid out for the phone's own width, nothing in it is wider, no text is smaller than 16px`, readable(seen), seen);
    check(`${kind}: it opens at its top, where the visit is`, seen.top === 0, seen.top);
    const rows = { Contractor: "Larkspur Repairs", When: `${time(window, { year: true })} to ${window.endsWith("T09:00") ? "1\u00a0PM" : "5\u00a0PM"}. By our offer, this one visit finishes our “Plaster and paint” work.`, Price: "$310", Where: where,
      Work: "“Plaster and paint” on our price list", "What to fix": place.text, "Tenant's door": whose, License: "SAMPLE-HIC-1001 (sample)", Receipt: "01234567…89abcdef" };
    check(`${kind}: it shows the visit, the place, what to fix and the tenant's door`, JSON.stringify(seen.rows) === JSON.stringify(rows), seen.rows);
    // However long the city's text is, the fields do not wait below it.
    const order = "Contractor, When, Price, Where, Work, contactName, phone, Book this visit, Do not book, What to fix, Tenant's door, License, Receipt";
    check(`${kind}: the fields and the buttons stand above the city's text`, seen.down.map(([name]) => name).join(", ") === order && seen.down.every(([, top], i) => !i || top >= seen.down[i - 1][1]), seen.down);
    check(`${kind}: the visit, its price, the place and both fields are in sight with no scroll`, !away.some((part) => !/^(Book this visit|Do not book):/.test(part)), away);
    check(`${kind}: over the fields that sample details are filled in, and under them that nothing typed here and no address is stored`, seen.notes.join("|") === "Sample details are filled in. Type your own if you like.|Sample site: no real contractor gets this booking, and your details and the address are not stored."
      && seen.name === "Sample Owner" && seen.phone === "555-0100" && seen.overFields, seen);
    check(`${kind}: it says that the same hour can be booked twice here`, seen.under === "A sample contractor keeps no calendar of bookings, so the same hour can be booked twice. A real contractor's site answers from its own calendar.", seen.under);
    check(`${kind}: a tap on Book this visit books it`, /^LKB-[0-9A-F]{6}$/.test(booked.result?.reference ?? ""), booked);
    const signed = booked.private?.signed;
    const statement = JSON.parse(signed?.statement ?? "null");
    check(`${kind}: the page's code gets the booking signed with the contractor's key, with the place in it`, signed && await madeBy(signed, keys.slice(0, 1))
      && statement.format === "accord-booked/1" && statement.receiptSha256 === HASH && statement.place.address === place.address && statement.place.apartment === (place.apartment ?? null), booked);
    check(`${kind}: what a model reads of the answer has no address and no signature`, !/Gerard|2E|statement/.test(JSON.stringify(booked.result)), booked.result);
  }

  // The first of two visits, Tamarack's for plaster: the window books this one and says that it does not book the second.
  {
    const order = "PAINT WITH LIGHT COLORED PAINT TO THE SATISFACTION OF THIS DEPARTMENT THE CEILING AND WALLS IN THE BATHROOM";
    const first = await post(tamarack, "offer", { trade: "walls_ceilings", borough: "BRONX", correctBy: addDays(todayIn(), 20), order });
    const at = first.windows[1];
    const visitOne = { offerId: first.offerId, window: at, receiptSha256: HASH, place: apartment, door: await doorTo(first) };
    let when, work;
    const booked = await ask("book_visit", visitOne, { to: tamarack, inWindow: async (popup) => {
      ({ When: when, Work: work } = (await look(popup)).rows);
      if (SHOTS) await popup.screenshot({ path: path.join(SHOTS, `window-two-visits-${BROWSER}.png`), fullPage: true });
      await popup.fill("input[name=contactName]", "Sample Owner");
      await popup.locator("button[type=submit]").tap({ timeout: 10_000 });
    } });
    check("the first of two visits: the window says how long it takes, when the second is and that it is not booked here",
      when === `${timeRange(at, 2, { year: true })}. First of two visits: the second, 2 days later, is not booked here.`, when);
    check("each contractor's window names the work as its own price list does", work === "“Walls and ceilings” on our price list", work);

    // On a computer: a violation's own text, the longest text there can be, and the longest words on the time; then a
    // server that refuses the booking, whose reason is by the button.
    const long = "§ 27-2005 ADM CODE REPAIR THE BROKEN OR DEFECTIVE PLASTERED SURFACES AND PAINT IN A UNIFORM COLOR AT CEILING IN THE 1st ROOM FROM EAST AT SOUTH LOCATED AT APT 4B, 4th STORY, 2nd APARTMENT FROM EAST AT SOUTH";
    for (const [kind, asked, to] of [["an apartment", { ...visit, place: { ...apartment, address: "921 ST MARKS AVENUE, Brooklyn 11213", apartment: "4B", text: long }, door }, larkspur],
      ["the longest text", { ...visit, place: hall }, larkspur], ["the first of two visits", { ...visitOne, place: { ...apartment, text: long } }, tamarack]]) {
      let seen, away, refused, below;
      const done = await ask("book_visit", asked, { to, onComputer: true, inWindow: async (popup) => {
        [seen, away] = [await look(popup), await outOfSight(popup)];
        if (SHOTS) await popup.screenshot({ path: path.join(SHOTS, `window-${POPUP_WIDTH}x${POPUP_HEIGHT}-${kind.replaceAll(" ", "-")}-${BROWSER}.png`) });
        await popup.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
        below = (await outOfSight(popup)).filter((part) => /^(Contact name|Phone|Book this visit|Do not book):/.test(part));
        await popup.evaluate(() => scrollTo(0, 0));
        await popup.fill("input[name=contactName]", "Sample Owner");
        await popup.route("**/api/book", (route) => route.fulfill({ contentType: "application/json",
          body: JSON.stringify({ ok: false, reason: "This site has no such offer now. If it was made earlier, the price or the free times have changed since: ask for a new offer." }) }), { times: 1 });
        await popup.click("button[type=submit]");
        await popup.waitForSelector(".error:not([hidden])");
        refused = await outOfSight(popup);
        if (SHOTS) await popup.screenshot({ path: path.join(SHOTS, `window-${POPUP_WIDTH}x${POPUP_HEIGHT}-${kind.replaceAll(" ", "-")}-refused-${BROWSER}.png`) });
        await popup.click("button[type=submit]");
      } });
      const at = `${POPUP_WIDTH}×${POPUP_HEIGHT}, ${kind}`;
      check(`${at}: the contractor, the time, the price, the address, both fields and both buttons are in sight with no scroll`, away?.length === 0 && seen.top === 0, away);
      check(`${at}: nothing is wider than the window, no text is smaller than 16px`, readable(seen, Number(POPUP_WIDTH)), seen);
      check(`${at}: scrolled to the end of the visit, the fields and the buttons are still in sight`, below?.length === 0, below);
      check(`${at}: a refusal is read by the button, which is still in sight`, refused?.length === 0, refused);
      check(`${at}: a click on Book this visit books it`, /^(LK|TM)B-[0-9A-F]{6}$/.test(done.result?.reference ?? ""), done);
    }
    check("the first of two visits: a tap on Book this visit books it", /^TMB-[0-9A-F]{6}$/.test(booked.result?.reference ?? "") && booked.result.window === at, booked);
    // This contractor's action for an offer has names of its own; the answer is its server's.
    const plaster = { job: "walls_ceilings", boro: "BRONX", finish_before: addDays(todayIn(), 20) };
    const own = await ask("price_job", { ...plaster, order }, { to: tamarack });
    check("a contractor with names of its own is asked by them, and answers what its server gives, signed for the city's order", own.shared.join() === "price_job,book_visit" && own.result?.line === first.line
      && own.result.signed.statement === first.signed.statement && JSON.parse(own.result.signed.statement).about.order === order, own);
    const none = await ask("price_job", { ...plaster, job: "not_our_work", order }, { to: tamarack });
    check("a job on none of its lines: it declines, in its own word for that", none.result?.ok === false && none.result.declined === true && /^We do not do this kind of work\./.test(none.result.reason), none);
    const old = await ask("book_visit", { ...visitOne, place: { ...apartment, work: "plaster_paint" } }, { to: tamarack });
    check("the kind of work is not taken from the site that asks", old.result === "Unexpected arguments.place.work." && !old.shown, old);
  }

  // A slow network: the styles come two seconds after all the rest, or not at all.
  for (const [kind, styles] of [
    ["the styles come late", async (route) => { await new Promise((done) => { setTimeout(done, 2000); }); await route.continue(); }],
    ["the styles do not come", (route) => route.abort()],
    ["nothing comes of the styles", () => {}],
  ]) {
    let first;
    const from = Date.now();
    const done = await ask("book_visit", { ...visit, place: apartment, door }, { onComputer: true, styles, inWindow: async (popup) => {
      first = { after: Date.now() - from, away: await outOfSight(popup), dressed: await popup.evaluate(() => getComputedStyle(document.querySelector(".visit-window form")).borderTopStyle === "solid") };
      await popup.fill("input[name=contactName]", "Sample Owner");
      await popup.click("button[type=submit]");
    } });
    if (kind === "the styles come late") check(`${kind}: the visit is not shown bare first, both fields and the button are in sight from the start`, first?.dressed && first.away.length === 0, first);
    else check(`${kind}: the visit is shown all the same, in ${Math.round(first?.after / 1000)} s`, first?.after < 9000, first);
    check(`${kind}: a click on Book this visit books it`, /^LKB-[0-9A-F]{6}$/.test(done.result?.reference ?? ""), done);
  }

  // The window that a site opens in its visitor's press, before its assistant has asked for the visit: it says so, has nothing to press, and the visit comes
  // into it. Loaded again with the visit in it, it says that the visit is gone. The page of the hidden frame shows nothing.
  {
    const context = await browser.newContext({ viewport: { width: 1366, height: 768 } });
    const page = await context.newPage();
    await page.goto(`${ASKS}/404.html`);
    const opened = context.waitForEvent("page");
    await page.evaluate(({ url, popup }) => { window.there = window.open(url, "_blank", popup); }, { url: `${larkspur.origin}/bridge/action-bridge.html`, popup: POPUP });
    const popup = await opened;
    await popup.setViewportSize({ width: Number(POPUP_WIDTH), height: Number(POPUP_HEIGHT) });
    const words = () => popup.locator(".visit-window").innerText().then((text) => text.replace(/\s+/g, " ").trim());
    await popup.waitForSelector(".visit-window .asked");
    if (SHOTS) await popup.screenshot({ path: path.join(SHOTS, `window-waits-${BROWSER}.png`) });
    check("before the visit is there the window says so, and has nothing to press", (await words()) === "Confirm your visit The visit comes here in a moment. The site that opened this window is asking for it now."
      && !await popup.locator("button, input").count() && await popup.locator(".sample-band").count() === 1 && await popup.evaluate(() => document.activeElement.tagName) === "H1", await words());
    // The runtime is given the window that is there.
    const answer = page.evaluate(async ({ url, args }) => {
      const { ActionBridgeClient, setActionWindowPrompt } = await import("/runtime/action-transport.js");
      setActionWindowPrompt(async () => window.there);
      const client = new ActionBridgeClient(url, "Contractor");
      await client.connect(true);
      return client.request("execute", { name: "book_visit", args, requestId: "one", slyData: {} }).catch((error) => error.message);
    }, { url: `${larkspur.origin}/bridge/action-bridge.html`, args: { ...visit, place: apartment, door } });
    answer.catch(() => {});
    await popup.waitForSelector(".visit-window form");
    check("the visit comes into the same window, once, under one band", await popup.locator("main").count() === 1 && await popup.locator(".sample-band").count() === 1 && await popup.locator("h1").count() === 1 && context.pages().length === 2, null);
    await popup.reload();
    await popup.waitForSelector(".visit-window .asked");
    check("loaded again, it says that the visit is gone and where to go on", (await words()) === "Confirm your visit This window was loaded again, and the visit in it is gone. Close it: the site that opened it says what to press.", await words());
    // The site that asked does not close the window, as a page that a phone has put to sleep: after the answer it has the way back on it, with the
    // address of that site; where no script may close it, it says what to do. The same after Do not book.
    for (const [how, press, said] of [["booked", "button[type=submit]", /^Booked\. Your reference is LKB-[0-9A-F]{6}\. Back to 127\.0\.0\.1:18080 Receipt /], ["not booked", "button.cancel", /^Nothing was booked Back to 127\.0\.0\.1:18080$/]]) {
      const [left] = await Promise.all([context.waitForEvent("page"), page.evaluate(async ({ url, args, popup }) => {
        const { ActionBridgeClient, setActionWindowPrompt } = await import("/runtime/action-transport.js");
        setActionWindowPrompt(async () => window.open(url, "_blank", popup));
        const client = new ActionBridgeClient(url, "Contractor");
        client.connect(true).then(() => client.request("execute", { name: "book_visit", args, requestId: "two", slyData: {} })).catch(() => {});
      }, { url: `${larkspur.origin}/bridge/action-bridge.html`, args: { ...visit, place: apartment, door }, popup: POPUP })]);
      await left.setViewportSize({ width: 390, height: 664 });
      await left.locator(press).click();
      const back = left.locator("button.way-back");
      await back.waitFor({ timeout: 6000 });
      const now = (await left.locator(".visit-window").innerText()).replace(/\s+/g, " ").trim();
      const main = await back.evaluate((el) => { const { top, bottom, height, width } = el.getBoundingClientRect(); return { inSight: top >= 0 && bottom <= innerHeight, height, width, only: document.querySelectorAll("button").length === 1, focus: document.activeElement === el, colour: getComputedStyle(el).backgroundColor !== "rgb(255, 255, 255)" }; });
      if (SHOTS) await left.screenshot({ path: path.join(SHOTS, `window-back-${how.replace(" ", "-")}-${BROWSER}.png`) });
      check(`${how}, and still open: the way back is on it, the one button there is: ${now}`, said.test(now) && main.inSight && main.height >= 48 && main.only && main.focus && main.colour, { now, main });
      if (how === "booked") {
        await left.evaluate(() => { window.own = window.close; window.close = () => {}; });
        await back.click();
        await left.waitForSelector("p.way-back");
        check("a tab that no script may close says so", (await left.locator("p.way-back").innerText()) === "You can close this tab.", null);
        await left.close();
      } else {
        const gone = left.waitForEvent("close", { timeout: 5000 }).then(() => true, () => false);
        await back.click();
        check("its press closes the window", await gone, null);
      }
    }
    const frame = await page.evaluate(async (url) => {
      const el = Object.assign(document.createElement("iframe"), { src: url, sandbox: "allow-scripts allow-same-origin" });
      const ready = new Promise((done) => addEventListener("message", (ev) => { if (ev.source === el.contentWindow) done(); }));
      document.body.append(el);
      await ready;
      return true;
    }, `${larkspur.origin}/bridge/action-bridge.html`);
    check("in the hidden frame the page is empty, as before", frame && (await page.frames().find((f) => f.url().endsWith("action-bridge.html")).evaluate(() => document.body.innerHTML.trim())) === "", null);
    await context.close();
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

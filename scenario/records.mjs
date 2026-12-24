// What the page shows of a city record, in a browser: the owner's report, an order to vacate, the
// city's words about a status, the numbers of a building and what a missed date can cost. On the
// small invented copy of site/test/records.js, with the city's date of the owner's report and
// without it, looked at on the day it is written for. No model and no other site is asked.
//
//   node scenario/records.mjs --out DIR [--browser chromium|firefox|webkit] [--shots DIR]
//
// It builds the main site into DIR. Needs the same Playwright as run.mjs.
import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startSite } from "../parties/serve.mjs";
import { buildSite } from "../site/build.mjs";
import { smallCopy, TODAY } from "../site/test/records.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const option = (flag, fallback) => (process.argv.includes(flag) ? process.argv[process.argv.indexOf(flag) + 1] : fallback);
const OUT = path.resolve(option("--out", path.join(ROOT, "dist/records")));
const SHOTS = option("--shots", null);
const browserName = option("--browser", "chromium");

const write = async (dir, files) => {
  for (const [name, data] of Object.entries(files)) {
    await mkdir(path.dirname(path.join(dir, name)), { recursive: true });
    await writeFile(path.join(dir, name), JSON.stringify(data));
  }
};
await write(path.join(OUT, "small-copy"), smallCopy());
await buildSite({ out: path.join(OUT, "site"), copy: path.join(OUT, "small-copy"), runtime: path.join(ROOT, "runtime") });
// The earlier copy, taken with ?copy= as any copy on this computer.
await write(path.join(OUT, "site/public/copy-earlier"), smallCopy({ fields: false }));

const site = await startSite(path.join(OUT, "site"), { host: "127.0.0.1", port: 18080 });
const playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || "playwright-core");
const browser = await playwright[browserName].launch(browserName === "chromium" ? { executablePath: process.env.CHROMIUM_PATH } : {});
console.log(`${browserName} ${browser.version()}`);

const HOUSE = "https://hpdonline.nyc.gov/hpdonline/building/900001";
const T = "Not fixed? The tenant can challenge the owner's report by phone, e-mail or mail, as HPD's letter to the tenant (form CIV-14) says, or make a new complaint to 311.";

async function open({ address = "1 Sample St, Bronx", query = "", width = 1366 } = {}) {
  const context = await browser.newContext({ viewport: { width, height: 900 } });
  const page = await context.newPage();
  page.setDefaultTimeout(10_000);
  const wrong = [], foreign = [];
  page.on("pageerror", (error) => wrong.push(String(error)));
  page.on("console", (line) => { if (/Content.Security.Policy|Trusted ?(HTML|Type)|violates the following/i.test(line.text())) wrong.push(line.text()); });
  page.on("request", (r) => { if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== site.origin) foreign.push(r.url()); });
  await page.clock.setFixedTime(new Date(`${TODAY}T17:00:00Z`));
  await page.goto(`${site.origin}/?q=${encodeURIComponent(address)}${query}`);
  await page.waitForSelector("[data-violation]");
  return { page, wrong, foreign, close: () => context.close() };
}
// A card of the list as a visitor reads it, its folded part apart.
const card = (page, id) => page.locator(`[data-violation="${id}"]`).evaluate((li) => {
  const folded = li.querySelector(".v-city");
  return { title: li.querySelector(".v-title")?.textContent ?? null, record: li.querySelector(".v-record").textContent,
    lines: [...li.querySelectorAll(".v-said p")].map((p) => p.textContent), links: [...li.querySelectorAll(".v-said a")].map((a) => [a.textContent, a.href]),
    button: li.querySelector("button[data-plan]") !== null, reason: li.querySelector(".reason")?.textContent ?? null,
    city: [...(folded ?? li).querySelectorAll(folded ? "p" : ".v-text, dd.status")].map((p) => p.textContent), reading: li.querySelector(".v-licence")?.textContent ?? null,
    next: li.querySelector(".next-step")?.textContent ?? null };
});
const shot = async (page, name) => { if (SHOTS) { await mkdir(SHOTS, { recursive: true }); await page.screenshot({ path: path.join(SHOTS, `${browserName}-${name}.png`), fullPage: true }); } };

const cases = {
  "a reported violation: its number and dates, when the owner reported it, what the tenant can do, no button": async () => {
    const { page, close } = await open();
    const c = await card(page, 1001);
    assert.equal(c.record, "Violation 1001 · issued Nov 17 · status since Dec 15");
    assert.deepEqual(c.lines, ["The owner told the city on Nov 26 that this is corrected. The city plans to inspect again. No visit is suggested.", T]);
    assert.deepEqual(c.links, [["form CIV-14", "https://www.nyc.gov/assets/hpd/downloads/pdfs/services/certification-of-corrections-cy25.pdf"], ["311", "https://portal.311.nyc.gov/article/?kanumber=KA-01074"]]);
    assert.deepEqual([c.button, c.reason], [false, null]);
    assert.equal(c.reading, "Mendby's reading of the city's text: general repair. A contractor needs a DCWP home improvement license.");
    const closes = await card(page, 1007);
    assert.equal(closes.lines[2], "Unless the city inspects again, it closes the violation on the owner's word 70 days after that report: on or after Feb 4, 2027.");
    await close();
  },
  "reported, and the city found it still there: both said, the button stays": async () => {
    const { page, close } = await open();
    const c = await card(page, 1002);
    assert.deepEqual(c.lines, ["The owner told the city on Dec 2 that this is corrected. On Dec 8 the city inspected again and found it not corrected."]);
    assert.equal(c.button, true);
    await close();
  },
  "no report in the record, and past the date: until when the owner can report; the city's words folded": async () => {
    const { page, close } = await open();
    const c = await card(page, 1005);
    assert.deepEqual(c.lines, ["The date to correct has passed. The owner can still report the correction to the city until Dec 31."]);
    assert.equal(c.button, true);
    assert.deepEqual(c.city.slice(1), ["Status: NOV SENT OUT",
      'What the city means by this status: “The Notice of Violation was sent to the registered owner or "Owner of the Premises".” (HPD, Violation Status glossary)',
      "The city's record shows no report from the owner that this is corrected."]);
    assert.equal(await page.locator('[data-violation="1005"] .v-city').evaluate((el) => el.open), false);
    await close();
  },
  "a report from before the city's present notice: both dates, no word of what follows from a report, and the button": async () => {
    const { page, close } = await open();
    const c = await card(page, 1016);
    assert.deepEqual([c.lines, c.links, c.button, c.reason],
      [["The owner told the city on Aug 4, 2014 that this was corrected. The city sent a new notice on Dec 16, 2026."], [], true, null]);
    assert.equal(c.city.length, 3, "the city's text, the status and what it means: nothing about a missing report");
    await page.click('[data-plan="1016"]');
    assert.ok(await page.locator("#board").isVisible());
    await close();
  },
  "a report the city did not accept: no date of an earlier report, late as the city recorded it, and 311 for the tenant": async () => {
    const { page, close } = await open();
    const refused = "Not fixed? The tenant can make a new complaint to 311.";
    const complaint = [["311", "https://portal.311.nyc.gov/article/?kanumber=KA-01074"]];
    const invalid = await card(page, 1017);
    assert.deepEqual([invalid.lines, invalid.links, invalid.button], [["The owner has told the city that this is corrected (status: INVALID CERTIFICATION). "
      + "The city did not accept the paperwork of that report. No visit is suggested: by the owner's report it is corrected.", refused], complaint, false]);
    const late = await card(page, 1018);
    assert.deepEqual([late.lines, late.links, late.button], [["The owner told the city on Nov 9 that this is corrected. "
      + "The city recorded the report as late and did not accept it. No visit is suggested: by the owner's report it is corrected.", refused], complaint, false]);
    await close();
  },
  "an order to vacate: said under the record and under another record of the same apartment, no button on either": async () => {
    const { page, close } = await open();
    const c = await card(page, 1003);
    assert.equal(c.title, "Vacate order · Apartment 6C");
    assert.match(c.lines[0], /^The city recorded that this apartment was lived in again while under an order to vacate\. This is not a repair job, /);
    assert.deepEqual(c.links, [["the building's official page", HOUSE], ["Only HPD lifts such an order", "https://www.nyc.gov/site/hpd/services-and-information/orders.page"]]);
    assert.equal(c.lines[2], "Living there? HPD Emergency Housing Services: 212-863-7660.");
    assert.deepEqual([c.button, c.reason], [false, null]);
    const other = await card(page, 1004);
    assert.deepEqual([other.button, other.reason], [false, "Another record of this apartment is about an order to vacate (violation 1003). No visit is planned here; whether the order still stands is on the city's page."]);
    await close();
    const whole = await open({ address: "3 Sample St, Bronx" });
    assert.equal(await whole.page.locator("button[data-plan]").count(), 0);
    await whole.close();
  },
  "other trades: why no visit, and the way on": async () => {
    const { page, close } = await open();
    const plumbing = await card(page, 1009);
    assert.deepEqual([plumbing.button, plumbing.reason, plumbing.next],
      [false, "Plumbing: needs a plumber licensed by the Department of Buildings. No sample plumber is connected here, so no visit is planned. How a contractor connects", null]);
    const pests = await card(page, 1010);
    assert.deepEqual([pests.reason, pests.next], ["Pests: needs a different kind of specialist; no visit is planned here.", "If it is not fixed, report it to 311."]);
    const sign = await card(page, 1011);
    assert.deepEqual([sign.title, sign.reason, sign.next], [null, "Not a repair job; no visit is planned here.", null]);
    assert.match(sign.city[1], /^NOV SENT OUT ?What the city means by this status: /);
    await close();
  },
  "the numbers of the building, and a button for each visit counted": async () => {
    const { page, close, wrong, foreign } = await open();
    assert.deepEqual(await page.locator(".counts li").allInnerTexts().then((all) => all.map((t) => t.replace(/\s+/g, " "))),
      ["18 open violations due since Nov 23", "6 a visit can be planned for here", "10 overdue", "7 the owner has told the city are corrected"]);
    assert.ok(await page.getByText("Older open violations are not in this copy: the city's page for this building lists them all.").isVisible());
    assert.equal(await page.locator("button[data-plan]").count(), 6);
    await shot(page, "list-1366");
    assert.deepEqual([wrong, foreign], [[], []]);
    await close();
  },
  "the board: what a missed date can cost, folded under the violation, by its class": async () => {
    const { page, close, wrong } = await open();
    await page.click('[data-plan="1005"]');
    const cost = page.locator("#board #board-cost");
    assert.equal(await cost.evaluate((el) => el.open), false);
    assert.equal(await cost.locator("summary").textContent(), "What a missed date can cost");
    await cost.locator("summary").click();
    const B = "If a violation is not corrected and reported in time, Housing Court may set a civil penalty. For class B: $75–$500 plus $25–$125 a day. (HPD, Penalties and Fees, read on Dec 24, 2026)";
    assert.equal(await cost.locator("p").innerText(), B);
    assert.equal(await cost.locator("a").getAttribute("href"), "https://www.nyc.gov/site/hpd/services-and-information/penalties-and-fees.page");
    await shot(page, "board-1366");
    await page.click('[data-plan="1002"]');
    assert.match(await cost.locator("p").textContent(), /For class C: from \$150–\$750 plus /);
    assert.deepEqual(wrong, []);
    await close();
  },
  "a copy without the city's date of the report: nothing says that the owner did not report": async () => {
    const { page, close } = await open({ query: "&copy=copy-earlier/" });
    const text = await page.locator("#answer").evaluate((el) => el.textContent);
    assert.doesNotMatch(text, /shows no report|can still report|does not say a fix/);
    const c = await card(page, 1001);
    assert.deepEqual([c.button, c.lines], [true, []]);
    assert.equal(c.city.at(-1), "This copy does not say whether the owner has reported a correction: see the city's page.");
    assert.deepEqual((await card(page, 1007)).lines, ["The owner has told the city that this is corrected (status: CIV14 MAILED). The city's page has the date. The city has not confirmed it. No visit is suggested.", T]);
    assert.equal((await card(page, 1003)).button, false);
    await close();
  },
  "a small phone: no sideways scroll": async () => {
    const { page, close } = await open({ width: 390 });
    await page.click('[data-plan="1002"]');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
    await shot(page, "phone-390");
    await close();
  },
  "the example run's list is told by the same rules, with its own dates; Exit leaves no cost on an empty board": async () => {
    const { page, close, wrong } = await open();
    await page.evaluate(() => { location.hash = "#recorded-run"; });
    await page.waitForFunction(() => document.body.dataset.example === "on");
    assert.match(await page.locator(".counts li").first().innerText(), /open violations due since Oct 31$/);
    const told = await page.locator("[data-violation]").evaluateAll((all) => all.filter((li) => /Status: (CIV14 MAILED|INVALID CERTIFICATION)/.test(li.textContent))
      .map((li) => [li.querySelector("button[data-plan]") !== null, /The owner has told the city that this is corrected/.test(li.textContent)]));
    assert.ok(told.length && told.every(([button, said]) => !button && said), JSON.stringify(told));
    assert.ok(await page.locator("#board-cost").isVisible());
    await page.click("[data-example-exit]");
    await page.waitForFunction(() => document.body.dataset.example !== "on");
    assert.equal(await page.locator("#board-cost").isVisible(), false);
    assert.equal(await page.locator("[data-violation]").count(), 18);
    assert.deepEqual(wrong, []);
    await close();
  },
};

try {
  for (const [name, run] of Object.entries(cases)) {
    try {
      await run();
      console.log(`PASS: ${name}`);
    } catch (error) {
      process.exitCode = 1;
      console.log(`FAIL: ${name}: ${String(error.message).split("\n").filter(Boolean).slice(0, 12).join(" | ")}`);
    }
  }
} finally {
  await browser.close();
  await site.close();
}

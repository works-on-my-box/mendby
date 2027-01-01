// What the page shows of a city record, in a browser: the owner's report, an order to vacate, the
// city's words about a status, the numbers of a building, what a missed date can cost and the
// examples of the day. On the
// small invented copy of site/test/records.js, with the city's date of the owner's report and
// without it, looked at on the day it is written for. No model and no other site is asked.
//
//   node scenario/records.mjs --out DIR [--browser chromium|firefox|webkit] [--shots DIR]
//
// It builds the main site into DIR. Needs the same Playwright as run.mjs.
import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { startSite } from "../parties/serve.mjs";
import { buildSite } from "../site/build.mjs";
import { addDays, daysBetween, shortDate } from "../site/public/js/nyc-copy.js";
import { smallCopy, TODAY } from "../site/test/records.js";
import { pressExample } from "./press-plan.mjs";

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
// The earlier copies, taken with ?copy= as any copy on this computer.
await write(path.join(OUT, "site/public/copy-second"), smallCopy({ visits: false }));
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
  await page.goto(`${site.origin}/?q=${encodeURIComponent(address ?? "")}${query}`);
  await page.waitForSelector(address === null ? "body[data-ready]" : "[data-violation]");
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
    assert.equal(c.reading, "For this work a contractor needs a DCWP home improvement license (Mendby's reading of the city's text).");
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
      "The city's record shows no report from the owner that this is corrected.",
      "For this work a contractor needs a DCWP home improvement license (Mendby's reading of the city's text)."]);
    assert.equal(await page.locator('[data-violation="1005"] .v-city').evaluate((el) => el.open), false);
    await close();
  },
  "a report from before the city's present notice: both dates, no word of what follows from a report, and the button": async () => {
    const { page, close } = await open();
    const c = await card(page, 1016);
    assert.deepEqual([c.lines, c.links, c.button, c.reason],
      [["The owner told the city on Aug 4, 2014 that this was corrected. The city sent a new notice on Dec 16, 2026."], [], true, null]);
    assert.equal(c.city.length, 4, "the city's text, the status and what it means, and the kind of work: nothing about a missing report");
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
  "a private house, which the city writes in the apartment field: said in words in the list and on the board": async () => {
    const { page, close } = await open({ address: "12 Sample Ave, Brooklyn" });
    assert.equal((await card(page, 3004)).title, "Plaster and paint · Private house");
    await page.click('[data-plan="3004"]');
    assert.equal(await page.locator("#board .bv-title").textContent(), "Plaster and paint · Private house");
    assert.equal(await page.locator('[data-row="tenant"] h3').textContent(), "Tenant's door · Private house");
    assert.doesNotMatch(await page.locator("body").innerText(), /\bPVT\b/);
    await shot(page, "private-house-1366");
    await close();
  },
  "the order of the list: visits to plan first, the nearest deadline at the top, then the overdue ones, the latest first": async () => {
    const { page, close } = await open();
    assert.deepEqual(await page.locator("[data-violation]").evaluateAll((all) => all.map((li) => li.dataset.violation)),
      ["1006", "1016", "1005", "1002", "1012", "1014", "1004", "1009", "1015", "1011", "1003", "1018", "1010", "1017", "1007", "1008", "1013", "1001"]);
    await close();
  },
  "the numbers of the building, and a button for each visit counted": async () => {
    const { page, close, wrong, foreign } = await open();
    assert.deepEqual(await page.locator(".counts li").allInnerTexts().then((all) => all.map((t) => t.replace(/\s+/g, " "))),
      ["18 violations", "6 a visit can be planned for", "8 overdue: past the date, no report in time, or the city found it not corrected", "7 the owner reported corrected"]);
    assert.equal(await page.locator("#counts-heading").innerText(), "In this copy: violations with a date to correct from Nov 23 on");
    const older = page.getByText("Older open violations are not here. The city lists every one: Official building page (HPD Online).");
    assert.ok(await older.isVisible());
    assert.equal(await older.getByRole("link", { name: "Official building page (HPD Online)" }).getAttribute("href"), "https://hpdonline.nyc.gov/hpdonline/building/900001");
    assert.equal(await page.locator("button[data-plan]").count(), 6);
    await shot(page, "list-1366");
    assert.deepEqual([wrong, foreign], [[], []]);
    await close();
  },
  "the first screen: what the page is for, who types the address, and under it whose the three yeses are and what works today": async () => {
    for (const width of [1366, 390]) {
      const { page, close } = await open({ address: null, width });
      // Its words are looked at in site/test/board-layout.test.js.
      const [, title] = /<h1 id="intro-heading">([^<]+)<\/h1>/.exec(await readFile(path.join(ROOT, "site/public/index.html"), "utf8"));
      assert.equal(await page.locator("h1").innerText(), title);
      assert.match(await page.locator("#copy-lead").innerText(), /^[\d,]+ open violations in [\d,]+ buildings .+, from the city's own records of [A-Z][a-z]{2} \d{1,2}(, \d{4})?\.$/);
      assert.equal(await page.locator('label[for="q"]').innerText(), "Owner or tenant of a New York City rental: type the address.");
      assert.deepEqual(await page.locator(".yeses li b").allInnerTexts(), ["The owner's limit", "A licensed contractor", "The tenant's door"]);
      assert.ok(await page.locator(".today").isVisible());
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      await shot(page, `first-${width}`);
      await close();
    }
  },
  "three examples, three ways to a visit: each opens its building with its violation marked and in sight, and gives a board of its own; on a copy that names none, too": async () => {
    for (const [copy, width] of [["", 1366], ["copy-second/", 1366], ["copy-earlier/", 390]]) {
      const { page, close, wrong, foreign } = await open({ address: null, query: copy && `&copy=${copy}`, width });
      const buttons = page.locator("#examples button");
      await buttons.nth(2).waitFor();
      assert.deepEqual(await buttons.allTextContents(), ["12 Sample Ave, Brooklyn · plaster in an apartment, due Jan 14", "40-12 Sample Rd, Queens · public hall, no tenant's door", "7 E 109th St, Manhattan · overdue 12 days"]);
      assert.equal(await page.locator(".assistant-start").textContent(), "Ask about an address, for example “Which violations are open at 12 Sample Ave, Brooklyn?”");
      await shot(page, `examples-${width}${copy && "-old-copy"}`);
      for (const [i, [building, violation, address, sub, due, door]] of [
        ["900003", "3002", "12 Sample Ave, Brooklyn", "Needed for a visit: your limit, a licensed contractor, the tenant's door.", "correct by Jan 14, 2027 · 21 days left", "Waiting"],
        ["900004", "4001", "40-12 Sample Rd, Queens", "Needed for a visit: your limit and a licensed contractor.", "correct by Jan 6, 2027 · 13 days left", "Not needed"],
        ["900005", "5002", "7 E 109th St, Manhattan", "Needed for a visit: your limit, a licensed contractor, the tenant's door.", "overdue 12 days · was due Dec 12", "Waiting"]].entries()) {
        await pressExample(page, i);
        await page.waitForSelector(`[data-building="${building}"]`);
        assert.equal(await page.inputValue("#q"), address);
        const marked = page.locator("[data-violation][data-selected]");
        assert.deepEqual(await marked.evaluateAll((all) => all.map((li) => li.dataset.violation)), [violation]);
        assert.ok(await marked.evaluate((li) => { const { top, bottom } = li.getBoundingClientRect(); return top >= -1 && bottom <= innerHeight + 1; }), `${violation} is in sight`);
        await shot(page, `example-${i + 1}-${width}${copy && "-old-copy"}`);
        await marked.locator("button[data-plan]").click();
        assert.deepEqual([await page.locator("#board-sub").textContent(), await page.locator("#board .bv-line .due").textContent(), await page.locator('#board [data-party="tenant-door"] .party-status').textContent()], [sub, due, door]);
      }
      if (width === 390) assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
      assert.deepEqual([wrong, foreign], [[], []]);
      await close();
    }
  },
  "an example whose building has left the copy since the page was opened: the page says so, as for any address": async () => {
    const { page, close, wrong } = await open({ address: null });
    await page.locator("#examples button").nth(2).waitFor();
    const without = (name, change) => page.route(`**/copy/${name}`, async (route) => {
      const file = smallCopy()[name];
      change(file);
      await route.fulfill({ json: file });
    });
    await without("buildings.json", (file) => { file.rows = file.rows.filter(([id]) => id !== 900003); });
    await without("violations/3-11201.json", (file) => { delete file.buildings["900003"]; });
    await page.locator("#examples button").first().click();
    await page.waitForSelector('[data-not-found="none"]');
    assert.match(await page.locator("#answer").innerText(), /^No building is listed under this address in this copy[\s\S]+Try one of these: 12 Sample Ave, Brooklyn/);
    assert.deepEqual(wrong, []);
    await close();
  },
  "the board: what a missed date can cost, folded under the violation, by its class": async () => {
    const { page, close, wrong } = await open();
    await page.click('[data-plan="1005"]');
    const cost = page.locator("#board #board-cost");
    assert.equal(await cost.evaluate((el) => el.open), false);
    assert.equal(await cost.locator("summary").textContent(), "What a missed date can cost");
    await cost.locator("summary").click();
    const B = "If a violation is not corrected and reported in time, Housing Court may set a civil penalty. For class B: $75–$500 plus $25–$125 a day. (HPD, Penalties and Fees, read on Dec 27, 2026)";
    assert.equal(await cost.locator("p").innerText(), B);
    assert.equal(await cost.locator("a").getAttribute("href"), "https://www.nyc.gov/site/hpd/services-and-information/penalties-and-fees.page");
    await shot(page, "board-1366");
    await page.click("#plan-list");
    await page.click('[data-plan="1002"]');
    assert.match(await cost.locator("p").textContent(), /For class C: \$250–\$500 plus \$250 a day for a self-closing door\./);
    assert.deepEqual(wrong, []);
    await close();
  },
  "a copy without the city's date of the report: nothing says that the owner did not report": async () => {
    const { page, close } = await open({ query: "&copy=copy-earlier/" });
    const text = await page.locator("#answer").evaluate((el) => el.textContent);
    assert.doesNotMatch(text, /shows no report|can still report|does not say a fix/);
    const c = await card(page, 1001);
    assert.deepEqual([c.button, c.lines], [true, []]);
    assert.equal(c.city.at(-2), "This copy does not say whether the owner has reported a correction: see the city's page.");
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
    // The dates of its own day, as the run has them: the first one, thirty days before its copy was made, and of each violation
    // how many days were left on the day of the run and when its owner reported it.
    const { asOf, sources: [{ copiedAtNewYork }], building: { violations } } = JSON.parse(await readFile(path.join(ROOT, "data/example-run.json"), "utf8"));
    const on = (date) => shortDate(date, asOf);
    assert.equal(await page.locator("#counts-heading").innerText(), `In this copy: violations with a date to correct from ${on(addDays(copiedAtNewYork.slice(0, 10), -30))} on`);
    const told = Object.fromEntries(await page.locator("[data-violation]").evaluateAll((all) => all.map((li) => [li.dataset.violation, { due: li.querySelector(".due").textContent, text: li.textContent, button: li.querySelector("button[data-plan]") !== null }])));
    assert.equal(Object.keys(told).length, violations.length);
    for (const v of violations) {
      const { due, text, button } = told[v.id];
      const left = daysBetween(asOf, v.correctBy);
      if (left > 0) assert.equal(due, `correct by ${on(v.correctBy)} · ${left} day${left === 1 ? "" : "s"} left`);
      if (v.certified > v.issued) assert.ok(text.includes(`The owner told the city on ${on(v.certified)} that this is corrected.`), `${v.id}: ${text}`);
      if (v.status === "INVALID CERTIFICATION" || v.status === "CIV14 MAILED") assert.equal(button, false, v.id);
    }
    assert.ok(await page.locator("#board-cost").isVisible());
    await page.click("#leave-example");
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

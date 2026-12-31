// The cases visitor-…: the trial model's calls counted for one internet address, by the day and by the minute, and the count of
// visits (site/lib/counts.js), on a database of the case's own. Online Cloudflare writes the visitor's address into a header of
// each request; here the browser's way to the site puts it there.
import { NO_SQLITE, openD1 } from "../site/test/d1.js";
import { DAY_CALLS, MINUTE_CALLS } from "../site/lib/counts.js";
import { oneByOne } from "./by-hand.mjs";

const VISITOR = "198.51.100.7";
const USED = "This internet address has used its share of the trial model for today.";
const CONNECT = "connect your own AI provider with the buttons above this chat: your key goes straight to your provider, never to Mendby. You can also open the example run on this page.";
const DAY_NOTICE = `Mendby's trial model answers up to ${DAY_CALLS} calls a day from one internet address, and yours has reached that. It comes back at 7 PM New York time. To go on now, ${CONNECT}`;
const MINUTE_NOTICE = `Mendby's trial model answers up to ${MINUTE_CALLS} calls a minute from one internet address, and yours has reached that. Try again in a minute, or ${CONNECT}`;
const VISITS = "SELECT what, times FROM visits ORDER BY what";
const BOOKED = /^LKB-[0-9A-F]{6}$/;

// counts: { db }, the database the site's functions have in the case that runs (run.mjs, onTrialSite).
export function visitorCases({ MAIN, browser, counts, contractors, party, play, playExample }) {
  const asVisitor = (context) => context.route(`${MAIN}/api/**`, (route) => route.continue({ headers: { ...route.request().headers(), "cf-connecting-ip": VISITOR } }));
  const run = (name, options) => play(name, { byok: false, routes: asVisitor, ...options });
  const modelCalls = (r) => r.network.filter((e) => e.method === "POST" && e.url === `${MAIN}/api/model/chat/completions` && e.status !== undefined).length;
  const rows = () => counts.db.read("SELECT calls, in_minute FROM trial_calls");
  // The number of calls the visitor already has: the first call makes the row, and here it is brought to a number.
  const already = async (page, set) => {
    await page.evaluate(() => fetch("/api/model/chat/completions", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ stream: true, messages: [{ role: "system", content: "You are the assistant on the Mendby website." }, { role: "user", content: "hi" }] }) }).then((r) => r.text()));
    counts.db.read(`UPDATE trial_calls SET ${set}`);
  };
  const nextMinute = (page) => page.waitForTimeout(60_000 - (Date.now() % 60_000) + 500);
  const withCounts = (custom, checks, options) => ({ site: "trial", checks, custom: async () => {
    if (NO_SQLITE) throw new Error(NO_SQLITE);
    counts.db = await openD1(options);
    return custom();
  } });

  return {
    // Five runs to a booking one after another stay within both limits, and every call of the model is counted once.
    "visitor-five-runs": withCounts(async () => {
      const booked = [];
      let calls = 0;
      let r;
      for (let i = 0; i < 5; i++) {
        r = await run("visitor-five-runs");
        booked.push(r.steps[3]?.board.booked);
        calls += modelCalls(r);
      }
      return { booked, calls, rows: rows(), csp: r.csp };
    }, (r) => [
      [`five runs in a row end with a booking (${r.booked.join(", ")})`, r.booked.every((b) => BOOKED.test(b ?? ""))],
      [`${r.calls} calls, all counted for one visitor: ${JSON.stringify(r.rows)}`, r.rows.length === 1 && r.rows[0].calls === r.calls && r.calls >= 40],
    ]),
    // The day's limit is reached at the last contractor of step 1, and the page is loaded again after that.
    "visitor-day": withCounts(() => run("visitor-day", { steps: [1], cardMs: 2000, planned: (page) => already(page, `calls = ${DAY_CALLS - contractors.length}, in_minute = 1`), after: async (page) => {
      const counted = rows();
      await page.reload();
      await page.waitForFunction(() => document.body.dataset.key, null, { timeout: 30_000 });
      return { rows: counted, ...await page.evaluate(() => ({ key: document.body.dataset.key, why: document.body.dataset.trial, title: document.querySelector("#key-panel .kp-title")?.textContent ?? "" })) };
    } }), (r) => {
      const b = r.steps[1].board;
      const title = `${USED} Connect your AI provider to run the three steps.`;
      return [
        [`the step keeps what came in, and the line says whose limit it is: ${b.message}`, party(r, 1, "larkspur").status === "Offer received" && b.message.endsWith(` ${USED} Connect your AI provider and press the step again, or see the example run.`) && b.trial === "used-up" && b.http === "200" && b.recordedRunLinks === 2],
        ["the chat says it too, with the ways on", r.lastAnswer === DAY_NOTICE],
        ["the panel to connect a provider takes the band's place", b.key === "needed" && b.why === "used-up" && b.panel?.state === "needed" && b.panel.text.startsWith(title) && /comes back at 7 PM New York time/.test(b.panel.text)],
        [`the count stops at the limit: ${JSON.stringify(r.after.rows)}`, r.after.rows.length === 1 && r.after.rows[0].calls === DAY_CALLS],
        [`loaded again, the page says so at once: ${r.after.title}`, r.after.key === "needed" && r.after.why === "used-up" && r.after.title === title],
      ];
    }),
    // The minute's limit: the step stops, and in the next minute the same step goes through.
    "visitor-minute": withCounts(() => run("visitor-minute", { steps: [1], planned: async (page) => {
      if (60_000 - (Date.now() % 60_000) < 25_000) await nextMinute(page);
      await already(page, `in_minute = ${MINUTE_CALLS}`);
    }, after: async (page) => {
      const again = await page.evaluate(() => !document.querySelector('[data-step="1"]').disabled);
      await nextMinute(page);
      await page.click('[data-step="1"]');
      await oneByOne(page);
      for (const id of contractors) await page.click(`.consent[data-asks="${id}"] [data-d="allow"]`, { timeout: 20_000 });
      await page.waitForFunction((id) => document.querySelector(`[data-party="${id}"] .party-status`).textContent !== "Waiting", contractors[0], { timeout: 30_000 });
      return { again, next: await page.evaluate(() => [...document.querySelectorAll("#contractor-cards .party-status")].map((s) => s.textContent)) };
    } }), (r) => {
      const b = r.steps[1].board;
      return [
        [`the line says to press the step again in a minute: ${b.message}`, b.trial === "busy" && b.message === "Too many calls to the trial model from this internet address in one minute. Press the step again in a minute, or connect your own AI provider."],
        ["the chat says whose limit it is", r.lastAnswer === MINUTE_NOTICE],
        ["the trial band stays, and the step can be pressed again", b.key === "trial" && r.after.again],
        [`in the next minute the same step brings the offers: ${r.after.next.join(", ")}`, ["Picked", "Offer received"].includes(r.after.next[0])],
      ];
    }),
    // The database refuses every question: the three steps go as without it.
    "visitor-count-fails": withCounts(async () => {
      const r = await run("visitor-count-fails");
      r.asked = counts.db.asked;
      return r;
    }, (r) => [[`the visit is booked with every question to the database refused (${r.asked})`, r.asked >= 8 && BOOKED.test(r.steps[3]?.board.booked ?? "")]], { tables: false }),
    // The four numbers: a person (a browser that does not say that a program drives it) goes to the booking, loads the page
    // again and opens the check of the receipt.
    "visitor-visits": withCounts(async () => {
      const r = await run("visitor-visits", { init: () => Object.defineProperty(Navigator.prototype, "webdriver", { get: () => false }), after: async (page) => {
        const href = await page.getAttribute(".check-receipt", "href");
        const booked = await page.getAttribute("#board", "data-booked");
        await page.reload();
        await page.waitForFunction((b) => document.querySelector("#board").dataset.booked === b, booked, { timeout: 30_000 });
        await page.waitForTimeout(500);
        await page.goto(new URL(href, page.url()).href);
        await page.waitForFunction(() => document.querySelector("#verdict").textContent, null, { timeout: 30_000 });
        await page.waitForTimeout(500);
        return { cookies: (await page.context().cookies()).length };
      } });
      r.rows = counts.db.read(VISITS);
      return r;
    }, (r) => [
      [`the numbers: ${JSON.stringify(r.rows)}`, JSON.stringify(r.rows) === '[{"what":"booked","times":1},{"what":"checked","times":1},{"what":"opened","times":2},{"what":"planned","times":1}]'],
      ["each told by one request with no body, answered 204, and no cookie", r.after.cookies === 0 && r.network.filter((e) => /\/api\/visits/.test(e.url) && e.status !== undefined).every((e) => e.status === 204 && e.method === "POST" && !e.posted)],
    ]),
    // The example run counts nothing but the page opened; a browser driven by a program counts nothing at all.
    "visitor-visits-example": withCounts(async () => {
      const seen = {};
      for (const [who, webdriver] of [["person", false], ["program", true]]) {
        const context = await browser.newContext({ viewport: { width: 1280, height: 1400 } });
        await asVisitor(context);
        await context.addInitScript((value) => Object.defineProperty(Navigator.prototype, "webdriver", { get: () => value }), webdriver);
        const page = await context.newPage();
        try {
          await page.goto(`${MAIN}/#recorded-run`);
          await page.waitForSelector("#recorded-run:not([hidden])", { timeout: 20_000 });
          seen[who] = { booked: (await playExample(page)).steps[3].booked };
          await page.waitForTimeout(500);
          seen[who].rows = counts.db.read(VISITS);
        } finally {
          await context.close();
        }
      }
      return { seen };
    }, ({ seen }) => [
      [`a person who plays the example run to its booking (${seen.person.booked}): ${JSON.stringify(seen.person.rows)}`, Boolean(seen.person.booked) && JSON.stringify(seen.person.rows) === '[{"what":"opened","times":1}]'],
      [`a browser driven by a program adds nothing: ${JSON.stringify(seen.program.rows)}`, JSON.stringify(seen.program.rows) === JSON.stringify(seen.person.rows)],
    ]),
  };
}

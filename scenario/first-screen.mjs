// The cases first-run…: the example run on the first screen, before anything is pressed. What it says comes out of the recording and
// nowhere else, whatever is in it: an offer, a no, no answer (first-run); and where it stands, for the eye and the keyboard, before an
// address, under a building's list and with a repair planned (first-run-place-…). No model and no other site is asked.
import { byHand, plain } from "./by-hand.mjs";
import { pressPlan } from "./press-plan.mjs";
import { byCode } from "./price-lines.mjs";
import { shortDate } from "../site/public/js/nyc-copy.js";

const NAMES = { larkspur: "Larkspur Repairs", tamarack: "Tamarack Repairs", thriftwell: "Thriftwell Repairs" };
const first = (record) => record.steps.find((s) => s.step === 1);

export function firstScreenCases(h) {
  const { EXAMPLE, BROWSER, orderOf, target } = h;
  const { made } = byHand(h);
  const changed = (change) => {
    const record = structuredClone(EXAMPLE);
    change(record);
    return record;
  };
  const cases = {};

  cases["first-run"] = made(async (open) => {
    const out = [];
    for (const [what, record] of [
      ["as recorded", EXAMPLE],
      ["one price, two that declined", changed((r) => { for (const a of first(r).answers.slice(1)) Object.assign(a, { text: "No.", returned: [{ ok: false, declined: true, reason: "No." }] }); })],
      ["one gave no answer", changed((r) => { first(r).answers.pop(); })],
      ["two contractors, no names of lines and no first limit", changed((r) => { first(r).answers.pop(); first(r).requests.pop(); delete r.priceLists; delete r.startLimitUsd; })],
    ]) {
      const { page } = await open(null, { own: false, width: 1366, height: 768, routes: (c) => c.route("**/data/example-run.json", (route) => route.fulfill({ json: record })) });
      await page.waitForSelector("#first-run:not([hidden])");
      const seen = await page.evaluate(() => ({ title: document.querySelector("#first-run h2").textContent, order: document.querySelector("#first-run .fr-order").textContent, rows: [...document.querySelectorAll("#first-run li")].map((li) => li.textContent),
        small: document.querySelector("#first-run .fr-small").textContent }));
      const { requests, answers } = first(record);
      const rows = requests.map(({ partner }) => {
        const a = answers.find((x) => x.partner === partner);
        const [, trade, usd] = /; trade=([a-z_]+);.*; usd=([\d.]+);/.exec(a?.returned?.[0]?.line ?? "") ?? [];
        return `${NAMES[partner]} · ${trade ? `read as its “${record.priceLists?.[partner]?.tradeNames[trade] ?? byCode(trade)}” · $${usd}` : a ? "declined: no such line on its price list" : "no answer"}`;
      });
      const order = orderOf(record.building.violations.find((v) => v.id === record.violationId), record.building.label);
      out.push([`${what}: ${seen.title}; ${seen.rows.join(" / ")}`, seen.title === `One city order, ${requests.length === 3 ? "three" : "two"} price lists` && seen.rows.map(plain).join("/") === rows.join("/")],
        [`${what}: ${seen.order} ${seen.small}`, plain(seen.order) === `The city ordered: “${order}”` && plain(seen.small) === `Recorded ${shortDate(record.asOf)} · sample contractors · a real city order`]);
    }
    return out;
  });

  const phone = { hasTouch: true, ...(BROWSER === "firefox" ? {} : { isMobile: true }) };
  for (const [width, height, device] of [[1366, 768, {}], [390, 844, phone]]) {
    cases[`first-run-place-${width}`] = made(async (open) => {
      const { page } = await open(null, { own: false, width, height, device });
      await page.waitForSelector("#first-run:not([hidden])");
      const box = (selector) => page.evaluate((s) => { const el = [...document.querySelectorAll(s)].at(-1); if (!el?.checkVisibility()) return null; const { top, bottom } = el.getBoundingClientRect(); return [Math.round(top + scrollY), Math.round(bottom + scrollY)]; }, selector);
      const [field, examples, last, button, source] = [await box("#q"), await box("#examples"), await box("#first-run li"), await box("#first-run a"), await box("#source")];
      // From the address to the button of the panel by the keyboard alone, and into the example.
      await page.focus("#q");
      let at = {};
      for (let i = 0; i < 9 && at.text !== "See this run"; i++) {
        await page.keyboard.press("Tab");
        at = await page.evaluate(() => { const el = document.activeElement; const { outlineStyle, outlineWidth } = getComputedStyle(el); return { text: el.textContent.trim(), ring: outlineStyle === "none" ? 0 : parseFloat(outlineWidth) }; });
      }
      await page.keyboard.press("Enter");
      await page.waitForSelector("#recorded-run:not([hidden])", { timeout: 10_000 });
      const playing = await box("#first-run");
      const band = plain(await page.locator("#recorded-run .eb-line").textContent());
      await page.click("[data-example-exit]");
      await page.waitForFunction(() => document.body.dataset.example !== "on");
      await page.waitForTimeout(300);
      const back = await box("#first-run");
      // An address has its answer on the page: the list right under the search, the panel under the list; a repair planned: no panel.
      await page.fill("#q", target.building.label);
      await page.click('#search button[type="submit"]');
      await page.waitForSelector(`[data-building="${target.building.id}"]`);
      await page.waitForTimeout(300);
      const listed = { answer: await box("#answer"), panel: await box("#first-run"), examples: await box("#examples") };
      await pressPlan(page, target.violation.id);
      await page.waitForSelector("#board:not([hidden])");
      const planned = await box("#first-run");
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      return [
        [`under the examples (${examples}), over the line on the copy (${source}): its last row at ${last} of ${height}, the address at ${field}`, field[1] < height && examples[1] <= last[0] && last[1] <= height && last[1] <= source[0]],
        [`its button is ${button[1] - button[0]} px high`, button[1] - button[0] >= (width < 500 ? 44 : 40)],
        [`Tab comes to it, with a ring of ${at.ring} px (${at.text})`, at.text === "See this run" && at.ring >= 2],
        [`it opens the run, with no panel while that plays, and Exit gives the panel back: ${band}`, !playing && Boolean(back) && band.startsWith("Example run: ") && !band.includes("on another building")],
        [`with a building found: ${JSON.stringify(listed)}`, listed.panel[0] >= listed.answer[1] && listed.answer[0] - listed.examples[1] < 200],
        [`with a repair planned there is none (${JSON.stringify(planned)}); no sideways scroll (${wide})`, !planned && wide <= 0],
      ];
    });
  }
  return cases;
}

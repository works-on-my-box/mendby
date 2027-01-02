// The cases run-it-live…: the button at the end of the film on the first screen, and the same one on the band of the example run. The recorded
// violation comes onto the board from today's copy with a limit typed, and goes to a booking (run-it-live-1280, -390); when the city's
// list has it no more, an example of the day stands in for it, and nothing about it is silent (run-it-live-fallback). And the board it comes
// to: the contractors' price lists on their sheets and the three yeses (price-sheets-1280, -390).
import { byHand, idle, LIVE_USD, oneByOne, plain, raiseLimit } from "./by-hand.mjs";

const live = (page) => page.evaluate(() => { document.dispatchEvent(new CustomEvent("mendby:live")); });
const LINE = "You can change it.";

export function liveCases(h) {
  const { EXAMPLE, BROWSER, copy } = h;
  const { made, step } = byHand(h);
  const recorded = EXAMPLE.building.violations.find((v) => v.id === EXAMPLE.violationId);
  const usd = 150; // below every price for that order
  const cases = {};

  // The board as Run it live leaves it.
  const look = async (page) => {
    const seen = await page.evaluate(async () => {
      const { repair } = await import("/js/page.js");
      const text = (s) => { const el = document.querySelector(s); return el?.checkVisibility() ? el.textContent : ""; };
      const button = document.querySelector('#board [data-step="1"]').getBoundingClientRect();
      const p = new URLSearchParams(location.search);
      return { id: repair.violation?.id ?? "", limit: repair.ownerLimit, field: document.querySelector("#owner-limit").value, why: document.querySelector("#owner-limit-why").textContent, note: text("#live-note"),
        address: text("#board .bv-address"), focus: document.activeElement.dataset.step ?? document.activeElement.id, inSight: button.top >= 0 && button.bottom <= innerHeight && document.querySelector("#board").getBoundingClientRect().top >= 0, enabled: !document.querySelector('#board [data-step="1"]').disabled,
        plan: p.get("plan"), hash: location.hash, example: document.body.dataset.example ?? "", panel: document.querySelector("#key-panel").dataset.state, message: text("#board-message"), sideways: document.documentElement.scrollWidth - innerWidth };
    });
    for (const key of ["why", "note", "address", "message"]) seen[key] = plain(seen[key]);
    return seen;
  };
  const onBoard = async (page, limit = LIVE_USD) => {
    await page.waitForFunction((n) => document.querySelector("#board:not([hidden])") && document.querySelector("#owner-limit").value === (n === null ? "" : String(n)), limit, { timeout: 15_000 });
    await idle(page);
    await page.waitForTimeout(300);
    return look(page);
  };
  const ready = (s, id = recorded.id) => s.id === id && s.plan === id && s.limit === LIVE_USD && s.field === String(LIVE_USD) && s.why === `Example limit: $${LIVE_USD}. ${LINE}` && s.focus === "1" && s.enabled && s.inSight && s.example === "" && s.hash === "" && s.sideways <= 0;

  // The copy as it is once the city has changed the recorded violation: change gets the rows of its building, and their fields.
  const cityHas = (change) => (c) => c.route("**/copy/violations/*.json", async (route) => {
    const response = await route.fetch();
    const file = await response.json();
    const building = file.buildings[EXAMPLE.building.id];
    if (building) change(building, (row, name, value) => { const i = file.violation_fields.indexOf(name); if (value === undefined) return row[i]; row[i] = value; return value; });
    await route.fulfill({ json: file });
  });
  const isIt = (get) => (row) => String(get(row, "violationid")) === recorded.id;
  const gone = cityHas((building, get) => { building.violations = building.violations.filter((row) => !isIt(get)(row)); });
  const another = cityHas((building, get) => { get(building.violations.find(isIt(get)), "novdescription", "§ 27-2056.6 ADM CODE CORRECT THE LEAD-BASED PAINT HAZARD IN THE KITCHEN"); });
  const noCabinet = (c) => c.route("**/copy/meta.json", async (route) => {
    const meta = await (await route.fetch()).json();
    delete meta.example_visits.cabinet;
    await route.fulfill({ json: meta });
  });

  const phone = { hasTouch: true, ...(BROWSER === "firefox" ? {} : { isMobile: true }) };
  for (const [width, height, device] of [[1280, 800, {}], [390, 844, phone]]) {
    cases[`run-it-live-${width}`] = made(async (open) => {
      const { page } = await open(null, { own: false, width, height, device });
      // From the end of the film, whose address stays (#watch): a page loaded again is to open on the board, not on the film.
      await page.evaluate(() => history.replaceState(null, "", "#watch"));
      await live(page);
      const typed = await onBoard(page);
      // The limit is the visitor's to change: the line under it is about the example's only.
      await page.fill("#owner-limit", "160");
      await page.dispatchEvent("#owner-limit", "change");
      await page.waitForFunction(() => document.querySelector("#owner-limit-why").textContent === "", null, { timeout: 5000 });
      const changed = await look(page);
      await page.fill("#owner-limit", String(LIVE_USD));
      await page.dispatchEvent("#owner-limit", "change");
      await idle(page);
      await step(page, 1, { answer: "all" });
      const result = () => page.evaluate(() => window.boardSays()).then(plain);
      const offers = await result();
      await step(page, 2);
      const picked = await result();
      await step(page, 3);
      await page.waitForFunction(() => document.querySelector("#board").dataset.booked, null, { timeout: 30_000 });
      const booked = await result();
      // Pressed again, it opens that booking and not an empty board that leads to a second one.
      await live(page);
      await page.waitForFunction(() => document.activeElement.id === "board-heading" && document.querySelector("#board").dataset.booked, null, { timeout: 15_000 });
      await idle(page);
      const again = await look(page);
      return [
        [`the recorded violation is on the board, live, with a limit typed and the keyboard on step 1: ${JSON.stringify(typed)}`, ready(typed) && typed.note === "" && typed.panel === "trial"],
        [`a limit of the visitor's own takes the line away (${changed.limit}: “${changed.why}”)`, changed.limit === 160 && changed.why === ""],
        [`step 1, within the limit that was there beforehand: ${offers}`, /^3 answered: 2 usable, \$\d+–\$\d+; 1 declined\. (?:Larkspur Repairs and Tamarack|Tamarack Repairs and Larkspur) Repairs fit\. Next, the tenant's door/.test(offers)],
        [`the tenant's door: ${picked.slice(0, 120)}`, picked.startsWith("Visit picked: ")],
        [`booked: ${booked.slice(0, 160)}`, /^Booked\. .+ (LK|TM)B-[0-9A-F]{6} · signed by its site /.test(booked)],
        [`and pressed again it opens the booking: ${again.why}`, again.id === recorded.id && again.why === "This visit is booked, so the limit and the choice stay as they are." && again.note === ""],
      ];
    }, { site: "trial" });
  }

  cases["run-it-live-fallback"] = made(async (open) => {
    const out = [];
    const today = await copy.examples();
    const [first] = today;
    const said = (kind) => `Live on today's example${kind === "cabinet" ? " of the same kind" : ""}: the recorded order has left the city's list.`;
    for (const [what, routes] of [["it has left the copy", gone], ["no visit is planned for it any more", another]]) {
      const { page } = await open(null, { own: false, width: 1280, height: 800, routes });
      await live(page);
      const seen = await onBoard(page);
      out.push([`${what}: ${JSON.stringify(seen)}`, first.kind === "cabinet" && ready(seen, first.violation) && seen.note === said("cabinet")]);
      // Another repair planned: the line is about the one before.
      await page.evaluate(() => { document.querySelector('button[data-example="1"]').click(); });
      await page.waitForSelector(`button[data-plan="${today[1].violation}"]`, { state: "attached", timeout: 15_000 });
      await page.evaluate((id) => document.querySelector(`button[data-plan="${id}"]`).click(), today[1].violation);
      const next = await onBoard(page, null);
      out.push([`${what}, and another repair planned after it: “${next.note}”, “${next.why}”`, next.id === today[1].violation && next.note === "" && next.limit === null && next.why.startsWith("The most you would pay")]);
    }
    {
      // From the band of the example run, whose button did nothing then.
      const { page } = await open(null, { own: false, width: 1280, height: 800, routes: gone });
      await page.evaluate(() => { location.hash = "#recorded-run"; });
      await page.waitForSelector("#recorded-run:not([hidden])", { timeout: 15_000 });
      await page.click("#run-live");
      await page.waitForFunction(() => document.body.dataset.example !== "on", null, { timeout: 15_000 });
      const seen = await onBoard(page);
      // The run goes on led by the page (js/guide.js), which presses step 1.
      out.push([`from the bar of the example run: ${JSON.stringify(seen)}`, seen.id === first.violation && seen.plan === first.violation && seen.limit === LIVE_USD && seen.example === "" && seen.note === said("cabinet")]);
    }
    {
      const { page } = await open(null, { own: false, width: 390, height: 844, device: phone, routes: async (c) => { await gone(c); await noCabinet(c); } });
      await live(page);
      const seen = await onBoard(page);
      const other = today.find((e) => e.kind !== "cabinet");
      out.push([`on a day with no cabinet, another example, and not “of the same kind”: ${JSON.stringify(seen)}`, seen.id !== recorded.id && ready(seen, seen.id) && seen.note === said(other.kind)]);
    }
    {
      // Without the recording there is nothing to say of its order.
      const { page } = await open(null, { own: false, width: 1280, height: 800, routes: (c) => c.route("**/data/example-run.json", (route) => route.abort()) });
      await live(page);
      const seen = await onBoard(page);
      out.push([`the recording did not load: ${JSON.stringify(seen)}`, seen.id === first.violation && seen.limit === LIVE_USD && seen.note === ""]);
    }
    return out;
  }, { site: "trial" });

  // The contractors' price lists on their sheets, and the three yeses at the head of the board, from the first step to the booking.
  // Next to one another the sheets keep all their lines under an answer; on a phone the marked ones are left.
  const PICKED = { larkspur: ["Cabinets [picked]"], tamarack: ["Small carpentry [picked]"], thriftwell: [] };
  const LISTS = Object.fromEntries(Object.keys(PICKED).map((id) => [id, Object.values(EXAMPLE.priceLists[id].tradeNames)]));
  const NOT_YET = Object.fromEntries(Object.keys(PICKED).map((id) => [id, []])); // on a phone, until the site is asked
  const sheets = (page) => page.evaluate(() => {
    const board = document.querySelector("#board");
    const text = (el) => (el?.checkVisibility() ? el.textContent : "");
    const count = (el) => (el?.checkVisibility() ? el.innerText.match(/\S+/g) ?? [] : []).length;
    return { rows: Object.fromEntries([...board.querySelectorAll(".sheet")].map((el) => [el.dataset.party, { tint: el.dataset.tint, read: el.dataset.read, asking: el.hasAttribute("data-asking"), reading: text(el.querySelector(".s-reading")),
      lines: [...el.querySelectorAll(".s-lines li")].filter((li) => li.firstChild.checkVisibility({ checkVisibilityCSS: true })).map((li) => `${li.textContent}${li.className ? ` [${li.className}]` : ""}`), all: el.querySelectorAll(".s-lines li").length, onSheet: text(el.querySelector(".wm-line")),
      // Where plain word matching goes another way: in the fold under the sheets.
      words: [...board.querySelectorAll("#read-sites li")].find((li) => li.textContent.startsWith(el.querySelector(".party-name").firstChild.data.trim()))?.querySelector(".by-words")?.textContent ?? "" }])),
      // A repair of one's own has the bar with them on a wide screen only.
      yeses: [...document.querySelectorAll("#yeses [data-yes]")].filter((el) => innerWidth < 700 || el.checkVisibility()).map((el) => `${el.firstChild.data} ${el.hasAttribute("data-on") ? "yes" : "-"}`).join(", "),
      order: board.querySelector("#about-run:not([open]) > #wm-order:not([hidden])")?.textContent ?? "", often: board.querySelector("#read-count")?.textContent ?? "", href: board.querySelector("#read-count a")?.getAttribute("href") ?? "", words: ["#dock", "#journal", "#notice", "#book-gets"].reduce((n, beside) => n - count(board.querySelector(beside)), count(board)), sideways: document.documentElement.scrollWidth - innerWidth };
  });
  for (const [width, height, device] of [[1280, 800, {}], [390, 844, phone]]) {
    cases[`price-sheets-${width}`] = made(async (open) => {
      const { context, page } = await open({ building: EXAMPLE.building, violation: recorded }, { width, height, device, limit: usd });
      const asked = [];
      context.on("request", (q) => { if (q.url().endsWith("/.well-known/accord-party.json")) asked.push(new URL(q.url()).origin); });
      const before = await sheets(page);
      const early = [...asked];
      // The first card allowed, the second not answered yet: only the first contractor's price list has been read.
      await page.click('[data-step="1"]');
      await oneByOne(page);
      await page.locator("#board .consent [data-d='allow']").first().click({ timeout: 20_000 });
      await page.waitForSelector('#board [data-party="larkspur"][data-asking]', { timeout: 10_000 });
      const first = await sheets(page);
      await page.waitForTimeout(150);
      const read = [...asked];
      const more = page.locator("#board .consent [data-d='allow']");
      for (let i = 0; i < 2; i++) { await more.first().click({ timeout: 20_000 }); await page.waitForTimeout(150); }
      await idle(page);
      const offers = await sheets(page);
      // The same order, on the page for a price list of the visitor's own: in a tab of its own.
      await page.click("#how-read > summary");
      await page.waitForTimeout(1000); // within a second of the last Allow a link that has come to its place opens nothing (press.js)
      const [tab] = await Promise.all([context.waitForEvent("page"), page.click("#own-list a")]);
      await tab.waitForSelector("#pl-order-list input:checked", { timeout: 15_000 });
      const own = await tab.evaluate(() => ({ at: location.pathname, order: document.querySelector("#pl-order-list label:has(input:checked)").innerText, bad: document.querySelector("#pl-order-note").textContent }));
      await tab.close();
      await page.click("#how-read > summary");
      await raiseLimit(page);
      await idle(page);
      const raised = await sheets(page);
      await step(page, 2);
      const picked = await sheets(page);
      const lines = (s) => Object.fromEntries(Object.entries(s.rows).map(([id, row]) => [id, row.lines]));
      return [
        [`a sheet each, in a colour of its own, ${width < 700 ? "with no line of it in sight on a phone" : "with the lines it had on the day of the recording"} (${JSON.stringify(lines(before))}), and no site is read before the visitor allows a request (${early.length})`, Object.values(before.rows).map((r) => r.tint).join() === "canary,pink,sky"
          && JSON.stringify(lines(before)) === JSON.stringify(width < 700 ? NOT_YET : LISTS) && Object.values(before.rows).every((r) => !r.reading) && !early.length],
        [`the first one allowed: its lines, that its assistant reads, and its site alone is read (${[...new Set(read)]}): ${JSON.stringify(first.rows.larkspur)}`, JSON.stringify(first.rows.larkspur.lines) === JSON.stringify(LISTS.larkspur) && first.rows.larkspur.asking && first.rows.larkspur.reading === "its assistant is reading…" && new Set(read).size === 1],
        [`the others are as they were: ${JSON.stringify([first.rows.tamarack.lines, first.rows.thriftwell.lines])}`, ["tamarack", "thriftwell"].every((id) => !first.rows[id].asking && JSON.stringify(first.rows[id].lines) === JSON.stringify((width < 700 ? NOT_YET : LISTS)[id]))],
        [`once all have answered: ${JSON.stringify(lines(offers))}`, JSON.stringify(lines(offers)) === JSON.stringify(PICKED) && Object.values(offers.rows).map((r) => r.all).join() === "7,6,3" && Object.values(offers.rows).every((r) => !r.asking && !r.reading)],
        [`where plain word matching goes another way, folded under the sheets: ${Object.values(offers.rows).map((r) => r.words).join(" ")} And, folded, with what the run is made of: ${offers.order} ${offers.often}`, Object.values(offers.rows).every((r) => !r.onSheet) && offers.rows.larkspur.words === "" && offers.rows.tamarack.words === "Plain word matching would have picked “Walls and ceilings”." && offers.rows.thriftwell.words === "Plain word matching would have priced it as “Paint and patch”."
          && offers.order === "Plain word matching and the assistants disagree on 2 of 3 price lists here." && offers.often === "215 against 278 of 300 orders" && offers.href === "about.html#how-well"],
        [`the way from there to a price list of one's own, with this order: ${JSON.stringify(own)}`, /^\/price-list(\.html)?$/.test(own.at) && plain(own.order).includes(h.orderOf(recorded, EXAMPLE.building.label)) && own.bad === ""],
        [`the yeses: ${[before, offers, raised, picked].map((s) => s.yeses).join(" / ")}`, [before, offers, raised, picked].map((s) => s.yeses.replace(/[^,]*? (yes|-)(?=,|$)/g, "$1")).join(" ") === "-,-,- -,-,- yes,yes,- yes,yes,yes" && /^Your limit \S+, A licensed contractor \S+, The tenant's door \S+$/.test(before.yeses)],
        [`none of it on the sheets of the folded board: ${JSON.stringify(lines(picked))} ${picked.order}`, Object.values(picked.rows).every((r) => !r.lines.length && !r.onSheet) && picked.order === offers.order],
        [`words, four of them the line that the sides are samples: ${offers.words}, 178 at most, ${raised.words}, 190 at most, and ${picked.words}, 192 at most; no sideways scroll`, offers.words <= 178 && raised.words <= 190 && picked.words <= 192 && [before, first, offers, raised, picked].every((s) => s.sideways <= 0)],
      ];
    });
  }

  // With no model to run on the board has the panel that leads on to one, as before, and no limit is typed.
  cases["run-it-live-no-model"] = made(async (open) => {
    const { page } = await open(null, { own: false, width: 1280, height: 800 });
    await live(page);
    const seen = await onBoard(page, null);
    return [[`the panel, and an empty limit: ${JSON.stringify(seen)}`, seen.id === recorded.id && seen.panel === "needed" && seen.limit === null && seen.note === "" && seen.why.startsWith("The most you would pay")]];
  });
  return cases;
}

// The cases fold-…: the board with a visit picked is folded (Board.foldBoard): the visit and step 3 under the limit, each partner a line
// that a press opens, and that opens by itself for a card, a refusal, a late visit and an error of the model. And window-closed: step 3
// pressed at once after the contractor's window was closed.
import { byHand, idle, oneByOne, plain, raiseLimit } from "./by-hand.mjs";
import { inCopy } from "./in-copy.mjs";
import { lineName } from "./price-lines.mjs";

const NAMES = { larkspur: "Larkspur Repairs", tamarack: "Tamarack Repairs", thriftwell: "Thriftwell Repairs", "tenant-door": "Tenant's door" };
const CARD = "#board .consent";
const DECLINED = "Declined: this request was not sent.";
const STARTS = "“Book this visit” starts as soon as the assistant finishes this one.";

export function foldedCases(h) {
  const { BROWSER, EXAMPLE, router, copy, target, wholeBuilding, contractors, priced, changedSite, withSitesBack } = h;
  const { give, made, reload, step } = byHand(h);
  // A general repair in an apartment due in 1 to 3 days, on every contractor's price list.
  const soon = async () => {
    const is = (b) => (v) => v.plan.offered && v.work.type === "general_repair" && v.apartment?.trim() && !/PVT|HOUSE/i.test(v.apartment) && v.daysLeft >= 1 && v.daysLeft <= 3 && priced(v, b);
    const building = await inCopy(copy, "general repair due in 1 to 3 days", (row) => ["1", "3", "4"].includes(copy.boroOf(row)), (b) => b.violations.some(is(b)));
    return { building, violation: building.violations.find(is(building)) };
  };
  const phone = { width: 390, height: 844, device: { hasTouch: true, ...(BROWSER === "firefox" ? {} : { isMobile: true }) } };
  const line = (page, id) => page.locator(`[data-party="${id}"] .party-line`);
  // The board as it stands: its parts from the top, and every partner's row. A line by its textContent: the innerText of WebKit loses
  // the space where the line wraps.
  const look = async (page) => {
    const seen = await page.evaluate(() => {
      const board = document.querySelector("#board");
      const count = (el) => (el?.checkVisibility() ? el.innerText.match(/\S+/g) ?? [] : []).length;
      // A partner's card, in its row or in the place of the decision.
      const its = (id, kind) => Boolean(board.querySelector(`${kind}[data-asks="${id}"]`)?.checkVisibility());
      const box = (el) => { const { top, bottom } = el.getBoundingClientRect(); return { top: Math.round(top + scrollY), bottom: Math.round(bottom + scrollY) }; };
      const parts = { limit: "#owner-limit", owner: "#owner-status", result: "#board-result", step3: '[data-step="3"]', larkspur: '[data-party="larkspur"]', tamarack: '[data-party="tamarack"]', thriftwell: '[data-party="thriftwell"]', tenant: '[data-party="tenant-door"]', about: "#about-run" };
      if (board.querySelector("#now:not([hidden])")) parts.result = "#now"; // the visit in its scene
      const at = Object.fromEntries(Object.entries(parts).map(([k, s]) => [k, board.querySelector(s)]));
      const read = Object.entries(at).filter(([, el]) => el.checkVisibility());
      const shown = read.filter(([, el]) => getComputedStyle(el).clipPath !== "inset(50%)"); // the owner's yes is there for a screen reader only
      const active = document.activeElement;
      // On a wide screen the owner's side is a column of its own, read before the middle one (desk.css).
      const own = board.querySelector('[data-row="owner"]').getBoundingClientRect();
      const beside = own.right <= board.querySelector("#contractor-cards").getBoundingClientRect().left;
      const place = ([k, el]) => (beside && ["limit", "owner"].includes(k) ? -1e6 : 0) + box(el).top;
      const samples = board.querySelector("#samples");
      return { samples: samples.checkVisibility() ? samples.textContent : "", order: shown.toSorted((a, b) => place(a) - place(b)).map(([k]) => k).join(), dom: read.toSorted(([, a], [, b]) => (a.compareDocumentPosition(b) & 4 ? -1 : 1)).map(([k]) => k).join(),
        folded: board.hasAttribute("data-folded"), next: board.dataset.next, booked: board.dataset.booked ?? "", result: window.boardSays(), owner: document.querySelector("#owner-status").textContent,
        message: document.querySelector("#board-message").innerText, activity: document.querySelector("#board-activity").innerText, pressed: [...board.querySelectorAll('[data-step][aria-pressed="true"]')].map((b) => b.dataset.step).join(),
        gap: Math.round(at.result.getBoundingClientRect().top - (beside ? own.top : own.bottom)), words: ["#dock", "#journal", "#notice", "#book-gets"].reduce((n, beside) => n - count(board.querySelector(beside)), count(board)), sideways: document.documentElement.scrollWidth - innerWidth, step2: board.querySelector('[data-step="2"]').checkVisibility(),
        rows: Object.fromEntries([...board.querySelectorAll(".party")].map((el) => {
          const button = el.querySelector(".party-line");
          const body = button && document.getElementById(button.getAttribute("aria-controls"));
          return [el.dataset.party, { line: button?.checkVisibility() ? button.textContent : null, tag: button?.tagName, expanded: button?.getAttribute("aria-expanded"), open: Boolean(body && el.contains(body) && body.checkVisibility()),
            height: button ? Math.round(button.getBoundingClientRect().height) : 0, note: el.querySelector(".party-note").innerText, body: body?.innerText ?? "", card: its(el.dataset.party, ".consent"), window: its(el.dataset.party, ".example-window") }];
        })),
        focus: { party: active.closest?.("[data-party]")?.dataset.party ?? "", what: active.className || active.id || active.tagName, ring: active.matches(":focus-visible") ? getComputedStyle(active).outlineWidth : "" } };
    });
    for (const key of ["result", "owner", "message", "activity"]) seen[key] = plain(seen[key]);
    for (const row of Object.values(seen.rows)) for (const key of ["line", "note", "body"]) row[key] = row[key] === null ? null : plain(row[key]);
    return seen;
  };
  const press = async (page, n, options) => { await step(page, n, options); return look(page); };
  const opened = (s) => Object.entries(s.rows).filter(([, r]) => r.open).map(([id]) => id).join();
  // A line's words after the partner's name and the tag of a sample.
  const words = (s, id) => s.rows[id].line?.replace(`${NAMES[id]} `, "").replace(/^(sample( answers)? ?)?· /, "") ?? "no line";
  const told = (s) => Object.keys(s.rows).map((id) => `${NAMES[id]}: ${words(s, id)}`).join("; ");
  // The same after the name of the work in the contractor's own price list, which its line begins with: by it alone the line says how the
  // contractor's assistant read the city's order.
  const LISTED = { larkspur: `“${lineName("plaster_paint")}” · `, tamarack: `“${lineName("walls_ceilings")}” · `, thriftwell: `“${lineName("paint_and_patch")}” · ` };
  const after = (s, id) => (words(s, id).startsWith(LISTED[id]) ? words(s, id).slice(LISTED[id].length) : `not as ${LISTED[id]}`);
  const ORDER = "limit,result,step3,larkspur,tamarack,thriftwell,tenant,about";
  const NO_STEP = ORDER.replace("step3,", ""); // step 3 is there with a visit to book only
  const READ = ORDER.replace("limit,", "limit,owner,"); // as a screen reader has it, with the owner's yes or no in words
  const cases = {};

  for (const [w, size] of [[1366, { width: 1366, height: 768 }], [390, phone]]) {
    // After step 2: what stands where, what each line says, how big a target it is; a press opens a row and closes it.
    cases[`fold-lines-${w}`] = made(async (open) => {
      const { page } = await open(target, size);
      const one = await press(page, 1);
      const two = await press(page, 2);
      const touch = (id) => line(page, id)[w === 390 ? "tap" : "click"]();
      await touch("tamarack");
      const row = await look(page);
      await touch("tamarack");
      const shut = await look(page);
      await reload(page);
      const loaded = await look(page);
      const booked = await press(page, 3);
      return [
        [`after step 1 the rows are whole, with no line: ${opened(one)}`, !one.folded && opened(one).split(",").length === 4 && Object.values(one.rows).every((r) => r.line === null)],
        [`after step 2 from the top: ${two.order}; read out: ${two.dom}`, two.order === ORDER && two.dom === READ],
        [`the visit is right under the owner's side, or level with its top next to it (${two.gap} px)`, two.gap >= 0 && two.gap <= 40],
        [`the lines: ${told(two)}`, /^\$\d+ · picked$/.test(after(two, "larkspur")) && /^\$\d+ · also fits$/.test(after(two, "tamarack")) && /^not usable: license expired [A-Z][a-z]{2} \d{1,2}(, \d{4})?$/.test(after(two, "thriftwell")) && /^yes to \d+ of \d+ times$/.test(words(two, "tenant-door"))],
        [`over the lines that all of them are samples (${two.samples}), and in none of them but the door's, whose answers these are`, two.samples === "Sample contractors and tenant" && contractors.every((id) => two.rows[id].line.startsWith(`${NAMES[id]} · `)) && two.rows["tenant-door"].line.startsWith("Tenant's door sample answers · ")],
        [`all of them closed (${opened(two)}), a button each with aria-expanded, ${Object.values(two.rows).map((r) => r.height)} px high`, opened(two) === "" && Object.values(two.rows).every((r) => r.tag === "BUTTON" && r.expanded === "false" && r.height >= (w === 390 ? 44 : 40))],
        [`the done step 2 is not there (${two.step2}); words: ${one.words}, ${two.words}`, !two.step2 && one.words <= 184 && two.words <= 250],
        [`a press opens one row: ${row.rows.tamarack.body.slice(0, 90)}`, opened(row) === "tamarack" && row.rows.tamarack.expanded === "true" && row.rows.tamarack.body.includes(`Read as its “${lineName("walls_ceilings")}” · one visit, `) && /License active until/.test(row.rows.tamarack.body)],
        ["and closes it", opened(shut) === "" && shut.rows.tamarack.expanded === "false"],
        [`loaded again: folded too, ${told(loaded)}`, loaded.folded && loaded.order === ORDER && told(loaded) === told(two)],
        [`booked: ${told(booked)}; ${booked.order}`, booked.folded && booked.order === NO_STEP && /^\$\d+ · booked$/.test(words(booked, "larkspur")) && opened(booked) === ""],
        [`no sideways scroll (${[one, two, row, booked].map((s) => s.sideways)})`, [one, two, row, booked].every((s) => s.sideways <= 0)],
      ];
    });
  }

  // The keyboard: from step 3 to the lines in the order of the eye, a ring on the line in focus, Enter and Space open it, its link is next.
  cases["fold-keys"] = made(async (open) => {
    const { page } = await open(target, { width: 1366, height: 768 });
    await step(page, 1);
    await step(page, 2);
    await page.focus('[data-step="3"]');
    const tab = async () => { await page.keyboard.press(BROWSER === "webkit" ? "Alt+Tab" : "Tab"); return look(page); };
    const exact = await tab(); // Exact message, under the button
    const first = await tab();
    await page.keyboard.press("Enter");
    const enter = await look(page);
    const inside = await tab();
    const second = await tab();
    await page.keyboard.press("Space");
    const space = await look(page);
    return [
      [`from step 3 to the exact message under it, and to the first line: ${JSON.stringify([exact.focus, first.focus])}`, exact.focus.what === "SUMMARY" && exact.focus.ring === "3px" && first.focus.party === "larkspur" && first.focus.what === "party-line" && first.focus.ring === "3px"],
      [`Enter opens it, and the focus stays: ${opened(enter)}`, opened(enter) === "larkspur" && enter.rows.larkspur.expanded === "true" && enter.focus.what === "party-line"],
      [`then what is in it, then the next line: ${inside.focus.party} ${inside.focus.what}, ${second.focus.party} ${second.focus.what}`, inside.focus.party === "larkspur" && inside.focus.what !== "party-line" && second.focus.party === "tamarack" && second.focus.what === "party-line"],
      [`Space opens that one too, and the first stays open: ${opened(space)}`, opened(space) === "larkspur,tamarack"],
    ];
  });

  // A row that the visitor has opened stays open while the board is drawn again: another limit, a step, a booking.
  cases["fold-keeps"] = made(async (open) => {
    const { page } = await open(target);
    await step(page, 1);
    await step(page, 2);
    await line(page, "thriftwell").click();
    await line(page, "tenant-door").click();
    await give(page, 401);
    await page.evaluate(async () => { const { Board } = await import("/js/board.js"); for (let i = 0; i < 3; i++) Board.render(); });
    const drawn = await look(page);
    const during = [];
    await router.control({ slow: { "Repairs website": 900 } });
    await page.click('[data-step="3"]');
    await page.waitForTimeout(400);
    during.push(opened(await look(page)));
    await page.waitForFunction(() => document.querySelector("#board").dataset.booked, null, { timeout: 30_000 });
    await idle(page);
    await page.waitForTimeout(350);
    const booked = await look(page);
    return [
      [`after another limit: ${opened(drawn)}`, drawn.folded && opened(drawn) === "thriftwell,tenant-door"],
      [`while step 3 asks, the picked one opens as well: ${during.join(" | ")}`, during.length > 0 && during.every((s) => s === "larkspur,thriftwell,tenant-door")],
      [`once it is booked, that one closes and the visitor's stay: ${opened(booked)}`, Boolean(booked.booked) && opened(booked) === "thriftwell,tenant-door"],
      ["how the sites read the order stays under the rows, folded", await page.locator("#how-read:not([open]) > summary").isVisible()],
    ];
  });

  // The card of step 3, which comes when it was not the visitor who pressed its button: its row opens by itself, also when the visitor has closed it; a press
  // of its line does not hide the card; a Decline leaves the row open with what came of it, until the visitor closes it.
  cases["fold-card"] = made(async (open) => {
    const { page } = await open(target, phone);
    await step(page, 1);
    await step(page, 2);
    await line(page, "larkspur").tap();
    await line(page, "larkspur").tap();
    const before = await look(page);
    const cards = [];
    const declined = await press(page, 3, { how: "page", answer: "decline", onCard: async (seen) => {
      const at = await look(page);
      await line(page, "larkspur").tap();
      const after = await look(page);
      cards.push({ seen, at, after });
    } });
    await line(page, "larkspur").tap();
    const closed = await look(page);
    await give(page, 401);
    const stays = await look(page);
    const again = await press(page, 3, { how: "page", onCard: async (seen) => cards.push({ seen, at: await look(page) }) });
    const [first, second] = cards;
    return [
      [`closed by the visitor (${opened(before)})`, opened(before) === ""],
      [`the card opens it, in sight and in focus: ${opened(first.at)}, ${first.seen.card.top}–${first.seen.card.bottom} of ${first.seen.height}`, opened(first.at) === "larkspur" && first.at.rows.larkspur.card && first.seen.focused && first.seen.card.top >= -1 && first.seen.card.bottom <= first.seen.height + 1],
      ["a press of its line leaves the card there", first.after.rows.larkspur.card && opened(first.after) === "larkspur"],
      [`declined: the row says so: ${declined.rows.larkspur.note}`, declined.rows.larkspur.note === DECLINED && opened(declined) === "larkspur"],
      [`closed again by the visitor, it stays closed when the board is drawn (${opened(closed)}, ${opened(stays)})`, opened(closed) === "" && opened(stays) === ""],
      [`and the next card opens it: ${opened(second.at)}`, opened(second.at) === "larkspur" && second.at.rows.larkspur.card],
      [`booked: ${again.booked}, ${words(again, "larkspur")}`, Boolean(again.booked) && /· booked$/.test(words(again, "larkspur")) && opened(again) === ""],
    ];
  });

  // A contractor whose request was declined in step 1: with the visit picked its row is open and says so.
  cases["fold-declined"] = made(async (open) => {
    const { page } = await open(target);
    await page.click('[data-step="1"]');
    await oneByOne(page);
    for (const id of contractors) await page.locator(`.consent[data-asks="${id}"] [data-d="${id === "tamarack" ? "decline" : "allow"}"]`).click({ timeout: 20_000 });
    await idle(page);
    const two = await press(page, 2);
    return [
      [`folded, and one row open: ${opened(two)}, ${words(two, "tamarack")}, ${two.rows.tamarack.note}`, two.folded && opened(two) === "tamarack" && words(two, "tamarack") === "you declined" && two.rows.tamarack.note === DECLINED],
    ];
  });

  // The model fails in step 3 after the Allow: the contractor's row says what became of the request, and is open.
  cases["fold-error"] = made(async (open) => {
    const { page } = await open(target);
    await step(page, 1);
    await step(page, 2);
    await router.control({ scenario: "fold-error", tag: "three", fail: { three: { 2: "error" } } });
    const three = await press(page, 3);
    return [
      [`the row: ${three.rows.larkspur.note} (${opened(three)})`, opened(three) === "larkspur" && /^Not booked: /.test(three.rows.larkspur.note)],
      [`the line: ${three.message.slice(0, 80)}`, /^(Larkspur Repairs .*)?Your AI provider had an error this time\./.test(three.message)],
    ];
  });

  // A visit after the deadline: the picked contractor's row is open and says how late.
  const late = made(async (open) => {
    const hours = Object.fromEntries(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => [day, ["09:00", "13:00"]]));
    const change = (id, file, to) => changedSite(id, "parties-fold-late", `private/${file}`, (text) => JSON.stringify(to(JSON.parse(text))));
    for (const [id, leadDays] of [["thriftwell", 1], ["larkspur", 4], ["tamarack", 8]]) await change(id, "terms.json", (t) => ({ ...t, calendar: { ...t.calendar, leadDays, hours, closed: [] } }));
    await change("tenant-door", "door.json", (d) => ({ ...d, hours, away: [] }));
    const { page } = await open(await soon());
    const one = await press(page, 1);
    await page.locator("#board .choice", { hasText: "Take the earliest visit" }).click();
    await page.waitForTimeout(400);
    const taken = await look(page);
    const two = await press(page, 2);
    await line(page, "larkspur").click();
    const closed = await look(page);
    return [
      [`no visit in time, and the late one still to be asked about: the rows are whole (${opened(one)})`, !one.folded && !taken.folded && taken.next === "2"],
      [`the owner's row: ${two.owner}`, /you took the earliest, on .+, \d+ days? late\.$/.test(two.owner)],
      [`the line: ${words(two, "larkspur")}, open: ${opened(two)}`, /· \$\d+ · picked, \d+ days? late$/.test(words(two, "larkspur")) && opened(two) === "larkspur"],
      // More than on a board with a visit in time: why it is late, and the row that this has opened.
      [`closed by the visitor: ${opened(closed)}; words ${two.words}`, opened(closed) === "" && two.words <= 290],
    ];
  });
  cases["fold-late"] = { ...late, custom: () => withSitesBack(late.custom) };

  // A limit that nothing fits, tried on the folded board: what comes of it stands right under the limit, and the lines say why. With the limit back
  // the tenant's page is asked again (Repair.workAgain keeps no answers without a time to ask about).
  cases["fold-limit"] = made(async (open) => {
    const { page } = await open(target);
    await step(page, 1);
    const two = await press(page, 2);
    await give(page, 100);
    const low = await look(page);
    await give(page, 400);
    const back = await look(page);
    return [
      [`nothing fits: ${low.result.slice(0, 60)}, ${low.gap} px under the owner's row; ${low.order}`, low.folded && low.result.startsWith("No visit fits your limit of $100. ") && low.gap >= 0 && low.gap <= 40 && low.order === NO_STEP],
      // In a scene a line has the price, and not the line of the price list.
      [`the lines: ${told(low)}`, ["larkspur", "tamarack"].every((id) => /^\$\d+ · over your limit$/.test(words(low, id))) && /^not usable: license expired/.test(words(low, "thriftwell"))],
      [`no time is left to ask the tenant about, and the line keeps what the page has answered: ${words(low, "tenant-door")}`, words(low, "tenant-door") === words(two, "tenant-door")],
      [`the limit back: step 2 is to be pressed again, on the whole board (${back.next}; ${back.order})`, two.folded && !back.folded && back.next === "2" && back.step2 && back.order === NO_STEP],
    ];
  });

  // A violation of the whole building: the visit is there with the first answer, and the board is folded once all have answered.
  cases["fold-whole"] = made(async (open) => {
    const { page } = await open(wholeBuilding);
    const during = [];
    const one = await press(page, 1, { onCard: async () => during.push(await look(page)) });
    return [
      [`while the cards come the rows are whole (${during.map((s) => s.folded)})`, during.length === contractors.length && during.every((s) => !s.folded && opened(s).split(",").length === 4)],
      [`then folded: ${one.order}`, one.folded && one.order === ORDER && words(one, "tenant-door") === "not needed"],
    ];
  });

  // Step 1 pressed again with a visit picked: the rows are whole while the contractors are asked and until the tenant's page is.
  cases["fold-again"] = made(async (open) => {
    const { page } = await open(target);
    await step(page, 1);
    await step(page, 2);
    const during = [];
    const one = await press(page, 1, { onCard: async () => during.push(await look(page)) });
    const two = one.next === "2" ? await press(page, 2) : one;
    return [
      [`whole at each card (${during.map((s) => s.folded)}), in the order of the steps: ${during[0]?.order}`, during.length === contractors.length && during.every((s) => !s.folded) && during[0].order === NO_STEP.replace("result,", "")],
      [`folded again with the visit (${two.next})`, two.folded && two.next === "3" && two.order === ORDER],
    ];
  });

  // The open chat asks a contractor on the folded board: its card opens the row.
  cases["fold-chat"] = made(async (open) => {
    const { page } = await open(target);
    await step(page, 1);
    await step(page, 2);
    await page.evaluate(() => { document.querySelector("#chat-panel").open = true; });
    await page.fill("#ns-input", "Ask Larkspur: Which days do you work?");
    await page.press("#ns-input", "Enter");
    await page.locator('.consent[data-asks="larkspur"]').waitFor({ timeout: 20_000 });
    const card = await look(page);
    await page.locator('.consent[data-asks="larkspur"] [data-d="decline"]').click();
    await idle(page);
    return [[`the card is in sight in the place of the decision, and its row stays folded: ${opened(card)}`, card.folded && opened(card) === "" && card.rows.larkspur.card]];
  });

  // The example run: the same folded board, the slider on it, the contractor's window in its row after the booking.
  cases["fold-example"] = made(async (open) => {
    const { page } = await open(null, { width: 1366, height: 768 });
    await page.evaluate(() => { location.hash = "#recorded-run"; });
    await page.waitForSelector("#recorded-run:not([hidden])");
    const slide = async (usd) => {
      await page.evaluate((v) => { const range = document.querySelector("#owner-limit-range"); range.value = v; range.dispatchEvent(new Event("input", { bubbles: true })); }, String(usd));
      await page.waitForTimeout(400);
      return look(page);
    };
    const one = await press(page, 1);
    await raiseLimit(page);
    const two = await press(page, 2);
    const low = await slide(50);
    const back = await slide(EXAMPLE.ownerLimitUsd);
    const booked = await press(page, 3);
    const recordedWindow = await page.evaluate(() => { const fold = document.querySelector("#about-booking"); return fold.querySelector(".example-window") && !fold.hidden && !fold.open ? "folded" : "not there"; });
    await page.click("#leave-example");
    await page.waitForTimeout(500);
    const left = await page.evaluate(() => document.querySelector("#board").hidden);
    return [
      [`folded, the row of the contractor that declined, too (${opened(two)}): ${told(two)}; ${two.order}`, two.folded && two.order === ORDER.replace(",about", "") && opened(two) === ""],
      [`words: ${one.words}, ${two.words}, eleven of them the way to ask a site that is not on the board, four the line that the sides are samples`, one.words <= 184 && two.words <= 207],
      [`another limit, $50: ${low.result.slice(0, 50)}, ${low.gap} px under the owner's row; and back`, low.folded && /^No (?:visit fits your limit of|offer fits) \$50\. /.test(low.result) && low.gap <= 40 && back.result === two.result],
      [`booked: the window of the recorded run has gone under “About this booking” (${recordedWindow}), and no row opens (${opened(booked)})`, Boolean(booked.booked) && opened(booked) === "" && recordedWindow === "folded"],
      ["the way out leaves no board", left],
    ];
  });

  // The contractor's window is closed with its cross, and step 3 is pressed at once, while the contractor's assistant and the site's still speak:
  // the press is kept, the row says that nothing was booked, and the step goes out by itself.
  for (const [w, size] of [[1366, { width: 1366, height: 768 }], [390, phone]]) {
    cases[`window-closed-${w}`] = made(async (open) => {
      // The visitor of by-hand.mjs books in every window that opens: not with a field that takes nothing.
      const { context, page } = await open(target, { ...size, init: [() => {
        if (["18081", "18082", "18084"].includes(location.port)) new MutationObserver(() => document.querySelector("input[name=phone]")?.setAttribute("disabled", "")).observe(document, { childList: true, subtree: true });
      }] });
      await step(page, 1);
      await step(page, 2);
      await router.control({ scenario: "window-closed", tag: null, tailMs: 1500, slow: { "Repairs website": 1500 } });
      const third = page.locator('#board [data-step="3"]');
      const hit = () => third[w === 390 ? "tap" : "click"]();
      const windows = [];
      context.on("page", (popup) => windows.push(popup));
      // The window with the visit in it: on a computer the press opens it, on a phone the card that the step brings.
      const visitCame = async (nth) => {
        if (w === 390) await page.locator("[data-open-window]").click({ timeout: 20_000 });
        for (let i = 0; i < 100 && windows.length < nth; i++) await page.waitForTimeout(100);
        return windows[nth - 1]?.waitForSelector("form", { timeout: 20_000 }).then(() => windows[nth - 1], () => null);
      };
      await hit();
      const win = await visitCame(1);
      await win.close();
      // As soon as the page has noticed: the runtime looks every half a second, and still listens for a second and a half.
      await page.waitForFunction(() => /Not booked/.test(document.querySelector('[data-party="larkspur"] .party-note').textContent), null, { timeout: 5000 });
      const before = await look(page);
      const ran = await page.evaluate(() => document.querySelector(".ns-inputbar").dataset.turnActive === "true");
      await hit();
      await page.waitForTimeout(150);
      const kept = await look(page);
      const next = await visitCame(2);
      await next?.click("button.cancel");
      await idle(page);
      const end = await look(page);
      return [
        [`the window closed, a message still runs (${ran}): the row: ${before.rows.larkspur.note}`, ran && /^Not booked: /.test(before.rows.larkspur.note)],
        [`the press is kept: "${kept.activity}" (${kept.pressed})`, kept.activity.includes(STARTS) && kept.pressed === "3"],
        [`and the step goes out by itself, with the visit in a window of its own (${windows.length})`, Boolean(next) && next !== win && windows.length === 2],
        [`nothing is booked (${end.booked}), and step 3 is next (${end.next})`, !end.booked && end.next === "3" && context.pages().length === 1],
      ];
    });
  }
  return cases;
}

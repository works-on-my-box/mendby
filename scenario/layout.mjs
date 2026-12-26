// The cases layout-…: where the board stands on the screen, what of it is in sight at each step, where the focus is, and
// what the list next to it shows. On the site with its trial model, as a first visitor has it.
import { byHand, plain, raiseLimit } from "./by-hand.mjs";

const SIZES = [[1440, 900], [1024, 768], [390, 844], [390, 664]];
const inSight = (b, h) => Boolean(b) && b.top >= -1 && b.bottom <= h + 1;
const span = (b) => `${b?.top}–${b?.bottom}`;
const cardsInSight = (cards) => cards.length > 0 && cards.every((c) => [c.card, ...c.buttons].every((b) => inSight(b, c.height)));

// What stands where on the screen now.
const where = async (page) => {
  const seen = await page.evaluate(() => {
    const box = (el) => {
      if (!el?.checkVisibility()) return null;
      const { left, top, right, bottom, width, height } = el.getBoundingClientRect();
      return { left: Math.round(left), top: Math.round(top), right: Math.round(right), bottom: Math.round(bottom), width: Math.round(width), height: Math.round(height), mid: Math.round((top + bottom) / 2) };
    };
    const text = (selector) => document.querySelector(selector)?.textContent ?? "";
    const boxes = { main: ".col-main", board: "#board", bar: "#plan-bar", limit: "#owner-limit", step1: '[data-step="1"]', contractors: '[data-row="contractors"]', tenant: '[data-row="tenant"]', step2: '[data-step="2"]',
      about: "#about-run", assistant: "#assistant", license: ".licence-check", result: "#board-result", answers: "#board-answers", log: "#ns-log", heading: "#board-heading" };
    return { plan: document.body.dataset.plan ?? null, height: innerHeight, width: innerWidth, page: document.documentElement.scrollWidth, scrollY: Math.round(scrollY),
      boxes: Object.fromEntries(Object.entries(boxes).map(([k, selector]) => [k, box(document.querySelector(selector))])),
      rows: [...document.querySelectorAll("#answer [data-violation]")].filter((el) => el.checkVisibility()).map((el) => ({ id: el.dataset.violation, box: box(el) })),
      link: text("#plan-bar button"), answers: text("#board-answers"), result: text("#board-result"), state: document.querySelector("#board-result")?.dataset.state ?? "",
      owner: text("#owner-status"), ownerState: document.querySelector('[data-row="owner"]')?.dataset.state, limit: document.querySelector("#owner-limit").value,
      focus: document.activeElement.id, focusStep: document.activeElement.dataset?.step ?? null };
  });
  return { ...seen, answers: plain(seen.answers), result: plain(seen.result) };
};

export function layoutCases(h) {
  const { target, contractors, ORIGINS } = h;
  const { give, made, step } = byHand(h);
  const layout = (run) => made((open) => run((width, height, more) => open(target, { width, height, own: false, plan: "press", limit: null, ...more })), { site: "trial" });
  const N = target.building.violations.length;
  const ALL = `← All ${N} in this list`;
  // One of the sample contractors has a license that has run out.
  const LINE = new RegExp(`^${contractors.length} answered: ${contractors.length - 1} usable, \\$\\d+–\\$\\d+; 1 not usable\\.$`);
  const example = async (page) => {
    await page.click('#board-sub a[href="#recorded-run"]');
    await page.waitForSelector("#recorded-run:not([hidden])");
    await page.waitForTimeout(300);
  };
  const cases = {};

  for (const [w, height] of SIZES) {
    const wide = w >= 1024;
    // Right after Plan the repair: the board in the main column under its violation, the limit and step 1 in one line and in
    // sight, the rest in the order a visitor needs it, and the focus in that order.
    cases[`layout-plan-${w}x${height}`] = layout(async (open) => {
      const { page } = await open(w, height);
      const g = await where(page);
      const b = g.boxes;
      const tabs = [];
      await page.focus("#board-heading");
      for (let i = 0; i < 14; i++) {
        await page.keyboard.press("Tab");
        tabs.push(await page.evaluate(() => {
          const el = document.activeElement;
          return { on: Boolean(el.closest("#board")), name: el.id || (el.dataset.step ? `step ${el.dataset.step}` : el.textContent.trim().slice(0, 24)), y: Math.round(el.getBoundingClientRect().top + scrollY) };
        }));
      }
      const onBoard = tabs.filter((t) => t.on);
      const order = ["limit", "contractors", "tenant", "step2", "about"].map((k) => b[k]?.top ?? NaN);
      return [
        [`the board is in the main column: ${b.board?.left}–${b.board?.right} of ${b.main?.left}–${b.main?.right}`, g.plan === "on" && b.board?.left === b.main?.left && b.board?.right === b.main?.right && (!wide || b.board.width >= 600)],
        [wide ? `the chat (${b.assistant?.left}) and the license check (${b.license?.left}) are beside the board, which ends at ${b.board?.right}` : `on a narrow screen the chat (${b.assistant?.top}) and the license check (${b.license?.top}) are below the board, which ends at ${b.board?.bottom}`,
          wide ? b.assistant?.left >= b.board?.right && b.license?.left >= b.board?.right : b.assistant?.top >= b.board?.bottom && b.license?.top >= b.board?.bottom],
        [`the list is folded to the violation of the board (${g.rows.map((r) => r.id).slice(0, 3)})`, g.rows.length === 1 && g.rows[0].id === target.violation.id],
        [`over it the way back: ${g.link}`, g.link === ALL && b.bar?.bottom <= g.rows[0]?.box.top],
        [`the violation (${span(g.rows[0]?.box)}) is over the limit (${b.limit?.top})`, g.rows[0]?.box.bottom <= b.limit?.top],
        [`the limit (${b.limit?.mid}) and step 1 (${b.step1?.mid}) are in one line`, Math.abs(b.limit?.mid - b.step1?.mid) <= 6 && b.step1.left >= b.limit.right],
        [`and both are in sight: ${span(b.limit)}, ${span(b.step1)} of ${g.height}`, inSight(b.limit, g.height) && inSight(b.step1, g.height)],
        [`from the top: the limit, the contractors, the tenant, the steps, what the run is made of (${order.join(" < ")})`, order.every((y, i) => !i || y > order[i - 1])],
        [`the samples and the model take one folded line (${b.about?.height} px)`, b.about?.height <= (wide ? 40 : 60)],
        [`no sideways scroll (${g.page} of ${g.width})`, g.page <= g.width],
        [`the focus goes down the board: ${onBoard.map((t) => t.name).join(" → ")}`, onBoard.length > 8 && onBoard.every((t, i) => !i || t.y >= onBoard[i - 1].y - 12)
          && onBoard.findIndex((t) => t.name === "step 1") === onBoard.findIndex((t) => t.name === "owner-limit") + 1],
      ];
    });

    // The whole path: every card in sight and in focus, no focus in the chat, what each step brought in sight, and the log of the calls.
    cases[`layout-path-${w}x${height}`] = layout(async (open) => {
      const { page } = await open(w, height);
      await page.fill("#owner-limit", "400");
      const one = await step(page, 1, { how: "enter" });
      const first = await where(page);
      await page.click("#about-run > summary");
      await page.locator("#see-calls").scrollIntoViewIfNeeded();
      const before = await where(page);
      await page.click("#see-calls");
      await page.waitForTimeout(400);
      const calls = await where(page);
      const two = await step(page, 2);
      const second = await where(page);
      const three = await step(page, 3);
      const third = await where(page);
      const steps = [one, two, three];
      const cards = steps.flatMap((s) => s.cards);
      const ends = [first, second, third];
      return [
        [`Enter in the limit's field starts step 1: ${one.cards.length} cards`, one.cards.length === contractors.length],
        [`each card is in sight with its buttons: ${cards.map((c) => `${c.party} ${span(c.card)}`).join(", ")}`, cardsInSight(cards)],
        [`the focus is on each card as it comes (${cards.filter((c) => c.focused).length} of ${cards.length})`, cards.length >= contractors.length + 2 && cards.every((c) => c.focused)],
        [`after Allow the focus is on the running step's line or on the next card: ${[...new Set(cards.filter((c) => c.kind === "card").map((c) => c.after.focus))].join(", ")}`, cards.filter((c) => c.kind === "card").every((c) => c.after.focus !== "BODY" && !c.after.chat)],
        [`and never in the chat's field (${JSON.stringify(steps.map((s) => s.inChat))})`, steps.every((s) => !s.inChat.includes("ns-input"))],
        [`under the steps after step 1: ${first.answers}`, LINE.test(first.answers) && first.boxes.answers.top >= first.boxes.step2.bottom],
        [`in sight: that line (${span(first.boxes.answers)}), the visit (${span(second.boxes.result)}), the booking (${span(third.boxes.result)}) of ${height}`,
          inSight(first.boxes.answers, height) && inSight(second.boxes.result, height) && second.state === "picked" && inSight(third.boxes.result, height) && third.state === "booked"],
        [wide ? `See every call: the log beside the board (${calls.boxes.log?.left}, ${calls.boxes.log?.top}), which has not moved (${before.boxes.board.top} → ${calls.boxes.board.top})` : `See every call: the log is in sight (${calls.boxes.log?.top})`,
          calls.boxes.log?.top >= -1 && calls.boxes.log.top <= height / 2 && (!wide || (calls.boxes.log.left >= calls.boxes.board.right && calls.boxes.board.top === before.boxes.board.top))],
        [`no sideways scroll at any step (${[...ends, calls].map((g) => g.page).join(", ")} of ${w})`, [...ends, calls].every((g) => g.page <= w)],
      ];
    });
  }

  // While a step runs, with one answer in: the board says how many it waits for, and nothing red.
  const waiting = (inExample) => layout(async (open) => {
    const { context, page } = await open(1440, 900);
    const [last, ...held] = [...contractors].reverse();
    const lines = [];
    let mid;
    if (inExample) {
      await example(page);
      await step(page, 1, { onCard: async () => lines.push(await where(page)) });
      mid = lines[1];
    } else {
      let go;
      const gate = new Promise((done) => { go = done; });
      for (const id of held) await context.route(`${ORIGINS[id]}/api/offer`, async (route) => { await gate; await route.continue(); });
      await page.fill("#owner-limit", "400");
      await page.click('[data-step="1"]');
      for (const id of contractors) await page.click(`[data-party="${id}"] .consent [data-d="allow"]`, { timeout: 20_000 });
      await page.waitForFunction((id) => document.querySelector(`[data-party="${id}"] .party-status`).textContent === "Not usable", last, { timeout: 20_000 });
      await page.waitForTimeout(300);
      mid = await where(page);
      go();
      await page.waitForFunction(() => document.querySelector(".ns-inputbar").dataset.turnActive === "false", null, { timeout: 30_000 });
      await page.waitForTimeout(500);
    }
    const end = await where(page);
    const left = (n) => `Waiting for ${n} more answer${n === 1 ? "" : "s"}.`;
    return [
      [`after the first answer: ${mid.answers}`, mid.answers === left(contractors.length - 1)],
      ...(inExample ? lines.slice(2).map((g, i) => [`after ${i + 2} answers: ${g.answers}`, g.answers === left(contractors.length - 2 - i)]) : []),
      [`nothing red yet: "${mid.result}" (${mid.state}), the owner's row "${mid.owner}" (${mid.ownerState})`, mid.state !== "no" && !/No visit fits/.test(mid.result) && mid.ownerState !== "no"],
      [`at the end: ${end.answers}`, inExample ? end.answers === "3 answered: 2 not usable; 1 declined." : LINE.test(end.answers)],
    ];
  });
  cases["layout-waiting"] = waiting(false);
  cases["layout-waiting-example"] = waiting(true);

  // The list and the board: the link over the violation, a search, another example of the day, the example run and the way out of it.
  cases["layout-list"] = layout(async (open) => {
    const { page } = await open(1440, 900);
    await give(page, 400);
    const link = page.locator("#plan-bar button");
    const seen = {};
    // What belongs to the list and not to the violation of the board: Show all, the choice of the apartment, the lines for the tenant.
    const ofList = () => page.evaluate(() => Object.fromEntries(["#show-all", "#your-apartment", "[data-on-board] .v-tenant"].map((selector) => [selector, Boolean(document.querySelector(selector)?.checkVisibility())])));
    const look = async (name) => { await page.waitForTimeout(400); seen[name] = { ...await where(page), live: await page.getAttribute("#answer", "aria-live"), ofList: await ofList() }; };
    const press = async (name) => { await link.click(); await look(name); };
    await look("planned");
    await press("list");
    const font = await page.evaluate(() => parseFloat(getComputedStyle(document.querySelector("#your-apartment")).fontSize));
    await page.waitForTimeout(1200);
    await look("listLater");
    await press("back");
    await page.fill("#q", target.building.label);
    await page.click('#search button[type="submit"]');
    await look("searched");
    await press("backAgain");
    // An example of the day in another building.
    const examples = await page.locator("#examples button").allTextContents();
    await page.locator("#examples button").nth(examples.findIndex((text) => text.split(" ")[0] !== target.building.address.housenumber)).click();
    await look("other");
    await press("backFromOther");
    await press("ownList");
    await press("beforeExample");
    await example(page);
    await look("example");
    await page.click("[data-example-exit]");
    await look("exited");
    const on = (g) => g.plan === "on" && g.boxes.board.left === g.boxes.main.left;
    const off = (g) => g.plan === "list" && g.boxes.board.left > g.boxes.main.right;
    const { planned, list, listLater, back, searched, backAgain, other, backFromOther, ownList, example: run, exited } = seen;
    return [
      [`after Plan the repair the board has the main column, and what belongs to the list is folded with it (${JSON.stringify(planned.ofList)})`, on(planned) && planned.rows.length === 1 && Object.values(planned.ofList).every((shown) => !shown)],
      [`the opened list has the choice of the apartment, in letters a phone does not zoom to (${font} px), and no Show all; the focus stays on the link (${list.focus})`, list.ofList["#your-apartment"] && !list.ofList["#show-all"] && font >= 16 && list.focus === "plan-list"],
      [`the link opens the whole list (${list.rows.length} of ${N}), the board beside it with the same limit (${list.limit}); the way back is "${list.link}"`, off(list) && list.rows.length === N && list.limit === "400" && list.link !== planned.link],
      [`the opened list is not read aloud whole: aria-live ${list.live}, later ${listLater.live}`, list.live === "off" && listLater.live === "polite"],
      ["the same button leads back: the board, its violation and the limit", on(back) && back.rows.length === 1 && back.limit === "400" && back.link === planned.link],
      [`a search for the same building opens its list (${searched.rows.length})`, off(searched) && searched.rows.length >= Math.min(N, 10) && searched.rows.length <= 11 && searched.limit === "400"],
      ["and back again", on(backAgain) && backAgain.rows.length === 1],
      [`an example of the day in another building: its list (${other.rows.length}), the board beside it`, off(other) && other.rows.length >= 1 && !other.rows.some((r) => r.id === target.violation.id) && other.limit === "400"],
      [`back to the board with another building in the list: the board names its violation itself (${backFromOther.rows.length} in the list)`, on(backFromOther) && backFromOther.rows.length === 0 && backFromOther.boxes.heading !== null],
      [`the link then opens the list of the board's own building (${ownList.rows.length} of ${N})`, off(ownList) && ownList.rows.length === N && ownList.limit === "400"],
      [`the example run: the board in the main column, one violation, "${run.link}"`, on(run) && run.rows.length === 1 && /^← All \d+ in this list$/.test(run.link)],
      [`the way out of it gives the board back as it was (${exited.plan}, limit ${exited.limit})`, on(exited) && exited.limit === "400"],
    ];
  });

  // The example run from an empty board, and out of it: the board is empty again, in its place, with the list open.
  cases["layout-example-no-plan"] = layout(async (open) => {
    const { page } = await open(1440, 900, { plan: null });
    const look = () => page.evaluate(() => {
      const shown = (selector) => Boolean(document.querySelector(selector)?.checkVisibility());
      return { plan: document.body.dataset.plan ?? null, bar: shown("#plan-bar"), board: shown("#board"), empty: shown(".board-empty"), side: Boolean(document.querySelector(".col-side #board")), cost: shown("#board-cost"), band: shown("#recorded-run"),
        rows: [...document.querySelectorAll("#answer [data-violation]")].filter((el) => el.checkVisibility()).length, focus: document.activeElement.id };
    });
    const before = await look();
    await page.evaluate(() => { location.hash = "#recorded-run"; });
    await page.waitForSelector("#recorded-run:not([hidden])");
    await page.waitForTimeout(300);
    const on = await look();
    await page.click("[data-example-exit]");
    await page.waitForTimeout(400);
    const off = await look();
    return [
      [`before it: the empty board beside the list, no link over the list (${JSON.stringify(before)})`, before.plan === null && !before.bar && !before.board && before.empty && before.side && before.rows === Math.min(N, 10)],
      [`in it: the board in the main column, one violation, the example's band with the focus (${JSON.stringify(on)})`, on.plan === "on" && on.bar && on.board && !on.empty && !on.side && on.rows === 1 && on.band && on.focus === "recorded-run"],
      [`after it all is as it was, with no line on what a missed date can cost (${JSON.stringify(off)})`, off.plan === null && !off.bar && !off.board && off.empty && off.side && off.rows === Math.min(N, 10) && !off.cost && off.focus === "q"],
    ];
  });

  // The example run on a phone: its band and step 1 in sight at once, and what each step brought too.
  cases["layout-example-phone"] = layout(async (open) => {
    const { page } = await open(390, 664);
    await example(page);
    const start = await where(page);
    const band = await page.evaluate(() => { const { top, bottom } = document.querySelector("#recorded-run").getBoundingClientRect(); return { top: Math.round(top), bottom: Math.round(bottom) }; });
    const cards = [];
    const ends = [];
    for (const n of [1, 2, 3]) {
      if (n === 2) await raiseLimit(page);
      cards.push(...(await step(page, n)).cards);
      ends.push(await where(page));
    }
    return [
      [`the example's band (${span(band)}) and step 1 (${span(start.boxes.step1)}) are in sight of ${start.height}`, inSight(band, start.height) && inSight(start.boxes.step1, start.height) && start.focus === "recorded-run"],
      [`each card is in sight with its buttons: ${cards.map((c) => `${c.party} ${span(c.card)}`).join(", ")}`, cardsInSight(cards)],
      [`in sight: the line of the answers (${span(ends[0].boxes.answers)}) and the limit that helps (${span(ends[0].boxes.result)}), the visit (${span(ends[1].boxes.result)}), the booking (${span(ends[2].boxes.result)})`,
        inSight(ends[0].boxes.answers, 664) && inSight(ends[0].boxes.result, 664) && inSight(ends[1].boxes.result, 664) && inSight(ends[2].boxes.result, 664) && ends[2].state === "booked"],
    ];
  });

  // Every request declined on a phone: no result to say, and in sight a contractor's line that its request was not sent.
  cases["layout-declined-phone"] = layout(async (open) => {
    const { page } = await open(390, 664);
    await page.fill("#owner-limit", "400");
    const { cards } = await step(page, 1, { answer: "decline" });
    const end = await where(page);
    const notes = await page.evaluate(() => [...document.querySelectorAll("#contractor-cards .party-note")].map((el) => { const { top, bottom } = el.getBoundingClientRect(); return { text: el.textContent, top: Math.round(top), bottom: Math.round(bottom) }; }));
    return [
      [`the line of the refusal is in sight: ${notes.map((n) => `${n.text} ${span(n)}`).join("; ")}`, cards.length === contractors.length && notes.every((n) => n.text === "Declined: this request was not sent.") && notes.some((n) => inSight(n, 664))],
      [`nothing red, and the focus is on step 1 (${end.focusStep})`, end.state !== "no" && end.focusStep === "1"],
    ];
  });
  return cases;
}

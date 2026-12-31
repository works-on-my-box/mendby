// The cases layout-…: where the board stands on the screen, what of it is in sight at each step, where the focus is, and
// what the list next to it shows. On the site with its trial model, as a first visitor has it.
import { byHand, oneByOne, plain, raiseLimit } from "./by-hand.mjs";
import { pressExample } from "./press-plan.mjs";

const SIZES = [[1440, 900], [1024, 768], [390, 844], [390, 664]];
const inSight = (b, h) => Boolean(b) && b.top >= -1 && b.bottom <= h + 1;
const span = (b) => `${b?.top}–${b?.bottom}`;
// What the board says of the visit: its scene, or its own lines where there is none, such as with another offer that fits.
const head = (g) => g.boxes.now ?? g.boxes.result;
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
      about: "#about-run", assistant: "#assistant", license: ".licence-check", result: "#board-result", answers: "#board-answers", log: "#ns-log", heading: "#board-heading",
      notice: "#notice", now: "#now", raise: '#now [data-choice="limit"]', step3: '[data-step="3"]', gets: "#book-gets", journal: "#journal", bars: "#run-bar", steps: ".steps", leave: "#leave-example" };
    return { plan: document.body.dataset.plan ?? null, height: innerHeight, width: innerWidth, page: document.documentElement.scrollWidth, scrollY: Math.round(scrollY),
      boxes: Object.fromEntries(Object.entries(boxes).map(([k, selector]) => [k, box(document.querySelector(selector))])),
      rows: [...document.querySelectorAll("#answer [data-violation]")].filter((el) => el.checkVisibility()).map((el) => ({ id: el.dataset.violation, box: box(el) })),
      onDesk: /violation (\d+)/.exec(text("#notice"))?.[1] ?? null, link: text("#plan-bar button"), title: text("#now:not([hidden]) .now-title"), answers: text("#board-answers"), result: window.boardSays(), state: document.querySelector("#board-result")?.dataset.state ?? "",
      owner: text("#owner-status"), ownerState: document.querySelector('[data-row="owner"]')?.dataset.state, limit: document.querySelector("#owner-limit").value,
      focus: document.activeElement.id, focusStep: document.activeElement.dataset?.step ?? null };
  });
  return { ...seen, title: plain(seen.title), answers: plain(seen.answers), result: plain(seen.result) };
};

export function layoutCases(h) {
  const { target, contractors, ORIGINS, EXAMPLE } = h;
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
    // Right after Plan the repair: the board is the desk (desk.css). The city's order and under it the limit; beside them, on a phone under
    // them, what is to be done now with its one button, step 1, all in sight; under that the contractors and the tenant, and no button of a
    // step whose turn has not come. The list of what has left the page: on a wide screen beside them, on others under them. The focus goes
    // from the limit to step 1 and on.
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
      const order = [...(wide ? [] : ["notice", "limit"]), "now", "contractors", "tenant", ...(wide ? [] : ["journal"]), "about"].map((k) => b[k]?.top ?? NaN);
      const under = b.bars?.bottom ?? 0; // the bar that stays at the top of the desk
      return [
        [`the board is in the main column: ${b.board?.left}–${b.board?.right} of ${b.main?.left}–${b.main?.right}`, g.plan === "on" && b.board?.left === b.main?.left && b.board?.right === b.main?.right && (!wide || b.board.width >= 600)],
        [`the chat (${b.assistant?.top}) and the license check (${b.license?.top}) are below the board, which ends at ${b.board?.bottom}`, b.assistant?.top >= b.board?.bottom && b.license?.top >= b.board?.bottom],
        [`the list is put away, and the city's order is on the desk (violation ${g.onDesk})`, !g.rows.length && g.onDesk === target.violation.id && Boolean(b.notice)],
        [`over it the way back: ${g.link}`, g.link === ALL && b.bar?.bottom <= b.notice?.top + 2 && b.bar.top >= under - 1],
        [`the limit (${span(b.limit)}) is under the order (${span(b.notice)}), and what is to be done now (${span(b.now)}), with step 1 in it (${span(b.step1)}), ${wide ? "beside them" : "under the limit"}`, b.limit?.top >= b.notice?.bottom
          && (wide ? b.now?.left >= Math.max(b.notice?.right, b.limit?.right) : b.now?.top >= b.limit?.bottom) && b.step1?.top >= b.now.top && b.step1.bottom <= b.now.bottom && b.step1.left >= b.now.left && b.step1.right <= b.now.right],
        // On the lowest phone the limit is in sight and the block of what comes next begins there; its button is right under the edge.
        [`and both are in sight: ${span(b.limit)}, ${span(b.step1)} of ${g.height}, under the bar (${under}); what comes next: ${span(b.now)}`, inSight(b.limit, g.height) && b.limit.top >= under && (height > 700 ? inSight(b.step1, g.height) : b.now?.top < g.height && b.step1?.bottom <= g.height + 140)],
        [`what has left the page (${b.journal?.left}, ${span(b.journal)}) is ${w >= 1200 ? "beside them, in sight" : "under them"}`, w >= 1200 ? b.journal?.left >= b.contractors?.right && inSight(b.journal, g.height) : b.journal?.top >= b.tenant?.bottom],
        [`no button of the steps that are to come (${span(b.step2)}, ${span(b.step3)})`, !b.step2 && !b.step3],
        [`from the top: ${wide ? "" : "the order, the limit, "}what is to be done now, the contractors, the tenant, ${w >= 1200 ? "" : "what has left the page, "}what the run is made of (${order.join(" < ")})`, order.every((y, i) => !i || y > order[i - 1])],
        [`the samples and the model take one folded line (${b.about?.height} px)`, b.about?.height <= (wide ? 40 : 60)],
        [`no sideways scroll (${g.page} of ${g.width})`, g.page <= g.width],
        [`the focus goes from the limit to step 1, the way to the example and on to the sites: ${onBoard.map((t) => t.name).join(" → ")}`, onBoard.length > 7
          && /(?:^| )owner-limit See an example run step 1 localhost:/.test(onBoard.map((t) => t.name).join(" "))],
      ];
    });

    // The whole path: every card in sight and in focus, no focus in the chat, what each step brought in sight, and the log of the calls.
    cases[`layout-path-${w}x${height}`] = layout(async (open) => {
      const { page } = await open(w, height);
      await page.fill("#owner-limit", "400");
      const one = await step(page, 1, { how: "enter" });
      const first = await where(page);
      await page.click("#about-run > summary");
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
        [`the focus is on each card as it comes (${cards.filter((c) => c.focused).length} of ${cards.length})`, cards.length >= contractors.length + (w < 700 ? 2 : 1) && cards.every((c) => c.focused)], // the tenant's, and on a phone the one that opens the contractor's window
        [`after Allow the focus is on the running step's line or on the next card: ${cards.filter((c) => c.kind === "card").map((c) => `${c.party} ${c.after.focus}`).join(", ")}`, cards.filter((c) => c.kind === "card").every((c) => c.after.focus !== "BODY" && !c.after.chat)],
        [`and never in the chat's field (${JSON.stringify(steps.map((s) => s.inChat))})`, steps.every((s) => !s.inChat.includes("ns-input"))],
        [`read out after step 1, as the name of the place that the focus has come to (step ${first.focusStep}): ${first.title}`, LINE.test(first.title) && first.focusStep === "2"],
        [`the step that goes on is in sight each time: step 2 (${span(first.boxes.step2)}), step 3 (${span(second.boxes.step3)}) of ${height}`, inSight(first.boxes.step2, height) && inSight(second.boxes.step3, height)],
        [`the head of the visit (${span(head(second))}) and of the booking (${span(head(third))}) is in sight, where it fits over the button of the next step (${span(second.boxes.step3)})`,
          [second, third].every((g) => {
            const bar = g.boxes.bars?.bottom ?? 0;
            // The button has under it what its press lets out, and that is to be read before the press.
            const { step3, gets } = g.boxes;
            const high = !g.boxes.now && step3 ? gets.bottom - head(g).top > height - bar : false;
            return (high ? step3.top >= bar && inSight(step3, height) && inSight(gets, height) : head(g)?.top >= bar - 1) && head(g).top <= height / 2;
          }) && second.state === "picked" && third.state === "booked"],
        [`See every call: the log is in sight (${calls.boxes.log?.top}, under the bar: ${calls.boxes.bars?.bottom ?? 0})`, calls.boxes.log?.top >= (calls.boxes.bars?.bottom ?? 0) - 1 && calls.boxes.log.top <= height / 2],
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
      await oneByOne(page);
      for (const id of contractors) await page.click(`.consent[data-asks="${id}"] [data-d="allow"]`, { timeout: 20_000 });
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
      [`at the end: ${end.answers || end.title}`, inExample ? end.answers === "3 answered: 2 not usable; 1 declined." : LINE.test(end.title)],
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
    await pressExample(page, examples.findIndex((text) => text.split(" ")[0] !== target.building.address.housenumber));
    await page.waitForSelector("#answer [data-selected]");
    await look("other");
    await press("backFromOther");
    await press("ownList");
    await press("beforeExample");
    await example(page);
    await look("example");
    await page.click("#leave-example");
    await look("exited");
    const on = (g) => g.plan === "on" && g.boxes.board.left === g.boxes.main.left;
    const off = (g) => g.plan === "list" && g.boxes.board.left > g.boxes.main.right;
    const { planned, list, listLater, back, searched, backAgain, other, backFromOther, ownList, example: run, exited } = seen;
    return [
      [`after Plan the repair the board has the main column, and what belongs to the list is folded with it (${JSON.stringify(planned.ofList)})`, on(planned) && !planned.rows.length && planned.onDesk === target.violation.id && Object.values(planned.ofList).every((shown) => !shown)],
      [`the opened list has the choice of the apartment, in letters a phone does not zoom to (${font} px), and no Show all; the focus stays on the link (${list.focus})`, list.ofList["#your-apartment"] && !list.ofList["#show-all"] && font >= 16 && list.focus === "plan-list"],
      [`the link opens the whole list (${list.rows.length} of ${N}), the board beside it with the same limit (${list.limit}); the way back is "${list.link}"`, off(list) && list.rows.length === N && list.limit === "400" && list.link !== planned.link],
      [`the opened list is not read aloud whole: aria-live ${list.live}, later ${listLater.live}`, list.live === "off" && listLater.live === "polite"],
      ["the same button leads back: the board, its violation and the limit", on(back) && !back.rows.length && back.onDesk === target.violation.id && back.limit === "400" && back.link === planned.link],
      [`a search for the same building opens its list (${searched.rows.length})`, off(searched) && searched.rows.length >= Math.min(N, 10) && searched.rows.length <= 11 && searched.limit === "400"],
      ["and back again", on(backAgain) && !backAgain.rows.length && backAgain.onDesk === target.violation.id],
      [`an example of the day in another building: its list (${other.rows.length}), the board beside it`, off(other) && other.rows.length >= 1 && !other.rows.some((r) => r.id === target.violation.id) && other.limit === "400"],
      [`back to the board with another building in the list: its own violation is on the desk (${backFromOther.onDesk})`, on(backFromOther) && !backFromOther.rows.length && backFromOther.onDesk === target.violation.id && backFromOther.boxes.notice !== null],
      [`the link then opens the list of the board's own building (${ownList.rows.length} of ${N})`, off(ownList) && ownList.rows.length === N && ownList.limit === "400"],
      [`the example run: its own violation on the desk (${run.onDesk}), and the way out of it in the bar in place of the link to the list`, on(run) && !run.rows.length && run.onDesk === EXAMPLE.violationId && !run.boxes.bar && inSight(run.boxes.leave, 900)],
      [`the way out of it gives the board back as it was (${exited.plan}, limit ${exited.limit}, violation ${exited.onDesk})`, on(exited) && exited.limit === "400" && exited.onDesk === target.violation.id && !exited.boxes.leave],
    ];
  });

  // The example run from an empty board, and out of it: the board is empty again, in its place, with the list open.
  cases["layout-example-no-plan"] = layout(async (open) => {
    const { page } = await open(1440, 900, { plan: null });
    const look = () => page.evaluate(() => {
      const shown = (selector) => Boolean(document.querySelector(selector)?.checkVisibility());
      return { plan: document.body.dataset.plan ?? null, bar: shown("#plan-bar"), board: shown("#board"), side: Boolean(document.querySelector(".col-side #board")), cost: shown("#board-cost"), label: shown('.mode[data-mode="recording"]'), hero: shown(".hero"),
        rows: [...document.querySelectorAll("#answer [data-violation]")].filter((el) => el.checkVisibility()).length, focus: document.activeElement.id };
    });
    const before = await look();
    await page.evaluate(() => { location.hash = "#recorded-run"; });
    await page.waitForSelector("#recorded-run:not([hidden])");
    await page.waitForTimeout(300);
    const on = await look();
    await page.click("#leave-example");
    await page.waitForTimeout(400);
    const off = await look();
    return [
      [`before it: no board yet, no link over the list (${JSON.stringify(before)})`, before.plan === null && !before.bar && !before.board && before.side && before.rows === Math.min(N, 10) && !before.label],
      [`in it: the desk in the main column in place of the list and of the first screen, and over it that this is a recording (${JSON.stringify(on)})`, on.plan === "on" && on.board && !on.side && !on.rows && !on.bar && on.label && !on.hero],
      [`after it all is as it was, with no line on what a missed date can cost (${JSON.stringify(off)})`, off.plan === null && !off.bar && !off.board && off.side && off.rows === Math.min(N, 10) && !off.cost && off.focus === "q"],
    ];
  });

  // The example run on a phone: that it is a recording, and each card, the limit that helps and step 3, in sight as they come.
  cases["layout-example-phone"] = layout(async (open) => {
    const { page } = await open(390, 664);
    await example(page);
    const label = await page.evaluate(() => { const { top, bottom } = document.querySelector('.mode[data-mode="recording"]').getBoundingClientRect(); return { top: Math.round(top), bottom: Math.round(bottom) }; });
    const cards = [];
    const ends = [];
    for (const n of [1, 2, 3]) {
      if (n === 2) await raiseLimit(page);
      cards.push(...(await step(page, n)).cards);
      ends.push(await where(page));
    }
    const [offers, picked, booked] = ends;
    return [
      [`its label (${span(label)}) is in sight from the start`, inSight(label, 664)],
      // None after Book this visit: its press is the yes.
      [`each card is in sight with its buttons: ${cards.map((c) => `${c.party} ${span(c.card)}`).join(", ")}`, cardsInSight(cards) && cards.length === 4],
      [`in sight: the limit that helps (${span(offers.boxes.raise)}), step 3 (${span(picked.boxes.step3)}), the head of the booking (${span(booked.boxes.now)})`,
        inSight(offers.boxes.raise, 664) && offers.state === "no" && inSight(picked.boxes.step3, 664) && picked.state === "picked" && booked.boxes.now?.top >= 0 && booked.boxes.now.top < 332 && booked.state === "booked"],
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

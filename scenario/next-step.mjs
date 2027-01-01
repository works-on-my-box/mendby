// The cases next-…: a step pressed while the message before it still runs. An answer is on the board as soon as its site has given
// it, and the next step can be pressed then; the message ends later, when the last contractor has answered or the assistant has said its
// words after a Decline (one to three seconds on a real model, tailMs and slow of the scripted one here). Such a press is kept, the page
// says so at once, and the step goes out by itself when the message has ended: the next step (next-answers, next-words), the same one
// after a Decline (next-declined), step 1 under a question of the open chat (next-chat), and in the example run (next-example). A second
// press of the same step asks nobody twice (next-twice), nor answers the card that has come meanwhile (next-same-spot), and what is
// kept goes to no other board (next-elsewhere, next-locked).
import { byHand, idle, oneByOne, raiseLimit } from "./by-hand.mjs";
import { alone } from "./desk.mjs";
import { pressPlan } from "./press-plan.mjs";

const CARD = "#board .consent";
const TAIL_MS = 2500;
const BOOKED = /^(LK|TM)B-[0-9A-F]{6}$/;
const STARTS = (n) => `“${["Ask the contractors", "Ask the tenant's page", "Book this visit"][n - 1]}” starts as soon as the assistant finishes this one.`;

const look = (page) => page.evaluate(async () => {
  const { Board } = await import("/js/board.js");
  const board = document.querySelector("#board");
  const steps = [...board.querySelectorAll("[data-step]")];
  const line = (selector) => [...document.querySelectorAll(selector)].filter((el) => el.checkVisibility()).map((el) => el.innerText).join(" ");
  // The board says it in the scene, or in its own lines.
  const box = [...document.querySelectorAll("#now p, #board-activity, #board-message")].find((el) => el.checkVisibility() && el.innerText.includes(" starts as soon as "))?.getBoundingClientRect();
  return { running: document.querySelector(".ns-inputbar").dataset.turnActive === "true" || Boolean(Board.example?.busy), said: line("#now .now-note, #board-activity, #board-message"), inSight: Boolean(box) && box.top >= 0 && box.bottom <= innerHeight + 1,
    pressed: steps.filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => Number(b.dataset.step)), sent: [...document.querySelectorAll("#ns-msgs .ns-msg.user")].map((m) => Number(m.dataset.stepMessage ?? 0)),
    cards: [...document.querySelectorAll("#board .consent")].map((el) => el.dataset.asks), next: board.dataset.next, booked: board.dataset.booked ?? "", receipt: board.dataset.receipt ?? "", limit: document.querySelector("#owner-limit").value,
    result: window.boardSays() };
});
const waits = (s, n) => s.running && s.said.includes(STARTS(n)) && s.pressed.join() === String(n);
const waitsNot = (s) => !/ starts as soon as /.test(s.said) && !s.pressed.length;
const ended = async (page) => {
  await idle(page);
  return look(page);
};
// Presses a step in the moment it can be pressed, as somebody does whose finger is on it already. Resolves to whether a message ran then;
// a step that can never be pressed ends the case, and not only this line of it.
// It is kept in the page's own window: a promise that evaluate() waits for is dropped, with what would keep it, when the machine is busy.
const atOnce = async (page, n) => {
  await page.evaluate((step) => {
    window.atOnce = { ...window.atOnce, [step]: null };
    const press = () => {
      const button = document.querySelector(`#board [data-step="${step}"]`);
      if (!button || button.disabled) return false;
      window.atOnce[step] = { running: document.querySelector(".ns-inputbar").dataset.turnActive === "true" };
      button.click();
      return true;
    };
    if (press()) return;
    const watch = new MutationObserver(() => { if (!window.atOnce[step] && press()) watch.disconnect(); });
    watch.observe(document.querySelector("#board"), { subtree: true, childList: true, attributes: true, attributeFilter: ["disabled"] });
  }, n);
  await page.waitForFunction((step) => window.atOnce[step], n, { timeout: 40_000 });
  return page.evaluate((step) => window.atOnce[step].running, n);
};

export function nextStepCases(h) {
  const { ORIGINS, BROWSER, EXAMPLE, router, target, wholeBuilding, contractors } = h;
  const { give, made } = byHand(h);
  const phone = { width: 390, height: 844, device: { hasTouch: true, ...(BROWSER === "firefox" ? {} : { isMobile: true }) } };
  const button = (page, n) => page.locator(`#board [data-step="${n}"]`);
  // The next card, whose it is, answered; "none" when none comes.
  const answer = async (page, said, { timeout = 12_000, touch = false } = {}) => {
    const card = page.locator(CARD).first();
    if (!await card.waitFor({ timeout }).then(() => true, () => false)) return "none";
    if (said !== "all") await oneByOne(page, { wait: false });
    const party = await card.evaluate((el) => el.dataset.asks);
    await card.locator(`button[data-d="${said}"]`)[touch ? "tap" : "click"]();
    return party;
  };
  // Whether the card of a step that was kept comes by itself; when the press was lost, the step is pressed again, for the rest of the case.
  const cameBy = async (page, n) => {
    const card = page.locator(CARD).first();
    if (await card.waitFor({ timeout: 6000 }).then(() => true, () => false)) return true;
    await idle(page);
    await button(page, n).click();
    await card.waitFor({ timeout: 12_000 });
    return false;
  };
  const openWindow = (page) => page.locator("#board [data-open-window]").click({ timeout: 20_000 }).then(() => true, () => false);
  // How often each site was asked for an offer, an answer or a booking.
  const asked = (context) => {
    const n = {};
    context.on("request", (q) => {
      const [id] = Object.entries(ORIGINS).find(([, origin]) => q.url().startsWith(`${origin}/api/`)) ?? [];
      if (id && q.method() === "POST") n[`${id} ${q.url().split("/").at(-1)}`] = (n[`${id} ${q.url().split("/").at(-1)}`] ?? 0) + 1;
    });
    return n;
  };
  const cases = {};

  // Step 2 pressed with the first offers in while Thriftwell's assistant is still at its own: step 1 ends there and asks nobody to wait for
  // it. And step 3 with the tenant's answer.
  cases["next-answers"] = made(async (open) => {
    const { page } = await open(target);
    await router.control({ slow: { Thriftwell: TAIL_MS } });
    await button(page, 1).click();
    const [early] = await Promise.all([atOnce(page, 2), answer(page, "all")]);
    await page.waitForTimeout(100);
    const kept = await look(page);
    const two = await cameBy(page, 2);
    const second = await look(page);
    // A site that has not answered has No price on its sheet once the step has ended.
    const offers = await page.locator('#contractor-cards [data-party]:is([data-state="yes"], [data-state="answer"], [data-state="no"])')
      .filter({ hasNot: page.locator(".party-status", { hasText: /^No price$/ }) }).count();
    const note = await page.locator('#contractor-cards [data-party="thriftwell"] .party-note').textContent();
    const [, door] = await Promise.all([atOnce(page, 3), answer(page, "allow")]);
    const three = await cameBy(page, 3);
    const asks = await answer(page, "decline");
    const end = await ended(page);
    return [
      [`step 2 pressed while a site still reads (${early}): nothing waits for that site ("${kept.said}", ${kept.pressed.length} pressed), and step 2 goes out (${second.sent})`, early && waitsNot(kept) && second.sent.join() === "1,2"],
      [`by itself (${two}), with the ${offers} answers that are in: a card for ${second.cards}; and the row of the third says so: ${note}`, two && second.cards.join() === "tenant-door" && offers >= 1 && offers < contractors.length && waitsNot(second)
        && note === "Had not answered when you went on. Ask the contractors again."],
      [`step 3 pressed in the moment the tenant's page has answered: a card for ${asks} (${three})`, three && door === "tenant-door" && contractors.includes(asks)],
      [`one message for each step (${end.sent}), and nothing waits at the end`, end.sent.join() === "1,2,3" && waitsNot(end) && end.next === "3"],
    ];
  });

  // Every partner has answered, and the assistant still says its words: step 1, at once step 2; step 2, at once step 3.
  cases["next-words"] = made(async (open) => {
    const { page } = await open(target);
    const out = [];
    await router.control({ scenario: "own-action-too", tailMs: TAIL_MS });
    await button(page, 1).click();
    for (const [n, said] of [[2, "all"], [3, "allow"]]) {
      // Step 2 can be pressed from the first offer that fits on, and ends step 1 then (next-answers): here it is pressed with all of them in.
      if (n === 2) await answer(page, said);
      if (n === 2) await page.waitForFunction(() => [...document.querySelectorAll("#contractor-cards .party-status")].every((el) => el.textContent !== "Waiting"), null, { timeout: 20_000 });
      const [ran] = await Promise.all([atOnce(page, n), n === 2 ? null : answer(page, said)]);
      await page.waitForTimeout(n === 2 ? 600 : 100);
      const kept = await look(page);
      const came = await cameBy(page, n);
      const card = await look(page);
      out.push([`step ${n - 1} has its answers and step ${n} is pressed at once (a message ran: ${ran}): the board says "${kept.said}", its button is pressed (${kept.pressed})`, ran && waits(kept, n) && kept.sent.length === n - 1],
        [`and it goes out by itself (${came}): a card for ${card.cards}`, came && card.cards.length === 1 && waitsNot(card)]);
    }
    await answer(page, "decline");
    const end = await ended(page);
    return [...out, [`one message for each step (${end.sent})`, end.sent.join() === "1,2,3" && waitsNot(end)]];
  });

  // The same step again at once after a Decline, for each step, with the mouse and with a finger.
  for (const [width, device] of [[1366, { width: 1366, height: 900 }], [390, phone]]) {
    cases[`next-declined-${width}`] = made(async (open) => {
      const { context, page } = await open(target, device);
      const how = { touch: width === 390 };
      // The visitor's own press of step 3 is a yes, and brings no card to decline (book-declined-…): here the page presses it.
      const press = (n) => (n === 3 ? button(page, n).evaluate((b) => b.click()) : button(page, n)[how.touch ? "tap" : "click"]());
      const sent = asked(context);
      await router.control({ tailMs: TAIL_MS });
      const out = [];
      // The step is pressed right after the Decline; its next card is there when this is over.
      const again = async (n, who) => {
        await press(n);
        await page.waitForTimeout(100);
        const kept = await look(page);
        const came = await cameBy(page, n);
        const card = await look(page);
        out.push([`step ${n} at once after a Decline on ${who}: the board says "${kept.said}" in sight (${kept.inSight}), and its button is pressed (${kept.pressed})`, waits(kept, n) && kept.inSight],
          [`and it goes out by itself (${came}): a card for ${card.cards}`, came && card.cards.length === 1 && waitsNot(card)]);
      };
      await press(1);
      for (const party of contractors) if (await answer(page, "decline", how) !== party) throw new Error(`no card for ${party}`);
      await again(1, "each contractor");
      await answer(page, "all", how);
      await idle(page);
      await press(2);
      await answer(page, "decline", how);
      await again(2, "the tenant's page");
      await answer(page, "allow", how);
      const picked = await ended(page);
      await router.control({ scenario: "changed-word", tailMs: TAIL_MS }); // a card of the site's own request, whatever the assistant makes of it
      await press(3);
      const party = await answer(page, "decline", how);
      await again(3, party);
      const second = await answer(page, "decline", how);
      await again(3, `${second} once more`);
      const third = await answer(page, "allow", how);
      if (how.touch) await openWindow(page); // on a computer that Allow opens it
      const end = await ended(page);
      return [...out,
        [`booked at the end (${end.booked}) with the contractor asked each time (${[party, second, third]}), on the receipt of step 2`, BOOKED.test(end.booked) && end.receipt === picked.receipt && party === second && second === third],
        [`one message for each press (${end.sent}), and each site asked once: ${JSON.stringify(sent)}`, end.sent.join() === "1,1,2,2,3,3,3" && Object.values(sent).every((n) => n === 1) && Object.keys(sent).filter((k) => k.endsWith(" book")).length === 1],
      ];
    });
  }

  // Two presses of a step for one, before its card and on it, with no Decline: one message, one card, one booking; of step 3, whose press is the
  // yes, no card and one window.
  cases["next-twice"] = made(async (open) => {
    const { context, page } = await open(target);
    const sent = asked(context);
    let windows = 0;
    context.on("page", () => { windows += 1; });
    await router.control({ tailMs: TAIL_MS, slow: { "Repairs website": 500, "yes or no": 500 } });
    const lines = [];
    const cards = [];
    for (const n of [1, 2, 3]) {
      await button(page, n).dblclick();
      if (n < 3) await page.locator(CARD).first().waitFor({ timeout: 12_000 });
      // The button of a step that runs is not in sight: a press on it by a script or an extension of the browser.
      const press = () => button(page, n).evaluate((b) => b.click());
      await press();
      await page.waitForTimeout(100);
      lines.push(await look(page));
      if (n < 3) cards.push(await answer(page, n === 1 ? "all" : "allow"));
      // Once more while its answers are waited for; step 1 can always be pressed.
      if (n === 1) await press();
      lines.push(await look(page));
      await idle(page);
    }
    const end = await look(page);
    return [
      [`no line and no pressed button for a second press (${lines.map((s) => s.pressed.length)})`, lines.every(waitsNot)],
      [`one message for each step (${end.sent}), a card for the first two (${cards}), a window for the last (${windows})`, end.sent.join() === "1,2,3" && cards.join() === `${contractors[0]},tenant-door` && windows === 1 && !end.cards.length],
      [`each site asked once: ${JSON.stringify(sent)}; one booking (${end.booked})`, Object.keys(sent).filter((k) => / (offer|answer|book)$/.test(k)).length === contractors.length + 2 && Object.values(sent).every((n) => n === 1) && BOOKED.test(end.booked)],
    ];
  });

  // Book this visit pressed once more in the moment in which its message has ended and the booking that its window gave is not on the board yet, a
  // few milliseconds: what the page does at such a press, done here in just that moment. No second window, no second message, one booking.
  cases["next-third-press"] = made(async (open) => {
    const { context, page } = await open(target);
    const sent = asked(context);
    await button(page, 1).click();
    await answer(page, "all");
    await idle(page);
    await button(page, 2).click();
    await answer(page, "allow");
    await idle(page);
    await page.evaluate(async () => {
      const { Board } = await import("/js/board.js");
      const { repair } = await import("/js/page.js");
      const { open: own } = window;
      window.opened = 0;
      window.open = (...given) => { window.opened += 1; return own.apply(window, given); };
      const bar = document.querySelector(".ns-inputbar");
      // The page's own watch on the message is older than this one, and has begun to end the step by now.
      new MutationObserver(() => {
        if (bar.dataset.turnActive === "true" || window.pressedAt || !window.opened) return;
        window.pressedAt = { step: Board.turnStep, running: Board.running, booked: Boolean(repair.booking) };
        Board.allowBooking();
        Board.press(3);
      }).observe(bar, { attributes: true, attributeFilter: ["data-turn-active"] });
    });
    await button(page, 3).click();
    await page.waitForFunction(() => window.pressedAt, null, { timeout: 30_000 });
    await page.waitForTimeout(2500);
    const end = await look(page);
    const { at, opened, card } = await page.evaluate(() => ({ at: window.pressedAt, opened: window.opened, card: document.querySelectorAll("#board .consent, #board .window-card").length }));
    return [
      [`pressed as the message had ended, with the booking still to come onto the board: ${JSON.stringify(at)}`, at.step === null && at.running && !at.booked],
      [`one window (${opened}), no card (${card}), one message of step 3 (${end.sent})`, opened === 1 && !card && end.sent.join() === "1,2,3"],
      [`one request to book (${JSON.stringify(sent)}), and it is booked: ${end.booked}`, Object.entries(sent).filter(([k]) => k.endsWith(" book")).map(([, n]) => n).join() === "1" && BOOKED.test(end.booked)],
    ];
  });

  // The same spot of the screen pressed again, at once and a moment later, when the step's card has come: no button of the card is there, so
  // nobody is answered for the visitor (a no to the tenant's page least of all), and the card is whole in the window.
  for (const [name, device, live] of [["1366", { width: 1366, height: 768 }, true], ["390", phone, true], ["example", phone, false]]) {
    cases[`next-same-spot-${name}`] = made(async (open) => {
      const { context, page } = await open(live ? target : null, { ...device, ...(live ? {} : { routes: alone }) });
      let windows = 0;
      context.on("page", () => { windows += 1; });
      if (!live) {
        await page.evaluate(() => { location.hash = "#recorded-run"; });
        await page.waitForSelector("#recorded-run:not([hidden])");
      }
      const press = ({ x, y }) => (device.device ? page.touchscreen.tap(x, y) : page.mouse.click(x, y));
      const state = () => page.evaluate(async () => {
        const { repair } = await import("/js/page.js");
        const cards = [...document.querySelectorAll("#board .consent")];
        return { asked: JSON.stringify([...repair.asked]), cards: cards.map((el) => el.dataset.asks).join(),
          whole: cards.flatMap((el) => [...el.querySelectorAll("button")]).every((b) => { const { top, bottom } = b.getBoundingClientRect(); return top >= 0 && bottom <= innerHeight; }) };
      });
      const out = [];
      for (const n of [1, 2, 3]) {
        if (n === 2 && !live) await raiseLimit(page);
        await button(page, n).scrollIntoViewIfNeeded();
        const box = await button(page, n).boundingBox();
        const at = { x: Math.round(box.x + Math.min(box.width / 2, 90)), y: Math.round(box.y + box.height / 2) };
        await press(at);
        if (n === 3) {
          // Its press is the yes, and there is no card: on a computer one window, on a phone the card that opens it, which nothing of the three presses opens.
          for (const ms of [60, 700]) { await page.waitForTimeout(ms); await press(at); }
          await page.waitForTimeout(200);
          const cards = (await state()).cards;
          out.push([`step 3 pressed three times on one spot: no card to answer (${cards || "none"}), and ${windows} window${windows === 1 ? "" : "s"}`, !cards && windows === (live && !device.device ? 1 : 0)]);
          if (live && device.device) await openWindow(page);
          await idle(page);
          break;
        }
        await page.locator(CARD).first().waitFor({ timeout: 12_000 });
        const card = await state();
        const under = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest("button, a, summary")?.textContent.trim().slice(0, 30) ?? "", at);
        await press(at);
        await page.waitForTimeout(700);
        await press(at);
        await page.waitForTimeout(200);
        const after = await state();
        out.push([`step ${n} pressed three times on one spot, where nothing of the card is ("${under}"): the card of ${after.cards} waits for its answer`, card.cards !== "" && after.cards === card.cards && after.asked === card.asked && (under === "" || under.startsWith(`${n} · `))],
          [`step ${n}: the card is whole in the window`, after.whole]);
        await answer(page, n === 1 ? "all" : "allow");
        await idle(page);
      }
      const { booked } = await look(page);
      return [...out, [`the path ends in a booking (${booked})`, BOOKED.test(booked)]];
    });
  }

  // What is kept is for the board it was pressed on: another violation planned, or the example run opened, before the message has ended.
  cases["next-elsewhere"] = made(async (open) => {
    // Step 1, which the new board has as its own next step as well.
    const { page } = await open(target);
    await router.control({ tailMs: 6000 });
    await button(page, 1).click();
    for (const party of contractors) if (await answer(page, "decline") !== party) throw new Error(`no card for ${party}`);
    await button(page, 1).click();
    await page.waitForTimeout(100);
    const kept = await look(page);
    await page.fill("#q", wholeBuilding.building.label);
    await page.click('#search button[type="submit"]');
    await page.waitForSelector(`[data-building="${wholeBuilding.building.id}"]`, { state: "attached" });
    await pressPlan(page, wholeBuilding.violation.id);
    const at = await look(page);
    await idle(page);
    // A limit, without which no step goes out: what was kept would go now.
    await page.fill("#owner-limit", "400");
    await page.dispatchEvent("#owner-limit", "change");
    await page.waitForTimeout(1000);
    const later = await look(page);

    // The example run, on the repair that it gives back on Exit with step 2 to press.
    const { page: other } = await open(target, { routes: alone });
    await router.control({ tailMs: TAIL_MS });
    await button(other, 1).click();
    await answer(other, "all");
    await idle(other);
    await button(other, 2).click();
    await answer(other, "decline");
    await button(other, 2).click();
    await other.waitForTimeout(100);
    const keptToo = await look(other);
    await other.evaluate(() => { location.hash = "#recorded-run"; });
    await other.waitForTimeout(100);
    const waiting = await look(other);
    const shown = await other.waitForSelector("#recorded-run:not([hidden])", { timeout: 10_000 }).then(() => true, () => false);
    await other.waitForTimeout(1000);
    const example = await look(other);
    if (shown) await other.click("[data-example-exit]");
    await other.waitForTimeout(1000);
    const back = await look(other);
    return [
      [`another violation planned while step ${kept.pressed} is kept: the line is gone at once (a message still ran: ${at.running})`, waits(kept, 1) && at.running && waitsNot(at)],
      [`and nothing goes out for it: messages ${later.sent}, cards ${later.cards.length}, next step ${later.next}`, later.sent.join() === "1" && !later.cards.length && later.next === "1" && waitsNot(later)],
      [`the example run opened while step ${keptToo.pressed} is kept: the line is gone at once (a message still ran: ${waiting.running})`, waits(keptToo, 2) && waiting.running && waitsNot(waiting)],
      [`it opens (${shown}), and nothing goes out: messages ${example.sent}, cards ${example.cards.length}`, shown && example.sent.join() === "1,2" && !example.cards.length && waitsNot(example)],
      [`nor after its Exit: messages ${back.sent}, cards ${back.cards.length}, next step ${back.next}`, back.sent.join() === "1,2" && !back.cards.length && back.next === "2" && waitsNot(back)],
    ];
  });

  // The limit and the choice of a visit stay shut until the message has ended, so step 3 goes for the visit it was pressed for.
  cases["next-locked"] = made(async (open) => {
    const { page } = await open(target);
    for (const n of [1, 2]) {
      await button(page, n).click();
      await answer(page, n === 1 ? "all" : "allow");
      await idle(page);
    }
    const before = await look(page);
    // The page presses step 3: only then it has a card, on which the visitor can say no.
    await router.control({ tailMs: TAIL_MS });
    const press = () => button(page, 3).evaluate((b) => b.click());
    await press();
    const first = await answer(page, "decline");
    await press();
    const tried = await page.evaluate(() => {
      const [field, range] = ["#owner-limit", "#owner-limit-range"].map((id) => document.querySelector(id));
      const choices = [...document.querySelectorAll("#board [data-choice]")];
      const seen = { readOnly: field.readOnly, range: range.disabled, choices: choices.map((b) => `${b.textContent}${b.disabled ? " (shut)" : ""}`) };
      field.value = "900";
      field.dispatchEvent(new Event("change", { bubbles: true }));
      for (const b of choices) b.click();
      return seen;
    });
    await page.waitForTimeout(200);
    const kept = await look(page);
    const second = await answer(page, "decline");
    const end = await ended(page);
    return [
      [`with step 3 kept the limit is read only (${tried.readOnly}, ${tried.range}) and a choice cannot be pressed: ${tried.choices.join(", ")}`, tried.readOnly && tried.range && tried.choices.length > 0 && tried.choices.every((text) => text.endsWith("(shut)"))],
      [`the visit and the limit are as they were (${kept.limit})`, waits(kept, 3) && kept.receipt === before.receipt && kept.limit === before.limit],
      [`step 3 asks for the same visit (${first}, ${second})`, second === first && end.receipt === before.receipt && end.sent.join() === "1,2,3,3" && waitsNot(end)],
    ];
  });

  // A question of the open chat is being answered as step 1 is pressed.
  cases["next-chat"] = made(async (open) => {
    const { page } = await open(target);
    await router.control({ tailMs: TAIL_MS });
    await page.evaluate(() => { document.querySelector("#chat-panel").open = true; });
    await page.fill("#ns-input", "What is this violation about?");
    await page.press("#ns-input", "Enter");
    await page.waitForFunction(() => document.querySelector(".ns-inputbar").dataset.turnActive === "true", null, { timeout: 10_000 });
    await button(page, 1).click();
    await page.waitForTimeout(100);
    const kept = await look(page);
    const party = await answer(page, "all");
    const end = await ended(page);
    const said = await page.evaluate(() => [...document.querySelectorAll("#ns-msgs .ns-msg.bot")].map((m) => m.textContent));
    return [
      [`step 1 pressed while the chat answers: the board says "${kept.said}"`, waits(kept, 1) && kept.sent.join() === "0"],
      [`its card comes after the answer (${party}); messages ${end.sent}`, party === contractors[0] && end.sent.join() === "0,1" && end.next === "2" && said.some((text) => text.includes("Press a step button on the board."))],
    ];
  });

  // The example run answers from its recording, a contractor after another: step 2 can be pressed from the first offer within the limit on
  // there too. That one is the second to come, Tamarack's, once the visitor has given the limit that the recorded visit was booked at.
  cases["next-example"] = made(async (open) => {
    const { page } = await open(null, { ...phone, routes: alone });
    const begin = async () => {
      await page.evaluate(() => { location.hash = "#recorded-run"; });
      await page.waitForSelector("#recorded-run:not([hidden])");
      await give(page, EXAMPLE.ownerLimitUsd);
      await button(page, 1).click();
      await answer(page, "allow");
      await Promise.all([atOnce(page, 2), answer(page, "allow")]);
      await page.waitForTimeout(100);
      return look(page);
    };
    const kept = await begin();
    const cards = [];
    for (let i = 0; i < 4 && cards.at(-1) !== "tenant-door" && cards.at(-1) !== "none"; i += 1) cards.push(await answer(page, "allow", { timeout: 5000 }));
    const end = await ended(page);
    await page.click("[data-example-exit]");
    await page.waitForTimeout(300);
    const left = await begin();
    await page.click("[data-example-exit]");
    await page.waitForTimeout(1500);
    const out = await look(page);
    return [
      [`step 2 pressed with the first offer that fits in: the board says "${kept.said}"`, waits(kept, 2)],
      [`it starts when step 1 has all its answers: cards ${cards}, next step ${end.next} ${end.said} ${end.result.slice(0, 200)}`, cards.join() === [...contractors.slice(2), "tenant-door"].join() && end.next === "3" && waitsNot(end)],
      [`Exit while it is kept ("${left.said}", ${left.pressed}): nothing starts (${out.cards.length} cards), no line is left (${out.said})`, waits(left, 2) && !out.cards.length && waitsNot(out)],
    ];
  });
  return cases;
}

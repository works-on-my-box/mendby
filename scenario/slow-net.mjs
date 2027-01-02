// The cases slow-…: a network or a partner's site that is slow to load. The runtime reads what a partner's page can do, and asks it, through a
// page of that site in a hidden frame (its bridge). When the frame takes longer than the runtime's own ten seconds the step goes on all the
// same, and the board says what it waits for (slow-tenant-390, -1280, slow-contractor); a frame that does not come at all ends the step with
// words and a button, and the press of that one tries the frame again (slow-lost-tenant, slow-lost-contractor), and never later than the
// message's 90 seconds (slow-ninety). So it is with the booking, too (slow-booking). The chat, which is folded, asks for nothing in any of them
// but the window that is on the board. And what is pressed on the first screen before the page's scripts are there: its main button
// (slow-press-1280, -390, -again), Show with an address typed (slow-show-…) and the recording that plays by itself (slow-watch-…); with scripts
// that do not come, too (slow-press-lost, slow-show-lost).
import { pickExamples } from "../site/public/js/nyc-copy.js";
import { byHand, plain } from "./by-hand.mjs";

const wait = (ms) => new Promise((done) => setTimeout(done, ms));
// Every text of the running step, in its scene or in its own lines, with the time it came, and every card that opens a window.
const keep = () => {
  window.said = [];
  window.windowCards = [];
  const look = () => {
    const card = document.querySelector("#board .window-card:not([data-door])");
    if (card && window.windowCards.at(-1) !== card.textContent) window.windowCards.push(card.textContent);
    const el = document.querySelector("#now:not([hidden])") ?? document.querySelector("#board-activity:not([hidden])");
    if (!el) return;
    const copy = el.cloneNode(true);
    for (const time of copy.querySelectorAll(".elapsed")) time.remove();
    const text = [...copy.querySelectorAll("h3, p")].map((part) => part.textContent.trim()).filter(Boolean).join(" ").replaceAll("\u00a0", " ");
    if (text !== window.said.at(-1)?.text) window.said.push({ at: Date.now(), text });
  };
  new MutationObserver(look).observe(document, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["hidden"] });
};
const SLOW = / (?:is|are) slow to answer\. Still waiting\./;
const SLOWER_MS = 1500;

export function slowNetCases(h) {
  const { BROWSER, copy, EXAMPLE, MAIN, ORIGINS, target } = h;
  const { made, reload } = byHand(h);
  const phone = { hasTouch: true, ...(BROWSER === "firefox" ? {} : { isMobile: true }) };
  const cases = {};

  // The bridge of that partner's site comes so much later: its page, and then a module of it. null: the page never comes. quick: but for so many
  // times at the beginning. A site is asked through a frame twice in its first step: what it can do, and then to do it.
  const slowly = async (context, id, page, module = 0, { quick = 0 } = {}) => {
    let times = 0;
    const later = [[`${ORIGINS[id]}/bridge/action-bridge.html`, page], [`${ORIGINS[id]}/bridge/bridge-actions.js`, module]].map(([url, ms]) => [url, async (route) => {
      if (url.endsWith(".html")) times += 1;
      if (times <= quick) return route.continue();
      if (ms === null) return;
      await wait(ms);
      await route.continue().catch(() => {}); // the page has given the frame up
    }]);
    for (const [url, handler] of later) await context.route(url, handler);
    return async () => { for (const [url, handler] of later) await context.unroute(url, handler); };
  };

  // A step from its press to its end, or as it stands after that many seconds. press: null when the page presses it by itself. until: the card,
  // of the step after it, that ends it, and is left unanswered.
  const run = async (page, { press, longest = 80, until = null }) => {
    const from = Date.now();
    await page.evaluate(() => { window.said = []; window.windowCards = []; });
    if (press) await page.click(press);
    let began = false;
    let over = false;
    while (!over && Date.now() < from + longest * 1000) {
      if (until && await page.locator(until).count()) { over = true; break; }
      // Not on the card that ends it, which may have come since the line before.
      const allow = page.locator(`#board .consent${until ? ':not([data-asks="tenant-door"])' : ""} :is([data-d="all"], [data-d="allow"])`).first();
      if (await allow.count()) await allow.click();
      const busy = await page.evaluate(async () => (await import("/js/board.js")).Board.liveBusy);
      began ||= busy;
      over = began && !busy && !until;
      await page.waitForTimeout(100);
    }
    return page.evaluate(async ([started, ended]) => {
      const { repair } = await import("/js/page.js");
      const words = (el) => (el?.checkVisibility() ? el.textContent.replaceAll("\u00a0", " ").replace(/\s+/g, " ").trim() : "");
      return { ended, seconds: Math.round((Date.now() - started) / 1000), offers: [...repair.offers.keys()].sort(), declined: repair.contractors.filter((p) => repair.rejected.has(p.id)).map((p) => p.id), answers: Object.values(repair.answers ?? {}),
        said: window.said.map(({ at, text }) => ({ s: Math.round((at - started) / 1000), text })), windowCards: window.windowCards,
        chatAsks: [...document.querySelectorAll("#ns-msgs .ns-action-window")].map((el) => el.textContent), message: words(document.querySelector("#board-message")),
        notes: Object.fromEntries([...document.querySelectorAll("#board [data-party]")].map((el) => [el.dataset.party, words(el.querySelector(".party-note"))]).filter(([, note]) => note)),
        press: [...document.querySelectorAll("#board [data-step]:enabled")].filter((el) => el.checkVisibility()).map((el) => el.textContent.replaceAll("\u00a0", " ")) };
    }, [from, over]);
  };
  const last = (r) => `${r.ended ? `ended in ${r.seconds} s` : `STILL RUNNING after ${r.seconds} s`}; ${JSON.stringify({ chatAsks: r.chatAsks, windowCards: r.windowCards, notes: r.notes, message: r.message, press: r.press })}`;
  const slowLine = (r) => r.said.find(({ text }) => SLOW.test(text));
  const nothingAsked = (r) => !r.chatAsks.length && !r.windowCards.length;
  const board = { building: target.building, violation: target.violation };

  for (const [width, height, device] of [[390, 844, phone], [1280, 800, {}]]) {
    cases[`slow-tenant-${width}`] = made(async (open) => {
      const { context, page } = await open(board, { width, height, device, init: [keep, null] });
      const one = await run(page, { press: '[data-step="1"]' });
      await slowly(context, "tenant-door", 8000, 5000);
      const two = await run(page, { press: '[data-step="2"]' });
      const line = slowLine(two);
      return [
        [`the contractors have answered: ${one.offers}, and nothing was slow`, one.offers.length > 0 && !slowLine(one)],
        [`the tenant's page, whose frame takes 13 s, has answered (${two.answers}): ${last(two)}`, two.ended && two.answers.length > 0],
        ["the folded chat was asked for nothing, and no card opens a window of a site", nothingAsked(two)],
        [`from ten seconds on the board says what it waits for: ${JSON.stringify(line)}`, Boolean(line) && line.s >= 9 && line.s <= 13 && line.text.includes("The tenant's page is slow to answer. Still waiting.")],
      ];
    });
  }

  cases["slow-contractor"] = made(async (open) => {
    const { context, page } = await open(board, { width: 1280, height: 800, init: [keep, null] });
    await slowly(context, "larkspur", 8000, 5000);
    const one = await run(page, { press: '[data-step="1"]' });
    const line = slowLine(one);
    return [
      [`all three have answered, Larkspur's site with a frame of 13 s too (${one.offers}): ${last(one)}`, one.ended && one.offers.includes("larkspur") && !Object.keys(one.notes).length],
      ["the folded chat was asked for nothing, and no card opens a window of a site", nothingAsked(one)],
      [`from ten seconds on the board says which site it waits for: ${JSON.stringify(line)}`, Boolean(line) && line.s >= 9 && line.s <= 15 && line.text.includes("Larkspur Repairs' site is slow to answer. Still waiting.")],
    ];
  });

  cases["slow-lost-tenant"] = made(async (open) => {
    const { context, page } = await open(board, { width: 390, height: 844, device: phone, init: [keep, null] });
    await run(page, { press: '[data-step="1"]' });
    const back = await slowly(context, "tenant-door", null, 0, { quick: 1 });
    const lost = await run(page, { press: '[data-step="2"]' });
    await back();
    const again = await run(page, { press: '[data-step="2"]' });
    return [
      [`the tenant's page has told what it can do, and does not load to do it: ${last(lost)}`, lost.ended && lost.seconds >= 28 && lost.seconds <= 45 && !lost.answers.length && lost.notes["tenant-door"] === "Did not answer. Ask the tenant's page again." && lost.press.length > 0],
      ["the folded chat was asked for nothing", nothingAsked(lost)],
      [`and pressed again, with the page there, it answers (${again.answers}): ${last(again)}`, again.ended && again.answers.length > 0 && again.seconds < 20],
    ];
  });

  // In the live run of the example, which the page leads: it presses the steps by itself. With a contractor's site missing it goes on to the tenant's
  // page as long as another one's offer fits, and the missing site's sheet says so; with the tenant's page missing, too, the visitor gets the
  // buttons. On a phone, where the board is longer than the screen, what has happened and what to press are in sight.
  cases["slow-lost-contractor"] = made(async (open) => {
    const { context, page } = await open(null, { own: false, width: 390, height: 664, device: phone, init: [keep, null] });
    const inSight = async (selector) => {
      await page.waitForTimeout(400);
      return page.evaluate((s) => [...document.querySelectorAll(s)].filter((el) => el.checkVisibility()).filter((el) => { const { top, bottom } = el.getBoundingClientRect(); return top >= 0 && bottom <= innerHeight; }).map((el) => el.innerText.replace(/\s+/g, " ").trim()).join(" / "), selector);
    };
    const back = await slowly(context, "tamarack", null);
    const door = await slowly(context, "tenant-door", null);
    const lost = await run(page, { press: "#run-order", until: '#board .consent[data-asks="tenant-door"]' });
    const told = await inSight("#board .consent-title, #board .consent button");
    const shut = await run(page, { press: null });
    const said = await inSight("#now, #now button");
    await back();
    // Its button asks that site alone. After it the button of step 2 has to be there: the page has pressed that step once already.
    const button = shut.press.find((text) => /Tamarack/.test(text));
    const again = button ? await run(page, { press: '#board [data-step="1"]' }) : shut;
    await door();
    const open_ = await run(page, { press: '#board [data-step="2"]' });
    return [
      [`the other site's offer fits, so the run goes on with it, on a phone's screen: ${told}`, told === "Ask the tenant's page about the door? / Allow / Decline"],
      [`the tenant's page does not load either, ${shut.seconds} s: ${said}`, shut.ended && shut.seconds >= 28 && shut.seconds <= 45 && /Larkspur Repairs fits\. The tenant's page did not answer\. Ask it again\. Ask the tenant's page \/ Ask the tenant's page$/.test(said)],
      [`and pressed again it answers: ${open_.answers}`, open_.ended && open_.answers.length > 0],
      [`Tamarack's site does not load at all: ${last(lost)}`, lost.ended && lost.seconds >= 28 && lost.seconds <= 50 && lost.offers.join() === "larkspur" && lost.notes.tamarack === "Did not answer. Ask the contractors again." && Boolean(button)],
      ["the folded chat was asked for nothing, and no card opens a window of a site", nothingAsked(lost)],
      [`and pressed again, with its site there, it has an offer (${again.offers}): ${last(again)}`, again.ended && again.offers.join() === "larkspur,tamarack"],
    ];
  }, { site: "trial" });

  // The booking, on a page that was loaded again before it, as a new connection does it: the runtime knows no site any more, and reads the
  // contractor's page anew while its window, which that press has opened, waits for the visit.
  cases["slow-booking"] = made(async (open) => {
    const { context, page } = await open(board, { width: 1280, height: 800, init: [keep, null] });
    await run(page, { press: '[data-step="1"]' });
    await run(page, { press: '[data-step="2"]' });
    await reload(page);
    const party = await page.evaluate(async () => (await import("/js/page.js")).repair.receipt.receipt.decision.party);
    await slowly(context, party, 8000, 3000);
    const three = await run(page, { press: '[data-step="3"]' });
    const booked = await page.evaluate(async () => (await import("/js/page.js")).repair.booking?.reference ?? "");
    const line = slowLine(three);
    return [
      [`${party}'s site, with a frame of 11 s, has booked the visit (${booked}): ${last(three)}`, three.ended && /^(LK|TM|TW)B-[0-9A-F]{6}$/.test(booked)],
      [`the board says what it waits for: ${JSON.stringify(line)}`, Boolean(line)],
      ["the chat asked for that window alone", three.chatAsks.length === 1 && !three.windowCards.length],
    ];
  });

  // The message's 90 seconds are over in the middle of the frame's thirty: Thriftwell's own files take 75 of them, by the page's clock.
  cases["slow-ninety"] = made(async (open) => {
    let files = null;
    const { context, page } = await open(board, { width: 1280, height: 800, init: [keep, null], routes: async (c) => {
      await c.clock.install();
      await c.route(`${ORIGINS.thriftwell}/agent-manifest.json`, async (route) => {
        await new Promise((done) => { files = done; });
        await route.continue();
      });
      await slowly(c, "thriftwell", null);
    } });
    let at = 0;
    const going = run(page, { press: '[data-step="1"]' });
    for (const from = Date.now(); Date.now() < from + 30_000 && !(files && await page.evaluate(async () => (await import("/js/page.js")).repair.offers.size)); ) await wait(100);
    await context.clock.fastForward(75_000);
    files?.();
    at = Date.now();
    const one = await going;
    const more = Math.round((Date.now() - at) / 1000);
    return [
      [`the step ends with the message's 90 seconds, ${more} s after 75 of them: ${last(one)}`, one.ended && more >= 10 && more <= 18 && one.notes.thriftwell === "Did not answer. Ask the contractors again." && one.press.length > 0],
      [`and what has come stands: ${one.offers}`, one.offers.includes("larkspur")],
      ["the folded chat was asked for nothing, and no card opens a window of a site", nothingAsked(one)],
    ];
  });

  // The whole way on a slow network: every request of the page, of its frames and of its windows takes that much longer, and a frame, whose modules
  // come one after another, longer than the runtime's ten seconds. The live run of the example, from the main button to the booking.
  cases["slow-network"] = made(async (open) => {
    const { context } = await open(null, { own: false, width: 390, height: 844, device: phone, init: [keep, null] });
    await context.route(/^http/, async (route) => { await wait(SLOWER_MS); await route.continue().catch(() => {}); });
    const page = await context.newPage();
    page.setDefaultTimeout(90_000);
    const from = Date.now();
    const at = [];
    const step = async (what, act) => { await act(); at.push(`${what} ${Math.round((Date.now() - from) / 1000)} s`); };
    await page.goto(`${MAIN}/`, { waitUntil: "commit" });
    await page.waitForSelector("#watch-recording");
    await page.click("#run-order", { noWaitAfter: true });
    await step("Allow all 3", () => page.locator('#board .consent [data-d="all"]').click());
    await step("Allow", () => page.locator('#board .consent[data-asks="tenant-door"] [data-d="allow"]').click());
    await step("Book this visit", async () => {
      await page.waitForSelector('body[data-scene="picked"]');
      await page.waitForTimeout(1000);
      await page.click('#now [data-step="3"]');
    });
    await step("Open the window", () => page.click("[data-open-window]"));
    await step("booked", () => page.waitForFunction(() => document.querySelector("#board").dataset.booked));
    const said = await page.evaluate(() => window.said.map(({ text }) => text));
    return [
      [`from the main button to the booking: ${at.join(", ")}`, at.length === 5],
      [`with the sites named that were slow: ${[...new Set(said.map((text) => /[^.]* slow to answer\. Still waiting\./.exec(text)?.[0].trim()).filter(Boolean))].join(" ")}`, said.some((text) => SLOW.test(text))],
    ];
  }, { site: "trial" });

  // The page's scripts come later than its first screen, and what the assistant runs on later still.
  const early = (page) => page.evaluate(() => {
    const shown = (selector) => { const el = document.querySelector(selector); return el?.checkVisibility() ? el.innerText.replace(/\s+/g, " ").trim() : ""; };
    return { button: shown("#run-order"), note: shown(".cta-note"), run: document.body.dataset.run ?? "", ready: Boolean(document.body.dataset.key) };
  });
  for (const [width, height, device] of [[1280, 800, {}], [390, 844, phone]]) {
    cases[`slow-press-${width}`] = made(async (open) => {
      const { context } = await open(null, { own: false, width, height, device });
      await context.route(`${MAIN}/js/nyc-copy.js`, async (route) => { await wait(4000); await route.continue(); });
      await context.route("**/api/model/status", async (route) => { await wait(9000); await route.continue(); });
      const page = await context.newPage();
      await page.goto(`${MAIN}/`, { waitUntil: "commit" });
      await page.waitForSelector("#watch-recording");
      const before = await early(page);
      const from = Date.now();
      await page.click("#run-order", { noWaitAfter: true });
      const pressed = await early(page);
      const wide = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
      const began = await page.waitForFunction(() => document.body.dataset.run, null, { timeout: 25_000 }).then((run) => run.jsonValue(), () => "");
      const seconds = Math.round((Date.now() - from) / 1000);
      const card = await page.waitForSelector("#board .consent-title", { timeout: 20_000 }).then((el) => el.textContent(), () => "");
      await page.click("#leave-example").catch(() => {});
      await page.waitForFunction(() => document.body?.dataset.key && !document.body.dataset.run, null, { timeout: 25_000 }).catch(() => {});
      const left = await early(page);
      return [
        [`pressed before any script of the page is there: ${JSON.stringify(before)}`, before.button === "Run this order live" && !before.ready],
        [`the button shows at once that the press is taken: ${JSON.stringify(pressed)}`, pressed.button === "Starting…" && pressed.note === "Still loading. The run starts by itself." && wide <= 0],
        [`the run begins by itself once the page is ready, ${seconds} s later, and live: ${began}, ${plain(card)}`, began === "live" && seconds >= 9 && plain(card) === "Ask 3 contractors for a price?"],
        [`and the example left, the button is as it was: ${JSON.stringify(left)}`, left.button === "Run this order live"],
      ];
    }, { site: "trial" });
  }

  cases["slow-press-lost"] = made(async (open) => {
    const { context } = await open(null, { own: false, width: 390, height: 844, device: phone });
    let lost = true;
    await context.route(`${MAIN}/js/nyc-copy.js`, async (route) => { await wait(1500); await (lost ? route.abort() : route.continue()); });
    const page = await context.newPage();
    await page.goto(`${MAIN}/`, { waitUntil: "commit" });
    await page.waitForSelector("#watch-recording");
    await page.click("#run-order", { noWaitAfter: true });
    await page.waitForFunction(() => document.querySelector("#run-order").innerText.trim() !== "Starting…", null, { timeout: 15_000 }).catch(() => {});
    const seen = await early(page);
    lost = false;
    await page.click("#run-order");
    await page.waitForFunction(() => document.body?.dataset.key, null, { timeout: 20_000 }).catch(() => {});
    const again = await early(page);
    return [
      [`a script that does not come: ${JSON.stringify(seen)}`, seen.button === "Load the page again" && seen.note === "Part of the page did not load."],
      [`and that button loads the page: ${JSON.stringify(again)}`, again.ready && again.button === "Run this order live"],
    ];
  }, { site: "trial" });

  // The other two ways on from the first screen, as early: an address with Show, or Enter on the phone, and the recording that plays by itself. Of
  // two presses before the page is ready the last one counts. late: how long the city's copy takes after the scripts.
  const first = async (open, { width, height, device, late = 0, ways = "/", reach = null }) => {
    const { context } = await open(null, { own: false, width, height, device });
    await context.route(`${MAIN}/js/nyc-copy.js`, reach ?? (async (route) => { await wait(4000); await route.continue(); }));
    if (late) await context.route(`${MAIN}/copy/meta.json`, async (route) => { await wait(late); await route.continue(); });
    const page = await context.newPage();
    const pages = [];
    page.on("request", (q) => { if (q.isNavigationRequest() && q.frame() === page.mainFrame()) pages.push(q.url().slice(MAIN.length)); });
    await page.goto(`${MAIN}${ways}`, { waitUntil: "commit" });
    await page.waitForSelector("#search button");
    return { page, pages };
  };
  const { label, id: wanted } = target.building;
  const typed = (page) => page.evaluate(() => ({ typed: document.querySelector("#q").value, address: new URLSearchParams(location.search).get("q") ?? "", folded: !document.querySelector("#run-order").checkVisibility(),
    typing: document.activeElement?.id === "q", ready: Boolean(document.body.dataset.ready), building: document.querySelector("#answer [data-building]")?.dataset.building ?? "", run: document.body.dataset.run ?? "", waits: document.documentElement.dataset.waits ?? "" }));
  const answered = (page) => page.waitForSelector(`#answer [data-building="${wanted}"]`, { timeout: 25_000 }).then(() => page.waitForTimeout(1500)).then(() => typed(page), () => typed(page));

  for (const [width, height, device] of [[1280, 800, {}], [390, 844, phone]]) {
    cases[`slow-show-${width}`] = made(async (open) => {
      const { page, pages } = await first(open, { width, height, device });
      if (width === 1280) await page.click("#watch-recording", { noWaitAfter: true });
      await page.fill("#q", label);
      if (width === 390) await page.press("#q", "Enter", { noWaitAfter: true });
      else await page.click("#search button", { noWaitAfter: true });
      await page.waitForTimeout(300);
      const pressed = await typed(page);
      const found = await answered(page);
      return [
        [`pressed before any script of the page is there, the address stays, and the first screen makes room for its answer: ${JSON.stringify(pressed)}`, !pressed.ready && pressed.typed === label && pressed.folded && !(width === 390 && pressed.typing)],
        [`the answer comes by itself once the page is ready: ${JSON.stringify(found)}`, found.building === wanted && found.typed === label && found.address === label && !found.run && !found.waits],
        [`and the page was loaded once: ${pages}`, pages.length === 1],
      ];
    }, { site: "trial" });
  }

  // The example order on a page that was opened with an address, where its button is the one next to the form.
  cases["slow-press-again"] = made(async (open) => {
    const { page } = await first(open, { width: 390, height: 844, device: phone, ways: `/?q=${encodeURIComponent(label)}` });
    await page.click("#run-again", { noWaitAfter: true });
    const pressed = await early(page);
    const card = await page.waitForSelector("#board .consent-title", { timeout: 25_000 }).then((el) => el.textContent(), () => "");
    await page.waitForTimeout(1000);
    const now = await typed(page);
    return [
      [`pressed before any script of the page is there: ${JSON.stringify(pressed)}`, !pressed.ready && !pressed.run],
      [`the run begins by itself: ${now.run}, at ${now.building}, ${plain(card)}`, now.run === "live" && now.building === EXAMPLE.building.id && plain(card) === "Ask 3 contractors for a price?"],
    ];
  }, { site: "trial" });

  // The scripts are there and the city's copy is not, on a page that has an address of its own: what was typed last is what is answered, and the
  // repair that the page's address names is on the board next to it.
  // The repair on the board is of another building than the address that is typed: on some days the copy's repair of a whole building is not.
  const elsewhere = async () => {
    for (const example of pickExamples(copy.meta, copy.today(), 50)) {
      const building = await copy.building(example);
      const violation = building.id !== wanted && building.violations.find((v) => v.plan.offered);
      if (violation) return { building, violation };
    }
    throw new Error(`Every example of the copy is of ${label}.`);
  };
  cases["slow-show-other"] = made(async (open) => {
    const { building, violation } = await elsewhere();
    const { page } = await first(open, { width: 1280, height: 800, device: {}, late: 5000, ways: `/?q=${encodeURIComponent(building.label)}&plan=${violation.id}`, reach: (route) => route.continue() });
    await page.waitForFunction(() => document.body.dataset.key, null, { timeout: 20_000 });
    await page.fill("#q", label);
    await page.click("#search button");
    const found = await answered(page);
    const board = await page.evaluate(async () => ({ plan: (await import("/js/page.js")).repair.violation?.id, names: Object.fromEntries(new URLSearchParams(location.search)) }));
    return [
      [`another address, typed before the copy is there: ${JSON.stringify(found)}`, building.id !== wanted && found.building === wanted && found.typed === label && found.address === label],
      [`with the repair of ${building.label} on the board: ${JSON.stringify(board)}`, board.plan === violation.id && board.names.plan === violation.id && board.names.of === building.label],
    ];
  }, { site: "trial" });

  cases["slow-show-lost"] = made(async (open) => {
    let lost = true;
    const { page } = await first(open, { width: 390, height: 844, device: phone, reach: async (route) => { await wait(1500); await (lost ? route.abort() : route.continue()); } });
    await page.fill("#q", label);
    await page.press("#q", "Enter", { noWaitAfter: true });
    await page.waitForFunction(() => document.querySelector("#run-order").innerText.trim() === "Load the page again" && document.querySelector("#run-order").checkVisibility(), null, { timeout: 8000 }).catch(() => {});
    const seen = { ...await early(page), ...await typed(page) };
    lost = false;
    await page.click("#run-order", { timeout: 5000 }).catch(() => {});
    const found = await answered(page);
    return [
      [`a script that does not come: ${JSON.stringify(seen)}`, seen.button === "Load the page again" && seen.note === "Part of the page did not load." && seen.typed === label],
      [`and that button loads the page, with the address: ${JSON.stringify(found)}`, found.building === wanted && found.typed === label],
    ];
  }, { site: "trial" });

  for (const [width, height, device] of [[1280, 800, {}], [390, 844, phone]]) {
    cases[`slow-watch-${width}`] = made(async (open) => {
      // On the phone the city's copy takes longer than a recording may take to begin on a page that is ready.
      const { page, pages } = await first(open, { width, height, device, late: width === 390 ? 18_000 : 0 });
      if (width === 390) await page.click("#run-order", { noWaitAfter: true });
      await page.click("#watch-recording", { noWaitAfter: true });
      await page.waitForTimeout(300);
      const pressed = await early(page);
      const runs = [];
      let playing = null;
      for (const from = Date.now(); Date.now() < from + 45_000 && !playing?.offers;) {
        playing = await page.evaluate(async () => ({ run: document.body.dataset.run ?? "", opening: document.querySelector("#opening").innerText, auto: (await import("/js/example.js")).Example.auto, offers: (await import("/js/page.js")).repair.offers.size, hash: location.hash }));
        const now = playing.run || "first screen";
        if (runs.at(-1) !== now) runs.push(now);
        await page.waitForTimeout(200);
      }
      await page.goBack();
      await page.waitForFunction(() => !document.body.dataset.run, null, { timeout: 5000 }).catch(() => {});
      const back = await early(page);
      return [
        [`the button shows at once that the press is taken: ${JSON.stringify(pressed)}`, pressed.button === "Starting…" && pressed.note === "Still loading. The run starts by itself."],
        [`the recording begins, and plays by itself, with nobody pressing: ${runs.join(", ")}; ${JSON.stringify(playing)}`, playing.offers > 0 && playing.auto && playing.hash === "#recorded-run" && ["recording", "first screen,recording"].includes(runs.join())],
        [`and back from it is the first screen, with its button as it was: ${JSON.stringify(back)}; pages ${pages}`, back.button === "Run this order live" && !back.run && pages.length === 1],
      ];
    }, { site: "trial" });
  }
  return cases;
}

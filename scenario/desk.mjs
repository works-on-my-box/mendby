// The cases board-…: what the board tells of itself to the parts of the page around it. The two events of a request, board-sent at the
// visitor's Allow and board-back when its answer is on the board, on a live run (board-events-live) and on the recorded one
// (board-events-recording), against the requests that the network saw; and Board.state(), read at every stop of the way.
import { byHand, idle, LIVE_USD, oneByOne, raiseLimit } from "./by-hand.mjs";

export const listen = async (context) => context.addInitScript(() => {
  window.told = [];
  for (const name of ["board-sent", "board-back"]) document.addEventListener(name, (ev) => window.told.push({ name, ...ev.detail }));
  document.addEventListener("board-drawn", () => { window.drawn = (window.drawn ?? 0) + 1; });
});
// The recording without the one who leads through it (js/guide.js), who would press the steps: what the board itself does is seen here.
export const alone = async (context) => {
  await listen(context);
  await context.route("**/js/guide.js", (route) => route.fulfill({ contentType: "text/javascript", body: "" }));
};
const recordingOpen = (page) => page.waitForFunction(() => document.body.dataset.example === "on" && !document.querySelector('[data-step="1"]').disabled, null, { timeout: 15_000 });
// DESK_SHOTS: a directory for pictures of the way.
const shot = async (page, name) => { if (process.env.DESK_SHOTS) await page.screenshot({ path: `${process.env.DESK_SHOTS}/${name}.png` }); };
const told = (page) => page.evaluate(() => window.told);
const state = (page) => page.evaluate(async () => (await import("/js/board.js")).Board.state());
const short = (list) => list.map((e) => (e.name === "board-sent" ? `${e.id} → ${e.party}: ${e.says}` : `${e.id} ← ${e.party}: ${e.kind} ${e.usd ?? e.code ?? e.answers ?? ""}`)).join("; ");

export function deskCases(h) {
  const { EXAMPLE } = h;
  const { made, step } = byHand(h);
  const recorded = EXAMPLE.building.violations.find((v) => v.id === EXAMPLE.violationId);
  const on = { building: EXAMPLE.building, violation: recorded };
  const usd = 150; // of the visitor's own repair here: below every price for that order
  const THAT_DAY = new Date(`${EXAMPLE.asOf}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", month: "short", day: "numeric" });
  const PARTNERS = ["larkspur", "tamarack", "thriftwell", "tenant-door"];
  const cases = {};

  // What is told on the way of the three steps, live or not: every request has its answer under the same id, and says what its card says.
  // times: how many the tenant's page is asked about; place: where the repair is, in the card's words.
  const way = (list, { live, booker, place, times = 3 }) => {
    const sent = list.filter((e) => e.name === "board-sent");
    const back = list.filter((e) => e.name === "board-back");
    const says = [...Array(3).fill("the order, Bronx, the deadline"), `${times} visit times, the contractors' signed lists`, `your address, ${place}, the city's number and text, the visit time, the tenant's signed answers`];
    return [
      [`a request to each site, in the words of its card: ${short(sent)}`, sent.map((e) => e.party).join() === [...PARTNERS, booker].join() && sent.every((e, i) => e.says === says[i] && !e.tells.length) && sent.map((e) => e.step).join() === "1,1,1,2,3"],
      [`live: ${live} on every one`, list.every((e) => e.live === live) && new Set(sent.map((e) => e.id)).size === sent.length],
      [`and its answer, each once: ${short(back)}`, back.length === 5 && sent.every((e) => back.filter((b) => b.id === e.id && b.party === e.party && b.step === e.step).length === 1)
        && back.slice(0, 3).every((b) => (b.party === "thriftwell" ? b.kind === "declined" && b.usd === null && !b.signed : b.kind === "offer" && b.usd > 0 && b.signed))
        && back[3].kind === "answers" && back[3].answers.length === times && back[3].answers.every((a) => a === "yes" || a === "no") && back[3].signed && back[4].kind === "booked" && /^[A-Z]{3}-[0-9A-F]{6}$/.test(back[4].code)],
      [`seconds: ${back.map((b) => b.seconds)}`, back.every((b) => (live ? b.seconds >= 0 && b.seconds < 60 : b.seconds === null))],
    ];
  };

  cases["board-events-live"] = made(async (open) => {
    const { context, page } = await open(on, { width: 1280, height: 800, limit: usd, routes: listen });
    const hosts = [];
    context.on("request", (q) => { const { host } = new URL(q.url()); if (!q.url().startsWith(h.MAIN) && /^https?:/.test(q.url())) hosts.push(host); });
    const fresh = await state(page);
    await page.click('[data-step="1"]');
    await page.waitForSelector(".consent");
    const waits = await state(page);
    const early = await told(page);
    const card = await page.evaluate(() => document.querySelector(".consent").innerText);
    await page.click('.consent [data-d="all"]');
    await idle(page);
    const over = await state(page);
    await raiseLimit(page);
    await idle(page);
    const fits = await state(page);
    await step(page, 2);
    const picked = await state(page);
    await step(page, 3);
    await page.waitForFunction(() => document.querySelector("#board").dataset.booked, null, { timeout: 30_000 });
    await idle(page);
    const booked = await state(page);
    const list = await told(page);
    const seen = await page.evaluate(() => window.drawn);
    const number = await page.evaluate(async () => (await import("/js/page.js")).repair.apartment);
    return [
      [`before the first Allow nothing is told as sent (${short(early)}), and the card is there: ${JSON.stringify(waits.waitingCard)}`, !early.length && waits.waitingCard?.party === "larkspur" && waits.waitingCard.kind === "allow" && waits.waitingCard.step === 1 && waits.waitingCard.all
        && waits.running && waits.asking.left.length === 3 && /the borough \(Bronx\)/.test(card)],
      // Planned from the building's list, a repair of one's own has its number; the example has none.
      ...way(list, { live: true, booker: picked.picked.party, place: `apartment ${number}` }),
      [`the apartment by its number in the city's record: ${number}`, /^\d+[A-Z]$/.test(number)],
      [`the board before step 1: ${JSON.stringify(fresh)}`, fresh.step === 1 && fresh.live && !fresh.running && fresh.limit === usd && !fresh.offers.length && fresh.waitingCard === null && fresh.asking === null && fresh.raiseTo === null && fresh.picked === null && fresh.booked === null && fresh.door],
      [`two offers over the limit: ${JSON.stringify(over)}`, over.offers.length === 2 && over.offers.every((o) => o.over && !o.fits) && over.declined.join() === "thriftwell" && over.fits === 0 && over.raiseTo === Math.min(...over.offers.map((o) => o.usd)) && over.step === 1 && over.asking === null && !over.running],
      [`the limit raised: ${JSON.stringify(fits)}`, fits.step === 2 && fits.fits === 1 && fits.raiseTo === null && fits.limit === over.raiseTo],
      [`a visit picked: ${JSON.stringify(picked.picked)}`, picked.step === 3 && picked.picked.usd === over.raiseTo && picked.answers.length === 3 && picked.booked === null],
      [`booked: ${JSON.stringify(booked.booked)}`, booked.step === "done" && booked.booked.code === list.at(-1).code && booked.booked.party === picked.picked.party],
      [`board-drawn was told ${seen} times`, seen > 5 && seen < 400],
    ];
  });

  cases["board-events-recording"] = made(async (open) => {
    const { page } = await open(null, { own: false, width: 1280, height: 800, routes: alone });
    await page.evaluate(() => { location.hash = "#recorded-run"; });
    await recordingOpen(page);
    const fresh = await state(page);
    await step(page, 1, { answer: "all" });
    await raiseLimit(page);
    await idle(page);
    await step(page, 2);
    await step(page, 3);
    await page.waitForFunction(() => document.querySelector("#board").dataset.booked, null, { timeout: 15_000 });
    const list = await told(page);
    const booked = await state(page);
    return [
      ...way(list, { live: false, booker: EXAMPLE.window.partner, place: "the apartment (number hidden)", times: EXAMPLE.steps[1].answers[0].text.match(/=(?:yes|no)\b/g).length }),
      [`the state says that it is no live run: ${JSON.stringify([fresh.live, fresh.step, fresh.limit, booked.live, booked.booked])}`, fresh.live === false && fresh.step === 1 && fresh.limit === EXAMPLE.ownerLimitUsd && booked.live === false && booked.booked.code === EXAMPLE.window.reference],
    ];
  });

  // A step 3 whose window was never opened: the address has not left the page, and the answer to the request says so. And a request of the
  // open chat: its own text, with what its card says that it tells, and an answer that stays in the chat.
  cases["board-events-not-all"] = made(async (open) => {
    const { page } = await open(on, { width: 1280, height: 800, limit: 400, routes: listen });
    await step(page, 1, { answer: "all" });
    await step(page, 2);
    await h.router.control({ scenario: "no-window", tag: null });
    await step(page, 3);
    const three = (await told(page)).slice(-2);
    const note = await page.evaluate(() => [...document.querySelectorAll("#board .party-note")].map((el) => el.textContent).filter(Boolean).join(" "));
    await h.router.control({ scenario: "chat", tag: null });
    await page.evaluate(() => { document.querySelector("#chat-panel").open = true; });
    await page.fill("#ns-input", "Ask Larkspur: My limit is $400. Which days do you work?");
    await page.press("#ns-input", "Enter");
    await page.locator('.consent[data-asks="larkspur"] [data-d="allow"]').click({ timeout: 20_000 });
    await idle(page);
    const chat = (await told(page)).slice(-2);
    return [
      [`no window: ${JSON.stringify(three)}`, three[0].name === "board-sent" && three[0].step === 3 && three[1].id === three[0].id && three[1].kind === "failed" && three[1].opened === false && three[1].says === "the visit time, the offer's number, the receipt's hash" && three[1].why === "Not booked: no visit came to the contractor's window. Press “Book this visit” again." && note.includes(three[1].why)],
      [`the chat: ${JSON.stringify(chat)}`, chat[0].step === null && chat[0].says.startsWith("“") && chat[0].says.includes("$400") && chat[0].tells.join() === "This message tells them your limit ($400)." && chat[1].id === chat[0].id && chat[1].kind === "chat" && !chat[1].signed],
    ];
  });

  // Where the cards stand and what the board says of the answers, on the whole way: in the place of the decision, in the middle of the
  // working screen, on a wide one and on a phone; in the row of its site only while the board stands beside the building's list.
  const phone = { hasTouch: true, ...(h.BROWSER === "firefox" ? {} : { isMobile: true }) };
  const seenOnBoard = (page) => page.evaluate(() => {
    const text = (el) => (el?.checkVisibility() ? el.innerText.trim() : "");
    const board = document.querySelector("#board");
    return { took: Object.fromEntries([...board.querySelectorAll("[data-party]")].map((el) => [el.dataset.party, text(el.querySelector(".s-took"))])), dock: document.querySelector("#dock .dock-slot").childNodes.length,
      window: document.querySelector("#about-booking .example-window")?.textContent ?? "", words: board.innerText, sideways: document.documentElement.scrollWidth - innerWidth };
  });
  const hostsAsked = (context) => {
    const hosts = [];
    context.on("request", (q) => { const { origin } = new URL(q.url()); if (Object.values(h.ORIGINS).includes(origin)) hosts.push(q.url()); });
    return hosts;
  };
  const cardText = (page) => page.evaluate(() => { const el = document.querySelector("#board .consent"); return { party: el.dataset.asks, dock: Boolean(el.closest("#dock")), focus: el.contains(document.activeElement), text: el.innerText.replace(/\s+/g, " "), inSight: [...el.querySelectorAll("button")].every((b) => { const { top, bottom, left, right } = b.getBoundingClientRect(); return top >= 0 && bottom <= innerHeight && left >= 0 && right <= innerWidth; }),
    asking: document.querySelector(`#board [data-party="${el.dataset.asks}"]`).hasAttribute("data-asking"), now: document.querySelector("#now").checkVisibility() }; });

  for (const [width, height, device] of [[1280, 800, {}], [390, 844, phone]]) {
    cases[`dock-live-${width}`] = made(async (open) => {
      const { context, page } = await open(on, { width, height, device, limit: usd, routes: listen });
      const hosts = hostsAsked(context);
      await page.click('[data-step="1"]');
      await page.waitForSelector("#board .consent");
      await page.waitForTimeout(200);
      const first = await cardText(page);
      // The building's list opened beside the board while the card waits, and the board again: the card goes to its site's row and back.
      await page.click("#plan-list");
      await page.waitForFunction(() => !document.querySelector("#dock .consent"), null, { timeout: 5000 });
      const row = await cardText(page);
      await page.click("#plan-list");
      await page.waitForFunction(() => document.querySelector("#dock .consent"), null, { timeout: 5000 });
      await page.waitForTimeout(200);
      const back = await cardText(page);
      const early = [...hosts];
      await oneByOne(page);
      const own = await cardText(page);
      await page.click('.consent [data-d="decline"]');
      await page.waitForFunction(() => document.querySelector("#board .consent")?.dataset.asks === "tamarack", null, { timeout: 15_000 });
      const second = await cardText(page);
      await page.click('.consent [data-d="allow"]');
      await page.click('.consent[data-asks="thriftwell"] [data-d="allow"]', { timeout: 15_000 });
      await idle(page);
      const one = await seenOnBoard(page);
      const declined = [...hosts].filter((url) => url.startsWith(h.ORIGINS.larkspur));
      await raiseLimit(page);
      await idle(page);
      const two = await step(page, 2);
      const picked = await seenOnBoard(page);
      const three = await step(page, 3);
      await page.waitForFunction(() => document.querySelector("#board").dataset.booked, null, { timeout: 30_000 });
      await idle(page);
      const booked = await seenOnBoard(page);
      const list = await told(page);
      const cards = [...two.cards, ...three.cards];
      return [
        [`the first card in the place of the decision, and nothing else in it: ${JSON.stringify(first)}`, first.dock && first.focus && first.inSight && !first.asking && first.party === "larkspur" && !/Recording/.test(first.text) && !first.now],
        [`beside the building's list the card is in its site's row, and back in its place with the board: ${JSON.stringify([row.dock, row.text === first.text, back.dock])}`, !row.dock && row.text === first.text && back.dock && back.text === first.text && back.inSight],
        [`not one request to a partner's site before the first Allow (${early.length}), and none to the one declined (${declined.length})`, !early.length && !declined.length],
        [`it asks about all three, and One by one brings a card for the first in its place: ${JSON.stringify(own)}`, first.text.startsWith("Ask 3 contractors for a price? Larkspur Repairs ") && own.dock && own.focus && own.inSight && own.party === "larkspur" && own.text.startsWith("Ask Larkspur Repairs for a sealed offer? ") && own.text.endsWith(" Allow Decline")],
        [`Decline from there, and the next card: ${second.party}, ${JSON.stringify(one.took)}`, second.party === "tamarack" && second.dock && one.took.larkspur === "" && /^answered in \d+\.\d s · signed$/.test(one.took.tamarack) && /^answered in \d+\.\d s$/.test(one.took.thriftwell)],
        [`nothing is left there once it is answered: ${one.dock}`, one.dock === 0],
        [`the tenant's card, and on a phone the one that opens the contractor's window: ${cards.map((c) => `${c.party} ${c.kind} ${c.dock}`).join(", ")}`, cards.map((c) => `${c.party} ${c.kind}`).join() === (width < 700 ? "tenant-door card,tamarack window" : "tenant-door card") && cards.every((c) => c.dock && c.focused)],
        [`not booked before the window: the board with a visit picked says ${/visit picked/i.exec(picked.words)?.[0]}`, /Visit picked/.test(picked.words) && !/\bbooked\b/i.test(picked.words.replace(/not booked/gi, "")) && /\bTMB-[0-9A-F]{6}\b/.test(booked.words) && /^Booked\b/m.test(booked.words)],
        [`told: ${short(list)}`, list.filter((e) => e.name === "board-sent").map((e) => e.party).join() === "tamarack,thriftwell,tenant-door,tamarack"],
        [`no sideways scroll (${[one, picked, booked].map((s) => s.sideways)})`, [one, picked, booked].every((s) => s.sideways <= 0)],
      ];
    });

    cases[`dock-recording-${width}`] = made(async (open) => {
      const { context, page } = await open(null, { own: false, width, height, device, routes: alone });
      const hosts = hostsAsked(context);
      const models = [];
      context.on("request", (q) => { if (/chat\/completions/.test(q.url())) models.push(q.url()); });
      // As the guide does it, on a phone too.
      await page.evaluate(() => { document.body.dataset.run = "recording"; location.hash = "#recorded-run"; });
      await recordingOpen(page);
      await page.waitForTimeout(300);
      await page.click('[data-step="1"]');
      await page.waitForSelector("#board .consent");
      await page.waitForTimeout(200);
      const first = await cardText(page);
      await shot(page, `recording-${width}-card`);
      await page.click('.consent [data-d="all"]');
      await idle(page);
      const one = await seenOnBoard(page);
      await shot(page, `recording-${width}-answers`);
      await raiseLimit(page);
      await idle(page);
      const two = await step(page, 2);
      const three = await step(page, 3);
      const booked = await seenOnBoard(page);
      return [
        [`the card in the place of the decision, with the line on the recording: ${JSON.stringify(first)}`, first.dock && first.focus && first.inSight && first.text.includes(" Exact message Recording: pressing Allow sends nothing. Allow all 3 ")],
        [`under each answer, the day of the recording: ${JSON.stringify(one.took)}`, one.took.larkspur === `recorded ${THAT_DAY} · signed` && one.took.tamarack === `recorded ${THAT_DAY} · signed` && one.took.thriftwell === `recorded ${THAT_DAY}`],
        [`the tenant's card there too, and none after Book this visit: ${[...two.cards, ...three.cards].map((c) => `${c.party} ${c.kind} ${c.dock}`).join(", ")}`, two.cards.length === 1 && two.cards[0].dock && !three.cards.length],
        [`and the contractor's window of the recorded run: ${booked.window.slice(0, 90)}`, /own window opens here/.test(booked.window) && booked.window.includes(EXAMPLE.window.reference) && booked.words.includes(`${EXAMPLE.window.reference} · example`)],
        [`no request to a partner's site or to a model (${hosts.length}, ${models.length})`, !hosts.length && !models.length],
        [`no sideways scroll (${[one, booked].map((s) => s.sideways)})`, [one, booked].every((s) => s.sideways <= 0)],
      ];
    });
  }

  // The recording that plays by itself: a card stands for a while with the button it presses shown as pressed. A live card waits for ever.
  cases["example-auto"] = made(async (open) => {
    const { page } = await open(on, { width: 1280, height: 800, limit: usd, routes: alone });
    const auto = (yes) => page.evaluate(async (value) => { (await import("/js/example.js")).Example.auto = value; }, yes);
    await auto(true);
    await page.click('[data-step="1"]');
    await page.waitForSelector("#board .consent");
    await page.waitForTimeout(3500);
    const live = await page.evaluate(() => ({ card: Boolean(document.querySelector("#board .consent")), pressed: document.querySelectorAll("#board [data-pressed]").length }));
    const toldLive = await told(page);
    await page.click('.consent [data-d="decline"]'); // a no to all three
    await idle(page);
    await page.evaluate(() => { location.hash = "#recorded-run"; });
    await recordingOpen(page);
    await page.waitForTimeout(300);
    const waits = [];
    for (const n of [1, 2]) {
      if (n === 2) { await raiseLimit(page); await idle(page); }
      const at = Date.now();
      await page.click(`[data-step="${n}"]`);
      await page.waitForSelector("#board .consent");
      const pressed = await page.evaluate(() => document.querySelector("#board .consent [data-pressed]")?.dataset.d);
      if (n === 1) await shot(page, "auto-card");
      await page.waitForFunction(() => !document.querySelector("#board .consent"), null, { timeout: 6000 });
      waits.push({ n, pressed, ms: Date.now() - at });
      await idle(page);
    }
    // Step 3 has no card there either: its press is the yes, and the window that the recorded run had comes at once.
    await page.click('[data-step="3"]');
    await page.waitForSelector("#dock .example-window", { timeout: 2000 });
    const card = await page.locator("#board .consent").count();
    await idle(page);
    const booked = await state(page);
    await page.evaluate(async () => (await import("/js/example.js")).Example.exit());
    await idle(page);
    const left = await page.evaluate(async () => (await import("/js/example.js")).Example.auto);
    return [
      [`a live card waits for the visitor: ${JSON.stringify(live)}`, live.card && live.pressed === 0 && !toldLive.length],
      [`the recording's cards are pressed by themselves: ${JSON.stringify(waits)}`, waits.map((w) => w.pressed).join() === "all,allow" && waits.every((w) => w.ms >= 2400 && w.ms < 4500)],
      [`to the booking, with no card of step 3 (${card}): ${JSON.stringify(booked.booked)}`, !card && booked.booked?.code === EXAMPLE.window.reference],
      ["and Exit ends that", left === false],
    ];
  });

  // A model that does not answer in the middle of a live run: the board's line, and next to it the button that goes over to the recording,
  // from its beginning. The page does not go over by itself, and a repair of the visitor's own has no such button.
  cases["switch-to-recording"] = made(async (open) => {
    const { page } = await open(null, { own: false, width: 1280, height: 800, routes: listen });
    await page.evaluate(() => { document.dispatchEvent(new CustomEvent("mendby:live")); });
    await page.waitForFunction((n) => document.querySelector("#board:not([hidden])") && document.querySelector("#owner-limit").value === n, String(LIVE_USD), { timeout: 15_000 });
    await idle(page);
    await h.router.control({ scenario: "switch", tag: "step 1", fail: { "step 1": { 1: "error" } } });
    await page.click('[data-step="1"]');
    await page.waitForSelector("[data-switch-recording]", { timeout: 30_000 });
    await idle(page);
    const line = await page.evaluate(() => ({ text: document.querySelector("#board-message").innerText, buttons: document.querySelectorAll("[data-switch-recording]").length, example: document.body.dataset.example ?? "" }));
    const failed = await state(page);
    await shot(page, "switch");
    await page.waitForTimeout(1500);
    const still = await state(page);
    await page.click("[data-switch-recording]");
    await page.waitForFunction(() => document.body.dataset.example === "on", null, { timeout: 15_000 });
    const recording = await state(page);
    const cleared = await page.evaluate(() => document.querySelectorAll("[data-switch-recording]").length);
    await h.router.control({ scenario: "switch", tag: "after", fail: null });
    const own = await open(on, { own: false, width: 1280, height: 800, limit: usd });
    await h.router.control({ scenario: "switch", tag: "own", fail: { own: { 1: "error" } } });
    await own.page.click('[data-step="1"]');
    await own.page.waitForFunction(() => document.querySelector("#board-message").textContent, null, { timeout: 30_000 });
    await idle(own.page);
    const mine = await own.page.evaluate(() => ({ text: document.querySelector("#board-message").innerText, buttons: document.querySelectorAll("[data-switch-recording]").length }));
    return [
      [`the line and the button: ${JSON.stringify(line)}`, line.buttons === 1 && line.text.endsWith("Switch to the recording") && line.example === "" && failed.trouble !== "" && failed.message !== "" && !failed.message.includes("Switch")],
      [`the page does not go over by itself (${still.live}, step ${still.step})`, still.live && still.step === 1],
      [`pressed: the recording from its beginning: ${JSON.stringify([recording.live, recording.step, recording.limit, recording.offers.length, recording.message])}`, !recording.live && recording.step === 1 && recording.limit === EXAMPLE.ownerLimitUsd && !recording.offers.length && recording.message === "" && cleared === 0],
      [`on a repair of the visitor's own the line alone: ${JSON.stringify(mine)}`, mine.buttons === 0 && mine.text !== ""],
    ];
  }, { site: "trial" });
  // A browser with no Ed25519, such as Chrome 97 on an old phone: no answer could be taken in it, so nothing is prepared and nothing goes out. The
  // main button of the first screen brings the reason in the place where the run would begin, in sight without a scroll, and the recording at one
  // press; so does a repair of the visitor's own.
  cases["no-signatures"] = made(async (open) => {
    const init = [() => {
      if (!crypto.subtle) return; // about:blank
      const real = crypto.subtle.importKey.bind(crypto.subtle);
      crypto.subtle.importKey = (format, key, algorithm, ...rest) => ((algorithm?.name ?? algorithm) === "Ed25519" ? Promise.reject(new DOMException("Unrecognized name.", "NotSupportedError")) : real(format, key, algorithm, ...rest));
    }, null];
    const SAYS = "This browser cannot check the partner sites' signatures, so the three steps cannot run in it. Update the browser, or see the example run.";
    const now = (page) => page.evaluate(() => {
      const el = document.querySelector("#now");
      const { top, bottom } = el.getBoundingClientRect();
      const shown = (selector) => [...document.querySelectorAll(selector)].filter((x) => x.checkVisibility());
      return { said: `${el.querySelector(".now-title").textContent} ${el.querySelector(".now-line").textContent}`, buttons: shown("#board button").map((x) => x.textContent), inSight: el.checkVisibility() && top >= 0 && bottom <= innerHeight, message: document.querySelector("#board-message").textContent,
        moves: getComputedStyle(el, "::before").animationName, run: document.body.dataset.run ?? "", way: shown("#board-sub a").length, wide: document.documentElement.scrollWidth - innerWidth };
    });
    const out = [];
    const routes = (context) => context.on("request", (q) => { if (/^https?:/.test(q.url()) && (!q.url().startsWith(`${h.MAIN}/`) || q.url().includes("/chat/completions"))) out.push(q.url()); });
    const checks = [];
    for (const [width, height] of [[1280, 800], [360, 568]]) {
      const { page } = await open(null, { own: false, width, height, init, routes });
      await page.click("#run-order");
      await page.waitForSelector("#now:not([hidden])");
      const first = await now(page);
      await page.waitForTimeout(1500);
      const later = await now(page);
      await shot(page, `no-signatures-${width}`);
      await page.click("#now button");
      await page.waitForFunction(() => document.body.dataset.example === "on", null, { timeout: 15_000 });
      await page.waitForSelector("#board .consent", { timeout: 15_000 });
      const recording = await state(page);
      const mine = await open(on, { own: false, width, height, init, routes });
      await mine.page.waitForSelector("#now:not([hidden])");
      const own = await now(mine.page);
      await shot(mine.page, `no-signatures-own-${width}`);
      await mine.page.click("#now button");
      await mine.page.waitForFunction(() => document.body.dataset.example === "on", null, { timeout: 15_000 });
      const plays = await state(mine.page);
      checks.push([`${width}: the reason at once, whole in sight, where the run would begin: ${JSON.stringify(first)}`, first.said === SAYS && first.inSight && first.moves === "none" && first.run === "live" && first.wide <= 0],
        ["one button, and nothing else on the board says it again, then or later", [first, later].every((s) => s.buttons.join() === "Switch to the recording" && s.message === "" && s.said === SAYS)],
        [`it brings the recording, from its beginning (step ${recording.step}, limit $${recording.limit})`, !recording.live && recording.step === 1 && recording.limit === EXAMPLE.ownerLimitUsd && !recording.offers.length],
        [`a repair of one's own: ${JSON.stringify(own)}`, own.said === SAYS && own.buttons.includes("See an example run") && !own.buttons.includes("Ask three contractors") && own.way === 0 && own.wide <= 0 && !plays.live && plays.step === 1]);
    }
    // Such a browser knows no container queries either: the picture on the first screen then goes by the window's width (show.css).
    const noContainers = async (context) => {
      await routes(context);
      await context.route("**/show.css", async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, body: (await response.text()).replaceAll("container-type", "unknown-type").replace("@container ", "@unknown ") });
      });
    };
    const { page: sheet } = await open(null, { own: false, width: 360, height: 568, routes: noContainers });
    const paper = await sheet.evaluate(() => {
      const box = (selector) => { const { left, right, width } = document.querySelector(selector).getBoundingClientRect(); return { left, right, width: Math.round(width) }; };
      const [stage, notice, word] = ["#stage", ".nov", ".n-head"].map(box);
      return { stage: stage.width, notice: notice.width, over: [...document.querySelectorAll("#stage *")].filter((el) => el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== "inline").map((el) => el.className), inside: word.left > notice.left && word.right < notice.right };
    });
    await shot(sheet, "no-containers-360");
    return [...checks, [`the city's notice has the width of the picture, and no word runs over it: ${JSON.stringify(paper)}`, paper.notice > paper.stage * 0.85 && paper.inside && !paper.over.length],
      [`nothing went out: no request to a partner's site and no call of the model (${out})`, !out.length]];
  }, { site: "trial" });

  // The whole way from the main button of the first screen, on the site's trial model: three presses of the visitor to a visit, and on to the
  // booking. How long each part took, how many model calls it was and what they cost; on a real model with --site-model-upstream.
  cases["live-times"] = made(async (open) => {
    const { context, page } = await open(null, { own: false, width: 1280, height: 800, routes: listen });
    const hosts = hostsAsked(context);
    const from = Date.now();
    const at = {};
    const mark = async (what) => {
      at[what] = Math.round((Date.now() - from) / 100) / 10;
      await shot(page, `live-${Object.keys(at).length}-${what}`);
    };
    await page.click("#run-order");
    await page.waitForSelector("#board:not([hidden])");
    // The scripted model may have the requests ready before the first look at the page.
    await page.waitForFunction(() => ["prep", "card"].includes(document.body.dataset.scene), null, { timeout: 30_000 });
    await page.waitForTimeout(800);
    await mark("writing");
    await page.waitForSelector("#dock .consent", { timeout: 60_000 });
    await mark("card");
    const before = [...hosts];
    await page.click('#dock .consent [data-d="all"]');
    await page.waitForTimeout(500);
    await mark("reading");
    await page.waitForFunction(() => window.told.filter((e) => e.name === "board-back").length === 3, null, { timeout: 90_000 });
    await idle(page, { timeout: 90_000 });
    const one = await state(page);
    await mark("answers");
    if (one.raiseTo) await raiseLimit(page);
    await page.waitForSelector("#dock .consent", { timeout: 60_000 });
    await mark("tenant");
    await page.click('#dock .consent [data-d="allow"]');
    await page.waitForFunction(() => window.told.some((e) => e.kind === "answers"), null, { timeout: 90_000 });
    await idle(page, { timeout: 90_000 });
    const two = await state(page);
    await mark("picked");
    const calls = () => page.evaluate(async () => (await import("/js/board.js")).Board.calls.map(({ step, whose, tokens, usd, answered }) => ({ step, whose, tokens, usd, answered })));
    const toVisit = await calls();
    await page.click('[data-step="3"]'); // its window opens in the press, and by-hand.mjs books in it
    await page.waitForFunction(() => document.querySelector("#board").dataset.booked, null, { timeout: 90_000 });
    await idle(page, { timeout: 90_000 });
    await mark("booked");
    const all = await calls();
    const list = await told(page);
    const sum = (rows, key) => rows.reduce((s, row) => s + (row[key] ?? 0), 0);
    const money = (rows) => `${rows.length} calls, ${sum(rows, "tokens")} tokens, $${sum(rows, "usd").toFixed(5)}`;
    return [
      [`seconds from the button: ${JSON.stringify(at)}`, at.picked < 120],
      [`seconds of each answer: ${list.filter((e) => e.name === "board-back").map((e) => `${e.party} ${e.kind} ${e.seconds}`).join(", ")}`, list.filter((e) => e.name === "board-back").length === 5],
      [`model calls to the visit: ${money(toVisit)}; to the booking: ${money(all)}: ${all.map((c) => `${c.step} ${c.whose}${c.answered ? "" : " (no answer)"}`).join(", ")}`, all.every((c) => c.answered)],
      [`not one request to a partner's site before the first Allow (${before.length})`, !before.length],
      [`the board after step 1: ${JSON.stringify([one.offers, one.declined, one.raiseTo])}, and the visit: ${JSON.stringify(two.picked)}`, one.offers.length + one.declined.length === 3 && Boolean(two.picked)],
      [`told: ${short(list)}`, list.every((e) => e.live)],
    ];
  }, { site: "trial" });
  return cases;
}

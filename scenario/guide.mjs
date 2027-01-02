// The cases guide-…: the example order on the working screen, led by js/guide.js: the page presses steps 1 and 2, and the board says in one
// block (#now, its scene) where the run stands and what to press. Live on the trial model, from the main button of the first screen to the
// booking in presses of the visitor's own (guide-live-1280, -390); a day on which every offer is over the limit (guide-dearer-1280, -390); every site declines; the tenant's page says
// no to every time; a site that answers late; the visitor who presses before the page does, who leaves in the middle and comes back; the
// model out before the run and in the middle of it. And the recording: by itself (guide-watch) and by the visitor's hand. In each of them:
// what the page has pressed itself, which in a live run is never what lets something out or changes the visitor's terms, and the list of
// what has left the page against the network's. Where a card that the page brings by itself stands (guide-card-whole-1280, -390), and that
// nothing on a phone jumps as the last answer comes (guide-no-jump-390).
import { byHand, idle, LIVE_USD, oneByOne, plain } from "./by-hand.mjs";

// The page keeps every scene with its words and what the screen says of the run, and every press that no visitor made.
const keep = () => {
  window.scenes = [];
  window.pressed = [];
  window.waits = []; // seconds counted in the title of a scene, each as it stood: there are none
  const words = (el) => (el ? el.textContent.replaceAll("\u00a0", " ").replace(/\s+/g, " ").trim() : "");
  const look = () => {
    const now = document.querySelector("#now");
    if (!now || !document.body) return;
    const { run = "", press = "", guide = "", scene = "", card = "" } = document.body.dataset;
    const title = words(now.querySelector(".now-title"));
    const time = /\d+ s$/.exec(title)?.[0];
    if (time && time !== window.waits.at(-1)) window.waits.push(time);
    const said = document.querySelector("#board .consent-title") ? words(document.querySelector("#board .consent-title")) : now.hidden ? words(document.querySelector("#opening:not([hidden])")) : `${title} ${words(now.querySelector(".now-line"))}`.trim();
    const last = window.scenes.at(-1);
    if (last && last.said === said && last.scene === scene) return;
    window.scenes.push({ scene, card, said, run, press, guide, at: Math.round(performance.now()) });
  };
  new MutationObserver(look).observe(document, { childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["data-press", "data-guide", "data-run", "data-scene", "data-card", "hidden"] });
  addEventListener("click", (ev) => {
    const el = ev.target.closest?.("button, a");
    // The sample hours are pressed by the cases (tenant-window.mjs), and not by the page.
    if (!ev.isTrusted && el?.closest("#board, #dock") && !el.matches("[data-sample-hours]")) window.pressed.push(el.dataset.step ? `step ${el.dataset.step}` : el.dataset.d ?? el.dataset.choice ?? (el.matches("[data-open-window]") ? "window" : el.id || el.className));
  }, true);
};
// Where two offers would fit a higher limit the button is for that one (Board.limitForTwo), else for the lowest price.
const NOTHING_FITS = (usd, { raiseTo, two }) => `${two ? `No offer fits $${usd}. At $${two.limit} two offers fit.` : `No visit fits your limit of $${usd}. The lowest offer is $${raiseTo}.`} The offers are open to you; your limit is closed to them.`;
const named = ({ raiseTo, two }) => two?.limit ?? raiseTo;
const PICKED = /^Visit picked: [A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2}, \d{1,2}(?: [AP]M)? to \d{1,2} [AP]M · \$\d+ [A-Z][a-z]+ Repairs(?: · the earliest visit that fits)? · \d+ days? before the deadline$/;

export function guideCases(h) {
  const { EXAMPLE, BROWSER, MAIN, ORIGINS, router, changedSite, withSitesBack } = h;
  const { made } = byHand(h);
  const recorded = EXAMPLE.building.violations.find((v) => v.id === EXAMPLE.violationId);
  const phone = { hasTouch: true, ...(BROWSER === "firefox" ? {} : { isMobile: true }) };
  const cases = {};

  // The first screen, with every request that goes to another site than this one, or to the model.
  const start = async (open, { width = 1280, height = 800, device = {}, routes = null, at = "" } = {}) => {
    const out = [];
    const { context, page, errors } = await open(null, { own: false, width, height, device, init: [keep, null], routes: async (c) => {
      c.on("request", (q) => {
        const url = q.url();
        if (/^https?:/.test(url) && (!url.startsWith(`${MAIN}/`) || url.includes("/chat/completions"))) out.push({ to: url.startsWith(`${MAIN}/`) ? "model" : Object.keys(ORIGINS).find((id) => url.startsWith(`${ORIGINS[id]}/`)) ?? url, url });
      });
      await routes?.(c);
    } });
    if (at) await page.evaluate((hash) => { location.hash = hash; }, at);
    const sites = () => out.filter(({ to }) => to !== "model").map(({ to }) => to);
    return { context, page, errors, out, sites };
  };
  // said: the scene's title and line, or the title of the card that waits; act: the one button in it; ownLines: what the board says without a scene.
  const look = async (page) => {
    const seen = await page.evaluate(async () => {
      const { Board } = await import("/js/board.js");
      const text = (s) => { const el = document.querySelector(s); return el?.checkVisibility() ? el.textContent : ""; };
      const { run = "", press = "", guide = "", plan = "", scene = "", card = "" } = document.body.dataset;
      const now = document.querySelector("#now");
      const row = (li) => ({ to: li.dataset.to ?? "", kind: li.dataset.kind ?? "", time: li.querySelector("time")?.textContent ?? "", host: li.querySelector("b")?.textContent.replace(/^to |:$/g, "") ?? "", says: li.querySelector("span")?.textContent ?? "", back: li.querySelector("em")?.textContent ?? "" });
      const lines = [...document.querySelectorAll(".j-earlier li:not(.j-before), .j-lines li")].map(row);
      return { run, press, guide, plan, scene, card, opening: text("#opening"), title: text("#now .now-title"), line: text("#now .now-line"), note: now.checkVisibility() ? [...now.querySelectorAll(".now-note > *")].map((el) => el.textContent) : [],
        acts: [...now.querySelectorAll(".now-act > button")].filter((el) => el.checkVisibility()).map((el) => el.textContent), asks: text("#board .consent .consent-title"), main: [...document.querySelectorAll("#board [data-main]")].filter((el) => el.checkVisibility()).map((el) => el.textContent),
        folded: document.querySelector("#receipt-details:not([hidden], [open])")?.textContent ?? "", ownLines: text("#board-result"), message: text("#board-message"), yeses: [...document.querySelectorAll("#yeses [data-on]")].map((el) => el.dataset.yes).join(), trace: text("#limit-trace"), count: text(".j-count"), foot: text(".j-foot"),
        list: document.querySelector("#journal").open, shown: [...document.querySelectorAll(".j-lines li")].filter((el) => el.checkVisibility()).length, journal: lines.filter((l) => l.to), limits: lines.filter((l) => l.kind === "limit"), hero: Boolean(document.querySelector(".hero")?.checkVisibility()), stage: Boolean(document.querySelector("#stage")?.checkVisibility()),
        screen: [...document.querySelectorAll("#run-bar .mode")].filter((el) => el.checkVisibility()).map((el) => el.textContent).join(), state: Board.state(), hash: location.hash, search: location.search, top: scrollY, sideways: document.documentElement.scrollWidth - innerWidth, pressed: window.pressed };
    });
    for (const key of ["opening", "title", "line", "asks", "ownLines", "message", "trace", "foot"]) seen[key] = plain(seen[key]);
    seen.note = seen.note.map(plain);
    return { ...seen, said: seen.asks || [seen.title, seen.line].filter(Boolean).join(" ") };
  };
  const scenes = (page) => page.evaluate(() => window.scenes);
  // Until the page says that this waits for the visitor.
  const waitsFor = async (page, what, timeout = 30_000) => {
    await page.waitForFunction((w) => document.body.dataset.press === w, what, { timeout });
    await page.waitForTimeout(150);
    return look(page);
  };
  const until = (page, scene, words) => page.waitForFunction(([name, text]) => document.body.dataset.scene === name && document.querySelector("#now").textContent.replaceAll("\u00a0", " ").includes(text), [scene, words], { timeout: 30_000 });
  const CARD = "#board .consent";
  const answer = (page, d) => page.locator(`${CARD} [data-d="${d}"]`).first().click();
  const raise = (page) => page.locator('#now [data-choice="limit"]').click();
  // What has left the page is one line with its count until the visitor presses it.
  const openList = async (page) => { await page.click("#journal > summary"); return look(page); };
  const confirm = async (page) => {
    // On a phone the button stands where Allow was: within a second of that press one more on its spot is not taken (press.js).
    await page.waitForTimeout(1000);
    const gets = plain(await page.locator("#book-gets").innerText());
    let cards = 0;
    await page.click('#now [data-step="3"]');
    // That press is the yes to the booking request, and on a computer it opens the contractor's window, in which by-hand.mjs books. On a phone a card does.
    const window = page.viewportSize().width < 700 ? await waitsFor(page, "window") : null;
    cards += await page.locator(CARD).count();
    if (window) await page.click("[data-open-window]");
    await page.waitForFunction(() => document.querySelector("#board").dataset.booked, null, { timeout: 30_000 });
    await idle(page);
    await page.waitForTimeout(400);
    return { gets, cards, window, booked: await look(page) };
  };
  // Leave the example of a live run: the first screen, loaded anew.
  const leave = async (page) => {
    await page.click("#leave-example");
    await page.waitForFunction(() => !location.search && !location.hash && document.body?.dataset.key && document.body.dataset.ready, null, { timeout: 15_000 });
    await page.waitForTimeout(300);
    return look(page);
  };
  // Nothing that lets a request out, changes the limit or books was pressed by the page.
  const onlySteps = (pressed) => [`the page itself pressed ${pressed.join(", ") || "nothing"}`, pressed.every((p) => p === "step 1" || p === "step 2") && new Set(pressed).size === pressed.length];
  // A live run goes from the contractors' answers to the card of the tenant's page by itself: its limit is there beforehand, and two offers fit it.
  const doorCard = (page) => page.waitForFunction(() => document.body.dataset.card === "tenant" && document.body.dataset.press === "card", null, { timeout: 30_000 }).then(() => look(page));
  // How the card that waits stands on the screen: its question and all of it under the bar, and how far its nearest button, and the line that unfolds
  // the message, are from the last press on the board (kept by whereLast), at whatever time that was.
  const whereLast = (page) => page.evaluate(() => addEventListener("click", (ev) => { if (ev.isTrusted && ev.target.closest("#board")) window.last = { x: ev.clientX, y: ev.clientY }; }, true));
  const stands = async (page) => {
    await page.waitForTimeout(400); // it slides in
    return page.evaluate(() => {
      const box = (el) => el.getBoundingClientRect();
      const card = document.querySelector("#board .consent"), at = window.last;
      const off = (selector) => Math.round(Math.min(...[...card.querySelectorAll(selector)].map((el) => { const b = box(el); return Math.max(b.left - at.x, at.x - b.right, b.top - at.y, at.y - b.bottom); })));
      return { bar: Math.round(box(document.querySelector("#run-bar")).bottom), asks: Math.round(box(card.querySelector(".consent-title")).top), top: Math.round(box(card).top), bottom: Math.round(box(card).bottom),
        last: Math.round(Math.max(...[...card.querySelectorAll("button")].map((el) => box(el).bottom))), main: Math.round(box(card.querySelector("[data-main]")).bottom), height: innerHeight, off: off("button"), line: off("summary") };
    });
  };
  // to: what of the card is in sight, down to its own edge, to its last button in a low window, or to its main one on the lowest phone.
  const standsWell = (what, s, { to = "bottom" } = {}) => [`${what}: the question from ${s.asks}, under the bar to ${s.bar}; the card ${s.top}–${s.bottom} of ${s.height}, its main button to ${s.main}, the last one to ${s.last}; the nearest button ${s.off} px from the press, the line of the message ${s.line}`,
    s.asks >= s.bar && (to === "main" || s.top >= s.bar) && s[to] <= s.height && s.off >= 24 && s.line >= 16];
  const NOT_YET = "Not sent so far: your address, your apartment, your name. Not sent to any site: your limit.";
  const ASK_FIRST = "Ask 3 contractors for a price?";
  const PREPARING = "Preparing three requests… One to each contractor's site. No site has got anything yet.";

  for (const [width, height, device] of [[1280, 800, {}], [390, 844, phone]]) {
    cases[`guide-live-${width}`] = made(async (open) => {
      await router.control({ tailMs: 300 });
      // The first call of the model takes a while, as a real one does.
      let calls = 0;
      const { page, out, sites } = await start(open, { width, height, device, routes: (c) => c.route("**/api/model/chat/completions", async (route) => {
        if (!calls++) await new Promise((done) => setTimeout(done, 3300));
        await route.continue();
      }) });
      const before = await look(page);
      await page.click("#run-order");
      const at0 = await look(page);
      const ask = await waitsFor(page, "card");
      const waits = await page.evaluate(() => window.waits);
      const early = sites();
      await answer(page, "all");
      const door = await doorCard(page);
      const atDoor = sites().filter((to) => to === "tenant-door").length;
      await answer(page, "allow");
      const picked = await waitsFor(page, "confirm");
      const said = await scenes(page);
      const list = await openList(page);
      const others = await page.evaluate(async () => { const { repair } = await import("/js/page.js"); const { window: when, priceUsd } = repair.visit(); return repair.alsoFits().map((o) => ({ cheaper: o.usd < priceUsd, later: o.window > when })); });
      const { gets, cards, window, booked } = await confirm(page);
      // As the visitor left it, whatever becomes of the window.
      if (width > 1000) await page.setViewportSize({ width: 900, height });
      const narrower = await look(page);
      if (width > 1000) await page.setViewportSize({ width, height });
      const hosts = Object.fromEntries(Object.entries(ORIGINS).map(([id, origin]) => [id, new URL(origin).host]));
      const asked = new Set(sites());
      const left = await leave(page);
      // Its visit is booked in this tab: the button opens that board, with nothing to press.
      await page.click("#run-order");
      await page.waitForFunction(() => document.body.dataset.scene === "booked", null, { timeout: 20_000 });
      await page.waitForTimeout(1200);
      const again = await look(page);
      const went = said.map((s) => s.said);
      return [
        [`pressed again after the booking: ${again.said.slice(0, 40)}, pressed by the page: ${again.pressed.join() || "nothing"}`, again.run === "live" && again.state.booked?.code === booked.state.booked.code && !again.pressed.length],
        [`the first screen before the press: ${before.run || "no run"}, its picture there: ${before.stage}`, !before.run && before.hero && before.stage && !before.title],
        [`at once: ${at0.run}, “${plain(at0.screen)}”, the first screen gone, “${at0.opening || at0.said}”`, at0.run === "live" && !at0.hero && Boolean(at0.opening || at0.said) && /^Live /.test(at0.screen)],
        [`until the requests are ready the title says so and counts no seconds (${waits.join(", ")}): “${went.find((s) => s.startsWith("Preparing three")) ?? ""}”`, !waits.length && went.includes(PREPARING)],
        [`the first card: ${ask.said} ${ask.main}`, ask.said === ASK_FIRST && ask.scene === "card" && ask.card === "contractors" && ask.main.join() === "Allow all 3" && !ask.title && ask.count === "nothing yet" && ask.foot === ""],
        [`before the first Allow no request to any site (${early.join() || "none"})`, !early.length],
        [`the limit was there beforehand, two offers fit it and one site has declined: $${door.state.limit}, ${door.state.fits}, ${door.state.declined}`, ask.state.limit === LIVE_USD && door.state.limit === LIVE_USD && door.state.fits === 2 && door.state.declined.join() === "thriftwell" && door.yeses === "limit,contractor" && !door.trace && !door.limits.length && door.count === "3 requests"],
        [`the list: ${door.journal.map((j) => `${j.host} / ${j.says} / ${j.back}`).join("; ")}`, door.journal.map((j) => j.to).join() === "larkspur,tamarack,thriftwell" && door.journal.every((j) => j.host === hosts[j.to] && j.says === "the order, Bronx, the deadline" && /^\d\d:\d\d:\d\d$/.test(j.time))
          && door.journal.map((j) => j.back.replace(/\$\d+/, "$")).join() === "signed offer, $,signed offer, $,declined"],
        [`the tenant's door, asked about by the page's own press: ${door.said} ${door.main}`, door.card === "tenant" && /^Ask the tenant's page/.test(door.said) && door.main.join() === "Allow" && !atDoor],
        [`the visit: ${picked.said} [${picked.acts}] ${picked.yeses}`, picked.scene === "picked" && PICKED.test(picked.said) && picked.acts.join() === "Book this visit" && picked.yeses === "limit,contractor,door" && picked.count === "4 requests" && !picked.guide
          && picked.journal.at(-1).back === `${picked.state.answers.join(", ")}, signed` && picked.state.answers.includes("yes")], // which of the times are a yes changes with the day
        // Which of the two is the earliest changes with the day, too.
        [`next to a cheaper one that is later (${JSON.stringify(others)}) why this one: ${picked.line}`, others.length > 0 && picked.line.includes(" Repairs · the earliest visit that fits · ") === (others.some((o) => o.cheaper) && others.every((o) => o.later))],
        [`the list is one line with its count until the visitor presses it: ${[ask, door, picked].map((s) => `${s.list ? "open" : "folded"}, ${s.count}`).join(" / ")}; then ${list.shown} lines and “${list.foot}”`, [ask, door, picked].every((s) => !s.list && !s.shown && s.foot === "" && s.count) && list.list && list.shown === 3 && list.foot === NOT_YET],
        [`and it stays open as the requests go on (${booked.shown} lines), and in a window of another width`, booked.list && booked.shown === 3 && narrower.list],
        [`the line that the order was read as stands over the button (${picked.note.length} line), and that it may be wrong in “Receipt and details”, folded`, picked.note.length === 1 && picked.note[0].startsWith(`${picked.state.picked.name}' assistant read this as its “`) && /An assistant can read an order wrong or only in part\./.test(picked.folded)],
        [`in between: ${went.map((s) => s.slice(0, 40)).join(" | ")}`, went.some((s) => /^(?:Three|Two) sites are (?:still )?reading the order\. Each site's own AI assistant picks a line of its price list\. Its server sets and signs the price\.$/.test(s)) && went.some((s) => s === "The tenant's page is answering. It got six visit times. No address, no price.")],
        [`never that nothing fits: ${said.filter((s) => /^No (?:visit|offer) fits/.test(s.said)).length}`, !said.some((s) => /^No (?:visit|offer) fits/.test(s.said)) && said.every((s) => s.scene || !s.said || /^Opening /.test(s.said))],
        onlySteps(picked.pressed),
        [`the booking: under the button ${gets} / ${window?.main ?? "its window at the press"}`, /^Gets: your address, the apartment \(number hidden\), .+ Not sent: your limit, the other offers\. You confirm .+ Exact message$/.test(gets) && !cards && (width < 700 ? window.main.join() === "Open the window" : window === null)],
        [`booked: ${booked.said} ${booked.note.join(" / ")} [${booked.acts}] ${booked.journal.at(-1).says} / ${booked.journal.at(-1).back} / ${booked.foot}`, booked.scene === "booked" && booked.title === "Booked." && booked.line.endsWith(` · ${picked.state.picked.name} · $${picked.state.picked.usd}`) && picked.state.picked.usd <= LIVE_USD && booked.acts.join() === "Type your own address"
          && booked.note.includes(`${booked.state.booked.code} · signed by its site`) && booked.note.includes("Sample booking: nobody is coming, and nobody at this address was asked.") && booked.journal.length === 5
          && booked.journal.at(-1).back === `booked, ${booked.state.booked.code}` && booked.foot === "Not sent to any site: your limit."],
        [`the sites that the network saw are those of the list: ${[...asked].join()}`, [...asked].sort().join() === [...new Set(booked.journal.map((j) => j.to))].sort().join()],
        [`the model was asked ${out.filter(({ to }) => to === "model").length} times`, out.some(({ to }) => to === "model")],
        onlySteps(booked.pressed),
        [`Leave the example: the first screen, with nothing of the run (${JSON.stringify([left.run, left.stage, left.search, left.count])})`, !left.run && left.hero && left.stage && !left.search && !left.hash && left.top === 0 && !left.plan],
        [`nothing scrolls sideways (${[before, at0, ask, door, picked, booked].map((s) => s.sideways)})`, [before, at0, ask, door, picked, booked].every((s) => s.sideways <= 0)],
      ];
    }, { site: "trial" });

    // A day on which both contractors are dearer than the limit that is there beforehand: the board says so on their sheets, that their sites were
    // not told it, and which limit two offers fit; the visitor gives that one, and the page goes on to the tenant's door.
    const dearer = made(async (open) => {
      for (const id of ["larkspur", "tamarack"]) await changedSite(id, `parties-guide-dearer-${id}`, "private/terms.json", (text) => { const terms = JSON.parse(text); for (const trade of Object.values(terms.trades)) Object.assign(trade, { list: trade.list + 100, floor: trade.floor + 100 }); return JSON.stringify(terms); });
      const { page } = await start(open, { width, height, device });
      await page.click("#run-order");
      await waitsFor(page, "card");
      await answer(page, "all");
      const nofit = await waitsFor(page, "limit");
      const sheets = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll("#contractor-cards [data-party]")].map((el) => [el.dataset.party, el.querySelector(".verdict")?.textContent ?? ""])));
      await whereLast(page);
      await raise(page);
      const door = await waitsFor(page, "card");
      const card = await stands(page);
      const list = await openList(page);
      return [
        [`nothing fits: ${nofit.said} [${nofit.acts}]`, nofit.scene === "nofit" && nofit.said === NOTHING_FITS(LIVE_USD, nofit.state) && nofit.state.two?.fit === 2 && nofit.acts.join() === `Set limit to $${named(nofit.state)}` && nofit.yeses === "" && nofit.count === "3 requests"],
        [`the list, pressed: ${list.count}, “${list.foot}”`, !door.list && list.shown === 3 && list.count === "3 requests" && list.foot === NOT_YET],
        [`on the sheets: ${JSON.stringify(sheets)}`, ["larkspur", "tamarack"].every((id) => sheets[id] === "over your limit · that site was not told your limit") && sheets.thriftwell === "no line for this job"],
        [`the limit raised by the visitor: ${door.trace} ${door.limits.map((l) => l.says)}`, new RegExp(`^You raised it from \\$${LIVE_USD} to \\$${named(nofit.state)} at \\d\\d:\\d\\d:\\d\\d\\.$`).test(door.trace) && door.limits.length === 1 && door.limits[0].says === `you raised your limit to $${named(nofit.state)} · sent to no site`],
        [`and the tenant's door comes next: ${door.said}`, door.card === "tenant" && door.yeses === "limit,contractor"],
        standsWell("its card", card),
        onlySteps(door.pressed),
        [`nothing scrolls sideways (${[nofit, door].map((s) => s.sideways)})`, [nofit, door].every((s) => s.sideways <= 0)],
      ];
    }, { site: "trial" });
    cases[`guide-dearer-${width}`] = { ...dearer, custom: () => withSitesBack(dearer.custom) };

    // Live and in the recording the card of the tenant's page comes by itself after Allow all 3, to where that button was. Its own buttons stand clear
    // of the press, for a second one there would answer for the tenant, and its question and its main button are in sight all the same; in a low window too.
    cases[`guide-card-whole-${width}`] = made(async (open) => {
      const out = [];
      const sizes = width < 1000 ? [[width, height, "bottom"], [width, 664, "last"], [360, 612, "main"]] : [[width, height, "bottom"], [width, 650, "last"]];
      for (const [wide, low, to] of sizes) for (const live of [false, true]) out.push(...await Promise.all(["at the upper edge", "in the middle", "at the lower edge"].map(async (where, i) => {
        const { page } = await start(open, { width: wide, height: low, device, at: live ? "" : "#recorded-run" });
        if (live) await page.click("#run-order");
        await waitsFor(page, "card");
        const button = page.locator('#board .consent [data-d="all"]');
        await button.scrollIntoViewIfNeeded();
        const box = await button.boundingBox();
        await whereLast(page);
        const at = [box.x + box.width / 2, box.y + [3, box.height / 2, box.height - 3][i]];
        await (device.hasTouch ? page.touchscreen.tap(...at) : page.mouse.click(...at));
        await doorCard(page);
        return standsWell(`${live ? "live" : "recording"}, ${wide}×${low}, Allow all 3 pressed ${where}`, await stands(page), { to });
      })));
      return out;
    }, { site: "trial" });
  }

  // On a phone the price lists stand under the sheet that says what goes on, and stay where they are as the answers come, one after another, until
  // the tenant's door takes their place. The page presses step 2 by itself: what it takes away at once is not shown before.
  cases["guide-no-jump-390"] = made(async (open) => {
    const { page } = await start(open, { width: 390, height: 844, device: phone });
    await router.control({ slow: { "Sample Larkspur Repairs": 900, "Sample Tamarack Repairs": 1500, "Sample Thriftwell Repairs": 2600 } });
    await page.evaluate(() => {
      window.tops = []; // of the first price list, frame by frame, while the sites read
      window.jumps = [];
      const frame = () => {
        const { scene = "" } = document.body.dataset;
        const list = document.querySelector('#board:not([data-order="door"]) #contractor-cards .party');
        const top = list && Math.round(list.getBoundingClientRect().top + scrollY);
        if (window.scenes.some((s) => s.scene === "read") && list && window.tops.at(-1)?.top !== top) window.tops.push({ top, scene });
        requestAnimationFrame(frame);
      };
      requestAnimationFrame(frame);
      if (PerformanceObserver.supportedEntryTypes?.includes("layout-shift")) new PerformanceObserver((list) => { for (const e of list.getEntries()) if (!e.hadRecentInput) window.jumps.push({ at: e.startTime, by: e.value }); }).observe({ type: "layout-shift" });
    });
    await page.click("#run-order");
    await waitsFor(page, "card");
    await page.waitForTimeout(1000);
    await answer(page, "all");
    await doorCard(page);
    await page.waitForTimeout(600);
    const { tops, jumps, said } = await page.evaluate(() => ({ tops: window.tops, jumps: window.jumps, said: window.scenes }));
    // Of one second, as the browsers count it: the shifts with less than a second between them.
    const sums = jumps.reduce((all, { at, by }) => { const last = all.at(-1); if (last && at - last.at < 1000) Object.assign(last, { at, by: last.by + by }); else all.push({ at, by }); return all; }, []).map(({ by }) => by);
    const short = said.slice(0, -1).map((s, i) => ({ ...s, ms: said[i + 1].at - s.at })).filter((s) => s.scene === "fits");
    return [
      [`the price lists stay where they are from the first answer to the tenant's door: ${tops.map((t) => `${t.top} (${t.scene})`).join(", ")}`, tops.length > 0 && tops.every((t) => Math.abs(t.top - tops[0].top) <= 2)],
      [`nothing is said that the page's own press takes away at once: ${short.map((s) => `“${s.said}” for ${s.ms} ms`).join("; ") || "nothing"}`, !short.length],
      [`the shifts that the browser counts, less than 0.1 together: ${sums.map((by) => by.toFixed(3)).join(", ") || (BROWSER === "chromium" ? "none" : "it counts none")}`, sums.every((by) => by < 0.1)],
    ];
  }, { site: "trial" });

  // Another order in the place of the recorded one, for work on nobody's price list.
  const withOrder = (words) => (c) => c.route("**/copy/violations/*.json", async (route) => {
    const response = await route.fetch();
    const file = await response.json();
    const [id, text] = ["violationid", "novdescription"].map((field) => file.violation_fields.indexOf(field));
    for (const row of file.buildings[EXAMPLE.building.id]?.violations ?? []) if (String(row[id]) === recorded.id) row[text] = row[text].replace(/SECURE THE LOOSE UPPER CABINET/, words);
    await route.fulfill({ response, json: file });
  });
  // The run goes another way than the example's: no scene, the board says why in its own lines and has its buttons, and nobody leads any more.
  const wentAnotherWay = (seen) => !seen.scene && !seen.said && !seen.guide && !seen.press;
  cases["guide-all-declined"] = made(async (open) => {
    const { page } = await start(open, { routes: withOrder("SECURE THE LOOSE HANDRAIL") });
    await page.click("#run-order");
    await waitsFor(page, "card");
    await answer(page, "all");
    await idle(page);
    await page.waitForTimeout(500);
    const seen = await look(page);
    return [
      [`the board: ${seen.ownLines.slice(0, 140)}`, wentAnotherWay(seen) && seen.state.declined.length === 3 && seen.ownLines.startsWith("No visit fits yet. All three contractors declined this kind of work.")],
      [`the list has the three answers: ${seen.journal.map((j) => j.back)}`, seen.journal.every((j) => j.back === "declined") && seen.journal.length === 3 && seen.yeses === ""],
      onlySteps(seen.pressed),
    ];
  }, { site: "trial" });

  // Nobody is at the door at any of the times: the board says what helps, and step 2 is not pressed again.
  const closed = made(async (open) => {
    await changedSite("tenant-door", "parties-guide-closed", "private/door.json", (text) => JSON.stringify({ ...JSON.parse(text), hours: {} }));
    const { page } = await start(open);
    await page.click("#run-order");
    await waitsFor(page, "card");
    await answer(page, "all");
    await doorCard(page);
    await answer(page, "allow");
    await idle(page);
    await page.waitForTimeout(900);
    const seen = await look(page);
    return [
      [`the board: ${seen.ownLines.slice(0, 160)}`, wentAnotherWay(seen) && seen.state.answers?.every((a) => a === "no") && /The tenant's page said no to all 6 times/.test(seen.ownLines)],
      [`the list: ${seen.journal.at(-1).back}`, /^no(, no)*, signed$/.test(seen.journal.at(-1).back) && seen.yeses === "limit,contractor"],
      onlySteps(seen.pressed),
    ];
  }, { site: "trial" });
  cases["guide-door-closed"] = { ...closed, custom: () => withSitesBack(closed.custom) };

  // One site's assistant answers late, and the visitor declines another: the scene follows the board, and says no more than is there.
  cases["guide-one-by-one"] = made(async (open) => {
    await router.control({ slow: { "Tamarack Repairs": 2500 } });
    const { page } = await start(open);
    await page.click("#run-order");
    const all = await waitsFor(page, "card");
    await oneByOne(page);
    await page.waitForTimeout(250);
    const one = await look(page);
    await answer(page, "allow");
    await page.waitForFunction(() => document.querySelector("#board .consent")?.dataset.asks === "tamarack", null, { timeout: 15_000 });
    await page.waitForTimeout(150);
    const two = await look(page);
    await answer(page, "allow");
    await page.waitForFunction(() => document.querySelector("#board .consent")?.dataset.asks === "thriftwell", null, { timeout: 15_000 });
    await page.waitForTimeout(150);
    const three = await look(page);
    await answer(page, "decline");
    await until(page, "read", "One site is still reading the order.");
    const reading = await look(page);
    const end = await doorCard(page);
    return [
      [`${[all, one, two, three].map((s) => `${s.said} [${s.main}]`).join(" / ")}`, [all, one, two, three].map((s) => s.main.join()).join() === "Allow all 3,Allow,Allow,Allow" && all.said === ASK_FIRST && one.said === "Ask Larkspur Repairs for a sealed offer?" && two.said === "Ask Tamarack Repairs for a sealed offer?" && three.said === "Ask Thriftwell Repairs for a sealed offer?"],
      [`while one still reads: ${reading.said} [${reading.acts}]`, reading.line === "Each site's own AI assistant picks a line of its price list. Its server sets and signs the price." && !reading.acts.length],
      [`the list has what went and no more: ${end.journal.map((j) => `${j.to} ${j.back}`)}`, end.journal.map((j) => j.to).join() === "larkspur,tamarack" && end.count === "2 requests"],
      [`the run goes on with the two that were asked: ${end.said}, ${end.state.fits} offers fit`, end.state.fits === 2 && end.yeses === "limit,contractor"],
      onlySteps(end.pressed),
    ];
  }, { site: "trial" });

  // The assistant asks two of the three that the visitor has let it ask: the page presses step 1 once more, and that needs no new card.
  // One that the visitor has declined is not asked again.
  cases["guide-forgets-one"] = made(async (open) => {
    await router.control({ scenario: "forgets-one" });
    const { page } = await start(open);
    await page.click("#run-order");
    await waitsFor(page, "card");
    await answer(page, "all");
    await page.waitForFunction(() => document.querySelectorAll("#journal li[data-to] em").length === 3, null, { timeout: 30_000 });
    const door = await doorCard(page);
    const said = await scenes(page);
    const other = await start(open);
    await other.page.click("#run-order");
    await waitsFor(other.page, "card");
    await oneByOne(other.page);
    await answer(other.page, "decline");
    await waitsFor(other.page, "card");
    await answer(other.page, "allow");
    await idle(other.page);
    await other.page.waitForTimeout(1200);
    const declined = await look(other.page);
    return [
      [`the page pressed ${door.pressed.join(", ")}; the list: ${door.journal.map((j) => `${j.to} ${j.back}`)}`, door.pressed.join() === "step 1,step 1,step 2" && door.journal.map((j) => j.to).join() === "larkspur,tamarack,thriftwell" && door.count === "3 requests"],
      [`with one card for the three (${said.filter((s) => /^Ask .+ (?:for a sealed offer|for a price)\?/.test(s.said)).length})`, said.filter((s) => /^Ask .+ (?:for a sealed offer|for a price)\?/.test(s.said)).length === 1 && door.state.declined.join() === "thriftwell"],
      [`where the visitor answered card by card, and declined one, step 1 is pressed once: ${declined.pressed.join(", ")}; ${declined.journal.map((j) => j.to)}`, declined.pressed.filter((p) => p === "step 1").length === 1 && declined.journal.map((j) => j.to).join() === "tamarack"],
    ];
  }, { site: "trial" });

  // Faster than the page: every step is pressed as soon as it can be. Each goes out once.
  cases["guide-visitor-first"] = made(async (open) => {
    const { page } = await start(open);
    await page.evaluate(() => {
      const press = () => { for (const n of [1, 2]) { const b = document.querySelector(`#board [data-step="${n}"]`); if (b && !b.disabled && !window[`by${n}`]) { window[`by${n}`] = 1; b.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 1 })); } } };
      setInterval(press, 5);
    });
    await page.click("#run-order");
    await waitsFor(page, "card");
    await answer(page, "all");
    await doorCard(page);
    await answer(page, "allow");
    const picked = await waitsFor(page, "confirm");
    const messages = await page.evaluate(() => [...document.querySelectorAll("#ns-msgs [data-step-message]")].map((m) => m.dataset.stepMessage));
    return [
      [`the messages of the steps: ${messages}; the list: ${picked.journal.map((j) => j.to)}`, messages.join() === "1,2" && picked.journal.length === 4],
      [`${picked.said}`, PICKED.test(picked.said)],
    ];
  }, { site: "trial" });

  // Left with a card on the screen, and begun again; left for another page after the answers, and back by the browser's Back.
  cases["guide-left-and-back"] = made(async (open) => {
    const { page, sites } = await start(open);
    await page.click("#run-order");
    await waitsFor(page, "card");
    const left = await leave(page);
    const none = sites();
    await page.click("#run-order");
    const again = await waitsFor(page, "card");
    await answer(page, "all");
    const door = await doorCard(page);
    await page.goto(`${MAIN}/about.html`);
    await page.goBack();
    await page.waitForFunction(() => document.body?.dataset.run === "live", null, { timeout: 15_000 });
    const back = await doorCard(page);
    await answer(page, "allow");
    const picked = await waitsFor(page, "confirm");
    return [
      [`left: ${JSON.stringify([left.run, left.stage, left.search])}, and nothing went to a site (${none})`, !left.run && left.stage && !left.search && !none.length],
      [`begun again: ${again.said}`, again.said === ASK_FIRST && again.count === "nothing yet"],
      [`back from another page the run is where it was: ${back.said}`, back.said === door.said && back.state.offers.length === 2 && back.state.limit === LIVE_USD],
      [`and goes on: ${picked.said}`, PICKED.test(picked.said)],
      onlySteps(picked.pressed),
    ];
  }, { site: "trial", allowed: (text) => ["Load failed", "NetworkError when attempting to fetch resource."].includes(text) }); // of WebKit and of Firefox, for a file that the page was left in the middle of

  // Out before the run: the button is the recording's, and nothing goes anywhere.
  cases["guide-model-out-before"] = { ...made(async (open) => {
    await router.control({ keyLeft: 0 });
    const { page, out } = await start(open);
    const button = await page.evaluate(() => document.querySelector("#run-order").innerText);
    await page.click("#run-order");
    const card = await waitsFor(page, "card");
    await page.waitForTimeout(3500);
    const still = await look(page);
    await answer(page, "all");
    const door = await doorCard(page);
    await answer(page, "allow");
    const picked = await waitsFor(page, "confirm");
    await page.click("#leave-example");
    await page.waitForFunction(() => !document.body.dataset.run, null, { timeout: 15_000 });
    await page.waitForTimeout(400);
    const left = await look(page);
    return [
      [`the button: ${plain(button)}`, plain(button) === "Watch the recorded run"],
      [`${card.run}, ${plain(card.screen)}: ${card.said}`, card.run === "recording" && /^Recording /.test(card.screen) && card.said === ASK_FIRST],
      ["a card of a recording that the visitor goes through waits for the visitor", still.press === "card" && still.count === "nothing yet"],
      [`the list has no time: ${door.journal.map((j) => `${j.host} ${j.time}`)}`, door.journal.length === 3 && door.journal.every((j) => !j.time)],
      [`the limit is the one of a live run, two offers fit it, and nobody raises it: $${door.state.limit}, ${door.state.fits}, ${picked.trace || "no trace"}`, door.state.limit === LIVE_USD && door.state.fits === 2 && !picked.trace && !picked.limits.length],
      onlySteps(picked.pressed),
      [`nothing went out (${out.map(({ url }) => url)})`, !out.length],
      [`left: the first screen (${JSON.stringify([left.run, left.stage, left.hash])})`, !left.run && left.stage && !left.hash && left.top === 0],
    ];
  }, { site: "trial" }), upstream: "http://127.0.0.1:18091/guide-out-before/v1" };

  // Out in the middle: the page changes nothing by itself. By the visitor's press the recording begins, from the start.
  cases["guide-model-out-midway"] = made(async (open) => {
    // The four calls of step 1 are answered, and none after them.
    await router.control({ tag: "midway", fail: { midway: Object.fromEntries(Array.from({ length: 20 }, (_, i) => [i + 5, "spent"])) } });
    const { page, out } = await start(open);
    await page.click("#run-order");
    await waitsFor(page, "card");
    await answer(page, "all");
    await page.waitForFunction(() => document.querySelector("#board-message").textContent && !document.body.dataset.scene, null, { timeout: 30_000 });
    await idle(page);
    await page.waitForTimeout(1500);
    const seen = await look(page);
    const before = out.length;
    await page.locator("#board button", { hasText: "Switch to the recording" }).click();
    const card = await waitsFor(page, "card");
    await answer(page, "all");
    const door = await doorCard(page);
    const after = out.length;
    const left = await leave(page);
    return [
      [`the board: ${seen.message}`, wentAnotherWay(seen) && seen.run === "live" && seen.state.trouble === "used-up" && seen.state.model.state === "needed" && seen.message.length > 20],
      onlySteps(seen.pressed),
      [`the recording at the visitor's press, from the start: ${plain(card.screen)} ${card.said}, ${door.said}`, card.run === "recording" && card.said === ASK_FIRST && card.count === "nothing yet" && door.card === "tenant"],
      [`and nothing went out for it (${after - before})`, after === before],
      [`left: the first screen (${JSON.stringify([left.run, left.stage, left.search, left.hash])})`, !left.run && left.stage && !left.search && !left.hash],
    ];
  }, { site: "trial" });

  // By itself, from the link on the first screen and from the address: to the booking, with nothing sent and no word of “live”.
  cases["guide-watch"] = made(async (open) => {
    const { context, page, out } = await start(open);
    const t0 = Date.now();
    await page.click("#watch-recording");
    const at0 = await look(page);
    const seen = [];
    let words = "";
    while (Date.now() - t0 < 75_000) {
      const now = await look(page);
      if (now.said && now.said !== seen.at(-1)?.said) seen.push({ said: now.said, at: Math.round((Date.now() - t0) / 100) / 10 });
      words += ` ${await page.evaluate(() => document.body.innerText)}`;
      if (now.state.booked) break;
      await page.waitForTimeout(250);
    }
    const took = (Date.now() - t0) / 1000;
    await page.waitForTimeout(500);
    const end = await look(page);
    const linked = await context.newPage();
    const sentBy = [];
    linked.on("request", (q) => { if (/^https?:/.test(q.url()) && !q.url().startsWith(`${MAIN}/`)) sentBy.push(q.url()); });
    await linked.goto(`${MAIN}/#watch`);
    await linked.waitForFunction(() => document.body?.dataset.press === "card", null, { timeout: 30_000 });
    const byLink = await look(linked);
    // The visitor takes it over: the next card waits.
    await linked.click('#board .consent [data-d="all"]');
    await linked.waitForFunction(() => document.body.dataset.card === "tenant" && document.body.dataset.press === "card", null, { timeout: 15_000 });
    await linked.waitForTimeout(3600);
    const taken = await look(linked);
    await linked.close();
    return [
      [`from the first moment: ${plain(at0.screen)}`, at0.run === "recording" && /^Recording /.test(at0.screen)],
      [`to the booking in ${took.toFixed(1)} s: ${seen.map((s) => `${s.at} ${s.said.slice(0, 34)}`).join(" | ")}`, took >= 33 && took <= 47 && Boolean(end.state.booked) && end.state.booked.code === EXAMPLE.window.reference],
      [`the list: ${end.journal.map((j) => j.back).join("; ")}`, end.journal.length === 5 && end.journal.at(-1).back === `booked, ${EXAMPLE.window.reference}`],
      [`nothing went out (${[...out.map(({ url }) => url), ...sentBy]})`, !out.length && !sentBy.length],
      [`no word of “live” on the screen (${/.{0,30}\blive\b.{0,30}/i.exec(words.replaceAll("Run it live", ""))?.[0] ?? "none"})`, !/\bLIVE\b|\bLive\b/.test(words.replaceAll("Run it live", ""))],
      [`the address #watch does the same: ${byLink.said.slice(0, 40)}`, byLink.run === "recording" && byLink.hash === "#recorded-run"],
      [`and who presses goes on alone: ${taken.said}`, taken.press === "card" && taken.card === "tenant"],
    ];
  }, { site: "trial" });

  // Pressed before the page knows what the assistant runs on: it waits for that, and never shows one run for the other.
  cases["guide-pressed-early"] = made(async (open) => {
    const { context } = await start(open);
    const out = [];
    for (const [state, run, first] of [["on", "live", "Opening the city's order from today's copy of its records…"], ["used-up", "recording", "Opening the recorded run…"]]) {
      await context.route("**/api/model/status", async (route) => {
        await new Promise((done) => setTimeout(done, 1500));
        await route.fulfill({ json: { state, limit: null } });
      });
      const page = await context.newPage();
      await page.goto(`${MAIN}/`);
      await page.waitForSelector("#run-order");
      await page.waitForFunction(() => window.pressed && document.body.dataset.ready);
      await page.evaluate(() => { window.runs = []; new MutationObserver(() => window.runs.push(document.body.dataset.run ?? "")).observe(document.body, { attributes: true, attributeFilter: ["data-run"] }); });
      await page.click("#run-order");
      const at0 = await page.evaluate(() => [document.body.dataset.run ?? "", document.body.dataset.key ?? ""]);
      await waitsFor(page, "card");
      const seen = await page.evaluate(() => [...new Set(window.runs)].join());
      const said = (await scenes(page)).map((s) => s.said);
      out.push([`the model ${state}, known a moment later: ${JSON.stringify(at0)}, then ${seen}; ${said.join(" | ")}`, at0.join() === "," && seen === run && said.filter((s) => s.startsWith("Opening ")).every((s) => s === first) && said.at(-1) === ASK_FIRST]);
      await page.close();
      await context.unroute("**/api/model/status");
    }
    return out;
  }, { site: "trial" });

  // On the visitor's own AI provider the run is as live as on the trial model.
  cases["guide-own-provider"] = made(async (open) => {
    const { page } = await open(null, { own: true, width: 1280, height: 800, init: [keep, null] });
    await page.click("#run-order");
    await waitsFor(page, "card");
    await answer(page, "all");
    const door = await doorCard(page);
    return [[`${door.run}: ${door.said}`, door.run === "live" && door.scene === "card" && door.journal.length === 3], onlySteps(door.pressed)];
  });

  // A saved setup whose model the provider has since taken off its list: the runtime sends nothing and says so in its settings alone. The board
  // says it as well, with what to do, in the live run of the example, with the way to the recording, and on a repair of the visitor's own.
  cases["model-gone"] = made(async (open) => {
    const routes = (c) => c.route("**/v1/models", (route) => route.fulfill({ json: { data: [{ id: "another-model" }] }, headers: { "Access-Control-Allow-Origin": "*" } }));
    const GONE = "Your AI provider does not know this model or this address. Choose another model under Advanced settings in AI model settings, or see the example run.";
    const out = [];
    for (const on of [null, { building: h.target.building, violation: h.target.violation }]) {
      const { page } = await open(on, { own: true, width: 1280, height: 800, routes, init: [keep, null] });
      let calls = 0;
      page.on("request", (q) => { calls += Number(q.url().includes("/chat/completions")); });
      await page.click(on ? '#board [data-step="1"]' : "#run-order");
      const told = await page.waitForFunction((said) => document.querySelector("#board-message").textContent.startsWith(said), GONE, { timeout: 5000 }).then(() => true, () => false);
      await page.waitForTimeout(500);
      const seen = await look(page);
      const shown = await page.evaluate(() => ({ recording: Boolean(document.querySelector("#board [data-switch-recording]")?.checkVisibility()), field: document.activeElement?.id, step: document.querySelector('#board [data-step="1"]')?.disabled }));
      out.push([`${on ? "a repair of one's own" : "the live run of the example"}: ${seen.message || seen.said} ${JSON.stringify(shown)}`, told && !/Preparing/.test(seen.said) && shown.recording === !on && !calls && !seen.state.running && (!on || !shown.step)]);
      if (!on) {
        await page.click("#board [data-switch-recording]");
        const card = await waitsFor(page, "card");
        out.push([`and its button goes over to the recording: ${card.run}, ${card.message}`, card.run === "recording" && !card.message]);
      }
    }
    return out;
  });

  // The recording opened over a repair of the visitor's own, and left: that repair is there again, and nobody leads through it.
  cases["guide-over-own-repair"] = made(async (open) => {
    const on = { building: h.target.building, violation: h.target.violation };
    const { page } = await open(on, { own: false, width: 1280, height: 800, limit: 300, init: [keep, null] });
    const own = await look(page);
    await page.evaluate(() => { location.hash = "#recorded-run"; });
    const card = await waitsFor(page, "card");
    await page.click("#leave-example");
    await page.waitForFunction(() => !document.body.dataset.run && document.body.dataset.example !== "on", null, { timeout: 15_000 });
    await page.waitForTimeout(500);
    const back = await look(page);
    const id = await page.evaluate(async () => (await import("/js/page.js")).repair.violation.id);
    // The example run live from there: nothing is pressed on the visitor's own repair on the way.
    await page.evaluate(() => {
      window.pressed = [];
      window.on = [];
      addEventListener("click", async (ev) => { if (!ev.isTrusted && ev.target.closest?.("[data-step]")) { const { repair } = await import("/js/page.js"); window.on.push(repair.violation.id); } }, true);
      document.querySelector("#run-again, #run-order").click();
    });
    const live = await waitsFor(page, "card");
    const pressedOn = await page.evaluate(() => window.on);
    return [
      [`and the example live over it: ${live.said}, pressed on ${pressedOn}`, live.run === "live" && live.state.live && pressedOn.join() === EXAMPLE.violationId && live.count === "nothing yet"],
      [`on a repair of one's own the visitor presses: ${own.said} [${own.acts}] ${JSON.stringify([own.run, own.guide, own.press])}`, !own.run && !own.guide && !own.press && own.scene === "start" && own.acts.join() === "Ask three contractors" && own.count === "nothing yet"],
      [`the recording over it: ${plain(card.screen)}`, card.run === "recording"],
      [`left: ${JSON.stringify([back.run, back.said, back.state.limit, back.count, back.hero, back.stage])}`, !back.run && back.said === own.said && back.state.limit === 300 && id === on.violation.id && back.plan === own.plan && !back.stage && back.count === "nothing yet"],
      [`its first step waits for the visitor (${back.pressed.join()})`, back.pressed.join() === "step 1" && back.state.step === 1 && !back.state.running && back.acts.join() === own.acts.join()],
    ];
  }, { site: "trial" });

  // From the recording to the same order live, by its button.
  cases["guide-recording-to-live"] = made(async (open) => {
    const { page } = await start(open, { at: "#recorded-run" });
    const card = await waitsFor(page, "card");
    await page.evaluate(() => { window.pressed = []; });
    await page.click("#run-live");
    await page.waitForFunction(() => document.body.dataset.run === "live", null, { timeout: 10_000 });
    const live = await waitsFor(page, "card");
    await answer(page, "all");
    const door = await doorCard(page);
    return [
      [`${plain(card.screen)} / ${plain(live.screen)}`, card.run === "recording" && live.run === "live" && live.state.live && live.count === "nothing yet" && card.state.limit === LIVE_USD && live.state.limit === LIVE_USD],
      [`the live list has its own three: ${door.journal.map((j) => j.time)}`, door.journal.length === 3 && door.journal.every((j) => j.time)],
      onlySteps(door.pressed),
    ];
  }, { site: "trial" });
  return cases;
}

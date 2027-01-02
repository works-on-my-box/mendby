// The cases promise-…: what the pages say of themselves, held against the browser's network and against the site's own files. Before the
// first Allow no contractor's site and no tenant's page is asked for anything, and the list "What has left this page" has a line for
// every request that the network saw, to the same site (promise-live, on the example run from the main button; promise-own-repair, by
// the visitor's hand, with a card declined). A recording asks no site and no model, and never says "Live" (promise-recording). With no
// model to run on, the main button says that it is the recording before it is pressed (promise-used-up). A page opened with an address
// never shows the first screen (promise-no-flash). A decision pressed again and again on one spot is that one decision, though the page
// goes on by itself after it (promise-same-spot). The numbers of the reading test are those of data/readings/result.json
// (promise-numbers). The page for a price list of one's own gets the order that the contractors' sites got (promise-own-list). On a
// phone nothing is wider than its place, in any state (promise-narrow-390). The addresses on the first card are whole (promise-addresses-whole).
import { readFile } from "node:fs/promises";
import { byHand, idle, LIVE_USD, oneByOne, plain } from "./by-hand.mjs";

const { assistants, wordMatching } = JSON.parse(await readFile(new URL("../data/readings/result.json", import.meta.url), "utf8"));
const README = await readFile(new URL("../README.md", import.meta.url), "utf8");

// Every word on the screen, in a title or read aloud, while a recording runs: the ones that say "Live". And what the bar says in the
// first frame of it.
const hearLive = () => {
  window.saysLive = [];
  window.looks = 0;
  const look = () => {
    if (document.body?.dataset.run !== "recording") return;
    looks += 1;
    const marked = [...document.querySelectorAll("[title], [aria-label], [alt], [placeholder]")].filter((el) => el.checkVisibility()).flatMap((el) => ["title", "aria-label", "alt", "placeholder"].map((name) => el.getAttribute(name) ?? ""));
    for (const [said] of [document.title, document.body.innerText, ...marked].join("\n").matchAll(/.{0,40}\b(?:Live|LIVE)\b.{0,40}/g)) if (!saysLive.includes(said)) saysLive.push(said);
  };
  setInterval(look, 100);
  addEventListener("DOMContentLoaded", () => new MutationObserver(() => {
    if (document.body.dataset.run !== "recording" || window.firstFrame) return;
    requestAnimationFrame(() => { window.firstFrame ??= [...document.querySelectorAll("#run-bar .mode")].filter((el) => el.checkVisibility()).map((el) => el.innerText).join(" | "); look(); });
  }).observe(document.body, { attributes: true, attributeFilter: ["data-run"] }));
};

// What of the page is wider than its own place or stands out of the window. The addresses are as they are online, which is longer than on
// this computer.
const ONLINE = { "localhost:18081": "sample-larkspur.pages.dev", "localhost:18082": "sample-thriftwell.pages.dev", "localhost:18084": "sample-tamarack.pages.dev", "[::1]:18083": "sample-tenant-door.pages.dev", "127.0.0.1:18080": "mendby.pages.dev" };
const sticksOut = (page) => page.evaluate((online) => {
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = texts.nextNode(); n; n = texts.nextNode()) for (const [from, to] of Object.entries(online)) if (n.data.includes(from)) n.data = n.data.replaceAll(from, to);
  const hidden = (el) => { for (let e = el; e; e = e.parentElement) if (getComputedStyle(e).clipPath === "inset(50%)") return true; return false; };
  const name = (el) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}${el.classList.length ? `.${[...el.classList].join(".")}` : ""}`;
  // Not text: the bar that slides under a running step, and Copy, whose place for a finger is larger than the button (styles.css).
  const shown = [...document.querySelectorAll("body *")].filter((el) => !el.closest("svg, .activity-bar, .copy") &&el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }) && !hidden(el));
  const wide = shown.filter((el) => el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1 && !el.matches("input, select, textarea") && getComputedStyle(el).display !== "inline").map((el) => `${name(el)} ${el.scrollWidth} > ${el.clientWidth}`);
  const out = shown.filter((el) => { const { left, right, width } = el.getBoundingClientRect(); return width > 1 && (right > innerWidth + 1 || left < -1); }).map((el) => `${name(el)} to ${Math.round(el.getBoundingClientRect().right)} of ${innerWidth}`);
  return [...wide, ...out, ...(document.documentElement.scrollWidth > innerWidth ? [`the page ${document.documentElement.scrollWidth} > ${innerWidth}`] : [])].slice(0, 6);
}, ONLINE);

export function promiseCases(h) {
  const { EXAMPLE, BROWSER, MAIN, ORIGINS, router, target, wholeBuilding } = h;
  const { made } = byHand(h);
  const recorded = EXAMPLE.building.violations.find((v) => v.id === EXAMPLE.violationId);
  const phone = { hasTouch: true, ...(BROWSER === "firefox" ? {} : { isMobile: true }) };
  const SIZES = [[1280, 800, {}], [390, 844, phone]];
  const cases = {};

  // Every request of these pages that goes to another site, to a model, or to the AI provider that the visitor has connected.
  const PROVIDER = new URL(router.url).origin;
  const network = (context) => {
    const all = [];
    context.on("request", (q) => {
      const url = q.url();
      if (!/^https?:/.test(url)) return;
      const { origin, pathname } = new URL(url);
      const to = pathname.endsWith("/chat/completions") ? "model" : origin === PROVIDER ? "provider" : origin === MAIN ? "" : Object.keys(ORIGINS).find((id) => origin === ORIGINS[id]) ?? url;
      if (to) all.push({ to, url, method: q.method(), path: pathname, body: q.postData() ?? "" });
    });
    return { all, sites: () => all.filter(({ to }) => !["model", "provider"].includes(to)), models: () => all.filter(({ to }) => to === "model").length,
      // What a site is asked: its offer, the tenant's answer, the booking.
      asked: () => all.filter(({ to, method, path }) => to in ORIGINS && method === "POST" && /^\/api\/(?:offer|answer|book)$/.test(path)) };
  };
  const start = async (open, { on = null, ...more } = {}) => {
    let net;
    const opened = await open(on, { own: false, routes: (context) => { net = network(context); }, ...more });
    return { ...opened, net };
  };
  const journal = (page) => page.evaluate(() => [...document.querySelectorAll("#journal li[data-to]")].map((li) => ({ to: li.dataset.to, host: li.querySelector("b").textContent.replace(/^to |:$/g, ""), says: li.querySelector("span").textContent })));
  const HOST = Object.fromEntries(Object.entries(ORIGINS).map(([id, origin]) => [id, new URL(origin).host]));
  // The list and the network say the same: as many lines as requests, to the same sites.
  const agree = async (page, net, what) => {
    const lines = await journal(page), asked = net.asked();
    return [`${what}: ${lines.length} lines for ${asked.length} requests, to ${asked.map(({ to }) => to).join() || "nobody"}`, lines.map(({ to }) => to).sort().join() === asked.map(({ to }) => to).sort().join() && lines.every(({ to, host }) => host === HOST[to])];
  };
  const waitsFor = async (page, what) => {
    await page.waitForFunction((w) => document.body.dataset.press === w, what, { timeout: 30_000 });
    await page.waitForTimeout(150);
  };
  const answer = (page, d) => page.locator(`#board .consent [data-d="${d}"]`).first().click();
  const booked = async (page) => {
    await page.waitForFunction(() => document.querySelector("#board").dataset.booked, null, { timeout: 30_000 });
    await idle(page);
    await page.waitForTimeout(300);
  };
  const tenantCard = (page) => page.waitForFunction(() => document.body.dataset.card === "tenant" && document.body.dataset.press === "card", null, { timeout: 30_000 });
  // The example run, which the page leads (js/guide.js), from the press that starts it: at(name) at each stop.
  const run = async (page, at, { live = true } = {}) => {
    await waitsFor(page, "card");
    await at("the first card");
    await answer(page, "all");
    await page.waitForTimeout(150);
    await at("the sites read");
    await tenantCard(page);
    await at("the tenant's card");
    await answer(page, "allow");
    await waitsFor(page, "confirm");
    await at("the visit");
    // On a phone the button stands where Allow was: within a second of that press one more on its spot is not taken (press.js).
    await page.waitForTimeout(1000);
    // That press is the yes to the booking request, and has no card after it. On a computer it opens the contractor's window, in which by-hand.mjs books.
    await page.click('#board [data-step="3"]');
    if (live && page.viewportSize().width < 700) {
      await waitsFor(page, "window");
      await at("the window's card");
      await page.click("#board [data-open-window]");
    }
    await booked(page);
    await at("the booking");
  };
  const street = EXAMPLE.building.address.streetname;
  // Of what the sites got: the address and the apartment only with the booking.
  const tellsPlace = ({ body }) => body.toUpperCase().includes(street) || JSON.stringify(body).includes(`"${recorded.apartment}`);

  for (const [width, height, device] of SIZES) {
    cases[`promise-live-${width}`] = made(async (open) => {
      const { page, net } = await start(open, { width, height, device });
      await page.click("#run-order");
      const out = [];
      let early = null;
      await run(page, async (what) => {
        if (what === "the first card") {
          // The visitor reads it, and goes over what can be pressed.
          for (const el of await page.locator("#board a:visible, #board button:visible").all()) await el.hover({ timeout: 1000 }).catch(() => {});
          await page.waitForTimeout(2000);
          early = net.sites().map(({ url }) => url);
          out.push([`before the first Allow no request to any other site: ${early.join(", ") || "none"}, with ${net.models()} of the model`, !early.length && net.models() > 0]);
        }
        if (["the first card", "the answers", "the tenant's card", "the visit", "the booking"].includes(what)) out.push(await agree(page, net, what));
      });
      const asked = net.asked();
      return [...out,
        [`the requests in their order: ${asked.map(({ to, path }) => `${to} ${path.split("/").at(-1)}`).join(", ")}`, asked.length === 5 && asked.slice(0, 3).every(({ path }) => path.endsWith("/offer")) && asked[3].path.endsWith("/answer") && asked[4].path.endsWith("/book")],
        [`the address goes with the booking alone (${asked.map((q) => tellsPlace(q))})`, asked.slice(0, 4).every((q) => !tellsPlace(q)) && tellsPlace(asked[4])],
        [`no other address than the four sites' (${[...new Set(net.sites().map(({ to }) => to))]})`, net.sites().every(({ to }) => to in ORIGINS)],
      ];
    }, { site: "trial" });

    cases[`promise-recording-${width}`] = made(async (open) => {
      // On the site with its trial model: there is a model to ask, and nobody asks it.
      const { page, net } = await start(open, { width, height, device, init: [hearLive, null] });
      await page.evaluate(() => { location.hash = "#recorded-run"; });
      const bars = new Set();
      await run(page, async () => { bars.add(await page.evaluate(() => [...document.querySelectorAll("#run-bar .mode")].filter((el) => el.checkVisibility()).map((el) => el.querySelector("b")?.textContent ?? "").join())); }, { live: false });
      const lines = await journal(page);
      const seen = await page.evaluate(() => ({ live: window.saysLive, looks: window.looks, first: window.firstFrame ?? "" }));
      return [
        [`from its first frame it says that it is a recording: ${plain(seen.first)}`, /^recording\b/i.test(seen.first)],
        [`and at every stop (${[...bars]})`, [...bars].join() === "Recording"],
        [`no word of “Live” in ${seen.looks} looks, on the screen or read aloud (${seen.live.join(" | ") || "none"})`, seen.looks > 20 && !seen.live.length],
        [`no request to a site or to a model (${net.all.map(({ url }) => url).join(", ") || "none"})`, !net.all.length],
        [`its list has the five of the recorded run, to ${lines.map(({ to }) => to)}`, lines.length === 5 && lines.every(({ to, host }) => host === HOST[to])],
      ];
    }, { site: "trial" });
  }

  // What is a decision is pressed three times on one spot, at once and a moment later, as a finger does that is not sure of its first
  // press. What the page does next by itself (js/guide.js presses step 2) must not put another decision under it: the next one waits.
  for (const [name, live] of [["live", true], ["recording", false]]) {
    cases[`promise-same-spot-${name}`] = made(async (open) => {
      const { context, page } = await start(open, { width: 390, height: 844, device: phone });
      const windows = []; // pages that a press too many has opened, with what was being pressed
      let pressed = "";
      context.on("page", async (other) => { const at = pressed; await other.waitForLoadState("commit").catch(() => {}); if (at) windows.push(`${at}: ${other.url()}`); });
      if (live) await page.click("#run-order");
      else await page.evaluate(() => { location.hash = "#recorded-run"; });
      const out = [];
      const thrice = async (what, selector, then, later = true) => {
        const button = page.locator(selector).first();
        await button.scrollIntoViewIfNeeded();
        const { x, y, width, height } = await button.boundingBox();
        const at = [Math.round(x + width / 2), Math.round(y + height / 2)];
        pressed = what;
        for (const wait of [0, 60, 700]) { await page.waitForTimeout(wait); await page.touchscreen.tap(...at); }
        await (then === "booked" ? booked(page) : waitsFor(page, then));
        // Later on it is a press of whatever stands there by then, and of a link too; of a decision never.
        pressed = "";
        if (later) await page.touchscreen.tap(...at);
        await page.waitForTimeout(900);
        const seen = await page.evaluate(async () => {
          const { Board } = await import("/js/board.js");
          const s = Board.state();
          return { press: document.body.dataset.press, waits: s.waitingCard && `${s.waitingCard.kind} of step ${s.waitingCard.step}`, picked: Boolean(s.picked), booked: Boolean(s.booked), limit: s.limit, lines: document.querySelectorAll("#journal li[data-to]").length };
        });
        out.push([what, seen, then === "booked" ? seen.booked : seen.press === then]);
        return seen;
      };
      await waitsFor(page, "card");
      // The run goes on to the tenant's card by itself.
      const one = await thrice("Allow all 3", '#board .consent [data-d="all"]', "card");
      const three = await thrice("the tenant's Allow", '#board .consent [data-d="allow"]', "confirm", live); // the recording shows the tenant's window for seconds first: a press after that is meant for Book this visit
      // The button stands where Allow was, and a press within a second of the last one there is not taken (press.js).
      await page.waitForTimeout(1000);
      // Its press is the yes: the card that opens the contractor's window is not under the finger. The recording has that window's picture, and then the booking.
      const four = await thrice("step 3", '#board [data-step="3"]', live ? "window" : "booked", live);
      return [
        ...out.map(([what, seen, ok]) => [`${what} pressed on one spot again and again: ${JSON.stringify(seen)}`, ok]),
        ["the limit is not raised by it", one.limit === LIVE_USD && one.lines === 3],
        ["the tenant's page is not asked by it", one.waits === "allow of step 2" && one.lines === 3],
        ["the contractor is not asked by it", three.waits === null && three.lines === 4 && three.picked],
        [`one request to book, and it waits for its window (${four.lines}, ${four.waits})`, four.lines === 5 && (live ? four.waits === "window of step 3" && !four.booked : four.booked)],
        [`no other page is opened by it (${windows.join(", ") || "none"})`, !windows.length],
      ];
    }, { site: "trial" });
  }

  // The visitor's own repair, step by step: a contractor whose card is declined is not asked, and has no line until it is.
  cases["promise-own-repair"] = made(async (open) => {
    const LIMIT = 437;
    const { page, net } = await start(open, { on: target, own: true, width: 1280, height: 800, limit: LIMIT });
    const step = async (n) => { await page.click(`#board [data-step="${n}"]`); await page.waitForSelector("#board .consent", { timeout: 20_000 }); };
    const out = [];
    await step(1);
    await page.waitForTimeout(2000);
    out.push([`before the first Allow no request to any site (${net.sites().length})`, !net.sites().length], await agree(page, net, "the first card"));
    await oneByOne(page);
    await answer(page, "decline");
    await page.waitForFunction(() => document.querySelector("#board .consent")?.dataset.asks === "tamarack", null, { timeout: 15_000 });
    out.push([`one declined: still no request to any site (${net.sites().length})`, !net.sites().length], await agree(page, net, "one declined"));
    await answer(page, "allow");
    await page.waitForFunction(() => document.querySelector("#board .consent")?.dataset.asks === "thriftwell", null, { timeout: 15_000 });
    await answer(page, "allow");
    await idle(page);
    out.push(await agree(page, net, "the two others answered"), [`nothing to the one that was declined (${net.sites().filter(({ to }) => to === "larkspur").length})`, !net.sites().some(({ to }) => to === "larkspur")]);
    await step(1);
    const early = net.sites().filter(({ to }) => to === "larkspur").length;
    await answer(page, "allow");
    await idle(page);
    out.push(await agree(page, net, `step 1 again, ${early} before its card was answered`), ["not before its own Allow", early === 0]);
    await step(2);
    out.push([`nothing to the tenant's page before its Allow (${net.sites().filter(({ to }) => to === "tenant-door").length})`, !net.sites().some(({ to }) => to === "tenant-door")]);
    await answer(page, "allow");
    await idle(page);
    out.push(await agree(page, net, "the tenant's answer"));
    // No card after this press, and the window is open: by-hand.mjs books in it.
    await page.click('#board [data-step="3"]');
    await booked(page);
    out.push(await agree(page, net, "the booking"));
    const told = net.all.filter(({ to, body, url }) => to in ORIGINS && new RegExp(`\\b${LIMIT}\\b`).test(`${url} ${body}`));
    return [...out, [`the limit of $${LIMIT} is in none of the ${net.sites().length} requests to the sites (${told.map(({ url }) => url)})`, !told.length]];
  });

  // No model to run on: the button says so, and what it opens is the recording. used-up: as the site's own function says it of a key
  // with nothing left; the others as its answer.
  cases["promise-used-up"] = { ...made(async (open) => {
    await router.control({ keyLeft: 0 });
    const out = [];
    for (const [what, status, why] of [["the day's share is used up", null, "used up"], ["this visitor's share is used up", { state: "used-up", limit: "visitor" }, "used up"], ["the site's model is off", { state: "off", limit: null }, "No AI model is connected."]]) {
      const { context, page, net } = await start(open, { width: 1280, height: 800, init: [hearLive, null] });
      if (status) {
        await context.route("**/api/model/status", (route) => route.fulfill({ json: status }));
        await page.reload();
        await page.waitForFunction(() => document.body.dataset.key && document.body.dataset.ready, null, { timeout: 15_000 });
      }
      const first = await page.evaluate(() => {
        const text = (selector) => { const el = document.querySelector(selector); return el?.checkVisibility() ? el.innerText.replace(/\s+/g, " ").trim() : ""; };
        return { button: text("#run-order"), why: text(".cta-note"), watch: text("#watch-recording"), says: /.{0,30}\bLive\b.{0,30}/i.exec(text(".hero").replace("to run it live", ""))?.[0] ?? "" };
      });
      await page.click("#run-order");
      await waitsFor(page, "card");
      await answer(page, "all");
      await tenantCard(page);
      const seen = await page.evaluate(() => ({ run: document.body.dataset.run, first: window.firstFrame ?? "", live: window.saysLive }));
      out.push([`${what}: “${first.button}” ${first.why}`, first.button === "Watch the recorded run" && first.why.includes(why) && first.why.includes("Connect your own AI provider")],
        [`no second button for the same (“${first.watch}”), and nothing there says that a live run is to be had (“${first.says}”)`, first.watch === "" && first.says === ""],
        [`pressed: ${seen.run}, ${plain(seen.first)}; “Live”: ${seen.live.join(" | ") || "none"}`, seen.run === "recording" && /^recording\b/i.test(seen.first) && !seen.live.length],
        [`and nothing went out (${net.all.map(({ url }) => url).join(", ") || "none"})`, !net.all.length]);
      await context.close();
    }
    return out;
  }, { site: "trial" }), upstream: "http://127.0.0.1:18091/promise-used-up/v1" };

  // Frame by frame, with the page's scripts late: nothing but the styles and js/first.js is there to put the first screen away.
  cases["promise-no-flash"] = made(async (open) => {
    const { context } = await start(open, { width: 1280, height: 800 });
    for (const file of ["main.js", "js/face.js", "js/guide.js"]) await context.route(`**/${file}`, async (route) => { await new Promise((done) => setTimeout(done, 1200)); await route.continue(); });
    const out = [];
    const q = `?q=${encodeURIComponent(target.building.label)}`;
    for (const [what, at, there, first] of [["no address", "/", "body[data-ready]", true], ["an address", `/${q}`, `[data-building="${target.building.id}"]`, false], ["a repair", `/${q}&plan=${target.violation.id}`, "#board:not([hidden])", false],
      ["the recording", "/#recorded-run", 'body[data-press="card"]', false], ["the recording that plays by itself", "/#watch", 'body[data-press="card"]', false]]) {
      for (const [width, height] of [[1280, 800], [390, 844]]) {
        const page = await context.newPage();
        await page.setViewportSize({ width, height });
        await page.addInitScript(() => {
          window.frames_ = { all: 0, seen: {} };
          const PARTS = ["#stage", "#run-order", "#watch-recording", ".hero-lead", ".hero-steps", "#copy-lead", ".try", ".why-ai", ".yeses"];
          const frame = () => {
            if (document.querySelector(".hero")) {
              frames_.all += 1;
              for (const part of PARTS) if (document.querySelector(part)?.checkVisibility()) frames_.seen[part] = (frames_.seen[part] ?? 0) + 1;
            }
            requestAnimationFrame(frame);
          };
          requestAnimationFrame(frame);
        });
        await page.goto(`${MAIN}${at}`);
        await page.waitForSelector(there, { state: "attached", timeout: 20_000 });
        await page.waitForTimeout(400);
        const { all, seen } = await page.evaluate(() => window.frames_);
        out.push([`${what}, ${width} px: of ${all} frames ${JSON.stringify(seen)} with a part of the first screen`, all > 20 && (first ? seen["#stage"] > 20 && seen["#run-order"] > 20 : !Object.keys(seen).length)]);
        await page.close();
      }
    }
    return out;
  }, { site: "trial" });

  cases["promise-numbers"] = made(async (open) => {
    const { context, page } = await start(open, { on: { building: EXAMPLE.building, violation: recorded }, own: true, width: 1280, height: 800, limit: 400 });
    const texts = {};
    await page.click('#board [data-step="1"]');
    await answer(page, "all");
    await idle(page);
    texts.board = await page.evaluate(() => { for (const el of document.querySelectorAll("#board details")) el.open = true; return document.querySelector("#board").innerText; });
    for (const at of ["", "about.html", "price-list.html", "verify/"]) {
      const other = await context.newPage();
      await other.goto(`${MAIN}/${at}`);
      texts[at || "the first screen"] = await other.evaluate(() => document.body.innerText);
      await other.close();
    }
    texts["README.md"] = README.replaceAll("*", "");
    const { right, of } = assistants;
    const words = wordMatching.right;
    // "215 of 300", "215 against 278 of 300": the numbers before the one of the orders asked.
    const said = Object.fromEntries(Object.entries(texts).map(([where, text]) => [where, [...plain(text).matchAll(new RegExp(`(?:(\\d+) against )?(\\d+) of ${of}\\b`, "g"))].flatMap(([, a, b]) => [a, b]).filter(Boolean).map(Number)]));
    const both = (where) => said[where].includes(right) && said[where].includes(words);
    return [
      [`data/readings/result.json: ${words} and ${right} of ${of}`, wordMatching.of === of && right > words],
      [`and no other number on any page: ${JSON.stringify(said)}`, Object.values(said).flat().every((n) => n === right || n === words)],
      ["both on the first screen, on the board and in About", ["the first screen", "board", "about.html"].every(both)],
      [`About counts the wrong ones too: ${of - right}`, plain(texts["about.html"]).includes(`Of the ${of - right} orders the assistants got wrong`)],
      ["and both are in the README", [right, words].every((n) => new RegExp(`\\b${n}\\b`).test(texts["README.md"]))],
    ];
  });

  // From the board of the example run to the page for a price list of one's own: its order is, letter for letter, what the sites got.
  cases["promise-own-list"] = made(async (open) => {
    const { context, page, net } = await start(open, { width: 1280, height: 800 });
    await page.click("#run-order");
    await waitsFor(page, "card");
    await answer(page, "all");
    await tenantCard(page);
    const orders = net.asked().map(({ body }) => JSON.parse(body).order);
    const before = net.all.length;
    const link = page.locator("#own-list a");
    await link.evaluate((el) => { for (let d = el.closest("details"); d; d = d.parentElement.closest("details")) d.open = true; });
    const [tab] = await Promise.all([context.waitForEvent("page"), link.click()]);
    await tab.waitForSelector("#pl-order-list input:checked", { timeout: 15_000 });
    const own = await tab.evaluate(() => ({ at: location.pathname, order: document.querySelector("[name=order]:checked").value, note: document.querySelector("#pl-order-note").textContent }));
    const sites = net.sites().length;
    const calls = async () => (await (await fetch(router.url.replace(/v1$/, "calls"))).json());
    const n = (await calls()).length;
    await tab.click("#pl-read");
    await tab.waitForSelector("#pl-answer[data-tone]:not([data-tone=''], [data-tone=wait])", { timeout: 30_000 });
    const asked = (await calls()).slice(n).map((c) => c.asked);
    const order = orders[0];
    return [
      [`the three sites got one order: ${order}`, orders.length === 3 && /^[A-Z]/.test(order) && orders.every((o) => o === order)],
      [`the page has the same: ${JSON.stringify(own)}`, /^\/price-list(?:\.html)?$/.test(own.at) && own.order === order && own.note === ""],
      [`and gives it to the model: ${asked.join(" | ").slice(0, 220)}`, asked.length === 1 && asked[0].endsWith(`for this city order: ${order}`)],
      [`no site was asked for it (${net.sites().length - sites}); its own requests: ${net.all.length - before}`, net.sites().length === sites],
    ];
  }, { site: "trial" });

  // The same for a site that is on no list: the page that asks any has the board's order, its borough and its date, no address of a site, and
  // asks nobody by itself.
  cases["promise-any-site"] = made(async (open) => {
    const { context, page, net } = await start(open, { width: 1280, height: 800 });
    const early = await page.isVisible("#ask-any");
    await page.click("#run-order");
    await waitsFor(page, "card");
    await answer(page, "all");
    await tenantCard(page);
    await answer(page, "allow");
    await waitsFor(page, "confirm");
    const link = page.locator("#ask-any a");
    const sure = await page.isVisible("#how-sure") && await link.isVisible();
    const [{ body }] = net.asked();
    const order = JSON.parse(body).order;
    const job = await page.evaluate(async () => { const { repair } = await import("/js/page.js"); return { borough: repair.borough, by: repair.violation.correctBy }; });
    const sites = net.sites().length;
    // This run has no key for the trial model of other sites, and nothing is asked here: the card is what is looked at.
    await context.route("**/api/outside-model/status", (route) => route.fulfill({ json: { state: "on" } }));
    const [tab] = await Promise.all([context.waitForEvent("page"), link.click()]);
    await tab.waitForSelector("body[data-ready]", { timeout: 15_000 });
    await tab.fill("#as-url", "https://repairs.example");
    await tab.click("#as-ask");
    await tab.waitForSelector("#as-consent:not([hidden]), #as-answer[data-tone=refusal]");
    const there = await tab.evaluate(() => ({ at: location.pathname, orders: [...document.querySelectorAll("[name=order]")].map((el) => el.value), text: document.querySelector("#as-text").textContent, note: document.querySelector("#as-order-note").textContent }));
    return [
      [`the line is on the board with the one on how sure the readings are (${sure}), and not before a visit is picked (${early})`, sure && !early],
      [`the page has the board's order alone: ${there.orders.join(" | ")}`, /^\/any-site(?:\.html)?$/.test(there.at) && there.orders.length === 1 && there.orders[0] === order && there.note === ""],
      [`and would send the board's own request: ${there.text}`, there.text === `Sealed offer in ${job.borough}, correct by ${job.by}, for this city order: ${order}`],
      [`nobody was asked for it (${net.sites().length - sites})`, net.sites().length === sites],
    ];
  }, { site: "trial" });

  // The first card of the example, about three sites: the address of each is in one piece on one line, as long as it is online, and makes nothing wider.
  cases["promise-addresses-whole"] = made(async (open) => Promise.all([[1280, 800], [1440, 900], [390, 844], [360, 640]].map(async ([width, height]) => {
    const { page } = await start(open, { width, height, device: width < 1000 ? phone : {} });
    await page.click("#run-order");
    await waitsFor(page, "card");
    const wide = await sticksOut(page); // which writes the addresses as they are online
    const seen = await page.evaluate(() => [...document.querySelectorAll("#board .consent-whom span")].map((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return { host: el.textContent, lines: new Set([...range.getClientRects()].map((box) => Math.round(box.top))).size };
    }));
    return [`${width} px wide: ${seen.map(({ host, lines }) => `${host} on ${lines} line${lines === 1 ? "" : "s"}`).join(", ")}; wider than its place: ${wide.join(", ") || "nothing"}`,
      seen.length === 3 && seen.every(({ host, lines }) => /^sample-[a-z]+\.pages\.dev$/.test(host) && lines === 1) && !wide.length];
  })), { site: "trial" });

  // Every state of the first screen, of the list, of the board and of the other pages on the narrowest usual phone.
  cases["promise-narrow-390"] = made(async (open) => {
    const size = { width: 390, height: 844, device: phone };
    const seen = {};
    const at = (page, prefix = "") => async (what) => { seen[`${prefix}${what}`] = await sticksOut(page); };
    const opened = async (page, address, there) => { await page.goto(`${MAIN}/${address}`); await page.waitForSelector(there, { state: "attached", timeout: 20_000 }); await page.waitForTimeout(400); };
    const live = await start(open, size);
    const first = at(live.page, "first screen, ");
    await first("live");
    for (const [key, trial] of [["needed", "used-up"], ["needed", ""], ["set", ""]]) {
      await live.page.evaluate(([a, b]) => { document.body.dataset.key = a; document.body.dataset.trial = b; }, [key, trial]);
      await first(`${key} ${trial}`);
    }
    await opened(live.page, "", "body[data-ready][data-key]");
    await live.page.click("#run-order");
    await live.page.waitForSelector("#board:not([hidden])");
    await at(live.page, "live run, ")("the requests are written");
    await run(live.page, at(live.page, "live run, "));
    await live.page.evaluate(() => { for (const el of document.querySelectorAll("#board details, #journal")) el.open = true; });
    await at(live.page, "live run, ")("all of it unfolded");
    const receipt = await live.page.evaluate(() => [...document.querySelectorAll("#board a[href]")].map((a) => a.href).find((href) => href.includes("/verify/")) ?? "");
    const played = await start(open, size);
    await played.page.evaluate(() => { location.hash = "#recorded-run"; });
    await run(played.page, at(played.page, "recording, "), { live: false });
    // A repair of one's own has no place for the decision on a phone: its cards stand in the rows.
    for (const [name, on] of [["own repair, ", target], ["whole building, ", wholeBuilding]]) {
      const mine = await start(open, { ...size, on, limit: null });
      const look = at(mine.page, name);
      await look("planned");
      await mine.page.fill("#owner-limit", "400");
      await mine.page.dispatchEvent("#owner-limit", "change");
      for (const n of [1, 2, 3]) {
        if (n === 2 && on === wholeBuilding) continue;
        await mine.page.click(`#board [data-step="${n}"]`);
        // Step 3 has the card that opens the window alone.
        await mine.page.waitForSelector(n === 3 ? "#board [data-open-window]" : "#board .consent", { timeout: 20_000 });
        await look(`card of step ${n}`);
        if (n === 3) await mine.page.locator("#board [data-open-window]").click();
        else await answer(mine.page, n === 1 ? "all" : "allow");
        await idle(mine.page);
        await look(`after step ${n}`);
      }
    }
    const { page } = await start(open, size);
    const look = at(page, "");
    for (const [what, address, there] of [["the list", `?q=${encodeURIComponent(EXAMPLE.building.label)}`, "[data-building]"], ["an address that is not there", `?q=${encodeURIComponent("350 5th Ave, Manhattan")}`, "[data-not-found]"], ["About", "about.html", "main"],
      ["the page of one's own price list", "price-list.html", "body[data-ready]"], ["the receipt check", "verify/", "main"], ["a page that is not there", "no/such/page", "main"]]) {
      await opened(page, address, there);
      await look(what);
    }
    if (receipt) {
      await page.goto(receipt);
      await page.waitForTimeout(2500);
      await page.evaluate(() => { for (const el of document.querySelectorAll("details")) el.open = true; });
      await look("a receipt checked");
    }
    const wrong = Object.entries(seen).filter(([, list]) => list.length);
    return [
      [`${Object.keys(seen).length} states looked at: ${Object.keys(seen).join("; ")}`, Object.keys(seen).length >= 36 && Boolean(receipt)],
      [`nothing is wider than its place or out of the window (${wrong.map(([what, list]) => `${what}: ${list.join(", ")}`).join(" | ") || "nothing"})`, !wrong.length],
    ];
  }, { site: "trial" });
  return cases;
}

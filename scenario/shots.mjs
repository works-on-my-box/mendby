// Pictures of the page's screens on a laptop (1366 x 900) and a phone (390 x 844), to look at
// the design: the five sites served locally, the scripted model (no key, no cost) and the
// failing routers of the scenario, in a headless Chromium.
//
//   node scenario/shots.mjs [--out dist/shots] [--copy dist/copy] [--only screen,screen]
//
// Each screen is <out>/<screen>-<width>.png as the visitor sees it, and for the board's
// screens <screen>-<width>-board.png with the whole board. Every screen but "stale" reads a
// copy of the copy dated today, so that the copy's age warning shows only where it is meant
// to. Needs playwright-core and a Chromium, as scenario/run.mjs does.
import { cp, mkdir, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildParties } from "../parties/build.mjs";
import { startSite } from "../parties/serve.mjs";
import { buildSite } from "../site/build.mjs";
import { NycCopy, pickExamples } from "../site/public/js/nyc-copy.js";
import { startFaultRouter } from "./fault-router.mjs";
import { startRouter, MODEL } from "./scripted-router.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const option = (flag, fallback) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : fallback);
const OUT = path.resolve(option("--out", path.join(ROOT, "dist/shots")));
const COPY = path.resolve(option("--copy", process.env.COPY_DIR || path.join(ROOT, "dist/copy")));
const ONLY = option("--only", null)?.split(",");
const want = (screen) => !ONLY || ONLY.includes(screen);
const MAIN = "http://127.0.0.1:18080";
const WIDTH = option("--width", null);
const SIZES = [[1366, 900], [390, 844]].filter(([width]) => !WIDTH || String(width) === WIDTH);
const TODAY_COPY = "copy-today/";

const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE || "playwright-core");
const CHROMIUM = process.env.CHROMIUM_PATH;

// ---- build and serve ----

await mkdir(OUT, { recursive: true });
await buildSite({ out: path.join(OUT, "site"), copy: COPY, runtime: path.join(ROOT, "runtime") });
// The same site with its trial model, for the trial screens (served on the main site's origin
// while they are taken; its function asks the scripted model).
await buildSite({ out: path.join(OUT, "site-model"), copy: COPY, runtime: path.join(ROOT, "runtime"), siteModel: `${MAIN}/api/model` });
await buildParties({ out: path.join(OUT, "parties"), callers: [MAIN], runtime: path.join(ROOT, "runtime") });
const todayNewYork = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(new Date());
const dated = path.join(OUT, "site/public", TODAY_COPY);
await cp(path.join(OUT, "site/public/copy"), dated, { recursive: true });
const meta = JSON.parse(await readFile(path.join(dated, "meta.json"), "utf8"));
await writeFile(path.join(dated, "meta.json"), JSON.stringify({ ...meta, copied_at_new_york: `${todayNewYork}T06:10-05:00`,
  dataset_modified: new Date(Date.now() - 86_400_000).toUTCString() }));
await cp(dated, path.join(OUT, "site-model/public", TODAY_COPY), { recursive: true });
const servers = [
  await startSite(path.join(OUT, "site"), { host: "127.0.0.1", port: 18080 }),
  await startSite(path.join(OUT, "parties/larkspur"), { host: "127.0.0.1", port: 18081 }),
  await startSite(path.join(OUT, "parties/thriftwell"), { host: "127.0.0.1", port: 18082 }),
  await startSite(path.join(OUT, "parties/tenant-door"), { host: "::1", port: 18083 }),
  await startSite(path.join(OUT, "parties/tamarack"), { host: "127.0.0.1", port: 18084 }),
];
const router = await startRouter({ port: 18091 });
const faults = await startFaultRouter({ port: 18092 });

// A screen of the site with its trial model: its build on the main origin while fn runs.
// upstream: an address of the scripted model of its own, for a fresh key lookup (the function
// keeps one for a minute per address).
async function onTrialSite(fn, upstream = router.url) {
  await servers[0].close();
  servers[0] = await startSite(path.join(OUT, "site-model"), { host: "127.0.0.1", port: 18080,
    env: { SITE_MODEL_UPSTREAM: upstream, SITE_MODEL_KEY: "scripted-model-needs-no-key" } });
  try {
    return await fn();
  } finally {
    await servers[0].close();
    servers[0] = await startSite(path.join(OUT, "site"), { host: "127.0.0.1", port: 18080 });
  }
}

// The building and violation the board screens plan, as scenario/run.mjs picks them.
const fromDisk = async (url) => {
  const text = await readFile(fileURLToPath(url), "utf8");
  return { data: JSON.parse(text), bytes: text.length };
};
const copy = await new NycCopy({ copyBase: new URL(`site/public/${TODAY_COPY}`, `file://${OUT}/`).href,
  dictBase: new URL("site/public/data/", `file://${OUT}/`).href, fetchJson: fromDisk }).open();
const target = await (async () => {
  for (const e of pickExamples(copy.meta, copy.today(), 50).filter((x) => /Brooklyn$/.test(x.label))) {
    const b = await copy.building(e);
    const v = b.violations.find((x) => x.plan.offered && x.work.type === "general_repair" && x.daysLeft >= 8 && x.apartment?.trim() && /PLASTER|PAINT/.test(x.text));
    if (v) return { building: b, violation: v };
  }
  throw new Error("No Brooklyn example with a plaster or paint repair in an apartment due in 8 days or more.");
})();
// A repair of the whole building, as scenario/run.mjs picks it for its case; null when none.
const wholeBuilding = await (async () => {
  for (const e of pickExamples(copy.meta, copy.today(), 50).filter((x) => /(Brooklyn|Queens|Manhattan)$/.test(x.label))) {
    const b = await copy.building(e);
    const v = b.violations.find((x) => x.plan.offered && x.work.type === "general_repair" && x.daysLeft >= 8 && !x.apartment?.trim() && /PLASTER|PAINT/.test(x.text));
    if (v) return { building: b, violation: v };
  }
  return null;
})();

// ---- the browser ----

const browser = await chromium.launch({ executablePath: CHROMIUM, headless: true });
const made = [];
let current = null;             // the page of the flow running now, for a picture when it fails

// key: the visitor's model settings are saved (the scripted model, or a failing router);
// none: no key at all.
async function open([width, height], { key = "scripted" } = {}) {
  const context = await browser.newContext({ viewport: { width, height } });
  if (key !== "none") {
    const fault = key !== "scripted";
    const store = JSON.stringify({ version: 1, selectedId: "shots", updatedAt: new Date().toISOString(),
      profiles: [{ id: "shots", name: "Scripted model", key: "no-key-needed", model: fault ? faults.model : MODEL,
        router: fault ? faults.url : router.url, updatedAt: new Date().toISOString() }] });
    await context.addInitScript(([value, main]) => {
      if (location.origin === main && !localStorage.getItem("nsweb-byok-profiles-v1")) localStorage.setItem("nsweb-byok-profiles-v1", value);
    }, [store, MAIN]);
  }
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log(`  pageerror: ${e.message}`));
  if (process.env.SHOTS_DEBUG) {
    page.on("console", (m) => console.log(`  console ${m.type()}: ${m.text().slice(0, 300)}`));
    await page.addInitScript(() => {
      for (const type of ["mousedown", "mouseup", "click"]) {
        document.addEventListener(type, (e) => console.log(`${type} ${e.target.tagName} y=${e.clientY} scrollY=${Math.round(scrollY)} ${String(e.target.textContent).slice(0, 30)}`), true);
      }
      for (const type of ["focusin", "focusout"]) {
        document.addEventListener(type, (e) => console.log(`${type} ${e.target.tagName}#${e.target.id}.${e.target.className} ${String(e.target.textContent).slice(0, 20)}`), true);
      }
    });
  }
  current = page;
  return { context, page, width };
}

// A picture of what the visitor sees, with the given element at the top of the screen (or the
// top of the page), and for the board's screens the whole board.
async function shot(page, screen, width, { focus = null, board = false, block = "start" } = {}) {
  if (!want(screen)) return;
  if (focus) await page.locator(focus).first().evaluate((el, b) => el.scrollIntoView({ block: b }), block);
  else await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(250);
  const file = path.join(OUT, `${screen}-${width}.png`);
  await page.screenshot({ path: file });
  made.push(file);
  if (AUDIT) await audit(page, `${screen}-${width}`);
  if (board) {
    const whole = path.join(OUT, `${screen}-${width}-board.png`);
    await page.locator("#board").screenshot({ path: whole });
    made.push(whole);
  }
}

// --audit: the contrast of every text on the screen against what is behind it (WCAG AA: 4.5,
// or 3 for large text), by colour pair, over all the screens taken.
const AUDIT = args.includes("--audit");
const pairs = new Map();
async function audit(page, screen) {
  const found = await page.evaluate(() => {
    const parse = (c) => {
      const m = /rgba?\(([^)]+)\)/.exec(c ?? "");
      if (!m) return null;
      const [r, g, b, a = 1] = m[1].split(/[\s,/]+/).filter(Boolean).map(Number);
      return [r, g, b, a];
    };
    const over = (top, bottom) => [0, 1, 2].map((i) => top[i] * top[3] + bottom[i] * (1 - top[3])).concat(1);
    const backOf = (el) => {
      const layers = [];
      for (let e = el; e; e = e.parentElement) {
        const c = parse(getComputedStyle(e).backgroundColor);
        if (c && c[3] > 0) layers.push(c);
        if (c && c[3] === 1) break;
      }
      return layers.reverse().reduce((bg, layer) => over(layer, bg), [255, 255, 255, 1]);
    };
    const lum = (c) => c.slice(0, 3).map((v) => (v /= 255) <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)
      .reduce((s, v, i) => s + v * [0.2126, 0.7152, 0.0722][i], 0);
    const ratio = (a, b) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05);
    const hex = (c) => `#${c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
    const out = [];
    const add = (el, colour, text, what) => {
      const cs = getComputedStyle(el);
      const back = backOf(el);
      const fore = over(parse(colour), back);
      const size = parseFloat(cs.fontSize);
      const large = size >= 24 || (Number(cs.fontWeight) >= 700 && size >= 18.66);
      out.push({ fore: hex(fore), back: hex(back), ratio: Math.round(ratio(fore, back) * 100) / 100, need: large ? 3 : 4.5,
        disabled: Boolean(el.closest("button:disabled, input:disabled")), what, text: text.trim().slice(0, 40) });
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!n.textContent.trim() || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      const box = el.getBoundingClientRect();
      if (box.width < 2 || box.height < 2 || getComputedStyle(el).clipPath === "inset(50%)") continue;
      add(el, getComputedStyle(el).color, n.textContent, "text");
    }
    for (const input of document.querySelectorAll("input[placeholder]")) {
      if (input.value || !input.checkVisibility({ checkVisibilityCSS: true })) continue;
      add(input, getComputedStyle(input, "::placeholder").color, input.placeholder, "placeholder");
    }
    return out;
  });
  for (const x of found) {
    const key = `${x.fore} on ${x.back}, ${x.need === 3 ? "large" : "normal"}${x.disabled ? ", disabled" : ""}`;
    const seen = pairs.get(key) ?? { ...x, screens: new Set(), count: 0 };
    seen.count += 1;
    seen.screens.add(screen);
    pairs.set(key, seen);
  }
}

async function ready(page, query = "", copyAt = TODAY_COPY) {
  await page.goto(`${MAIN}/?copy=${encodeURIComponent(copyAt)}${query ? `&q=${encodeURIComponent(query)}` : ""}`);
  await page.waitForSelector("body[data-ready]");
  await page.waitForFunction(() => !/Connecting/.test(document.querySelector("#assistant-status")?.textContent ?? ""), null, { timeout: 30_000 });
}

async function plan(page, limit = 400, on = target, before = null) {
  await ready(page, on.building.label);
  await page.waitForSelector(`[data-building="${on.building.id}"]`);
  if (before) await before();
  await page.click(`[data-plan="${on.violation.id}"]`);
  await page.waitForSelector("#board:not([hidden])");
  await page.fill("#owner-limit", String(limit));
  await page.dispatchEvent("#owner-limit", "change");
  // The visitor leaves the field. Left focused, it is blurred by the press on a step button,
  // and after a picture of an element taller than the screen the headless page then scrolls
  // back to it between the mousedown and the mouseup, so the press misses the button.
  await page.locator("#owner-limit").blur();
  await page.waitForTimeout(200);
}

// One step, the visitor answering every card with Allow (or as given) and opening the
// contractor's window from its card on the board (or from the chat, when the chat has opened
// for it); onCard runs once, at the first card on screen, and onWindow at the window's card.
async function step(page, n, { answer = "allow", onCard = null, onWindow = null, waitMs = 60_000 } = {}) {
  await page.evaluate(() => {
    const bar = document.querySelector(".ns-inputbar");
    window.turnSeen = false;
    new MutationObserver((records) => {
      if (bar.dataset.turnActive === "true" || records.some((r) => r.oldValue === "true")) window.turnSeen = true;
    }).observe(bar, { attributes: true, attributeFilter: ["data-turn-active"], attributeOldValue: true });
  });
  await page.click(`[data-step="${n}"]`);
  const until = Date.now() + waitMs;
  while (Date.now() < until) {
    for (const card of await page.locator("[data-party] .consent").all()) {
      if (onCard) { await onCard(); onCard = null; }
      await card.locator(`button[data-d="${answer}"]`).click();
    }
    for (const open of await page.locator("[data-party] [data-open-window]").all()) {
      if (onWindow) { await onWindow(); onWindow = null; }
      await open.click();
    }
    for (const open of await page.locator("#chat-panel[open] #ns-msgs .ns-action-window button[data-d=open]").all()) {
      if (await open.isVisible().catch(() => false)) await open.click();
    }
    const seen = await page.evaluate(() => window.turnSeen);
    const state = await page.locator(".ns-inputbar").getAttribute("data-turn-active");
    if (seen && state === "false") break;
    await page.waitForTimeout(150);
  }
  if (process.env.SHOTS_DEBUG) console.log(`  step ${n}: ${Math.round((Date.now() - until + waitMs) / 1000)} s, message: ${await page.locator("#board-message").innerText()}`);
  await page.waitForTimeout(400);
}

// One step of the example run, the visitor allowing every card; onCard runs once, at the first card.
async function exampleStep(page, n, onCard = null) {
  await page.click(`[data-step="${n}"]`);
  const until = Date.now() + 30_000;
  while (Date.now() < until) {
    for (const card of await page.locator("[data-party] .consent").all()) {
      if (onCard) { await onCard(); onCard = null; }
      await card.locator('button[data-d="allow"]').click();
    }
    if (!await examplePlaying(page) && !await page.locator("[data-party] .consent").count()) break;
    await page.waitForTimeout(100);
  }
  await page.waitForTimeout(300);
}
const examplePlaying = (page) => page.evaluate(async () => (await import("/js/example.js")).Example.busy);

// The contractor's window: a picture of it, then the visitor books there.
function bookInWindow(context, width) {
  context.on("page", async (popup) => {
    await popup.waitForSelector("form input[name=contactName]", { timeout: 20_000 });
    if (want("window")) {
      // The window on a phone is as wide as the phone; the picture holds the whole window, buttons too.
      if (width < 700) await popup.setViewportSize({ width, height: 844 });
      const file = path.join(OUT, `window-${width}.png`);
      await popup.screenshot({ path: file, fullPage: true });
      made.push(file);
      if (AUDIT) await audit(popup, `window-${width}`);
    }
    await popup.fill("input[name=contactName]", "Sample Owner");
    await popup.fill("input[name=phone]", "555-0100");
    await popup.click("button[type=submit]");
  });
}

const FLOWS = {
  // The first screen, before anything is typed.
  async first(size) {
    const { context, page, width } = await open(size);
    await ready(page);
    await shot(page, "first", width);
    await context.close();
  },
  // The three steps: the board before them, a consent card, the offers, the tenant's answer and
  // the receipt, the contractor's window, the booking.
  async steps(size) {
    const { context, page, width } = await open(size);
    bookInWindow(context, width);
    // The building before a violation is picked, then the board; on a laptop the board is
    // beside the building, at the top of the page, on a phone it is below.
    const phone = width < 700;
    await plan(page, 400, target, async () => {
      await shot(page, "building", width, { focus: phone ? ".building" : null });
      // Below the violations a visit can be planned for: the first one for another kind of
      // specialist, with its next step, and the city's own text opened under it.
      if (await page.locator(".next-step").count()) {
        await page.locator(".next-step").first().evaluate((el) => { el.closest(".violation").querySelector(".v-city").open = true; });
        await shot(page, "building-next-step", width, { focus: ".violation:has(.next-step)", block: "center" });
        await page.locator(".next-step").first().evaluate((el) => { el.closest(".violation").querySelector(".v-city").open = false; });
      }
    });
    await shot(page, "board", width, { focus: phone ? "#board" : null, board: true });
    const card = (screen) => () => shot(page, screen, width, { focus: "[data-party] .consent", block: "center", board: true });
    await step(page, 1, { onCard: card("consent") });
    await shot(page, "offers", width, { focus: '[data-row="contractors"]', board: true });
    await step(page, 2, { onCard: card("consent-tenant") });
    await shot(page, "tenant", width, { focus: '[data-row="tenant"]', board: true });
    await step(page, 3, { onCard: card("consent-book"), onWindow: () => shot(page, "window-card", width, { focus: ".window-card", block: "center", board: true }) });
    await page.waitForSelector("#board[data-booked]:not([data-booked=''])", { timeout: 20_000 });
    await shot(page, "booked", width, { focus: "#board-result", block: "center", board: true });
    // The receipt with its Details open: the whole hash and the download.
    if (want("receipt")) {
      await page.locator("#board-result .receipt-details > summary").click();
      await shot(page, "receipt", width, { focus: "#board-result", block: "center", board: true });
    }
    // The chat, opened by the visitor after the booking: each step's message by its name, the
    // first one's exact text open.
    if (want("chat-steps")) {
      await page.evaluate(() => {
        document.querySelector("#chat-panel").open = true;
        document.querySelector("#ns-msgs .step-exact").open = true;
      });
      await shot(page, "chat-steps", width, { focus: "#chat-panel", block: "start" });
    }
    await context.close();
  },
  // A violation of the whole building: no apartment door, so after step 1 the visit is picked
  // and step 2 is not needed.
  async "whole-building"(size) {
    if (!wholeBuilding) throw new Error("the copy's examples have no plaster or paint repair of a whole building");
    const { context, page, width } = await open(size);
    await plan(page, 400, wholeBuilding);
    await step(page, 1);
    await shot(page, "whole-building", width, { focus: '[data-row="tenant"]', block: "center", board: true });
    await context.close();
  },
  // No agreement: the owner's limit is below every usable price.
  async "no-agreement"(size) {
    const { context, page, width } = await open(size);
    await plan(page, 150);
    await step(page, 1);
    await shot(page, "no-agreement", width, { focus: "#board-result", block: "center", board: true });
    await context.close();
  },
  // No key saved and no trial model: the panel at the top of the board leads to a provider and
  // the example run.
  async "no-key"(size) {
    const { context, page, width } = await open(size, { key: "none" });
    await plan(page);
    await shot(page, "no-key", width, { focus: "#board", board: true });
    await context.close();
  },
  // The example run, from the panel of a page with no model: its band over the board, a card, the
  // contractor's window as a card, the booking, the check page opened from the receipt, and the
  // owner's limit moved below the price.
  async example(size) {
    const { context, page, width } = await open(size, { key: "none" });
    await plan(page);
    await page.click('#key-panel a[href="#recorded-run"]');
    await page.waitForSelector("#recorded-run:not([hidden])");
    await page.waitForTimeout(300);
    await shot(page, "example", width, { focus: "#board", board: true });
    await exampleStep(page, 1, () => shot(page, "example-consent", width, { focus: "[data-party] .consent", block: "center", board: true }));
    await exampleStep(page, 2);
    await exampleStep(page, 3);
    await shot(page, "example-window", width, { focus: ".example-window", block: "center", board: true });
    await shot(page, "example-booked", width, { focus: "#board-result", block: "center", board: true });
    if (want("verify")) {
      const tab = context.waitForEvent("page");
      await page.click("#board-result .check-receipt");
      const check = await tab;
      await check.waitForFunction(() => document.querySelector("#verdict")?.textContent, null, { timeout: 15_000 });
      await shot(check, "verify", width);
      // What is under Details: the check's own lines, the receipt and the form.
      await check.evaluate(() => { document.querySelector("#details").open = true; });
      await shot(check, "verify-details", width, { focus: "#details" });
      await check.close();
    }
    await page.evaluate(() => {
      const range = document.querySelector("#owner-limit-range");
      range.value = "100";
      range.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await page.waitForTimeout(500);
    await shot(page, "example-no-agreement", width, { focus: "#board-result", block: "center", board: true });
    await context.close();
  },
  // No key saved, on the site with its trial model: the trial band, and step 1 on the trial model.
  async trial(size) {
    await onTrialSite(async () => {
      const { context, page, width } = await open(size, { key: "none" });
      await router.control({ scenario: `shots-trial-${width}`, tag: "step 1" });
      await plan(page);
      await shot(page, "trial", width, { focus: "#board", board: true });
      if (want("trial-step")) {
        await step(page, 1);
        await shot(page, "trial-step", width, { focus: '[data-row="contractors"]', block: "center", board: true });
      }
      await context.close();
    });
  },
  // The trial allowance used up for today: the panel says so and when it comes back.
  async "trial-used-up"(size) {
    await onTrialSite(async () => {
      const { context, page, width } = await open(size, { key: "none" });
      await router.control({ scenario: `shots-used-up-${width}`, tag: null, keyLeft: 0 });
      await plan(page);
      await shot(page, "trial-used-up", width, { focus: "#board", board: true });
      await context.close();
    }, "http://127.0.0.1:18091/key-used-up/v1");
  },
  // The provider's limit: the third call of step 1 refused for the day.
  async "provider-day"(size) {
    const { context, page, width } = await open(size);
    await router.control({ scenario: `shots-day-${width}`, tag: "step 1", fail: { "step 1": { 3: "day" } } });
    await plan(page);
    await step(page, 1);
    await shot(page, "provider-day", width, { focus: "#board-message", block: "center", board: true });
    await router.control({ scenario: "shots", tag: null, fail: null });
    await context.close();
  },
  // The provider takes three requests a minute: step 1 got its answers, step 2 counts down.
  async "provider-minute"(size) {
    const { context, page, width } = await open(size);
    await router.control({ scenario: `shots-minute-${width}`, tag: "step 1", perMinute: 3 });
    await plan(page);
    await step(page, 1);
    await step(page, 2);
    await shot(page, "provider-minute", width, { focus: "#board-message", block: "center", board: true });
    await router.control({ scenario: "shots", tag: null, perMinute: null });
    await context.close();
  },
  // A provider that refuses every call with HTTP 429 and no limit in its text.
  async "provider-429"(size) {
    const { context, page, width } = await open(size, { key: "fault" });
    await faults.mode("429");
    await plan(page);
    await step(page, 1);
    await shot(page, "provider-429", width, { focus: "#board-message", block: "center", board: true });
    await context.close();
  },
  // A step that is running on a provider that does not answer: after 25 seconds the board shows
  // the step, the time and that a step gets 90 seconds; after a minute, the provider line.
  async running(size) {
    const { context, page, width } = await open(size, { key: "fault" });
    await faults.mode("silent");
    await plan(page);
    await page.click('[data-step="1"]');
    await page.waitForTimeout(25_000);
    await shot(page, "running", width, { focus: "#board-activity", block: "center", board: true });
    if (want("provider-silent")) {
      await page.waitForSelector('#board-message[data-tone="refusal"]', { timeout: 50_000 });
      await shot(page, "provider-silent", width, { focus: "#board-message", block: "center", board: true });
    }
    await context.close();
    await faults.mode("429");
  },
  // The party sites: one template, the party's colour, the sample band.
  async parties(size) {
    const { context, page, width } = await open(size, { key: "none" });
    for (const [id, origin] of [["larkspur", "http://localhost:18081/"], ["tamarack", "http://localhost:18084/"], ["thriftwell", "http://localhost:18082/"], ["tenant-door", "http://[::1]:18083/"]]) {
      await page.goto(origin);
      await page.waitForFunction(() => !/Connecting/.test(document.querySelector("#assistant-status")?.textContent ?? ""), null, { timeout: 30_000 });
      await shot(page, `party-${id}`, width);
    }
    await context.close();
  },
  // The three steps with the keyboard only, on a laptop: Tab to "Plan the repair", then through
  // the board, each card and the contractor's window, noting where the focus is and whether it
  // shows.
  async keyboard([width, height]) {
    if (width !== 1366 || !want("keyboard")) return;
    const { context, page } = await open([width, height]);
    const log = [];
    const where = async (p, action) => {
      const at = await p.evaluate(() => {
        const el = document.activeElement;
        const cs = getComputedStyle(el);
        const name = el === document.body ? "nothing (the page)" : el.id ? `#${el.id}` : el.dataset?.step ? `step ${el.dataset.step}` : el.dataset?.d ? `card ${el.dataset.d}`
          : el.dataset?.plan ? "Plan the repair" : el.tagName.toLowerCase();
        return { name, text: (el.innerText || el.value || el.placeholder || "").trim().split("\n")[0].slice(0, 50),
          ring: cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2 ? `${cs.outlineWidth} ${cs.outlineStyle} ${cs.outlineColor}` : "none" };
      });
      log.push({ action, ...at });
      return at;
    };
    const tabTo = async (p, test, max = 400) => {
      if (test(await p.evaluate(() => ({ name: document.activeElement.dataset?.step ? `step ${document.activeElement.dataset.step}` : null })))) return null;
      for (let i = 0; i < max; i++) {
        await p.keyboard.press("Tab");
        const at = await where(p, "Tab");
        if (test(at)) return at;
      }
      throw new Error(`Tab never reached the element after ${max} presses`);
    };
    const until = async (test, ms = 30_000) => {
      const end = Date.now() + ms;
      while (Date.now() < end) {
        const at = await page.evaluate(() => ({ id: document.activeElement.id, step: document.activeElement.dataset?.step ?? null,
          d: document.activeElement.dataset?.d ?? null, title: document.activeElement.classList.contains("consent-title"),
          openWindow: document.activeElement.matches("[data-open-window]") }));
        if (test(at)) return where(page, "focus moved by the page");
        if (process.env.SHOTS_DEBUG) console.log(`  focus: ${await page.evaluate(() => `${document.activeElement.tagName}#${document.activeElement.id} activity hidden=${document.querySelector("#board-activity").hidden} turn=${document.querySelector(".ns-inputbar").dataset.turnActive}`)}`);
        await page.waitForTimeout(150);
      }
      const at = await where(page, "focus did not move where expected");
      throw new Error(`the focus did not move where expected; it is on ${at.name} "${at.text}"`);
    };
    try {
      await keys();
    } finally {
      await writeFile(path.join(OUT, "keyboard.json"), JSON.stringify(log, null, 1));
      await context.close();
    }
    async function keys() {
    await ready(page, target.building.label);
    await page.waitForSelector(`[data-building="${target.building.id}"]`);
    await page.evaluate(() => document.activeElement.blur());
    // The Tab order up to the first plan button, and the plan button of the target violation.
    const tabs = log.length;
    await tabTo(page, (at) => at.name === "Plan the repair");
    const before = log.length - tabs;
    await page.focus(`[data-plan="${target.violation.id}"]`);
    await where(page, `focus on the target violation's button (the first came after ${before} Tab presses)`);
    await page.keyboard.press("Enter");
    await until((at) => at.id === "board-heading");
    await tabTo(page, (at) => at.name === "#owner-limit", 10);
    await page.keyboard.press("Control+A");
    await page.keyboard.type("400");
    for (const [n, cards] of [[1, 2], [2, 1], [3, 1]]) {
      await tabTo(page, (at) => at.name === `step ${n}`, 15);
      await page.keyboard.press("Enter");
      for (let c = 0; c < cards; c++) {
        await until((at) => at.title);
        await tabTo(page, (at) => at.name === "card allow", 3);
        await page.keyboard.press("Enter");
      }
      if (n === 3) {
        // The contractor's window is asked on the board: the focus lands on the card's button.
        await until((at) => at.openWindow);
        const popupCame = context.waitForEvent("page");
        await page.keyboard.press("Enter");
        const popup = await popupCame;
        await popup.waitForSelector("form input[name=contactName]");
        await where(popup, "the contractor's window opens");
        await popup.keyboard.type("Sample Owner");
        await tabTo(popup, (at) => at.text === "" && at.name === "input", 3);
        await popup.keyboard.type("555-0100");
        await tabTo(popup, (at) => /Book this visit/.test(at.text), 4);
        await popup.keyboard.press("Enter");
        await page.waitForSelector("#board[data-booked]:not([data-booked=''])", { timeout: 20_000 });
        await page.waitForTimeout(600);
        await where(page, "after the booking");
      } else {
        await until((at) => at.step === String(n + 1), 30_000);
      }
    }
    }
  },
  // The example run with the keyboard only, on a laptop with no model: from the panel's See an
  // example run, through the band, each step and card, to the receipt's Check this receipt.
  async "keyboard-example"([width, height]) {
    if (width !== 1366 || !want("keyboard-example")) return;
    const { context, page } = await open([width, height], { key: "none" });
    const log = [];
    const note = async (action) => {
      const at = await page.evaluate(() => {
        const el = document.activeElement;
        const cs = getComputedStyle(el);
        const name = el === document.body ? "nothing (the page)" : el.id ? `#${el.id}` : el.dataset?.step ? `step ${el.dataset.step}` : el.dataset?.d ? `card ${el.dataset.d}`
          : el.matches("[data-example-exit]") ? "Exit" : el.matches("[data-example-live]") ? "Run it live" : el.classList.contains("consent-title") ? "card title" : el.tagName.toLowerCase();
        return { name, text: (el.innerText || el.value || "").trim().split("\n")[0].slice(0, 50),
          ring: cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) >= 2 ? `${cs.outlineWidth} ${cs.outlineStyle} ${cs.outlineColor}` : "none" };
      });
      log.push({ action, ...at });
      return at;
    };
    const tabTo = async (test, max = 40) => {
      for (let i = 0; i < max; i++) {
        await page.keyboard.press("Tab");
        if (test(await note("Tab"))) return;
      }
      throw new Error(`Tab never reached the element after ${max} presses`);
    };
    try {
      await plan(page);
      await page.focus("#board-heading");
      await tabTo((at) => at.text === "See an example run");
      await page.keyboard.press("Enter");
      await page.waitForSelector("#recorded-run:not([hidden])");
      await page.waitForTimeout(300);
      await note("the example opens");
      await tabTo((at) => at.name === "Exit", 3);
      await tabTo((at) => at.name === "Run it live", 3);
      for (const [n, cards] of [[1, 2], [2, 1], [3, 1]]) {
        if ((await note(`before step ${n}`)).name !== `step ${n}`) await tabTo((at) => at.name === `step ${n}`, 15);
        await page.keyboard.press("Enter");
        for (let c = 0; c < cards; c++) {
          await page.waitForFunction(() => document.activeElement.classList.contains("consent-title"), null, { timeout: 10_000 });
          await note("a card opens");
          await tabTo((at) => at.name === "card allow", 3);
          await page.keyboard.press("Enter");
        }
        for (let i = 0; i < 100 && await examplePlaying(page); i++) await page.waitForTimeout(100);
        await page.waitForTimeout(200);
        await note(`step ${n} done`);
      }
      await tabTo((at) => at.text === "Check this receipt", 10);
    } finally {
      await writeFile(path.join(OUT, "keyboard-example.json"), JSON.stringify(log, null, 1));
      await context.close();
    }
  },
  // The about page: how it works, real and sample, privacy, for contractors; and its foot.
  async about(size) {
    const { context, page, width } = await open(size, { key: "none" });
    await page.goto(`${MAIN}/about.html?copy=${encodeURIComponent(TODAY_COPY)}`);
    await page.waitForFunction(() => /made on/.test(document.querySelector("#copy-date")?.textContent ?? ""), null, { timeout: 30_000 });
    await shot(page, "about", width);
    if (want("about")) {
      const file = path.join(OUT, `about-${width}-page.png`);
      await page.screenshot({ path: file, fullPage: true });
      made.push(file);
    }
    await context.close();
  },
  // The copy is older than three days: the first screen and the building say so.
  async stale(size) {
    const { context, page, width } = await open(size);
    await ready(page, target.building.label, "copy/");
    await page.waitForSelector(`[data-building="${target.building.id}"]`);
    await shot(page, "stale", width);
    await context.close();
  },
  // An address that is not found: outside the city, no open violations, not an address yet.
  async "not-found"(size) {
    const { context, page, width } = await open(size);
    await ready(page);
    for (const [kind, text] of [["outside", "100 Main St, Hackensack, New Jersey"], ["none", "350 5th Ave, Manhattan"], ["unparsed", "near the park"]]) {
      await page.fill("#q", text);
      await page.click("#search button[type=submit]");
      await page.waitForSelector(`[data-not-found="${kind}"]`, { timeout: 15_000 });
      await shot(page, `not-found-${kind}`, width);
    }
    await context.close();
  },
};

const names = { first: ["first"], steps: ["building", "building-next-step", "board", "consent", "offers", "consent-tenant", "tenant", "consent-book", "window-card", "window", "booked", "receipt", "chat-steps"],
  "not-found": ["not-found-outside", "not-found-none", "not-found-unparsed"], running: ["running", "provider-silent"],
  parties: ["party-larkspur", "party-tamarack", "party-thriftwell", "party-tenant-door"], keyboard: ["keyboard"], trial: ["trial", "trial-step"],
  example: ["example", "example-consent", "example-window", "example-booked", "verify", "verify-details", "example-no-agreement"], "keyboard-example": ["keyboard-example"] };
for (const [flow, run] of Object.entries(FLOWS)) {
  if (!(names[flow] ?? [flow]).some(want)) continue;
  for (const size of SIZES) {
    try {
      await run(size);
      console.log(`ok   ${flow} ${size[0]}`);
    } catch (error) {
      console.log(`FAIL ${flow} ${size[0]}: ${error.message.split("\n").slice(0, 6).join(" | ")}`);
      await current?.locator("#board:not([hidden])").screenshot({ path: path.join(OUT, `error-${flow}-${size[0]}.png`), timeout: 5000 })
        .catch(() => current?.screenshot({ path: path.join(OUT, `error-${flow}-${size[0]}.png`) })).catch(() => {});
      process.exitCode = 1;
    }
  }
}
await writeFile(path.join(OUT, "shots.json"), JSON.stringify({ date: new Date().toISOString(), building: target.building.label,
  violation: target.violation.id, wholeBuilding: wholeBuilding && { building: wholeBuilding.building.label, violation: wholeBuilding.violation.id },
  files: made.map((f) => path.basename(f)) }, null, 1));
if (AUDIT) {
  const rows = [...pairs.entries()].sort((a, b) => a[1].ratio - b[1].ratio).map(([key, x]) => ({ pair: key, ratio: x.ratio, need: x.need,
    pass: x.disabled ? "disabled control (exempt)" : x.ratio >= x.need ? "yes" : "NO", texts: x.count, example: x.text, what: x.what, screens: [...x.screens].length }));
  await writeFile(path.join(OUT, "contrast.json"), JSON.stringify(rows, null, 1));
  console.log(`contrast: ${rows.length} colour pairs, ${rows.filter((r) => r.pass === "NO").length} below AA`);
}
await browser.close();
await router.close();
await faults.close();
for (const s of servers) await s.close().catch(() => {});

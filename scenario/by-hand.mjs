// One visitor at the board, for the cases that look at where things stand on the screen (layout.mjs) and at the
// owner's choices (choices.mjs): a page of its own, a step with every card answered as it comes, the page loaded again.
import { pressPlan } from "./press-plan.mjs";

// In the row of its partner, or in the place of the decision on the working screen; data-asks: whose card it is.
const CARD = "#board .consent, #board .window-card";
export const plain = (text) => String(text ?? "").replaceAll("\u00a0", " ").replace(/\s+/g, " ").trim();
// The limit that is typed for the visitor at the beginning of a live run of the example's order (LIVE_LIMIT_USD in main.js).
export const LIVE_USD = 270;
// Until nothing runs on the board, live or in the example, and nothing starts by itself; and what the tenant has said in the window of a
// recording, which stands on the door for a moment (Board.told), has given way to the visit. Not page.waitForFunction: it takes the promise
// of an async function for a yes and waits for nothing.
export async function idle(page, { timeout = 45_000 } = {}) {
  for (let quiet = 0, from = Date.now(); quiet < 3;) {
    if (Date.now() > from + timeout) throw new Error(`the board was still busy after ${timeout / 1000} seconds`);
    // A run that the page leads (js/guide.js) is at rest while its card waits for the visitor.
    quiet = await page.evaluate(async () => { const { Board } = await import("/js/board.js"); return (!Board.liveBusy && !Board.example?.busy && !Board.told) || Boolean(document.body.dataset.guide && document.querySelector("#board .consent")); }) ? quiet + 1 : 0;
    await page.waitForTimeout(100);
  }
}
// The first card of step 1 is about all the contractors that it asks. For an answer to one of them alone the visitor presses One by one there, and
// a card for each comes, one after another. Returns whether there was such a card. wait: for the first card; else the one that is there now.
export async function oneByOne(page, { wait = true } = {}) {
  if (wait) await page.locator(CARD).first().waitFor({ timeout: 20_000 });
  const each = page.locator('#board .consent[data-group] [data-d="each"]');
  if (!await each.count()) return false;
  await each.click();
  return true;
}
// Every offer is over the owner's limit, as at the start of the example run: the board has said which limit helps, and its
// button gives that one. Then the tenant's door can be asked about. A live run begins with a limit that two offers fit: nothing to raise.
export async function raiseLimit(page) {
  if (await page.evaluate(() => document.body.dataset.run === "live" || !document.querySelector('#board [data-step="2"]').disabled)) return;
  await page.locator("#board .choice", { hasText: "Set limit to $" }).first().click();
  await page.waitForFunction(() => !document.querySelector('#board [data-step="2"]').disabled, null, { timeout: 15_000 });
}
// The same in the run that is recorded for the example, which is planned by hand: the limit that the board of the example has its button for,
// where two offers fit (Board.limitForTwo), and with one the lowest price.
export async function raiseForTwo(page) {
  const limit = await page.evaluate(async () => {
    const { repair } = await import("/js/page.js");
    const [low, next] = [...repair.offers.values()].filter((o) => repair.timesOf(o, { limit: Infinity }).length).map((o) => o.usd).sort((a, b) => a - b);
    return next ? Math.ceil(next / 10) * 10 : low;
  });
  await page.fill("#owner-limit", String(limit));
  await page.dispatchEvent("#owner-limit", "change");
  await page.waitForFunction(() => !document.querySelector('#board [data-step="2"]').disabled, null, { timeout: 15_000 });
}
// What stands folded under the visit: about the booking, after the visit, the receipt.
export const unfold = (page) => page.evaluate(() => { for (const el of document.querySelectorAll("#folds > details, #how-read, #how-read details")) el.open = true; });
export const noError = (errors) => [`no page error (${errors.join("; ")})`, !errors.length];

// h: what run.mjs has: the main site's address, the browser, the scripted model, its watch on the pages' policy.
export function byHand({ MAIN, MODEL, router, browser, watchPolicy }) {
  // on: the building and violation. plan: "link" opens the board by the page's address, "press" by Plan the repair, null
  // leaves the list. own: the visitor's model settings are saved; without them the site's trial model answers. limit: the owner's.
  // device: more of the browser's settings, such as a touch screen; init: [fn, value], a script of the page before the site's own.
  async function open(on, { width = 1440, height = 900, plan = "link", own = true, limit = 400, routes = null, device = {}, init = null } = {}) {
    const context = await browser.newContext({ viewport: { width, height }, ...device });
    const csp = watchPolicy(context);
    if (init) await context.addInitScript(...init);
    if (own) {
      const updatedAt = new Date().toISOString();
      const store = JSON.stringify({ version: 1, selectedId: "scenario", updatedAt, profiles: [{ id: "scenario", name: "Scenario model", key: "no-key-needed", model: MODEL, router: router.url, updatedAt }] });
      await context.addInitScript(([value, main]) => {
        if (location.origin === main && !localStorage.getItem("nsweb-byok-profiles-v1")) localStorage.setItem("nsweb-byok-profiles-v1", value);
      }, [store, MAIN]);
    }
    await routes?.(context);
    // The visitor books in the contractor's window.
    context.on("page", async (popup) => {
      try {
        await popup.waitForSelector("form input[name=contactName]", { timeout: 20_000 });
        await popup.fill("input[name=contactName]", "Sample Owner");
        await popup.fill("input[name=phone]", "555-0100");
        await popup.click("button[type=submit]");
      } catch { /* the main page, and a window that has closed */ }
    });
    const page = await context.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    // Every focus that lands in the chat, from the start of the page.
    await page.addInitScript(() => {
      window.inChat = [];
      addEventListener("focusin", (ev) => { if (ev.target.closest?.("#agent-app")) window.inChat.push(ev.target.id || ev.target.tagName); }, true);
    });
    await page.goto(on ? `${MAIN}/?q=${encodeURIComponent(on.building.label)}${plan === "link" ? `&plan=${on.violation.id}` : ""}` : `${MAIN}/`);
    if (on) await page.waitForSelector(`[data-building="${on.building.id}"]`, { state: "attached", timeout: 30_000 }); // folded away once a repair is planned
    await page.waitForFunction(() => document.body.dataset.key, null, { timeout: 30_000 });
    if (on && plan === "press") {
      await pressPlan(page, on.violation.id);
      await page.waitForTimeout(1000); // Show all keeps the list from being read aloud for a second
    }
    if (on && plan) {
      await page.waitForSelector("#board:not([hidden])", { timeout: 30_000 });
      if (limit !== null) await give(page, limit);
    }
    await page.waitForTimeout(300);
    return { context, page, errors, csp };
  }
  const give = async (page, usd) => {
    await page.fill("#owner-limit", String(usd));
    await page.dispatchEvent("#owner-limit", "change");
    await page.waitForTimeout(300);
  };

  // A step from its press to its end, live or in the example, each card answered as it comes; how it stood on the screen is kept.
  // how: "enter" presses Enter in the limit's field; onCard(seen): before the answer. Any answer but "all" is to one contractor: One by one.
  async function step(page, n, { how = "click", onCard = null, answer = "allow" } = {}) {
    await page.evaluate(() => { window.inChat = []; });
    // In the example run the page presses steps 1 and 2 itself (js/guide.js), and their buttons are not there.
    const led = n < 3 && await page.evaluate(() => document.body.dataset.guide === "leads");
    if (how === "enter") {
      await page.focus("#owner-limit");
      await page.keyboard.press("Enter");
    } else if (!led) await page.click(`[data-step="${n}"]`);
    const cards = [];
    let began = false;
    const from = Date.now();
    while (Date.now() < from + 45_000) {
      const card = page.locator(CARD).first();
      if (await card.count()) {
        if (answer !== "all" && await oneByOne(page, { wait: false })) continue;
        await page.waitForTimeout(120);
        const seen = await card.evaluate((el) => {
          const box = (x) => { const { top, bottom } = x.getBoundingClientRect(); return { top: Math.round(top), bottom: Math.round(bottom) }; };
          return { party: el.dataset.asks, dock: Boolean(el.closest("#dock")), kind: el.matches(".consent") ? "card" : "window", card: box(el), buttons: [...el.querySelectorAll("button")].map(box), height: innerHeight,
            focused: el.contains(document.activeElement) };
        });
        await onCard?.(seen);
        await card.locator(`button[data-d="${typeof answer === "function" ? answer(seen) : answer}"], [data-open-window]`).first().click();
        cards.push({ ...seen, after: await page.evaluate(() => ({ focus: document.activeElement.id || document.activeElement.className || document.activeElement.tagName, chat: Boolean(document.activeElement.closest?.("#agent-app")) })) });
        continue;
      }
      const idle = await page.evaluate(async () => {
        const { Board } = await import("/js/board.js");
        return !Board.liveBusy && !Board.example?.busy && !Board.told;
      });
      began ||= !idle; // step 3 has no card on a computer: its press opens the window
      if (idle && (cards.length || began || Date.now() > from + 6000)) break; // nothing began in six seconds
      await page.waitForTimeout(80);
    }
    await page.waitForTimeout(350);
    return { cards, inChat: await page.evaluate(() => window.inChat) };
  }

  async function reload(page) {
    await page.reload();
    await page.waitForFunction(() => document.body?.dataset.key && /loaded again\. The/.test(document.querySelector("#board-message")?.textContent ?? ""), null, { timeout: 40_000 });
    await page.waitForTimeout(300);
  }

  // A case written as a run that returns its checks, over the pages it opens with the open it is given: their lines about the
  // policy go to run.mjs's own check, their errors into one more check, and they are closed whatever happens.
  let played = 0;
  const made = (run, { site = null, allowed = () => false } = {}) => ({
    ...(site ? { site } : {}),
    custom: async () => {
      const pages = [];
      // The scripted model forgets the case before: what it was to answer, to refuse and to count.
      await router.control({ scenario: `by-hand-${++played}`, tag: null });
      try {
        const checks = await run(async (...given) => {
          const opened = await open(...given);
          pages.push(opened);
          return opened;
        });
        return { checks: [...checks, noError(pages.flatMap((p) => p.errors).filter((text) => !allowed(text)))], csp: pages.flatMap((p) => p.csp) };
      } catch (error) {
        // What the page was at, next to the first line of the error, the only one that is printed.
        const at = await pages.at(-1)?.page.evaluate(() => ({ message: document.querySelector("#board-message")?.textContent, steps: [...document.querySelectorAll("#board [data-step]")].map((b) => !b.disabled),
          rows: [...document.querySelectorAll("#board .party-status")].map((el) => el.textContent) })).catch(() => null);
        error.message = `${error.message.split("\n").slice(0, 3).join(" ")} ${JSON.stringify(at)}`;
        throw error;
      } finally {
        for (const { context } of pages) await context.close();
      }
    },
    checks: (r) => r.checks,
  });
  return { give, made, reload, step };
}

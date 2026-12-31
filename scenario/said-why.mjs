// The cases why-…: when a step brings no visit the board says what is in the way and what to press next. The owner's limit under every price
// while no visit is by the deadline either (why-limit-…), and the contractor's window left open until its time is over, with an assistant that
// has a lot to say about it: on a repair of one's own (why-window-…) and in the example that the page leads through (why-window-led-…). On a
// computer and on a phone; on the sites' own signatures and the scripted model. With a folder in SHOTS in the environment a picture of each goes there.
import { byHand, idle, plain } from "./by-hand.mjs";
import { inCopy } from "./in-copy.mjs";

const EVERY_DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// The minutes that the runtime waits for a window (runtime/action-transport.js, runtime/actions.js), and what they take here.
const WINDOW_MS = 180_000;
const SHORT_MS = 4000;
const TIME_OVER = "Not booked: the three minutes for the contractor's window ran out, and it closed. Press “Book this visit” again.";
const { SHOTS } = process.env;

export function whyCases(h) {
  const { BROWSER, copy, target, priced, router, changedSite, withSitesBack } = h;
  const { made, step } = byHand(h);
  const cases = {};

  const look = (page) => page.evaluate(() => {
    const el = (selector) => document.querySelector(selector);
    const text = (selector) => (el(selector)?.checkVisibility() ? el(selector).innerText : "");
    return { scene: document.body.dataset.scene ?? "", title: text("#now .now-title"), says: window.boardSays({ shown: true }), limit: el("#owner-limit").value,
      buttons: [...document.querySelectorAll("#board .choice")].filter((b) => b.checkVisibility()).map((b) => b.textContent) };
  }).then((seen) => ({ ...seen, title: plain(seen.title), says: plain(seen.says) }));
  const choose = async (page, words) => {
    await page.locator("#board .choice", { hasText: words }).first().click();
    await page.waitForTimeout(400);
    return look(page);
  };
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` }); };

  for (const [width, size] of [[1280, { width: 1280, height: 800 }], [390, { width: 390, height: 844, device: { hasTouch: true, ...(BROWSER === "firefox" ? {} : { isMobile: true }) } }]]) {
    // Every contractor comes two days after the deadline at the soonest, both that can be used are over the limit, and Thriftwell's license is out:
    // it is the limit that stands first in the way, and the lines say so, with the button for it. Then the visit that is left, a late one.
    const limit = made(async (open) => {
      const is = (b) => (v) => v.plan.offered && v.work.type === "general_repair" && v.apartment?.trim() && !/PVT|HOUSE/i.test(v.apartment) && v.daysLeft >= 2 && v.daysLeft <= 6 && priced(v, b);
      const building = await inCopy(copy, "general repair in an apartment with two to six days left", (row) => ["1", "3", "4"].includes(copy.boroOf(row)), (b) => b.violations.some(is(b)));
      const violation = building.violations.find(is(building));
      const hours = Object.fromEntries(EVERY_DAY.map((day) => [day, ["09:00"]]));
      for (const id of ["larkspur", "tamarack", "thriftwell"]) {
        await changedSite(id, `parties-late-${width}`, "private/terms.json", (text) => {
          const terms = JSON.parse(text);
          return JSON.stringify({ ...terms, calendar: { ...terms.calendar, closed: [], leadDays: violation.daysLeft + 2, hours } });
        });
      }
      const { page } = await open({ building, violation }, { ...size, limit: 100 });
      await step(page, 1);
      const none = await look(page);
      const prices = await page.evaluate(async () => { const { repair } = await import("/js/page.js"); return Object.fromEntries([...repair.offers].map(([id, { usd }]) => [id, usd])); });
      const low = Math.min(prices.larkspur, prices.tamarack);
      await shot(page, `why-limit-${width}`);
      const raised = none.buttons.includes(`Set limit to $${low}`) ? await choose(page, `Set limit to $${low}`) : null;
      const taken = raised && await choose(page, "Take the earliest visit");
      return [
        [`the limit stands first, and no license: ${none.says.slice(0, 220)}`, none.says.startsWith(`No visit fits your limit of $100. The lowest offer that can be used is $${low}, and its earliest visit is 2 days late.`) && none.scene === "nofit"],
        [`and one button, for that limit: ${none.buttons.join(", ")}`, none.buttons.join() === `Set limit to $${low}`],
        [`with it the late visit is there to take: ${raised?.says.slice(0, 160)} ${raised?.buttons.join(", ")}`, raised?.limit === String(low) && raised.says.includes("2 days late") && raised.buttons.includes("Take the earliest visit, 2 days late")],
        [`and is taken: ${taken?.says.slice(0, 160)}`, Boolean(taken) && !/No visit fits/.test(taken.says)],
      ];
    });
    cases[`why-limit-${width}`] = { ...limit, custom: () => withSitesBack(limit.custom) };

    // The contractor's window with the visit in it, and nobody confirms: when its time is over it goes, its assistant tells that at length, and the board
    // says in its own words, whole, that nothing was booked, why, and what to press.
    const window_ = (led) => made(async (open) => {
      const { context, page } = await open(led ? null : target, { ...size, own: !led, init: [([long, short]) => {
        const { setTimeout: wait } = window;
        window.setTimeout = (run, ms, ...more) => wait(run, ms === long ? short : ms, ...more);
        // The visitor of by-hand.mjs books in every window that opens: not with a field that takes nothing.
        if (["18081", "18082", "18084"].includes(location.port)) new MutationObserver(() => document.querySelector("input[name=phone]")?.setAttribute("disabled", "")).observe(document, { childList: true, subtree: true });
      }, [WINDOW_MS, SHORT_MS]] });
      if (led) {
        await page.click("#run-order");
        await page.locator('#board .consent [data-d="all"]').click();
        await page.locator('#board .consent[data-asks="tenant-door"] [data-d="allow"]').click();
        await page.waitForSelector('body[data-press="confirm"]');
        await page.waitForTimeout(1100); // a press where Allow has just been is not taken for one of this button (press.js)
      } else for (const n of [1, 2]) await step(page, n);
      await router.control({ scenario: "long-words", tag: null });
      const opened = context.waitForEvent("page");
      await page.locator('#board [data-step="3"]:visible').click();
      if (width < 700) await page.locator("#board [data-open-window]").click();
      const popup = await opened;
      await popup.waitForSelector(".visit-window form", { timeout: 20_000 });
      const noted = () => page.evaluate(() => {
        const el = [...document.querySelectorAll("#contractor-cards .party-note")].find((note) => note.textContent.startsWith("Not booked"));
        if (!el) return null;
        const inSight = ({ top, bottom }) => top >= 0 && bottom <= innerHeight;
        const [at, button] = [el.getBoundingClientRect(), document.querySelector('#board [data-step="3"]')];
        return { note: el.innerText || el.textContent, whole: el.scrollHeight <= el.clientHeight + 1 && el.scrollWidth <= el.clientWidth + 1 && at.left >= 0 && at.right <= innerWidth, inSight: inSight(at), at: `${Math.round(at.top)}–${Math.round(at.bottom)} of ${innerHeight}`,
          press: button.checkVisibility() && !button.disabled && inSight(button.getBoundingClientRect()) && button.textContent.trim() };
      });
      let first = null;
      for (const from = Date.now(); !first && Date.now() < from + 30_000;) first = await noted() ?? (await page.waitForTimeout(100), null);
      await idle(page);
      await page.waitForTimeout(500);
      const seen = await noted();
      await shot(page, `why-window${led ? "-led" : ""}-${width}`);
      return [
        [`its window is gone (${popup.isClosed()}), and the row says so at once: ${plain(first?.note)}`, popup.isClosed() && plain(first?.note) === TIME_OVER],
        [`and still when the message has ended, in whole and in the page's own words: ${plain(seen?.note)}`, plain(seen?.note) === TIME_OVER && seen.whole],
        [`in sight (${seen?.at}), with the button that it names, which can be pressed: ${seen?.press}`, Boolean(seen?.inSight) && seen.press === "Book this visit"],
      ];
    }, led ? { site: "trial" } : {});
    cases[`why-window-${width}`] = window_(false);
    cases[`why-window-led-${width}`] = window_(true);
  }
  return cases;
}

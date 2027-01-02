// The cases first-screen-…: the first screen before anything is pressed, on a computer and on a phone, and its bar; and how it
// folds to the form of the address (first-folds-…): with an address of the page's own, typed, or one of the day's examples, with a
// repair planned and in the example run, and how it unfolds again. No model and no other site is asked.
import { readFile } from "node:fs/promises";
import { byHand, plain } from "./by-hand.mjs";
import { textColours } from "./contrast.mjs";
import { pressPlan } from "./press-plan.mjs";

const { assistants, wordMatching } = JSON.parse(await readFile(new URL("../data/readings/result.json", import.meta.url), "utf8"));

export function firstScreenCases(h) {
  const { BROWSER, MAIN, target } = h;
  const { made } = byHand(h);
  const cases = {};
  const phone = { hasTouch: true, ...(BROWSER === "firefox" ? {} : { isMobile: true }) };

  // What of the first screen is in sight and where, and where the page's own part begins.
  const look = (page) => page.evaluate(() => {
    const box = (selector) => {
      const el = document.querySelector(selector);
      if (!el?.checkVisibility()) return null;
      const { top, bottom } = el.getBoundingClientRect();
      return [Math.round(top + scrollY), Math.round(bottom + scrollY)];
    };
    // Once the first screen is folded away its title is there for a screen reader only: with .hero-lead gone it does not count.
    return { h1: box(".hero-lead") && box("#intro-heading"), steps: box(".hero-steps"), address: box(".address"), lead: box("#copy-lead"), run: box("#run-order"), watch: box("#watch-recording"), again: box("#run-again"), form: box("#search"), stage: box("#stage"), hero: box(".hero"),
      try: box(".try"), why: box(".why-ai"), yeses: box(".yeses"), answer: box("#answer"), source: box("#source"), building: box("#answer .building h2"), desk: box("#run-bar"), wide: document.documentElement.scrollWidth - innerWidth };
  });
  const unfolded = (g) => Boolean(g.h1 && g.steps && g.lead && g.run && g.form && g.stage && g.why && g.yeses) && !g.again && !g.desk;
  const folded = (g, height) => Boolean(g.form && g.again) && ![g.h1, g.steps, g.lead, g.run, g.watch, g.stage, g.try, g.why, g.yeses].some(Boolean) && g.hero[1] - g.hero[0] < height;
  // What the button is for, over it: the same words for a live run and for the recording.
  const STEPS = ["See how it works, on a real order from the city:", "Ask three sample contractors for a price. Their AI assistants answer.", "Answer for a sample tenant: when to come.", "Book the visit."];
  // What the button of the first screen and the lines next to it and under it say.
  const offer = (page) => page.evaluate(() => ["#run-order", ".cta-note", "#watch-recording"].map((selector) => { const el = document.querySelector(selector); return el.checkVisibility() ? el.innerText.replace(/\s+/g, " ").trim() : ""; }));
  const LIVE = ["Run this order live", "about two minutes · free, nothing to set up", "or watch the recording play by itself"];
  const NO_MODEL = ["Watch the recorded run", "No AI model is connected. Connect your own AI provider to run it live.", ""];
  const USED_UP = ["Watch the recorded run", "Today's share of the trial model is used up. Connect your own AI provider to run it live.", ""];

  for (const [width, height, device] of [[1280, 800, {}], [390, 844, phone]]) {
    cases[`first-screen-${width}`] = made(async (open) => {
      const { page } = await open(null, { own: false, width, height, device });
      const g = await look(page);
      const seen = await page.evaluate(() => ({ bars: [...document.querySelectorAll(".why-ai dl > div")].map((el) => { const { width } = getComputedStyle(el, "::before"); return { text: el.innerText.replace(/\s+/g, " ").trim(), wide: parseFloat(width), share: parseFloat(getComputedStyle(el).getPropertyValue("--right")) / parseFloat(getComputedStyle(el).getPropertyValue("--of")) }; }),
        h1: parseFloat(getComputedStyle(document.querySelector("#intro-heading")).fontSize), live: [...document.querySelectorAll(".live span")].filter((el) => el.checkVisibility()).map((el) => el.textContent),
        nav: [...document.querySelectorAll(".topnav a")].filter((a) => a.checkVisibility()).map((a) => a.textContent) }));
      const low = (await textColours(page, ".hero, .why-ai")).filter((c) => c.ratio < 4.5);
      // The picture: the order in large letters, and a plate for each side with nothing on it but a name, in one row on a computer.
      const picture = await page.evaluate(() => {
        const order = document.querySelector("#stage .n-order"), { height } = order.getBoundingClientRect();
        const plates = [...document.querySelectorAll("#stage .sheet"), document.querySelector("#stage .door")].map((el) => { const { top, bottom } = el.getBoundingClientRect(); return { says: el.innerText.replace(/\s+/g, " ").trim(), top: Math.round(top), bottom: Math.round(bottom) }; });
        return { lines: Math.round(height / parseFloat(getComputedStyle(order).lineHeight)), size: parseFloat(getComputedStyle(order).fontSize), plates, over: document.querySelector("#stage .samples").innerText };
      });
      const lead = await page.evaluate(() => [".hero-lead", ...[1, 2, 3].map((n) => `.hero-steps li:nth-child(${n})`)].map((selector) => { const el = document.querySelector(selector); return el.checkVisibility() ? el.innerText.replace(/\s+/g, " ").trim() : ""; }));
      // On a computer one of the things to press is filled, the button: the field is an outline until it is pointed at.
      const field = async () => page.evaluate(() => getComputedStyle(document.querySelector("#q")).backgroundColor);
      const filled = [await field()];
      await page.focus("#q"); filled.push(await field());
      await page.fill("#q", "19 E 109th St"); await page.evaluate(() => document.activeElement.blur()); await page.mouse.move(2, 2); filled.push(await field());
      low.push(...(await textColours(page, ".hero")).filter((c) => c.ratio < 4.5));
      await page.fill("#q", ""); await page.evaluate(() => document.activeElement.blur());
      const words = await offer(page);
      // As js/access.js says it of a page whose trial model can answer, and whose day's share is used up.
      const said = (key, trial) => page.evaluate(([a, b]) => { document.body.dataset.key = a; document.body.dataset.trial = b; }, [key, trial]).then(() => offer(page));
      const live = await said("trial", "");
      const usedUp = await said("needed", "used-up");
      // No part of it is wider than its own place, on the narrowest phones too.
      const cut = async () => page.evaluate(() => [...document.querySelectorAll(".hero *, .why-ai *")].filter((el) => el.checkVisibility() && !el.closest("svg") && el.tagName !== "INPUT" && getComputedStyle(el).display !== "inline" && getComputedStyle(el).clipPath === "none" && el.scrollWidth > el.clientWidth + 1).map((el) => el.id || el.className || el.tagName));
      const wide = [await cut()];
      if (width < 1000) { await page.setViewportSize({ width: 320, height }); wide.push(await cut()); await page.setViewportSize({ width, height }); }
      await page.click("#top-settings");
      await page.waitForTimeout(200);
      const settings = await page.evaluate(() => { const panel = document.querySelector("#settings-panel"); const { top } = panel.getBoundingClientRect(); return { open: panel.open, top: Math.round(top), focus: document.activeElement.id }; });
      return [
        [`all of it in one screen of ${width} × ${height}: ${JSON.stringify(g)}`, unfolded(g) && (width > 1000 ? g.form[1] <= height && g.stage[1] <= height && seen.h1 >= 46 && g.h1[1] - g.h1[0] < 100 && g.run[0] <= 400 : g.form[1] < 580 && g.stage[0] > g.form[1]) && g.wide <= 0],
        [`the order is what there is to see, and under it a name for each side: ${JSON.stringify(picture)}`, picture.plates.map((p) => p.says).join() === "Larkspur Repairs,Tamarack Repairs,Thriftwell Repairs,The tenant's door" && picture.over === "Sample contractors and tenant"
          && (width > 1000 ? picture.size === 26 && picture.lines <= 2 && new Set(picture.plates.map((p) => `${p.top} ${p.bottom}`)).size === 1 : picture.size === 18 && picture.lines <= 4 && picture.plates.every((p, i, all) => !i || p.top > all[i - 1].bottom))],
        [`what the button is for, in three steps over it: ${lead.join(" | ")}`, lead.join() === STEPS.join() && g.steps[1] < g.run[0]],
        [`the field of the address, as it is, in use, and filled in: ${filled.join(" | ")}`, filled.join() === (width > 1000 ? ["rgba(0, 0, 0, 0)", "rgb(255, 255, 255)", "rgba(0, 0, 0, 0)"] : Array(3).fill("rgb(255, 255, 255)")).join()],
        [`the button says what it does before it is pressed:${JSON.stringify([words, live, usedUp])}`, [[words, NO_MODEL], [live, LIVE], [usedUp, USED_UP]].every(([a, b]) => a.join() === b.join())],
        [`why an assistant on each site: ${seen.bars.map((b) => b.text).join("; ")}`, seen.bars.map((b) => plain(b.text)).join() === `Plain word matching ${wordMatching.right} of ${wordMatching.of},Each site's own assistant ${assistants.right} of ${assistants.of}` && seen.bars.every((b) => b.wide > 100)
          && seen.bars[0].share === wordMatching.right / wordMatching.of && seen.bars[1].share === assistants.right / assistants.of],
        [`nothing in it is wider than its place (${JSON.stringify(wide)})`, wide.every((list) => !list.length)],
        [`the bar: ${seen.nav.join(", ")}; ${seen.live.join()}`, width > 1000 ? seen.nav.join() === "How it works,For contractors,Check a receipt" && seen.live.length === 1 : !seen.nav.length && !seen.live.length],
        [`every text of it stands out from what is behind it (${low.map((c) => `${c.text} ${c.ratio}`).join("; ")})`, !low.length],
        [`AI model settings opens them and brings them into sight (${JSON.stringify(settings)})`, settings.open && settings.top < height && settings.focus === "ns-key"],
      ];
    });

    // From the first moment: no frame of a page with an address has the stage in it.
    cases[`first-folds-${width}`] = made(async (open) => {
      const { context, page } = await open(null, { own: false, width, height, device });
      const out = [];
      await page.locator("#examples button").first().click();
      const pressed = await look(page);
      await page.waitForSelector("#answer [data-selected]");
      const found = await look(page);
      const inSight = await page.evaluate(() => { const { top, bottom } = document.querySelector("#answer [data-selected]").getBoundingClientRect(); return [Math.round(top), Math.round(bottom)]; });
      out.push([`an example of the day folds it at once, and its violation is in sight (${inSight} of ${height})`, folded(pressed, 260) && folded(found, 260) && inSight[0] >= -1 && inSight[1] <= height + 1]);
      const linked = await context.newPage();
      await linked.addInitScript(() => {
        window.drawn = { all: 0, stage: 0 };
        const frame = () => { if (document.body) { drawn.all += 1; if (document.querySelector("#stage")?.checkVisibility()) drawn.stage += 1; } requestAnimationFrame(frame); };
        requestAnimationFrame(frame);
      });
      await linked.goto(`${MAIN}/?q=${encodeURIComponent(target.building.label)}`);
      await linked.waitForSelector(`[data-building="${target.building.id}"]`);
      await linked.waitForTimeout(500);
      const [link, drawn] = [await look(linked), await linked.evaluate(() => window.drawn)];
      out.push([`a link with an address: the stage in ${drawn.stage} of ${drawn.all} frames, the building at ${link.building}`, drawn.all > 5 && drawn.stage === 0 && folded(link, 260) && link.building[0] < 400 && link.source[0] > link.answer[1]]);
      await pressPlan(linked, target.violation.id);
      await linked.waitForSelector("#board:not([hidden])");
      const planned = await look(linked);
      out.push([`with a repair planned it stays folded, under the desk's own bar on a wide screen (${planned.desk})`, folded(planned, 260) && Boolean(planned.desk) === width > 1000]);
      await linked.goto(`${MAIN}/`);
      await linked.waitForSelector("body[data-ready]");
      await linked.evaluate(() => { location.hash = "#recorded-run"; });
      await linked.waitForSelector("#recorded-run:not([hidden])", { timeout: 10_000 });
      const run = await look(linked);
      await linked.click("#leave-example");
      await linked.waitForFunction(() => document.body.dataset.example !== "on");
      await linked.waitForTimeout(300);
      out.push(["in the example run all of it is gone, and Leave the example gives it back", !run.hero && Boolean(run.desk) && unfolded(await look(linked))]);
      await linked.fill("#q", "350 5th Ave, Manhattan");
      await linked.click('#search button[type="submit"]');
      await linked.waitForSelector("#answer [data-not-found]");
      const none = await look(linked);
      out.push([`an address that is not found folds it, too, and nothing scrolls sideways (${none.wide})`, folded(none, 260) && none.wide <= 0]);
      return out;
    });
  }
  return cases;
}

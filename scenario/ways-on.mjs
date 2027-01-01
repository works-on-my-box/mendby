// The cases of a visitor who has to see where to go on: with a repair of one's own whose visit has no scene, the picked visit and its button
// together on a phone (visit-in-sight-…); after a provider has refused the key, the way to the settings and a new key pasted over the old one
// (refused-key-…); and the page that checks a receipt, opened with none (check-first-…). Every press is one at a place on the screen: a
// press that scrolls by itself would bring into sight what the page has left out of it.
import { byHand, idle, plain } from "./by-hand.mjs";
import { inCopy } from "./in-copy.mjs";
import { noteIn } from "./tenant-window.mjs";

const CARD = "#board .consent";

export function waysOnCases(h) {
  const { BROWSER, MAIN, copy, priced, router } = h;
  const { made } = byHand(h);
  const phone = { hasTouch: true, ...(BROWSER === "firefox" ? {} : { isMobile: true }) };
  const cases = {};

  // Where an element is in the window, and whether a press in its middle would meet it.
  const at = (page, selector) => page.evaluate((s) => {
    const el = [...document.querySelectorAll(s)].find((x) => x.checkVisibility());
    if (!el) return null;
    const [{ left, top, right, bottom }] = [...el.getClientRects()];
    const [x, y] = [(left + right) / 2, (top + bottom) / 2];
    const hit = document.elementFromPoint(x, y);
    return { x, y, top: Math.round(top), bottom: Math.round(bottom), seen: top >= 0 && bottom <= innerHeight && Boolean(hit) && (el.contains(hit) || hit.contains(el)) };
  }, selector);
  const press = async (page, selector, touch) => {
    const place = await at(page, selector);
    if (!place?.seen) throw new Error(`nothing to press in sight: ${selector} ${JSON.stringify(place)}`);
    await (touch ? page.touchscreen.tap(place.x, place.y) : page.mouse.click(place.x, place.y));
    return place;
  };
  // Until the page has come to rest: nothing has moved for 0.4 seconds.
  const rest = async (page) => {
    let [last, same] = [null, 0];
    for (let i = 0; i < 60 && same < 4; i += 1) {
      await page.waitForTimeout(100);
      const now = await page.evaluate(() => `${Math.round(scrollY)} ${document.documentElement.scrollHeight} ${document.querySelector("#board")?.innerText.length}`);
      same = now === last ? same + 1 : 0;
      last = now;
    }
  };

  // On a phone, by the tenant's own window: what was said there has stood in a scene for a moment, and the visit that comes of it has none, for it is after
  // the last day to report it, or another offer fits as well. length: of the city's order; null: the order of the other cases, whose two offers fit. by:
  // the note, or a window closed with nothing said.
  for (const [name, length, by] of [["overdue", [90, 140], "note"], ["overdue-short", [0, 80], "note"], ["overdue-long", [170, 400], "note"], ["overdue-closed", [90, 140], "closed"], ["others", null, "note"]]) {
    cases[`visit-in-sight-${name}`] = made(async (open) => {
      const today = copy.today();
      const [from, to] = length ?? [];
      const is = (b) => (v) => v.plan.offered && v.work.type === "general_repair" && v.apartment?.trim() && !/PVT|HOUSE/i.test(v.apartment) && v.overdue && v.certifyBy && v.certifyBy <= today && priced(v, b)
        && h.orderOf(v, b.label).length >= from && h.orderOf(v, b.label).length <= to;
      const building = !length ? h.target.building : await inCopy(copy, `overdue general repair in an apartment whose order is ${from} to ${to} characters long`, (row) => ["1", "2", "3", "4"].includes(copy.boroOf(row)), (b) => b.violations.some(is(b)));
      const violation = length ? building.violations.find(is(building)) : h.target.violation;
      const { context, page } = await open({ building, violation }, { width: 390, height: 844, device: phone, limit: 400 });
      await page.evaluate(() => { window.throughTenantWindow = true; });
      await page.locator('#board [data-step="1"]').tap();
      await page.locator(`${CARD} [data-d="all"]`).tap();
      await page.waitForFunction(() => document.querySelector('#board [data-step="2"]:enabled')?.checkVisibility(), null, { timeout: 40_000 });
      await idle(page);
      await page.locator('#board [data-step="2"]').tap();
      await page.locator(`${CARD}[data-asks="tenant-door"] [data-d="allow"]`).tap();
      const openDoor = page.locator("#board [data-open-door]");
      await openDoor.waitFor();
      const [door] = await Promise.all([context.waitForEvent("page"), openDoor.tap()]);
      await door.waitForSelector(".note-window textarea");
      if (by === "note") await noteIn(door);
      else await door.close();
      await page.waitForFunction(() => document.querySelector('#board [data-step="3"]:enabled')?.checkVisibility(), null, { timeout: 40_000 });
      await idle(page);
      await rest(page);
      const seen = await page.evaluate(() => {
        const box = (el) => { const { top, bottom } = el.getBoundingClientRect(); return [Math.round(top), Math.round(bottom)]; };
        const title = document.querySelector("#now .now-title");
        const result = document.querySelector("#board-result");
        return { scene: document.body.dataset.scene ?? "", says: (title.checkVisibility() ? title : result).innerText.replace(/\s+/g, " ").trim().slice(0, 90), title: box(title.checkVisibility() ? title : result.querySelector("b")), button: box(document.querySelector('#board [data-step="3"]')),
          bar: Math.round(document.querySelector("#run-bar").getBoundingClientRect().bottom), high: innerHeight, at: Math.round(scrollY) };
      });
      const whole = ([top, bottom]) => top >= seen.bar && bottom <= seen.high;
      return [
        [`${building.label}, ${violation.id}, an order of ${h.orderOf(violation, building.label).length} characters, scene “${seen.scene}”: ${seen.says}`, /^Visit picked/.test(seen.says)],
        [`Book this visit is in sight (${seen.button} of ${seen.high}), scrolled ${seen.at}`, whole(seen.button)],
        [`and the visit that it books with it (${seen.title}, under the bar, ${seen.bar})`, whole(seen.title)],
      ];
    }, { site: "trial" });
  }

  // A key that its provider refuses, saved in the settings: the board's line says so, and its words "AI model settings" lead to the field, in the live run of
  // the example and on a repair of one's own. The right key, pasted there at the place of a press, takes the place of the refused one, and the step goes on.
  for (const [width, height, device] of [[1280, 800, {}], [390, 844, phone]]) {
    for (const led of [true, false]) {
      cases[`refused-key-${led ? "example" : "own"}-${width}`] = made(async (open) => {
        const [WRONG, RIGHT, OTHER] = ["sk-or-v1-test-refused-0001", "sk-or-v1-test-accepted-0002", "sk-proj-test-another-0003"];
        const used = [];
        const routes = (context) => context.route("https://openrouter.ai/**", async (route) => {
          const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Expose-Headers": "*" };
          const request = route.request();
          if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: { ...headers, "Access-Control-Allow-Headers": "authorization, content-type, http-referer, x-title" } });
          if (request.method() === "GET") return route.fulfill({ status: 200, headers, json: { data: [{ id: "qwen/qwen3.8-flash" }] } });
          const key = (await request.headerValue("authorization"))?.replace("Bearer ", "");
          used.push(key);
          if (key !== RIGHT) return route.fulfill({ status: 401, headers, json: { error: { message: "User not found.", code: 401 } } });
          const answer = await route.fetch({ url: `${router.url}/chat/completions` });
          return route.fulfill({ response: answer, headers: { ...answer.headers(), ...headers } });
        });
        const { context, page } = await open(led ? null : h.target, { own: false, width, height, device, routes, limit: null });
        const touch = width < 1000;
        // Copied and pasted with the keys, as a visitor does: the key comes from a page of its provider's.
        const paste = async (key) => {
          const from = await context.newPage();
          await from.setContent("<textarea></textarea>");
          await from.fill("textarea", key);
          await from.focus("textarea");
          await from.keyboard.press("ControlOrMeta+a");
          await from.keyboard.press("ControlOrMeta+c");
          await from.close();
          await page.bringToFront();
          const place = await press(page, "#ns-key", touch);
          await page.keyboard.press("ControlOrMeta+v");
          return { place, value: await page.inputValue("#ns-key") };
        };
        const save = async () => {
          await page.click("#ns-apply");
          await page.waitForFunction(() => document.body?.dataset.key === "set" && document.body.dataset.ready, null, { timeout: 30_000 });
        };
        // At first by the page's own button; on a phone with a repair planned the top of the page has it, too.
        await page.evaluate(() => document.querySelector("#top-settings").click());
        const first = await paste(WRONG);
        await save();
        if (!led) await page.waitForSelector("#board:not([hidden])");
        if (!led) await page.fill("#owner-limit", "400");
        await page.locator(led ? "#run-order" : '#board [data-step="1"]').first().click();
        await page.waitForFunction(() => document.querySelector("#board-message").textContent.includes("did not accept the key"), null, { timeout: 30_000 });
        await idle(page);
        await rest(page);
        const [line, address] = [plain(await page.innerText("#board-message")), page.url()];
        const words = '#board-message a[href="#settings-panel"]';
        const link = await at(page, words);
        if (link?.seen) await press(page, words, touch);
        else await page.evaluate(() => { document.querySelector("#settings-panel").open = true; document.querySelector("#ns-key").scrollIntoView({ block: "center" }); });
        await rest(page);
        const [field, focus, after] = [await at(page, "#ns-key"), await page.evaluate(() => document.activeElement.id), page.url()];
        const status = () => page.evaluate(() => { const el = document.querySelector("#assistant-status"); return [el.textContent, el.checkVisibility(), getComputedStyle(el, "::before").backgroundColor]; });
        const refused = await status();
        const second = await paste(RIGHT);
        const goesTo = await page.inputValue("#ns-router");
        const third = await paste(OTHER);
        const alsoTo = await page.inputValue("#ns-router");
        const fourth = await paste(RIGHT);
        await save();
        // The live run of the example goes on by itself once the page is loaded again; on a repair of one's own the visitor presses the step.
        if (!led) await page.locator('#board [data-step="1"]:visible').click({ timeout: 30_000 });
        const card = await page.locator(CARD).first().waitFor({ timeout: 30_000 }).then(() => true, () => false);
        const anew = await status();
        return [
          [`the line: ${line}`, line.startsWith("Your AI provider did not accept the key. It said: “User not found.” Check the key in AI model settings and press the step again, or see the example run.")],
          [`its words lead to the settings: ${JSON.stringify(link)}`, Boolean(link?.seen)],
          [`the field is in sight (${field?.top}–${field?.bottom} of ${height}) with the keyboard in it (${focus}), and the page's address is as it was`, Boolean(field?.seen) && focus === "ns-key" && after === address],
          [`over the field it says that the key was refused, in red, and not that it is still to be checked: ${refused}; with the next key saved: ${anew}`,
            refused.join() === "OpenRouter did not accept this key. Paste another one below.,true,rgb(163, 32, 28)" && /^(?:Key saved for OpenRouter\. It is checked when you press a step\.|Assistant ready: .+, on your OpenRouter key\.)$/.test(anew[0]) && anew[2] !== refused[2]],
          [`the first key pasted: ${first.value}`, first.value === WRONG],
          [`another one over it: ${second.value}`, second.value === RIGHT && goesTo === "https://openrouter.ai/api/v1"],
          [`and of another provider, which the address follows: ${third.value}, ${alsoTo}`, third.value === OTHER && alsoTo === "https://api.openai.com/v1" && fourth.value === RIGHT],
          [`with it the step goes on to its card (${[...new Set(used)].join(", ")})`, card && used.every((key) => [WRONG, RIGHT].includes(key)) && used.at(-1) === RIGHT],
        ];
      }, { site: "trial" });
    }
  }
  // The page that checks a receipt, by its name in the site's menu: with none to check, the sample and the field for one's own are in its first window, and
  // how the check works is under the form. Opened from a receipt it begins with the verdict, as before.
  for (const [width, height, device] of [[1280, 800, {}], [390, 844, phone], [390, 664, phone]]) {
    cases[`check-first-${width}x${height}`] = made(async (open) => {
      const { page } = await open(null, { own: false, width, height, device });
      await page.goto(`${MAIN}/verify/`);
      await page.waitForFunction(() => document.querySelector("#details").open, null, { timeout: 15_000 });
      await page.evaluate(() => document.fonts.ready);
      const look = () => page.evaluate(() => {
        const box = (selector) => { const { top, bottom } = document.querySelector(selector).getBoundingClientRect(); return [Math.round(top), Math.round(bottom)]; };
        return { sample: box("#sample"), field: box("#text"), check: box("#check"), how: box(".verify-how"), verdict: box("#verdict"), says: document.querySelector("#verdict").textContent, at: Math.round(scrollY), high: innerHeight,
          form: document.querySelector("#form-title")?.textContent, open: document.querySelector("#details").open, wide: document.documentElement.scrollWidth - innerWidth };
      });
      const first = await look();
      const whole = ([top, bottom]) => top >= 0 && bottom <= height;
      const place = await at(page, "#sample");
      if (place?.seen) await press(page, "#sample", width < 1000);
      else await page.click("#sample");
      await page.waitForFunction(() => document.querySelector("#verdict").textContent, null, { timeout: 15_000 });
      const sample = await look();
      const hash = `receipt=${Buffer.from(await page.inputValue("#text")).toString("base64url")}&hash=${await page.inputValue("#hash")}`;
      await page.goto("about:blank");
      await page.goto(`${MAIN}/verify/#${hash}`);
      await page.waitForFunction(() => document.querySelector("#verdict").textContent, null, { timeout: 15_000 });
      const linked = await look();
      return [
        [`with no receipt the sample (${first.sample}) and the field (${first.field}) are in the first ${height} px: “${first.form}”`, whole(first.sample) && whole(first.field) && first.at === 0 && first.wide <= 0 && first.form === "Load your receipt, or try the sample"],
        [`how the check works stands under the form (${first.check}, then ${first.how})`, first.how[0] > first.check[1]],
        [`the sample, by a press at its place: ${sample.says}`, Boolean(place?.seen) && sample.says === "The receipt checks out." && whole(sample.verdict)],
        [`opened from a receipt: ${linked.says.slice(0, 60)}, and the form is folded, to check another one`, /^The visit follows from this receipt/.test(linked.says) && whole(linked.verdict) && !linked.open && linked.form === "Check another receipt"],
      ];
    });
  }
  return cases;
}

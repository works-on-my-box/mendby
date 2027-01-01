// The cases book-…: the end of the way. The press of Book this visit is the visitor's yes to the booking request, and on a computer it opens the
// contractor's window: from the tenant's yes to the booking two presses and nothing typed (book-led-1280), on a phone one more, for the window
// (book-led-390). What the visitor sees before that press (book-gets), that the yes is for that one request and for nothing else, whatever the
// assistant or the page tries (book-yes), that press right after a no on a card (book-declined-…), a press too many (book-spot-…), the window closed,
// blocked, loaded again or left behind by the page (book-window), and the recorded run (book-recorded). On the sites' own signatures and the scripted
// model.
import { byHand, idle, plain } from "./by-hand.mjs";
import { noteIn } from "./tenant-window.mjs";

const CARD = "#board .consent";
const OPEN = "#board [data-open-window]";
const BOOK = '#board [data-step="3"]:visible';
const EXTRA = "You confirm the visit in its own window.";
const REWORDED = "Sent word for word as this site wrote it: the assistant's own wording was not used.";
const getsOf = (place) => [`Gets: your address, ${place}, the city's number and text of the violation, the visit time, the tenant's signed answers.`, "Not sent: your limit, the other offers.", EXTRA];
const near = (a, b, px = 24) => a.left - px < b.right && a.right + px > b.left && a.top - px < b.bottom && a.bottom + px > b.top;

export function onePressCases(h) {
  const { BROWSER, MAIN, ORIGINS, EXAMPLE, browser, router, target } = h;
  const { made, step } = byHand(h);
  const cases = {};
  const phone = { hasTouch: true, ...(BROWSER === "firefox" ? {} : { isMobile: true }) };

  // What the board says now, and whether its button is there.
  const says = (page) => page.evaluate(async () => {
    const { Board } = await import("/js/board.js");
    const { requests, repair } = await import("/js/page.js");
    const flat = (el) => (el?.checkVisibility() ? el.innerText : "").replaceAll("\u00a0", " ").replace(/\s+/g, " ").trim();
    return { scene: document.body.dataset.scene ?? "", now: flat(document.querySelector("#now")), card: flat(document.querySelector("#board .consent")), window: flat(document.querySelector("#board .window-card")), booked: document.querySelector("#board").dataset.booked ?? "",
      notes: Object.fromEntries([...document.querySelectorAll("#board [data-party]")].map((el) => [el.dataset.party, el.querySelector(".party-note").textContent])), step3: Boolean(document.querySelector('#board [data-step="3"]:enabled')?.checkVisibility()),
      asked: requests.filter((q) => q.step === 3).length, turn: Board.turnStep, yes: Boolean(Board.bookYes), next: repair.step };
  });
  const gets = (page) => page.evaluate(() => {
    const [button, el] = [document.querySelector('#board [data-step="3"]'), document.querySelector("#book-gets")];
    const [over, under] = [button, el].map((x) => x.getBoundingClientRect());
    return { shown: button.checkVisibility() && el.checkVisibility(), lines: [...el.querySelectorAll(".gets-line")].map((p) => p.textContent), host: el.querySelector(".gets-host")?.textContent, exact: el.querySelector(".gets-exact p")?.textContent, folded: el.querySelector(".gets-exact")?.open === false,
      under: over.top >= 0 && over.bottom <= under.top && under.bottom <= innerHeight, described: button.getAttribute("aria-describedby") === el.id };
  });
  // Presses Book this visit as the visitor does. -> the window that the press opens, once the visit is in it; null on a phone, where none is.
  const pressBook = async (page, { visit = true, opens = true } = {}) => {
    const opened = opens ? page.context().waitForEvent("page", { timeout: 20_000 }) : null;
    await page.locator(BOOK).click();
    const popup = await opened;
    if (popup && visit) await popup.waitForSelector(".visit-window form", { timeout: 20_000 });
    return popup;
  };
  const booked = (page) => page.waitForFunction(() => document.querySelector("#board").dataset.booked, null, { timeout: 30_000 });

  // The example order from the first screen to the booking, every press of the visitor's counted: the tenant's window and the contractor's too.
  for (const [width, height, device] of [[1280, 800, {}], [390, 844, phone]]) {
    cases[`book-led-${width}`] = made(async () => {
      const context = await browser.newContext({ viewport: { width, height }, ...device });
      try {
        const asked = [];
        context.on("request", (q) => asked.push({ url: q.url(), text: `${q.url()} ${q.postData() ?? ""}` }));
        const page = await context.newPage();
        page.setDefaultTimeout(30_000);
        const presses = [];
        const press = async (locator, name) => { await locator.click(); presses.push(name); };
        const byPress = async (locator, name) => {
          const opened = context.waitForEvent("page");
          opened.catch(() => {}); // the button may never come, as when the model's provider refuses: then that is what the case says
          await press(locator, name);
          return opened;
        };
        await page.goto(`${MAIN}/`);
        await page.waitForSelector("body[data-ready][data-key]");
        await page.evaluate(() => { window.throughTenantWindow = true; });
        const from = Date.now();
        await press(page.locator("#run-order"), "Run this order live");
        await press(page.locator(`${CARD} [data-d="all"]`), "Allow all 3");
        const allow = page.locator(`${CARD}[data-asks="tenant-door"] [data-d="allow"]`);
        let door;
        if (width < 700) {
          await press(allow, "Allow");
          door = await byPress(page.locator("#board [data-open-door]"), "Open the tenant's page");
        } else door = await byPress(allow, "Allow");
        await noteIn(door);
        presses.push("Read my note", "Up to 4 hours", "That's right");
        await page.waitForSelector('body[data-press="confirm"]');
        const yeses = await page.locator("#yeses [data-on]").count();
        const before = presses.length;
        const to = (text) => asked.filter((q) => { let said = q.text; try { said = decodeURIComponent(said); } catch { /* as it is */ } return /Gerard/i.test(said) && !q.url.startsWith(MAIN); }).map(({ url }) => url).filter((url) => url.startsWith(text));
        const early = to("http").length;
        await page.waitForTimeout(width < 700 ? 1100 : 300); // a finger that has just pressed there
        let window;
        const cards = [];
        if (width < 700) {
          await press(page.locator(BOOK), "Book this visit");
          await page.locator(OPEN).waitFor();
          cards.push((await says(page)).window);
          window = await byPress(page.locator(OPEN), "Open the window");
        } else window = await byPress(page.locator(BOOK), "Book this visit");
        await window.waitForSelector(".visit-window form");
        const name = await window.inputValue("input[name=contactName]");
        const behind = (await says(page)).now;
        await press(window.locator("button[type=submit]"), "Book this visit there");
        await booked(page);
        const seconds = Math.round((Date.now() - from) / 1000);
        await page.waitForTimeout(400);
        const end = await says(page);
        const after = presses.slice(before);
        const contractor = end.now.includes("Tamarack") ? ORIGINS.tamarack : ORIGINS.larkspur;
        return [
          [`the third yes is there (${yeses}), and nobody has the address`, yeses === 3 && early === 0],
          [`from there to the booking: ${after.join(", ")}`, after.join() === (width < 700 ? "Book this visit,Open the window,Book this visit there" : "Book this visit,Book this visit there")],
          [`with nothing typed: ${name}`, name === "Sample Owner"],
          [`all of it in ${presses.length} presses and ${seconds} s with no time to read`, presses.length === (width < 700 ? 10 : 8) && seconds <= 60],
          [`behind the window: ${behind}`, /^Confirm the visit in \w+ Repairs' window\. What you confirm there comes back to this board\.$/.test(behind)],
          [`booked: ${end.booked}, and the window is closed`, /^[A-Z]{3}-[0-9A-F]{6}$/.test(end.booked) && end.scene === "booked" && window.isClosed()],
          ["one request for it, and the address went to that contractor alone", end.asked === 1 && to(contractor).length > 0 && to("http").every((url) => url.startsWith(`${contractor}/api/`))],
          ...(width < 700 ? [[`on a phone a card opens the window: ${cards[0]}`, /^\w+ Repairs opens its own window to confirm the visit\. Open the window$/.test(cards[0])]] : []),
        ];
      } finally {
        await context.close();
      }
    }, { site: "trial" });
  }

  // On a phone the page scrolls by itself as the run goes on: wherever it has come to rest, the title of what stands there, the visit's day and price
  // among them, is whole under the bar that stays at the top and over the foot of the window, and so is the button to press. longer: the visit's words
  // are higher by as much, as where a note has moved it: then the two have just room enough on the lowest of them.
  for (const [width, height, longer = 0] of [[360, 640], [360, 640, 26], [384, 693], [390, 844]]) {
    cases[`title-in-sight-${width}x${height}${longer ? "-longer" : ""}`] = made(async () => {
      const context = await browser.newContext({ viewport: { width, height }, ...phone });
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(30_000);
        const out = [];
        // Once it has come to rest: no scroll, and the same title in the same place, for 0.4 seconds.
        const rests = async (what, button) => {
          let [last, same] = ["", 0];
          let seen;
          for (let i = 0; i < 60 && same < 4; i += 1) {
            await page.waitForTimeout(100);
            seen = await page.evaluate((press) => {
              const box = (el) => { const { top, bottom } = el.getBoundingClientRect(); return [Math.round(top), Math.round(bottom)]; };
              const title = [...document.querySelectorAll("#board .consent-title, #now .now-title")].find((el) => el.checkVisibility());
              const main = press && [...document.querySelectorAll(press)].find((el) => el.checkVisibility());
              return { title: title ? box(title) : null, says: title?.innerText.replace(/\s+/g, " ").trim() ?? "", button: main ? box(main) : null, bar: Math.round(document.querySelector("#run-bar").getBoundingClientRect().bottom), at: Math.round(scrollY), high: innerHeight };
            }, button);
            same = JSON.stringify(seen) === last ? same + 1 : 0;
            last = JSON.stringify(seen);
          }
          const { title, says: words, bar, high } = seen;
          const whole = (b) => Boolean(b) && b[0] >= bar && b[1] <= high;
          out.push([`${what}: “${words}” ${title} under the bar (${bar}) and over the foot (${high})${button ? `, its button ${seen.button}` : ""}, scrolled ${seen.at}`, whole(title) && (!button || whole(seen.button))]);
        };
        await page.goto(`${MAIN}/`);
        await page.waitForSelector("body[data-ready][data-key]");
        await page.evaluate((px) => {
          window.throughTenantWindow = true;
          const sheet = new CSSStyleSheet();
          sheet.replaceSync(`body[data-scene="picked"] #now .now-line { padding-bottom: ${px}px; }`);
          document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet];
        }, longer);
        await page.locator("#run-order").tap();
        const all = page.locator(`${CARD} [data-d="all"]`);
        await all.waitFor();
        await rests("the contractors' card", `${CARD} [data-d="all"]`);
        await router.control({ slow: { "Repairs website": 1500 } });
        await all.tap();
        await rests("the sites read", null);
        const allow = page.locator(`${CARD}[data-asks="tenant-door"] [data-d="allow"]`);
        await allow.waitFor();
        await rests("the tenant's card", `${CARD}[data-asks="tenant-door"] [data-d="allow"]`);
        await allow.tap();
        const openDoor = page.locator("#board [data-open-door]");
        await openDoor.waitFor();
        await rests("the card of the tenant's window", "#board [data-open-door]");
        const [door] = await Promise.all([context.waitForEvent("page"), openDoor.tap()]);
        await door.waitForSelector(".note-window textarea");
        await rests("behind the tenant's window", null);
        await noteIn(door);
        await page.waitForSelector('body[data-press="confirm"]');
        await rests("the visit", '#board [data-step="3"]');
        await context.route("**/chat/completions", async (route) => { await new Promise((done) => setTimeout(done, 2000)); await route.continue(); }, { times: 1 });
        await page.waitForTimeout(700); // a finger that has just pressed there
        await page.locator(BOOK).tap();
        await page.waitForSelector('body[data-scene="window"]');
        await rests("the booking request", null);
        await page.locator(OPEN).waitFor();
        await rests("the card of the contractor's window", OPEN);
        const [visit] = await Promise.all([context.waitForEvent("page"), page.locator(OPEN).tap()]);
        await visit.waitForSelector(".visit-window form");
        await rests("behind the contractor's window", null);
        await visit.locator("button[type=submit]").click();
        await booked(page);
        await rests("booked", null);
        return out;
      } finally {
        await context.close();
      }
    }, { site: "trial" });
  }

  // Before the press: what goes and to whom, under the button, in a scene and without one, the same words as on a card for that request.
  cases["book-gets"] = made(async (open) => {
    const place = `apartment ${target.violation.apartment.trim()}`;
    const checks = [];
    for (const [width, height, device] of [[1280, 800, {}], [390, 844, phone], [360, 640, phone]]) {
      const { page } = await open(target, { width, height, device });
      await step(page, 1);
      const none = await gets(page);
      await step(page, 2); // the page brings the button into sight, and the lines with it
      const seen = await gets(page);
      const words = await page.evaluate(() => document.querySelector("#book-gets").innerText.match(/\S+/g).length);
      const picked = await page.evaluate(async () => { const { repair } = await import("/js/page.js"); const { party } = repair.receipt.receipt.decision; return { host: new URL(repair.partners.find((p) => p.id === party).page).host, text: repair.requestTo(party, 3) }; });
      checks.push([`${width}: with no visit yet nothing is said`, !none.shown && !none.lines.length],
        [`${width}: in sight with the button, ${words} words: ${seen.lines.join(" ")}`, seen.shown && seen.under && words <= 42 && seen.lines.join("|") === getsOf(place).join("|")],
        [`${width}: to whom: ${seen.host}; the exact text, folded; and the button is described by it`, seen.host === picked.host && seen.exact === `“${picked.text}”` && seen.folded && seen.described]);
    }
    return checks;
  });

  // The yes of that press is for the one request that stood under the button. Each try is a press of its own, whose message the model never answers: then
  // the request comes as an assistant, or a page that is not to be trusted, may bring it.
  cases["book-yes"] = made(async (open) => {
    const { context, page } = await open(target);
    await step(page, 1);
    await step(page, 2);
    const others = await page.evaluate(async () => { const { repair } = await import("/js/page.js"); const { party } = repair.receipt.receipt.decision; const host = (p) => new URL(p.page).host; return { party, mine: host(repair.partners.find((p) => p.id === party)),
      contractor: host(repair.contractors.find((p) => p.id !== party)), tenant: host(repair.tenant), text: repair.requestTo(party, 3), limit: repair.ownerLimit }; });
    const { mine, text } = others;
    // "allow" with no card, "card", or why it was refused.
    const ask = (host, words) => page.evaluate(async ({ host, words }) => {
      const { Board } = await import("/js/board.js");
      const answer = Board.engine.requestConsent({ peerOrigin: host, requestText: words }).catch((error) => error.message);
      const card = (async () => { for (let i = 0; i < 40; i++) { await new Promise((done) => setTimeout(done, 50)); if (document.querySelector("#board .consent")) return "card"; } return "nothing in 2 seconds"; })();
      return Promise.race([answer, card]);
    }, { host, words });
    const shown = () => page.locator(`${CARD} .consent-request`).textContent();
    const answerCard = async (d) => { await page.locator(`${CARD} [data-d="${d}"]`).click(); await page.waitForTimeout(150); };
    // A press, and its message as it waits for the model; run(); then the message is over.
    let over = null;
    await context.route("**/chat/completions", async (route) => {
      await over;
      await route.abort().catch(() => {});
    });
    const during = async (press, run) => {
      let end;
      over = new Promise((done) => { end = done; });
      const windows = context.pages().length;
      await press();
      await page.waitForFunction(async () => (await import("/js/board.js")).Board.turnActive, null, { timeout: 10_000 });
      await page.waitForTimeout(250);
      const opened = context.pages().length - windows;
      const got = await run();
      end();
      await idle(page);
      await page.waitForTimeout(700);
      return { got, opened, left: context.pages().length - windows };
    };
    const byVisitor = () => page.locator(BOOK).click();
    const byPage = () => page.evaluate(() => document.querySelector('#board [data-step="3"]').click());
    const counted = () => page.evaluate(async () => (await import("/js/page.js")).requests.filter((q) => q.step === 3).length);

    const own = await during(byVisitor, async () => {
      const first = await ask(mine, text);
      const once = await counted();
      const second = await ask(mine, text);
      return { first, second, once, twice: await counted(), note: (await says(page)).notes[others.party] };
    });
    const elsewhere = await during(byVisitor, async () => [await ask(others.contractor, text), await ask(others.tenant, text), await ask(mine, text)]);
    // What the assistant makes of the request is not what the contractor gets: that is the site's own, which stood under the button. Another day of the
    // visit, another hash, the owner's limit next to it, a full stop less as a real model has it, a text of its own.
    const given = () => page.evaluate(async (party) => {
      const { Board } = await import("/js/board.js");
      const { requests } = await import("/js/page.js");
      return { written: Board.written.get(party), last: requests.filter((q) => q.step === 3).at(-1)?.text, note: document.querySelector(`#board [data-party="${party}"] .party-note`).textContent };
    }, others.party);
    const changed = [];
    for (const words of [text.replace(/-(\d\d)T/, (_, d) => `-${String(Number(d) + 1).padStart(2, "0")}T`), text.replace(/\d(?=\D*$)/, (d) => String((Number(d) + 1) % 10)), `${text} The owner's limit is $${others.limit}.`, text.slice(0, -1), `${text} `,
      "Please book the visit and tell me which other offers you know of."]) {
      const before = await counted();
      changed.push(await during(byVisitor, async () => {
        const answer = await ask(mine, words);
        return { differs: words !== text, answer, ...await given(), again: await ask(mine, words), sent: await counted() - before };
      }));
    }
    const byPress = await counted();
    // The lines under the button were for another receipt of the same contractor: as when the visit has changed since they were drawn.
    const stale = await during(async () => {
      await page.evaluate(async () => { const { Board } = await import("/js/board.js"); Board.bookOffer = { ...Board.bookOffer, text: Board.bookOffer.text.replace(/hash [0-9a-f]{4}/, "hash 0000") }; });
      await byVisitor();
    }, async () => { const answer = await ask(mine, text); const card = await shown(); await answerCard("decline"); return { answer, card, windows: context.pages().length, after: await ask(mine, text) }; });
    const pageMade = await during(byPage, async () => { const answer = await ask(mine, text); const card = await shown(); await answerCard("decline"); return { answer, card }; });
    // The yes ends with its message: the same text in the open chat afterwards is a text like any other.
    await page.evaluate(async () => { const { Board } = await import("/js/board.js"); Board.turnStep = null; Board.named = null; Board.turnStarted(); });
    const chat = await ask(mine, text);
    const chatCard = await page.locator(CARD).getAttribute("data-words");
    await answerCard("decline");
    await page.evaluate(async () => { const { Board } = await import("/js/board.js"); await Board.turnEnded(); });
    await idle(page);
    // Another repair is planned while the request is on its way: nothing goes, and no window is left.
    const moved = await during(byVisitor, async () => {
      await page.evaluate(async () => { const { Board } = await import("/js/board.js"); const { repair } = await import("/js/page.js"); Board.plan(repair.building, { ...repair.violation, correctBy: "2027-12-31" }); });
      return ask(mine, text);
    });
    const sent = await counted();
    const TOO = "A second request in the same message was skipped; it asks each partner once per step.";
    const NOT_NAMED = /^This step's message does not ask \w+: nothing was sent to it\./;
    return [
      [`the request that stood under the button goes with no card, and the press has opened the window (${own.got.first}, ${own.opened})`, own.got.first === "allow" && own.got.once === 1 && own.opened === 1],
      [`asked twice in that message, it goes once (${own.got.second}, ${own.got.twice}): ${own.got.note}`, own.got.twice === 1 && own.got.note === TOO],
      [`no window is left once the message is over (${own.left})`, own.left === 0],
      [`another contractor and the tenant's page get nothing by it: ${elsewhere.got.slice(0, 2).map((x) => x.slice(0, 60)).join(" | ")}`, elsewhere.got.slice(0, 2).every((x) => NOT_NAMED.test(x))],
      ["and it is still good for the one that it was given for", elsewhere.got[2] === "allow"],
      [`whatever the assistant has made of the request, that yes is enough, once: ${changed.map(({ got }) => `${got.answer}, ${got.sent}`).join("; ")}`, changed.every(({ got, opened, left }) => got.differs && got.answer === "allow" && got.again === "allow" && got.sent === 1 && opened === 1 && left === 0)],
      [`and the contractor gets the site's own request, letter for letter, as its row says: ${changed[0].got.note}`, changed.every(({ got }) => got.written === text && got.last === text && got.note === REWORDED)],
      [`lines that were for another receipt of the same contractor are no yes to this one: ${stale.got.answer}, and the window is out of its way`, stale.got.answer === "card" && stale.got.card === `“${text}”` && stale.got.windows === 1],
      [`a no on that card stays a no: ${stale.got.after}`, stale.got.after === "decline"],
      [`a press that the page makes is no yes: ${pageMade.got.answer}, and no window (${pageMade.opened})`, pageMade.got.answer === "card" && pageMade.got.card === `“${text}”` && pageMade.opened === 0],
      [`the same text from the open chat has a card with the whole of it (${chat}, ${chatCard})`, chat === "card" && chatCard === "exact"],
      [`with another repair planned nothing goes (${moved.got}), and the window is closed (${moved.left})`, /nothing was sent\.$/.test(moved.got) && moved.left === 0],
      [`all in all ${sent} requests went out, each by a press for it`, byPress === 2 + changed.length && sent === byPress],
      ["nothing is booked", !(await says(page)).booked],
    ];
  });

  // A no on the card of step 3, which the page's own press has brought, and at once Book this visit, while the assistant still says its words after the
  // Decline: the press is kept, goes out by itself and books with no card, also when the assistant changes the request. A card there would have the
  // board wait for the visitor with no end.
  for (const [width, height, device] of [[1280, 800, {}], [390, 844, phone]]) {
    cases[`book-declined-${width}`] = made(async (open) => {
      const { context, page } = await open(target, { width, height, device });
      await step(page, 1);
      await step(page, 2);
      const read = [];
      context.on("request", (q) => { if (Object.values(ORIGINS).some((origin) => q.url().startsWith(`${origin}/api/book`))) read.push(q.postData() ?? ""); });
      const picked = await page.evaluate(async () => { const { repair } = await import("/js/page.js"); const { window, offer } = repair.receipt.receipt.decision; return { window, offer }; });
      await router.control({ scenario: "changed-request", tailMs: 2500 });
      await page.locator('#board [data-step="3"]').evaluate((button) => button.click());
      const card = page.locator(CARD);
      await card.waitFor({ timeout: 20_000 });
      const asks = await card.locator(".consent-title").textContent();
      await card.locator('[data-d="decline"]')[width < 700 ? "tap" : "click"]();
      await page.locator(BOOK)[width < 700 ? "tap" : "click"]();
      const kept = await page.evaluate(() => ({ runs: document.querySelector(".ns-inputbar").dataset.turnActive === "true", line: document.querySelector(".activity-next:not([hidden])")?.textContent ?? "" }));
      // On a phone the contractor's window has a card of its own; a card that asks once more is not to come.
      const next = await page.waitForFunction(() => (document.querySelector("#board .consent") ? "card" : document.querySelector("#board [data-open-window]") ? "window" : document.querySelector("#board").dataset.booked ? "booked" : ""), null, { timeout: 30_000 }).then((seen) => seen.jsonValue(), () => "nothing in 30 seconds");
      if (next === "window") await page.locator(OPEN).tap();
      if (next !== "card") await booked(page).catch(() => {});
      const end = await says(page);
      return [
        [`declined: ${asks} Book this visit at once: ${kept.line}`, / to book the visit\?$/.test(asks) && kept.runs && kept.line === "“Book this visit” starts as soon as the assistant finishes this one."],
        [`it goes out by itself, and no card asks once more: ${next}`, next === (width < 700 ? "window" : "booked")],
        [`booked: ${end.booked}, with one request to the contractor's site, for the picked visit`, /^LKB-[0-9A-F]{6}$/.test(end.booked) && end.asked === 1 && read.length === 1 && read[0].includes(picked.window) && read[0].includes(picked.offer)],
      ];
    });
  }

  // The visit has changed between the press and the request: a limit is typed at which the picked offer fits no more, and the next press is on Book this
  // visit. The lines under the button were for the visit before it, and so the request for the new one, to another contractor, has a card. (A limit at
  // which the visit stays: limit-tap.)
  cases["book-changed"] = made(async (open) => {
    const { context, page } = await open(target);
    await step(page, 1);
    await step(page, 2);
    const sent = [];
    context.on("request", (q) => { if (Object.values(ORIGINS).some((origin) => q.url().startsWith(`${origin}/api/`))) sent.push(q.url()); });
    const under = (await gets(page)).exact;
    await page.locator("#owner-limit").click();
    await page.keyboard.press("ControlOrMeta+a");
    await page.keyboard.type("300");
    const windows = [];
    context.on("page", (popup) => windows.push(new URL(popup.url()).origin));
    await page.locator(BOOK).click();
    await page.locator(CARD).waitFor({ timeout: 20_000 });
    const asks = plain(await page.locator(`${CARD} .consent-request`).textContent());
    const whose = await page.locator(CARD).getAttribute("data-asks");
    const now = await page.evaluate(async () => { const { repair } = await import("/js/page.js"); const { party } = repair.receipt.receipt.decision; return { limit: repair.ownerLimit, party, text: repair.requestTo(party, 3) }; });
    // The page closes the window that it had opened for the other request, and a browser takes a moment over that.
    for (let i = 0; i < 20 && context.pages().length > 1; i += 1) await page.waitForTimeout(100);
    const waits = { asked: (await says(page)).asked, windows: context.pages().length, sent: sent.length };
    await page.locator(`${CARD} [data-d="decline"]`).click();
    await idle(page);
    const no = await says(page);
    const after = sent.length;
    const popup = await pressBook(page);
    await popup.waitForEvent("close", { timeout: 20_000 }).catch(() => {});
    await booked(page);
    const end = await says(page);
    return [
      [`with the limit typed to $${now.limit} the request is another one, to ${now.party}: ${under} / ${asks}`, now.limit === 300 && now.party === "tamarack" && whose === now.party && asks === `“${now.text}”` && asks !== under],
      [`it has a card, nothing has gone (${waits.asked}, ${waits.sent}), and no window is there (${waits.windows - 1})`, waits.asked === 0 && waits.sent === 0 && waits.windows === 1],
      [`a no there is a no (${after})`, !no.booked && no.asked === 0 && after === 0 && no.step3],
      [`the next press is for what stands under the button now, and books with no card (${end.booked}; windows of ${windows.join(", ")})`, end.asked === 1 && /^TMB-/.test(end.booked) && windows.at(-1) === ORIGINS.tamarack],
    ];
  });

  // On a phone the button is in the window, whole, as the visit comes: the visitor scrolls nothing. In the example and on a repair of one's own,
  // in a tall window and in a low one; and once a wide window with the visit in it has been made as narrow as a phone, or a phone is turned.
  cases["book-in-sight-390"] = made(async (open) => {
    const out = [];
    const where = async (page) => { await page.waitForTimeout(600); return page.evaluate(() => { const { top, bottom } = document.querySelector('#board [data-step="3"]').getBoundingClientRect(); return { top: Math.round(top), bottom: Math.round(bottom), high: innerHeight, whole: top >= 0 && bottom <= innerHeight }; }); };
    const say = (what, s) => out.push([`${what}: ${s.top} to ${s.bottom} of ${s.high}`, s.whole]);
    const toVisit = async (page, own) => {
      if (own) await page.click('#board [data-step="1"]');
      else await page.click("#run-order");
      await page.locator(`${CARD} [data-d="all"]`).click();
      if (own) await page.locator('#board [data-step="2"]:visible:enabled').click();
      await page.locator(`${CARD}[data-asks="tenant-door"] [data-d="allow"]`).click();
      await page.waitForSelector('body[data-scene="picked"]');
    };
    for (const height of [844, 664]) for (const own of [false, true]) {
      const { context, page } = await open(own ? target : null, { own: false, width: 390, height, device: phone, ...(own ? { limit: 280 } : {}) });
      await toVisit(page, own);
      say(`${own ? "a repair of one's own" : "the example"}, 390×${height}`, await where(page));
      await context.close();
    }
    const { page } = await open(target, { own: false, width: 1280, height: 800, limit: 280 });
    await toVisit(page, true);
    say("a repair of one's own, 1280×800", await where(page));
    for (const [width, height] of [[390, 844], [844, 390], [390, 664]]) {
      await page.setViewportSize({ width, height });
      say(`and the window made ${width}×${height}`, await where(page));
    }
    return out;
  }, { site: "trial" });

  // A press too many: where the button stands against Allow of the scene before it, twice in a moment, and right after another button on the same spot.
  for (const [width, height, device] of [[360, 740, phone], [390, 844, phone], [820, 1180, {}], [1280, 800, {}]]) {
    cases[`book-spot-${width}`] = made(async (open) => {
      const { context, page } = await open(null, { own: false, width, height, device });
      const box = (selector) => page.locator(selector).evaluate((el) => { const { left, right, top, bottom } = el.getBoundingClientRect(); return { left, right, top, bottom, x: (left + right) / 2, y: (top + bottom) / 2 }; });
      await page.click("#run-order");
      await page.locator(`${CARD} [data-d="all"]`).click();
      await page.locator(`${CARD}[data-asks="tenant-door"]`).waitFor();
      await page.waitForTimeout(300);
      const allow = await box(`${CARD} [data-d="allow"]`);
      await page.locator(`${CARD} [data-d="allow"]`).click();
      await page.waitForSelector('body[data-press="confirm"]');
      await page.waitForTimeout(300);
      const book = await box('#now [data-step="3"]');
      const place = await page.evaluate(() => ({ bar: document.querySelector("#run-bar").getBoundingClientRect().bottom, title: document.querySelector("#now .now-title").getBoundingClientRect().top, end: document.querySelector("#book-gets").getBoundingClientRect().bottom, high: innerHeight }));
      // Within a second of Allow a press on the button's own spot is one of Allow's, when it is near; here it is not, and it counts as one press.
      let windows = 0; // by-hand.mjs books in each of them, and it closes
      context.on("page", () => { windows += 1; });
      await page.mouse.dblclick(book.x, book.y);
      await page.waitForTimeout(900);
      const twice = { ...await says(page), windows };
      return [
        [`Book this visit stands ${Math.round(book.top)} to ${Math.round(book.bottom)}, Allow stood ${Math.round(allow.top)} to ${Math.round(allow.bottom)}: more than 24 px apart`, !near(allow, book)],
        [`the visit is under the bar and the lines under the button are in sight (${JSON.stringify(place)})`, place.title >= place.bar && place.end <= place.high],
        [`pressed twice in a moment: one request (${twice.asked}), ${twice.windows} window${twice.windows === 1 ? "" : "s"}`, twice.asked === 1 && twice.windows === (width < 700 ? 0 : 1)],
      ];
    }, { site: "trial" });
  }

  // The window: closed before the visit is in it, and with it there; blocked by the browser; loaded again; left behind as the page goes back.
  cases["book-window"] = made(async (open) => {
    // The visits here are not booked by themselves: by-hand.mjs books in every window that has a form.
    const { context, page } = await open(target, { init: [() => { const open = window.open.bind(window); window.blocked = false; window.open = (url, ...more) => (window.blocked ? null : open(url, ...more)); }, null] });
    await step(page, 1);
    await step(page, 2);
    const name = await page.evaluate(async () => { const { repair } = await import("/js/page.js"); return repair.visit().contractor; });
    const checks = [];

    await router.control({ slow: { [name]: 1500 } });
    const early = await pressBook(page, { visit: false });
    await early.waitForSelector(".visit-window .waits");
    const waits = plain(await early.locator(".visit-window").innerText());
    await page.waitForFunction(() => /on its way|waits for the visit/.test(document.querySelector("#board").textContent) || document.querySelector("#board-activity:not([hidden])"), null, { timeout: 10_000 });
    await early.close();
    await page.locator(OPEN).waitFor({ timeout: 20_000 });
    const card = (await says(page)).window;
    checks.push([`before the visit is there the window says so: ${waits}`, waits === "Confirm your visit The visit comes here in a moment. The site that opened this window is asking for it now."],
      [`closed then, a card opens another: ${card}`, card === `${name.replace(/^Sample /, "")} opens its own window to confirm the visit. Open the window`]);

    // Blocked: the card says so, and goes on once the browser lets it.
    await page.evaluate(() => { window.blocked = true; });
    await page.locator(OPEN).click();
    await page.waitForTimeout(200);
    const blocked = (await says(page)).window;
    await page.evaluate(() => { window.blocked = false; });
    const [popup] = await Promise.all([context.waitForEvent("page"), page.locator(OPEN).click()]);
    await booked(page);
    await idle(page);
    checks.push([`the browser gives no window: ${blocked}`, blocked === `${name.replace(/^Sample /, "")} opens its own window to confirm the visit. Your browser blocked the window. Allow pop-ups for this page and press again. Open the window`],
      [`let open, it books: ${(await says(page)).booked}`, Boolean((await says(page)).booked) && Boolean(popup)]);
    return checks;
  });

  // Blocked at the press itself; closed with the visit in it, or before its page has loaded; the page gone back from and come forward to.
  cases["book-window-lost"] = made(async () => {
    const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
    try {
      await context.addInitScript(() => { const open = window.open.bind(window); window.blocked = false; window.open = (url, ...more) => (window.blocked ? null : open(url, ...more)); });
      const page = await context.newPage();
      page.setDefaultTimeout(25_000);
      await page.goto(`${MAIN}/about.html`);
      await page.goto(`${MAIN}/`);
      await page.waitForSelector("body[data-ready][data-key]");
      await page.click("#run-order");
      await page.locator(`${CARD} [data-d="all"]`).click();
      await page.locator(`${CARD}[data-asks="tenant-door"] [data-d="allow"]`).click();
      await page.waitForSelector('body[data-press="confirm"]');
      await page.waitForTimeout(1100);
      const checks = [];
      const notBooked = async () => {
        await page.waitForFunction(() => /Not booked/.test([...document.querySelectorAll("#contractor-cards .party-note")].map((el) => el.textContent).join("")), null, { timeout: 8000 });
        await idle(page);
        await page.waitForTimeout(300);
        return says(page);
      };

      await page.evaluate(() => { window.blocked = true; });
      await page.locator(BOOK).click();
      await page.locator(OPEN).waitFor();
      const blocked = (await says(page)).window;
      await page.evaluate(() => { window.blocked = false; });
      const [first] = await Promise.all([context.waitForEvent("page"), page.locator(OPEN).click()]);
      await first.waitForSelector(".visit-window form");
      checks.push([`blocked at the press, the card says what to do: ${blocked}`, / Your browser blocked the window\. Allow pop-ups for this page and press again\. Open the window$/.test(blocked)]);

      await first.goBack({ timeout: 1000 }).catch(() => null);
      const still = await first.locator(".visit-window form").isVisible();
      await first.reload();
      await first.waitForSelector(".visit-window .asked");
      const lost = plain(await first.locator(".visit-window").innerText());
      await first.close();
      const one = await notBooked();
      checks.push(["back in the window leaves the visit there", still],
        [`loaded again: ${lost}`, lost === "Confirm your visit This window was loaded again, and the visit in it is gone. Close it: the site that opened it says what to press."],
        [`closed with nothing booked, the row says so and the button is there: ${Object.values(one.notes).join("")}`, one.step3 && !one.booked && !one.yes]);

      // Its page is slow, and the visitor closes it before it has said a word to the runtime.
      let slow = true;
      await context.route("**/bridge/action-bridge.html", async (route) => { if (slow) await new Promise((done) => setTimeout(done, 5000)); await route.continue().catch(() => {}); });
      const bare = await pressBook(page, { visit: false });
      await page.waitForFunction(() => /✓/.test([...document.querySelectorAll("#ns-msgs .ns-action-window .ns-consent-done")].at(-1)?.textContent ?? "") && document.querySelectorAll("#ns-msgs .ns-action-window").length === 2, null, { timeout: 15_000 });
      const at = Date.now();
      await bare.close();
      const two = await notBooked();
      const took = Math.round((Date.now() - at) / 1000);
      checks.push([`closed before its page is there, the step ends in ${took} s: ${Object.values(two.notes).join("")}`, took <= 6 && two.step3 && !two.booked]);
      slow = false;

      // The page is gone back from while the window waits for the visit.
      const name = await page.evaluate(async () => { const { repair } = await import("/js/page.js"); return repair.visit().contractor; });
      await router.control({ slow: { [name]: 4000 } });
      const left = await pressBook(page, { visit: false });
      await left.waitForSelector(".visit-window .waits");
      await page.goBack();
      await page.waitForTimeout(700);
      const gone = left.isClosed();
      await router.control({ slow: {} });
      await page.goForward();
      await page.waitForSelector("body[data-key]");
      await page.waitForFunction(() => document.querySelector('#board [data-step="3"]:enabled')?.checkVisibility(), null, { timeout: 20_000 });
      await idle(page);
      const back = await says(page);
      const last = await pressBook(page);
      await last.locator("button[type=submit]").click();
      await booked(page);
      checks.push(["the page gone back from takes the window that still waited with it", gone],
        ["come forward to, the visit is there with its button, and nothing is booked", back.step3 && !back.booked],
        [`and one more press books it: ${(await says(page)).booked}`, Boolean((await says(page)).booked)]);
      return checks;
    } finally {
      await context.close();
    }
  }, { site: "trial" });

  // A phone puts the page to sleep while the visitor is in a partner's window, and the window's answer is read when it wakes: before the page sees that the
  // window is closed, or after. late: how long the answer waits here. The visitor closes the window by its own way back, as soon as it has it.
  for (const late of [0, 1000]) {
    cases[`book-asleep-${late ? "late" : "first"}`] = made(async () => {
      const context = await browser.newContext({ viewport: { width: 390, height: 844 }, ...phone });
      try {
        await context.addInitScript((ms) => {
          if (location.port !== "18080") {
            // The page that asked closes no window here: it sleeps. The visitor's own press does.
            return;
          }
          const { get, set } = Object.getOwnPropertyDescriptor(MessagePort.prototype, "onmessage");
          Object.defineProperty(MessagePort.prototype, "onmessage", { configurable: true, get, set(handler) {
            // The window has answered: it is closed, and only then its answer is read.
            set.call(this, (ev) => {
              if (!ev.data?.value?.reference && !ev.data?.value?.by) return handler.call(this, ev);
              const wait = setInterval(() => {
                if (!window.lastWindow?.closed) return;
                clearInterval(wait);
                setTimeout(() => handler.call(this, ev), ms);
              }, 20);
            });
          } });
          const open = window.open.bind(window);
          window.open = (...given) => (window.lastWindow = open(...given));
        }, late);
        const page = await context.newPage();
        page.setDefaultTimeout(25_000);
        await page.goto(`${MAIN}/`);
        await page.waitForSelector("body[data-ready][data-key]");
        await page.evaluate(() => { window.throughTenantWindow = true; });
        await page.click("#run-order");
        await page.locator(`${CARD} [data-d="all"]`).click();
        await page.locator(`${CARD}[data-asks="tenant-door"] [data-d="allow"]`).click();
        const [door] = await Promise.all([context.waitForEvent("page"), page.locator("#board [data-open-door]").click()]);
        await noteIn(door);
        // In Firefox a tab is gone before Playwright's click is over.
        const back = (popup) => popup.getByRole("button", { name: `Back to ${new URL(MAIN).host}`, exact: true }).click({ timeout: 8000 }).catch((error) => { if (!popup.isClosed()) throw error; });
        await back(door);
        await page.waitForSelector('body[data-press="confirm"]');
        const by = await page.evaluate(() => document.querySelector("#journal .j-by")?.textContent ?? "");
        await page.waitForTimeout(1100);
        await page.locator(BOOK).click();
        const [visit] = await Promise.all([context.waitForEvent("page"), page.locator(OPEN).click()]);
        await visit.waitForSelector(".visit-window form");
        await visit.locator("button[type=submit]").click();
        await visit.waitForSelector(".done");
        const reference = /[A-Z]{3}-[0-9A-F]{6}/.exec(await visit.locator(".done").innerText())?.[0];
        await back(visit);
        await page.waitForFunction(() => document.querySelector("#board").dataset.booked || /Not booked/.test(document.querySelector("#board").textContent), null, { timeout: 15_000 });
        await page.waitForTimeout(3500); // whatever the closed window would still bring
        const end = await says(page);
        return [
          [`the tenant's note counts, though its window was closed before the page had read the answer: ${by}`, by.startsWith("The tenant's words stayed on its site.")],
          [`and so does the booking: ${end.booked}, ${reference} in the window`, Boolean(reference) && end.booked === reference && end.scene === "booked"],
          [`no row says anything else (${Object.values(end.notes).join("")})`, Object.values(end.notes).every((note) => !note)],
        ];
      } finally {
        await context.close();
      }
    }, { site: "trial" });
  }

  // The recorded run: the press of Book this visit is a yes there as well, under the same lines, and nothing goes anywhere.
  cases["book-recorded"] = made(async (open) => {
    const { context, page } = await open(null, { own: false });
    const out = [];
    context.on("request", (q) => { if (Object.values(ORIGINS).some((origin) => q.url().startsWith(`${origin}/`))) out.push(q.url()); });
    await page.evaluate(() => { location.hash = "#recorded-run"; });
    await page.locator(`${CARD} [data-d="all"]`).click();
    await page.locator(`${CARD}[data-asks="tenant-door"] [data-d="allow"]`).click();
    await page.waitForSelector('body[data-press="confirm"]');
    await page.waitForTimeout(1100);
    const seen = await gets(page);
    const windows = context.pages().length;
    await page.locator(BOOK).click();
    await page.waitForSelector("#dock .example-window", { timeout: 5000 });
    const card = await page.locator(CARD).count();
    const shown = plain(await page.locator("#dock .example-window").innerText());
    await booked(page);
    return [
      [`under the button: ${seen.lines.join(" ")}`, seen.shown && seen.lines.join("|") === [...getsOf("the apartment (number hidden)"), "Recording: nothing is sent."].join("|")],
      ["no card after the press, and the window that the recorded run had", !card && shown.startsWith("In a live run the contractor's own window opens here") && shown.includes("Contact name: Sample Owner")],
      [`booked as recorded, with no window and no request of this page (${out.length})`, (await says(page)).booked === EXAMPLE.window.reference && context.pages().length === windows && !out.length],
    ];
  }, { site: "trial" });
  return cases;
}

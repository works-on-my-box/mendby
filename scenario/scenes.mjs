// The cases scene-…: the working screen scene by scene (body[data-scene]), on the whole way of the example run, live and recorded, and of a
// repair of the visitor's own, on a wide screen and on a phone. In every scene one yellow button at most, and it is what there is to
// press; the warnings on consent, money, the license, a line read wrong, the samples and the city's report are where the visitor finds
// them, in sight or under a fold with its name; and what the visitor did with the limit stays on the board. And a site that does not
// answer on a repair of one's own (scene-slow-site, scene-slow-model): it holds nobody who has an offer that fits.
import { byHand, idle, plain, raiseLimit } from "./by-hand.mjs";

const NEITHER = "No contractor's site and no tenant's page gets it.";
const CHECK = "An assistant can read an order wrong or only in part. If the city's order asks for more than this line, the visit does not finish it: ask the contractor before you confirm.";
const HOLD_MS = 60_000;
const SAMPLES = "Sample contractors and tenant";
// Which of the three steps of the example a scene or a card is, over its title.
const STEPS = { 1: "Step 1 of 3 · get prices", 2: "Step 2 of 3 · ask the tenant when", 3: "Step 3 of 3 · book the visit" };
const STEP_OF = { prep: 1, read: 1, nofit: 1, fits: 1, contractors: 1, door: 2, tenant: 2, picked: 3, window: 3, booking: 3 };

export function sceneCases(h) {
  const { BROWSER, EXAMPLE, ORIGINS, router, target } = h;
  const { made } = byHand(h);
  const phone = { hasTouch: true, ...(BROWSER === "firefox" ? {} : { isMobile: true }) };
  const cases = {};

  const look = async (page) => {
    // The pointer off the buttons: the one that it is on is of a paler yellow.
    await page.mouse.move(2, 2);
    await page.waitForTimeout(60);
    const seen = await page.evaluate(() => {
      const shown = (el) => el.checkVisibility({ checkVisibilityCSS: true, checkOpacity: true }) && !el.closest(".vh") && el.getBoundingClientRect().width > 1 && getComputedStyle(el).clipPath !== "inset(50%)";
      const text = (el) => el.textContent;
      const say = (selector) => [...document.querySelectorAll(selector)].filter(shown).map(text);
      // The yellow of the main button (--cta), wherever on the page it is.
      const probe = Object.assign(document.createElement("i"), { style: `background:${getComputedStyle(document.documentElement).getPropertyValue("--cta")}` });
      document.body.append(probe);
      const yellow = getComputedStyle(probe).backgroundColor;
      probe.remove();
      // Of a side in the window, under the bar: that its name is there; and of the line over the cards, that all of it is.
      const bar = document.querySelector("#run-bar");
      const under = shown(bar) ? bar.getBoundingClientRect().bottom : 0;
      const line = document.querySelector("#samples");
      const { top, bottom } = line.getBoundingClientRect();
      const names = [...document.querySelectorAll("#board .party")].map((el) => [el.dataset.party, [...el.querySelectorAll(".party-line b, .party-name")].filter(shown)]);
      const inWindow = (el) => { const box = el.getBoundingClientRect(); return box.bottom > under && box.top < innerHeight; };
      const sides = { line: shown(line) ? line.textContent : "", hint: line.title, inSight: shown(line) && top >= under - 1 && bottom <= innerHeight + 1,
        over: names.every(([, list]) => list.every((el) => el.getBoundingClientRect().top >= bottom - 1)), there: names.filter(([, list]) => list.length).map(([id]) => id), seen: names.filter(([, list]) => list.some(inWindow)).map(([id]) => id),
        tags: Object.fromEntries(names.map(([id]) => [id, [...document.querySelectorAll(`#board [data-party="${id}"] .party-tag`)].filter(shown).map(text).join()])) };
      return { scene: document.body.dataset.scene ?? "", card: document.body.dataset.card ?? "", yellow: [...document.querySelectorAll("button, a, summary")].filter(shown).filter((el) => getComputedStyle(el).backgroundColor === yellow).map(text),
        steps: [...document.querySelectorAll("#now .now-title, #dock .consent-title")].filter(shown).map((el) => /^"(.+)"$/.exec(getComputedStyle(el, "::before").content)?.[1]).filter(Boolean),
        title: text(document.querySelector("#now .now-title")), line: text(document.querySelector("#now .now-line")), notes: say("#now .now-note p"), acts: say("#now .now-act > button"),
        gets: say("#board .consent .consent-gets"), money: say(".limit-stays"), why: say("#owner-limit-why").join(), trace: say("#limit-trace"), foot: say(".j-foot"), count: say(".j-count"), journal: document.querySelector("#journal").open, cost: document.querySelector("#board-cost, #board-violation")?.textContent ?? "",
        // The paper of each contractor's sheet: in a row of its own the element itself, next to one another what is drawn behind its words; and the line at its edge.
        papers: Object.fromEntries([...document.querySelectorAll("#contractor-cards .party.sheet")].map((el) => {
          const [own, behind] = [getComputedStyle(el), getComputedStyle(el, "::before")];
          const drawn = behind.content === '""';
          return [el.dataset.party, { rgb: (drawn ? behind : own).backgroundColor.match(/\d+/g).slice(0, 3).map(Number), edge: drawn ? behind.borderTopWidth : own.outlineStyle === "solid" ? own.outlineWidth : "0px" }];
        })),
        licence: say("#contractor-cards .licence"), took: say("#contractor-cards .s-took"), verdict: say("#contractor-cards .verdict"), sides,
        folds: Object.fromEntries([...document.querySelectorAll("#folds > details, #how-read")].filter((el) => !el.hidden).map((el) => [el.id, { open: el.open, title: text(el.querySelector("summary")), text: text(el) }])),
        lines: [...document.querySelectorAll("#journal li[data-to]")].map((li) => [li.dataset.to, li.querySelector("em")?.textContent ?? ""]), message: text(document.querySelector("#board-message")), sideways: document.documentElement.scrollWidth - innerWidth, booked: document.querySelector("#board").dataset.booked ?? "", next: document.querySelector("#board").dataset.next };
    });
    for (const key of ["title", "line", "cost", "message"]) seen[key] = plain(seen[key]);
    for (const key of ["yellow", "notes", "acts", "gets", "money", "trace", "foot", "licence", "verdict"]) seen[key] = seen[key].map(plain);
    for (const fold of Object.values(seen.folds)) fold.text = plain(fold.text);
    return seen;
  };

  // What stands where: the checks of one scene. button: what the one yellow button says, null for none.
  const warned = (what, s, { button, own, live, narrow }) => {
    const on = [];
    const say = (text, ok) => on.push([`${what}: ${text}`, ok]);
    say(`one yellow button, what there is to press: ${s.yellow.join(" | ") || "none"}`, button === null ? !s.yellow.length : s.yellow.length === 1 && (button instanceof RegExp ? button.test(s.yellow[0]) : s.yellow[0] === button));
    // In the example the card says it, and under the limit there is no line. Before a limit of one's own is typed the field's own line says it.
    if (!own) {
      say(`no line under the limit: ${s.money.join() || "none"}`, !s.money.length);
      if (s.card === "contractors") say("and the card says that the limit is not sent", s.gets.some((t) => /^Not sent: .*\byour limit\b/.test(t)));
    } else if (s.scene === "start") say(`under the limit who does not get it: ${s.why}`, /No contractor/.test(s.why) || s.money.join() === NEITHER);
    else say(`under the limit who does not get it: ${s.money.join() || "not in sight"}`, s.money.join() === NEITHER);
    // The door's line has a word of its own: whose answers these are.
    const { line, hint, inSight, over, there, seen, tags } = s.sides;
    say(`over the cards of the sides (${there}) one line: ${line || "none"} (${hint})`, line === SAMPLES && hint === "Sample sites in Mendby's partner sandbox, not real companies and not a real household" && over && there.length === 4);
    say(`and no name has a tag of its own: ${JSON.stringify(tags)}`, Object.entries(tags).every(([id, tag]) => !tag || (id === "tenant-door" && ["sample answers", "your note"].includes(tag))));
    say(`with a side in the window (${seen.join() || "none"}) so is the line: ${inSight}`, inSight || !seen.length);
    if (s.scene === "card") say(`what the site gets and what it does not: ${s.gets.join(" / ").slice(0, 160)}`, s.gets.some((t) => t.startsWith("Gets: ")) && s.gets.some((t) => t.startsWith("Not sent: ")));
    say(`over the title which step it is: ${s.steps.join() || "nothing"}`, s.steps.join() === (own || narrow ? "" : STEPS[STEP_OF[s.card || s.scene]] ?? ""));
    say(`what has left the page is one line with its count: ${s.journal ? "open" : "folded"}, ${s.count.join()}`, !s.journal && !s.foot.length && s.count.length === 1 && Boolean(s.count[0]));
    if (s.lines.length && !["prep", "read"].includes(s.scene) && s.folds["how-read"]) {
      const read = s.folds["how-read"];
      say(`folded, “${read.title}”: the sites' own actions, and how often a site's assistant reads an order right`, !read.open && /Each through its site's own action: get_offer, price_job, quote\./.test(read.text) && /215 against 278 of 300 orders/.test(read.text));
      if (!own) say("and in whole why one of them declined", read.text.includes("Declined: its assistant read the city's order, and this site does not do this kind of work."));
    }
    if (own && s.scene === "nofit") say(`an expired license is said on the sheet, in whole: ${s.verdict.join(" | ")}`, s.verdict.some((t) => /^Not usable: its license expired on [A-Z][a-z]{2} \d{1,2}(?:, \d{4})?; \$\d+ is over your limit of \$\d+\.$/.test(t)));
    if (["fits", "door"].includes(s.scene) || s.card === "tenant") say(`the license of the offer that fits: ${s.licence.join(" | ") || "in its line"}`, s.scene !== "fits" || (s.licence.length >= 1 && s.licence.every((t) => /^License active until [^·]+ · (?:sample|city) register$/.test(t))));
    if (s.scene === "fits") say(`and under it that its site signed the offer: ${s.took.join(" | ")}`, s.took.filter((t) => /^(?:answered in \d+\.\d s|recorded [A-Z][a-z]{2} \d{1,2}) · signed$|^signed by its site$/.test(t)).length >= s.licence.length);
    if (s.scene === "picked") {
      say(`over the button how the order was read: ${s.notes.join(" / ").slice(0, 140)}`, s.notes.length === 1 && /assistant read this as its “/.test(s.notes[0]));
      say("and folded, in “Receipt and details”, that it may be read wrong and what to do then", s.folds["receipt-details"]?.open === false && s.folds["receipt-details"].text.includes(CHECK));
    }
    if (["picked", "booked"].includes(s.scene)) {
      const receipt = s.folds["receipt-details"];
      say("folded, “Receipt and details”: the whole hash, and why this visit", receipt?.open === false && receipt.title === "Receipt and details" && /Receipt hash \(SHA-256\): [0-9a-f]{64}/.test(receipt.text) && /Picked by Mendby's code/.test(receipt.text));
    }
    if (s.scene === "booked") {
      say(`that nobody comes, in sight: ${s.notes.join(" / ")}`, s.notes.includes("Sample booking: nobody is coming, and nobody at this address was asked."));
      const about = s.folds["about-booking"], after = s.folds["after-visit"];
      say("folded, “About this booking”: the sandbox in whole, and whose model it was", about?.open === false && /^About this booking ?Sandbox booking: .+ are samples, so no one is coming and nobody at this address was asked\. With a connected contractor this is their real calendar\./.test(about.text) && (!live || /This run used Mendby's trial model\./.test(about.text)));
      say(`“After the visit”: the report to the city, ${after?.open ? "open" : "folded"}`, /reports the correction to HPD\. The city's record gives .+ as the last day for that\. How to certify \(HPD\)/.test(after?.text ?? "") && after.open === own);
    }
    return on;
  };
  const waitsFor = async (page, what) => {
    await page.waitForFunction((w) => document.body.dataset.press === w, what, { timeout: 30_000 });
    await page.waitForTimeout(250);
    return look(page);
  };
  const answer = (page) => page.locator("#board .consent [data-main]").click();
  // That line pressed: the requests, and under them what no site got. Folded again after that, with the page where it was.
  const listed = async (page, what) => {
    const line = page.locator("#journal > summary");
    const top = await page.evaluate(() => scrollY);
    await line.click();
    const { foot, rows } = await page.evaluate(() => { const shown = (el) => el.checkVisibility(); return { foot: [...document.querySelectorAll(".j-foot")].filter(shown).map((el) => el.textContent).join(), rows: [...document.querySelectorAll(".j-lines li")].filter(shown).length }; });
    await line.click();
    await page.evaluate((y) => { document.activeElement.blur(); scrollTo({ top: y, behavior: "instant" }); }, top);
    return [`${what}: its line pressed, ${rows} requests and under them what no site got: ${plain(foot)}`, rows > 0 && /Not sent to any site: your limit\.$/.test(plain(foot))];
  };
  const booked = async (page) => {
    await page.waitForFunction(() => document.querySelector("#board").dataset.booked, null, { timeout: 30_000 });
    await idle(page);
    await page.waitForTimeout(400);
    return look(page);
  };

  for (const [width, height, device] of [[1280, 800, {}], [390, 844, phone]]) {
    const narrow = width < 700;
    for (const live of [true, false]) {
      cases[`scene-${live ? "live" : "recording"}-${width}`] = made(async (open) => {
        // Slow enough for the scenes of the sites that read and of the tenant's page to be seen.
        await router.control({ slow: { "Larkspur Repairs": 900, "Tamarack Repairs": 1200, "Thriftwell Repairs": 1500, "yes or no": 1500 } });
        const { page } = await open(null, { own: false, width, height, device });
        if (live) await page.click("#run-order");
        else await page.evaluate(() => { location.hash = "#recorded-run"; });
        const out = [];
        const at = (what, s, scene, button) => out.push([`${what}: the scene is “${s.scene}”${s.card ? `, ${s.card}` : ""}`, `${s.scene} ${s.card}`.trim() === scene], ...warned(what, s, { button, own: false, live, narrow }));
        const first = await waitsFor(page, "card");
        at("the first card", first, "card contractors", "Allow all 3");
        await answer(page);
        if (live) {
          await page.waitForTimeout(300);
          at("the sites read", await look(page), "read", null);
        }
        // The limit fits two offers from the first, live and in the recording (a dearer day: guide-dearer-…).
        await page.waitForFunction(() => document.body.dataset.card === "tenant", null, { timeout: 30_000 });
        const tenant = await waitsFor(page, "card");
        at("the tenant's card", tenant, "card tenant", "Allow");
        out.push(await listed(page, "the tenant's card"));
        // Without the tenant's door there are no three steps.
        const door = (skip) => page.evaluate((on) => document.querySelector('#yeses [data-yes="door"]').toggleAttribute("data-skip", on), skip);
        await door(true);
        const two = await look(page);
        await door(false);
        out.push([`where the tenant's door is not needed nothing says which of three steps it is: ${two.steps.join() || "nothing"}`, !two.steps.length]);
        await answer(page);
        if (live) {
          await page.waitForTimeout(300);
          at("the tenant's page answers", await look(page), "door", null);
        }
        const picked = await waitsFor(page, "confirm");
        at("the visit", picked, "picked", "Book this visit");
        out.push(await listed(page, "the visit"));
        await page.click('#now [data-step="3"]');
        // No card after that press: on a computer the contractor's window is open, and by-hand.mjs books in it; on a phone a card opens it.
        if (live && narrow) {
          await page.locator("#board [data-open-window]").waitFor({ timeout: 20_000 });
          await page.waitForTimeout(250);
          at("the window's card", await look(page), "window booking", "Open the window");
          await page.click("#board [data-open-window]");
        }
        const end = await booked(page);
        at("the booking", end, "booked", "Type your own address");
        out.push(await listed(page, "the booking"));
        const all = [tenant, picked, end];
        // The site that has declined is known again by its colour, which is paler then; and every sheet has an edge on the light desk.
        const [asked, said] = [first, tenant].map((s) => s.papers.thriftwell.rgb);
        const tint = ([r, g, b]) => [b - g, g - r];
        out.push([`the sheet of the one that declined, ${asked} before and ${said} after: of its own colour, and paler`, tint(said).every((by, i) => by >= 4 && by < tint(asked)[i]) && said.every((c, i) => c >= asked[i])],
          [`an edge around every sheet: ${[first, tenant, picked].map((s) => Object.values(s.papers).map(({ edge }) => edge).join()).join(" / ")}`, [first, tenant, picked, end].every((s) => Object.values(s.papers).length === 3 && Object.values(s.papers).every(({ edge }) => edge === "1px"))]);
        return [...out,
          [`the limit is not raised, and no line says that it was: ${all.map((s) => s.trace.join() || "nothing").join(" | ")}`, all.every((s) => !s.trace.length)],
          [`nothing scrolls sideways (${all.map((s) => s.sideways)})`, all.every((s) => s.sideways <= 0)],
        ];
      }, { site: "trial" });
    }

    // A repair of the visitor's own, with a limit that only a higher one helps: every step is the visitor's press.
    cases[`scene-own-${width}`] = made(async (open) => {
      await router.control({ slow: { "Larkspur Repairs": 500, "Tamarack Repairs": 700, "Thriftwell Repairs": 900, "yes or no": 900 } });
      const { page } = await open(target, { own: false, width, height, device, limit: null });
      const out = [];
      const at = (what, s, scene, button) => out.push([`${what}: the scene is “${s.scene}”${s.card ? `, ${s.card}` : ""}`, `${s.scene} ${s.card}`.trim() === scene], ...warned(what, s, { button, own: true, live: true, narrow }));
      const start = await look(page);
      at("before the first step", start, "start", "Ask three contractors");
      out.push([`what is to be done: ${start.title} ${start.line}`, start.title === "Three sides have to agree." && start.line === "Type your limit, then ask the contractors."]);
      await page.fill("#owner-limit", "200");
      await page.dispatchEvent("#owner-limit", "change");
      await page.click('#now [data-step="1"]');
      await page.locator("#board .consent").waitFor({ timeout: 20_000 });
      await page.waitForTimeout(250);
      at("the first card", await look(page), "card contractors", "Allow all 3");
      await answer(page);
      await idle(page);
      await page.waitForTimeout(400);
      const nofit = await look(page);
      at("nothing fits", nofit, "nofit", /^Set limit to \$\d+$/);
      out.push(await listed(page, "nothing fits"));
      out.push([`where the lowest offer cannot be used, the line says so: ${nofit.line}`, /^The lowest offer (?:that can be used )?is \$\d+\. The offers are open to you; your limit is closed to them\.$/.test(nofit.line)]);
      await raiseLimit(page);
      await idle(page);
      await page.waitForTimeout(400);
      const fits = await look(page);
      at("one fits", fits, "fits", "Ask the tenant's page");
      await page.click('#now [data-step="2"]');
      await page.locator("#board .consent").waitFor({ timeout: 20_000 });
      await page.waitForTimeout(250);
      at("the tenant's card", await look(page), "card tenant", "Allow");
      await answer(page);
      await idle(page);
      await page.waitForTimeout(400);
      const picked = await look(page);
      at("the visit", picked, "picked", "Book this visit");
      await page.click('#now [data-step="3"]');
      if (narrow) await page.click("#board [data-open-window]", { timeout: 20_000 });
      const end = await booked(page);
      at("the booking", end, "booked", "Type another address");
      out.push(await listed(page, "the booking"));
      return [...out, [`the limit's change is told of: ${fits.trace.join()}`, fits.trace.length === 1 && /^You raised it from \$200 to \$\d+ at /.test(fits.trace[0]) && end.trace[0] === fits.trace[0]]];
    }, { site: "trial" });
  }

  // One of the contractors is a real company whose booking here is a demo, or one that books for real: no line says of all of them that they
  // are samples, and each sample has its tag, on the sheets and on their lines once a visit is picked.
  for (const [width, height, device] of [[1280, 800, {}], [390, 844, phone]]) {
    cases[`scene-real-company-${width}`] = made(async (open) => {
      const out = [];
      for (const [what, mark, tag] of [["a demo booking", { demoBooking: true }, "real company, demo booking"], ["a booking of its own", {}, ""]]) {
        const { page } = await open(target, { own: false, width, height, device, routes: (c) => c.route("**/js/site-config.js", async (route) => {
          const text = await (await route.fetch()).text();
          const of = /(export const PARTNERS = )(\[[^]*?\n\])(;)/.exec(text);
          const partners = JSON.parse(of[2]).map(({ sample, ...p }) => (p.id === "thriftwell" ? { ...p, name: "Thriftwell Repairs", ...mark } : { ...p, sample }));
          await route.fulfill({ contentType: "text/javascript", body: text.replace(of[0], () => `${of[1]}${JSON.stringify(partners)}${of[3]}`) });
        }) });
        const at = async (when, door) => {
          const { sides: { line, there, tags } } = await look(page);
          const wants = { larkspur: "sample", tamarack: "sample", thriftwell: tag, "tenant-door": door };
          out.push([`${what}, ${when}: ${line || "no line over the cards"}; ${JSON.stringify(tags)}`, line === "" && there.length === 4 && Object.entries(wants).every(([id, want]) => tags[id] === want)]);
        };
        await at("before the first step", "sample");
        await page.click('#now [data-step="1"]');
        await page.locator("#board .consent").waitFor({ timeout: 20_000 });
        await answer(page);
        await idle(page);
        await at("with the offers", "sample");
        await page.click('#now [data-step="2"]');
        await page.locator("#board .consent").waitFor({ timeout: 20_000 });
        await answer(page);
        await idle(page);
        await page.waitForFunction(() => document.querySelector("#board").hasAttribute("data-folded"), null, { timeout: 20_000 });
        await at("with the visit picked", "sample answers");
        out.push([`${what}: nothing scrolls sideways`, await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)]);
      }
      return out;
    }, { site: "trial" });
  }

  // The step's message ends while the page still checks what has come: here the register of licenses comes late (answers-checked), or never
  // (answers-unchecked). A scene or a card stands all that time, the sheets stay where they are, and the page goes on as it does when the check is
  // quick; one that never ends does not keep the scene: after its time the board says what it has, as it did before.
  const IN = "The answers are in. Code, not a model, compares them.";
  const held = (ms) => (c) => c.route("**/data/sample-register.json", async (route) => {
    if (ms === null) return;
    await new Promise((done) => setTimeout(done, ms));
    await route.continue().catch(() => {});
  });
  // Frame by frame from now on: what stands over the sheets, the words of a scene or the question of a card, "" for nothing; and how far down the sheets begin.
  const filmed = (page) => page.evaluate(() => {
    window.film = [];
    const words = (selector) => [...document.querySelectorAll(selector)].filter((el) => el.checkVisibility()).map((el) => el.textContent).join(" ").replaceAll("\u00a0", " ").trim();
    const frame = () => {
      const now = words("#now .now-title, #now .now-line, #dock .consent-title");
      const sheets = document.querySelector('[data-row="contractors"]');
      const top = Math.round(sheets.getBoundingClientRect().top + scrollY);
      const last = window.film.at(-1);
      if (last?.now !== now || last.top !== top) window.film.push({ at: Math.round(performance.now()), now, top, step2: Boolean(document.querySelector('#board [data-step="2"]:enabled')?.checkVisibility()) });
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  });
  for (const [width, height, device] of [[1280, 800, {}], [390, 844, phone]]) {
    cases[`scene-answers-checked-${width}`] = made(async (open) => {
      const { page } = await open(null, { own: false, width, height, device, routes: held(1500) });
      await page.click("#run-order");
      await waitsFor(page, "card");
      await filmed(page);
      await answer(page);
      await page.waitForFunction(() => document.body.dataset.card === "tenant", null, { timeout: 30_000 });
      await page.waitForTimeout(300);
      const film = await page.evaluate(() => window.film);
      const long = film.map((f, i) => ({ ...f, ms: (film[i + 1]?.at ?? f.at) - f.at }));
      const checked = long.find((f) => f.now === IN);
      const reading = long.filter((f) => /^Three sites are reading/.test(f.now) || f.now === IN);
      const end = await look(page);
      return [
        [`a scene or a card in every frame: ${long.map((f) => `“${f.now.slice(0, 32)}” ${f.ms}`).join(", ")}`, long.every((f) => f.now)],
        [`while the answers are checked the scene says so, for ${checked?.ms} ms`, checked?.ms > 500],
        [`and the sheets stay where they are: ${[...new Set(reading.map((f) => f.top))]}`, reading.length > 1 && new Set(reading.map((f) => f.top)).size === 1],
        [`no step to press meanwhile, and the page goes on to the tenant's card with both offers: ${end.lines.map(([id, back]) => `${id} ${back}`).join(", ")}`, !long.some((f) => f.step2) && end.card === "tenant" && /^signed offer/.test(end.lines[0][1]) && /^signed offer/.test(end.lines[1][1])],
      ];
    }, { site: "trial" });
  }
  cases["scene-answers-unchecked"] = made(async (open) => {
    const out = [];
    for (const [what, run] of [["in the example", true], ["on a repair of one's own", false]]) {
      const { page } = await open(run ? null : target, { own: false, width: 1280, height: 800, limit: 280, routes: held(null) });
      if (run) await page.click("#run-order");
      else await page.click('#now [data-step="1"]');
      await page.locator("#board .consent").waitFor({ timeout: 20_000 });
      await page.waitForTimeout(250);
      await filmed(page);
      await answer(page);
      await page.waitForFunction((words) => window.film.some((f) => f.now === words), IN, { timeout: 20_000 }).catch(() => {});
      await page.waitForTimeout(12_000);
      const film = await page.evaluate(() => window.film);
      const at = film.findIndex((f) => f.now === IN);
      const ms = (film[at + 1]?.at ?? Infinity) - film[at]?.at;
      const lines = await page.evaluate(() => [...document.querySelectorAll("#board-message, #board-result, #contractor-cards .party-status")].filter((el) => el.checkVisibility() && el.textContent.trim()).map((el) => el.textContent.replace(/\s+/g, " ").trim().slice(0, 60)));
      out.push([`${what}: the scene gives way after ${ms} ms, and the board says what it has: ${lines.join(" | ")}`, at >= 0 && ms > 5000 && ms < 11_500 && lines.length > 0]);
    }
    return out;
  }, { site: "trial" });

  // On a repair of one's own one site says nothing for a minute, its model or its server. Two have answered and one offer fits: the visitor
  // can go on to the tenant's page, and the step that waits for the silent site ends there. In the example no such button is offered.
  for (const what of ["site", "model"]) {
    cases[`scene-slow-${what}`] = made(async (open) => {
      const quick = { "Larkspur Repairs": 300, "Tamarack Repairs": 700, "yes or no": 500 };
      await router.control({ slow: { ...quick, ...(what === "model" ? { "Thriftwell Repairs": HOLD_MS } : {}) } });
      const { page } = await open(target, { own: false, width: 1280, height: 800, limit: 280, routes: what === "model" ? null : (c) => c.route(`${ORIGINS.thriftwell}/**`, async (route) => {
        await new Promise((done) => setTimeout(done, HOLD_MS));
        await route.continue().catch(() => {});
      }) });
      await page.click('#now [data-step="1"]');
      await page.locator("#board .consent").waitFor({ timeout: 20_000 });
      await answer(page);
      const go = page.locator('body[data-scene="read"] #now [data-step="2"]');
      await go.waitFor({ timeout: 25_000 });
      await page.waitForTimeout(300);
      const read = await look(page);
      const from = Date.now();
      await go.click();
      await page.locator('#board .consent[data-asks="tenant-door"]').waitFor({ timeout: 40_000 });
      const took = (Date.now() - from) / 1000;
      const card = await look(page);
      await answer(page);
      await page.waitForFunction(() => document.querySelector("#board").dataset.next === "3", null, { timeout: 40_000 });
      await idle(page);
      await page.waitForTimeout(400);
      const picked = await look(page);
      const row = await page.evaluate(() => { const one = document.querySelector('#board [data-step="1"]'); return { note: document.querySelector('[data-party="thriftwell"] .party-note').textContent, button: one.textContent, open: one.checkVisibility() && !one.disabled }; });
      const own = (s) => s.lines.find(([id]) => id === "thriftwell");
      return [
        [`while it says nothing: ${read.title} ${read.line} [${read.yellow}]`, read.title === "One site is still reading the order." && read.line === "One offer fits already. You can ask the tenant's page now, or wait for the last site." && read.yellow.join() === "Ask the tenant's page"],
        [`the tenant's card ${took.toFixed(1)} s after the press, with ${HOLD_MS / 1000} s for the site to answer`, took < 10 && card.card === "tenant"],
        [`nobody speaks of a model that failed, and the list says that it did not answer: ${card.message || "no line"}; ${own(card)}`, card.message === "" && own(card)?.[1] === "no answer"],
        [`the visit is picked without it, and it can be asked again: ${row.note} [${row.button}]`, picked.next === "3" && row.note === "Had not answered when you went on. Ask the contractors again." && row.button === "Ask Thriftwell Repairs" && row.open],
      ];
    }, { site: "trial" });
  }
  return cases;
}

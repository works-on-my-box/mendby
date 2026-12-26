// The cases street-…: a street typed with a slip in it, or shortened, and the one question of the page, "Did you mean …?"; and
// copy-…: the copy of the city's records, or a file of it, does not come, and Try again. No model and no other site is asked. The
// street and the building are looked for in the copy itself, so another day's copy gives other ones.
import { byHand, idle, plain } from "./by-hand.mjs";
import { inCopy } from "./in-copy.mjs";

const HINT = "#answer button[data-street]";
const NO_STREET = "No street by this name is in this copy. Check the spelling.";
const UNREAD = "The city's records did not load: this page could not read its copy of them. Try again";
const UNIT = /^\d{1,2}[A-Z]$/; // an apartment such as 4B
const BOROUGHS = { 2: "Bronx", 3: "Brooklyn", 4: "Queens" };
const NAMED = /^([A-Z]{8,}) (AVENUE|STREET)$/;

// How many letters more, less or other make one word of the other.
function apart(a, b) {
  let last = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    last = row;
  }
  return last[b.length];
}

export function streetCases(h) {
  const { MAIN, BROWSER, browser, watchPolicy, copy, target } = h;
  const { made } = byHand(h);
  const phone = { width: 390, height: 844, touch: true };
  // A page of the case's own. Browsers with no window answer (pointer: coarse) each in its own way: here it is as given. fails: the
  // files of the copy that do not come, while it is on: { url, status, hang, on }.
  const visit = (run) => made(async () => {
    const contexts = [];
    const csp = [];
    try {
      const checks = await run(async ({ query = "", width = 1366, height = 768, touch = false, fails = null, until = "body[data-answered], body[data-ready]" } = {}) => {
        const context = await browser.newContext({ viewport: { width, height }, ...(touch ? { hasTouch: true, ...(BROWSER === "firefox" ? {} : { isMobile: true }) } : {}) });
        contexts.push(context);
        csp.push(watchPolicy(context));
        if (fails) await context.route(fails.url, (route) => (!fails.on ? route.continue() : fails.hang ? null : fails.status ? route.fulfill({ status: fails.status, body: "no" }) : route.abort()));
        await context.addInitScript((coarse) => { const real = window.matchMedia.bind(window); window.matchMedia = (q) => (q === "(pointer: coarse)" ? { matches: coarse, media: q, addEventListener() {}, removeEventListener() {} } : real(q)); }, touch);
        const page = await context.newPage();
        page.setDefaultTimeout(15_000);
        await page.goto(`${MAIN}/${query}`, { waitUntil: fails?.hang ? "commit" : "load" });
        if (until) await page.waitForSelector(until);
        return page;
      });
      return [...checks, [`no line about the pages' policy (${csp.flat().length})`, !csp.flat().length]];
    } finally {
      for (const context of contexts) await context.close();
    }
  });
  const show = async (page, text) => {
    await page.evaluate(() => { delete document.body.dataset.answered; });
    await page.fill("#q", text);
    await page.click('#search button[type="submit"]');
    await page.waitForSelector("body[data-answered]");
  };
  const at = async (page) => {
    const seen = await page.evaluate((hint) => ({ heading: document.querySelector("#answer h2")?.textContent ?? "", building: document.querySelector("#answer [data-building]")?.dataset.building ?? null, field: document.querySelector("#q").value,
      q: new URL(location.href).searchParams.get("q"), plan: new URL(location.href).searchParams.get("plan"), own: document.querySelector("#your-apartment")?.selectedOptions[0].textContent ?? null, focus: document.activeElement.id,
      top: Math.round(document.querySelector("#answer").getBoundingClientRect().top), height: innerHeight, notFound: document.querySelector("[data-not-found]")?.textContent ?? "", hint: document.querySelector(hint)?.textContent ?? null, answered: document.body.dataset.answered ?? null,
      source: document.querySelector("#source").innerText, wide: document.documentElement.scrollWidth <= innerWidth }), HINT);
    for (const key of ["notFound", "source"]) seen[key] = plain(seen[key]);
    return seen;
  };
  // A building on a street of a long name that no other street of the copy is near, found by its address alone, and an apartment of it.
  let found;
  const place = () => (found ??= (async () => {
    await copy.loadBuildings();
    const names = [...new Set(copy.streetNames)];
    const alone = new Map();
    const lonely = (street) => {
      if (!alone.has(street)) alone.set(street, NAMED.test(street) && names.every((other) => other === street || apart(NAMED.exec(street)[1], other.split(" ")[0]) > 3));
      return alone.get(street);
    };
    const building = await inCopy(copy, "building on a street of a long name of its own", (row) => ["2", "3", "4"].includes(copy.boroOf(row)) && /^\d+$/.test(row.hn) && lonely(copy.streetNames[row.street]),
      async (b) => b.violations.some((v) => UNIT.test(v.apartment?.trim() ?? "")) && (await copy.find(`${b.address.housenumber} ${b.address.streetname}, ${BOROUGHS[b.address.boroid]}`)).hits.length === 1);
    const { housenumber: number, streetname: street, boroid } = building.address;
    const [, name, kind] = NAMED.exec(street);
    return { building, number, street, name, borough: BOROUGHS[boroid], apartment: building.violations.map((v) => v.apartment?.trim() ?? "").find((a) => UNIT.test(a)), slip: `${name.slice(0, 5)}${name.slice(6)}`, kind: kind === "AVENUE" ? "Ave" : "St", kindSlip: kind === "AVENUE" ? "Avnue" : "Stret" };
  })());
  const cases = {};

  // One letter left out: the page says that it knows no such street and asks about one. A press puts that street into the address and
  // searches again; the number, the apartment and the borough stay, also when the page is loaded again.
  for (const [w, size] of [[1366, {}], [390, phone]]) {
    cases[`street-hint-${w}`] = visit(async (open) => {
      const p = await place();
      const page = await open(size);
      const typed = `${p.number} ${p.slip} ${p.kind} Apt ${p.apartment}, ${p.borough}`;
      await show(page, typed);
      const asked = await at(page);
      const button = page.locator(HINT);
      const box = asked.hint ? await button.boundingBox() : { height: 0 };
      if (asked.hint) await button[size.touch ? "tap" : "click"]();
      await page.waitForSelector("#answer [data-building]");
      const after = await at(page);
      await page.reload();
      await page.waitForSelector("#answer [data-building]");
      const again = await at(page);
      return [
        [`"${typed}": ${asked.notFound} ${asked.hint}`, asked.notFound === NO_STREET && asked.hint === `Did you mean ${p.street}?` && asked.answered === "no-street" && asked.wide],
        [`a button ${Math.round(box.height)} px high`, box.height >= 36],
        [`pressed: ${after.heading}, ${after.own}, "${after.field}"`, after.building === p.building.id && after.field === `${p.number} ${p.street} Apt ${p.apartment}, ${p.borough}` && after.q === after.field && after.own === `Apartment ${p.apartment}`],
        [`${size.touch ? "the phone's keyboard stays away" : "the focus is in the address"} (${after.focus || "none"}), the answer is in sight (${after.top})`, (after.focus === "q") === !size.touch && after.top >= 0 && after.top <= after.height / 2],
        [`loaded again: ${again.heading}`, again.building === p.building.id && again.own === after.own],
      ];
    });
  }

  // The keyboard reaches the question, and Enter answers it; a slip in the kind of street alone is asked about as well.
  cases["street-hint-keys"] = visit(async (open) => {
    const p = await place();
    const page = await open();
    await show(page, `${p.number} ${p.name} ${p.kindSlip}, ${p.borough}`);
    const { hint } = await at(page);
    await page.focus('#search button[type="submit"]');
    let tabs = 0;
    while (tabs < 40 && !await page.evaluate((s) => document.activeElement.matches(s), HINT)) { await page.keyboard.press(BROWSER === "webkit" ? "Alt+Tab" : "Tab"); tabs += 1; }
    const ring = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
    await page.keyboard.press("Enter");
    await page.waitForSelector("#answer [data-building]");
    const after = await at(page);
    return [
      [`"${p.name} ${p.kindSlip}": ${hint}`, hint === `Did you mean ${p.street}?`],
      [`Tab reaches it (${tabs}), with a ring (${ring}); Enter opens the building, the focus in the address`, tabs < 40 && ring !== "none" && after.building === p.building.id && after.focus === "q"],
    ];
  });

  // No question where it could be wrong: a name that no street of the copy is near, a short name that may be another street's (Harman and
  // Harmon Street are two streets of the city) with no building of that number there, a street that is there with no such building, an
  // address outside the city, no address at all. Markup in the address stays text.
  cases["street-no-hint"] = visit(async (open) => {
    const p = await place();
    const page = await open();
    const out = [];
    for (const [text, kind] of [["1 Nosuch Street", "no-street"], ["12 Harmon St, Queens", "no-street"],[`99999 ${p.street}, ${p.borough}`, "none"], ["100 Main St, Hackensack, New Jersey", "outside"], ["near the park", "unparsed"]]) {
      await show(page, text);
      const seen = await at(page);
      out.push([`"${text}": ${seen.answered}, ${seen.hint ?? "no question"}`, seen.answered === kind && seen.hint === null]);
    }
    await show(page, `${p.number} ${p.slip} ${p.kind} "><img src=x onerror=alert(1)>`);
    return [...out, ["markup in the address is text", await page.locator("#answer img").count() === 0]];
  });

  // The copy, or a file of it, does not come: the page says so, also under the search, and Try again opens the address that was typed.
  const back = (page) => page.waitForSelector("#answer [data-building]", { state: "attached" }).then(() => true, () => false);
  for (const [name, status] of [["copy-lost", 0], ["copy-lost-503", 503]]) {
    cases[name] = visit(async (open) => {
      const fails = { url: "**/copy/meta.json", status, on: true };
      const page = await open({ ...phone, fails, until: "#source [data-reload]" });
      const { source } = await at(page);
      await show(page, target.building.label);
      const { notFound } = await at(page);
      fails.on = false;
      await page.locator("#answer [data-reload]").click();
      const opened = await back(page);
      await page.waitForSelector("body[data-ready]");
      const after = await at(page);
      return [
        [`under the search: ${source}`, source === UNREAD],
        [`Show: ${notFound}`, notFound === UNREAD],
        [`Try again opens the address (${after.heading})`, opened && after.building === target.building.id],
        [`and the line on the copy is its own again: ${after.source.slice(0, 40)}`, /^NYC Open Data/.test(after.source)],
      ];
    });
  }
  cases["copy-list-lost"] = visit(async (open) => {
    const fails = { url: "**/copy/buildings.json", on: true };
    const page = await open({ fails });
    await show(page, target.building.label);
    const { notFound } = await at(page);
    fails.on = false;
    await page.locator("#answer [data-reload]").click();
    return [[`the list of buildings: ${notFound}`, notFound === UNREAD], ["Try again opens the address", await back(page)]];
  });
  // The file of the building, asked for by the page's address with a violation in it: after Try again its board is there.
  cases["copy-file-lost"] = visit(async (open) => {
    const fails = { url: "**/copy/violations/*.json", on: true };
    const page = await open({ query: `?${new URLSearchParams({ q: target.building.label, plan: target.violation.id })}`, fails, until: "#answer [data-reload]" });
    const lost = await at(page);
    fails.on = false;
    await page.locator("#answer [data-reload]").click();
    const board = await page.waitForSelector('body[data-plan="on"] #board:not([hidden])').then(() => true, () => false);
    const after = await at(page);
    return [
      [`by the page's address: ${lost.notFound}`, lost.notFound === UNREAD],
      [`Try again opens the board of the same violation (${after.plan})`, board && after.plan === target.violation.id && await page.evaluate(async () => (await import("/js/page.js")).repair.violation.id) === target.violation.id],
    ];
  });
  // No answer at all: after 15 seconds the line under the search says that it takes longer, and gives the button.
  cases["copy-slow"] = visit(async (open) => {
    const page = await open({ fails: { url: "**/copy/meta.json", hang: true, on: true }, until: null });
    await page.waitForTimeout(3000);
    const early = plain(await page.locator("#source").innerText());
    await page.waitForSelector("#source [data-reload]", { timeout: 20_000 });
    const late = plain(await page.locator("#source").innerText());
    return [[`after 3 seconds: ${early}`, early === "Loading the copy…"], [`after 15: ${late}`, late === "Loading the copy… It takes longer than usual. Try again"]];
  });

  // The page loaded again by Try again keeps what the tab has: a board with answers comes back with its building's file.
  cases["copy-lost-kept"] = made(async (open) => {
    const { context, page } = await open(target);
    const { step } = byHand(h);
    await step(page, 1);
    await idle(page);
    const rows = () => page.evaluate(() => [...document.querySelectorAll("#contractor-cards .party-status")].map((el) => el.textContent).join());
    const before = await rows();
    await context.route("**/copy/violations/*.json", (route) => route.abort());
    await page.reload();
    await page.waitForSelector("#answer [data-reload]");
    const lost = { ...await at(page), board: await page.locator("#board").isVisible() };
    await context.unroute("**/copy/violations/*.json");
    await page.locator("#answer [data-reload]").click();
    await page.waitForFunction(() => /loaded again\. The board is as you left it/.test(document.querySelector("#board-message")?.textContent ?? ""), null, { timeout: 20_000 });
    return [
      [`the file does not come: ${lost.notFound}`, lost.notFound === UNREAD && !lost.board],
      [`Try again brings the board back with its answers (${await rows()})`, /Offer received/.test(before) && await rows() === before],
    ];
  }, { allowed: (text) => /Load failed|NetworkError|Failed to fetch|did not load|aborted/i.test(text) });
  return cases;
}

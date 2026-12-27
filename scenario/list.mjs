// The cases list-… and record-…: an address as people type it, with an apartment or a floor, a long list and its first ten, the
// apartment picked over it, and what stands under each violation for the tenant. No model and no other site is asked. The
// buildings and violations are looked for in the copy itself, so another day's copy gives other ones.
import { byHand, plain } from "./by-hand.mjs";
import { inCopy } from "./in-copy.mjs";
import { pressExample } from "./press-plan.mjs";
import { shortDate, UNNAMED_APARTMENT } from "../site/public/js/nyc-copy.js";

const UNIT = /^\d{1,2}[A-Z]$/; // an apartment such as 4B
const FIRST_ROWS = 10;
const C311 = "https://portal.311.nyc.gov/";
const OFFICES = "https://www.nyc.gov/site/hpd/contact/borough-service-centers.page";
const equal = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const sorted = (list) => [...list].sort();
const at = (v) => v.apartment?.trim() ?? "";
const typed = ({ address }) => `${address.housenumber} ${address.streetname}`;

const show = async (page, text) => {
  await page.evaluate(() => { delete document.body.dataset.answered; });
  await page.fill("#q", text);
  await page.click('#search button[type="submit"]');
  await page.waitForSelector("body[data-answered]");
};
// The list as the visitor has it: its violations in order, which of them are in sight, the marked one, the button and the choice of the apartment.
const list = (page) => page.evaluate(() => {
  const rows = [...document.querySelectorAll("#answer [data-violation]")];
  const choice = document.querySelector("#your-apartment");
  return { heading: document.querySelector("#answer h2")?.textContent ?? "", building: document.querySelector("[data-building]")?.dataset.building ?? null, notFound: document.querySelector("[data-not-found]")?.textContent.replace(/\s+/g, " ").trim() ?? null,
    all: rows.map((r) => r.dataset.violation), seen: rows.filter((r) => r.getClientRects().length).map((r) => r.dataset.violation), places: rows.map((r) => r.querySelector(".v-title, .apt")?.textContent.split(" · ").at(-1) ?? ""),
    marked: rows.filter((r) => r.hasAttribute("data-selected")).map((r) => r.dataset.violation), button: document.querySelector("#show-all")?.textContent ?? null,
    choice: choice && { label: choice.closest("label").firstChild.textContent.trim(), value: choice.selectedOptions[0].textContent, options: [...choice.options].map((o) => o.textContent) },
    desk: [...document.querySelectorAll("#notice .n-foot")].filter((el) => el.checkVisibility()).map((el) => /violation (\d+)/.exec(el.textContent)?.[1]), // the violation on the desk, in the place of the list
    none: document.querySelector("#no-apartment")?.textContent ?? null, focus: document.activeElement.dataset?.violation ?? document.activeElement.id, height: document.documentElement.scrollHeight,
    width: document.documentElement.scrollWidth, live: document.querySelector("#answer").getAttribute("aria-live") };
});
const card = (page, id) => page.locator(`[data-violation="${id}"]`).evaluate((li) => ({
  due: li.querySelector(".due").textContent, colour: getComputedStyle(li.querySelector(".due")).color, overdue: li.hasAttribute("data-overdue"), grey: getComputedStyle(li.querySelector(".v-record")).color,
  text: li.innerText.replace(/\s+/g, " "), plan: Boolean(li.querySelector("button[data-plan]")), reason: li.querySelector(".reason")?.textContent ?? null, marked: li.hasAttribute("data-selected"),
  inSight: (() => { const { top, bottom } = li.getBoundingClientRect(); return top < innerHeight && bottom > 0; })() }));
const ownFirst = (l, name) => {
  const others = l.places.findIndex((place) => place !== name);
  return others > 0 && !l.places.slice(others).includes(name);
};

export function listCases(h) {
  const { MAIN, copy, BROWSER } = h;
  const { made } = byHand(h);
  const listed = (run) => made((open) => run((options) => open(null, { own: false, width: 1366, ...options }).then(({ page }) => page)));
  // The first building of the copy with from..to violations of which is(building) is true.
  const find = (what, [from, to], is) => inCopy(copy, what, (row) => row.violations >= from && row.violations <= to, is);
  const found = {};
  // A building that its address alone finds, with violations in apartments of a number and a letter and in no other kind of place, more
  // than the list shows at first.
  const long = () => (found.long ??= find("long list with apartments", [60, 200], async (b) => b.violations.every((v) => at(v) === "" || UNIT.test(at(v))) && /(STREET|AVENUE)$/.test(b.address.streetname)
    && b.violations.some((v) => v.plan.offered) && b.violations.some((v) => !v.plan.offered) && apartmentOf(b) && (await copy.find(typed(b))).hits.length === 1));
  // An apartment of it that has more than one violation and fewer than the list shows at first, and is not the first one there.
  const apartmentOf = (b) => {
    const times = Map.groupBy(b.violations.filter((v) => UNIT.test(at(v))), at);
    return [...times].find(([, own]) => own.length > 1 && own.length < FIRST_ROWS)?.[0];
  };
  // A violation past its date whose owner reported it in time, and in the same list one past its date with no such report.
  const inTime = () => (found.inTime ??= find("violation reported in time", [2, 60], (b) => b.violations.some((v) => v.reportedInTime) && b.violations.some((v) => v.overdue)));
  const unnamed = () => (found.unnamed ??= find("violation whose apartment only the text names", [2, 200], (b) => b.violations.some((v) => v.plan.reason === UNNAMED_APARTMENT) && b.violations.some((v) => v.plan.offered && !at(v))));
  const cases = {};

  // An address with an apartment, written in every way, finds the building, with that apartment picked and its violations first; one that no violation names is said.
  cases["list-apartment"] = listed(async (open) => {
    const b = await long();
    const [address, apartment, zip] = [typed(b), apartmentOf(b), b.address.zip];
    const name = `Apartment ${apartment}`;
    const page = await open();
    await show(page, address);
    const whole = await list(page);
    const seen = [];
    for (const text of [`${address} Apt ${apartment}`, `${address} #${apartment}, New York ${zip}`, `${address}, apartment ${apartment.toLowerCase()}`, `${address} Unit ${apartment}`, `${address},Apt${apartment}`, `${address} ${apartment}`]) {
      await show(page, text);
      const l = await list(page);
      seen.push([text, l.building === b.id && equal(sorted(l.all), sorted(whole.all)) && ownFirst(l, name) && equal([l.choice.label, l.choice.value, l.none], ["Your apartment", name, null]) && await page.inputValue("#q") === text]);
    }
    // A numbered street, and an apartment that no violation there names.
    const numbered = await find("list on a numbered street", [3, 60], async (x) => x.violations.every((v) => UNIT.test(at(v))) && /^(EAST|WEST) \d+ STREET$/.test(x.address.streetname) && (await copy.find(typed(x))).hits.length === 1);
    const missing = ["4B", "9Z", "8Y", "7X"].find((a) => !numbered.violations.some((v) => at(v) === a));
    await show(page, `${typed(numbered)} ${missing}`);
    const l = await list(page);
    const since = shortDate(copy.meta.scope_cutoff, copy.today());
    return [
      [`${b.label}: ${whole.all.length} violations`, whole.building === b.id && whole.all.length === b.violations.length],
      ...seen.map(([text, ok]) => [`"${text}": the same building, ${name} picked and its violations first, the text left as typed`, ok]),
      [`"${typed(numbered)} ${missing}": ${l.choice.value}, "${l.none}"`, l.building === numbered.id && l.choice.value === "All apartments" && l.none === `No violation in this list names apartment ${missing}. Violations due before ${since} are only on the city's page.`],
    ];
  });

  // One address, two buildings: the apartment is picked in the second one, too.
  cases["list-two-buildings"] = listed(async (open) => {
    await copy.loadBuildings();
    let text = null;
    const names = new Set();
    for (const x of copy.list) {
      const address = `${x.hn} ${copy.streetNames[x.street]}`;
      const hits = names.has(address) ? [] : copy.suggest(address).filter((hit) => hit.fit > 0);
      names.add(address);
      if (hits.length < 2) continue;
      const [one, two] = await Promise.all(hits.slice(0, 2).map((hit) => copy.building(hit)));
      const both = one.violations.map(at).find((a) => UNIT.test(a) && two.violations.some((v) => at(v) === a));
      if (both) { text = `${address} #${both}`; break; }
    }
    if (!text) throw new Error("The copy has no address of two buildings with the same apartment in both.");
    const name = `Apartment ${text.split("#")[1]}`;
    const page = await open();
    await show(page, text);
    const one = await list(page);
    await page.click("[data-hit]");
    await page.waitForFunction((id) => document.querySelector("[data-building]")?.dataset.building !== id, one.building);
    const two = await list(page);
    return [[one, "the first"], [two, "the second"]].map(([l, which]) => [`"${text}", ${which} building (${l.heading}): ${l.places[0]}, ${l.choice.value}`, l.places[0] === name && l.choice.value === name]);
  });

  // A street that is not in the copy is said to be that, and not to have no violations; a known street with no such building has the words it had.
  cases["list-no-street"] = listed(async (open) => {
    const page = await open();
    const seen = [];
    for (const text of ["1520 Sheriden Ave", "25 Pel St", "1520 Sheriden Ave Apt 2E, Bronx"]) {
      await show(page, text);
      seen.push([text, (await list(page)).notFound]);
    }
    await show(page, "350 5th Ave, Manhattan");
    const { notFound } = await list(page);
    return [...seen.map(([text, said]) => [`"${text}": ${said}`, said === "No street by this name is in this copy. Check the spelling."]),
      [`"350 5th Ave, Manhattan": ${notFound}`, /^No building is listed under this address in this copy \(violations with a date to correct from /.test(notFound)]];
  });

  // A long list shows ten violations and Show all; a short one all of them and no button.
  cases["list-ten"] = listed(async (open) => {
    const b = await long();
    const few = await find("short list", [2, FIRST_ROWS], () => true);
    const page = await open();
    await show(page, b.label);
    const short = await list(page);
    await page.focus("#show-all");
    await page.keyboard.press("Enter");
    const whole = await list(page);
    await page.waitForFunction(() => document.querySelector("#answer").getAttribute("aria-live") === "polite");
    await show(page, few.label);
    const other = await list(page);
    return [
      [`${b.label}: ${short.seen.length} of ${short.all.length} in sight, "${short.button}"`, short.all.length === b.violations.length && equal(short.seen, short.all.slice(0, FIRST_ROWS)) && short.button === `Show all ${short.all.length}`],
      [`Show all by the keyboard: all of them, no button, the focus on the first new one, not read aloud whole (${whole.live})`, equal([whole.seen, whole.button, whole.focus, whole.live], [whole.all, null, whole.all[FIRST_ROWS], "off"])],
      [`the page is ${short.height} px high instead of ${whole.height}`, short.height * 3 < whole.height],
      [`${few.label}: all ${other.all.length}, no button`, other.all.length === few.violations.length && equal([other.seen, other.button], [other.all, null])],
    ];
  });

  // The apartment picked over the list: its violations first, the list still short; All apartments gives the order back; on a phone nothing scrolls sideways.
  cases["list-choice"] = listed(async (open) => {
    const b = await long();
    const label = `Apartment ${apartmentOf(b)}`;
    const page = await open();
    const pick = async (name) => { await page.selectOption("#your-apartment", { label: name }); return list(page); };
    await show(page, b.label);
    const plainList = await list(page);
    const own = await pick(label);
    const back = await pick("All apartments");
    await page.click("#show-all");
    const whole = await pick(label);
    await page.setViewportSize({ width: 390, height: 844 });
    await show(page, `${typed(b)} Apt ${apartmentOf(b)}`);
    const phone = await list(page);
    const { options } = plainList.choice;
    return [
      [`the choice: ${options.length} places, each once`, options[0] === "All apartments" && new Set(options).size === options.length],
      [`${label}: ${own.places.slice(0, 4).join(", ")}, ${own.seen.length} in sight, "${own.button}"`, ownFirst(own, label) && own.seen.length === FIRST_ROWS && own.button === plainList.button && equal(sorted(own.all), sorted(plainList.all))],
      ["All apartments gives the order back", equal(back.all, plainList.all)],
      ["a list that was opened stays open", whole.seen.length === plainList.all.length],
      [`on a phone: ${phone.choice.value}, ${phone.width} px wide`, phone.choice.value === label && phone.width === 390],
    ];
  });

  // The violation of the board is in sight in a folded list although it is not among the first ten: by the page's address, after the same
  // search and after another one is planned.
  cases["list-planned"] = listed(async (open) => {
    const b = await long();
    const page = await open();
    const planned = async (id) => { await page.click(`button[data-plan="${id}"]`); await page.waitForSelector("#board:not([hidden])"); };
    // With a repair planned the list is folded to its violation: the link over it opens the list whole.
    await show(page, b.label);
    await page.click("#show-all");
    const { all } = await list(page);
    const [far, farther] = await page.evaluate(() => [...document.querySelectorAll("#answer button[data-plan]")].map((x) => x.dataset.plan).slice(-2));
    await planned(far);
    await page.reload();
    await page.waitForSelector("#board:not([hidden])");
    const board = await list(page);
    await show(page, b.label);
    const again = await list(page);
    const near = again.all.find((id) => again.seen.includes(id) && b.violations.find((v) => v.id === id).plan.offered);
    await planned(near);
    const other = await list(page);
    await page.click("#plan-list");
    await planned(farther);
    const last = await list(page);
    const ten = all.slice(0, FIRST_ROWS);
    return [
      [`the violation is the ${all.indexOf(far) + 1}th of ${all.length}`, all.indexOf(far) >= FIRST_ROWS],
      ["by the page's address: on the desk, in the place of the list", equal([board.seen, board.desk, board.marked], [[], [far], [far]])],
      ["the same search: the first ten, and the violation of the board", equal([again.seen, again.marked, again.button], [[...ten, far], [far], `Show all ${all.length}`])],
      ["another one planned: that one is on the desk", equal([other.seen, other.desk, other.marked], [[], [near], [near]])],
      ["and a third one", equal([last.seen, last.desk, last.marked], [[], [farther], [farther]])],
    ];
  });

  // The examples of the day and the example run: a short list with their violation in it; Exit gives the visitor's own list back, its apartment picked.
  cases["list-examples"] = listed(async (open) => {
    const b = await long();
    const page = await open();
    const buttons = page.locator("#examples button");
    await buttons.nth(2).waitFor({ state: "attached" });
    const out = [];
    for (const i of [0, 1, 2]) {
      await pressExample(page, i);
      await page.waitForSelector('body[data-answered="found"] #answer [data-selected]');
      const l = await list(page);
      const place = l.all.indexOf(l.marked[0]);
      const { inSight } = await card(page, l.marked[0]);
      out.push([`example ${i + 1}, ${l.heading}: its violation, the ${place + 1}th of ${l.all.length}, is in sight`, l.marked.length === 1 && inSight && equal(l.seen, place < FIRST_ROWS ? l.all.slice(0, FIRST_ROWS) : [...l.all.slice(0, FIRST_ROWS), l.marked[0]])]);
    }
    await show(page, `${typed(b)} Apt ${apartmentOf(b)}`);
    const before = await list(page);
    const sends = () => page.locator("[data-send]").count();
    const sent = await sends();
    await page.evaluate(() => { location.hash = "#recorded-run"; });
    await page.waitForFunction(() => document.body.dataset.example === "on");
    const run = await list(page);
    const inRun = await sends();
    await page.click("#leave-example");
    await page.waitForFunction(() => document.body.dataset.example !== "on");
    const after = await list(page);
    const backSends = await sends();
    await page.selectOption("#your-apartment", { label: "All apartments" });
    return [...out,
      [`the example run: its violation on the desk in the place of the list, and nothing to send a landlord (${inRun})`, !run.seen.length && equal(run.desk, run.marked) && run.marked.length === 1 && inRun === 0],
      ["Exit gives the visitor's list back with its apartment picked, and the lines for the tenant", equal([after.all, after.seen, after.choice, after.button], [before.all, before.seen, before.choice, before.button]) && sent > 0 && backSends === sent],
      ["and the choice still works", !equal((await list(page)).all, before.all)],
    ];
  });

  // A floor, the basement, the rear or a suite in the address, and house numbers such as 168 1/2.
  cases["list-address-forms"] = listed(async (open) => {
    const b = await long();
    const page = await open();
    const out = [];
    for (const form of ["2nd Floor", "Fl 2", "Basement", ", Rear", `Ste ${apartmentOf(b)}`]) {
      const text = `${typed(b)}${form.startsWith(",") ? "" : " "}${form}`;
      await show(page, text);
      const l = await list(page);
      out.push([`"${text}": ${l.heading}`, l.building === b.id && (form.startsWith("Ste") || l.choice.value === "All apartments")]);
    }
    // A floor that no record of the building is on is said not to be in the list, as an apartment is; one that has a record is not.
    const floors = (x) => new Set(x.violations.map((v) => Number(v.story)));
    const [missing, there] = [40, Math.max(...floors(b))];
    for (const [floor, said] of [[missing, `No violation in this list names the ${missing}th floor. Violations due before ${shortDate(copy.meta.scope_cutoff, copy.today())} are only on the city's page.`], [there, null]]) {
      await show(page, `${typed(b)} Floor ${floor}`);
      const { none } = await list(page);
      out.push([`"Floor ${floor}": ${none}`, none === said]);
    }
    const odd = copy.list.filter((x) => / 1\/2$| REAR$|-[A-Z]\d+$/.test(x.hn)).slice(0, 12);
    const missed = [];
    for (const x of odd) {
      const text = `${x.hn} ${copy.streetNames[x.street]}`;
      await show(page, text);
      if (!(await list(page)).heading.startsWith(text)) missed.push(text);
    }
    return [...out, [`house numbers with a part of a number or a letter, ${odd.length}: ${missed.join("; ") || "all found"}`, odd.length > 0 && !missed.length]];
  });

  // Reported by the owner no later than the date: in grey and not among the overdue ones.
  cases["record-in-time"] = listed(async (open) => {
    const b = await inTime();
    const page = await open();
    await show(page, b.label);
    if (await page.locator("#show-all").count()) await page.click("#show-all");
    const inTimeCard = await card(page, b.violations.find((v) => v.reportedInTime).id);
    const late = await card(page, b.violations.find((v) => v.overdue).id);
    const counted = await page.evaluate(() => ({ said: Number([...document.querySelectorAll(".counts li")].find((li) => /overdue/.test(li.textContent)).querySelector("b").textContent), red: document.querySelectorAll(".violation[data-overdue]").length,
      words: [...document.querySelectorAll(".violation .due")].filter((d) => d.textContent.startsWith("overdue")).length }));
    const DATE = "[A-Z][a-z]{2} \\d{1,2}(?:, \\d{4})?";
    return [
      [`${b.label}: ${inTimeCard.due}`, new RegExp(`^was due ${DATE} · the owner reported it corrected on ${DATE}$`).test(inTimeCard.due) && !inTimeCard.overdue && inTimeCard.colour === inTimeCard.grey],
      [`with no such report: ${late.due}`, new RegExp(`^overdue \\d+ days? · was due ${DATE}$`).test(late.due) && late.overdue && late.colour !== inTimeCard.colour],
      [`the number of the overdue ones (${JSON.stringify(counted)})`, counted.said === counted.red && counted.said === counted.words],
    ];
  });

  // Only the city's text names the apartment: no visit, and why; a public hall of the same building keeps its button.
  cases["record-unnamed-apartment"] = listed(async (open) => {
    const b = await unnamed();
    const { id } = b.violations.find((v) => v.plan.reason === UNNAMED_APARTMENT);
    const page = await open();
    await show(page, b.label);
    if (await page.locator("#show-all").count()) await page.click("#show-all");
    const c = await card(page, id);
    const hall = await card(page, b.violations.find((v) => v.plan.offered && !at(v)).id);
    await page.goto(`${MAIN}/?q=${encodeURIComponent(b.label)}&plan=${id}`);
    await page.waitForSelector("body[data-answered]");
    return [
      [`${b.label}, ${id}: ${c.text.slice(0, 160)}`, !c.plan && c.reason === "The city's text names an apartment, but the record's apartment field does not. No visit is planned here." && !/Whole building/.test(c.text)],
      ["a public hall there keeps its visit", hall.plan],
      ["the page's address with this violation opens no board", !await page.locator("#board").isVisible()],
    ];
  });

  // Under every violation, once: send it to the landlord, complain to 311, HPD's offices; no phone number.
  cases["record-tenant"] = listed(async (open) => {
    const page = await open();
    const out = [];
    for (const b of [await inTime(), await long(), await unnamed()]) {
      await show(page, b.label);
      const all = await page.evaluate(() => [...document.querySelectorAll("#answer [data-violation]")].map((li) => ({ id: li.dataset.violation, line: li.querySelector(".v-tenant")?.textContent.replace(/\s+/g, " ").trim() ?? "", links: [...li.querySelectorAll("a")].map((a) => a.href) })));
      const wrong = all.filter((c) => !c.line.startsWith("Tenant? Copy a message to your landlord") || c.links.filter((l) => l.startsWith(C311)).length !== 1 || c.links.filter((l) => l === OFFICES).length !== 1 || /\d{3}-\d{3}-\d{4}/.test(c.line));
      out.push([`${b.label}, ${all.length} violations${wrong.length ? `, not so: ${JSON.stringify(wrong[0])}` : ""}`, all.length === b.violations.length && !wrong.length]);
    }
    return out;
  });

  // What the page asks of the browser to send or copy a record is kept, and answers as given: clipboard "works" or "refused"; share
  // null (there is none), "works", "closed" (the visitor closes the sheet) or "refused".
  const sending = (clipboard, share = null, touch = false) => ({ init: [([clip, sheet, coarse]) => {
    window.sent = [];
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text) => { if (clip === "refused") throw new DOMException("Denied", "NotAllowedError"); window.sent.push({ copied: text }); } } });
    Object.defineProperty(navigator, "share", { configurable: true, value: !sheet ? undefined : async (data) => {
      if (sheet === "closed") throw new DOMException("Closed", "AbortError");
      if (sheet === "refused") throw new DOMException("Denied", "NotAllowedError");
      window.sent.push({ shared: data });
    } });
    // Browsers with no window answer (pointer: coarse) each in its own way: here it is as given.
    const real = window.matchMedia.bind(window);
    window.matchMedia = (q) => (q === "(pointer: coarse)" ? { matches: coarse, media: q, addEventListener() {}, removeEventListener() {} } : real(q));
  }, [clipboard, share, touch]] });

  // On a computer the record is copied with a link; the link opens the board on it, or, when no visit can be planned, the building with it in sight.
  cases["record-send"] = listed(async (open) => {
    const b = await long();
    const page = await open(sending("works"));
    const copied = async (id) => {
      await show(page, b.label);
      if (await page.isVisible("#show-all")) await page.click("#show-all");
      const line = page.locator(`[data-violation="${id}"] .v-tenant`);
      for (let i = 0; i < 2; i++) {
        await page.click(`[data-violation="${id}"] [data-send]`);
        await line.getByText("Copied. Paste it into a message to your landlord.").waitFor();
      }
      return { text: (await page.evaluate(() => window.sent[0].copied)).split("\n"), said: await line.getByText("Copied.").count() };
    };
    const [visit, none] = [b.violations.findLast((v) => v.plan.offered), b.violations.findLast((v) => !v.plan.offered)];
    // The page is left only when it has read its files: WebKit reports a file cut off by the way out as an error of the page.
    const leaveFor = async (url) => { await page.waitForLoadState("networkidle"); await page.goto(url); };
    const one = await copied(visit.id);
    await leaveFor(one.text[1]);
    await page.waitForSelector("#board:not([hidden])");
    const onBoard = await page.evaluate(async () => (await import("/js/page.js")).repair.violation.id);
    await leaveFor(`${MAIN}/`);
    const two = await copied(none.id);
    await leaveFor(two.text[1]);
    await page.waitForSelector(`[data-violation="${none.id}"][data-selected]`);
    const c = await card(page, none.id);
    const link = (id) => `${MAIN}/?${new URLSearchParams({ q: b.label, plan: id })}`;
    return [
      [`the text: ${one.text[0]}`, one.text[0].startsWith(`New York City has an open housing violation at ${b.label}, `) && one.text[0].includes(`: violation ${visit.id}, class ${visit.class} (${visit.classWord}). The city's order: “`)
        && /”\. The city's date to correct it is [A-Z][a-z]{2} \d{1,2}(, \d{4})?\. Please tell me when the repair visit will be\.$/.test(one.text[0])],
      [`the link: ${one.text[1]}`, one.text[1] === link(visit.id) && two.text[1] === link(none.id)],
      ["pressed twice, it is said once", one.said === 1 && two.said === 1],
      [`the link opens the board on the violation (${onBoard})`, onBoard === visit.id],
      ["with no visit to plan, the building with the violation marked and in sight, and no board", c.marked && c.inSight && !await page.locator("#board").isVisible()],
    ];
  });

  // On a phone the system's own sheet; closed by the visitor, nothing is said; refused, the record is copied, and without that the link is shown.
  cases["record-share-phone"] = listed(async (open) => {
    const b = await inTime();
    const { id } = b.violations.find((v) => v.reportedInTime);
    const out = [];
    for (const [share, clipboard, expected] of [["works", "works", "shared"], ["closed", "works", "nothing"], ["refused", "works", "copied"], [null, "refused", "link"]]) {
      const page = await open({ width: 390, height: 844, ...sending(clipboard, share, true), device: { hasTouch: true, ...(BROWSER === "firefox" ? {} : { isMobile: true }) } });
      await show(page, b.label);
      if (!await page.locator(`[data-violation="${id}"]`).isVisible()) await page.click("#show-all");
      const button = page.locator(`[data-violation="${id}"] [data-send]`);
      await (BROWSER === "firefox" ? button.click() : button.tap());
      await page.waitForTimeout(300);
      const { sent, line, href, width } = await page.evaluate((v) => {
        const p = document.querySelector(`[data-violation="${v}"] .v-tenant`);
        return { sent: window.sent, line: p.textContent, href: [...p.querySelectorAll("a")].at(-1).href, width: document.documentElement.scrollWidth };
      }, id);
      const said = plain(line);
      const ok = { shared: () => sent[0].shared.text.startsWith(`New York City has an open housing violation at ${b.label}`) && / If it is not corrected, please tell me when /.test(sent[0].shared.text) && said.startsWith("Tenant? Send this record to your landlord") && sent[0].shared.url.endsWith(`&plan=${id}`) && !/Copied/.test(said),
        nothing: () => !sent.length && !/Copied|Copy this/.test(said), copied: () => sent[0].copied.endsWith(`&plan=${id}`) && said.endsWith("Copied. Paste it into a message to your landlord."),
        link: () => said.endsWith("Copy this link: this record") && href.endsWith(`&plan=${id}`) }[expected];
      out.push([`the sheet ${share ?? "is not there"}, the clipboard ${clipboard}: ${said.slice(-60)}`, ok() && width === 390]);
    }
    return out;
  });
  return cases;
}

// The cases address-…: an address that is not in the copy the way it was typed. A house number of Queens without its hyphen and a
// neighborhood after the street are read as they are meant, with no other site asked (address-forms). For any other one there is a button,
// "Look up this address with the city": until it is pressed nothing goes to New York City's address service, and then one request with the
// address alone (address-city-…); what the page says of each of the service's answers, and of none (address-city-says). The service is
// played here, in the form of its own answers; the buildings are looked for in the copy itself, so another day's copy gives other ones.
// Whatever address of the copy is typed, the answer has an order that a visit can be planned for, or says why not and what comes next (address-ends-…).
import { byHand, plain } from "./by-hand.mjs";
import { inCopy } from "./in-copy.mjs";
import { shortDate, shortStreet } from "../site/public/js/nyc-copy.js";

const SERVICE = "https://geosearch.planninglabs.nyc/v2/search";
const BUTTON = "#answer button[data-look-up]";
const HPD = "https://hpdonline.nyc.gov/hpdonline/";
const NOTE = "The button sends the address you typed, without the apartment, to New York City's address service (NYC GeoSearch), and nothing else.";
const UNIT = /^\d{1,2}[A-Z]$/; // an apartment such as 4B

const show = async (page, text) => {
  await page.evaluate(() => { delete document.body.dataset.answered; });
  await page.fill("#q", text);
  await page.click('#search button[type="submit"]');
  await page.waitForSelector("body[data-answered]");
};
const look = async (page) => {
  const seen = await page.evaluate(() => {
    const text = (selector) => document.querySelector(selector)?.textContent ?? "";
    return { heading: text("#answer h2"), building: document.querySelector("#answer [data-building]")?.dataset.building ?? null, answered: document.body.dataset.answered, foundAs: text("[data-found-as]"), notFound: text("[data-not-found]"),
      says: document.querySelector("[data-city-says]")?.dataset.citySays ?? "", words: text("[data-city-says]"), note: text("#answer .city-note"), links: [...document.querySelectorAll("#answer .city-lookup a")].map((a) => a.href), button: text("#answer button[data-look-up]"),
      own: document.querySelector("#your-apartment")?.selectedOptions[0].textContent ?? "", q: new URL(location.href).searchParams.get("q"), focus: document.activeElement.id || document.activeElement.dataset?.citySays || "", wide: document.documentElement.scrollWidth <= innerWidth };
  });
  for (const key of ["heading", "foundAs", "notFound", "words", "note"]) seen[key] = plain(seen[key]);
  return seen;
};
// An answer of the service: the addresses that it found, the likeliest first.
const answer = (...found) => ({ type: "FeatureCollection", features: found.map(({ number, street, boro, zip, bin }) => ({ type: "Feature", properties: { housenumber: number, street, borough: boro, postalcode: zip, addendum: { pad: { bin } } } })) });

export function addressCases(h) {
  const { copy, BROWSER } = h;
  const { made } = byHand(h);
  const phone = { hasTouch: true, ...(BROWSER === "firefox" ? {} : { isMobile: true }) };
  const since = shortDate(copy.meta.scope_cutoff, copy.today());
  const NONE = `No building is listed under this address in this copy (violations with a date to correct from ${since} on). This does not mean it has none: the city lists some buildings under another street or number, and older violations are only on the city's page.`;
  // A page with the service played: state.says is its next answer, a status, or null for none at all; asked, the requests that reached it.
  const withService = (run) => made((open) => run(async ({ width = 1366, height = 768, device = {} } = {}) => {
    const asked = [];
    const state = { says: answer() };
    const { page } = await open(null, { own: false, width, height, device, routes: (context) => context.route((url) => url.href.startsWith(SERVICE), async (route) => {
      const request = route.request();
      const headers = await request.allHeaders().catch(() => request.headers());
      asked.push({ text: new URL(request.url()).searchParams.get("text"), url: request.url(), referer: headers.referer ?? null, cookie: headers.cookie ?? null });
      if (state.says === null) return undefined;
      const cors = { "access-control-allow-origin": "*" };
      return typeof state.says === "number" ? route.fulfill({ status: state.says, headers: cors, body: "busy" }) : route.fulfill({ json: state.says, headers: cors });
    }) });
    return { page, asked, state };
  }));
  // A building of Brooklyn with the city's number of the building and an apartment, and an address on its street that the copy has no
  // building under: as the second address of a building on a corner.
  let corner;
  const place = () => (corner ??= (async () => {
    const typedFor = (b) => `9999 ${shortStreet(b.address.streetname)}`;
    const building = await inCopy(copy, "building in Brooklyn with a number of the building", (row) => copy.boroOf(row) === "3", async (b) => /^3(?!0{6})\d{6}$/.test(b.address.bin) && b.violations.some((v) => UNIT.test(v.apartment?.trim() ?? ""))
      && (await copy.find(`${typedFor(b)}, Brooklyn`)).kind === "none");
    const { housenumber, streetname, zip, bin } = building.address;
    return { building, typed: typedFor(building), apartment: building.violations.map((v) => v.apartment?.trim() ?? "").find((a) => UNIT.test(a)), at: `${housenumber} ${streetname}, Brooklyn ${zip}`,
      same: { number: "9999", street: streetname, boro: "Brooklyn", zip, bin }, zip, street: streetname };
  })());
  const cases = {};

  cases["address-forms"] = withService(async (open) => {
    const { page, asked } = await open();
    const out = [];
    const alone = async (b) => (await copy.find(`${b.address.housenumber} ${b.address.streetname}`)).hits?.length === 1;
    const queens = await inCopy(copy, "building of Queens with a hyphen in its number", (row) => copy.boroOf(row) === "4" && /^\d{2,3}-\d{2}$/.test(row.hn), async (b) => /^\d+ (STREET|AVENUE)$/.test(b.address.streetname) && await alone(b));
    const brooklyn = await inCopy(copy, "building of Brooklyn that its address alone finds", (row) => copy.boroOf(row) === "3" && /^\d+$/.test(row.hn), async (b) => /^[A-Z]{6,} (ROAD|AVENUE|STREET)$/.test(b.address.streetname) && await alone(b));
    const of = ({ address }) => `${address.housenumber} ${shortStreet(address.streetname)}`;
    for (const [what, typed, b, foundAs] of [
      ["Queens without the hyphen", `${of(queens).replace("-", "")}, Queens`, queens, `Showing ${queens.address.housenumber} ${queens.address.streetname}, Queens: house numbers in Queens are written with a hyphen.`],
      ["Queens as the city writes it", `${of(queens)}, Queens`, queens, ""], ["a neighborhood after the street", `${of(queens)} Corona`, queens, ""], ["a neighborhood of two words", `${of(brooklyn)} Prospect Heights`, brooklyn, ""],
    ]) {
      await show(page, typed);
      const seen = await look(page);
      out.push([`${what}, "${typed}": ${seen.heading || seen.notFound} ${seen.foundAs}`, seen.building === b.id && seen.foundAs === foundAs]);
    }
    return [...out, [`the city's address service was not asked (${asked.length})`, !asked.length]];
  });

  for (const [width, height, device] of [[1366, 768, {}], [390, 844, phone]]) {
    const touch = width < 500;
    cases[`address-city-${width}`] = withService(async (open) => {
      const { building, typed, apartment, at, same } = await place();
      const { page, asked, state } = await open({ width, height, device });
      const text = `${typed} Apt ${apartment}, Brooklyn`;
      await show(page, text);
      const none = await look(page);
      // Everything short of the press: more typing, the page loaded again on this address, and the site's own action in the chat.
      await page.locator("#q").pressSequentially(" 1", { delay: 20 });
      await page.reload();
      await page.waitForSelector("body[data-answered]");
      const chat = await page.evaluate(async (address) => {
        const { openViolations } = await import("/js/open-violations.js"), { copy: own } = await import("/js/page.js");
        return (await openViolations(own, { address })).answer;
      }, `${typed}, Brooklyn`);
      const before = asked.length;
      state.says = answer(same);
      await page.locator(BUTTON)[touch ? "tap" : "click"]();
      await page.waitForSelector("#answer [data-building]");
      const found = await look(page);
      const coarse = await page.evaluate(() => matchMedia("(pointer: coarse)").matches);
      await page.reload();
      await page.waitForSelector("#answer [data-building]");
      const again = await look(page);
      return [
        [`"${text}": ${none.notFound}`, none.notFound === NONE && none.answered === "none"],
        [`the button, the city's own page and what goes out: ${none.button} | ${none.links} | ${none.note}`, none.button === "Look up this address with the city" && none.links.join() === HPD && none.note === NOTE && none.wide],
        [`the site's own action answers in the same words, and nothing has gone to the service before the press (${before})`, chat === NONE && before === 0],
        [`one request, the address without the apartment, no address of this page and no cookie: ${JSON.stringify(asked)}`, asked.length === 1 && asked[0].text === `${typed}, Brooklyn` && !asked[0].referer && !asked[0].cookie],
        [`the building is open under its own address: ${found.heading}. ${found.foundAs}`, found.building === building.id && found.own === `Apartment ${apartment}` && found.wide
          && found.foundAs === `The city's address service says ${typed}, Brooklyn is the building at ${at}. Its violations are listed under that address.`],
        [`the focus is ${coarse ? "not in the address, for the phone's keyboard" : "in the address"} (${found.focus})`, (found.focus === "q") === !coarse],
        [`loaded again it is the building's own address (${again.q}), and nobody is asked`, again.building === building.id && again.q === building.label && again.foundAs === "" && asked.length === 1],
      ];
    });
  }

  cases["address-city-says"] = withService(async (open) => {
    const { building, typed, at, same, zip, street } = await place();
    const { page, asked, state } = await open();
    const text = `${typed}, Brooklyn`;
    const out = [];
    const press = async (says, kind) => {
      state.says = says;
      await page.click(BUTTON);
      await page.waitForSelector(`[data-city-says="${kind}"]`, { timeout: 8000 });
      return look(page);
    };
    await show(page, text);
    const known = await press(answer({ ...same, bin: "3999999" }), "known");
    out.push([`a building that the copy has nothing of: ${known.words}`, known.links.join() === HPD && known.focus === "known" && known.note === ""
      && known.words === `The city knows this address as 9999 ${street}, Brooklyn ${zip}. This copy has no violation of that building with a date to correct from ${since} on: it may have none, or only older ones. HPD Online lists every one.`]);
    const UNKNOWN = "New York City's address service does not know this address. Check the spelling, or search HPD Online.";
    await show(page, text);
    const like = await press(answer({ ...same, number: "99" }), "unknown");
    await show(page, "1 Nosuch Corner Street, Brooklyn");
    const noStreet = await look(page);
    const unknown = await press(answer(), "unknown");
    out.push([`an address like the typed one is not taken for it: ${like.words}`, like.words === UNKNOWN && like.links.join() === HPD], [`the button stands under a street that the copy does not have, too: ${noStreet.notFound} ${unknown.words}`, /^No street by this name is in this copy\. Check the spelling\./.test(noStreet.notFound) && unknown.words === UNKNOWN]);
    const SILENT = "New York City's address service did not answer. Try again, or search HPD Online.";
    await show(page, text);
    const refused = await press(503, "silent");
    state.says = answer(same);
    await page.click(BUTTON); // Try again
    await page.waitForSelector("#answer [data-building]", { timeout: 8000 });
    const again = await look(page);
    out.push([`refused: ${refused.words}`, refused.words === SILENT && refused.button === "Try again"], [`and Try again asks once more: ${again.heading}`, again.building === building.id && again.foundAs.includes(at)]);
    await show(page, text);
    const from = Date.now();
    const waited = await press(null, "waiting");
    await page.waitForSelector('[data-city-says="silent"]', { timeout: 8000 });
    const ms = Date.now() - from;
    out.push([`no answer in ${ms} ms, "${waited.words}" meanwhile: ${(await look(page)).words}`, ms > 4500 && ms < 7000 && waited.words === "Asking New York City's address service…" && (await look(page)).words === SILENT]);
    // An answer to an address that the visitor has left, and marks in the address.
    await show(page, `${typed} "><img src=x onerror=alert(1)>, Brooklyn`);
    const marks = await page.locator("#answer img").count();
    return [...out, [`marks in the address stay text (${marks})`, marks === 0], [`one request a press (${asked.length})`, asked.length === 6]];
  });

  // No address ends the way: twenty taken at random from the copy, five of buildings that have nothing to plan a visit for, and one that the copy
  // does not have, as somebody typed it. Each ends in an order with its button in sight, or in a reason with a button that goes on; and of
  // the first two of the others that button is pressed, to the board. The seed is the day of the copy: another copy has other addresses.
  const ends = (page) => page.evaluate(() => {
    const seen = (el) => Boolean(el?.checkVisibility());
    const text = (el) => (seen(el) ? el.innerText.replace(/\s+/g, " ").trim() : "");
    return { plans: [...document.querySelectorAll("#answer button[data-plan]")].filter(seen).length, why: text(document.querySelector("#answer .no-visit > p, #answer [data-not-found]")),
      reasons: [...document.querySelectorAll("#answer [data-violation]")].filter(seen).filter((row) => !row.querySelector("button[data-plan]")).every((row) => row.querySelector(".reason, .v-said p")), nearest: text(document.querySelector("#answer .nearby")),
      next: [...document.querySelectorAll("#answer [data-nearest], #answer .nearby [data-example], #answer .not-found [data-example]")].filter(seen).length, wide: document.documentElement.scrollWidth - innerWidth };
  });
  const NEAREST = "The nearest address on this street with an order that a visit can be planned for: ";
  for (const [width, height, device] of [[1366, 768, {}], [390, 844, phone]]) {
    cases[`address-ends-${width}`] = withService(async (open) => {
      const { page, state } = await open({ width, height, device });
      await copy.loadBuildings();
      let seed = Number(copy.meta.scope_cutoff.replaceAll("-", ""));
      const random = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
      const [some, bare] = [[], []];
      while (some.length < 20 || bare.length < 5) {
        const building = await copy.building(copy.list[Math.floor(random() * copy.list.length)]);
        if (some.length < 20) some.push(building);
        else if (!building.counts.planable) bare.push(building);
      }
      const out = [];
      const count = { order: 0, reason: 0 };
      let went = 0;
      for (const { label } of [...some, ...bare]) {
        await show(page, label);
        await page.waitForTimeout(250);
        const seen = await ends(page);
        count[seen.plans ? "order" : "reason"] += 1;
        const ok = (seen.plans > 0 && !seen.why) || (/^No visit can be planned at this address from this copy: (?:the violation|each of the \d+ violations) below says why\.$/.test(seen.why) && seen.reasons && seen.next > 0);
        if (!ok || seen.wide > 0) out.push([`${label}: ${JSON.stringify(seen)}`, false]);
        if (seen.plans || went === 2 || !seen.nearest.startsWith(NEAREST)) continue;
        went += 1;
        const to = seen.nearest.slice(NEAREST.length);
        await page.click("#answer [data-nearest]");
        await page.waitForFunction((words) => document.querySelector("#answer [data-building]")?.textContent === words, to, { timeout: 5000 });
        await page.locator("#answer [data-selected] button[data-plan]").click();
        await page.waitForSelector("#board:not([hidden])");
        const planned = await page.evaluate(async () => (await import("/js/page.js")).repair.building.label);
        out.push([`from ${label} to ${to}, and its order is on the board`, planned === to]);
        await page.goto(page.url().split("?")[0]);
        await page.waitForSelector("body[data-ready]");
      }
      out.unshift([`${some.length} addresses at random and ${bare.length} with nothing to plan: ${count.order} end in an order, ${count.reason} in a reason with a way on`, count.order > 0 && count.reason >= 5 && count.order + count.reason === 25 && went > 0]);
      // The address is not in the copy, and the city's service knows it: the reason stands, and under it the way on.
      await show(page, "350 East 137th St");
      if ((await look(page)).notFound) {
        await page.waitForSelector("#answer [data-nearest]", { timeout: 5000 });
        const first = await ends(page);
        state.says = answer({ number: "350", street: "EAST 137 STREET", boro: "Bronx", zip: "10454", bin: "2093915" });
        await page.click(BUTTON);
        await page.waitForSelector('[data-city-says="known"]', { timeout: 8000 });
        const known = await ends(page);
        await page.click("#answer [data-nearest]");
        await page.locator("#answer [data-selected] button[data-plan]").waitFor();
        const there = await look(page);
        out.push([`350 East 137th St: ${first.nearest}; and once the city has said that it knows it: ${known.nearest}`, first.nearest.startsWith(NEAREST) && known.nearest === first.nearest],
          [`its button opens that building: ${there.heading}`, first.nearest.endsWith(there.heading) && there.q === there.heading]);
      } else out.push(["350 East 137th St is in this copy, and ends as the others", (await ends(page)).plans + (await ends(page)).next > 0]);
      return out;
    });
  }
  return cases;
}

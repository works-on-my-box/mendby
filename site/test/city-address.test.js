// The city's own address service (js/city-address.js, NycCopy.atCity): what it is sent, which of its answers is the typed
// address, the building of the copy it leads to, and what the page says. The answers are as the service gave them on
// Dec 26, 2026; nobody is asked here.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { ADDRESS_SERVICE, askCity, CITY_BUTTON, CITY_NOTE, cityWords } from "../public/js/city-address.js";
import { withoutApartment } from "../public/js/nyc-copy.js";
import { withStreets } from "./records.js";

const place = (housenumber, street, borough, postalcode, bin) => ({ type: "Feature", properties: { layer: "venue", name: `${housenumber} ${street}`, housenumber, street, postalcode, borough, confidence: 0.8, match_type: "fallback", ...(bin ? { addendum: { pad: { bbl: "1", bin, version: "26d" } } } : {}) } });
const ANSWERS = {
  "600 W 140th St": [place("600", "WEST 140 STREET", "Manhattan", "10031", "1062311"), place("140", "WEST 140 STREET", "Manhattan", "10030", "1060056")],
  "1915 Billingsley Ter": [place("1915", "BILLINGSLEY TERRACE", "Bronx", "10453", "2009112"), place("1885", "BILLINGSLEY TERRACE", "Bronx", "10453", "2009106")],
  "5525 98 St, Queens": [place("5525", "98 STREET", "Queens", "11368", "4431634"), place("5525", "98 PLACE", "Queens", "11368", "4431637")],
  "1520 Sedgwik Ave, Bronx": [place("1520", "METROPOLITAN AVENUE", "Bronx", "10462", "2096750"), place("1520", "PAULDING AVENUE", "Bronx", "10461", "2044014")],
  "99999 Broadway, Manhattan": [place("2575", "B'WAY", "Manhattan", "10025", "1056068"), place("2575", "BROADWAY", "Manhattan", "10025", "1056068")],
  "350 5th Ave": [place("350", "5 AVENUE", "Manhattan", "10118", "1015862"), place("350A", "5 AVENUE", "Manhattan", "10118", "1015862")],
};
// The copy: its buildings under the one address they are listed at. A ZIP code's violations may be in more files than one.
const STREETS = {
  "BROADWAY": [["1-10031-1", "3500", "1062399", 5], ["1-10031-2", "3427", "1062311", 77]], "WEST BURNSIDE AVENUE": [["2-10453", "170", "2009112", 22]], "98 STREET": [["4-11368", "55-25", "4431634", 4]],
  "WEST 140 STREET": [["1-10031-1", "602", "1000000", 1]], "5 AVENUE": [["1-10029", "1200", "", 3]], "GRAND CONCOURSE": [["2-10468", "2955", "2000000", 9]], "SEDGWICK AVENUE": [["2-10453", "1520", "2009000", 1]],
};
const asked = [];
const service = (typed, features = ANSWERS[typed]) => askCity(typed, { fetch: async (url, options) => { asked.push([url, options]); return new Response(JSON.stringify({ type: "FeatureCollection", features })); } });
const ask = async (copy, typed, features) => {
  const r = await copy.atCity(typed, await service(typed, features));
  return r && [r.at, r.hits.map((h) => h.label)];
};

test("the service gets the typed address and nothing else: no apartment, no cookie, not where it was typed", async () => {
  asked.length = 0;
  await service("600 W 140th St Apt 4B, Manhattan", []);
  const [[url, options]] = asked;
  assert.equal(url, `${ADDRESS_SERVICE}?text=600+W+140th+St%2C+Manhattan&size=2`);
  assert.deepEqual([options.credentials, options.referrerPolicy, options.method, options.headers, options.body], ["omit", "no-referrer", undefined, undefined, undefined]);
  for (const [typed, sent] of [["600 W 140th St", "600 W 140th St"], ["600 W 140th St, 2nd Floor, New York", "600 W 140th St, New York"], ["Apt 2E, 1520 Sheridan Ave, Bronx", "1520 Sheridan Ave, Bronx"], ["1520 Sheridan Ave #2E", "1520 Sheridan Ave"], ["1520 sheridan ave unit 2 bronx", "1520 sheridan ave bronx"]]) {
    assert.equal(withoutApartment(typed), sent, typed);
  }
});

test("a building listed under its other street, by the city's number of the building", async () => {
  const copy = await withStreets(STREETS);
  assert.deepEqual(await ask(copy, "600 W 140th St"), ["600 WEST 140 STREET, Manhattan 10031", ["3427 BROADWAY, Manhattan 10031"]]);
  assert.deepEqual(await ask(copy, "1915 Billingsley Ter"), ["1915 BILLINGSLEY TERRACE, Bronx 10453", ["170 WEST BURNSIDE AVENUE, Bronx 10453"]]);
  assert.deepEqual(await ask(copy, "5525 98 St, Queens"), ["55-25 98 STREET, Queens 11368", ["55-25 98 STREET, Queens 11368"]]);
  // As people write it: no kind of street, an apartment, a neighborhood, another ZIP code of the borough.
  for (const typed of ["600 w 140", "600 West 140 Street Apt 4B", "600 W 140th St 4B", "600 W 140th St Hamilton Heights", "600 W 140th St, New York, NY 10029"]) assert.deepEqual((await ask(copy, typed, ANSWERS["600 W 140th St"]))?.[1], ["3427 BROADWAY, Manhattan 10031"], typed);
  // Two buildings of the copy with one number: both, the one with more violations first.
  const twins = await withStreets({ "BROADWAY": [["1-10031", "3427", "1062311", 7]], "RIVERSIDE DRIVE": [["1-10031", "600", "1062311", 9]] });
  assert.deepEqual((await ask(twins, "600 W 140th St"))[1], ["600 RIVERSIDE DRIVE, Manhattan 10031", "3427 BROADWAY, Manhattan 10031"]);
});

test("a building that the copy has no number of, or one of zeros: by its house number and street", async () => {
  const copy = await withStreets(STREETS);
  // Typed with another ZIP code, so that the search of the page did not find it.
  for (const [typed, answer, label] of [["1200 5th Ave, NY 10031", place("1200", "5 AVENUE", "Manhattan", "10029", "1052000"), "1200 5 AVENUE, Manhattan 10029"], ["2955 Grand Concourse, NY 10453", place("2955", "GRAND CONCOURSE", "Bronx", "10468", "2000000"), "2955 GRAND CONCOURSE, Bronx 10468"]]) {
    assert.equal((await copy.find(typed)).kind, "none", typed);
    assert.deepEqual(await ask(copy, typed, [answer]), [label, [label]], typed);
  }
  // A number of zeros is no building's own: not every one that has it.
  assert.deepEqual(await ask(copy, "604 W 140th St", [place("604", "WEST 140 STREET", "Manhattan", "10031", "1000000")]), ["604 WEST 140 STREET, Manhattan 10031", []]);
});

test("an address the city knows and the copy does not have; one that the service answers only with others like it", async () => {
  const copy = await withStreets(STREETS);
  assert.deepEqual(await ask(copy, "350 5th Ave"), ["350 5 AVENUE, Manhattan 10118", []]);
  for (const typed of ["1520 Sedgwik Ave, Bronx", "99999 Broadway, Manhattan"]) assert.equal(await ask(copy, typed), null, typed);
  for (const typed of ["600 W 140th St, Brooklyn", "600 W 140th St, Bronx NY 10453", "601 W 140th St", "600 W 140th Pl", "600 E 140th St", "600 W 14th St"]) assert.equal(await ask(copy, typed, ANSWERS["600 W 140th St"]), null, typed);
  assert.equal(await ask(copy, "600 W 140th St", []), null);
  // The likeliest is not always the first one.
  assert.deepEqual((await ask(copy, "600 W 140th St", [...ANSWERS["600 W 140th St"]].reverse()))[1], ["3427 BROADWAY, Manhattan 10031"]);
});

test("no answer in time, a refusal or something else than answers: a rejection, for the page to say so", async () => {
  const never = (url, { signal }) => new Promise((resolve, reject) => signal.addEventListener("abort", () => reject(signal.reason)));
  const open = setTimeout(() => {}, 5000); // Node does not wait for the signal's own timer
  await assert.rejects(askCity("600 W 140th St", { fetch: never, wait: 50 }), { name: "TimeoutError" });
  clearTimeout(open);
  await assert.rejects(askCity("600 W 140th St", { fetch: async () => new Response("busy", { status: 503 }) }), /HTTP 503/);
  await assert.rejects(askCity("600 W 140th St", { fetch: async () => new Response("<html>") }));
  await assert.rejects(askCity("600 W 140th St", { fetch: async () => { throw new TypeError("Failed to fetch"); } }), /Failed to fetch/);
});

test("what the page says before the press and after it", () => {
  assert.equal(CITY_BUTTON, "Look up this address with the city");
  assert.equal(CITY_NOTE, "The button sends the address you typed, without the apartment, to New York City's address service (NYC GeoSearch), and nothing else.");
  assert.equal(cityWords.found("600 W 140th St", "3427 BROADWAY, Manhattan 10031"),
    "The city's address service says 600 W 140th St is the building at 3427 BROADWAY, Manhattan 10031. Its violations are listed under that address.");
  assert.equal(cityWords.known("2955 GRAND CONCOURSE, Bronx 10468", "Nov 26"), "The city knows this address as 2955 GRAND CONCOURSE, Bronx 10468. "
    + "This copy has no violation of that building with a date to correct from Nov 26 on: it may have none, or only older ones. HPD Online lists every one.");
  assert.equal(cityWords.unknown, "New York City's address service does not know this address. Check the spelling, or search HPD Online.");
  assert.equal(cityWords.silent, "New York City's address service did not answer. Try again, or search HPD Online.");
});

test("the service is asked in one place only: main.js, on the press of its button", () => {
  const root = new URL("../public/", import.meta.url);
  const scripts = readdirSync(root, { recursive: true }).filter((name) => /\.(js|html)$/.test(name));
  const naming = (re) => scripts.filter((name) => re.test(readFileSync(new URL(name, root), "utf8"))).sort();
  assert.deepEqual(naming(/geosearch\.planninglabs/), ["js/city-address.js"]);
  assert.deepEqual(naming(/city-address\.js"/), ["main.js"]);
  const main = readFileSync(new URL("main.js", root), "utf8");
  assert.deepEqual([main.match(/\baskCity\(/g).length, main.match(/\blookUp\(/g).length], [1, 2]); // in lookUp, which stands once more in the click
  assert.match(main, /if \(el\.matches\("button\[data-look-up\]"\)\) lookUp\(el\);/);
});

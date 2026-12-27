// An address that is not in the copy as it was typed: a number of Queens without its hyphen, a neighborhood written after the
// street with no comma, and what is said when no building is listed under it. On an invented list of streets, and on the
// full copy (dist/copy or COPY_DIR, see copy.test.js), where it is skipped without one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { notListed, numberFits, NycCopy } from "../public/js/nyc-copy.js";
import { openViolations } from "../public/js/open-violations.js";
import { withStreets } from "./records.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const COPY = path.resolve(process.env.COPY_DIR || path.join(ROOT, "dist/copy"));
const BRONX = "2-10453", BROOKLYN = "3-11209", QUEENS = "4-11368", MANHATTAN = "1-10031";
const STREETS = {
  "98 STREET": [[QUEENS, "55-25", "", 1, "55-25", "55-35"], [BROOKLYN, "215"]], "SUTPHIN BOULEVARD": [["4-11434", "125-34"]], "BROADWAY": [[MANHATTAN, "3427"], [QUEENS, "12-34"], [QUEENS, "40-15"]],
  "CORNELIA STREET": [["4-11385", "1671"]], "SEDGWICK AVENUE": [[BRONX, "1520"]], "RIVERSIDE DRIVE": [[MANHATTAN, "700"]], "PARK AVENUE": [[MANHATTAN, "100"], [BROOKLYN, "300"]], "BOWERY": [["1-10002", "1"]],
  "PITKIN AVENUE": [["3-11207", "2100"]], "FARMERS BOULEVARD": [["4-11412", "113-20"]], "AVENUE U": [[BROOKLYN, "2015"]],
};
const found = async (copy, text) => {
  const r = await copy.find(text);
  return r.kind === "found" ? [r.building.label, r.note] : [r.kind, r.street?.name ?? null];
};
const AT_98 = "55-25 (55-25–55-35) 98 STREET, Queens 11368";
const SHOWING = (address) => `Showing ${address}, Queens: house numbers in Queens are written with a hyphen.`;

test("a number of Queens typed without its hyphen: the building, and a line that says so", async () => {
  const copy = await withStreets(STREETS);
  for (const [text, building, address] of [
    ["5525 98 St, Queens", AT_98, "55-25 98 STREET"], ["5525 98th St", AT_98, "55-25 98 STREET"], ["5527 98 St, Corona, NY 11368", AT_98, "55-27 98 STREET"], ["5525 98 St, New York, NY", AT_98, "55-25 98 STREET"],
    ["12534 Sutphin Blvd, Jamaica, NY 11434", "125-34 SUTPHIN BOULEVARD, Queens 11434", "125-34 SUTPHIN BOULEVARD"], ["4015 Broadway, Queens", "40-15 BROADWAY, Queens 11368", "40-15 BROADWAY"], ["4015 Broadway", "40-15 BROADWAY, Queens 11368", "40-15 BROADWAY"],
  ]) assert.deepEqual(await found(copy, text), [building, SHOWING(address)], text);
  assert.equal((await copy.find("5525 98 St Apt 4B, Queens")).apartment, "4B");
  // With the hyphen, and where the city itself writes none, there is nothing to say.
  assert.deepEqual(await found(copy, "55-25 98 St, Queens"), [AT_98, null]);
  assert.deepEqual(await found(copy, "1671 Cornelia St, Queens"), ["1671 CORNELIA STREET, Queens 11385", null]);
});

test("no building of Queens in place of another borough's: the borough or the ZIP code is another one, or none is typed and that street goes as far there", async () => {
  const copy = await withStreets(STREETS);
  for (const text of ["5525 98 St, Brooklyn", "5525 98 St, NY 11209", "1234 Broadway", "1234 Broadway, Manhattan", "1234 Broadway, New York, NY", "5524 98 St, Queens", "5545 98 St, Queens", "525 98 St, Queens", "155250 98 St, Queens"]) {
    assert.deepEqual(await found(copy, text), ["none", null], text);
  }
  assert.deepEqual(await found(copy, "1234 Broadway, Queens"), ["12-34 BROADWAY, Queens 11368", SHOWING("12-34 BROADWAY")]);
});

test("a neighborhood after the street with no comma is left out; the number, the apartment, the borough and the ZIP code stay", async () => {
  const copy = await withStreets(STREETS);
  for (const [text, building, apartment = null] of [["55-25 98th St Corona", AT_98], ["55-25 98th St Corona Queens NY 11368", AT_98], ["55-25 98th St North Corona", AT_98], ["55-25 98 St Apt 4B Corona", AT_98, "4B"], ["55-25 98 St 4B Corona", AT_98, "4B"],
    ["125-34 Sutphin Blvd South Ozone Park", "125-34 SUTPHIN BOULEVARD, Queens 11434"], ["1520 Sedgwick Ave Morris Heights", "1520 SEDGWICK AVENUE, Bronx 10453"], ["3427 Broadway Upper West Side", "3427 BROADWAY, Manhattan 10031"],
    ["2100 Pitkin Ave East New York", "2100 PITKIN AVENUE, Brooklyn 11207"], ["113-20 Farmers Blvd St Albans", "113-20 FARMERS BOULEVARD, Queens 11412"], ["2015 Avenue U Sheepshead Bay", "2015 AVENUE U, Brooklyn 11209"]]) {
    const r = await copy.find(text);
    assert.deepEqual([r.building?.label, r.apartment, r.note], [building, apartment, null], text);
  }
  // Both at once; and the street found so, without the building.
  assert.deepEqual(await found(copy, "5525 98th St Corona"), [AT_98, SHOWING("55-25 98 STREET")]);
  assert.deepEqual(await found(copy, "9 Sedgwick Ave Morris Heights"), ["none", null]);
});

test("words that may be of the street's own name are not left out: another street is never opened", async () => {
  const copy = await withStreets(STREETS);
  for (const text of ["700 Riverside Drive West", "700 Riverside Dr Wst", "100 Park Ave South", "3427 Broadway Terrace", "3427 Broadway Terace", "1 Bowery Bay Blvd", "1520 Sedgwick Avenue Loop", "1520 Sedgwick Ave Extension", "1520 Sedgwick Ave Bridge","125-34 Sutphin Blvd SR East","1520 Sedgwick Place", "55-25 Corona",
    "1520 Sedgwick Ave one two three four"]) assert.deepEqual(await found(copy, text), ["no-street", null], text);
  // A slip in the street is asked about as before, not taken for a neighborhood.
  assert.deepEqual(await found(copy, "1520 Sedgwik Ave"), ["no-street", "SEDGWICK AVENUE"]);
});

test("a part of a borough, such as the South Bronx: the borough is read from it, and the side is not the street's when the copy has no such street there; the visitor is told", async () => {
  const copy = await withStreets({ ...STREETS, "EAST 179 STREET": [[BRONX, "225"]], "GERARD AVENUE": [[BRONX, "705"]], "ANDREWS AVENUE": [[BRONX, "1900"]], "ANDREWS AVENUE SOUTH": [[BRONX, "1665"]], "PARK AVENUE SOUTH": [[MANHATTAN, "300"]],
    "PARK AVENUE": [[MANHATTAN, "100"], [BROOKLYN, "300"], [BRONX, "3000"]], "BRONX PARK EAST": [[BRONX, "2100"]], "THOMPSON STREET": [["5-10304", "69", "", 9], [MANHATTAN, "69"]] });
  const SHOWN = (address, boro, street, area) => `Showing ${address}, ${boro}: this copy has no ${street} there, so “${area}” is read as the area.`;
  for (const [text, building, note] of [
    ["225 East 179 Street South Bronx", "225 EAST 179 STREET, Bronx 10453", SHOWN("225 EAST 179 STREET", "Bronx", "EAST 179 STREET SOUTH", "South Bronx")],
    ["225 E 179th St S Bronx NY 10453", "225 EAST 179 STREET, Bronx 10453", SHOWN("225 EAST 179 STREET", "Bronx", "EAST 179 STREET SOUTH", "South Bronx")],
    ["705 Gerard Ave West Bronx, NY", "705 GERARD AVENUE, Bronx 10453", SHOWN("705 GERARD AVENUE", "Bronx", "GERARD AVENUE WEST", "West Bronx")],
    ["215 98 St South Brooklyn", "215 98 STREET, Brooklyn 11209", SHOWN("215 98 STREET", "Brooklyn", "98 STREET SOUTH", "South Brooklyn")],
    // Park Avenue South is a street of Manhattan, and not of the Bronx.
    ["3000 Park Ave South Bronx", "3000 PARK AVENUE, Bronx 10453", SHOWN("3000 PARK AVENUE", "Bronx", "PARK AVENUE SOUTH", "South Bronx")],
    ["300 Park Ave South Manhattan", "300 PARK AVENUE SOUTH, Manhattan 10031", null],
    ["1665 Andrews Ave South Bronx", "1665 ANDREWS AVENUE SOUTH, Bronx 10453", null], ["2100 Bronx Park East Bronx", "2100 BRONX PARK EAST, Bronx 10453", null],
    // After a comma there is nothing to tell apart, and the borough counts: another one has the same address, with more violations.
    ["225 East 179 Street, South Bronx", "225 EAST 179 STREET, Bronx 10453", null], ["225 E 179th St, S. Bronx, NY 10453", "225 EAST 179 STREET, Bronx 10453", null],
    ["69 Thompson St, Lower Manhattan", "69 THOMPSON STREET, Manhattan 10031", null], ["69 Thompson St", "69 THOMPSON STREET, Staten Island 10304", null], ["69 Thompson St, Downtown Brooklyn", undefined, undefined],
  ]) {
    const r = await copy.find(text);
    assert.deepEqual([r.building?.label, r.note], [building, note], text);
  }
  assert.equal((await copy.find("225 East 179 Street Apt 4B South Bronx")).apartment, "4B");
  assert.equal((await copy.find("225 East 179 Street 4B South Bronx")).apartment, "4B");
  // The street is there and the building is not; the side stands before the comma and is the street's; a street that only begins so.
  assert.deepEqual(await found(copy, "9 East 179 Street South Bronx"), ["none", null]);
  assert.deepEqual(await found(copy, "705 Gerard Ave South, Bronx"), ["no-street", null]);
  assert.deepEqual(await found(copy, "2100 Bronx Park West Bronx"), ["no-street", null]);
  // The city's address service is taken at its word for the street with the side and without it.
  for (const street of ["EAST 179 STREET", "EAST 179 STREET SOUTH"]) assert.ok(await copy.atCity("9 East 179 Street South Bronx", [{ number: "9", street, boro: "Bronx", zip: "10453", bin: "" }]), street);
});

test("no building under this address: what that means, on the page and to an assistant, in the same words; and nobody else is asked", async (t) => {
  const copy = await withStreets(STREETS);
  const asked = t.mock.method(globalThis, "fetch", async (url) => { throw new Error(`asked ${url}`); });
  const TEXT = "No building is listed under this address in this copy (violations with a date to correct from Nov 26 on). This does not mean it has none: "
    + "the city lists some buildings under another street or number, and older violations are only on the city's page.";
  assert.equal(notListed(copy.meta, copy.today()), TEXT);
  assert.match(notListed(copy.meta, "2027-01-04"), /from Nov 26, 2026 on\)/);
  const answer = await openViolations(copy, { address: "600 98 St, Brooklyn" });
  assert.deepEqual([answer.found, answer.answer], [false, TEXT]);
  for (const address of ["7 Nowhere St", "5525 98 St, Queens", "asdf", "10 Downing St, London, UK"]) await openViolations(copy, { address });
  assert.equal(asked.mock.callCount(), 0);
  // The building found by another writing of its number: an assistant is told, too.
  assert.equal((await openViolations(copy, { address: "5525 98 St, Queens" })).addressNote, SHOWING("55-25 98 STREET"));
  assert.equal("addressNote" in await openViolations(copy, { address: "55-25 98 St, Queens" }), false);
});

const skip = existsSync(path.join(COPY, "buildings.json")) ? false : `no copy in ${COPY}; build it first (site/README.md)`;
test("on the full copy: numbers of Queens without the hyphen find their building, never another one, and no other borough's address is taken for one of Queens", { skip }, async (t) => {
  const fetchJson = async (url) => ({ data: JSON.parse(readFileSync(path.join(url.startsWith("copy:") ? COPY : path.join(ROOT, "data"), url.slice(5)), "utf8")), bytes: 0 });
  const copy = await new NycCopy({ copyBase: "copy:", dictBase: "data:", fetchJson, now: () => new Date("2026-12-26T17:00:00Z") }).open();
  await copy.loadBuildings();
  const street = (x) => copy.streetNames[x.street];
  const queens = copy.list.filter((x) => copy.boroOf(x) === "4" && /^\d{2,3}-\d\d$/.test(x.hn));
  const some = queens.filter((_, i) => i % Math.floor(queens.length / 200) === 0).slice(0, 200);
  let right = 0;
  for (const x of some) for (const place of [", Queens", ""]) {
    const r = await copy.find(`${x.hn.replace("-", "")} ${street(x)}${place}`);
    if (r.kind !== "found") continue;
    assert.ok(r.hits.some((h) => h.id === x.id), `${x.hn} ${street(x)}${place}: ${r.building.label}`);
    if (r.note) assert.equal(r.note, SHOWING(`${x.hn} ${street(x)}`));
    right += r.note ? 1 : 0;
  }
  t.diagnostic(`${right} of ${2 * some.length} addresses of Queens without the hyphen, with the borough and without, find their building`);
  assert.ok(right >= 0.95 * 2 * some.length, String(right));
  // As if the building were not in the copy: another borough's number stays what it is.
  const others = copy.list.filter((x) => copy.boroOf(x) !== "4" && /^\d{4,5}$/.test(x.hn));
  const { byStreet } = copy, wrong = [];
  for (const x of others) {
    const key = [...byStreet].find(([, list]) => list.includes(x))[0];
    copy.byStreet = new Map(byStreet).set(key, byStreet.get(key).filter((y) => !numberFits(x.hn, y.hn, y.lo, y.hi)));
    const boro = copy.label(x).match(/(Manhattan|Bronx|Brooklyn|Staten Island)/)[1];
    if (copy.hyphened(copy.read(`${x.hn} ${street(x)}, ${boro}`))) wrong.push(`${x.hn} ${street(x)}, ${boro}`);
    if (copy.hyphened(copy.read(`${x.hn} ${street(x)}`))) wrong.push(`${x.hn} ${street(x)}`);
  }
  copy.byStreet = byStreet;
  t.diagnostic(`${others.length} addresses of other boroughs with a number of four or five digits, taken out of the copy: ${wrong.length} shown in Queens: ${wrong.join("; ")}`);
  assert.deepEqual(wrong, []);
});

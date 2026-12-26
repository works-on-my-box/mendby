// "Did you mean SEDGWICK AVENUE?": the street of the copy that a typed one is but for a slip or a shortened
// word, and no street at all where it could be another. On an invented list of streets, and on the full copy
// (dist/copy or COPY_DIR, see copy.test.js), where it is skipped without one.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { normStreet, NO_STREET, NycCopy, parseAddress, streetKey } from "../public/js/nyc-copy.js";
import { openViolations } from "../public/js/open-violations.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const COPY = path.resolve(process.env.COPY_DIR || path.join(ROOT, "dist/copy"));
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const now = () => new Date("2026-12-26T17:00:00Z");

// A copy with these streets only: { street: [[borough-ZIP, house number], …] }.
async function withStreets(streets) {
  const names = Object.keys(streets), files = [...new Set(Object.values(streets).flat().map(([file]) => file))];
  const rows = names.flatMap((name, s) => streets[name].map(([file, number], i) => [1000 * (s + 1) + i, s, files.indexOf(file), 1, number]));
  const fetchJson = async (url) => ({ bytes: 0, data: url.startsWith("data/") ? read(path.join(ROOT, url))
    : url === "copy/buildings.json" ? { files, streets: names, rows } : { dataset_modified: "Fri, 25 Dec 2026 15:57:53 GMT", copied_at_new_york: "2026-12-26T00:37-05:00", scope_cutoff: "2026-11-26", rows: rows.length, buildings: rows.length, examples: [] } });
  const copy = await new NycCopy({ copyBase: "copy/", dictBase: "data/", fetchJson, now }).open();
  await copy.loadBuildings();
  return copy;
}
const BRONX = "2-10453", BROOKLYN = "3-11201", QUEENS = "4-11434", MANHATTAN = "1-10029";
const STREETS = {
  "SEDGWICK AVENUE": [[BRONX, "1520"], [BRONX, "1600"]], "WALTON AVENUE": [[BRONX, "1500"]], "DALTON AVENUE": [[BRONX, "1700"]], "GRAND CONCOURSE": [[BRONX, "2000"]],
  "EAST 109 STREET": [[MANHATTAN, "19"]], "WEST 109 STREET": [[MANHATTAN, "300"]], "LEXINGTON AVENUE": [[MANHATTAN, "1600"]], "LENOX AVENUE": [[MANHATTAN, "100"]], "BROADWAY": [[MANHATTAN, "3000"]],
  "CLINTON AVENUE": [[BROOKLYN, "200"], [BRONX, "1800"]], "CLIFTON AVENUE": [["5-10305", "50"]], "HARMAN STREET": [[BROOKLYN, "77"]], "WASHINGTON AVENUE": [[BROOKLYN, "400"]], "AVENUE L": [[BROOKLYN, "1200"]],
  "VAN CORTLANDT AVENUE EAST": [[BRONX, "10"]], "NORTH STREET": [["5-10305", "12"]], "RIVERSIDE DRIVE": [[MANHATTAN, "710"]], "RIVERSIDE DRIVE WEST": [[MANHATTAN, "835"]], "SUTPHIN BOULEVARD": [[QUEENS, "125-34"]],
};
const meant = async (copy, text) => (await copy.find(text)).street?.name ?? null;

test("a slip of a letter, or a word shortened, in an address that is not found: the street of the copy it is", async () => {
  const copy = await withStreets(STREETS);
  for (const [text, name] of [
    // a letter less, more, other, or two swapped, in a long name: also for a building that is not in the copy
    ["1520 Sedgwik Ave", "SEDGWICK AVENUE"], ["1520 Sedgewick Avenue, Bronx", "SEDGWICK AVENUE"], ["1520 Segdwick Ave", "SEDGWICK AVENUE"], ["1522 Sedgwock Ave, Bronx, NY 10453", "SEDGWICK AVENUE"],
    // in the kind of street or its side, the name being whole
    ["1522 Sedgwick Avnue", "SEDGWICK AVENUE"], ["1522 Sedgwick Avn", "SEDGWICK AVENUE"], ["21 E 109 Stret", "EAST 109 STREET"], ["21 Esat 109th St", "EAST 109 STREET"], ["21 E109th St", "EAST 109 STREET"], ["125-36 Sutphin Blvrd, Jamaica, NY", "SUTPHIN BOULEVARD"],
    // in a short name, two in a long one, words shortened: with the building's number on that street
    ["1500 Waltn Ave", "WALTON AVENUE"], ["200 Cliton Ave", "CLINTON AVENUE"], ["3000 Brodway", "BROADWAY"], ["77 Harmon St, Brooklyn", "HARMAN STREET"], ["2000 Grnd Concorse", "GRAND CONCOURSE"], ["1600 Lex Ave", "LEXINGTON AVENUE"], ["400 Wash Ave, Brooklyn", "WASHINGTON AVENUE"], ["1500 Waltn", "WALTON AVENUE"],
    // where the copy also has the other end of it, with its side in the name
    ["700 Riverside Drve", "RIVERSIDE DRIVE"],
    // another name that the search knows for a street of the copy
    ["100 Malcom X Blvd", "MALCOLM X BOULEVARD"],
  ]) assert.equal(await meant(copy, text), name, text);
});

test("where it could be another street, none is named", async () => {
  const copy = await withStreets(STREETS);
  for (const text of [
    // a short name with no such building, or with it in another borough or ZIP code; one between two
    "1502 Waltn Ave", "77 Harmon St, Queens", "77 Harmon St, NY 11385", "1502 Balton Ave", "1700 Lex Ave", "300 Wash Ave",
    // a long one that is only in another borough
    "1520 Sedgwik Ave, Brooklyn", "1520 Sedgwik Ave, NY 11201",
    // another number, letter, side or kind of street; a street named after a side; three letters picked from a long word
    "19 E 190th St", "19 109 Stret", "1200 Avenue Q", "10 Van Cortlandt Ave W", "1520 Sedgwick Rd", "19 Est 109 St", "10 Worth St", "3000 Bay",
    // nothing like it, or found
    "1520 Main St", "1 Nosuch Street", "1520 Sedgwick Ave", "1520 Sedg", "9 Sedgwick Ave", "Sedgwik Ave", "near the park", "1520 Sedgwik Ave, Hackensack, NJ"]) assert.equal(await meant(copy, text), null, text);
});

test("the address with that street in place of the typed one: the number, the apartment, the borough and the ZIP code stay", async () => {
  const copy = await withStreets(STREETS);
  for (const [text, address] of [["1520 sedgwik ave", "1520 SEDGWICK AVENUE"], ["1520 Sedgwik Ave Apt 2C, Bronx, NY 10453", "1520 SEDGWICK AVENUE Apt 2C, Bronx 10453"], ["1520 Sedgwik Ave 2c", "1520 SEDGWICK AVENUE Apt 2C"],
    ["19 E 109 Stret 4B, New York, NY", "19 EAST 109 STREET Apt 4B, New York"], ["125-34 Sutphn Blvd, Jamaica, NY 11434", "125-34 SUTPHIN BOULEVARD, 11434"], ["1520 Sedgwik Ave 2nd floor", "1520 SEDGWICK AVENUE 2ND FLOOR"]]) {
    const { kind, street } = await copy.find(text);
    assert.deepEqual([kind, street?.address], ["no-street", address], text);
  }
  // Whatever stands with the street is read the same again.
  for (const apartment of ["", " Apt 2C", ", #14-B", " 4 B", " Unit C3", ", 2nd Floor", " Fl. 2", " Top Floor", " second floor front", " Bsmt", ", Basement", " Rear", " PH", " Penthouse 3", " Apt PH 2", " Suite 5", ", 12"]) {
    for (const place of ["", ", Bronx", ", New York, NY", ", NY 10453", ", Bronx, NY 10453-1234"]) {
      const typed = `1520 Sedgwik Ave${apartment}${place}`, { street } = await copy.find(typed);
      const now = copy.read(street.address), was = parseAddress(typed);
      // With no word for it and no comma before it, only the search can tell an apartment from the street.
      const own = apartment === " 4 B" ? "4 B" : was.apartment;
      assert.deepEqual(now, { ...was, street: "SEDGWICK AVENUE", apartment: own }, `${typed} -> ${street.address}`);
      assert.equal(Boolean(now.apartment), Boolean(apartment), typed);
    }
  }
});

test("another site that reads an address with a slip is told of no street as before", async () => {
  const copy = await withStreets(STREETS);
  const answer = await openViolations(copy, { address: "1520 Sedgwik Ave" });
  assert.deepEqual([answer.found, answer.answer], [false, NO_STREET]);
});

const skip = existsSync(path.join(COPY, "buildings.json")) ? false : `no copy in ${COPY}; build it first (site/README.md)`;
test("on the full copy: 200 streets with a slip each are named, and a street that is not there gets hardly ever another's name", { skip }, async (t) => {
  const fetchJson = async (url) => ({ data: read(path.join(url.startsWith("copy:") ? COPY : path.join(ROOT, "data"), url.slice(5))), bytes: 0 });
  const copy = await new NycCopy({ copyBase: "copy:", dictBase: "data:", fetchJson, now }).open();
  await copy.loadBuildings();
  let seed = 26;
  const upTo = (n) => { seed = (seed * 1664525 + 1013904223) % 2 ** 32; return Math.floor((seed / 2 ** 32) * n); };
  const letter = () => String.fromCharCode(65 + upTo(26));
  // One slip in a word of three letters or more: a letter left out, doubled or added, another in its place, two swapped.
  const slip = (street) => {
    const at = [...street.matchAll(/[A-Z](?=[A-Z]{2})|(?<=[A-Z])[A-Z](?=[A-Z])|(?<=[A-Z]{2})[A-Z]/g)].map((m) => m.index);
    for (;;) {
      const i = at[upTo(at.length)], [before, c, after] = [street.slice(0, i), street[i], street.slice(i + 1)];
      const said = before + [after, c + letter() + after, letter() + after, (after[0] ?? "") + c + after.slice(1)][upTo(4)];
      if (!/[A-Z]/.test(after[0] ?? "") && said.length === street.length) continue;
      if (normStreet(said) !== normStreet(street)) return said;
    }
  };
  const buildings = copy.list.filter((x) => /[A-Z]{3}/.test(copy.streetNames[x.street]));
  const said = { right: 0, wrong: [], none: 0, known: 0 };
  while (said.right + said.wrong.length + said.none < 200) {
    const x = buildings[upTo(buildings.length)], street = copy.streetNames[x.street];
    const [boro] = copy.label(x).match(/(Manhattan|Bronx|Brooklyn|Queens|Staten Island)/);
    const text = `${x.hn} ${slip(street)}, ${boro}`;
    if (copy.knowsStreet(parseAddress(text).street)) { said.known += 1; continue; }
    const name = copy.streetMeant(copy.read(text))?.name;
    if (!name) said.none += 1;
    else if (streetKey(normStreet(name)) === streetKey(normStreet(street))) said.right += 1;
    else said.wrong.push(`${text} -> ${name}`);
  }
  t.diagnostic(`of 200 streets with a slip ${said.right} named, ${said.none} not, ${said.wrong.length} wrong: ${said.wrong.join("; ")}; ${said.known} slips made another street of the copy`);
  assert.ok(said.right >= 180 && said.wrong.length <= 1, JSON.stringify(said));

  // A building of 400 streets, as if the copy did not have the street: the city has many a street one letter from another.
  const whole = copy.byStreet;
  const wrong = [];
  for (const [i, [key, list]] of [...whole].entries()) {
    if (i % Math.floor(whole.size / 400)) continue;
    copy.byStreet = new Map([...whole].filter(([k]) => k !== key));
    const text = copy.label(list[upTo(list.length)]), name = copy.streetMeant(parseAddress(text))?.name;
    if (name) wrong.push(`${text} -> ${name}`);
  }
  copy.byStreet = whole;
  t.diagnostic(`400 addresses with their street taken out of the copy: another named for ${wrong.length}: ${wrong.join("; ")}`);
  assert.ok(wrong.length <= 8, wrong.join("; "));
});

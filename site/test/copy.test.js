// The data module on a full copy built by copy/build_copy.py. The copy is not kept in the
// repository: build it first (see site/README.md), into dist/copy or the folder in COPY_DIR.
// Without it these tests are skipped.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NycCopy, officialBuildingUrl, compileDictionaries, inApartment, listOrder, normStreet, numberFits, parseAddress, shortStreet, streetKey, workTypeOf, statusOf, UNNAMED_APARTMENT, wholeBuilding } from "../public/js/nyc-copy.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const COPY = path.resolve(process.env.COPY_DIR || path.join(ROOT, "dist/copy"));
const DATA = path.join(ROOT, "data");
const skip = existsSync(path.join(COPY, "meta.json")) ? false : `no copy in ${COPY}; build it first (site/README.md)`;

const fetchJson = async (url) => {
  const [where, name] = url.split(":");
  const text = await readFile(path.join(where === "copy" ? COPY : DATA, name), "utf8");
  return { data: JSON.parse(text), bytes: Buffer.byteLength(text) };
};
const meta = skip ? null : JSON.parse(readFileSync(path.join(COPY, "meta.json"), "utf8"));
const copyDay = meta?.copied_at_new_york.slice(0, 10);
const atNoon = (date, plusDays = 0) => () => new Date(Date.parse(`${date}T17:00:00Z`) + plusDays * 86_400_000);
const openCopy = (now = atNoon(copyDay, 1)) => new NycCopy({ copyBase: "copy:", dictBase: "data:", fetchJson, now }).open();

const cases = readFileSync(path.join(ROOT, "site/test/addresses.tsv"), "utf8").split("\n")
  .filter((l) => l.trim() && !l.startsWith("#")).map((l) => l.split("\t"));

// The addresses of addresses.tsv with numbers of this copy's buildings, since any building leaves
// the copy one day: for each, the building of its street and borough with the most violations
// whose number no other building of a street of that name has. c: a copy with its list loaded.
function addresses(c) {
  const plain = /^\d+(-\d+)?$/;
  const numberOf = (x, how) => {
    if (![x.hn, x.lo, x.hi].every((n) => plain.test(n))) return null;
    if (how === "own") return x.hn;
    const [, head, last] = /^(\d+-)?(\d+)$/.exec(x.lo);
    for (let n = Number(last) + 2; ; n += 2) {
      const typed = head ? `${head}${String(n).padStart(2, "0")}` : String(n);
      if (numberFits(typed, x.hn, x.lo, x.hi) === 0) return null;
      if (typed !== x.hn) return typed;
    }
  };
  return cases.map(([typed, street, boro, how]) => {
    const same = c.list.filter((x) => c.streetNames[x.street] === street);
    const alone = (x, n) => n && !same.some((y) => y !== x && numberFits(n, y.hn, y.lo, y.hi));
    const x = same.filter((y) => c.boroOf(y) === boro && alone(y, numberOf(y, how))).sort((a, b) => b.violations - a.violations || a.id - b.id)[0];
    const n = x && numberOf(x, how);
    return { typed: x ? typed.replace("{n}", n).replace("{zip}", c.fileNames[x.file].split("-")[1]) : typed, expected: x?.id ?? null, n, street };
  });
}
const loaded = async () => {
  const c = await openCopy();
  await c.loadBuildings();
  return c;
};

test("addresses: each finds its building, the first answer in at most two requests", { skip }, async (t) => {
  const shared = await loaded();                       // on a page in use the list is already loaded
  const rows = [];
  const all = addresses(shared);
  const found = all.filter((a) => a.expected);
  for (const a of all) if (!a.expected) t.diagnostic(`${a.typed}: no building for it in this copy`);
  assert.ok(found.length >= all.length - 3, `${found.length} of ${all.length} addresses have a building in this copy`);
  for (const { typed, expected } of found) {
    const fresh = await openCopy();
    const before = fresh.requests;
    const r = await fresh.find(typed);
    const first = fresh.requests - before;
    const b0 = shared.requests;
    const again = await shared.find(typed);
    rows.push(`${typed} -> ${r.kind === "found" ? `${r.hits[0].id} ${r.building.label}` : r.kind}; `
      + `first answer ${first} requests, later ${shared.requests - b0}`);
    assert.equal(r.kind, "found", typed);
    assert.equal(r.hits[0].id, expected, typed);
    assert.equal(again.hits[0].id, expected, typed);
    assert.ok(first <= 2, `${typed}: ${first} requests`);
    assert.ok(shared.requests - b0 <= 1, typed);
    assert.equal(r.building.officialUrl, officialBuildingUrl(expected));
    assert.ok(r.building.violations.length > 0);
  }
  for (const row of rows) t.diagnostic(row);
});

// The apartment as people write it after the street, before the borough or at the end.
const SPELLED = [(a) => ` Apt ${a}`, (a) => ` apt. ${a.toLowerCase()}`, (a) => `, Apt ${a}`, (a) => `,APT ${a}`, (a) => ` Apt #${a}`, (a) => ` Apartment ${a}`, (a) => `, apartment ${a.toLowerCase()}`,
  (a) => ` Unit ${a}`, (a) => `, UNIT ${a}`, (a) => ` #${a}`, (a) => `, #${a}`, (a) => `#${a}`, (a) => ` # ${a}`, (a) => (/\d/.test(a) ? ` Apt${a}` : ` Apt ${a}`), (a) => (/\d/.test(a) ? ` ${a}` : ` #${a}`)];
// A floor, a suite and the like, written the same way, with the words the city's field may have for it.
const FLOORS = [[" 2nd Floor", /^(2FL|2NDFL|2NDFLO|2FLOOR)$/], [", 2nd Fl", /^(2FL|2NDFL|2NDFLO|2FLOOR)$/], [" Fl 1", /^(1FL|1STFL|1STFLO|1FLOOR)$/], [", Floor 1", /^(1FL|1STFL|1STFLO|1FLOOR)$/], [" third floor", /^(3FL|3RDFL|3RDFLO|3FLOOR)$/],
  [" Basement", /^(BASEME|BSMT)$/], [", Bsmt", /^(BASEME|BSMT)$/], [" Rear", /^REAR$/], [" PH", /^PH$/], [" Penthouse", /^PH$/], [" Suite 1", /^(SUITE)?1$/], [", Ste 2", /^2$/]];
test("an address with the apartment or the floor in it finds the building it finds without, and that apartment's records first; an address without one is read as it was", { skip }, async (t) => {
  const c = await loaded();
  const even = (list, n) => list.filter((_, i) => i % Math.ceil(list.length / n) === 0);
  const on = (re) => c.list.filter((x) => re.test(c.streetNames[x.street]));
  // Over the whole list; numbers of Queens with a hyphen; a street that ends in a letter ("AVENUE U") or is a number; a
  // house with more in its number ("168 1/2", "187 REAR").
  const letters = [...new Map(on(/ [A-Z]$/).map((x) => [x.street, x])).values()];
  const some = [...new Set([...even(c.list, 160), ...even(c.list.filter((x) => x.hn.includes("-")), 40), ...letters, ...even(on(/^(EAST |WEST )?\d+ (STREET|AVENUE)$/), 40),
    ...c.list.filter((x) => !/^\d+[A-Z]?(-\d+[A-Z]?)?$/.test(x.hn))])];
  assert.ok(some.length >= 200, `${some.length} addresses`);
  let asked = 0, own = 0, floors = 0;
  for (const x of some) {
    const [boro, zip] = c.fileNames[x.file].split("-");
    const street = `${x.hn} ${shortStreet(c.streetNames[x.street])}`;
    const borough = ["Manhattan", "Bronx", "Brooklyn", "Queens", "Staten Island"][boro - 1], code = zip === "nozip" ? "" : ` ${zip}`;
    const ends = [`, ${borough}, NY${code}`, ` ${borough} NY${code}`, ""];
    for (const end of ends) {
      const plain = await c.find(street + end);
      assert.deepEqual([plain.kind, plain.apartment], ["found", null], street + end);
      const ids = plain.hits.map((h) => h.id);
      const lived = plain.building.violations.find((v) => /^(\d{1,4}[A-Z]?|[A-Z]\d{0,3})$/.test(v.apartment.trim()));
      const apartment = lived?.apartment.trim() ?? "4B";
      for (const spelled of SPELLED) {
        const text = street + spelled(apartment) + end;
        const r = await c.find(text);
        assert.equal(r.kind, "found", text);
        assert.deepEqual(r.hits.map((h) => h.id), ids, text);
        assert.equal(r.apartment.toUpperCase(), apartment, text);
        if (lived) assert.ok(inApartment(apartment)(listOrder(r.building.violations, r.apartment)[0]), text);
        asked += 1;
      }
      own += Boolean(lived);
      for (const [written, field] of FLOORS) {
        const text = street + written + end;
        const r = await c.find(text);
        assert.deepEqual([r.kind, r.hits?.map((h) => h.id)], ["found", ids], text);
        assert.ok(r.apartment, text);
        if (!plain.building.violations.some((v) => field.test(v.apartment.trim()))) continue;
        assert.ok(inApartment(r.apartment)(listOrder(r.building.violations, r.apartment)[0]), text);
        floors += 1;
      }
    }
  }
  // Every address of the copy, as the page writes it: nothing of it is taken for an apartment, and it finds its building.
  for (const x of c.list) {
    const label = c.label(x), a = c.read(label);
    assert.deepEqual([a.apartment, a.street], [null, normStreet(c.streetNames[x.street])], label);
    assert.ok(c.suggest(label).some((h) => h.id === x.id && h.fit > 0), label);
  }
  t.diagnostic(`${some.length} addresses, ${asked} spellings with an apartment, ${own} of ${3 * some.length} addresses with an apartment of their own records; ${floors} with a floor of them; ${c.list.length} addresses with none`);
});

test("four different answers when nothing is found", { skip }, async (t) => {
  const c = await loaded();
  const outside = await c.find("1 Infinite Loop, Cupertino, CA 95014");
  assert.equal(outside.kind, "outside");
  assert.equal((await c.find("10 Downing St, London, UK")).kind, "outside");
  // so is a town next to the city, though a street of that name is in it; a building of a street that is named like such a town is found
  for (const town of ["Yonkers", "Jersey City", "White Plains"]) assert.deepEqual([(await c.find(`123 Main St, ${town}, NY`)).kind, (await c.find(`123 Main St ${town}`)).kind], ["outside", "outside"], town);
  const like = c.list.filter((x) => /^(WHITE PLAINS|HEMPSTEAD|NEWARK|JERSEY|ROCHELLE|ALBANY|BUFFALO) /.test(c.streetNames[x.street]) && /^[\d-]+$/.test(x.hn));
  assert.ok(like.some((x) => /^WHITE PLAINS/.test(c.streetNames[x.street])) && like.some((x) => /^HEMPSTEAD/.test(c.streetNames[x.street])));
  for (const x of like) for (const text of [c.label(x), `${x.hn} ${c.streetNames[x.street]}`]) assert.equal((await c.find(text)).kind, "found", text);
  for (const x of c.list) assert.equal(c.read(c.label(x)).outside, null, c.label(x));
  const none = await c.find("350 5th Ave, New York, NY 10118");
  assert.equal(none.kind, "none");
  assert.equal((await c.find("1 Nosuch Street, Brooklyn, NY 11201")).kind, "no-street");
  assert.equal((await c.find("asdf")).kind, "unparsed");
  assert.equal((await c.find("Grand Concourse")).kind, "unparsed");
  // a ZIP code on the city's border that the copy has is not "outside"
  const border = c.list.find((x) => parseAddress(`1 Main St, NY ${c.fileNames[x.file].split("-")[1]}`).outside);
  if (border) assert.equal((await c.find(`${border.hn} ${c.streetNames[border.street]}, NY ${c.fileNames[border.file].split("-")[1]}`)).kind, "found");
  else t.diagnostic("no building of this copy has a ZIP code on the city's border");
  // suggestions while typing come from the list of buildings; one with a range of numbers shows it
  const wide = c.list.filter((x) => x.lo !== x.hi && /^EAST 1\d\d STREET$/.test(c.streetNames[x.street])).sort((a, b) => b.violations - a.violations || a.id - b.id)[0];
  const east = `${wide.hn} E ${c.streetNames[wide.street].slice(5, 7)}`;
  assert.ok(c.suggest(east).some((x) => x.id === wide.id && x.label.startsWith(`${wide.hn} (${wide.lo}–${wide.hi}) ${c.streetNames[wide.street]}`)), east);
  const on = (street) => addresses(c).find((a) => a.street === street);
  const americas = on("6 AVENUE");
  if (americas.expected) assert.ok(c.suggest(`${americas.n} avenue of the am`).some((x) => x.id === americas.expected));
  // a suggestion picked from the list finds its own building
  let picked = 0;
  for (const typed of [east, `${on("SUTPHIN BOULEVARD").n} sut`, `${on("CRUGER AVENUE").n} cruger`, `${on("ST MARKS PLACE").n} st marks`, `${on("LENOX AVENUE").n} malcolm x`]) {
    for (const x of c.suggest(typed)) {
      const r = await c.find(x.label);
      assert.equal(r.kind === "found" && r.hits[0].id, x.id, x.label);
      picked += 1;
    }
  }
  assert.ok(picked >= 5, `${picked} suggestions`);
});

test("the copy's age: plain at 1 and 3 days, a warning at 10; counters keep going", { skip }, async () => {
  const one = await openCopy(atNoon(copyDay, 1));
  const three = await openCopy(atNoon(copyDay, 3));
  const ten = await openCopy(atNoon(copyDay, 10));
  assert.equal(one.source().age, 1);
  assert.equal(one.source().stale, false);
  assert.equal(three.source().age, 3);
  assert.equal(three.source().stale, false);
  assert.equal(ten.source().age, 10);
  assert.equal(ten.source().stale, true);
  assert.match(ten.source().warning, /^This copy is 10 days old; statuses may have changed/);
  await one.loadBuildings();
  const { typed } = addresses(one).find((x) => x.expected);
  const [a, b] = [await one.find(typed), await ten.find(typed)];
  a.building.violations.forEach((v, i) => {
    const later = b.building.violations[i];
    assert.equal(later.daysLeft, v.daysLeft - 9);
    assert.equal(later.overdue, v.daysLeft - 9 < 0 && !later.reportedInTime);
  });
});

test("three examples of the day, a kitchen cabinet (plaster in a copy built before there was such a kind), a public hall and an overdue one, in three boroughs: picked with no request when meta.json names them, open with one each", { skip }, async (t) => {
  for (const offset of [0, 1, 10, 20, 25]) {
    const c = await openCopy(atNoon(copyDay, offset));
    const start = c.requests;
    const examples = await c.examples();
    if (c.meta.example_visits) assert.equal(c.requests, start);
    assert.equal(examples.length, 3);
    assert.equal(new Set(examples.map((e) => e.boro)).size, 3);
    const visits = [];
    for (const e of examples) {
      const before = c.requests;
      const b = await c.building(e);
      assert.ok(c.requests - before <= 1);
      visits.push(b.violations.find((v) => v.id === e.violation));
      assert.ok((await c.find(e.address)).hits.some((h) => h.id === e.id), e.address);
    }
    assert.ok(visits.every((v) => v.plan.offered));
    const [door, hall, overdue] = visits;
    // A cabinet of class A only on a day when none of class B or C is among the candidates.
    if (c.meta.layout >= 6 && door.class === "A") {
      for (const e of c.meta.example_visits.cabinet) {
        const v = (await c.building({ id: e.buildingid, file: e.file })).violations.find((x) => x.id === e.violationid);
        assert.ok(v.class === "A" || v.daysLeft < 5, `${door.id} of class A, and ${v.id} of class ${v.class} fits, too`);
      }
    }
    if (c.meta.layout >= 6) assert.ok(door.work.title === "Cabinet or counter" && /CABINETS? (AT|IN)\b.*KITCHEN/.test(door.text) && / · a kitchen cabinet, due /.test(examples[0].label), door.id);
    else assert.notEqual(door.class, "A", door.id);
    assert.ok(!wholeBuilding(door.apartment) && door.daysLeft >= 5, door.id);
    assert.ok(wholeBuilding(hall.apartment) && /PUBLIC HALL/.test(hall.text) && hall.daysLeft >= 5, hall.id);
    assert.ok(!wholeBuilding(overdue.apartment) && overdue.overdue, overdue.id);
    t.diagnostic(`${offset} days on: ${examples.map((e) => e.label).join("; ")}`);
  }
});

test("every street of the copy, written as people write it, is found by the search", { skip }, async () => {
  const c = await loaded();
  for (const name of c.streetNames) assert.equal(streetKey(normStreet(shortStreet(name))), streetKey(normStreet(name)), shortStreet(name));
});

test("license by number: one request, valid only Active or Ready for Renewal on the day", { skip }, async () => {
  const c = await openCopy();
  const today = c.today();
  const rows = [];
  for (const d of "0123456789") {
    const f = JSON.parse(readFileSync(path.join(COPY, `licenses/${d}.json`), "utf8"));
    for (const r of f.rows) rows.push(Object.fromEntries(f.fields.map((k, i) => [k, r[i]])));
  }
  const valid = rows.find((r) => r.license_status === "Ready for Renewal" && r.lic_expir_dd >= today);
  const expired = rows.find((r) => r.license_status === "Expired");
  const suspended = rows.find((r) => r.license_status === "Suspended" && r.lic_expir_dd >= today);
  let before = c.requests;
  const ok = await c.license(valid.license_nbr);
  assert.equal(c.requests - before, 1);
  assert.equal(ok.found, true);
  assert.equal(ok.valid, true);
  assert.equal((await c.license(valid.license_nbr.split("-")[0].replace(/^0+/, ""))).valid, true);
  assert.equal((await c.license(valid.license_nbr, "2099-01-01")).valid, false);
  assert.equal((await c.license(expired.license_nbr)).valid, false);
  assert.equal((await c.license(suspended.license_nbr)).valid, false);
  before = c.requests;
  const missing = await c.license("9999999");
  assert.equal(missing.found, false);
  assert.equal(c.requests - before, 1);
});

test("files of the copy: at most 2000, each at most 1 MB, no U+001A left; every status known", { skip }, async (t) => {
  const files = [];
  const walk = (dir) => readdirSync(dir).forEach((n) => {
    const p = path.join(dir, n);
    if (statSync(p).isDirectory()) walk(p); else files.push(p);
  });
  walk(COPY);
  assert.ok(files.length <= 2000, `${files.length} files`);
  // The full copy may lie next to them, for those who rebuild the copy: the page never reads it.
  const largest = Math.max(...files.filter((p) => path.basename(p) !== "full-copy.json.gz").map((p) => statSync(p).size));
  assert.ok(largest <= 1_000_000, `largest ${largest}`);
  const dicts = compileDictionaries({
    statusMap: JSON.parse(readFileSync(path.join(DATA, "status-map.json"), "utf8")),
    workTypes: JSON.parse(readFileSync(path.join(DATA, "work-types.json"), "utf8")),
    streetAliases: JSON.parse(readFileSync(path.join(DATA, "street-aliases.json"), "utf8")),
  });
  const types = {}, unknownStatuses = new Set();
  let rows = 0;
  for (const p of files.filter((f) => f.includes(`${path.sep}violations${path.sep}`))) {
    const text = readFileSync(p, "utf8");
    assert.ok(!text.includes("\u001a") && !text.includes("\\u001a"), p);
    const f = JSON.parse(text);
    const di = f.violation_fields.indexOf("novdescription"), si = f.violation_fields.indexOf("currentstatus");
    for (const b of Object.values(f.buildings)) for (const v of b.violations) {
      rows += 1;
      const w = workTypeOf(v[di], dicts);
      const key = w.type || (w.notRepair ? "not_a_repair" : "unmatched");
      types[key] = (types[key] || 0) + 1;
      if (!statusOf(v[si], dicts).known) unknownStatuses.add(v[si]);
    }
  }
  assert.equal(rows, meta.rows);
  assert.deepEqual([...unknownStatuses], []);
  t.diagnostic(`${files.length} files, largest ${largest} B; rows ${rows}; `
    + `kinds of work ${JSON.stringify(types)}; U+001A replaced ${JSON.stringify(meta.replaced)}`);
});

test("every record of the copy: no word of a report the copy does not have, a visit nowhere near an order to vacate, the numbers of meta.json", { skip }, async (t) => {
  const c = await openCopy(atNoon(copyDay));
  await c.loadBuildings();
  const n = { overdue: 0, owner_reported: 0, owner_reported_overdue: 0, reported_before_notice: 0, reported_in_time: 0, visit_can_be_planned: 0, apartment_in_text: 0, order_to_vacate: 0 };
  const dated = c.meta.layout >= 2 && !c.meta.fields_missing.includes("certifieddate");
  for (const x of c.list) {
    const b = await c.building(x);
    const orders = b.violations.filter((v) => v.work.verdict === "order");
    const places = new Set(orders.map((v) => (wholeBuilding(v.apartment) ? "" : v.apartment.trim().toUpperCase())));
    for (const v of b.violations) {
      n.overdue += v.overdue;
      n.owner_reported += v.reported === true;
      n.owner_reported_overdue += v.overdue && v.reported === true;
      n.reported_in_time += v.reportedInTime;
      n.visit_can_be_planned += v.plan.offered;
      n.apartment_in_text += v.plan.reason === UNNAMED_APARTMENT;
      n.order_to_vacate += v.work.verdict === "order";
      assert.equal(/^overdue /.test(v.when), v.overdue, v.id);
      if (v.reportedInTime) assert.ok(!v.plan.offered && (v.certified <= v.certifyBy || v.status === "NOV CERTIFIED ON TIME") && / · the owner reported it corrected on /.test(v.when), `${v.id}: ${v.when}`);
      // Red only where the city has no report in time, or found it still there after one.
      if (v.overdue && v.certified && v.certified >= v.issued) assert.ok(v.certified > v.certifyBy || /^(NOT COMPLIED WITH|FALSE CERTIFICATION|VIOLATION REOPEN|CERTIFICATION POSTPONMENT DENIED)$/.test(v.status), `${v.id}: ${v.status}`);
      if (places.size && (places.has("") || places.has(wholeBuilding(v.apartment) ? "" : v.apartment.trim().toUpperCase()))) assert.equal(v.plan.offered, false, v.id);
      const words = c.words(v, b, copyDay);
      const said = [...words.lines, words.noReport].filter(Boolean).map((line) => line.text).join(" ");
      if (/shows no report/.test(said)) assert.ok(dated && v.certified === "" && v.reported === false, `${v.id}: ${said}`);
      if (/can still report/.test(said)) assert.ok(dated && (v.certified === "" || v.beforeNotice) && v.reported === false, `${v.id}: ${said}`);
      if (/The owner told the city on /.test(said)) assert.ok(v.certified, v.id);
      if (/ that this is corrected\. /.test(said) && /^The owner told the city on /.test(said)) assert.ok(v.certified >= v.issued, `${v.id}: ${said}`);
      if (/The report came after the city's date/.test(said) && v.certified) assert.ok(v.certified > v.certifyBy, `${v.id}: ${said}`);
      if (/form CIV-14/.test(said)) assert.doesNotMatch(v.status, /LATE|INVALID/, v.id);
      // A date before the city's present notice: both dates, unless the status itself says that the owner reported.
      const earlier = Boolean(v.certified) && v.certified < v.issued && v.work.verdict !== "order";
      assert.equal(/that this was corrected\. The city sent a new notice on /.test(said), earlier && !v.reported, `${v.id}: ${said}`);
      n.reported_before_notice += v.beforeNotice;
      assert.doesNotMatch(said, /undefined|NaN|null/, v.id);
    }
  }
  // The build counts by the same rules; a copy of an earlier layout was counted before the last of them.
  const counted = c.meta.layout >= 6 ? Object.keys(n) : ["owner_reported", "reported_before_notice", "order_to_vacate"];
  if (c.meta.counts) for (const k of counted) assert.equal(n[k], c.meta.counts[k], k);
  t.diagnostic(`the city's date of the owner's report ${dated ? "is in the copy" : "is not in the copy"}; ${JSON.stringify(n)}`);
});

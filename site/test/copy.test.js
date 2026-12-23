// The data module on a full copy built by copy/build_copy.py. The copy is not kept in the
// repository: build it first (see site/README.md), into dist/copy or the folder in COPY_DIR.
// Without it these tests are skipped.
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { NycCopy, officialBuildingUrl, compileDictionaries, workTypeOf, statusOf } from "../public/js/nyc-copy.js";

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

test("addresses: each finds its building, the first answer in at most two requests", { skip }, async (t) => {
  const shared = await openCopy();
  await shared.loadBuildings();                        // on a page in use the list is already loaded
  const rows = [];
  for (const [typed, expected] of cases) {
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

test("three different answers when nothing is found", { skip }, async () => {
  const c = await openCopy();
  const outside = await c.find("1 Infinite Loop, Cupertino, CA 95014");
  assert.equal(outside.kind, "outside");
  assert.equal((await c.find("10 Downing St, London, UK")).kind, "outside");
  const none = await c.find("350 5th Ave, New York, NY 10118");
  assert.equal(none.kind, "none");
  assert.equal((await c.find("1 Nosuch Street, Brooklyn, NY 11201")).kind, "none");
  assert.equal((await c.find("asdf")).kind, "unparsed");
  assert.equal((await c.find("Grand Concourse")).kind, "unparsed");
  // a ZIP code on the city's border that the copy has is not "outside"
  assert.equal((await c.find("84-01 266th St, Glen Oaks, NY 11001")).kind, "found");
  // suggestions while typing come from the list of buildings
  assert.ok(c.suggest("19 E 10").some((x) => x.label.startsWith("19 (19–21) EAST 109 STREET")));
  assert.ok(c.suggest("118 avenue of the am").some((x) => x.id === "3056"));
  // a suggestion picked from the list finds its own building
  for (const typed of ["19 E 10", "125-3 sut", "2009 cruger", "90 st marks", "167 malcolm x"]) {
    for (const x of c.suggest(typed)) {
      const r = await c.find(x.label);
      assert.equal(r.kind === "found" && r.hits[0].id, x.id, x.label);
    }
  }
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
  const [a, b] = [await one.find("19 E 109th St"), await ten.find("19 E 109th St")];
  a.building.violations.forEach((v, i) => {
    assert.equal(b.building.violations[i].daysLeft, v.daysLeft - 9);
    assert.equal(b.building.violations[i].overdue, v.daysLeft - 9 < 0);
  });
});

test("three examples of the day open with one request each", { skip }, async () => {
  for (const offset of [1, 10]) {
    const c = await openCopy(atNoon(copyDay, offset));
    const examples = c.examples();
    assert.equal(examples.length, 3);
    assert.ok(examples.every((e) => e.ahead > 0));
    for (const e of examples) {
      const before = c.requests;
      const b = await c.building(e);
      assert.ok(c.requests - before <= 1);
      assert.ok(b.violations.some((v) => !v.overdue && !v.claimedFixed));
    }
  }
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
  let claimed = 0, rows = 0;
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
      const s = statusOf(v[si], dicts);
      if (!s.known) unknownStatuses.add(v[si]);
      if (s.claimedFixed) claimed += 1;
    }
  }
  assert.equal(rows, meta.rows);
  assert.deepEqual([...unknownStatuses], []);
  assert.equal(claimed, meta.claimed_fixed.rows);
  t.diagnostic(`${files.length} files, largest ${largest} B; rows ${rows}; reported as corrected ${claimed}; `
    + `kinds of work ${JSON.stringify(types)}; U+001A replaced ${JSON.stringify(meta.replaced)}`);
});

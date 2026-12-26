// copy/build_copy.py against a stand-in portal (portal.mjs): a busy portal is asked again, the
// copy that is online now decides whether there is anything new and how many rows to expect,
// a portal without the later fields gets the earlier query, the numbers in meta.json are the
// ones the site itself counts, and a run that fails writes no site files. Needs python3 and
// curl, like the script.
import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { addDays, todayIn } from "../../parties/lib/dates.js";
import { NycCopy, UNNAMED_APARTMENT } from "../../site/public/js/nyc-copy.js";
import { startPortal } from "./portal.mjs";

const SCRIPT = fileURLToPath(new URL("../build_copy.py", import.meta.url));
const has = (command, ...args) => spawnSync(command, args).status === 0;
const skip = has("python3", "-c", "import zoneinfo") && has("curl", "--version") ? false : "needs python3 (3.9 or later) and curl";
const MODIFIED = "Mon, 21 Dec 2026 15:55:09 GMT";
const ROWS = 100_600;                                       // three pages of the portal, just inside the expected size

let portal, temp;

before(async () => {
  if (skip) return;
  const today = todayIn();
  const day = (n) => `${addDays(today, n)}T00:00:00.000`;
  const rows = Array.from({ length: ROWS }, (_, i) => ({
    violationid: String(10_000_000 + i), buildingid: String(1000 + Math.floor(i / 9)), bin: "1000000", bbl: "1000000000",
    boroid: "3", boro: "BROOKLYN", housenumber: String(1 + Math.floor(i / 9)), lowhousenumber: String(1 + Math.floor(i / 9)),
    highhousenumber: String(1 + Math.floor(i / 9)), streetname: "SAMPLE STREET", zip: String(11201 + (Math.floor(i / 9) % 40)),
    apartment: "2A", class: "ABC"[i % 3], originalcorrectbydate: day((i % 60) - 20), originalcertifybydate: day((i % 60) - 6),
    novdescription: "PAINT THE CEILING\u001aS EDGE", novissueddate: day(-30), currentstatus: "NOV SENT OUT", currentstatusdate: day(-30),
    ordernumber: "579", violationstatus: "Open" }));
  // Some of each kind the numbers tell apart. From the seventeenth on each is the only one of its
  // building; that one is an order to vacate by its number, not by its words.
  const kinds = [{ currentstatus: "CIV14 MAILED", certifieddate: day(-3) }, { certifieddate: day(-4) },
    { currentstatus: "NOT COMPLIED WITH", certifieddate: day(-9) }, { currentstatus: "NOT COMPLIED WITH" }, { currentstatus: "FALSE CERTIFICATION", certifieddate: day(-9) },
    { currentstatus: "DEFECT LETTER ISSUED" }, { currentstatus: "INVALID CERTIFICATION" }, { currentstatus: "NOV CERTIFIED SOMEHOW" }, { currentstatus: "SOMETHING NEW", certifieddate: day(-2) },
    { currentstatus: "CERTIFICATION POSTPONMENT DENIED", certifieddate: day(-2) }, { currentstatus: "VIOLATION REOPEN" }, { novdescription: "§ 27\u001a2026 ADM CODE REPAIR THE LEAKY FAUCET" },
    { novdescription: "§ 27\u001a2026 ADM CODE FIX IT" }, { novdescription: "ABATE THE INFESTATION" }, { novdescription: "(B) 27-2142(A) HMC: REOCCUPIED", apartment: "9Z" }, { apartment: "BLDG" },
    { novdescription: "SOME NEW WORDING", ordernumber: "1068", apartment: "" },
    // Reported before the city's present notice: of that notice only the status INVALID CERTIFICATION speaks.
    { certifieddate: day(-40) }, { currentstatus: "NOT COMPLIED WITH", certifieddate: day(-40) }, { currentstatus: "INVALID CERTIFICATION", certifieddate: day(-40) },
    // An apartment that only the text names.
    { novdescription: "PAINT THE CEILING OF KITCHEN 2ND STY REAR APT.", apartment: "" },
    // In time by the city's own word, whatever the dates.
    { currentstatus: "NOV CERTIFIED ON TIME", certifieddate: day(-1) },
    // Kinds of work with no visit since version 4 of their list, and one that only names a fire escape: a visit.
    { novdescription: "SCRAPE AND PAINT ALL BALCONIES AT FIRE ESCAPE", apartment: "" }, { novdescription: "REPAIR OR REPLACE THE DEFECTIVE STEAM VALVE" }, { novdescription: "REPAIR THE BROKEN INTERCOM SYSTEM" },
    { novdescription: "REPAIR THE LOCK AT WINDOW TO FIRE ESCAPE IN THE KITCHEN LOCATED AT APT 2A" }];
  kinds.forEach((kind, k) => { for (let i = k < 16 ? k : 18 + 9 * (k - 16); i < 9000; i += 153) Object.assign(rows[i], kind); });
  // Small buildings for the examples of the day, in the place of the last rows: a violation each (its number,
  // borough, apartment and days left) and so many others that no visit is planned for. 701 to 704, 711, 712,
  // 721 and 722 are examples; each other one misses one thing: a fourth in the borough, no floor and letter
  // in the apartment, class A, four days left, reported, not in the public hall, no plain trade, an apartment in the text.
  const HALL = "REPAIR THE SELF-CLOSING DOORS AT PUBLIC HALL, 1st STORY", FIX = "§ 27-2005 HMC: PROPERLY REPAIR OR REPLACE THE BROKEN OR DEFECTIVE", CABINET = "§ 27-2005 HMC: PROPERLY SECURE THE LOOSE UPPER CABINET AT EAST WALL IN THE KITCHEN LOCATED AT APT 4B, 4th STORY";
  const SMALL = [
    ["701", "BRONX", "3F", 30, 0], ["702", "QUEENS", "12A", 20, 0], ["703", "BRONX", "4B", 33, 1], ["704", "BRONX", "1C", 34, 2],
    ["705", "BRONX", "2C", 34, 3], ["706", "BRONX", "1", 31, 0], ["707", "BRONX", "PVT", 31, 0], ["708", "QUEENS", "2B", 31, 0, { class: "A" }], ["709", "QUEENS", "2B", 4, 0],
    ["710", "QUEENS", "5D", 31, 0, { currentstatus: "NOV CERTIFIED ON TIME", certifieddate: day(-3) }],
    ["711", "BRONX", "", 25, 0, { novdescription: HALL, class: "A" }], ["712", "QUEENS", "BLDG", 26, 0, { novdescription: HALL }],
    ["713", "BRONX", "", 26, 0, { novdescription: "REPAIR THE FRONT DOOR" }], ["714", "BRONX", "", 26, 0, { novdescription: "REPAIR THE HOSE TO TEST THE SPRINKLERS AT PUBLIC HALL" }],
    // With eight others, so that the last building before these keeps two of its nine rows.
    ["715", "BRONX", "", 27, 8, { novdescription: "REPAIR ALL DOOR OPENINGS TO PUBLIC HALL AT 5TH STY ALL APTS." }],
    ["721", "BRONX", "3C", -2, 0, { class: "A" }], ["722", "QUEENS", "3C", -9, 0], ["723", "QUEENS", "3C", -1, 0, { novdescription: "REPAIR THE FLOOR" }],
    // 731 to 733 are kitchen cabinets, 731 of class A; so is 739, a later one in the building of 733. Each other one misses one thing:
    // a day of the twenty-five, the kitchen, the cabinet itself, an apartment house.
    ["739", "BRONX", "4B", 60, 0, { class: "A", novdescription: CABINET, buildingid: "533", housenumber: "533", lowhousenumber: "533", highhousenumber: "533" }],
    ["731", "QUEENS", "4B", 25, 0, { class: "A", novdescription: CABINET }], ["732", "BRONX", "4B", 40, 1, { novdescription: CABINET }], ["733", "BRONX", "4B", 30, 0, { novdescription: `${FIX} SINK BASE CABINET IN THE KITCHEN LOCATED AT APT 4B` }],
    ["734", "QUEENS", "4B", 24, 0, { novdescription: CABINET }], ["735", "QUEENS", "4B", 50, 0, { novdescription: `${FIX} BASE CABINET AT WASH BASIN IN THE BATHROOM` }], ["736", "QUEENS", "4B", 50, 0, { novdescription: `${FIX} BASE CABINET DOOR AT WALL CABINET IN THE KITCHEN` }],
    ["737", "QUEENS", "4B", 50, 0, { novdescription: `${FIX} COUNTERTOP AT SINK CABINET IN THE KITCHEN` }], ["738", "QUEENS", "PVT", 50, 0, { novdescription: CABINET }],
    // Fire damage and a refrigerator spelled another way get no visit since version 5 of the list.
    ["741", "QUEENS", "4B", 50, 0, { novdescription: "ABATE THE NUISANCE CONSISTING OF FIRE DAMAGE AT WALLS. PAINTED WINDOWS BROKEN" }], ["742", "QUEENS", "4B", 50, 0, { novdescription: `${FIX} RUBBER GASKET AT REFRIGRATOR DOOR IN THE KITCHEN` }],
  ].flatMap(([id, boro, apartment, left, others, over]) => {
    const house = String(Number(id) - 200);
    const row = { ...rows[0], violationid: id, buildingid: house, boroid: boro === "BRONX" ? "2" : "4", boro, housenumber: house, lowhousenumber: house, highhousenumber: house, streetname: "SMALL STREET",
      zip: boro === "BRONX" ? "10451" : "11101", apartment, class: "B", originalcorrectbydate: day(left), originalcertifybydate: day(left + 14), currentstatus: "NOV SENT OUT", certifieddate: "", ...over };
    return [row, ...Array.from({ length: others }, (_, i) => ({ ...row, violationid: `${id}${i}`, novdescription: "ABATE THE INFESTATION" }))];
  });
  rows.splice(ROWS - SMALL.length, SMALL.length, ...SMALL);
  const licenses = Array.from({ length: 30 }, (_, i) => ({ license_nbr: `${2_000_000 + i}-DCWP`, business_name: "SAMPLE REPAIRS",
    license_status: "Active", lic_expir_dd: "2027-02-28T00:00:00.000" }));
  portal = await startPortal({ rows, licenses, modified: MODIFIED });
  temp = await mkdtemp(path.join(os.tmpdir(), "build-copy-"));
});
after(async () => {
  await portal?.close();
  if (temp) await rm(temp, { recursive: true, force: true });
});

// The script with a folder of its own for its temporary files, which it leaves empty however it ends.
async function python(name, args, env = {}) {
  const TMPDIR = path.join(temp, `${name}.tmp`);
  await mkdir(TMPDIR);
  const ended = await new Promise((resolve) => {
    execFile("python3", ["-I", SCRIPT, ...args], { env: { ...process.env, ...env, TMPDIR } }, (error, stdout, stderr) => resolve({ code: error?.code ?? 0, stdout, stderr }));
  });
  assert.deepEqual(await readdir(TMPDIR), [], `${name}: temporary files left`);
  return ended;
}

// One run of the script in its own folders: what it printed, its exit code, the files it left.
async function run(name, { always = null, answers = [], unknown = [], meta = null, from = null } = {}) {
  Object.assign(portal, { always, answers, unknown, meta, requests: [] });
  const dir = path.join(temp, name);
  const [site, output] = [path.join(dir, "site"), path.join(temp, `${name}.output`)];
  const { code, stdout, stderr } = await python(name, [path.join(dir, "log"), site, ...(from ? ["--from-copy", from] : ["--full-copy", path.join(site, "full-copy.json.gz"),
    "--previous", `${portal.origin}/meta.json`, "--portal", `${portal.origin}/`, "--pause", "0.01"])], { GITHUB_OUTPUT: output });
  assert.equal(stderr, "");
  return { code, stdout, site, built: /^built=(.*)$/m.exec(await readFile(output, "utf8"))?.[1],
    asked: portal.requests.filter((r) => r.path !== "/meta.json") };
}
const online = (over = {}) => ({ layout: 6, dataset_modified: "Sun, 20 Dec 2026 15:51:04 GMT", copied_at_new_york: "2026-12-20T15:45-05:00", rows: 105_000, buildings: 11_000, ...over });
const metaOf = async (r) => JSON.parse(await readFile(path.join(r.site, "meta.json"), "utf8"));

// The copy as the site opens it, on the day of the copy.
async function openCopy(r) {
  const root = new URL("../../data/", import.meta.url);
  const fetchJson = async (url) => ({ data: JSON.parse(await readFile(url.startsWith("copy:") ? path.join(r.site, url.slice(5).replace(/^\//, "")) : new URL(url.replace(/^data:\/?/, ""), root), "utf8")), bytes: 0 });
  const meta = await metaOf(r);
  return new NycCopy({ copyBase: "copy:", dictBase: "data:", fetchJson, now: () => new Date(`${meta.counts.date}T17:00:00Z`) }).open();
}

// Every violation of the copy, as the site describes it.
async function allOf(r) {
  const copy = await openCopy(r);
  await copy.loadBuildings();
  const all = [];
  for (const b of copy.list) all.push(...(await copy.building(b)).violations);
  return all;
}

// The numbers of meta.json as the site counts them, building by building.
async function countedBySite(r) {
  const meta = await metaOf(r);
  const all = await allOf(r);
  const count = (test_) => all.filter(test_).length;
  return { violations: all.length, buildings: JSON.parse(await readFile(path.join(r.site, "buildings.json"), "utf8")).rows.length, overdue: count((v) => v.overdue), owner_reported: count((v) => v.reported),
    owner_reported_overdue: count((v) => v.reported && v.overdue), reported_before_notice: count((v) => v.beforeNotice), overdue_report_date_ahead: count((v) => v.overdue && v.certifyBy >= meta.counts.date),
    reported_in_time: count((v) => v.reportedInTime), visit_can_be_planned: count((v) => v.plan.offered),
    apartment_in_text: count((v) => v.plan.reason === UNNAMED_APARTMENT), order_to_vacate: count((v) => v.work.verdict === "order") };
}

test("a busy portal is asked again, and the copy is whole", { skip }, async () => {
  // 503 twice on the first request, then a page cut short and one HTTP 500.
  const r = await run("busy", { answers: [503, 503, null, "cut", 500], meta: online() });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(r.built, "yes");
  assert.deepEqual(r.asked.slice(0, 7).map((a) => [a.code, a.params.$offset ?? "-"].join(" ")),
    ["503 -", "503 -", "200 -", "200 0", "500 0", "200 0", "200 50000"]);
  assert.match(r.asked[3].params.$select, /,certifieddate,ordernumber$/);
  assert.deepEqual([...new Set(portal.requests.map((a) => a.agent))], ["nyc-open-violations-build-copy/0.2"]);
  const meta = JSON.parse(await readFile(path.join(r.site, "meta.json"), "utf8"));
  assert.equal(meta.rows, ROWS);
  assert.equal(meta.dataset_modified, MODIFIED);
  assert.equal(meta.licenses.rows, 30);
  assert.equal(await readFile(path.join(r.site, "_headers"), "utf8"),
    "# Response headers, in the format of Cloudflare Pages: any site may read the dated copy.\n/*\n  Access-Control-Allow-Origin: *\n");
  assert.ok(existsSync(path.join(r.site, "full-copy.json.gz")));
  // What the log of a public run shows: counts, dates, file names.
  assert.doesNotMatch(r.stdout, /SAMPLE|PAINT|http/i);
  assert.match(r.stdout, /^previous copy: 2026-12-20, rows 105000, dataset Sun, 20 Dec 2026 15:51:04 GMT\n\d{4}-\d\d-\d\d ok: rows 100600, /);
});

test("the city's date of the owner's report and the order number are kept in that copy, and its numbers are the site's own", { skip }, async () => {
  const r = { site: path.join(temp, "busy", "site") };
  const meta = await metaOf(r);
  assert.deepEqual([meta.layout, meta.fields_missing], [6, []]);
  assert.deepEqual(meta.status_by_certified["CIV14 MAILED"], { with_date: 59, before_notice: 0, without_date: 0 });
  assert.deepEqual(meta.status_by_certified["NOT COMPLIED WITH"], { with_date: 59, before_notice: 59, without_date: 59 });
  assert.deepEqual(meta.status_by_certified["INVALID CERTIFICATION"], { with_date: 59, before_notice: 0, without_date: 59 });
  assert.equal(meta.counts.reported_before_notice, 118);
  assert.equal(Object.values(meta.status_by_certified).reduce((n, s) => n + s.with_date + s.before_notice + s.without_date, 0), ROWS);
  const { date, ...numbers } = meta.counts;
  assert.equal(date, todayIn());
  assert.deepEqual(numbers, await countedBySite(r));
  assert.equal(numbers.order_to_vacate, 118);
  assert.equal(numbers.apartment_in_text, 60);
  assert.ok(numbers.reported_in_time > 0 && numbers.owner_reported_overdue > 0, `${numbers.reported_in_time} in time, ${numbers.owner_reported_overdue} not`);
  // The city's word "on time" makes every one of them that is past its date reported in time, the last day to report behind it or not.
  const all = await allOf(r);
  const onTime = all.filter((v) => v.status === "NOV CERTIFIED ON TIME" && v.daysLeft < 0);
  assert.ok(onTime.some((v) => v.certified > v.certifyBy) && onTime.every((v) => v.reportedInTime), `${onTime.length} on time`);
  const kinds = ["fire_escape", "steam_boiler", "intercom"].map((type) => all.filter((v) => v.work.type === type));
  assert.ok(kinds.every((list) => list.length === 59 && list.every((v) => !v.plan.offered)));
  assert.equal(all.filter((v) => /WINDOW TO FIRE ESCAPE/.test(v.text) && v.plan.offered).length, 59);
  // The later fields stand in the site files as the portal has them: a date, and "" where it gives none.
  const file = JSON.parse(await readFile(path.join(r.site, "violations", "3-11201.json"), "utf8"));
  assert.deepEqual(file.violation_fields.slice(-2), ["certifieddate", "ordernumber"]);
  const rows = file.buildings["1000"].violations;
  assert.deepEqual([...new Set(rows.map((v) => v.at(-2)))].sort(), ["", addDays(todayIn(), -2), addDays(todayIn(), -3), addDays(todayIn(), -4), addDays(todayIn(), -9)].sort());
  assert.ok(rows.every((v) => v.at(-1) === "579"));
});

test("the examples of the day in meta.json: the smallest buildings first, the farthest deadline next, up to three in a borough, each a violation the site offers a visit for", { skip }, async () => {
  const r = { site: path.join(temp, "busy", "site") };
  const meta = await metaOf(r);
  const today = todayIn();
  assert.deepEqual(Object.keys(meta.example_visits), ["cabinet", "door", "hall", "overdue"]);
  const said = Object.fromEntries(Object.entries(meta.example_visits).map(([kind, list]) => [kind, list.map((e) => [e.boro, e.violationid, e.violations])]));
  // Of the cabinets those of class B and C come first, in their building too, and one of class A only after all of them.
  assert.deepEqual(said.cabinet, [["BRONX", "732", 2], ["BRONX", "733", 2], ["QUEENS", "731", 1]]);
  assert.deepEqual(said.door.slice(0, 4), [["BRONX", "701", 1], ["QUEENS", "702", 1], ["BRONX", "703", 2], ["BRONX", "704", 3]]);
  assert.deepEqual(said.hall, [["QUEENS", "712", 1], ["BRONX", "711", 1]]);
  assert.deepEqual(said.overdue.slice(0, 2), [["BRONX", "721", 1], ["QUEENS", "722", 1]]);
  for (const list of Object.values(said)) assert.ok(["BRONX", "BROOKLYN", "QUEENS"].every((boro) => list.filter((e) => e[0] === boro).length <= 3));
  assert.equal(said.door.filter((e) => e[0] === "BROOKLYN").length, 3);
  assert.deepEqual(meta.example_visits.door[0], { buildingid: "501", file: "2-10451", housenumber: "501", streetname: "SMALL STREET", boro: "BRONX", violations: 1, violationid: "701", correct_by: addDays(today, 30) });
  // The site's own rules on them, as a page that opens the copy has it.
  const copy = await openCopy(r);
  const examples = await copy.examples();
  assert.deepEqual(examples.map((e) => [e.violation, e.boro]), [["732", "BRONX"], ["712", "QUEENS"], [said.overdue.find((e) => e[0] === "BROOKLYN")[1], "BROOKLYN"]]);
  for (const list of Object.values(meta.example_visits)) {
    for (const e of list) {
      const v = (await copy.building({ id: e.buildingid, file: e.file })).violations.find((x) => x.id === e.violationid);
      assert.deepEqual([v.plan.offered, v.work.type, v.correctBy], [true, "general_repair", e.correct_by], e.violationid);
    }
  }
});

test("a portal without one of the later fields: asked again without them, named in meta.json, not taken for empty", { skip }, async () => {
  const r = await run("no-such-column", { unknown: ["certifieddate"], meta: online() });
  assert.equal(r.code, 0, r.stdout);
  assert.deepEqual(r.asked.slice(1, 4).map((a) => [a.code, /certifieddate|ordernumber/.test(a.params.$select)]), [[400, true], [200, false], [200, false]]);
  assert.match(r.stdout, /\nfields missing from the data: certifieddate, ordernumber\n/);
  const meta = await metaOf(r);
  assert.deepEqual([meta.rows, meta.fields_missing, meta.status_by_certified], [ROWS, ["certifieddate", "ordernumber"], null]);
  const file = JSON.parse(await readFile(path.join(r.site, "violations", "3-11201.json"), "utf8"));
  assert.equal(file.violation_fields.at(-1), "rentimpairing");
  const { date, ...numbers } = meta.counts;
  assert.deepEqual(numbers, await countedBySite(r));
  // Any other refusal of the query ends the run as before.
  const refused = await run("bad-query", { answers: [null, 400, 400], meta: online() });
  assert.deepEqual([refused.code, refused.asked.length, existsSync(refused.site)], [1, 3, false]);
});

test("a full copy saved before the later fields is rebuilt without them", { skip }, async () => {
  const r = await run("from-earlier", { from: path.join(temp, "no-such-column", "site", "full-copy.json.gz") });
  assert.equal(r.code, 0, r.stdout);
  assert.equal(portal.requests.length, 0);
  assert.deepEqual((await metaOf(r)).fields_missing, ["certifieddate", "ordernumber"]);
});

test("a run that breaks off with an error leaves no temporary files either", { skip }, async () => {
  const { code, stderr } = await python("broken", [path.join(temp, "broken", "log"), path.join(temp, "broken", "site"), "--from-copy", path.join(temp, "no-such-file.json.gz")]);
  assert.equal(code, 1);
  assert.match(stderr, /FileNotFoundError/);
});

test("a copy online with an earlier layout is built again, although the dataset is the same", { skip }, async () => {
  for (const layout of [undefined, 5]) {
    const r = await run(`earlier-layout-${layout}`, { meta: online({ layout, dataset_modified: MODIFIED, copied_at_new_york: `${todayIn()}T00:05-05:00` }) });
    assert.deepEqual([r.code, r.built], [0, "yes"], r.stdout);
  }
});

test("the dataset version that is online already: nothing is built", { skip }, async () => {
  const r = await run("same", { meta: online({ dataset_modified: MODIFIED }) });
  assert.equal(r.code, 0);
  assert.equal(r.built, "no");
  assert.equal(r.asked.length, 1);
  assert.match(r.stdout, / same: rows 105000, /);
  assert.equal(existsSync(r.site), false);
  // The same day's copy too, whatever the hour.
  const today = await run("same-day", { meta: online({ dataset_modified: MODIFIED, copied_at_new_york: `${todayIn()}T00:05-05:00` }) });
  assert.deepEqual([today.code, today.built, today.asked.length, existsSync(today.site)], [0, "no", 1, false]);
});

test("rows more than 30 % away from the copy online: the run fails and writes no site files", { skip }, async () => {
  const r = await run("shrunk", { meta: online({ rows: 160_000 }) });
  assert.equal(r.code, 1);
  assert.equal(r.built, "no");
  assert.match(r.stdout, /fail: rows 100600 outside 112000-208000/);
  assert.equal(existsSync(r.site), false);
});

test("no copy online yet: said in the log, and the first copy is built", { skip }, async () => {
  const r = await run("first");
  assert.equal(r.code, 0, r.stdout);
  assert.match(r.stdout, /^previous copy: not read \(HTTP 404\)\n/);
  assert.ok((await readdir(path.join(r.site, "violations"))).length > 1);
});

test("a portal that stays busy ends the run after six tries, a refusal after one", { skip }, async () => {
  const busy = await run("down", { always: 503, meta: online() });
  assert.deepEqual([busy.code, busy.built, busy.asked.length, existsSync(busy.site)], [1, "no", 6, false]);
  assert.match(busy.stdout, /fail: HTTP 503,503,503,503,503,503:/);
  const refused = await run("refused", { always: 403, meta: online() });
  assert.deepEqual([refused.code, refused.asked.length, existsSync(refused.site)], [1, 1, false]);
  assert.match(refused.stdout, /fail: HTTP 403:/);
});

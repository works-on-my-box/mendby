// What the site's shared read of an address gives an assistant: the records of one apartment, what
// the city's record says besides the reason for no visit, and where a tenant can turn. On the small
// invented copy (records.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { NycCopy } from "../public/js/nyc-copy.js";
import { OPEN_VIOLATIONS_DESCRIPTION, OPEN_VIOLATIONS_SCHEMA, openViolations } from "../public/js/open-violations.js";
import { smallCopy, TODAY } from "./records.js";

const read = (name) => JSON.parse(readFileSync(new URL(`../../data/${name}`, import.meta.url), "utf8"));
async function open(options) {
  const files = smallCopy(options);
  const fetchJson = async (url) => {
    const found = url.startsWith("copy/") ? files[url.slice(5)] : read(url.slice(5));
    assert.ok(found, url);
    return { data: JSON.parse(JSON.stringify(found)), bytes: 0 };
  };
  return new NycCopy({ copyBase: "copy/", dictBase: "data/", fetchJson, now: () => new Date(`${TODAY}T17:00:00Z`) }).open();
}
const ADDRESS = "1 Sample St, Bronx";
const ask = async (args) => openViolations(await open(), { address: ADDRESS, ...args });
const ids = (r) => r.violations.map((v) => v.id);

test("one apartment: only its records, with their own counts, in any spelling of its number", async () => {
  assert.deepEqual(Object.keys(OPEN_VIOLATIONS_SCHEMA.properties), ["address", "apartment"]);
  assert.deepEqual(OPEN_VIOLATIONS_SCHEMA.required, ["address"]);
  for (const apartment of ["6C", "6c", " 6-C", "Apt 6C", "apartment 6C", "Apt. #6 C", "#6C", "Unit 6C"]) {
    const r = await ask({ apartment });
    assert.deepEqual(ids(r), ["1004", "1003"], apartment);
    assert.equal(r.found, true);
    assert.equal(r.building, "1 SAMPLE STREET, Bronx 10451");
    assert.deepEqual(r.counts, { total: 2, planable: 0, overdue: 0, ownerReported: 0 }, "the apartment's, not the building's");
    assert.equal(r.notListedHere, "The other open violations at this address: 16, of which 1 are about the whole building, such as its halls, and not about one apartment.");
  }
  assert.deepEqual(ids(await ask({ apartment: "16C" })), []);
  for (const none of [{}, { apartment: "" }, { apartment: " " }]) {
    assert.equal((await ask(none)).counts.total, 18);
    assert.equal("notListedHere" in await ask(none), false);
  }
});

// The invented building with these dates to correct, one record for each, in this order; no owner's report in any of them.
async function due(...dates) {
  const copy = await open();
  await copy.find(ADDRESS);
  const file = copy.files.get("2-10451"), building = file.buildings[900001];
  const [id, by] = ["violationid", "originalcorrectbydate"].map((name) => file.violation_fields.indexOf(name));
  const plain = building.violations.find((row) => row[0] === "1006");
  building.violations = dates.map((date, i) => plain.map((value, at) => (at === id ? String(5001 + i) : at === by ? date : value)));
  return openViolations(copy, { address: ADDRESS });
}
const inDays = (n) => new Date(Date.parse(`${TODAY}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

test("the deadlines still ahead come first, the nearest at the top, then those that have passed, the oldest first: none ahead is left out for an overdue one", async () => {
  const past = Array.from({ length: 30 }, (_, i) => inDays(-31 + i)), ahead = [inDays(58), inDays(21), inDays(0), inDays(12)];
  const long = await due(...past.slice(0, 20), ...ahead, ...past.slice(20));
  assert.deepEqual(long.violations.map((v) => v.correctBy), [inDays(0), inDays(12), inDays(21), inDays(58), ...past.slice(0, 21)]);
  assert.deepEqual([long.found, long.shown, long.counts.total, long.counts.overdue], [true, 25, 34, 30], "the counts are the whole building's");
  // None ahead, and a short list.
  assert.deepEqual((await due(...past.toReversed())).violations.map((v) => v.correctBy), past.slice(0, 25));
  assert.deepEqual((await due(inDays(-2), inDays(9), inDays(-20), inDays(3))).violations.map((v) => v.correctBy), [inDays(3), inDays(9), inDays(-20), inDays(-2)]);
  // More ahead than there is room for: the nearest of them.
  assert.deepEqual((await due(inDays(-1), ...Array.from({ length: 27 }, (_, i) => inDays(27 - i)))).violations.map((v) => v.correctBy), Array.from({ length: 25 }, (_, i) => inDays(i + 1)));
  // It is said in the action's description and in the kit's README.
  const order = "the deadlines still ahead first, the nearest at the top, then those that have passed, the oldest first";
  assert.ok(OPEN_VIOLATIONS_DESCRIPTION.includes(`At most 25, ${order}, with the totals.`));
  assert.ok(readFileSync(new URL("../../kit/README.md", import.meta.url), "utf8").includes(`up to 25 \`violations\`, ${order}.`));
});

test("an address with the apartment in it is the building's: the apartment's records, as when it is named apart", async () => {
  const apart = await ask({ apartment: "6C" });
  for (const address of ["1 Sample St Apt 6C, Bronx", "1 Sample St #6C, Bronx, NY 10451", "1 Sample Street 6C"]) {
    assert.deepEqual(await openViolations(await open(), { address }), apart, address);
    assert.deepEqual(ids(await openViolations(await open(), { address, apartment: "2E" })), ["1002"], "the apartment named apart is the one asked about");
  }
  // On the copy: the building is found, the apartment told, and a street the copy does not have is said to be that.
  const copy = await open();
  const found = await copy.find("1 Sample St Unit 9Z, Bronx");
  assert.deepEqual([found.kind, found.building.id, found.apartment], ["found", "900001", "9Z"]);
  assert.equal((await copy.find("1 Sample St, Bronx")).apartment, null);
  for (const [text, kind] of [["1 Sampel St, Bronx", "no-street"], ["1 Sampel St Apt 6C, Bronx", "no-street"], ["1 Sampel St 6C", "no-street"], ["99 Sample St, Bronx", "none"], ["99 Sample St Apt 6C", "none"], ["1 Sample St, Queens", "none"], ["1 Sam", "found"]]) {
    assert.equal((await copy.find(text)).kind, kind, text);
  }
  // A floor that no record names: the building's list, as the city may have written it in another way.
  assert.deepEqual(await openViolations(copy, { address: "1 Sample St 2nd Floor, Bronx" }), await openViolations(copy, { address: "1 Sample St, Bronx" }));
  const unknown = await openViolations(copy, { address: "7 Nowhere St, Bronx" });
  assert.deepEqual([unknown.found, unknown.answer], [false, "No street by this name is in this copy. Check the spelling."]);
  assert.match((await openViolations(copy, { address: "99 Sample St, Bronx" })).answer, /^No building is listed under this address in this copy \(violations with a date to correct from Nov 23 on\)\. This does not mean it has none: /);
});

test("where a visit is planned: this site's own page, opened on the building; nothing where no visit can be", async () => {
  const at = new URL("../public/?q=1%20SAMPLE%20STREET%2C%20Bronx%2010451", import.meta.url).href;
  for (const args of [{}, { apartment: "2E" }]) {
    assert.equal((await ask(args)).planAVisit, `Only on this site's own page, where the owner sets a limit and allows each request: [1 SAMPLE STREET, Bronx 10451](${at})`);
  }
  assert.equal((await ask({ apartment: "6C" })).planAVisit, undefined);
});

test("the link of a building with a range of house numbers is whole: no bracket ends it early, and the search finds the building by it", async () => {
  const copy = await open();
  await copy.find(ADDRESS);
  copy.files.get("2-10451").buildings[900001].address.splice(1, 2, "1", "5");
  const { building, planAVisit } = await openViolations(copy, { address: ADDRESS });
  assert.equal(building, "1 (1–5) SAMPLE STREET, Bronx 10451");
  const [, words, address] = /\[([^\]]+)\]\(([^()\s]+)\)$/.exec(planAVisit);
  assert.deepEqual([words, new URL(address).searchParams.get("q")], [building, building]);
  assert.equal((await copy.find(new URL(address).searchParams.get("q"))).building.id, "900001");
});

test("an apartment with no record: said so, with the day the copy begins and the city's page", async () => {
  const r = await ask({ apartment: "9Z" });
  assert.equal(r.found, true);
  assert.equal(r.shown, 0);
  assert.equal(r.answer, "This copy has no open violation of apartment 9Z with a correct-by date from 2026-11-23 on. Older ones are only on the city's page.");
  assert.equal(r.officialPage, "https://hpdonline.nyc.gov/hpdonline/building/900001");
});

test("next to the reason for no visit, what else the city's record says: the city's own check, a new notice, the last day to report", async () => {
  const r = await ask({});
  const said = Object.fromEntries(r.violations.map((v) => [v.id, v.record]));
  assert.equal(said[1002], "The owner told the city on Dec 2 that this is corrected. On Dec 8 the city inspected again and found it not corrected.");
  assert.equal(said[1005], "The date to correct has passed. The owner can still report the correction to the city until Dec 31.");
  assert.equal(said[1012], "The owner told the city on Nov 20 that this is corrected. The city inspected again, found it not corrected and recorded the owner's report as false.");
  assert.match(said[1016], /The city sent a new notice on Dec 16, 2026\.$/);
  assert.equal(said[1007], "Unless the city inspects again, it closes the violation on the owner's word 70 days after that report: on or after Feb 4, 2027.");
  assert.match(said[1003], /Living there\? HPD Emergency Housing Services: 212-863-7660\.$/);
  // Nothing twice: what "visit" says already is not in "record", and a record with nothing more has none.
  for (const v of r.violations) assert.ok(!v.record?.includes(v.visit), v.id);
  assert.equal(r.violations.find((v) => v.id === "1006").record, undefined);
  assert.equal(r.violations.find((v) => v.id === "1001").record, undefined);
});

test("the last day to report a correction to the city is told of every violation that has one, the ordinary ones too", async () => {
  const told = Object.fromEntries((await ask({})).violations.map((v) => [v.id, v.reportBy]));
  // 1004 and 1006 are open with days left, 1005 is past its date, 1007 is reported.
  assert.deepEqual([told[1004], told[1006], told[1005], told[1007]], ["2027-01-20", "2027-01-28", "2026-12-31", "2026-12-10"]);
  assert.ok(Object.values(told).every((day) => /^\d{4}-\d\d-\d\d$/.test(day)));
  assert.match(OPEN_VIOLATIONS_DESCRIPTION, /the last day for the owner to report the correction to the city \(reportBy\)/);
  // A record of the copy without that day says nothing of it.
  const copy = await open();
  await copy.find(ADDRESS);
  const file = copy.files.get("2-10451"), at = file.violation_fields.indexOf("originalcertifybydate");
  file.buildings[900001].violations.find((row) => row[0] === "1006")[at] = "";
  assert.equal("reportBy" in (await openViolations(copy, { address: ADDRESS })).violations.find((v) => v.id === "1006"), false);
});

test("where a violation of no apartment is, and the name of its work, as the page heads them", async () => {
  const said = async (address) => Object.fromEntries((await openViolations(await open(), { address })).violations.map((v) => [v.id, [v.apartment, v.work]]));
  // The small copy has no story field: the place alone.
  assert.deepEqual(await said("40-12 Sample Rd, Queens"), { 4001: ["Public hall", "Self-closing door"], 4002: ["Building entrance", "Self-closing door"] });
  const many = await said(ADDRESS);
  assert.deepEqual([many[1011], many[1002], many[1005]], [["Common parts", "Not a repair job"], ["2E", "Self-closing door"], ["3A", "Plaster and paint"]]);
});

test("the READMEs say of a record what the read and the dictionaries have: a place for no apartment, a name of the work, a report in time, the two messages", () => {
  const readme = (name) => readFileSync(new URL(`../../${name}`, import.meta.url), "utf8");
  const titles = read("work-types.json").titles.general_repair.map((x) => x.title);
  for (const line of ["`apartment` (or, when the record names none, the place in the building, such as `Public hall, 3rd story`)", "`when` (days left or overdue, or when the owner reported it corrected in time)",
    `\`work\` (kind of work, or the name of the work, such as \`${titles[0]}\`)`]) assert.ok(readme("kit/README.md").includes(line), line);
  assert.deepEqual(Object.entries(read("status-map.json").statuses).filter(([, s]) => s.in_time).map(([name]) => name), ["NOV CERTIFIED ON TIME"]);
  for (const line of ["unless the owner reported the correction in time, by the city's last day for a report or by its status, and the city has not found otherwise since", '"Public hall, 3rd story"',
    "a line for the tenant (a message to the landlord to copy or share, 311, HPD's offices) and for the owner (the job to copy for a contractor)", "and which that the report came in time)",
    `which of them a visit is planned for, names for some of the work, such as "${titles[1]}", and when that text names an apartment`]) assert.ok(readme("site/README.md").includes(line), line);
});

test("where a tenant can turn is said once, with the 311 link and this site's section about it", async () => {
  const about = new URL("../public/about.html#your-home", import.meta.url).href;
  for (const r of [await ask({}), await ask({ apartment: "9Z" }), await openViolations(await open(), { address: "7 Nowhere St, Bronx" })]) {
    assert.equal(r.ifThisIsYourHome, "Not fixed, or a new problem: make a complaint to [311](https://portal.311.nyc.gov/). "
      + "When the record says the owner reported it corrected and it is not, the tenant can challenge that report, as HPD's letter to the tenant (form CIV-14) says. "
      + `More: [Is this your home?](${about})`);
  }
  assert.doesNotMatch(JSON.stringify((await ask({})).violations), /Not fixed\?/, "not under each record again");
  assert.equal((await openViolations(await open(), { address: "1 Infinite Loop, Cupertino, CA 95014" })).ifThisIsYourHome, undefined);
});

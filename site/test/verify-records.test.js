// What the receipt check page looks up again in this site's copies (public/verify/records.js), and its words for it
// (words.js): where in the building the city has the violation, and each contractor's license. On the small invented
// copy of records.js, on receipts that the sites signed; and the example run's receipt on the full copy when there is one.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildSite } from "../build.mjs";
import { receipts } from "./receipts.js";
import { BUILDINGS, EXAMPLES, smallCopy } from "./records.js";

const OUT = fileURLToPath(new URL("../../dist/test-site-records/", import.meta.url));
const FULL = process.env.COPY_DIR || fileURLToPath(new URL("../../dist/copy/", import.meta.url));
const realFetch = globalThis.fetch;
let visit, checkReceipt, checkWords;
let asked = [];
const broken = new Set(); // the files that cannot be read
const other = new Map(); // files with something else in them
before(async () => {
  await buildSite({ out: OUT });
  for (const [name, data] of Object.entries(smallCopy())) {
    const file = path.join(OUT, "public/copy", name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, JSON.stringify(data));
  }
  // The page reads the copy over HTTP; here the same files come from disk.
  globalThis.fetch = async (url) => {
    const file = String(url).split("/public/")[1];
    asked.push(file);
    if ([...broken].some((name) => file.startsWith(name))) throw new TypeError("Failed to fetch");
    return new Response(other.has(file) ? JSON.stringify(other.get(file)) : await readFile(new URL(url)));
  };
  const built = (file) => import(pathToFileURL(path.join(OUT, "public", file)).href);
  ({ checkReceipt } = await built("verify/check.js"));
  ({ checkWords } = await built("verify/words.js"));
  visit = { bookedStatement: (await built("js/offer-line.js")).bookedStatement, wholeBuilding: (await built("js/nyc-copy.js")).wholeBuilding };
});
after(() => { globalThis.fetch = realFetch; });

// The page's own reading, each time as on a page just opened.
let pages = 0;
const lookUp = async (text) => (await import(`${pathToFileURL(path.join(OUT, "public/verify/records.js")).href}?page=${pages += 1}`)).lookUp(text);
// A receipt whose signatures all fit, of this violation in this building: nobody signs either. licenses: by contractor.
// address: by default the building's, as the page has it.
const ADDRESS = { [BUILDINGS.many]: "1 SAMPLE STREET, Bronx 10451", [EXAMPLES.door]: "12 SAMPLE AVENUE, Brooklyn 11201", [EXAMPLES.hall]: "40-12 SAMPLE ROAD, Queens 11101" };
// The job, which the contractors sign: by default in the borough and to the date that the city's record gives.
const JOB = { 1005: ["BRONX", "2026-12-17"], 3004: ["BROOKLYN", "2027-01-04"],
  4001: ["QUEENS", "2027-01-06", "REPLACE OR REPAIR THE SELF-CLOSING DOORS THAT IS MISSING OR DEFECTIVE HINGES AT DOOR TO STAIRS AT PUBLIC HALL"] };
// The city's record of a violation, as the page writes it on a receipt; nothing of one that the copy does not have.
const RECORDS = new Map(Object.entries(smallCopy()).filter(([name]) => name.startsWith("violations/")).flatMap(([, { violation_fields: fields, buildings }]) => Object.values(buildings).flatMap((b) => b.violations.map((row) => {
  const v = Object.fromEntries(fields.map((field, i) => [field, row[i]]));
  return [v.violationid, { class: v.class, text: v.novdescription, status: v.currentstatus, certifyBy: v.originalcertifybydate }];
}))));
const jobs = new Map();
const receiptOf = async (building, id, apartment, { name = "H0", licenses = {}, address = ADDRESS[building] ?? "100 SAMPLE STREET, Brooklyn 11201", borough = (JOB[id] ?? [])[0], correctBy = (JOB[id] ?? [])[1], order = (JOB[id] ?? [])[2] } = {}) => {
  const job = { ...(borough && { borough }), ...(correctBy && { correctBy }), ...(order && { order }) };
  const made = jobs.get(JSON.stringify(job)) ?? await receipts(job);
  jobs.set(JSON.stringify(job), made);
  const receipt = JSON.parse(made.cases.find((c) => c.name.startsWith(`${name} `)).text);
  Object.assign(receipt.subject, { building: { id: building, address }, violation: { ...receipt.subject.violation, id, apartment, ...RECORDS.get(id) } });
  for (const p of receipt.parties) {
    if (p.role === "contractor") p.terms[0].credential = { number: p.terms[0].credential.number, ...{ larkspur: { status: "Active", expires: "2027-09-30" }, thriftwell: { status: "Expired", expires: "2026-11-15" } }[p.id], ...licenses[p.id] };
  }
  // The choice follows from the licenses: made anew, as its site would.
  const { solve } = await import("../../accord/index.js");
  const terms = receipt.parties.map((p) => ({ ...p, terms: p.terms.map((t) => (t.kind === "maxPrice" ? { ...t, usd: 400 } : t)) }));
  receipt.decision = solve({ asOf: receipt.asOf, parties: terms }).decision;
  return issued(receipt, made);
};
// A receipt as JSON text with its hash, whose signatures are checked with the keys that made them; sign: a booking for it.
const issued = async (receipt, { keys, sign }) => {
  const text = JSON.stringify(receipt);
  const own = { text, sha256: (await checkReceipt(text)).sha256 };
  return { ...own, keys, sign: () => sign(own), edited: (change) => { const r = JSON.parse(text); change(r); return issued(r, { keys, sign }); } };
};
const page = async ({ text, sha256, keys }, { fromLink = false, booking = null } = {}) => {
  const [result, records] = [await checkReceipt(text, sha256, undefined, { fromLink, keysFor: async (id) => keys[id] ?? null, booking: booking && { text: booking, ...visit } }), await lookUp(text)];
  const words = checkWords(result, text, { fromLink, records });
  // lines: what is said of the city's record and the registers, under the verdict (shown) and under Details, but for the two of the
  // four lines that name the place and the date on every receipt.
  return { ...words, shown: words.lines, lines: [...words.lines, ...words.more].filter((line) => !/^(For|Visit): /.test(line)), records };
};
const GOOD = "The receipt checks out.";
const about = ({ lines }, re) => lines.filter((l) => re.test(l));
// What is said of the place and the date; the city's order, class, status and last day have lines of their own, on every receipt.
const PLACE = /^(?!The city's order, by |The city's record has violation \d+ as class ).*(city's record|this site's copy of)/i;
const LICENSE = /^The license/;

test("the city has the violation in the place the receipt says: the verdict stays, and a line says so with the copy's date", async () => {
  for (const [building, id, apartment, place] of [[BUILDINGS.many, "1005", "3A", "apartment 3A"], [BUILDINGS.many, "1005", " 3-a", "apartment 3-a"], [EXAMPLES.door, "3004", "PVT", "private house"],
    [EXAMPLES.hall, "4001", "", "common parts of the building"], [EXAMPLES.hall, "4001", "BLDG", "common parts of the building"]]) {
    const name = place === "common parts of the building" ? "H1" : "H0";
    const said = await page(await receiptOf(building, id, apartment, { name }));
    assert.deepEqual([said.verdict, said.tone], [GOOD, "yes"], place);
    assert.deepEqual(about(said, PLACE), [`The city's record, by this site's copy of Dec 23, 2026, has violation ${id} in the same place: ${ADDRESS[building]}, ${place}.`]);
  }
});

test("a receipt of the example has no apartment's number: it checks out, the check page says that the number is left out and says it nowhere; the whole building passed off so is red", async () => {
  const good = await receiptOf(BUILDINGS.many, "1005", "HIDDEN");
  const { withoutNumber } = await import(pathToFileURL(path.join(OUT, "public/js/nyc-copy.js")).href);
  // The receipt has the city's text as the example has it, too.
  const example = await good.edited((r) => { r.subject.violation.text = withoutNumber({ apartment: "3A", text: r.subject.violation.text }).text; });
  const said = await page(example);
  assert.deepEqual([said.verdict, said.tone], [GOOD, "yes"]);
  assert.deepEqual(about(said, PLACE), [`The city's record, by this site's copy of Dec 23, 2026, has violation 1005 at ${ADDRESS[BUILDINGS.many]}, in an apartment. The receipt leaves out the number of that apartment, as this site's example does.`]);
  assert.ok(said.shown.some((l) => l.startsWith(`For: ${ADDRESS[BUILDINGS.many]} · apartment (number hidden) · violation 1005, as in the city's record`)), said.lines.join("\n"));
  assert.doesNotMatch(JSON.stringify([said, await lookUp(example.text)]), /\b3-?A\b/);
  const hall = await page(await receiptOf(EXAMPLES.hall, "4001", "HIDDEN"));
  assert.deepEqual([hall.tone, hall.verdict], ["no", "This receipt does not match the city's record: the city has violation 4001 for the whole building, and the receipt says the apartment (number hidden)."]);
});

test("the same house written another way, or by another number of the building or none, is the same place; the line has both spellings", async () => {
  const same = `The city's record, by this site's copy of Dec 23, 2026, has violation 1005 in the same place: ${ADDRESS[BUILDINGS.many]}, apartment 3A.`;
  for (const address of ["1 Sample St, Bronx", "1 (1–5) SAMPLE STREET, Bronx 10451", "1 SAMPLE STREET, Bronx 10499"]) {
    const said = await page(await receiptOf(BUILDINGS.many, "1005", "3A", { address }));
    assert.deepEqual([said.verdict, said.tone, about(said, PLACE)], [GOOD, "yes", [`${same} The receipt writes the address as ${address}.`]]);
  }
  for (const [building, address] of [["777", ADDRESS[BUILDINGS.many]], [EXAMPLES.door, ADDRESS[BUILDINGS.many]], [undefined, ADDRESS[BUILDINGS.many]], [BUILDINGS.many, ""]]) {
    const said = await page(await receiptOf(building, "1005", "3A", { address }));
    assert.deepEqual([said.tone, about(said, PLACE)], ["yes", [same]], `${building}, "${address}"`);
  }
  // A longer range, or another number in it, as the city came to write these buildings; the other side of the street and the next house are others.
  const { sameHouse } = await import(pathToFileURL(path.join(OUT, "public/verify/records.js")).href);
  const now = { housenumber: "264", lowhousenumber: "248", highhousenumber: "270", streetname: "WEBSTER AVENUE", boroid: "3" };
  for (const [address, want] of [["260 (248–270) WEBSTER AVENUE, Brooklyn 11230", true], ["264 (248–266) WEBSTER AVENUE, Brooklyn 11230", true], ["264 Webster Ave", true], ["272 WEBSTER AVENUE, Brooklyn 11230", false], ["261 WEBSTER AVENUE, Brooklyn 11230", false],
    ["264 WEBSTER STREET, Brooklyn 11230", false], ["264 WEBSTER AVENUE, Bronx 10456", false], ["WEBSTER AVENUE", false], ["", false]]) assert.equal(sameHouse(address, now), want, address);
  const rear = { housenumber: "187 REAR", lowhousenumber: "187 REAR", highhousenumber: "187 REAR", streetname: "HESTER STREET", boroid: "1" };
  for (const [address, want] of [["187 REAR HESTER STREET, Manhattan 10013", true], ["187 HESTER STREET, Manhattan 10013", false], ["187 REAR HESTER STREET, Bronx 10451", false]]) assert.equal(sameHouse(address, rear), want, address);
  assert.equal(sameHouse("168 1/2 DELANCEY STREET, Manhattan 10002", { housenumber: "168 1/2", streetname: "DELANCEY STREET", boroid: 1 }), true);
});

test("a receipt with another address than the city's for its violation is red, also with a booking for that address, by the building's number or without one", async () => {
  const RED = `This receipt does not match the city's record: the city has violation 1005 at ${ADDRESS[BUILDINGS.many]}, and the receipt gives another address.`;
  // Another house, another street, another borough, no address at all in words; the apartment does not matter then.
  for (const [address, apartment] of [["3 SAMPLE STREET, Bronx 10451", "3A"], ["1 OTHER STREET, Bronx 10451", "9Z"], ["1 SAMPLE STREET, Brooklyn 11201", "3A"], ["somewhere", "3A"], [ADDRESS[EXAMPLES.door], "3A"]]) {
    const receipt = await receiptOf(BUILDINGS.many, "1005", apartment, { address });
    // In another borough than the contractors were told: the receipt says that against itself, and a line has the city's record.
    const itself = /Brooklyn/.test(address);
    for (const said of [await page(receipt), await page(receipt, { fromLink: true, booking: await receipt.sign() })]) {
      assert.deepEqual([said.verdict, said.tone, about(said, PLACE)], itself ? ["This receipt does not match itself: it says the borough is the Bronx, and its address is in Brooklyn.", "no", [RED]] : [RED, "no", []], address);
    }
  }
  // Another number of the building with the right address: the violation is found by the address, and the apartment is compared.
  const moved = await page(await receiptOf("777", "1005", "9Z", { address: ADDRESS[BUILDINGS.many] }));
  assert.deepEqual([moved.tone, moved.verdict], ["no", "This receipt does not match the city's record: the city has violation 1005 in apartment 3A, and the receipt says apartment 9Z."]);
});

test("a receipt that names another place than the city's record is red, whatever is signed on it, also with a booking for that place", async () => {
  const start = "This receipt does not match the city's record: the city has violation";
  for (const [building, id, apartment, name, words] of [[BUILDINGS.many, "1005", "BLDG", "H1", "1005 in apartment 3A, and the receipt says the whole building."], [BUILDINGS.many, "1005", null, "H1", "1005 in apartment 3A, and the receipt says the whole building."],
    [BUILDINGS.many, "1005", "9Z", "H0", "1005 in apartment 3A, and the receipt says apartment 9Z."], [EXAMPLES.hall, "4001", "2B", "H0", "4001 for the whole building, and the receipt says apartment 2B."],
    [EXAMPLES.door, "3004", "2NDFLO", "H0", "3004 in the private house, and the receipt says the 2nd floor."]]) {
    const receipt = await receiptOf(building, id, apartment, { name });
    const booked = await receipt.sign();
    for (const said of [await page(receipt), await page(receipt, { fromLink: true }), await page(receipt, { fromLink: true, booking: booked }), await page({ ...receipt, sha256: "" })]) {
      assert.deepEqual([said.verdict, said.tone], [`${start} ${words}`, "no"]);
      assert.deepEqual(about(said, PLACE), [], "the verdict says it, no line does");
      assert.deepEqual(about(said, /^No tenant's answer/), name === "H1" ? ["No tenant's answer is on this receipt."] : [], "not that no door was to be asked about");
    }
  }
  // One that does not check out anyway keeps its verdict, and a line has the city's record.
  const bad = await receiptOf(BUILDINGS.many, "1005", "9Z");
  const receipt = JSON.parse(bad.text);
  receipt.parties.find((p) => p.id === "larkspur").terms[0].usd = 95;
  const said = await page({ text: JSON.stringify(receipt), sha256: bad.sha256 });
  assert.equal(said.tone, "no");
  assert.deepEqual(about(said, PLACE), [`${start} 1005 in apartment 3A, and the receipt says apartment 9Z.`]);
});

test("the lines for the place and the date say whose they are: the city's when its record has them so, else the receipt's; what was not compared, or is not as it was, stands under the verdict", async () => {
  const two = ({ shown }) => shown.filter((l) => /^(For|Visit): /.test(l)).map((l) => l.replaceAll("\u00a0", " "));
  const WHERE = "For: 1 SAMPLE STREET, Bronx 10451 · apartment 3A · violation 1005";
  const own = await receiptOf(BUILDINGS.many, "1005", "3A");
  const found = await page(own);
  assert.deepEqual(two(found), [`${WHERE}, as in the city's record (copy of Dec 23, 2026).`, "Visit: Wed Dec 9, 2026, 1 PM to 5 PM, 8 days before the city's date to correct, Dec 17, 2026."]);
  // The city's record and the registers have it all so: that is said in full under Details only.
  assert.deepEqual([about({ lines: found.shown.slice(5) }, /city's record|register/), about({ lines: found.more }, /city's record|registers/).length], [[], 3]);
  // Another date, another place, no such violation any more, and a copy that cannot be read.
  const later = await page(await receiptOf(BUILDINGS.many, "1005", "3A", { correctBy: "2027-06-30" }));
  assert.deepEqual(two(later), [`${WHERE}, as in the city's record (copy of Dec 23, 2026).`, "Visit: Wed Dec 9, 2026, 1 PM to 5 PM, 203 days before the date to correct on this receipt, Jun 30, 2027."]);
  for (const [receipt, warning] of [[await receiptOf(BUILDINGS.many, "1005", "9Z"), null], [await receiptOf(BUILDINGS.many, "999", "3A", { borough: "BRONX", correctBy: "2026-12-17" }), /^This site's copy of Dec 23, 2026 has no violation 999 /]]) {
    const said = await page(receipt);
    const [where, when] = two(said);
    assert.ok(where.endsWith(", as the owner's site wrote it."), where);
    assert.ok(when.endsWith(", 8 days before the date to correct on this receipt, Dec 17, 2026."), when);
    if (warning) assert.equal(said.shown.filter((l) => warning.test(l)).length, 1);
  }
  broken.add("copy/meta.json");
  const unread = await page(own);
  broken.delete("copy/meta.json");
  assert.ok(two(unread)[0].endsWith(", as the owner's site wrote it."));
  assert.equal(unread.shown.filter((l) => /could not be read just now/.test(l)).length, 1);
  // A license that the register has otherwise by now, and one that it cannot be asked for.
  const changed = await page(await receiptOf(BUILDINGS.many, "1005", "3A", { licenses: { larkspur: { status: "Active", expires: "2027-01-31" } } }));
  assert.equal(changed.shown.filter((l) => /It may have changed since\.$/.test(l)).length, 1);
  broken.add("data/sample-register.json");
  assert.equal((await page(own)).shown.filter((l) => /the register could not be read just now/.test(l)).length, 1);
  broken.delete("data/sample-register.json");
});

test("a receipt with another date to correct than the city's is red, also with the contractor's booking for it; one that the city has moved since is not", async () => {
  const RED = (now, said) => `This receipt does not match the city's record: the city's date to correct violation 1005 is ${now}, and the receipt says ${said}.`;
  // The contractors signed that date, and the visit follows from it.
  const forged = await receiptOf(BUILDINGS.many, "1005", "3A", { correctBy: "2027-06-30" });
  for (const said of [await page(forged), await page(forged, { fromLink: true }), await page(forged, { fromLink: true, booking: await forged.sign() })]) {
    assert.deepEqual([said.verdict, said.tone, about(said, /date to correct/)], [RED("Dec 17, 2026", "Jun 30, 2027"), "no", []]);
  }
  // The violation's date is the city's, and the one that the contractors were told is not; or no date at all.
  const told = await page(await forged.edited((r) => { r.subject.violation.correctBy = "2026-12-17"; }));
  assert.deepEqual([told.verdict, told.tone], [RED("Dec 17, 2026", "Jun 30, 2027"), "no"]);
  const own = await receiptOf(BUILDINGS.many, "1005", "3A");
  assert.deepEqual([(await page(own)).verdict, (await page(await own.edited((r) => { r.subject.violation.correctBy = "soon"; }))).verdict], [GOOD, RED("Dec 17, 2026", '"soon"')]);
  const none = await page(await own.edited((r) => { delete r.subject.violation.correctBy; }));
  assert.deepEqual([none.tone, about(none, /date to correct/)], ["", []], "the owner's terms are not this site's then");
  // The place comes first.
  const both = await receiptOf(BUILDINGS.many, "1005", "9Z", { correctBy: "2027-06-30" });
  assert.match((await page(both)).verdict, /and the receipt says apartment 9Z\.$/);
  // The city has given the violation a later date after this receipt: both dates have been its own.
  const file = "copy/violations/2-10451.json";
  const moved = structuredClone(smallCopy()[file.slice(5)]);
  moved.violation_fields.push("newcorrectbydate");
  for (const b of Object.values(moved.buildings)) for (const v of b.violations) v.push(v[0] === "1005" ? "2027-01-20" : "");
  other.set(file, moved);
  const before = await page(own, { fromLink: true, booking: await own.sign() });
  assert.deepEqual([before.verdict, before.tone, about(before, PLACE).length, about(before, /date to correct/)], ["The receipt checks out, and the contractor's site signed the booking for it.", "yes", 2,
    ["The city's record now has Jan 20, 2027 as the date to correct violation 1005. It was Dec 17, 2026 before, as the receipt says."]]);
  const after = await page(await receiptOf(BUILDINGS.many, "1005", "3A", { correctBy: "2027-01-20" }));
  assert.deepEqual([after.verdict, after.tone, about(after, /date to correct/)], [GOOD, "yes", []]);
  assert.equal((await page(forged)).verdict, RED("Jan 20, 2027", "Jun 30, 2027"));
  // The city sent a new notice of the violation after the day of the receipt, with a date of its own: the one before it is not in the copy.
  const again = structuredClone(smallCopy()[file.slice(5)]);
  const [issued, due] = ["novissueddate", "originalcorrectbydate"].map((name) => again.violation_fields.indexOf(name));
  const row = Object.values(again.buildings).flatMap((b) => b.violations).find((v) => v[0] === "1005");
  row[due] = "2027-01-20";
  other.set(file, again);
  for (const [day, want] of [["2026-12-16", ["The signatures on this receipt fit. Its address and violation could not be compared with the city's record.", "",
    ["The city sent a new notice of violation 1005 on Dec 16, 2026, after this receipt. Its date to correct is now Jan 20, 2027, and the receipt says Dec 17, 2026."]]], ["2026-12-07", [RED("Jan 20, 2027", "Dec 17, 2026"), "no", []]]]) {
    row[issued] = day;
    const said = await page(own, { fromLink: true, booking: await own.sign() });
    assert.deepEqual([said.verdict, said.tone, about(said, /date to correct/)], want, day);
  }
  other.clear();
});

test("a receipt whose contractors priced another order than the city's for its violation is red, also with a booking; one from before they signed the order has none to compare", async () => {
  const RED = "This receipt does not match the city's record: the city's order for violation 1005 is “REPAIR THE BROKEN OR DEFECTIVE PLASTERED SURFACES AND PAINT IN A UNIFORM COLOR THE CEILING IN THE BATHROOM”, and the contractors on the receipt priced another one.";
  // Every signature fits: the owner's page sent the contractors a smaller job, and the visit follows from their prices.
  const cheap = await receiptOf(BUILDINGS.many, "1005", "3A", { order: "REFIT DOOR IN THE BATHROOM" });
  for (const receipt of [cheap, await cheap.edited((r) => { r.subject.violation.text = "REFIT DOOR IN THE BATHROOM"; })]) {
    for (const said of [await page(receipt), await page(receipt, { fromLink: true }), await page(receipt, { fromLink: true, booking: await receipt.sign() })]) {
      assert.deepEqual([said.verdict, said.tone, about(said, /priced another/)], [RED, "no", []]);
      assert.equal(said.records.place.state, "same");
    }
  }
  assert.deepEqual((await page(cheap)).records.place.order, { now: "REPAIR THE BROKEN OR DEFECTIVE PLASTERED SURFACES AND PAINT IN A UNIFORM COLOR THE CEILING IN THE BATHROOM", said: "REFIT DOOR IN THE BATHROOM" });
  // The city's text of the hall names a story after the work; the order on a receipt does not.
  for (const [building, id, apartment, name] of [[BUILDINGS.many, "1005", "3A", "H0"], [EXAMPLES.hall, "4001", "", "H1"], [BUILDINGS.many, "1005", "3A", "H6"]]) {
    const said = await page(await receiptOf(building, id, apartment, { name }));
    assert.deepEqual([said.tone, said.records.place.order], [name === "H6" ? "" : "yes", null], `${id} ${name}: ${said.verdict}`);
  }
  // Signed when more of the place was left at the end of the order: the city's own words after it are no other order.
  const file = "copy/violations/2-10451.json";
  const changed = structuredClone(smallCopy()[file.slice(5)]);
  const at = changed.violation_fields.indexOf("novdescription");
  const START = "REPLACE OR REPAIR THE SELF-CLOSING DOORS THAT IS MISSING OR DEFECTIVE LATCH SET AT FIRE DOOR";
  Object.values(changed.buildings).flatMap((b) => b.violations).find((v) => v[0] === "1005")[at] = `§ 27-2005 HMC: ${START} LEADING TO BUILDING 57 LOCATED AT PUBLIC PARTS, 1st STORY`;
  other.set(file, changed);
  for (const [order, tone] of [[START, "yes"], [`${START} LEADING TO BUILDING 57`, "yes"], [`${START} LEADING TO BUILDING 58`, "no"], ["LATCH SET AT FIRE DOOR", "no"]]) {
    const { records, ...said } = await page(await receiptOf(BUILDINGS.many, "1005", "3A", { order }));
    assert.deepEqual([said.tone, records.place.city.order], [tone, START], `${order}: ${said.verdict}`);
  }
  other.clear();
});

test("the city's order, class, status and last day for the owner's report come from the copy, whatever the receipt writes: another class is red, another text is said, and an honest receipt has neither", async () => {
  const own = await receiptOf(BUILDINGS.many, "1005", "3A");
  const ORDER = "The city's order, by this site's copy of Dec 23, 2026: “REPAIR THE BROKEN OR DEFECTIVE PLASTERED SURFACES AND PAINT IN A UNIFORM COLOR THE CEILING IN THE BATHROOM”";
  const RECORD = "The city's record has violation 1005 as class B, with the status “NOV SENT OUT” and Dec 31, 2026 as the last day to report the correction.";
  const honest = await page(own, { fromLink: true, booking: await own.sign() });
  assert.deepEqual([honest.tone, honest.shown.includes(ORDER), honest.more.includes(RECORD), honest.lines.some((l) => /otherwise than|may have changed/.test(l))], ["yes", true, true, false], honest.lines.join("\n"));
  // Class, text, status and last day written anew, and the booking signed for just that receipt.
  const forged = await own.edited((r) => { Object.assign(r.subject.violation, { class: "A", certifyBy: "2027-12-31", status: "VIOLATION CLOSED", text: "REPLACE ONE DOOR KNOB" }); });
  const said = await page(forged, { fromLink: true, booking: await forged.sign() });
  assert.deepEqual([said.verdict, said.tone], ["This receipt does not match the city's record: the city has violation 1005 as class B, and the receipt says class A.", "no"]);
  assert.ok(said.shown.includes(ORDER) && said.shown.includes("The receipt writes the city's text otherwise than the city's record; the record's text is shown.") && said.shown.some((l) => l.startsWith(RECORD) && /VIOLATION CLOSED/.test(l)), said.shown.join("\n"));
  // The copy without the violation: what the receipt says is said as such.
  const gone = await page(await receiptOf(BUILDINGS.many, "999", "3A", { borough: "BRONX", correctBy: "2026-12-17" }));
  assert.equal(gone.records.place.city, undefined);
  assert.equal(gone.shown.filter((l) => /^The receipt says: “REPAIR THE BROKEN /.test(l)).length, 1);
});

test("a receipt whose contractors priced the work in another borough than the one its address is in is red by itself, with the city's record and without it", async () => {
  const ITSELF = (says, is) => `This receipt does not match itself: it says the borough is ${says}, and its address is in ${is}.`;
  const receipt = await receiptOf(BUILDINGS.many, "1005", "3A", { borough: "BROOKLYN" });
  const booking = await receipt.sign();
  // The violation is at that address: only the borough is another.
  for (const said of [await page(receipt), await page(receipt, { fromLink: true }), await page(receipt, { fromLink: true, booking })]) {
    assert.deepEqual([said.verdict, said.tone, about(said, /another address/)], [ITSELF("Brooklyn", "the Bronx"), "no", []]);
  }
  // Not in the copy, and with no copy to read.
  const gone = await receiptOf("300001", "17000001", "11E", { address: "213 EAST 26 STREET, Manhattan 10010" });
  const { verdict, tone, lines } = await page(gone, { fromLink: true, booking: await gone.sign() });
  assert.deepEqual([verdict, tone, lines.filter((l) => /has no violation 17000001 at 213 EAST 26 STREET, Manhattan: /.test(l)).length], [ITSELF("Brooklyn", "Manhattan"), "no", 1]);
  broken.add("copy/meta.json");
  assert.deepEqual([(await page(receipt)).verdict, (await page(gone)).tone], [ITSELF("Brooklyn", "the Bronx"), "no"]);
  broken.delete("copy/meta.json");
  // Every borough, in any case; an address that names none, or two, or something else after its street says nothing against the receipt.
  const at = async (borough, address) => {
    const said = await page(await receiptOf("300001", "17000001", "11E", { borough, address }));
    return said.tone === "no" ? said.verdict : said.tone;
  };
  const NAMES = ["Manhattan", "Bronx", "Brooklyn", "Queens", "Staten Island"];
  const said = (name) => (name === "Bronx" ? "the Bronx" : name);
  for (const borough of ["BROOKLYN", "BRONX", "QUEENS", "MANHATTAN"]) {
    const own = NAMES.find((name) => name.toUpperCase() === borough);
    for (const name of NAMES) assert.equal(await at(borough, `12 (12–14) SAMPLE AVENUE, ${name} 11201`), name === own ? "" : ITSELF(said(own), said(name)), `${borough}, ${name}`);
  }
  for (const address of ["1 OTHER ST, staten  island, NY 10301", "1 OTHER ST, Staten Island NY", "1 OTHER ST,STATEN ISLAND"]) assert.equal(await at("BROOKLYN", address), ITSELF("Brooklyn", "Staten Island"), address);
  for (const address of ["", "1 QUEENS", "1 MANHATTAN AVENUE", "1 OTHER ST Manhattan 10010", "1 OTHER ST, Queens, Manhattan 10010", "1 OTHER ST, New York 10010", "1 OTHER ST, Island 10301", "1 OTHER ST, Manhattan Beach", "1 QUEENS ST, Brooklyn 11201"]) {
    assert.equal(await at("BROOKLYN", address), "", address);
  }
  // The address names no borough: the city's record says in which one it is.
  const unnamed = await page(await receiptOf(BUILDINGS.many, "1005", "3A", { borough: "BROOKLYN", address: "1 SAMPLE STREET" }));
  assert.deepEqual([unnamed.verdict, unnamed.tone], [`This receipt does not match the city's record: the city has violation 1005 at ${ADDRESS[BUILDINGS.many]}, and the receipt gives another address.`, "no"]);
  // A receipt from before the sites signed names no borough.
  const old = await page(await (await receiptOf(BUILDINGS.many, "1005", "3A", { name: "H3" })).edited((r) => { delete r.subject.borough; }));
  assert.deepEqual([old.tone, about(old, PLACE).length], ["", 1]);
});

test("a violation that the copy does not have, or a copy that cannot be read: no green and no red, and the lines say what was not compared", async () => {
  const NEUTRAL = "The signatures on this receipt fit. Its address and violation could not be compared with the city's record.";
  const GONE = (id, at) => `This site's copy of Dec 23, 2026 has no violation ${id} at ${at}: it is closed, more than 30 days past its date, or not of this building.`;
  // Closed since; its whole building without an open violation; a violation of another building.
  // The last is a true number with a building and an address that are none of it: the copy cannot be asked for a violation by its number alone.
  for (const [building, id, at] of [[BUILDINGS.many, "999", "1 SAMPLE STREET, Bronx"], ["300001", "17000001", "100 SAMPLE STREET, Brooklyn"], [BUILDINGS.many, "4001", "1 SAMPLE STREET, Bronx"], ["777", "1005", "100 SAMPLE STREET, Brooklyn"]]) {
    const borough = at.split(", ")[1].toUpperCase();
    const receipt = await receiptOf(building, id, "11E", { borough });
    for (const said of [await page(receipt), await page(receipt, { fromLink: true, booking: await receipt.sign() })]) assert.deepEqual([said.verdict, said.tone, about(said, PLACE)], [NEUTRAL, "", [GONE(id, at)]]);
    // What was no green verdict before keeps its own words: from a link with no booking, with no hash, and what does not check out.
    assert.match((await page(receipt, { fromLink: true })).verdict, /^The visit follows from this receipt, and each site signed its own answer\. /);
    assert.match((await page({ ...receipt, sha256: "" })).verdict, /^The choice follows from this receipt's data\. Paste the hash/);
    assert.equal((await page({ ...receipt, sha256: "0".repeat(64) })).tone, "no");
    assert.match((await page(await receiptOf(building, id, "11E", { name: "9", borough }))).verdict, /no tenant's answer is on it\.$/);
  }
  const nowhere = await page(await receiptOf(BUILDINGS.many, "999", "11E", { address: "" }));
  assert.deepEqual([nowhere.verdict, about(nowhere, PLACE)], [NEUTRAL, [GONE("999", "the building on this receipt")]]);
  const UNREAD = "This site's copy of the city's record could not be read just now, so the place of the violation on the receipt was not compared with it.";
  const receipt = await receiptOf(BUILDINGS.many, "1005", "9Z");
  for (const file of ["copy/meta.json", "copy/buildings.json", "copy/violations/"]) {
    broken.add(file);
    const said = await page(receipt);
    assert.deepEqual([said.verdict, said.tone, about(said, PLACE)], [NEUTRAL, "", [UNREAD]], file);
    broken.delete(file);
  }
  // Read again by the next check on the same page once the file can be read.
  const { lookUp: samePage } = await import(`${pathToFileURL(path.join(OUT, "public/verify/records.js")).href}?page=again`);
  broken.add("copy/meta.json");
  assert.equal((await samePage(receipt.text)).place.state, "unread");
  broken.delete("copy/meta.json");
  assert.equal((await samePage(receipt.text)).place.state, "other");
});

test("each license is looked up again: the same, changed since, not there any more; one that had expired before the receipt's day, written in as valid, makes it red", async () => {
  const at = (options) => receiptOf(BUILDINGS.many, "1005", "3A", options);
  const honest = await page(await at());
  assert.deepEqual(about(honest, LICENSE), ["The license status on the receipt is not signed. Looked up again in this site's copies of the registers, they are as the receipt says: SAMPLE-HIC-1001 and SAMPLE-HIC-2002."]);
  assert.deepEqual([honest.verdict, honest.tone], [GOOD, "yes"]);
  // Thriftwell's license expired on Nov 15; the receipt is of Dec 7.
  const forged = await at({ licenses: { thriftwell: { status: "Active", expires: "2027-09-30" } } });
  assert.equal(JSON.parse(forged.text).decision.party, "thriftwell");
  for (const said of [await page(forged), await page(forged, { fromLink: true, booking: await forged.sign() })]) {
    assert.deepEqual([said.verdict, said.tone], ['This receipt does not match the license register: the license SAMPLE-HIC-2002 of Thriftwell Repairs expired on Nov 15, 2026, and the receipt of Dec 7, 2026 says "Active", to Sep 30, 2027.', "no"]);
  }
  // Otherwise the register may have changed after the receipt's day: renewed, or expired since.
  for (const [own, words] of [[{ larkspur: { status: "Active", expires: "2027-01-31" } }, 'The license SAMPLE-HIC-1001 of Larkspur Repairs: the register now says "Active", to Sep 30, 2027, and the receipt of Dec 7, 2026 says "Active", to Jan 31, 2027. It may have changed since.'],
    [{ larkspur: { status: "Ready for Renewal", expires: "2027-09-30" } }, 'The license SAMPLE-HIC-1001 of Larkspur Repairs: the register now says "Active", to Sep 30, 2027, and the receipt of Dec 7, 2026 says "Ready for Renewal", to Sep 30, 2027. It may have changed since.']]) {
    const said = await page(await at({ licenses: own }));
    assert.deepEqual([said.verdict, said.tone, about(said, LICENSE).filter((l) => !/^The license status/.test(l))], [GOOD, "yes", [words]]);
  }
  // On the receipt it was suspended, or not in the register at all, and so not picked: a word, and no more. So with one that has left the register since.
  const words = async (options) => {
    const { tone, lines } = await page(await at(options));
    return [tone, lines.filter((l) => /^The license [A-Z\d]/.test(l))];
  };
  assert.deepEqual(await words({ licenses: { thriftwell: { status: "Suspended", expires: "2026-11-15" } } }), ["yes", ['The license SAMPLE-HIC-2002 of Thriftwell Repairs: the register now says "Expired", to Nov 15, 2026, and the receipt of Dec 7, 2026 says "Suspended", to Nov 15, 2026. It may have changed since.']]);
  assert.deepEqual(await words({ licenses: { thriftwell: { status: null, expires: null } } }), ["yes", ['The license SAMPLE-HIC-2002 of Thriftwell Repairs: the register now says "Expired", to Nov 15, 2026, and the receipt of Dec 7, 2026 says that it was not there. It may have changed since.']]);
  other.set("data/sample-register.json", { licenses: [{ license_nbr: "SAMPLE-HIC-2002", license_status: "Expired", lic_expir_dd: "2026-11-15" }] });
  assert.deepEqual(await words(), ["yes", ['The license SAMPLE-HIC-1001 of Larkspur Repairs: the register now does not have it, and the receipt of Dec 7, 2026 says "Active", to Sep 30, 2027. It may have changed since.']]);
  other.clear();
  broken.add("data/sample-register.json");
  const unread = await page(await at());
  assert.deepEqual([unread.tone, about(unread, LICENSE)], ["yes", ["The license status on the receipt is not signed, and the register could not be read just now to look it up again."]]);
  broken.delete("data/sample-register.json");
});

test("looked up are only this site's own contractors, by the number each declares, and files of this site only: no number, building or text off a receipt goes into an address", async () => {
  asked = [];
  const receipt = JSON.parse((await receiptOf(BUILDINGS.many, "1005", "3A")).text);
  receipt.parties.push(...Array.from({ length: 50 }, (_, i) => ({ id: `x${i}`, role: "contractor", terms: [{ kind: "offer", id: `X-${i}`, usd: 1, windows: [], credential: { number: `${i}`, status: "Active", expires: null } }] })));
  receipt.parties.find((p) => p.id === "larkspur").terms[0].credential.number = "../../0674161-DCA";
  const { licenses } = await lookUp(JSON.stringify(receipt));
  assert.deepEqual(licenses.map((l) => l.number), ["SAMPLE-HIC-2002"]);
  assert.deepEqual([...new Set(asked)].sort(), ["copy/buildings.json", "copy/meta.json", "copy/violations/2-10451.json", "data/sample-register.json", "data/status-map.json", "data/street-aliases.json", "data/work-types.json"]);
  // What is no receipt, or names nothing to compare: nothing is read of the city's record, and nothing throws.
  asked = [];
  for (const [text, want] of [["{", null], ["[]", null], ["null", null], ["5", null], ['{"parties":5}', null], ['{"parties":[]}', { place: null, licenses: [] }], ['{"parties":[null,5,{"id":"larkspur","terms":5}],"subject":5}', { place: null, licenses: [] }],
    ['{"parties":[],"subject":{"building":{"id":"900001"},"violation":{}}}', { place: null, licenses: [] }]]) assert.deepEqual(await lookUp(text), want, text);
  assert.deepEqual(asked, []);
  assert.equal((await lookUp('{"parties":[],"subject":{"building":{"id":{"a":1}},"violation":{"id":["1005"],"apartment":5}}}')).place.state, "gone");
  // The kit's sample receipt names no building: no line of the city's record, and its licenses are the register's.
  const sample = await readFile(path.join(OUT, "public/verify/sample-receipt.json"), "utf8");
  const { place, licenses: own } = await lookUp(sample);
  assert.deepEqual([place, own.map((l) => l.state)], [null, ["same", "same"]]);
});

test("the example run's receipt and its place in the full copy", { skip: !existsSync(path.join(FULL, "meta.json")) && "no copy" }, async () => {
  const run = JSON.parse(await readFile(new URL("../../data/example-run.json", import.meta.url), "utf8"));
  const { violations, id, label } = run.building;
  const { apartment } = violations.find((v) => v.id === run.violationId);
  const out = fileURLToPath(new URL("../../dist/test-site-records-full/", import.meta.url));
  await buildSite({ out, copy: FULL });
  const { lookUp: onFull } = await import(pathToFileURL(path.join(out, "public/verify/records.js")).href);
  const { place } = await onFull(JSON.stringify({ parties: [], subject: { building: { id, address: label }, violation: { id: run.violationId, apartment } } }));
  assert.ok(["same", "gone"].includes(place.state), JSON.stringify(place));
});

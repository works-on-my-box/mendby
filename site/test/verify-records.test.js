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
let made, visit, checkReceipt, checkWords;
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
  made = await receipts();
});
after(() => { globalThis.fetch = realFetch; });

// The page's own reading, each time as on a page just opened.
let pages = 0;
const lookUp = async (text) => (await import(`${pathToFileURL(path.join(OUT, "public/verify/records.js")).href}?page=${pages += 1}`)).lookUp(text);
// A receipt whose signatures all fit, of this violation in this building: nobody signs either. licenses: by contractor.
// address: by default the building's, as the page has it.
const ADDRESS = { [BUILDINGS.many]: "1 SAMPLE STREET, Bronx 10451", [EXAMPLES.door]: "12 SAMPLE AVENUE, Brooklyn 11201", [EXAMPLES.hall]: "40-12 SAMPLE ROAD, Queens 11101" };
const receiptOf = async (building, id, apartment, { name = "H0", licenses = {}, address = ADDRESS[building] ?? "100 SAMPLE STREET, Brooklyn 11201" } = {}) => {
  const receipt = JSON.parse(made.cases.find((c) => c.name.startsWith(`${name} `)).text);
  Object.assign(receipt.subject, { building: { id: building, address }, violation: { ...receipt.subject.violation, id, apartment } });
  for (const p of receipt.parties) {
    if (p.role === "contractor") p.terms[0].credential = { number: p.terms[0].credential.number, ...{ larkspur: { status: "Active", expires: "2027-09-30" }, thriftwell: { status: "Expired", expires: "2026-11-15" } }[p.id], ...licenses[p.id] };
  }
  // The choice follows from the licenses: made anew, as its site would.
  const { solve } = await import("../../accord/index.js");
  const terms = receipt.parties.map((p) => ({ ...p, terms: p.terms.map((t) => (t.kind === "maxPrice" ? { ...t, usd: 400 } : t)) }));
  receipt.decision = solve({ asOf: receipt.asOf, parties: terms }).decision;
  const text = JSON.stringify(receipt);
  return { text, sha256: (await checkReceipt(text)).sha256 };
};
const page = async ({ text, sha256 }, { fromLink = false, booking = null } = {}) => {
  const [result, records] = [await checkReceipt(text, sha256, undefined, { fromLink, keysFor: async (id) => made.keys[id] ?? null, booking: booking && { text: booking, ...visit } }), await lookUp(text)];
  return { ...checkWords(result, text, { fromLink, records }), records };
};
const GOOD = "The receipt checks out.";
const about = ({ lines }, re) => lines.filter((l) => re.test(l));
const PLACE = /city's record|open violations/;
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
    for (const said of [await page(receipt), await page(receipt, { fromLink: true, booking: await made.sign(receipt) })]) assert.deepEqual([said.verdict, said.tone, about(said, PLACE)], [RED, "no", []], address);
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
    const booked = await made.sign(receipt);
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

test("a violation that the copy does not have any more is nothing against the receipt, nor is a copy that cannot be read", async () => {
  const GONE = (id) => `Violation ${id} is not in this site's copy of the city's open violations of Dec 23, 2026: it may be closed, or more than 30 days past its deadline by now. So its place on the receipt could not be compared with the city's record.`;
  // Closed since; its whole building without an open violation; a violation of another building.
  // The last is a true number with a building and an address that are none of it: the copy cannot be asked for a violation by its number alone.
  for (const [building, id] of [[BUILDINGS.many, "999"], ["300001", "17000001"], [BUILDINGS.many, "4001"], ["777", "1005"]]) {
    const receipt = await receiptOf(building, id, "11E");
    const said = await page(receipt);
    assert.deepEqual([said.verdict, said.tone, about(said, PLACE)], [GOOD, "yes", [GONE(id)]]);
    assert.equal((await page(receipt, { fromLink: true, booking: await made.sign(receipt) })).tone, "yes");
  }
  const UNREAD = "This site's copy of the city's record could not be read just now, so the place of the violation on the receipt was not compared with it.";
  const receipt = await receiptOf(BUILDINGS.many, "1005", "9Z");
  for (const file of ["copy/meta.json", "copy/buildings.json", "copy/violations/"]) {
    broken.add(file);
    const said = await page(receipt);
    assert.deepEqual([said.verdict, said.tone, about(said, PLACE)], [GOOD, "yes", [UNREAD]], file);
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
  for (const said of [await page(forged), await page(forged, { fromLink: true, booking: await made.sign(forged) })]) {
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

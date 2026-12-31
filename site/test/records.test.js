// What the page says of a city record, word for word: the owner's report, what the city saw after
// it, an order to vacate, and the city's own words about the status. On a copy with the city's
// date of the report and on one without it (records.js).
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { apartmentsOf, CITY_PAGES, compileDictionaries, describeViolation, inApartment, listOrder, missedDateCost, namesFloor, NUMBER_HIDDEN, NycCopy, violationWords, withoutNumber, withoutNumbers, workTypeOf } from "../public/js/nyc-copy.js";
import { openViolations } from "../public/js/open-violations.js";
import { BUILDINGS, EXAMPLES, smallCopy, TODAY } from "./records.js";

const read = (name) => JSON.parse(readFileSync(new URL(`../../data/${name}`, import.meta.url), "utf8"));
const dictionaries = { statusMap: read("status-map.json"), workTypes: read("work-types.json"), streetAliases: read("street-aliases.json") };
const dicts = compileDictionaries(dictionaries);
const HOUSE_PAGE = "https://hpdonline.nyc.gov/hpdonline/building/900001";

// The small copy, opened as the page opens it, at noon in New York on TODAY.
async function open(options) {
  const files = smallCopy(options);
  const data = { "status-map.json": dictionaries.statusMap, "work-types.json": dictionaries.workTypes, "street-aliases.json": dictionaries.streetAliases };
  const fetchJson = async (url) => {
    const found = url.startsWith("copy/") ? files[url.slice(5)] : data[url.slice(5)];
    assert.ok(found, url);
    return { data: JSON.parse(JSON.stringify(found)), bytes: 0 };
  };
  return new NycCopy({ copyBase: "copy/", dictBase: "data/", fetchJson, now: () => new Date(`${TODAY}T17:00:00Z`) }).open();
}
async function cards(options) {
  const copy = await open(options);
  const all = {};
  for (const [id, file] of Object.values(BUILDINGS).map((x) => [x, "2-10451"])) {
    const building = await copy.building({ id, file });
    for (const v of building.violations) all[v.id] = { ...v, words: copy.words(v, building), building };
  }
  return all;
}
const texts = (card) => card.words.lines.map((line) => line.text);
const T = "Not fixed? The tenant can challenge the owner's report by phone, e-mail or mail, as HPD's letter to the tenant (form CIV-14) says, or make a new complaint to 311.";

test("a violation's own line: its number, when the city issued it and since when it has its status", async () => {
  const all = await cards();
  assert.equal(all[1001].words.record, "Violation 1001 · issued Nov 17 · status since Dec 15");
  assert.equal(all[1003].words.record, "Violation 1003 · issued Dec 15 · status since Dec 15");
});

test("the owner's report with the city's date: when, what the city did about it, what the tenant can do, and no visit", async () => {
  const all = await cards();
  assert.deepEqual(texts(all[1001]), ["The owner told the city on Nov 26 that this is corrected. The city plans to inspect again. No visit is suggested.", T]);
  assert.deepEqual(all[1001].words.lines[1].links, { "form CIV-14": CITY_PAGES.civ14, 311: CITY_PAGES.complaint });
  assert.equal(all[1001].plan.offered, false);
  assert.equal(all[1001].plan.reason, texts(all[1001])[0], "the assistant reads the same");
  assert.deepEqual(texts(all[1007]), ["The owner told the city on Nov 26 that this is corrected. The city has not confirmed it. No visit is suggested.", T,
    "Unless the city inspects again, it closes the violation on the owner's word 70 days after that report: on or after Feb 4, 2027."]);
  assert.deepEqual(all[1007].words.lines[2].links, { "70 days": CITY_PAGES.penalties });
});

test("the city found it still there after the report: both are said and a visit can be planned", async () => {
  const all = await cards();
  assert.deepEqual(texts(all[1002]), ["The owner told the city on Dec 2 that this is corrected. On Dec 8 the city inspected again and found it not corrected."]);
  assert.equal(all[1002].plan.offered, true);
  assert.deepEqual(texts(all[1012]), ["The owner told the city on Nov 20 that this is corrected. "
    + "The city inspected again, found it not corrected and recorded the owner's report as false."]);
  assert.equal(all[1012].plan.offered, true);
});

test("no report in the record: said under the city's text; past the date, until when the owner can still report", async () => {
  const all = await cards();
  assert.deepEqual(texts(all[1005]), ["The date to correct has passed. The owner can still report the correction to the city until Dec 31."]);
  assert.deepEqual(texts(all[1006]), []);
  for (const id of [1005, 1006]) {
    assert.equal(all[id].plan.offered, true);
    assert.equal(all[id].words.noReport.text, "The city's record shows no report from the owner that this is corrected.");
  }
  for (const id of [1001, 1002, 1007, 1012, 1013, 1014]) assert.equal(all[id].words.noReport, null, id);
});

// One violation described and worded for TODAY.
const say = (fields, order = null) => {
  const v = describeViolation({ violationid: "1", class: "B", apartment: "3A", novissueddate: "2026-10-22", originalcorrectbydate: "2026-11-26",
    originalcertifybydate: "2026-12-10", novdescription: "§ 27-2005 ADM CODE REPAIR THE BROKEN OR DEFECTIVE PLASTERED SURFACES", currentstatusdate: "2026-12-08", ...fields }, TODAY, dicts, order);
  return { ...v, words: violationWords(v, { today: TODAY, dicts, officialUrl: HOUSE_PAGE }) };
};
const first = (fields) => texts(say(fields))[0];

test("each status has its own words after the owner's report", () => {
  const told = "The owner told the city on Dec 12 that this is corrected.";
  const certifieddate = "2026-12-12";                  // after the last day to report, Dec 10
  for (const [currentstatus, after] of Object.entries({
    "NOV SENT OUT": "The city has not confirmed it. No visit is suggested.",
    "NOV CERTIFIED ON TIME": "The city has not confirmed it. No visit is suggested.",
    "NOV CERTIFIED LATE": "The report came after the city's date, so the city did not accept it. No visit is suggested: by the owner's report it is corrected.",
    "INVALID CERTIFICATION": "The city did not accept the paperwork of that report. No visit is suggested: by the owner's report it is corrected.",
    "VIOLATION WILL BE REINSPECTED": "The city plans to inspect again. No visit is suggested.",
    "FIRST NO ACCESS TO RE- INSPECT VIOLATION": "An inspector came to check and could not get in. No visit is suggested.",
    "SECOND NO ACCESS TO RE-INSPECT VIOLATION": "An inspector came to check and could not get in. No visit is suggested.",
  })) {
    assert.equal(first({ currentstatus, certifieddate }), `${told} ${after}`, currentstatus);
    assert.equal(texts(say({ currentstatus, certifieddate }))[1], /LATE|INVALID/.test(currentstatus) ? "Not fixed? The tenant can make a new complaint to 311." : T, currentstatus);
  }
  assert.equal(first({ currentstatus: "DEFECT LETTER ISSUED", certifieddate: "" }),
    "The city saw this corrected. Paperwork is still missing, so the record stays open. No visit is suggested.");
  assert.equal(first({ currentstatus: "VIOLATION REOPEN", certifieddate: "" }), "The city returned this violation to open on Dec 8.");
  assert.equal(first({ currentstatus: "NOT COMPLIED WITH", certifieddate: "" }), "On Dec 8 the city inspected again and found it not corrected.");
  assert.equal(first({ currentstatus: "CERTIFICATION POSTPONMENT DENIED", certifieddate: "2026-12-02" }),
    "The city's record has a certification date, Dec 2, next to this status. What the date means here the city's definitions do not say: see the city's page.");
});

test("reported by the status alone: the city's page has the date only where the city always has one, and only a copy without the field says so", () => {
  const told = (status) => `The owner has told the city that this is corrected (status: ${status}).`;
  const after = "The city has not confirmed it. No visit is suggested.";
  assert.equal(first({ currentstatus: "CIV14 MAILED" }), `${told("CIV14 MAILED")} The city's page has the date. ${after}`);
  assert.equal(first({ currentstatus: "CIV14 MAILED", certifieddate: "" }), `${told("CIV14 MAILED")} ${after}`);
  // HPD Online shows no date for many records with this status.
  for (const certifieddate of [undefined, ""]) {
    assert.equal(first({ currentstatus: "INVALID CERTIFICATION", certifieddate }),
      `${told("INVALID CERTIFICATION")} The city did not accept the paperwork of that report. No visit is suggested: by the owner's report it is corrected.`);
  }
});

test("a report from before the city's present notice is not a report about it: both dates are said, and a visit can be planned", async () => {
  const all = await cards();
  // Both dates with their years: "Aug 4, 2014 … Dec 16" would read as one year.
  const said = "The owner told the city on Aug 4, 2014 that this was corrected. The city sent a new notice on Dec 16, 2026.";
  assert.deepEqual(texts(all[1016]), [said]);
  assert.deepEqual([all[1016].reported, all[1016].plan.offered, all[1016].words.noReport], [false, true, null]);
  const before = { novissueddate: "2026-12-16", certifieddate: "2014-08-04" };
  // The rest of the rules as for a violation the owner has not reported.
  assert.deepEqual(texts(say({ ...before, currentstatus: "NOV SENT OUT", originalcorrectbydate: "2026-12-21", originalcertifybydate: "2026-12-30" })),
    [said, "The date to correct has passed. The owner can still report the correction to the city until Dec 30."]);
  assert.deepEqual(texts(say({ ...before, currentstatus: "NOT COMPLIED WITH", currentstatusdate: "2026-12-20" })), [`${said} On Dec 20 the city inspected again and found it not corrected.`]);
  assert.equal(say({ ...before, currentstatus: "DEFECT LETTER ISSUED" }).plan.reason, `${said} The city saw this corrected. Paperwork is still missing, so the record stays open. No visit is suggested.`);
  assert.equal(say({ ...before, currentstatus: "NOV SENT OUT", novdescription: "ABATE THE INFESTATION CONSISTING OF ROACHES" }).plan.reason, "Pests: needs a different kind of specialist; no visit is planned here.");
  assert.equal(say({ ...before, currentstatus: "SOMETHING NEW" }).reported, false);
  // The same day, or no date of the notice: the report counts. So does it where the status itself says that the owner reported.
  for (const novissueddate of ["2014-08-04", "", undefined]) {
    const v = say({ certifieddate: "2014-08-04", novissueddate, currentstatus: "NOV SENT OUT" });
    assert.deepEqual([v.reported, texts(v)[0]], [true, "The owner told the city on Aug 4, 2014 that this is corrected. The city has not confirmed it. No visit is suggested."]);
  }
  assert.equal(say({ ...before, currentstatus: "INVALID CERTIFICATION" }).reported, true);
  assert.equal(all[1016].building.counts.ownerReported, 7);
});

const REFUSED = "Not fixed? The tenant can make a new complaint to 311.";
test("a report the city did not accept: no date of an earlier report next to it, no letter to the tenant, late only as the city has it", async () => {
  const all = await cards();
  // The date in the record is of a report about an earlier notice, not of the one the city refused.
  assert.deepEqual(texts(all[1017]), ["The owner has told the city that this is corrected (status: INVALID CERTIFICATION). "
    + "The city did not accept the paperwork of that report. No visit is suggested: by the owner's report it is corrected.", REFUSED]);
  assert.deepEqual([all[1017].reported, all[1017].plan.offered, all[1017].words.noReport], [true, false, null]);
  // Late by the city's status, in time by the dates of the record: the page says whose word it is.
  assert.deepEqual(texts(all[1018]), ["The owner told the city on Nov 9 that this is corrected. "
    + "The city recorded the report as late and did not accept it. No visit is suggested: by the owner's report it is corrected.", REFUSED]);
  const late = (certifieddate) => first({ currentstatus: "NOV CERTIFIED LATE", certifieddate });
  assert.match(late("2026-12-10"), /The city recorded the report as late/, "on the last day to report");
  assert.match(late("2026-12-11"), /The report came after the city's date, so the city did not accept it\./);
  for (const currentstatus of ["NOV CERTIFIED LATE", "INVALID CERTIFICATION"]) {
    for (const certifieddate of [undefined, "", "2026-12-11"]) assert.equal(texts(say({ currentstatus, certifieddate }))[1], REFUSED, currentstatus);
  }
  assert.deepEqual(all[1017].words.lines[1].links, { 311: CITY_PAGES.complaint });
  // A status the city closes by itself: the 70 days are not counted from a report about an earlier notice.
  assert.deepEqual(texts(say({ currentstatus: "CIV14 MAILED", novissueddate: "2026-11-18", certifieddate: "2022-12-02" })),
    ["The owner has told the city that this is corrected (status: CIV14 MAILED). The city has not confirmed it. No visit is suggested.", T]);
});

test("the 70 days: only for the two statuses the city closes this way, with a date, and not for lead paint or mold", () => {
  const closes = (fields) => texts(say({ currentstatus: "CIV14 MAILED", certifieddate: "2026-11-26", ...fields })).some((t) => /70 days/.test(t));
  assert.equal(closes({}), true);
  assert.equal(closes({ currentstatus: "NOV CERTIFIED ON TIME" }), true);
  assert.equal(closes({ currentstatus: "NOV CERTIFIED LATE" }), false);
  assert.equal(closes({ certifieddate: "" }), false);
  assert.equal(closes({ novdescription: "§ 27-2056.6 ADM CODE - CORRECT THE LEAD-BASED PAINT HAZARD" }), false);
  assert.equal(closes({ novdescription: "§ 27-2017.3 HMC: ABATE THE VISIBLE MOLD CONDITION" }), false);
  // Mold in a violation that is about cleaning: not a repair by the list of kinds, mold all the same.
  assert.equal(closes({ novdescription: "§ 27-2011 ADM CODE CLEANSE TO THE SATISFACTION OF THIS DEPARTMENT THE MOLD AT CERAMIC WALL TILES" }), false);
});

test("the city's own words about the status, and where the city gives none", () => {
  const means = (currentstatus) => say({ currentstatus, certifieddate: "" }).words.means;
  assert.equal(means("NOV SENT OUT").text,
    'What the city means by this status: “The Notice of Violation was sent to the registered owner or "Owner of the Premises".” (HPD, Violation Status glossary)');
  assert.equal(means("CIV14 MAILED").text, "The city's glossary does not list this status. HPD's form CIV-14 is its “Notice of Receipt of Violation Certification”: "
    + "it tells the tenant that “the landlord of the above referenced building claims to have corrected the violations listed on this form.”");
  for (const status of ["NOTICE OF ISSUANCE SENT TO TENANT", "LEAD DOCS SUBMITTED, ACCEPTABLE", "LEAD DOCS SUBMITTED, NOT ACCEPTABLE"]) {
    assert.equal(means(status).text, "The city's glossary gives no definition of this status.", status);
  }
  assert.equal(means("SOMETHING NEW"), null, "of a status it does not know the page says nothing");
  assert.equal(say({ currentstatus: "NOV SENT OUT" }).words.reading,
    "For this work a contractor needs a DCWP home improvement license (Mendby's reading of the city's text).");
  assert.equal(say({ currentstatus: "NOV SENT OUT", novdescription: "§ 27-2026 ADM CODE REPAIR THE LEAKY FAUCET AT SINK" }).words.reading, "For this work a contractor needs a DOB license (Mendby's reading of the city's text).");
});

test("a copy without the city's date never says that the owner has not reported, whatever the status", async () => {
  const silent = (words) => {
    const said = [words.record, ...words.lines, words.means, words.noReport, words.reading].map((x) => x?.text ?? x ?? "").join("\n");
    assert.doesNotMatch(said, /no report|not reported|has not told|can still report|did not report|does not say a fix/i);
  };
  for (const currentstatus of [...Object.keys(dictionaries.statusMap.statuses), "SOMETHING NEW"]) {
    for (const originalcertifybydate of ["2026-12-10", "2026-12-31"]) {
      const v = say({ currentstatus, originalcertifybydate });
      silent(v.words);
      assert.notEqual(v.reported, false, currentstatus);
      if (v.reported === null) assert.equal(v.words.noReport.text, "This copy does not say whether the owner has reported a correction: see the city's page.");
    }
  }
  const all = await cards({ fields: false });
  for (const card of Object.values(all)) silent(card.words);
  assert.equal(all[1001].plan.offered, true, "by its status alone the report on 1001 is not known");
  assert.equal(all[1007].plan.offered, false);
  assert.equal(all[1007].building.counts.ownerReported, 5, "by status: 1007, 1012, 1013, 1017, 1018");
});

test("the list of a building: what a visit can be planned for, then the rest; in each the deadlines ahead, the nearest first, then the overdue ones, the latest first", async () => {
  const { violations } = await (await open()).building({ id: BUILDINGS.many, file: "2-10451" });
  const before = violations.map((v) => v.id);
  const [visits, rest] = [true, false].map((offered) => listOrder(violations).filter((v) => v.plan.offered === offered));
  assert.deepEqual(visits.map((v) => [v.id, v.daysLeft]), [["1006", 21], ["1016", 87], ["1005", -7], ["1002", -27], ["1012", -28], ["1014", -28]]);
  assert.deepEqual(rest.map((v) => v.id), ["1004", "1009", "1015", "1011", "1003", "1018", "1010", "1017", "1007", "1008", "1013", "1001"]);
  assert.deepEqual(listOrder(violations), [...visits, ...rest]);
  assert.deepEqual(violations.map((v) => v.id), before, "the building's own rows stay as they were");
  // Due today is not overdue.
  const due = (originalcorrectbydate) => say({ originalcorrectbydate, currentstatus: "NOV SENT OUT", certifieddate: "" });
  assert.deepEqual(listOrder([due("2026-12-23"), due("2026-12-25"), due(TODAY)]).map((v) => v.daysLeft), [0, 1, -1]);
});

test("the list for one apartment: its records first, by the same order, and the building's after them; the apartments of a building to choose from", async () => {
  const { violations } = await (await open()).building({ id: BUILDINGS.many, file: "2-10451" });
  const plain = listOrder(violations).map((v) => v.id);
  for (const apartment of ["6C", "6-c", "Apt 6C"]) assert.deepEqual(listOrder(violations, apartment).map((v) => v.id), ["1004", "1003", ...plain.filter((id) => !["1004", "1003"].includes(id))], apartment);
  for (const none of ["", "9Z", null]) assert.deepEqual(listOrder(violations, none).map((v) => v.id), plain);
  // Each once, by its floor and letter, with no line for the whole building.
  const of = (...apartments) => apartmentsOf(apartments.map((apartment) => ({ apartment }))).map((x) => x.label);
  assert.deepEqual(apartmentsOf(violations).map((x) => x.label), ["2E", "3A", "3B", "4A", "4B", "4C", "5A", "5B", "5C", "5D", "6C", "7A", "8A", "8B", "8C", "19C"].map((a) => `Apartment ${a}`));
  assert.deepEqual(of("10B", "", "2C", "2 C", "BLDG", "BSMT", "PH1", "2NDFLO"), ["2nd floor", "Apartment 2C", "Apartment 10B", "Apartment PH1", "Basement"]);
  // A choice is an apartment of the list again, also where the city writes the word with the number.
  for (const { key } of apartmentsOf(violations)) assert.ok(inApartment(key)(listOrder(violations, key)[0]), key);
  for (const [written, typed] of [["APT6B", "6B"], ["UNIT 1", "1"], ["2 C", "2c"], [".4E", "4E"], ["2NDFLO", "2nd floor"], ["APTC1", "C1"]]) assert.ok(inApartment(typed)({ apartment: written }), written);
  for (const [written, typed] of [["16C", "6C"], ["", "6C"], ["BLDG", "BLDG"], ["6C", ""]]) assert.ok(!inApartment(typed)({ apartment: written }), written);
});

test("the example has no apartment's number: not in the city's field, in its text or among the apartments to choose from; a floor, a private house and the building stay", async () => {
  const text = (apartment, words) => withoutNumber({ apartment, text: words }).text;
  assert.equal(text("4D", "§ 27-2005 HMC: REPAIR THE LOCK AT ENTRANCE TO 4D, APARTMENT # 4-D LOCATED AT APT 4D, 2nd STORY, 1st APARTMENT FROM NORTH AT EAST"),
    "§ 27-2005 HMC: REPAIR THE LOCK AT ENTRANCE , APT (number hidden) LOCATED AT APT (number hidden)");
  // A number alone names other things, too; after a word for an apartment it goes.
  assert.equal(text("2", "§ 27-2005 HMC: REPAIR THE 2 DOORS IN THE 2nd ROOM IN APT. 2"), "§ 27-2005 HMC: REPAIR THE 2 DOORS IN THE 2nd ROOM IN APT (number hidden)");
  assert.equal(text("BB", "REPAIR THE DOOR FROM STREET TO APARTMENT BB AT BASEMENT. LOCATED AT BSMT-APT BB"), "REPAIR THE DOOR FROM STREET TO APT (number hidden) AT BASEMENT. LOCATED AT APT (number hidden)");
  assert.deepEqual(withoutNumber({ apartment: "4D", text: "" }).apartment, NUMBER_HIDDEN);
  for (const apartment of ["", "BLDG", "2NDFLO", "BASEME", "PVT", NUMBER_HIDDEN]) assert.deepEqual(withoutNumber({ apartment, text: "AT 2nd STORY" }), { apartment, text: "AT 2nd STORY" }, apartment);
  assert.equal(withoutNumber({ apartment: "", unnamedApartment: true, text: "SEAL THE PIPES AT CELLAR APARTMENT # B2, 1ST CELLAR APT FROM SOUTH" }).text, "SEAL THE PIPES AT CELLAR APT (number hidden), 1ST CELLAR APT FROM SOUTH");
  // A whole building: what a visit can be planned for stays, but that an order to vacate is of the same apartment cannot be told any more.
  const copy = await open();
  const building = await copy.building({ id: BUILDINGS.many, file: "2-10451" });
  const hidden = withoutNumbers(building);
  assert.deepEqual(apartmentsOf(hidden.violations), []);
  assert.deepEqual(hidden.violations.map((v) => [v.id, v.plan, v.when]), building.violations.map((v) => [v.id, v.plan, v.when]));
  const again = copy.describedAgain(hidden, TODAY).violations.filter((v) => v.plan.offered).map((v) => v.id);
  for (const { id } of building.violations.filter((v) => v.plan.offered)) assert.ok(again.includes(id), id);
});

test("a floor, the basement, the ground floor or a penthouse: one place, however the city's six letters and the visitor write it", () => {
  const typed = ["2nd floor", "2ND FL", "2 FL", "Floor 2", "FL. 2", "Second Floor", "2nd Flr"];
  for (const written of ["2NDFLO", "2NDFL", "2FL", "2 FL", "2FLOOR", "2FLOO", "2FLR", "2NDFLR", "FLOOR2", "FL2", "SECOND"]) {
    for (const text of typed) assert.ok(inApartment(text)({ apartment: written }), `${text}: ${written}`);
    assert.ok(!inApartment("3rd floor")({ apartment: written }), written);
  }
  for (const written of ["BASEME", "BSMT", "BASEM", "BSMNT", "BASE"]) for (const text of ["Basement", "Bsmt", "BSMT."]) assert.ok(inApartment(text)({ apartment: written }), `${text}: ${written}`);
  for (const [text, written] of [["Penthouse", "PH"], ["Penthouse 3", "PH3"], ["PH-A", "PHA"], ["1st Fl", "FIRSTF"], ["Ground Floor", "GROUND"], ["Top Floor", "TOPFLO"], ["Rear", "REAR"], ["Suite 1", "SUITE1"], ["2", "2"]]) assert.ok(inApartment(text)({ apartment: written }), `${text}: ${written}`);
  for (const [text, written] of [["2nd floor", "2"], ["2nd floor", "2F"], ["2", "2FL"], ["2nd floor", "12FL"], ["Basement", "1BASEM"], ["PH", "PH3"], ["Floor 5", "535FL"], ["2nd floor", "4FLAPA"]]) assert.ok(!inApartment(text)({ apartment: written }), `${text}: ${written}`);
  assert.deepEqual(apartmentsOf(["2NDFL", "2FL", "2B", "BSMT", "BASEME", "1STFLO", "GROUND"].map((apartment) => ({ apartment }))).map((x) => x.label), ["1st floor", "2nd floor", "Apartment 2B", "Basement", "Ground floor"]);
  // Which of them are no apartment's number.
  assert.deepEqual(["2nd floor", "FL 2", "Basement", "Rear", "Ground Floor", "2E", "12", "PH 2", "9Z"].map(namesFloor), [true, true, true, true, true, false, false, false, false]);
});

test("the examples of the day: from meta.json with no other file read; on a copy that names none, the same three found in its busy buildings", async () => {
  for (const [options, requests] of [[{}, 1], [{ visits: false }, 5], [{ fields: false }, 5]]) {
    const copy = await open(options);
    const examples = await copy.examples();
    assert.deepEqual(examples.map((e) => [e.id, e.violation, e.label]), [[EXAMPLES.door, "3002", "12 Sample Ave, Brooklyn · plaster in an apartment, due Jan 14"],
      [EXAMPLES.hall, "4001", "40-12 Sample Rd, Queens · public hall, no tenant's door"], [EXAMPLES.overdue, "5002", "7 E 109th St, Manhattan · overdue 12 days"]]);
    assert.equal(copy.requests, requests);
    for (const e of examples) {
      const { violations } = await copy.building(e);
      assert.ok(violations.find((v) => v.id === e.violation).plan.offered);
      assert.equal((await copy.find(e.address)).hits[0].id, e.id, "the search finds what the field then says");
    }
  }
});

test("a kitchen cabinet found in the busy buildings of a copy that names no examples: of class B, not the later one of class A", async () => {
  const copy = await open({ visits: false });
  const building = copy.building.bind(copy);
  copy.building = async (x) => {
    const b = await building(x);
    return { ...b, violations: b.violations.map((v) => (["3002", "3003"].includes(v.id) ? { ...v, text: "§ 27-2005 HMC: PROPERLY SECURE THE LOOSE UPPER CABINET AT EAST WALL IN THE KITCHEN" } : v)) };
  };
  assert.deepEqual((await copy.examples()).map((e) => [e.violation, e.label])[0], ["3002", "12 Sample Ave, Brooklyn · a kitchen cabinet, due Jan 14"]);
});

const STANDS = "This is not a repair job, and no visit is planned here. Whether the order still stands is on the city's page: open Repair/Vacate Orders on the building's official page.";
test("an order to vacate: no visit for the record nor for the place it is about, with the way to the city's page", async () => {
  for (const fields of [true, false]) {
    const all = await cards({ fields });
    assert.deepEqual([all[1003].work.type, all[1003].work.verdict, all[1003].work.label], ["vacate_order", "order", "Vacate order"]);
    assert.deepEqual(texts(all[1003]), [`The city recorded that this apartment was lived in again while under an order to vacate. ${STANDS}`,
      "Only HPD lifts such an order, after the owner corrects its conditions and asks for a dismissal inspection.", "Living there? HPD Emergency Housing Services: 212-863-7660."]);
    assert.deepEqual(all[1003].words.lines.map((line) => Object.values(line.links)), [[HOUSE_PAGE], [CITY_PAGES.orders], []]);
    assert.equal(all[1003].plan.offered, false);
    assert.equal(all[1003].plan.reason, texts(all[1003])[0]);
    // Another record of the same apartment, a repair by its text.
    assert.equal(all[1004].work.type, "general_repair");
    assert.equal(all[1004].plan.reason, "Another record of this apartment is about an order to vacate (violation 1003). No visit is planned here; whether the order still stands is on the city's page.");
    // The city's text of this one is about the order's notice, not about anyone living there.
    assert.equal(texts(all[1015])[0], `The city recorded that the order to vacate this apartment was not kept posted. ${STANDS}`);
    // The whole building: no apartment in the record, and it is about every record of the building.
    assert.equal(texts(all[2001])[0], `The city recorded that these premises were lived in again while under an order to vacate. ${STANDS}`);
    assert.equal(all[2002].plan.reason, "Another record of this building is about an order to vacate (violation 2001). No visit is planned here; whether the order still stands is on the city's page.");
    for (const card of Object.values(all)) assert.doesNotMatch(texts(card).join(" "), /is under an order to vacate|must leave/);
  }
});

test("an order to vacate is known by its number or by its section, not by the word VACATE", () => {
  for (const order of ["630", "631", "632", "1068"]) assert.equal(workTypeOf("SOME NEW WORDING", dicts, order).type, "vacate_order", order);
  assert.equal(workTypeOf("REPAIR THE PLASTER", dicts, "508").type, "general_repair");
  assert.equal(workTypeOf("(C) 27-2142(A) HMC: THE FOLLOWING DWELLING UNITS WERE REOCCUPIED", dicts).type, "vacate_order");
  assert.notEqual(workTypeOf("ARRANGE FOR THE LAWFUL USE OF THE CELLAR APARTMENT. VACATE IS RECOMMENDED", dicts).type, "vacate_order");
});

test("a building's counts: a visit is counted only where there is a button for it", async () => {
  const all = await cards();
  const { building } = all[1001];
  assert.deepEqual(building.counts, { total: 18, planable: 6, overdue: 8, ownerReported: 7 });
  // Two of those past their dates were reported in time: on the date to correct, and after it, before the last day to report.
  assert.deepEqual(building.violations.filter((v) => v.daysLeft < 0 && !v.overdue).map((v) => [v.id, v.when]),
    [["1001", "was due Nov 23 · the owner reported it corrected on Nov 26"], ["1007", "was due Nov 26 · the owner reported it corrected on Nov 26"]]);
  assert.deepEqual(building.violations.filter((v) => v.plan.offered).map((v) => v.id), ["1002", "1005", "1006", "1012", "1014", "1016"]);
});

test("a recorded building is described again by the same rules, as of the day it was recorded", async () => {
  const copy = await open();
  const building = await copy.building({ id: BUILDINGS.many, file: "2-10451" });
  assert.deepEqual(copy.describedAgain(JSON.parse(JSON.stringify(building)), TODAY).violations.map((v) => [v.id, v.when, v.reported, v.plan]),
    building.violations.map((v) => [v.id, v.when, v.reported, v.plan]));
  const record = read("example-run.json");
  const again = copy.describedAgain(record.building, record.asOf);
  // A recording made before the last day to report counted has those reported between the two dates as overdue.
  const between = new Set(again.violations.filter((v) => v.reportedInTime && v.certified > v.correctBy).map((v) => v.id));
  const said = (list) => list.filter((v) => !between.has(v.id)).map((v) => [v.id, v.when, v.movedNote]);
  assert.deepEqual(said(again.violations), said(record.building.violations));
  assert.equal(again.violations.find((v) => v.id === record.violationId).plan.offered, true);
});

test("the assistant's read of an address says why no visit is planned, in the page's words", async () => {
  const r = await openViolations(await open(), { address: "1 Sample St, Bronx" });
  const visit = Object.fromEntries(r.violations.map((v) => [v.id, v.visit]));
  assert.match(visit[1001], /^The owner told the city on Nov 26 that this is corrected\. The city plans to inspect again\./);
  assert.match(visit[1003], /^The city recorded that this apartment was lived in again while under an order to vacate\./);
  assert.equal(visit[1002], "can be planned");
  assert.deepEqual(r.counts, { total: 18, planable: 6, overdue: 8, ownerReported: 7 });
});

// A record as the copy has it, looked at on TODAY, and the line on what a missed date can cost that its card has, or null.
const SECTION = { door: "§ 27-2005, 27-2007, 27-2041.1 HMC: REPLACE OR REPAIR THE SELF-CLOSING DOORS THAT IS MISSING OR DEFECTIVE IN THE ENTRANCE", device: "§ 27-2005, 2007 ADM CODE REMOVE DEVICE PREVENTING DOOR FROM BEING SELF-CLOSING HOOK AND EYE AT VESTIBULE DOOR",
  heat: "§ 27-2029 ADM CODE PROVIDE AN ADEQUATE SUPPLY OF HEAT FOR THE APARTMENT", water: "§ 27-2031 ADM CODE PROVIDE HOT WATER AT ALL HOT WATER FIXTURES", system: "§ 27-2028, 2032 ADM CODE PROVIDE AN ADEQUATE SUPPLY OF HEAT FROM AN APPROVED CENTRAL HEATING SYSTEM",
  boilerRoom: "§ 27-2033 ADM CODE PROVIDE READY ACCESS TO BUILDINGS HEATING SYSTEM DOOR LOCKED AT BOILER ROOM", scalding: "§ 27-2005 ADM CODE & 309 M/D LAW ABATE THE NUISANCE CONSISTING OF HOT WATER EXCEEDING THE MAXIMUM TEMPERATURE OF 130 DEGREES",
  lead: "§ 27-2056.6 ADM CODE - CORRECT THE LEAD-BASED PAINT HAZARD - PAINT THAT TESTED POSITIVE FOR LEAD CONTENT", leadRecords: "§ 27-2056.7 ADM CODE: CORRECT FAILURE TO PROVIDE TO THE DEPARTMENT WITHIN 45 DAYS OF DEMAND ALL RECORDS",
  leadVacant: "§ 27-2056.7, 27-2056.17 AND 27-2056.8 ADM CODE - CERTIFY COMPLIANCE WITH LEAD-BASED PAINT HAZARD CONTROL REQUIREMENTS DURING PERIOD OF UNIT VACANCY", registration: "§ 27-2098 ADM CODE FILE WITH THIS DEPARTMENT A REGISTRATION STATEMENT FOR BUILDING.",
  plaster: "§ 27-2005 ADM CODE REPAIR THE BROKEN OR DEFECTIVE PLASTERED SURFACES AND PAINT IN A UNIFORM COLOR THE CEILING" };
const record = (letter, novdescription, more = {}) => describeViolation({ violationid: "1", class: letter, apartment: "4B", novdescription, novissueddate: "2026-12-02", originalcorrectbydate: "2027-01-06",
  originalcertifybydate: "2027-01-20", currentstatus: "NOV SENT OUT", currentstatusdate: "2026-12-02", certifieddate: "", ordernumber: "508", ...more }, TODAY, dicts);
const cardLine = (v) => violationWords(v, { today: TODAY, dicts, officialUrl: HOUSE_PAGE }).penalty;
const COURT = "Housing Court may set a civil penalty:";

test("the card of a violation: what a missed date can cost, in one line with the link to the city's page; past the date, by how many days", async () => {
  for (const [letter, amounts] of [["A", "$50–$150 plus $25 a day"], ["B", "$75–$500 plus $25–$125 a day"], ["C", "$150–$1,200 plus $50–$1,200 a day"]]) {
    assert.deepEqual(cardLine(record(letter, SECTION.plaster)), { text: `If late, ${COURT} ${amounts}`, links: { "civil penalty": CITY_PAGES.penalties } }, letter);
    assert.equal(cardLine(record(letter, SECTION.plaster, { originalcorrectbydate: "2026-12-12" })).text, `12 days late. ${COURT} ${amounts}`);
    // The board and the chat have the same words and, but for class C, whose amounts go by the size of the building, the same amounts.
    assert.ok(missedDateCost(letter).text.includes(`${COURT.slice(0, -1)}. For class ${letter}: `));
    if (letter !== "C") assert.ok(missedDateCost(letter).text.includes(amounts));
  }
  assert.equal(cardLine(record("B", SECTION.plaster, { originalcorrectbydate: "2026-12-23" })).text, `1 day late. ${COURT} $75–$500 plus $25–$125 a day`);
  assert.match(cardLine(record("B", SECTION.plaster, { originalcorrectbydate: TODAY })).text, /^If late, /);
  // A date the city has moved counts, not the first one.
  assert.match(cardLine(record("B", SECTION.plaster, { originalcorrectbydate: "2026-12-12", newcorrectbydate: "2027-01-12" })).text, /^If late, /);
});

test("the card of a violation: the rows of class C with amounts of their own, and no line where the city's table has none for it", () => {
  const amounts = (letter, text, more) => cardLine(record(letter, text, more))?.text.split(`${COURT} `)[1] ?? null;
  for (const [text, own] of [[SECTION.door, "$250–$500 plus $250 a day"], [SECTION.device, "$250–$500 plus $250 a day"], [`${SECTION.door} TO BOILER ROOM, HOT WATER HEATER`, "$250–$500 plus $250 a day"], [SECTION.lead, "$250 a day, up to $10,000"],
    [SECTION.heat, "$350–$1,500 a day"], [SECTION.water, "$350–$1,500 a day"], [SECTION.system, "$350–$1,500 a day"]]) assert.equal(amounts("C", text), own, text);
  // The city gives these the day of other class C violations, and not "no time" as for heat and hot water.
  for (const text of [SECTION.boilerRoom, SECTION.scalding]) assert.equal(amounts("C", text), "$150–$1,200 plus $50–$1,200 a day", text);
  // A self-closing door of class B is a violation of class B.
  assert.equal(amounts("B", SECTION.door), "$75–$500 plus $25–$125 a day");
  for (const [letter, text, more] of [["C", SECTION.leadRecords], ["C", SECTION.leadVacant], ["B", SECTION.leadVacant], ["A", SECTION.registration], ["I", SECTION.plaster],
    ["B", SECTION.plaster, { novissueddate: "2023-12-07" }], ["B", SECTION.plaster, { novissueddate: "" }], ["B", SECTION.plaster, { novissueddate: undefined }]]) assert.equal(amounts(letter, text, more), null, `${letter} ${text} ${JSON.stringify(more)}`);
  assert.notEqual(amounts("B", SECTION.plaster, { novissueddate: "2023-12-08" }), null);
});

test("the card of a violation the owner has reported corrected has no line on a penalty, unless the city has found it not corrected since; nor has an order to vacate", async () => {
  const all = { ...await cards() };
  const said = Object.fromEntries(Object.values(all).map((v) => [v.id, v.words.penalty?.text.split(". ")[0].split(",")[0] ?? null]));
  assert.deepEqual(said, { 1001: null, 1002: "27 days late", 1003: null, 1004: "If late", 1005: "7 days late", 1006: "If late", 1007: null, 1008: null, 1009: "If late", 1010: "1 day late", 1011: "If late",
    1012: "28 days late", 1013: null, 1014: null, 1015: null, 1016: "If late", 1017: null, 1018: null, 2001: null, 2002: "If late" });
  // A copy that cannot say whether the owner has reported says nothing of a penalty where the status does not tell.
  assert.equal(Object.values(await cards({ fields: false })).find((v) => v.id === "1005").words.penalty, null);
});

test("what a missed date can cost, by class, with the city's page it is read from", () => {
  const start = "If a violation is not corrected and reported in time, Housing Court may set a civil penalty.";
  const end = "(HPD, Penalties and Fees, read on Dec 27, 2026)";
  // On the board, of the violation itself: a self-closing door has its own amounts, as on its card.
  assert.equal(missedDateCost(record("C", SECTION.door)).text, `${start} For class C: $250–$500 plus $250 a day for a self-closing door. ${end}`);
  for (const letter of ["A", "B", "C"]) assert.deepEqual(missedDateCost(record(letter, SECTION.plaster)), missedDateCost(letter));
  assert.equal(missedDateCost("A").text, `${start} For class A: $50–$150 plus $25 a day. ${end}`);
  assert.equal(missedDateCost("B").text, `${start} For class B: $75–$500 plus $25–$125 a day. ${end}`);
  assert.equal(missedDateCost("C").text, `${start} For class C: from $150–$750 plus $50–$150 a day in a building of five homes or fewer, to $150–$1,200 plus $150–$1,200 a day in a larger one; `
    + `lead paint, heat and self-closing doors have their own amounts. ${end}`);
  assert.deepEqual(missedDateCost("B").links, { "Penalties and Fees": CITY_PAGES.penalties });
});

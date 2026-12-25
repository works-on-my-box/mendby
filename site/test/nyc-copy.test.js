// Rules of the data module that need no copy: street names, typed addresses, the copy's age,
// examples of the day, deadlines and statuses, kinds of work, licenses.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  normStreet, streetKey, parseAddress, sourceLine, pickExamples, pickVisits, describeViolation, compileDictionaries,
  workTypeOf, licenseOnDay, nyToday, shortDate, shortStreet,
} from "../public/js/nyc-copy.js";

const read = (name) => JSON.parse(readFileSync(new URL(`../../data/${name}`, import.meta.url), "utf8"));
const dicts = compileDictionaries({ statusMap: read("status-map.json"), workTypes: read("work-types.json"),
  streetAliases: read("street-aliases.json") });
const same = (a, b) => streetKey(normStreet(a)) === streetKey(normStreet(b));

test("street names: abbreviations, ordinal words, a leading THE, a direction at the end, joined prefixes", () => {
  assert.equal(normStreet("E 109th St"), "EAST 109 STREET");
  assert.equal(normStreet("St Marks Pl"), "SAINT MARKS PLACE");
  assert.ok(same("First Avenue", "1 AVENUE"));
  assert.ok(same("Third Ave", "3 AVENUE"));
  assert.ok(same("The Bowery", "BOWERY"));
  assert.ok(same("The Grand Concourse", "GRAND CONCOURSE"));
  assert.ok(same("Park Ave S", "PARK AVENUE SOUTH"));
  assert.ok(same("7th Ave S", "7 AVENUE SOUTH"));
  assert.ok(same("MacDougal St", "MAC DOUGAL STREET"));
  assert.ok(same("DeKalb Ave", "DE KALB AVENUE"));
  assert.ok(same("Adam Clayton Powell Jr Blvd", "ADAM CLAYTONPOWELL JR BOULEVARD"));
  // a one-letter street keeps its letter
  assert.equal(normStreet("Avenue S"), "AVENUE S");
  assert.ok(!same("Avenue S", "AVENUE SOUTH"));
});

test("street aliases: other names lead to the copy's street in their borough", () => {
  const to = (name) => dicts.aliases.get(streetKey(normStreet(name)));
  assert.deepEqual(to("Avenue of the Americas"), [{ borough: "1", key: streetKey("6 AVENUE") }]);
  assert.deepEqual(to("Ave of the Americas"), to("Avenue of the Americas"));
  assert.deepEqual(to("Malcolm X Blvd"), [{ borough: "1", key: "LENOXAVENUE" }]);
  assert.deepEqual(to("Dr. Martin Luther King Jr. Blvd").map((a) => a.borough), ["2"]);
  assert.deepEqual(to("Martin Luther King Jr Blvd").map((a) => a.borough).sort(), ["1", "2"]);
  assert.deepEqual(to("Grand Concourse Blvd"), [{ borough: "2", key: "GRANDCONCOURSE" }]);
});

test("typed addresses: number, street, borough and ZIP code", () => {
  assert.deepEqual(parseAddress("125-34 Sutphin Blvd, Jamaica, NY 11434"),
    { number: "125-34", street: "SUTPHIN BOULEVARD", zip: "11434", boro: null, boroSoft: false, outside: null });
  assert.equal(parseAddress("2516 newkirk avenue brooklyn").boro, "3");
  assert.equal(parseAddress("90 st marks place, staten island").boro, "5");
  const ny = parseAddress("830 broadway, new york, ny 10003");
  assert.equal(ny.boro, "1");
  assert.equal(ny.boroSoft, true);
  assert.equal(ny.zip, "10003");
  assert.equal(parseAddress("2009 CRUGER AVE, BRONX, NY 10462").boroSoft, false);
  // a five-digit house number is not a ZIP code
  assert.equal(parseAddress("10010 Avenue L, Brooklyn").number, "10010");
});

test("addresses outside New York City are recognised, the rest is not guessed", () => {
  const outside = (s, known) => parseAddress(s, known).outside;
  assert.match(outside("1 Infinite Loop, Cupertino, CA 95014"), /95014/);
  assert.match(outside("1600 Pennsylvania Ave NW, Washington, DC 20500"), /20500|DC/);
  assert.match(outside("10 Downing St, London, UK"), /London/);
  assert.match(outside("10 Downing St, London SW1A 2AA"), /London/);
  assert.match(outside("100 Main St, Hackensack, New Jersey"), /New Jersey/);
  assert.match(outside("11 Front St, Mineola, NY 11501"), /11501/);
  assert.equal(outside("125-34 Sutphin Blvd, Jamaica, NY 11434"), null);
  assert.equal(outside("19 E 109th St, New York, NY 10029, USA"), null);
  // a ZIP code on the city's border counts when the copy has buildings in it
  assert.match(outside("84-01 266th St, Glen Oaks, NY 11001"), /11001/);
  assert.equal(outside("84-01 266th St, Glen Oaks, NY 11001", new Set(["11001"])), null);
  // no house number: not an address yet
  assert.equal(parseAddress("asdf").number, null);
  assert.equal(parseAddress("Brooklyn").number, null);
});

// The copy was made on Nov 30 in New York; "today" is moved by changing the clock.
const meta = {
  dataset_modified: "Sun, 29 Nov 2026 16:07:22 GMT", copied_at_new_york: "2026-11-30T09:41-05:00",
  scope_cutoff: "2026-10-31", rows: 159273, buildings: 18094,
  examples: [
    { buildingid: "1", file: "1-10001", housenumber: "1", streetname: "A STREET", boro: "MANHATTAN",
      correct_by_ahead: [["2026-12-01", 5], ["2026-12-20", 1]] },
    { buildingid: "2", file: "2-10451", housenumber: "2", streetname: "B AVENUE", boro: "BRONX",
      correct_by_ahead: [["2026-12-05", 2], ["2026-12-21", 2]] },
    { buildingid: "3", file: "3-11201", housenumber: "3", streetname: "C PLACE", boro: "BROOKLYN",
      correct_by_ahead: [["2027-01-30", 3]] },
    { buildingid: "4", file: "4-11101", housenumber: "4", streetname: "D ROAD", boro: "QUEENS",
      correct_by_ahead: [["2026-12-02", 1]] },
  ],
};
const day = (iso) => nyToday(new Date(`${iso}T17:00:00Z`));      // noon in New York

test("the source line names both dates; a copy older than three days gets a warning", () => {
  const one = sourceLine(meta, day("2026-12-01"));
  assert.equal(one.age, 1);
  assert.equal(one.stale, false);
  assert.equal(one.warning, null);
  assert.match(one.text, /updated the dataset on Nov 29, 2026/);
  assert.match(one.text, /copy was made on Nov 30, 2026, 9:41 AM New York time/);
  const three = sourceLine(meta, day("2026-12-03"));
  assert.equal(three.age, 3);
  assert.equal(three.stale, false);
  const four = sourceLine(meta, day("2026-12-04"));
  assert.equal(four.stale, true);
  const ten = sourceLine(meta, day("2026-12-10"));
  assert.equal(ten.age, 10);
  assert.equal(ten.stale, true);
  assert.equal(ten.warning, "This copy is 10 days old; statuses may have changed. Check the official building page.");
});

test("New York's date, not the visitor's: late evening in New York is still that day", () => {
  assert.equal(nyToday(new Date("2026-12-02T04:30:00Z")), "2026-12-01");
  assert.equal(nyToday(new Date("2026-12-02T05:30:00Z")), "2026-12-02");
});

test("a street of the copy as people write it, read by the search as the same street", () => {
  for (const [name, written] of [["GERARD AVENUE", "Gerard Ave"], ["EAST 109 STREET", "E 109th St"], ["WEST 161 STREET", "W 161st St"], ["3 AVENUE", "3rd Ave"], ["EAST 2 STREET", "E 2nd St"],
    ["EAST 111 STREET", "E 111th St"], ["BEACH 13 STREET", "Beach 13th St"], ["AVENUE U", "Avenue U"], ["COURT STREET", "Court St"], ["PARK AVENUE SOUTH", "Park Ave South"], ["WEST END AVENUE", "West End Ave"],
    ["WEST STREET", "West St"], ["ST NICHOLAS PLACE", "St Nicholas Pl"], ["ST GEORGE'S CRESCENT", "St George's Crescent"], ["GRAND CONCOURSE", "Grand Concourse"], ["EAST 9TH STREET", "E 9th St"]]) {
    assert.equal(shortStreet(name), written);
    assert.ok(same(name, written), written);
  }
});

// Candidates of the copy for each kind of example, the best first, as copy/build_copy.py lists them.
const visit = (violationid, boro, correct_by) => ({ violationid, boro, correct_by, buildingid: `9${violationid}`, file: "f", housenumber: "19", streetname: "EAST 109 STREET" });
const visits = {
  door: [visit("1", "BRONX", "2027-01-14"), visit("2", "BROOKLYN", "2027-01-20")],
  hall: [visit("3", "BRONX", "2027-02-01"), visit("4", "BROOKLYN", "2027-01-09"), visit("5", "QUEENS", "2027-02-02")],
  overdue: [visit("6", "BROOKLYN", "2026-12-23"), visit("7", "MANHATTAN", "2026-12-12")],
};

test("the examples of the day: a door, a public hall and an overdue one, each in a borough of its own, and what the button says", () => {
  const on = (today) => pickVisits(visits, today).map((e) => [e.violation, e.label]);
  assert.deepEqual(pickVisits(visits, "2026-12-24")[0],
    { id: "91", file: "f", violation: "1", boro: "BRONX", address: "19 E 109th St, Bronx", label: "19 E 109th St, Bronx · a door, due Jan 14" });
  assert.deepEqual(on("2026-12-24"), [["1", "19 E 109th St, Bronx · a door, due Jan 14"], ["4", "19 E 109th St, Brooklyn · public hall, no tenant's door"],
    ["7", "19 E 109th St, Manhattan · overdue 12 days"]]);
  // Five days ahead is far enough for a visit in time, four is not.
  assert.deepEqual(on("2027-01-09").map(([id]) => id), ["1", "5", "6"]);
  assert.deepEqual(on("2027-01-10").map(([id]) => id), ["2", "3", "7"]);
  assert.match(pickVisits(visits, "2026-12-13").find((e) => e.violation === "7").label, /· overdue 1 day$/);
  assert.deepEqual(pickVisits({ ...visits, hall: [] }, "2026-12-24").map((e) => e.violation), ["1", "6"]);
});

test("the busiest buildings of the copy: the candidates with the most deadlines still ahead today", () => {
  assert.deepEqual(pickExamples(meta, "2026-12-01").map((e) => e.id), ["1", "2", "3"]);
  // equal counts keep the build's order
  assert.deepEqual(pickExamples(meta, "2026-12-02").map((e) => [e.id, e.ahead]), [["2", 4], ["3", 3], ["1", 1]]);
  assert.deepEqual(pickExamples(meta, "2026-12-22").map((e) => e.id), ["3"]);
  assert.equal(pickExamples(meta, "2026-12-01")[1].label, "2 B AVENUE, Bronx");
});

const violation = (fields) => ({
  violationid: "1", class: "B", apartment: "3A", story: "3", novissueddate: "2026-11-15",
  novdescription: "§ 27-2005 ADM CODE REPAIR THE BROKEN OR DEFECTIVE PLASTERED SURFACES",
  originalcorrectbydate: "2026-12-20", newcorrectbydate: "", originalcertifybydate: "2026-12-30",
  newcertifybydate: "", currentstatus: "NOV SENT OUT", currentstatusdate: "2026-11-16", rentimpairing: "N", ...fields,
});

test("deadline: the new date when there is one, days left by today's date, overdue counted", () => {
  const v = describeViolation(violation(), "2026-12-01", dicts);
  assert.equal(v.daysLeft, 19);
  assert.equal(v.when, "correct by Dec 20 · 19 days left");
  assert.equal(v.classWord, "hazardous");
  assert.equal(v.certifyBy, "2026-12-30");
  assert.equal(v.plan.offered, true);
  assert.equal(v.work.type, "general_repair");
  const moved = describeViolation(violation({ newcorrectbydate: "2027-01-20", newcertifybydate: "2027-01-30" }),
    "2026-12-01", dicts);
  assert.equal(moved.correctBy, "2027-01-20");
  assert.equal(moved.when, "correct by Jan 20, 2027 · 50 days left");
  assert.equal(moved.movedNote, "correct-by date moved from Dec 20");
  assert.equal(moved.certifyBy, "2027-01-30");
  const late = describeViolation(violation(), "2027-01-09", dicts);
  assert.equal(late.overdue, true);
  assert.equal(late.when, "overdue 20 days · was due Dec 20, 2026");
  assert.equal(late.plan.offered, true);
  assert.equal(late.plan.target, "earliest visit");
  assert.equal(describeViolation(violation(), "2026-12-20", dicts).when, "correct by Dec 20 · due today");
});

// What the owner has told the city (true, false, or null: the copy cannot say) and whether a visit
// is offered, by the status and the city's date of the report: with no such field in the copy, with
// none in the record, and with a date.
test("the owner's report: by the city's date and by what the status means; a visit unless it is reported, or the city found it still there", () => {
  const seen = (status) => [undefined, "", "2026-11-26"].map((certifieddate) => {
    const v = describeViolation(violation({ currentstatus: status, certifieddate }), "2026-12-01", dicts);
    assert.equal(v.status, status, "the status as the city writes it");
    return [v.reported, v.plan.offered];
  });
  const [no, yes] = [[false, true], [true, false]];
  for (const status of ["NOV SENT OUT", "NOTICE OF ISSUANCE SENT TO TENANT", "CERTIFICATION POSTPONMENT GRANTED", "VIOLATION OPEN", "INFO NOV SENT OUT",
    "COMPLIED IN ACCESS AREA", "LEAD DOCS SUBMITTED, ACCEPTABLE", "LEAD DOCS SUBMITTED, NOT ACCEPTABLE", "VIOLATION WILL BE REINSPECTED",
    "FIRST NO ACCESS TO RE- INSPECT VIOLATION", "SECOND NO ACCESS TO RE-INSPECT VIOLATION"]) {
    assert.deepEqual(seen(status), [[null, true], no, yes], status);
  }
  for (const status of ["CIV14 MAILED", "NOV CERTIFIED ON TIME", "NOV CERTIFIED LATE", "INVALID CERTIFICATION"]) assert.deepEqual(seen(status), [yes, yes, yes], status);
  // The city looked after the report and found it still there, or put the violation back to open.
  assert.deepEqual(seen("FALSE CERTIFICATION"), [[true, true], [true, true], [true, true]]);
  for (const status of ["NOT COMPLIED WITH", "VIOLATION REOPEN"]) assert.deepEqual(seen(status), [[null, true], no, [true, true]], status);
  assert.deepEqual(seen("DEFECT LETTER ISSUED"), [[null, false], [false, false], yes], "the city saw it corrected");
  assert.deepEqual(seen("CERTIFICATION POSTPONMENT DENIED"), [[null, true], no, [null, true]], "what a date means next to this status is not known");
  // A status the dictionary has not seen: by the date, and by the word CERTIFIED as before.
  assert.deepEqual(seen("SOMETHING NEW"), [[null, true], no, yes]);
  assert.deepEqual(seen("NOV CERTIFIED SOMEHOW"), [yes, yes, yes]);
  assert.deepEqual(seen("INVALID CERTIFIED PAPERS"), [[null, true], no, yes]);
});

test("kind of work: general repair is offered, other trades and non-repairs say why not", () => {
  const plumbing = describeViolation(violation({ novdescription: "§ 27-2026 ADM CODE REPAIR THE LEAKY FAUCET AT SINK" }),
    "2026-12-01", dicts);
  assert.equal(plumbing.work.type, "plumbing");
  assert.equal(plumbing.work.licence_register, "DOB license");
  assert.equal(plumbing.plan.reason, "Plumbing: needs a plumber licensed by the Department of Buildings. No sample plumber is connected here, so no visit is planned.");
  const electrical = describeViolation(violation({ novdescription: "§ 27-2037 HMC: PROVIDE ELECTRIC LIGHT FIXTURE IN GOOD CONDITION" }), "2026-12-01", dicts);
  assert.equal(electrical.plan.reason, "Electrical: needs an electrician licensed by the Department of Buildings. No sample electrician is connected here, so no visit is planned.");
  const pests = describeViolation(violation({ novdescription: "ABATE THE INFESTATION CONSISTING OF ROACHES" }), "2026-12-01", dicts);
  assert.equal(pests.plan.offered, false);
  assert.equal(pests.plan.reason, "Pests: needs a different kind of specialist; no visit is planned here.");
  const notice = describeViolation(violation({ novdescription: "§ 27-2104 ADM CODE POST AND MAINTAIN A PROPER SIGN" }),
    "2026-12-01", dicts);
  assert.equal(notice.plan.reason, "Not a repair job; no visit is planned here.");
  const unknown = describeViolation(violation({ novdescription: "PROVIDE DWELLING WITH A JANITOR" }), "2026-12-01", dicts);
  assert.equal(unknown.plan.reason, "Not in the repair list; no visit is planned here.");
  // a section number written with a hyphen in place of U+001A matches the plumbing rule
  assert.equal(workTypeOf("HMC- §27-2024 PROVIDE AND MAINTAIN A PURE AND WHOLESOME WATER SUPPLY", dicts).type, "plumbing");
});

test("license: Active or Ready for Renewal, and not expiring before the day of the visit", () => {
  const lic = (status, expires) => ({ number: "2001234-DCWP", name: "X", status, expires });
  assert.equal(licenseOnDay(lic("Ready for Renewal", "2027-02-28"), "2026-12-10").valid, true);
  assert.equal(licenseOnDay(lic("Active", "2027-02-28"), "2027-02-28").valid, true);
  assert.equal(licenseOnDay(lic("Active", "2027-02-28"), "2027-03-01").valid, false);
  assert.equal(licenseOnDay(lic("Suspended", "2027-02-28"), "2026-12-10").valid, false);
  assert.equal(licenseOnDay(lic("Expired", "2027-02-28"), "2026-12-10").reason, "status Expired");
  assert.equal(licenseOnDay(lic("Active", ""), "2026-12-10").valid, false);
});

test("dates read as Dec 20 this year and with the year otherwise", () => {
  assert.equal(shortDate("2026-12-20", "2026-12-01"), "Dec 20");
  assert.equal(shortDate("2027-01-20", "2026-12-01"), "Jan 20, 2027");
});

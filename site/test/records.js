// A small dated copy for the tests of what the page says of a record, laid out as
// copy/build_copy.py writes it: invented buildings and numbers, with statuses, order numbers and
// sentences as the city writes them. TODAY is the day the tests look at it.
//
//   smallCopy()                  the copy with the city's date of the owner's report (certifieddate)
//                                and the order number, as built since version 2 of its layout, and
//                                with the examples of the day (example_visits), since version 3
//   smallCopy({ visits: false }) the copy of version 2, which names no examples of the day
//   smallCopy({ fields: false }) the copy of version 1, without the two fields either

// withStreets(streets): an opened copy with these streets only, and no violation in it, for the tests of
//                       typed addresses: { street: [[borough-ZIP, house number, city's number of the
//                       building, violations, low and high house number], …] }, the first two needed.
import { readFileSync } from "node:fs";
import { NycCopy } from "../public/js/nyc-copy.js";

export async function withStreets(streets) {
  const names = Object.keys(streets), files = [...new Set(Object.values(streets).flat().map(([file]) => file))];
  const all = names.flatMap((name, s) => streets[name].map(([file, number, bin = "", violations = 1, lo = number, hi = number], i) => ({ id: 1000 * (s + 1) + i, s, name, file, number, bin, violations, lo, hi })));
  const copied = {
    "meta.json": { dataset_modified: "Fri, 25 Dec 2026 15:57:53 GMT", copied_at_new_york: "2026-12-26T00:37-05:00", scope_cutoff: "2026-11-26", rows: all.length, buildings: all.length, examples: [] },
    "buildings.json": { files, streets: names, rows: all.map((x) => [x.id, x.s, files.indexOf(x.file), x.violations, x.number, ...(x.lo === x.hi ? [] : [x.lo, x.hi])]) },
    ...Object.fromEntries(files.map((name) => [`violations/${name}.json`, { building_fields: ["housenumber", "lowhousenumber", "highhousenumber", "streetname", "boroid", "zip", "bin"], violation_fields: [],
      buildings: Object.fromEntries(all.filter((x) => x.file === name).map((x) => [x.id, { address: [x.number, x.lo, x.hi, x.name, ...name.split("-").slice(0, 2), x.bin], violations: [] }])) }])),
  };
  const fetchJson = async (url) => ({ bytes: 0, data: url.startsWith("data/") ? JSON.parse(readFileSync(new URL(`../../${url}`, import.meta.url), "utf8")) : copied[url.slice(5)] });
  const copy = await new NycCopy({ copyBase: "copy/", dictBase: "data/", fetchJson, now: () => new Date("2026-12-26T17:00:00Z") }).open();
  await copy.loadBuildings();
  return copy;
}

export const TODAY = "2026-12-24";
export const BUILDINGS = { many: "900001", vacated: "900002" };
export const EXAMPLES = { door: "900003", hall: "900004", overdue: "900005" };

const PLASTER = "§ 27-2005 ADM CODE REPAIR THE BROKEN OR DEFECTIVE PLASTERED SURFACES AND PAINT IN A UNIFORM COLOR THE CEILING IN THE BATHROOM";
const SELF_CLOSING = "§ 27-2005, 27-2007, 27-2041.1 HMC: REPLACE OR REPAIR THE SELF-CLOSING DOORS THAT IS MISSING OR DEFECTIVE HINGES AT";
const REOCCUPIED = "(B) 27-2142(A) HMC: THE FOLLOWING DWELLING UNITS WERE REOCCUPIED WHILE BEING SUBJECT TO AN ORDER TO REPAIR/VACATE ORDER ISSUED BY THE DEPARTMENT; "
  + "FILE FOR A DISMISSAL REQUEST RELATED TO THE ISSUED ORDER (SEE WWW.NYC.GOV/HPD).";
const NOT_POSTED = "(B) 27-2141(C) HMC: ORDER TO REPAIR/VACATE ORDER MUST REMAIN POSTED UNTIL SUCH TIME AS THE ORDER IS RESCINDED. A COPY FOR POSTING CAN BE FOUND THROUGH HPDONLINE (WWW.NYC.GOV/HPD).";
const PREMISES = "§ 27-2142 ADM CODE - THE PREMISES VACATED BY THIS DEPARTMENT, HAVE BEEN REOCCUPIED WITHOUT OBTAINING REQUIRED APPROVAL";

const FIELDS = ["violationid", "class", "apartment", "novdescription", "novissueddate", "originalcorrectbydate", "originalcertifybydate",
  "currentstatus", "currentstatusdate", "certifieddate", "ordernumber"];
const ROWS = {
  [BUILDINGS.many]: [
    ["1001", "C", "19C", PLASTER, "2026-11-17", "2026-11-23", "2026-11-30", "VIOLATION WILL BE REINSPECTED", "2026-12-15", "2026-11-26", "508"],
    ["1002", "C", "2E", "§ 27-2005 HMC: REPLACE OR REPAIR THE SELF-CLOSING DOORS THAT IS MISSING OR DEFECTIVE HINGES AT DOOR IN THE ENTRANCE", "2026-11-13", "2026-11-27", "2026-12-02",
      "NOT COMPLIED WITH", "2026-12-08", "2026-12-02", "780"],
    ["1003", "B", "6C", REOCCUPIED, "2026-12-15", "2027-01-19", "2027-02-02", "NOV SENT OUT", "2026-12-15", "", "631"],
    ["1004", "B", "6C", PLASTER, "2026-12-02", "2027-01-06", "2027-01-20", "NOV SENT OUT", "2026-12-02", "", "508"],
    ["1005", "B", "3A", PLASTER, "2026-11-12", "2026-12-17", "2026-12-31", "NOV SENT OUT", "2026-11-12", "", "508"],
    ["1006", "A", "3B", PLASTER, "2026-10-16", "2027-01-14", "2027-01-28", "NOV SENT OUT", "2026-10-16", "", "508"],
    ["1007", "B", "4A", PLASTER, "2026-10-22", "2026-11-26", "2026-12-10", "CIV14 MAILED", "2026-11-28", "2026-11-26", "508"],
    ["1008", "B", "4B", "§ 27-2017.3 HMC: TRACE AND REPAIR THE SOURCE AND ABATE THE VISIBLE MOLD CONDITION", "2026-10-22", "2026-11-26", "2026-12-10", "DEFECT LETTER ISSUED", "2026-12-03", "", "550"],
    ["1009", "B", "4C", "§ 27-2026 ADM CODE REPAIR THE LEAKY FAUCET AT SINK", "2026-12-02", "2027-01-06", "2027-01-20", "NOV SENT OUT", "2026-12-02", "", "579"],
    ["1010", "C", "5A", "§ 27-2018 ADMIN. CODE: ABATE THE INFESTATION CONSISTING OF ROACHES", "2026-12-02", "2026-12-23", "2026-12-28", "NOTICE OF ISSUANCE SENT TO TENANT", "2026-12-02", "", "569"],
    ["1011", "A", "", "§ 27-2104 ADM CODE POST AND MAINTAIN A PROPER SIGN SHOWING THE NAME OF THE SUPER", "2026-10-16", "2027-01-14", "2027-01-28", "NOV SENT OUT", "2026-10-16", "", "722"],
    ["1012", "B", "5B", PLASTER, "2026-10-22", "2026-11-26", "2026-12-10", "FALSE CERTIFICATION", "2026-12-14", "2026-11-20", "508"],
    ["1013", "B", "5C", PLASTER, "2026-10-22", "2026-11-26", "2026-12-10", "INVALID CERTIFICATION", "2026-12-14", "", "508"],
    ["1014", "B", "5D", PLASTER, "2026-10-22", "2026-11-26", "2026-12-10", "CERTIFICATION POSTPONMENT DENIED", "2026-12-14", "2026-12-02", "508"],
    ["1015", "B", "7A", NOT_POSTED, "2026-12-02", "2027-01-06", "2027-01-20", "NOV SENT OUT", "2026-12-02", "", "632"],
    ["1016", "A", "8A", PLASTER, "2026-12-16", "2027-03-21", "2027-04-04", "NOV SENT OUT", "2026-12-16", "2014-08-04", "508"],
    ["1017", "C", "8B", PLASTER, "2026-12-02", "2026-12-08", "2026-12-13", "INVALID CERTIFICATION", "2026-12-07", "2024-10-02", "508"],
    ["1018", "A", "8C", PLASTER, "2026-11-04", "2027-02-07", "2027-02-21", "NOV CERTIFIED LATE", "2026-11-09", "2026-11-09", "508"],
  ],
  [BUILDINGS.vacated]: [
    ["2001", "B", "", PREMISES, "2026-11-24", "2026-12-29", "2027-01-12", "NOV SENT OUT", "2026-11-24", "", "1068"],
    ["2002", "B", "1L", PLASTER, "2026-11-24", "2026-12-29", "2027-01-12", "NOV SENT OUT", "2026-11-24", "", "508"],
  ],
  // The three buildings of the examples, each with a record that is not its example.
  [EXAMPLES.door]: [
    ["3001", "B", "2F", PLASTER, "2026-11-24", "2026-12-28", "2027-01-11", "NOV SENT OUT", "2026-11-24", "", "508"],
    ["3004", "B", "PVT", PLASTER, "2026-12-01", "2027-01-04", "2027-01-18", "NOV SENT OUT", "2026-12-01", "", "508"],
    ["3002", "B", "2F", PLASTER, "2026-12-10", "2027-01-14", "2027-01-28", "NOV SENT OUT", "2026-12-10", "", "508"],
    ["3003", "A", "1F", PLASTER, "2026-12-10", "2027-03-15", "2027-03-29", "NOV SENT OUT", "2026-12-10", "", "508"],
  ],
  [EXAMPLES.hall]: [
    ["4001", "C", "", `${SELF_CLOSING} DOOR TO STAIRS AT PUBLIC HALL, 1st STORY`, "2026-12-16", "2027-01-06", "2027-01-11", "NOV SENT OUT", "2026-12-16", "", "780"],
    ["4002", "C", "", `${SELF_CLOSING} BUILDING FRONT ENTRANCE DOOR , 1st STORY`, "2026-12-18", "2027-01-08", "2027-01-13", "NOV SENT OUT", "2026-12-18", "", "780"],
  ],
  [EXAMPLES.overdue]: [
    ["5001", "B", "4D", PLASTER, "2026-10-26", "2026-11-30", "2026-12-14", "NOV SENT OUT", "2026-10-26", "", "508"],
    ["5002", "B", "4D", PLASTER, "2026-11-07", "2026-12-12", "2026-12-26", "NOV SENT OUT", "2026-11-07", "", "508"],
  ],
};
// Of each building: house number, street, borough and its number, ZIP code.
const PLACE = {
  [BUILDINGS.many]: ["1", "SAMPLE STREET", "BRONX", "2", "10451"],
  [BUILDINGS.vacated]: ["3", "SAMPLE STREET", "BRONX", "2", "10451"],
  [EXAMPLES.door]: ["12", "SAMPLE AVENUE", "BROOKLYN", "3", "11201"],
  [EXAMPLES.hall]: ["40-12", "SAMPLE ROAD", "QUEENS", "4", "11101"],
  [EXAMPLES.overdue]: ["7", "EAST 109 STREET", "MANHATTAN", "1", "10029"],
};
// What meta.json says of each example's violation: its number and correct-by date.
const VISITS = { door: ["3002", "2027-01-14"], hall: ["4001", "2027-01-06"], overdue: ["5002", "2026-12-12"] };

// The files of the copy, by name: what the page fetches.
export function smallCopy({ fields = true, visits = fields } = {}) {
  const kept = fields ? FIELDS : FIELDS.slice(0, -2);
  const ids = Object.keys(PLACE);
  const fileOf = (id) => `${PLACE[id][3]}-${PLACE[id][4]}`;
  const names = [...new Set(ids.map(fileOf))], streets = [...new Set(ids.map((id) => PLACE[id][1]))];
  const entry = (id) => ({ buildingid: id, file: fileOf(id), housenumber: PLACE[id][0], streetname: PLACE[id][1], boro: PLACE[id][2], zip: PLACE[id][4], violations: ROWS[id].length });
  const files = {
    "meta.json": { source: "NYC Open Data, HPD Housing Maintenance Code Violations (wvxf-dwi5)", dataset_modified: "Wed, 23 Dec 2026 15:57:08 GMT",
      copied_at_new_york: "2026-12-23T20:12-05:00", scope_cutoff: "2026-11-23", rows: Object.values(ROWS).flat().length, buildings: ids.length,
      examples: ids.map((id) => ({ ...entry(id), correct_by_ahead: [["2027-01-14", ROWS[id].length]] })),
      ...(visits ? { example_visits: Object.fromEntries(Object.entries(VISITS).map(([kind, [violationid, correct_by]]) => [kind, [{ ...entry(EXAMPLES[kind]), violationid, correct_by }]])) } : {}) },
    "buildings.json": { files: names, streets, fields: ["buildingid", "street", "file", "violations", "housenumber", "lowhousenumber", "highhousenumber"],
      rows: ids.map((id) => [Number(id), streets.indexOf(PLACE[id][1]), names.indexOf(fileOf(id)), ROWS[id].length, PLACE[id][0]]) },
    ...Object.fromEntries(names.map((name) => [`violations/${name}.json`, { building_fields: ["housenumber", "lowhousenumber", "highhousenumber", "streetname", "boroid", "zip"], violation_fields: kept,
      buildings: Object.fromEntries(ids.filter((id) => fileOf(id) === name).map((id) => [id, { address: [PLACE[id][0], PLACE[id][0], PLACE[id][0], PLACE[id][1], PLACE[id][3], PLACE[id][4]],
        violations: ROWS[id].map((row) => row.slice(0, kept.length)) }])) }])),
  };
  for (const digit of "0123456789") files[`licenses/${digit}.json`] = { dataset_modified: "Fri, 27 Nov 2026 20:30:54 GMT", fields: ["license_nbr", "business_name", "license_status", "lic_expir_dd"], rows: [] };
  return files;
}

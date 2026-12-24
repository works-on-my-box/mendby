// A small dated copy for the tests of what the page says of a record, laid out as
// copy/build_copy.py writes it: invented buildings and numbers, with statuses, order numbers and
// sentences as the city writes them. TODAY is the day the tests look at it.
//
//   smallCopy()                  the copy with the city's date of the owner's report (certifieddate)
//                                and the order number, as built since version 2 of its layout
//   smallCopy({ fields: false }) the same copy without the two fields, as built before

export const TODAY = "2026-12-24";
export const BUILDINGS = { many: "900001", vacated: "900002" };

const PLASTER = "§ 27-2005 ADM CODE REPAIR THE BROKEN OR DEFECTIVE PLASTERED SURFACES AND PAINT IN A UNIFORM COLOR THE CEILING IN THE BATHROOM";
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
};
const HOUSE = { [BUILDINGS.many]: "1", [BUILDINGS.vacated]: "3" };

// The files of the copy, by name: what the page fetches.
export function smallCopy({ fields = true } = {}) {
  const kept = fields ? FIELDS : FIELDS.slice(0, -2);
  const file = "2-10451";
  const total = Object.values(ROWS).flat().length;
  const files = {
    "meta.json": { source: "NYC Open Data, HPD Housing Maintenance Code Violations (wvxf-dwi5)", dataset_modified: "Wed, 23 Dec 2026 15:57:08 GMT",
      copied_at_new_york: "2026-12-23T20:12-05:00", scope_cutoff: "2026-11-23", rows: total, buildings: 2,
      examples: Object.entries(HOUSE).map(([id, housenumber]) => ({ buildingid: id, file, housenumber, streetname: "SAMPLE STREET", boro: "BRONX", zip: "10451",
        violations: ROWS[id].length, correct_by_ahead: [["2027-01-14", ROWS[id].length]] })) },
    "buildings.json": { files: [file], streets: ["SAMPLE STREET"], fields: ["buildingid", "street", "file", "violations", "housenumber", "lowhousenumber", "highhousenumber"],
      rows: Object.entries(HOUSE).map(([id, number]) => [Number(id), 0, 0, ROWS[id].length, number]) },
    [`violations/${file}.json`]: { building_fields: ["housenumber", "lowhousenumber", "highhousenumber", "streetname", "boroid", "zip"], violation_fields: kept,
      buildings: Object.fromEntries(Object.entries(HOUSE).map(([id, number]) => [id, { address: [number, number, number, "SAMPLE STREET", "2", "10451"],
        violations: ROWS[id].map((row) => row.slice(0, kept.length)) }])) },
  };
  for (const digit of "0123456789") files[`licenses/${digit}.json`] = { dataset_modified: "Fri, 27 Nov 2026 20:30:54 GMT", fields: ["license_nbr", "business_name", "license_status", "lic_expir_dd"], rows: [] };
  return files;
}

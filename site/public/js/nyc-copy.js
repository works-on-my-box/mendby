// Open HPD violations by address, read from a dated static copy of NYC Open Data.
// The same module runs in the browser and in Node. It never fetches by itself: the caller
// passes fetchJson(url) -> Promise<{ data, bytes }>, so tests read files from disk.
//
// Files of the copy (copy/build_copy.py): meta.json, buildings.json, violations/<file>.json,
// licenses/<last digit>.json. Dictionaries of the site: data/status-map.json,
// data/work-types.json, data/street-aliases.json.
//
// Dates are "YYYY-MM-DD" strings in New York; "today" is New York's date on the visitor's
// clock, so days left keep counting whatever the age of the copy.

import { NUMBER_HIDDEN, placeOf, wholeBuilding } from "./place.js";
export { NUMBER_HIDDEN, placeOf, wholeBuilding };

export const NEW_YORK = "America/New_York";
export const CITY_SEARCH_URL = "https://hpdonline.nyc.gov/hpdonline/";
export const officialBuildingUrl = (id) => `https://hpdonline.nyc.gov/hpdonline/building/${encodeURIComponent(id)}`;
export const STALE_AFTER_DAYS = 3;          // a copy older than this gets a visible warning
export const VALID_LICENSE_STATUSES = ["Active", "Ready for Renewal"];
export const NO_STREET = "No street by this name is in this copy. Check the spelling.";
export const CLASS_WORDS = { A: "non-hazardous", B: "hazardous", C: "immediately hazardous" };
export const BORO_NAMES = { 1: "Manhattan", 2: "Bronx", 3: "Brooklyn", 4: "Queens", 5: "Staten Island" };

const DAY_MS = 86_400_000;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// ---- dates ----

export function nyToday(now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: NEW_YORK, year: "numeric", month: "2-digit", day: "2-digit" })
    .format(now);
}

// The hour in New York, "15:04", as the time of a visit has it.
export const nyTime = (now = new Date()) => new Intl.DateTimeFormat("en-GB", { timeZone: NEW_YORK, hour: "2-digit", minute: "2-digit" }).format(now);

export function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

export const addDays = (date, n) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY_MS).toISOString().slice(0, 10);

// "Jan 22", or "Jan 22, 2027" when the year is not today's.
export function shortDate(date, today) {
  const [y, m, d] = date.split("-").map(Number);
  return `${MONTHS[m - 1]} ${d}${today && today.slice(0, 4) === String(y) ? "" : `, ${y}`}`;
}

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

// ---- the copy's date and age ----

export function copyAge(meta, today) {
  return daysBetween(meta.copied_at_new_york.slice(0, 10), today);
}

// The source line: when the city last updated the dataset, when this copy was made, and a
// warning when the copy is older than STALE_AFTER_DAYS. Days left are counted from today in
// any case, so an old copy still shows overdue violations as overdue.
export function sourceLine(meta, today) {
  const age = copyAge(meta, today);
  const portal = new Date(Date.parse(meta.dataset_modified));
  const portalDay = Number.isNaN(portal.getTime()) ? meta.dataset_modified : shortDate(nyToday(portal));
  const copied = meta.copied_at_new_york;
  const [h, min] = copied.slice(11, 16).split(":").map(Number);
  const copiedText = `${shortDate(copied.slice(0, 10))}, ${(h % 12) || 12}:${String(min).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`;
  const line = `NYC Open Data, HPD housing maintenance code violations. The city updated the dataset on ${portalDay}; `
    + `this copy was made on ${copiedText} New York time. Open violations with a correct-by date from ${shortDate(meta.scope_cutoff)} on`;
  const stale = age > STALE_AFTER_DAYS;
  return {
    // line: for the page, whose first line has the numbers already (copyLead).
    line: `${line}.`, text: `${line}: ${meta.rows.toLocaleString("en-US")} in ${meta.buildings.toLocaleString("en-US")} buildings.`, age, stale, portalUpdated: portalDay, copiedAt: copiedText,
    warning: stale ? `This copy is ${plural(age, "day")} old; statuses may have changed. Check the official building page.` : null,
  };
}

// The line under the page's heading: how much the copy has, from which date to correct on, and the day the city last
// updated the records it was made from.
export function copyLead(meta, today) {
  const portal = new Date(Date.parse(meta.dataset_modified));
  return `${meta.rows.toLocaleString("en-US")} open violations in ${meta.buildings.toLocaleString("en-US")} buildings with a legal date to correct from ${shortDate(meta.scope_cutoff, today)} on, `
    + `from the city's own records of ${shortDate(Number.isNaN(portal.getTime()) ? meta.copied_at_new_york.slice(0, 10) : nyToday(portal), today)}.`;
}

// An address with no building in the copy: what that says of it, on the page and to an assistant alike.
export const notListed = (meta, today) => `No building is listed under this address in this copy (violations with a date to correct from ${shortDate(meta.scope_cutoff, today)} on). `
  + "This does not mean it has none: the city lists some buildings under another street or number, and older violations are only on the city's page.";

// A building of the copy with none that a visit can be planned for, n being how many it has; and the way on from there, and from an address that is
// not in the copy (nearby), before the button with the other address.
export const noVisitHere = (n) => `No visit can be planned at this address from this copy: ${n === 1 ? "the violation below says why" : `each of the ${n} violations below says why`}.`;
export const NEAREST_ORDER = "The nearest address on this street with an order that a visit can be planned for:";

// The numbers of a building's list (counts of a building), each with its words. The owner's report in time keeps a
// violation out of the overdue ones (reportedInTime of describeViolation).
export const countsWords = ({ total, planable, overdue, ownerReported }) => [
  [total, total === 1 ? "violation" : "violations"],
  [planable, "a visit can be planned for"],
  [overdue, "overdue: past the date, no report in time, or the city found it not corrected"],
  [ownerReported, "the owner reported corrected"],
];

// The examples of the day are three ways to a repair visit, one violation of each kind:
//   cabinet  a kitchen cabinet in an apartment, with time before the deadline: a tenant to ask, and an order that the
//            contractors' price lists name in different ways or not at all. Class B or C: the build of the copy lists
//            those of class A, non-hazardous, after all the others, for a day when there is no other
//   hall     a public hall, with no tenant's door to ask about
//   overdue  an apartment, the deadline has passed: the earliest visit
// and in place of the cabinet, on a day when the copy has none or was built before there was such a kind:
//   door     plaster or paint in an apartment, class B or C, with time before the deadline
// is: whether a violation a visit can be planned for is of the kind, among those whose text names a
// plain trade; left: whether it still is with so many days left; says: what the button says after the
// address. copy/build_copy.py picks the candidates by the same rules.
const PAINT = /PLASTER|PAINT/;
// The cabinet itself and not its door, nor what is at it or in it ("COUNTERTOP AT SINK CABINET").
const CABINET = /\b(?:SECURE THE LOOSE|REPAIR OR REPLACE THE BROKEN OR DEFECTIVE) (?:(?!(?:AT|OF|TO|ON|IN|UNDER|AROUND|INSIDE|COUNTER|SHELF)\b)[A-Z]+ ){0,4}CABINETS? (?:AT|IN)\b/;
const EXAMPLES = {
  cabinet: { is: (v) => !wholeBuilding(v.apartment) && v.class !== "A" && CABINET.test(v.text) && /KITCHEN/.test(v.text) && !/DOOR|DRAWER/.test(v.text), left: (days) => days >= 5, says: (due) => `a kitchen cabinet, due ${shortDate(due, due)}` },
  door: { is: (v) => !wholeBuilding(v.apartment) && v.class !== "A" && PAINT.test(v.text), left: (days) => days >= 5, says: (due) => `plaster in an apartment, due ${shortDate(due, due)}` },
  hall: { is: (v) => wholeBuilding(v.apartment) && /PUBLIC HALL/.test(v.text) && /PLASTER|PAINT|DOOR|FLOOR|TILE/.test(v.text), left: (days) => days >= 5, says: () => "public hall, no tenant's door" },
  overdue: { is: (v) => !wholeBuilding(v.apartment) && PAINT.test(v.text), left: (days) => days < 0, says: (due, days) => `overdue ${plural(-days, "day")}` },
};

// Today's examples from the candidates for each kind, the best first (example_visits in meta.json):
// the first of its kind that still is one, in a borough no other example is in.
export function pickVisits(candidates, today) {
  const picked = [];
  for (const [kind, { left, says }] of Object.entries(EXAMPLES)) {
    if (kind === "door" && picked.length) continue;
    const e = candidates[kind]?.find((x) => left(daysBetween(today, x.correct_by)) && !picked.some((p) => p.boro === x.boro));
    if (!e) continue;
    const address = `${e.housenumber} ${shortStreet(e.streetname)}, ${titleCase(e.boro)}`;
    picked.push({ kind, id: String(e.buildingid), file: e.file, violation: e.violationid, boro: e.boro, address,
      label: `${address} · ${says(e.correct_by, daysBetween(today, e.correct_by))}` });
  }
  return picked;
}

// The busiest buildings of the copy: of those listed in meta.json, the ones with the most
// correct-by dates still ahead today.
export function pickExamples(meta, today, n = 3) {
  return meta.examples
    .map((e, i) => ({ e, i, ahead: e.correct_by_ahead.reduce((s, [d, k]) => s + (d >= today ? k : 0), 0) }))
    .filter((x) => x.ahead > 0)
    .sort((a, b) => b.ahead - a.ahead || a.i - b.i)
    .slice(0, n)
    .map(({ e, ahead }) => ({
      id: String(e.buildingid), file: e.file, ahead,
      label: `${e.housenumber} ${e.streetname}, ${titleCase(e.boro)}`,
    }));
}

const titleCase = (s) => String(s || "").toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());

// ---- addresses ----

const FIRST = { ST: "SAINT", STE: "SAINTE", AVE: "AVENUE", AV: "AVENUE", E: "EAST", W: "WEST", N: "NORTH",
  S: "SOUTH", MT: "MOUNT", FT: "FORT", BCH: "BEACH" };
const ANY = { ST: "STREET", STR: "STREET", AVE: "AVENUE", AV: "AVENUE", PL: "PLACE", BLVD: "BOULEVARD",
  BL: "BOULEVARD", RD: "ROAD", DR: "DRIVE", PKWY: "PARKWAY", PKY: "PARKWAY", CT: "COURT", LN: "LANE",
  TER: "TERRACE", TERR: "TERRACE", HWY: "HIGHWAY", EXPY: "EXPRESSWAY", SQ: "SQUARE", CIR: "CIRCLE",
  TPKE: "TURNPIKE", PLZ: "PLAZA", CRES: "CRESCENT", BCH: "BEACH", HTS: "HEIGHTS", GDNS: "GARDENS",
  EST: "ESTATE", WAY: "WAY", LOOP: "LOOP", ALY: "ALLEY", BDWY: "BROADWAY", BWAY: "BROADWAY" };
const ORDINALS = { FIRST: "1", SECOND: "2", THIRD: "3", FOURTH: "4", FIFTH: "5", SIXTH: "6", SEVENTH: "7",
  EIGHTH: "8", NINTH: "9", TENTH: "10", ELEVENTH: "11", TWELFTH: "12" };
const STREET_TYPES = new Set(["STREET", "AVENUE", "PLACE", "BOULEVARD", "ROAD", "DRIVE", "PARKWAY", "COURT", "LANE",
  "TERRACE"]);
const DIRECTIONS = { N: "NORTH", S: "SOUTH", E: "EAST", W: "WEST" };
const BOROS = { MANHATTAN: "1", "NEW YORK": "1", "NEW YORK CITY": null, NYC: null, BRONX: "2", "THE BRONX": "2",
  BROOKLYN: "3", QUEENS: "4", "STATEN ISLAND": "5" };

// The same normaliser runs on typed text and on the street names of the copy.
export function normStreet(text) {
  let t = String(text).toUpperCase().replace(/['’.]/g, "").replace(/[^A-Z0-9 ]+/g, " ").split(/\s+/).filter(Boolean);
  if (t[0] === "THE" && t.length > 1) t = t.slice(1);
  const out = t.map((w, i) => {
    w = w.replace(/^(\d+)(ST|ND|RD|TH)$/, "$1");
    if (ORDINALS[w]) return ORDINALS[w];
    if (i === 0 && t.length > 1 && FIRST[w]) return FIRST[w];
    if (i > 0 && ANY[w]) return ANY[w];
    return w;
  });
  const last = out.length - 1;
  if (out.length >= 3 && DIRECTIONS[out[last]] && STREET_TYPES.has(out[last - 1])) out[last] = DIRECTIONS[out[last]];
  return out.join(" ");
}

const SHORT = { STREET: "St", AVENUE: "Ave", PLACE: "Pl", BOULEVARD: "Blvd", ROAD: "Rd", DRIVE: "Dr", PARKWAY: "Pkwy", COURT: "Ct", LANE: "Ln", TERRACE: "Ter" };
const nth = (n) => `${n}${(n % 100 > 10 && n % 100 < 14 ? "" : ["", "st", "nd", "rd"][n % 10]) || "th"}`;

// A street of the copy as people write it: "EAST 109 STREET" is "E 109th St", "GERARD AVENUE"
// "Gerard Ave". A direction is shortened before a number only: West End Ave keeps its name.
export function shortStreet(name) {
  return name.split(/\s+/).filter(Boolean).map((w, i, all) => {
    if (i > 0 && SHORT[w]) return SHORT[w];
    if (i === 0 && /^\d/.test(all[1] ?? "") && Object.values(DIRECTIONS).includes(w)) return w[0];
    return /^\d+$/.test(w) ? nth(Number(w)) : w[0] + w.slice(1).toLowerCase();
  }).join(" ");
}

// The key streets are compared by: spaces and JR removed (Mac Dougal = MacDougal, De Kalb = DeKalb).
export const streetKey = (norm) => norm.split(" ").filter((w) => w !== "JR").join("");

export function parseNumber(s) {
  const m = String(s || "").toUpperCase().match(/^(\d+)[A-Z]?(?:-(\d+)[A-Z]?)?$/);
  if (!m) return null;
  return m[2] === undefined ? [Number(m[1])] : [Number(m[1]), Number(m[2])];
}

function cmp(a, b) {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] < b[i] ? -1 : 1;
  return 0;
}

// 2: the same house number; 1: inside the building's range, on the same side of the street; 0: no.
export function numberFits(typed, hn, lo, hi) {
  const plain = (number) => String(number).toUpperCase().replace(/ /g, "");      // "220 FRONT" is "220FRONT", too
  if (plain(typed) === plain(hn)) return 2;
  const n = parseNumber(typed), l = parseNumber(lo || hn), h = parseNumber(hi || hn);
  if (!n || !l || !h || n.length !== l.length || l.length !== h.length) return 0;
  if (cmp(n, l) < 0 || cmp(n, h) > 0) return 0;
  const last = (x) => x[x.length - 1] % 2;
  if (last(l) === last(h) && last(n) !== last(l)) return 0;
  return 1;
}

const STATES = ("AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM "
  + "NC ND OH OK OR PA RI SC SD TN TX UT VT VA WA WV WI WY PR").split(" ");
const STATE_NAMES = ["ALABAMA", "ALASKA", "ARIZONA", "ARKANSAS", "CALIFORNIA", "COLORADO", "CONNECTICUT", "DELAWARE",
  "FLORIDA", "GEORGIA", "HAWAII", "IDAHO", "ILLINOIS", "INDIANA", "IOWA", "KANSAS", "KENTUCKY", "LOUISIANA", "MAINE",
  "MARYLAND", "MASSACHUSETTS", "MICHIGAN", "MINNESOTA", "MISSISSIPPI", "MISSOURI", "MONTANA", "NEBRASKA", "NEVADA",
  "NEW HAMPSHIRE", "NEW JERSEY", "NEW MEXICO", "NORTH CAROLINA", "NORTH DAKOTA", "OHIO", "OKLAHOMA", "OREGON",
  "PENNSYLVANIA", "RHODE ISLAND", "SOUTH CAROLINA", "SOUTH DAKOTA", "TENNESSEE", "TEXAS", "UTAH", "VERMONT",
  "VIRGINIA", "WASHINGTON", "WASHINGTON DC", "WEST VIRGINIA", "WISCONSIN", "WYOMING", "PUERTO RICO"];
const ELSEWHERE = ["CANADA", "MEXICO", "UK", "UNITED KINGDOM", "ENGLAND", "SCOTLAND", "WALES", "IRELAND", "FRANCE",
  "GERMANY", "SPAIN", "PORTUGAL", "ITALY", "NETHERLANDS", "BELGIUM", "SWITZERLAND", "AUSTRIA", "POLAND", "SWEDEN",
  "NORWAY", "DENMARK", "FINLAND", "GREECE", "TURKEY", "ISRAEL", "UKRAINE", "INDIA", "PAKISTAN", "CHINA", "JAPAN",
  "KOREA", "SOUTH KOREA", "SINGAPORE", "VIETNAM", "THAILAND", "INDONESIA", "PHILIPPINES", "MALAYSIA", "AUSTRALIA",
  "NEW ZEALAND", "BRAZIL", "ARGENTINA", "CHILE", "COLOMBIA", "NIGERIA", "KENYA", "SOUTH AFRICA", "EGYPT", "UAE",
  "UNITED ARAB EMIRATES", "LONDON", "PARIS", "BERLIN", "MADRID", "ROME", "AMSTERDAM", "DUBLIN", "TORONTO",
  "VANCOUVER", "MONTREAL", "SYDNEY", "MELBOURNE", "TOKYO", "BANGALORE", "BENGALURU", "MUMBAI", "DELHI",
  "LOS ANGELES", "SAN FRANCISCO", "CHICAGO", "SEATTLE", "BOSTON", "AUSTIN", "PHILADELPHIA", "MIAMI"];
// Towns next to the city, and two more of its state: with no ZIP code only the name says that such an address is not in the city. Streets of the city are named
// like some of them (White Plains Road, Newark Avenue): it is the town only as a part of the address of its own, or right after the kind of street.
const TOWNS = ["YONKERS", "WHITE PLAINS", "MOUNT VERNON", "MT VERNON", "NEW ROCHELLE", "HEMPSTEAD", "MINEOLA", "GREAT NECK", "GARDEN CITY", "VALLEY STREAM", "JERSEY CITY", "HOBOKEN",
  "NEWARK", "BAYONNE", "UNION CITY", "FORT LEE", "ALBANY", "BUFFALO"];
const TOWN_AFTER_STREET = new RegExp(`^\\S+ .*\\b(?:${[...new Set(Object.entries(ANY).flat())].join("|")})\\.? (${TOWNS.join("|")})$`);
const NYC_ZIP_PREFIXES = ["100", "101", "102", "103", "104", "111", "112", "113", "114", "116"];
const POSTCODE_ELSEWHERE = /(?:^| )(?:[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}|[A-Z]\d[A-Z] ?\d[A-Z]\d)$/;   // UK, Canada
const hasName = (text, names) => names.some((n) => ` ${text} `.includes(` ${n} `));

// An apartment named in an address: "Apt 2E", "APARTMENT 2-E", "Unit 3", "Suite 5", "#2E", "Apt. #4 B", with a space
// after the word or without one, but not in a name that only begins like it (United Nations Plaza, Unity Place). The
// word alone, as while its number is being typed, names none. A # at the very start is of a house number.
const APARTMENT = /(?:\b(?:(?:APARTMENT|APT)(?![A-Z]{2})|UNIT(?![A-Z](?!\d))|SUITE\b|STE(?=\.? ?#?\d))[\s.:-]*(?:NO\b[\s.]*)?#?|(?<!^)#)\s*((?!(?:MANHATTAN|BRONX|BROOKLYN|QUEENS|STATEN|NEW|NYC?|THE)\b)(?:\d+(?:ST|ND|RD|TH)? (?:[A-Z]|FLR?|FLOOR)\b|PH \d+|[A-Z0-9]+(?:[-/][A-Z0-9]+)*))?/;
// A floor, the basement or a penthouse, named in any part of an address: "2nd Floor", "Fl. 2", "Bsmt", "PH 2".
const FLOOR = new RegExp(`\\b((?:\\d{1,3}(?:ST|ND|RD|TH)?|${Object.keys(ORDINALS).join("|")}|GROUND|TOP) ?(?:FLOOR|FLR|FL)\\b(?! ?#?\\d{1,3}\\b)`
  + "|(?:FLOOR|FLR|FL)\\.? ?#?\\d{1,3}\\b|BASEMENT\\b|BSMN?T\\b|(?:PENTHOUSE|PH)(?:[- ]?(?:\\d{1,3}[A-Z]?|[A-Z]))?\\b)\\.?(?: (?:FRONT|REAR)\\b)?", "g");
// One written with no such word, as a part of the address of its own or right after the street: "2E", "12", "4-B", "C3".
const BARE_APARTMENT = /^(?:\d{1,4}[- ]?[A-Z]{0,2}|[A-Z][- ]?\d{1,4}|REAR)$/;

// A part of a borough, written as a part of the address of its own: "South Bronx", "S. Bronx", "Downtown Brooklyn".
const AREA = /^(?:NORTH|SOUTH|EAST|WEST|[NSEW]\.?|UPPER|LOWER|CENTRAL|DOWNTOWN|MIDTOWN|UPTOWN) (MANHATTAN|BRONX|BROOKLYN|QUEENS|STATEN ISLAND)$/;

// Split typed text into house number, street, borough, ZIP code and apartment, and say whether it names a
// place outside New York City: another state, a ZIP code outside the city, another country, a town next to the city.
// knownZips: the ZIP codes of the copy, which count as the city's (a few lie on its border).
// area: "South Bronx", when a side stands right between the street and the borough with no comma. It is in street, too: only
// the streets of the copy tell whose it is (NycCopy.read).
export function parseAddress(text, knownZips = null) {
  let s = String(text).toUpperCase().replace(/\s+/g, " ").trim();
  let apartment = null;
  const take = (all, named) => { apartment ??= named ?? null; return " "; };
  // a range in brackets, as in the labels of suggestions: "19 (19–21) EAST 109 STREET"
  s = s.replace(APARTMENT, take).replace(FLOOR, take).replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").replace(/^[ ,]+/, "").trim();
  let zip = null, boro = null, outside = null, soft = false, town = null;
  const note = (why) => { outside = outside || why; };
  // a ZIP code: the last five-digit number after the first word (the first word is the house number)
  const cut = s.indexOf(" ");
  const z = cut > 0 ? s.slice(cut).match(/\b(\d{5})(?:-\d{4})?\b(?!.*\b\d{5}\b)/) : null;
  if (z) {
    zip = z[1];
    s = (s.slice(0, cut) + s.slice(cut).replace(z[0], " ")).replace(/\s+/g, " ").replace(/ ,/g, ",").trim();
    if (!NYC_ZIP_PREFIXES.includes(zip.slice(0, 3)) && !(knownZips && knownZips.has(zip))) {
      note(`ZIP code ${zip} is outside New York City`);
    }
  }
  const parts = s.split(",").map((p) => p.trim()).filter(Boolean);
  let main = parts.shift() || "";
  for (const p of parts) {
    if (!apartment && BARE_APARTMENT.test(p)) { apartment = p; continue; }
    let w = p.replace(/\b(USA|US|UNITED STATES(?: OF AMERICA)?)\b/g, " ").replace(/\s+/g, " ").trim();
    const st = w.match(/^(?:(.*) )?([A-Z]{2})$/);              // "NY", "BROOKLYN NY", "CUPERTINO CA"
    if (st && STATES.includes(st[2])) { note(`${st[2]} is another state`); continue; }
    if (st && st[2] === "NY") w = (st[1] || "").trim();
    if (!w) continue;
    w = w.match(AREA)?.[1] ?? w;
    if (w in BOROS) {
      // "New York" is the postal name of Manhattan, but people also write it for other boroughs
      if (BOROS[w] && (!boro || soft)) { boro = BOROS[w]; soft = w === "NEW YORK"; }
    } else if (STATE_NAMES.includes(w)) note(`${titleCase(w)} is another state`);
    else if (hasName(w, ELSEWHERE) || POSTCODE_ELSEWHERE.test(w)) note(`${titleCase(w)} is outside New York City`);
    else if (TOWNS.includes(w)) town = w;
  }
  // a borough written at the end without a comma: "... ST BROOKLYN NY"; not the whole street of "1 NEW YORK", as typed so far
  main = main.replace(/\s+NY$/, "");
  let beside = null;
  for (const name of Object.keys(BOROS)) {
    if (BOROS[name] && main.endsWith(" " + name) && main.slice(0, -name.length - 1).includes(" ")) {
      if (!boro) { boro = BOROS[name]; soft = name === "NEW YORK"; }
      if (name !== "NEW YORK") beside = name;
      main = main.slice(0, -name.length - 1);
      break;
    }
  }
  // a ZIP code of the city, or one of its boroughs, says more than the name of a town next to it
  town ??= main.match(TOWN_AFTER_STREET)?.[1] ?? null;
  if (town && !zip && (!boro || soft)) note(`${titleCase(town)} is outside New York City`);
  main = main.replace(/^(\S+ .+) REAR$/, (all, before) => { take(all, "REAR"); return before; });
  const m = main.match(/^(\d+(?:[A-Z]|REAR|FRONT)?(?:\s*-\s*[A-Z]?\d+[A-Z]?)?(?: 1\/2)?)\s+(.*)$/);
  if (!m) return { number: null, street: normStreet(main), zip, boro, boroSoft: soft, outside, apartment };
  const street = normStreet(m[2]), side = street.split(" ").at(-1);
  return { number: m[1].replace(/\s*-\s*/g, "-"), street, zip, boro, boroSoft: soft, outside, apartment,
    ...(beside && SIDES.has(side) ? { area: titleCase(`${side} ${beside}`) } : {}) };
}

// Whether a text names the address of this label ("19 EAST 109 STREET, Manhattan 10029"): its house number
// followed by its street, in any spelling the search reads ("19 E 109th St"), with the kind of street or
// without ("19 East 109").
export function namesAddress(text, label) {
  const { number, street } = parseAddress(label);
  if (!number || !street) return false;
  const words = street.split(" ");
  const name = streetKey((words.length > 1 && STREET_TYPES.has(words.at(-1)) ? words.slice(0, -1) : words).join(" "));
  const said = String(text).toUpperCase().replace(/(\d) ?[-–] ?(?=\d)/g, "$1-");
  for (const [, house, rest] of said.matchAll(/(?<![A-Z0-9-])(\d+[A-Z]?(?:-\d+[A-Z]?)?)(?=[ ,]+([A-Z0-9 .'’]+))/g)) {
    if (house !== number) continue;
    const typed = normStreet(rest).split(" ");
    if (typed.some((_, i) => streetKey(typed.slice(0, i + 1).join(" ")) === name)) return true;
  }
  return false;
}

// ---- a street typed with a slip ----

// The words that say which side of a street it is or what kind of one, and not its name.
const SIDES = new Set(Object.values(DIRECTIONS));
const KIND_WORDS = new Set([...Object.values(ANY).filter((w) => !["BEACH", "BROADWAY"].includes(w)), ...SIDES]);

// How many slips make one text of the other (a letter more, less or other, or two swapped): up to 2, else 3.
function slips(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 3;
  let before = [], last = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++) {
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1);
    }
    [before, last] = [last, row];
  }
  return Math.min(last[b.length], 3);
}

// Whether a word is another one shortened: its beginning ("LEX", "WASH"), or its first letter and half of all, in their order ("AVN", "BLVRD").
const shortens = (word, whole) => word.length > 2 && (whole.startsWith(word)
  || (word[0] === whole[0] && 2 * word.length >= whole.length && new RegExp(`^${[...word].join(".*")}`).test(whole)));

// How surely a typed street, in words, is one of the copy's:
//   2  surely, whatever the building: the name is whole and the slip in the kind of street or its side ("SEDGWICK AVNUE",
//      "ESAT 109 STREET"), or it is one slip in a long name ("SEDGWIK AVENUE")
//   1  only if the building is there, too: one slip in a short name (Harman and Harmon Street are two streets of the
//      city), two in a long one, words shortened ("LEX AVENUE")
//   0  it is not: also when a number, a letter ("AVENUE L") or a kind or side of street is another one
const LONG_NAME = 8;
function likeness(typed, street) {
  const exact = (w) => /^(?:\d+|[A-Z])$/.test(w);
  if (typed.some((w) => (exact(w) || KIND_WORDS.has(w)) && !street.includes(w)) || street.some((w) => exact(w) && !typed.includes(w))) return 0;
  const inStep = (like) => typed.length === street.length && typed.every((w, i) => w === street[i] || like(w, street[i]));
  // The name of North Street is itself the word for a side.
  if (street.some((w) => !KIND_WORDS.has(w)) && inStep((w, whole) => KIND_WORDS.has(whole) && (slips(w, whole) === 1 || shortens(w, whole)))) return 2;
  const [a, b] = [typed.join(""), street.join("")];
  const name = Math.min(...[typed, street].map((words) => words.filter((w) => !exact(w) && !KIND_WORDS.has(w)).join("").length));
  const long = name >= LONG_NAME && a[0] === b[0];
  const n = slips(a, b);
  if (n === 1 && long) return 2;
  return (n === 1 && name >= 4) || (n === 2 && long) || inStep(shortens) ? 1 : 0;
}

// ---- an address with more or less in it than the copy has ----

// Whether the words after a street of the copy name a neighborhood ("55-25 98th St Corona") and not another street, as in
// Riverside Drive and Riverside Drive West, or Bowery and Bowery Bay Boulevard. So the first of them may not be a kind or a side of
// street, also with a slip in it, a part of one (SR is a service road), a number or a letter, except in these neighborhoods
// (St Albans is read as "STREET ALBANS"); and after a street with no kind of its own the last may not be a kind.
const SIDE_PLACES = /^(?:EAST (?:ELMHURST|FLATBUSH|HARLEM|TREMONT|VILLAGE|WILLIAMSBURG)|WEST (?:BRIGHTON|FARMS|HARLEM|VILLAGE)|NORTH (?:CORONA|RIVERDALE)|SOUTH (?:BEACH|BRONX|JAMAICA|OZONE PARK|RICHMOND HILL|SLOPE)|STREET (?:ALBANS|GEORGE)|BROAD CHANNEL)$/;
const ofStreet = (word) => /^(?:\d.*|[A-Z]|SR|SERVICE|EXT(?:ENSION)?|LANDING|WALK|BRIDGE|TUNNEL|TRANSVERSE)$/.test(word) || KIND_WORDS.has(word) || [...KIND_WORDS].some((kind) => kind.length > 3 && slips(word, kind) === 1);
const namesPlaceAfter = (street, words) => SIDE_PLACES.test(words.join(" "))
  || !(ofStreet(words[0]) || (!STREET_TYPES.has(street.at(-1)) && STREET_TYPES.has(words.at(-1))));

// House numbers in Queens have a hyphen before the last two digits, and people leave it out: "5525" is "55-25".
const withHyphen = (number) => (/^\d{4,5}$/.test(number ?? "") ? `${number.slice(0, -2)}-${number.slice(-2)}` : null);

// Whether an answer of the city's address service, a number and a street, is the address that was typed (read): the kind of
// street may have been left out, and an apartment or a neighborhood may stand after it.
function sameAddress(a, { number, street }) {
  const plain = (n) => String(n).toUpperCase().replace(/[ -]/g, "");
  if (!number || !street || plain(number) !== plain(a.number)) return false;
  const whole = normStreet(street).split(" "), typed = a.street.split(" ");
  const names = STREET_TYPES.has(whole.at(-1)) && whole.length > 1 ? [whole, whole.slice(0, -1)] : [whole];
  return names.some((name) => typed.some((_, i) => {
    const after = typed.slice(i + 1);
    return streetKey(typed.slice(0, i + 1).join(" ")) === streetKey(name.join(" "))
      && (!after.length || (name === whole && (BARE_APARTMENT.test(after.join(" ")) || namesPlaceAfter(whole, after))));
  }));
}

// An address as it was typed, without the apartment or the floor named in it.
export const withoutApartment = (text) => String(text).replace(new RegExp(APARTMENT, "i"), " ").replace(new RegExp(FLOOR, "gi"), " ")
  .replace(/\s+/g, " ").replace(/ ?,(?: ?,)*/g, ",").replace(/^[ ,]+|[ ,]+$/g, "");

// ---- violations ----

export function correctBy(v) {
  return { date: v.newcorrectbydate || v.originalcorrectbydate, was: v.newcorrectbydate ? v.originalcorrectbydate : null };
}

export function compileDictionaries({ statusMap, workTypes, streetAliases }) {
  const rules = workTypes.rules.map((r) => ({ type: r.type, orders: r.order_numbers ?? [], any: r.any.map((p) => new RegExp(p)) }));
  const aliases = new Map(), aliasNames = new Map();
  for (const a of streetAliases.aliases) {
    const key = streetKey(normStreet(a.name));
    if (!aliases.has(key)) aliases.set(key, []);
    aliasNames.set(key, a.name.toUpperCase());
    aliases.get(key).push({ borough: a.borough, key: streetKey(normStreet(a.street)) });
  }
  const regExps = (patterns = []) => patterns.map((p) => new RegExp(p));
  const titles = Object.fromEntries(Object.entries(workTypes.titles).map(([type, list]) => [type, list.map(({ title, any, work }) => ({ title, any: regExps(any), work: regExps(work) }))]));
  const [names, common] = ["any", "unless"].map((k) => workTypes.apartment_in_text[k].map((p) => new RegExp(p)));
  return {
    statusMap, workTypes, rules, titles, workEndsAt: new RegExp(`\\b(?:${workTypes.work_ends_at.join("|")})\\b`), aliases, aliasNames,
    namesApartment: (text) => names.some((re) => re.test(text)) && !common.some((re) => re.test(text)),
    reportedIf: new RegExp(statusMap.unknown_status.reported_if),
    unless: new RegExp(statusMap.unknown_status.unless),
  };
}

// What the status says, by status-map.json, and whether the owner has told the city that the
// violation is corrected (reported): true, false, or null when the copy cannot say.
// certified: the city's date of the owner's report, "" when the record has none, undefined when
// the copy has no such field. issued: the date of the city's present notice. A date before it is
// of a report about an earlier notice: beforeNotice when the status does not itself speak of a
// report, so that of this notice there is none. reportDate: the date of the report about this one.
export function statusOf(status, dicts, certified, issued) {
  const known = dicts.statusMap.statuses[status];
  const says = known ?? { owner_reported: dicts.reportedIf.test(status) && !dicts.unless.test(status) ? "yes" : "by-date" };
  const byDate = says.owner_reported === "by-date";
  const earlier = Boolean(certified && issued && certified < issued);
  let reported = null;
  if (says.owner_reported === "yes") reported = true;
  else if (certified === "" || (byDate && earlier)) reported = false;
  else if (certified && byDate) reported = true;
  return { note: dicts.statusMap.default_note, ...says, known: Boolean(known), reported,
    beforeNotice: byDate && earlier, reportDate: reported && certified && !earlier ? certified : null };
}

const plainText = (description) => String(description || "").toUpperCase().replace(/\u001a/g, " ");

// The kind of work, by the first rule of work-types.json whose pattern matches the text, or
// whose order numbers have the record's. title: the name of the work, for the kinds that have names in the list.
export function workTypeOf(description, dicts, orderNumber) {
  const text = plainText(description);
  for (const rule of dicts.rules) {
    if (!rule.any.some((re) => re.test(text)) && !rule.orders.includes(String(orderNumber ?? ""))) continue;
    if (rule.type === null) return { type: null, verdict: "unmatched", label: "Not a repair job", notRepair: true };
    const [work] = text.split(dicts.workEndsAt, 1);
    const title = dicts.titles[rule.type]?.find((x) => x.any.some((re) => re.test(text)) || x.work.some((re) => re.test(work)))?.title;
    return { type: rule.type, ...dicts.workTypes.types[rule.type], ...(title ? { title } : {}) };
  }
  return { type: null, verdict: "unmatched", label: "Not in the repair list", notRepair: false };
}

// What the record says of the owner's report and of what the city saw after it: the first
// sentences under a violation, "" when there is nothing to say.
function reportSaid(st, { status, statusDate, certified, issued, certifyBy }, today) {
  const since = statusDate ? shortDate(statusDate, today) : null;
  const said = [];
  // Both dates with their years, which are often years apart.
  if (st.beforeNotice) said.push(`The owner told the city on ${shortDate(certified)} that this was corrected. The city sent a new notice on ${shortDate(issued)}.`);
  else if (st.reportDate) said.push(`The owner told the city on ${shortDate(st.reportDate, today)} that this is corrected.`);
  else if (st.reported) {
    said.push(`The owner has told the city that this is corrected (status: ${status}).`);
    // Said only of a copy with no such field: in one that has it, the city's record shows no date.
    if (certified === undefined && st.city_always_dates) said.push("The city's page has the date.");
  }
  if (st.city_found === "still-there" && st.owner_reported === "yes") said.push("The city inspected again, found it not corrected and recorded the owner's report as false.");
  else if (st.city_found === "still-there") said.push(`${since ? `On ${since} the` : "The"} city inspected again and found it not corrected.`);
  else if (st.city_found === "corrected") said.push("The city saw this corrected. Paperwork is still missing, so the record stays open. No visit is suggested.");
  else if (st.city_found === "reopened") said.push(`The city returned this violation to open${since ? ` on ${since}` : ""}.`);
  else if (st.reported) said.push(st.note_in_time && st.reportDate && st.reportDate <= certifyBy ? st.note_in_time : st.note);
  return said.join(" ");
}

// A record about an order to vacate. The city's text says one of two things: the place was lived
// in again, or the order was not left posted there. Neither says that the order still stands.
function orderSaid(text, apartment) {
  const place = placeOf(apartment);
  const [where, was] = place.whole ? ["these premises", "were"] : [place.apartment ? "this apartment" : "this place", "was"];
  return `The city recorded that ${/27-2141/.test(text) ? `the order to vacate ${where} was not kept posted` : `${where} ${was} lived in again while under an order to vacate`}. `
    + "This is not a repair job, and no visit is planned here. Whether the order still stands is on the city's page: open Repair/Vacate Orders on the building's official page.";
}

// The city's text puts the work in an apartment, and the apartment field does not have it (apartment_in_text in work-types.json).
export const UNNAMED_APARTMENT = "The city's text names an apartment, but the record's apartment field does not. No visit is planned here.";

// Everything the page shows about one violation, and whether a visit can be planned for it.
// order: { id, whole }, another record of the same place that is about an order to vacate.
export function describeViolation(v, today, dicts, order = null) {
  const due = correctBy(v);
  const daysLeft = daysBetween(today, due.date);
  const st = statusOf(v.currentstatus, dicts, v.certifieddate, v.novissueddate);
  const certifyBy = v.newcertifybydate || v.originalcertifybydate || null;
  const work = workTypeOf(v.novdescription, dicts, v.ordernumber);
  const unnamedApartment = wholeBuilding(v.apartment) && dicts.namesApartment(plainText(v.novdescription));
  // Past its date, but the owner reported the correction in time: by the last day the city gives for the report, which is
  // later than the date to correct, or by the city's own word in the status. Not overdue, unless the city has found otherwise since.
  const reportedInTime = daysLeft < 0 && (Boolean(st.in_time) || (Boolean(st.reportDate) && st.reportDate <= (certifyBy ?? due.date)))
    && !["still-there", "reopened"].includes(st.city_found);
  let when;
  if (daysLeft > 0) when = `correct by ${shortDate(due.date, today)} · ${plural(daysLeft, "day")} left`;
  else if (daysLeft === 0) when = `correct by ${shortDate(due.date, today)} · due today`;
  else if (reportedInTime) when = `was due ${shortDate(due.date, today)} · the owner reported it corrected${st.reportDate ? ` on ${shortDate(st.reportDate, today)}` : ""}`;
  else when = `overdue ${plural(-daysLeft, "day")} · was due ${shortDate(due.date, today)}`;
  let reason = null;
  if (work.verdict === "order") reason = orderSaid(v.novdescription, v.apartment);
  else if (order) {
    reason = `Another record of this ${order.whole ? "building" : placeOf(v.apartment).apartment ? "apartment" : "place"} is about an order to vacate (violation ${order.id}). `
      + "No visit is planned here; whether the order still stands is on the city's page.";
  } else if (st.city_found ? st.city_found === "corrected" : st.reported) {
    reason = reportSaid(st, { status: v.currentstatus, statusDate: v.currentstatusdate, certified: v.certifieddate, issued: v.novissueddate, certifyBy }, today);
  } else if (work.verdict === "specialist") reason = `${work.label}: needs a different kind of specialist; no visit is planned here.`;
  else if (work.verdict !== "assign") reason = work.reason ?? `${work.notRepair ? "Not a repair job" : "Not in the repair list"}; no visit is planned here.`;
  else if (unnamedApartment) reason = UNNAMED_APARTMENT;
  return {
    id: v.violationid, class: v.class, classWord: CLASS_WORDS[v.class] || "", apartment: v.apartment, unnamedApartment, story: v.story,
    text: v.novdescription, issued: v.novissueddate,
    correctBy: due.date, correctByWas: due.was, daysLeft, overdue: daysLeft < 0 && !reportedInTime, reportedInTime, when,
    movedNote: due.was ? `correct-by date moved from ${shortDate(due.was, today)}` : null,
    status: v.currentstatus, statusDate: v.currentstatusdate, certified: v.certifieddate, reported: st.reported, beforeNotice: st.beforeNotice,
    certifyBy,
    work, plan: { offered: reason === null, reason, target: daysLeft < 0 ? "earliest visit" : "visit by the correct-by date" },
  };
}

// The places a record with no apartment can be of, the halls first: the city ends its text with the place ("… AT DOOR
// LEADING TO BASEMENT AT PUBLIC HALL, 1st STORY"), and what it names before that is the door, the leak or the way there.
const COMMON_PLACES = [
  ["Public hall stairs", /\bPUB(LIC)? HALL(WAY)?S? STAIR/], ["Public hall", /\bPUB(LIC)? HALL/], ["Building entrance", /\bB(UILDING|LDG)( FRONT)? ENTRANCE/],
  ["Cellar", /\bCELL[AE]R/], ["Basement", /\bBASEMENT|\bBSMT\b/], ["Boiler room", /\bBOILER ROOM/], ["Roof", /\bROOF/], ["Fire escape", /\bFIRE ESCAPE/], ["Yard", /\b(COURT)?YARD/],
];

// Where a violation is, as the page heads it: "Apartment 4B", "2nd floor" by the record's apartment field; without one,
// "Public hall, 3rd story" by the city's text and the record's story, or "Common parts". "" when the text puts
// the work in an apartment that the record does not name: that is neither.
export function placeLabel(v) {
  if (!wholeBuilding(v.apartment)) return placeOf(v.apartment).label;
  if (v.unnamedApartment) return "";
  const text = plainText(v.text);
  const place = COMMON_PLACES.find(([, re]) => re.test(text))?.[0] ?? "Common parts";
  const story = Number(v.story);
  return story >= 1 && !["Cellar", "Basement"].includes(place) ? `${place}, ${nth(story)} story` : place;
}

// An apartment in any spelling, the city's own included, which has room for six letters: "6C", "6-c", "Apt. #6C" and
// "APT6C" are 6C; "2nd Floor", "Fl 2", "2NDFLO" and "2FL" are 2FL; "Bsmt" and "BASEME" BASEMENT; "Penthouse 3" PH3.
const FLOOR_FIRST = new RegExp(`^(?:(\\d{1,2})(?:ST|ND|RD|TH)?FL(?:OO?R?|R)?|(${Object.keys(ORDINALS).join("|")})(?:F(?:L.*)?)?)$`);
function unit(text) {
  const name = String(text ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^(?:APARTMENT|APT|UNIT|SUITE)(?=.)/, "");
  const [, number, word] = name.match(FLOOR_FIRST) ?? name.match(/^FL(?:OOR|R)?(\d{1,2})$/) ?? [];
  if (number || word) return `${Number(number ?? ORDINALS[word])}FL`;
  if (/^(?:BASE(?:M|ME|MENT)?|BSMN?T)$/.test(name)) return "BASEMENT";
  return name.replace(/^PENTHOUSE/, "PH").replace(/^(GROUND|TOP)F.*$/, "$1");
}

// Whether that names a floor, the basement or the rear, and not an apartment by its number or letter.
export const namesFloor = (apartment) => /^(?:\d+FL|BASEMENT|GROUND|TOP|REAR)$/.test(unit(apartment));

// Whether a violation is of this apartment or place; a private house by the page's words for it, too.
export function inApartment(apartment) {
  const asked = unit(apartment);
  return (v) => asked !== "" && !wholeBuilding(v.apartment) && [v.apartment, placeOf(v.apartment).label].some((name) => unit(name) === asked);
}

// The place typed with an address, in words, when no violation of the list names it: "apartment 2C", "the 4th floor"; else
// null. A floor is named by a record's story or by the city's text, too: the apartment on it often has a number of its own.
const FLOOR_WORDS = { BASEMENT: ["the basement", /\bBASEMENT|\bBSMT\b/], GROUND: ["the ground floor", /\bGROUND\b/], TOP: ["the top floor", /\bTOP\b/], REAR: ["the rear", /\bREAR\b/] };
export function unnamedPlace(violations, apartment) {
  if (!apartment || violations.some(inApartment(apartment))) return null;
  if (!namesFloor(apartment)) return `apartment ${apartment}`;
  const floor = parseInt(unit(apartment), 10);
  const [words, written] = floor ? [`the ${nth(floor)} floor`, new RegExp(`\\b${nth(floor).toUpperCase()} (STY|STORY|FLOOR)\\b`)] : FLOOR_WORDS[unit(apartment)];
  return violations.some((v) => Number(v.story) === floor || written.test(plainText(v.text))) ? null : words;
}

// The apartments that violations are of, each once, by floor and letter: { key, label }, the key for inApartment.
export function apartmentsOf(violations) {
  const all = new Map();
  for (const { apartment } of violations) {
    const key = unit(apartment);
    if (wholeBuilding(apartment) || apartment === NUMBER_HIDDEN || all.has(key)) continue;
    all.set(key, /^\d+FL$/.test(key) ? `${nth(parseInt(key, 10))} floor` : { BASEMENT: "Basement", GROUND: "Ground floor" }[key] ?? placeOf(apartment).label);
  }
  return [...all].map(([key, label]) => ({ key, label })).sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true }));
}

// A building as this site's example has it: a real order in somebody's home, so no apartment in it has its number, neither in the city's
// field nor in the city's text, which mostly ends with it ("… LOCATED AT APT 4D, 2nd STORY, 1st APARTMENT FROM NORTH AT EAST"). A floor,
// a basement and a private house stay as they are, and so does all that the contractors get of an order (orderOf in repair.js).
const HERE = "APT (number hidden)";
const called = (name) => new RegExp(`\\b(?:APARTMENT|APT|UNIT)S?\\b[ .#]*(?:NO\\b[ .]*)?(?:${name})\\b`, "gi");
const ANY_NUMBER = "[A-Z]{0,2}\\d[A-Z0-9-]*|[A-Z]";
export function withoutNumber(v) {
  const { apartment } = placeOf(v.apartment);
  if (!apartment) return v.unnamedApartment ? { ...v, text: v.text.replace(called(ANY_NUMBER), HERE) } : v;
  const name = [...apartment.replace(/[^A-Za-z0-9]/g, "")].join("[ -]?");
  const text = v.text.replace(/\bLOCATED AT\b[^]*$/i, `LOCATED AT ${HERE}`).replace(called(`${name}|${ANY_NUMBER}`), HERE);
  // "4D" by itself, too; a number or letters alone, and "1ST", are in the text for other things.
  const alone = /\d/.test(apartment) && /[A-Z]/i.test(apartment) && !/^\d+(?:ST|ND|RD|TH)$/i.test(apartment);
  return { ...v, apartment: NUMBER_HIDDEN, text: alone ? text.replace(new RegExp(`(?:\\b(?:AT|TO|OF|IN|ON|FROM|FOR|BY|NEAR) )?\\b${name}\\b`, "gi"), "").replace(/ {2,}/g, " ") : text };
}
export const withoutNumbers = (building) => ({ ...building, violations: building.violations.map(withoutNumber) });

// The order of a building's list: the violations a visit can be planned for, then the rest; in each
// the deadlines ahead, the nearest first, then those past, the latest first. The violations of
// the visitor's own apartment, when there is one, stand before all others, in the same order.
export function listOrder(violations, apartment = "") {
  const own = inApartment(apartment);
  const group = (v) => (own(v) ? 0 : 4) + (v.plan.offered ? 0 : 2) + (v.daysLeft < 0 ? 1 : 0);
  return [...violations].sort((a, b) => group(a) - group(b) || (a.daysLeft < 0 ? b.daysLeft - a.daysLeft : a.daysLeft - b.daysLeft));
}

// The city's pages that the lines under a violation link.
export const CITY_PAGES = {
  glossary: "https://www.nyc.gov/assets/hpd/downloads/pdfs/services/hpdonline-violation-statuses-glossary.pdf",
  civ14: "https://www.nyc.gov/assets/hpd/downloads/pdfs/services/certification-of-corrections-cy25.pdf",
  complaint: "https://portal.311.nyc.gov/article/?kanumber=KA-01074",
  penalties: "https://www.nyc.gov/site/hpd/services-and-information/penalties-and-fees.page",
  orders: "https://www.nyc.gov/site/hpd/services-and-information/orders.page",
  offices: "https://www.nyc.gov/site/hpd/contact/borough-service-centers.page",
};

// The lines the page shows with a violation (a result of describeViolation), each
// { text, links: { words of the text: address } }:
//   record    its number and dates, as the city's page has them
//   penalty   what a missed date can cost (penaltyLine), or null
//   lines     what the record says of the owner's report, of the city's own check and of an order
//             to vacate, and what follows from it
//   means     what the city means by the status
//   noReport  whether the record shows a report of the owner's, when it does not or the copy cannot say
//   reading   the kind of work, which is Mendby's reading and not the city's
export function violationWords(v, { today, dicts, officialUrl }) {
  const st = statusOf(v.status, dicts, v.certified, v.issued);
  const date = (d) => shortDate(d, today);
  const lines = [];
  const add = (text, links = {}) => lines.push({ text, links });
  if (v.work.verdict === "order") {
    add(v.plan.reason, { "the building's official page": officialUrl });
    add("Only HPD lifts such an order, after the owner corrects its conditions and asks for a dismissal inspection.", { "Only HPD lifts such an order": CITY_PAGES.orders });
    add("Living there? HPD Emergency Housing Services: 212-863-7660.");
  } else {
    const said = reportSaid(st, v, today);
    if (said) add(said, { "The city's page": officialUrl });
    if (st.not_accepted) add("Not fixed? The tenant can make a new complaint to 311.", { 311: CITY_PAGES.complaint });
    else if (st.reported && !st.city_found) {
      add("Not fixed? The tenant can challenge the owner's report by phone, e-mail or mail, as HPD's letter to the tenant (form CIV-14) says, or make a new complaint to 311.",
        { "form CIV-14": CITY_PAGES.civ14, 311: CITY_PAGES.complaint });
    }
    // By the text, not by the kind of work: an order to clean off mold is about mold, too.
    const about = (type) => dicts.rules.find((r) => r.type === type).any.some((re) => re.test(plainText(v.text)));
    if (st.closes_after_70_days && st.reportDate && !about("lead") && !about("mold")) {
      add(`Unless the city inspects again, it closes the violation on the owner's word 70 days after that report: on or after ${date(addDays(st.reportDate, 70))}.`, { "70 days": CITY_PAGES.penalties });
    }
    if (st.owner_reported === "unclear" && v.certified) {
      add(`The city's record has a certification date, ${date(v.certified)}, next to this status. What the date means here the city's definitions do not say: see the city's page.`, { "see the city's page": officialUrl });
    }
    if (v.overdue && st.reported === false && st.city_found !== "corrected" && v.certifyBy >= today) {
      add(`The date to correct has passed. The owner can still report the correction to the city until ${date(v.certifyBy)}.`);
    }
  }
  const glossary = { glossary: CITY_PAGES.glossary, "form CIV-14": CITY_PAGES.civ14 };
  const byDate = st.owner_reported !== "yes";
  return {
    record: [`Violation ${v.id}`, v.issued && `issued ${date(v.issued)}`, v.statusDate && `status since ${date(v.statusDate)}`].filter(Boolean).join(" · "),
    penalty: penaltyLine(v, st),
    lines,
    means: !st.known ? null : { links: glossary, text: st.definition ? `What the city means by this status: “${st.definition}” (HPD, Violation Status glossary)`
      : st.without_definition ?? "The city's glossary gives no definition of this status." },
    noReport: byDate && v.certified === "" ? { text: "The city's record shows no report from the owner that this is corrected.", links: {} }
      : byDate && v.certified === undefined ? { text: "This copy does not say whether the owner has reported a correction: see the city's page.", links: { "see the city's page": officialUrl } } : null,
    reading: v.work.licence_register ? `For this work a contractor needs a ${v.work.licence_register} (Mendby's reading of the city's text).` : null,
  };
}

// What the people of a violation (a result of describeViolation) send on, as plain text. address: the building's label.
//   messageToLandlord  the tenant's: the violation, the city's order and date, and what is asked, by what the city's
//                      record says of the owner's report
//   jobForContractor   the owner's, of a violation of general repair, which needs the DCWP license
const orderWords = (v, { address, today }) => {
  const place = placeLabel(v);
  return { where: `${address}${place ? `, ${place[0].toLowerCase()}${place.slice(1)}` : ""}`, which: `violation ${v.id}, class ${v.class} (${v.classWord})`,
    order: `The city's order: “${v.text.trim().replace(/\.$/, "")}”. The city's date to correct it is ${shortDate(v.correctBy, today)}.` };
};

export function messageToLandlord(v, { address, today, dicts }) {
  const { where, which, order } = orderWords(v, { address, today });
  const st = statusOf(v.status, dicts, v.certified, v.issued);
  const claimed = st.reported && !["still-there", "reopened"].includes(st.city_found);
  const ask = `please tell me when ${v.work.type ? "the repair visit will be" : "it will be corrected"}.`;
  return [`New York City has an open housing violation at ${where}: ${which}.`, order,
    ...(v.work.verdict === "order" ? [] : [
      ...(claimed ? [`The city's record says the owner reported it corrected${st.reportDate ? ` on ${shortDate(st.reportDate, today)}` : ""}.`] : []),
      claimed || st.city_found === "corrected" ? `If it is not corrected, ${ask}` : ask[0].toUpperCase() + ask.slice(1)])].join(" ");
}

export function jobForContractor(v, { address, today }) {
  const { where, which, order } = orderWords(v, { address, today });
  return [`A repair job at ${where}: New York City housing ${which}.`, order,
    ...(v.certifyBy ? [`The last day to report the correction to the city is ${shortDate(v.certifyBy, today)}.`] : []),
    "A home improvement contractor license (DCWP) is needed."].join(" ");
}

// What a missed date can cost: the rows of the city's table for violations issued since Dec 8, 2023. from: the amounts on the
// card of a violation, from the least to the most where the row has more than one; all: those of the board and the chat, where
// they say more. The three rows after C are of class C, with amounts of their own.
const PENALTIES_SINCE = "2023-12-08";
const PENALTIES = {
  A: { from: "$50–$150 plus $25 a day" },
  B: { from: "$75–$500 plus $25–$125 a day" },
  // By the size of the building, which the copy does not have.
  C: { from: "$150–$1,200 plus $50–$1,200 a day",
    all: "from $150–$750 plus $50–$150 a day in a building of five homes or fewer, to $150–$1,200 plus $150–$1,200 a day in a larger one; "
      + "lead paint, heat and self-closing doors have their own amounts" },
  door: { from: "$250–$500 plus $250 a day", all: "$250–$500 plus $250 a day for a self-closing door" },
  lead: { from: "$250 a day, up to $10,000" },
  // $350–$1,250 a day, and $500–$1,500 a day for subsequent violations.
  heat: { from: "$350–$1,500 a day" },
};
const COURT = "Housing Court may set a civil penalty";

// The row of a violation (a result of describeViolation), or null where the table has none that is surely its own: an order to
// vacate, the records and notices about lead paint, a registration, a violation issued before the amounts of today. The
// city's days to correct tell the rows of class C apart in the same way: 14 for a self-closing door, none for heat and hot water.
function penaltyRow(v) {
  if (v.work.verdict === "order" || !(v.issued >= PENALTIES_SINCE)) return null;
  const text = plainText(v.text);
  if (/\bREGISTRATION STATEMENT\b/.test(text)) return null;
  if (v.work.type === "lead" || /\b27-2056\b/.test(text)) return v.class === "C" && /27-2056\.6\b/.test(text) ? "lead" : null;
  // By the text, not by the kind of work: such a door may be the one of a boiler room. Rubbish in its way is not about the door.
  if (v.class === "C" && v.work.type && /\bSELF[- ]?CLOSING\b/.test(text)) return "door";
  if (v.class === "C" && /27-20(28|29|31)\b/.test(text)) return "heat";
  return ["A", "B", "C"].includes(v.class) ? v.class : null;
}

// On the board and in the chat. of: a class, or a violation, whose own row counts.
export function missedDateCost(of) {
  const [letter, row] = typeof of === "string" ? [of, of] : [of.class, penaltyRow(of) ?? of.class];
  return { text: `If a violation is not corrected and reported in time, ${COURT}. For class ${letter}: ${PENALTIES[row].all ?? PENALTIES[row].from}. `
    + "(HPD, Penalties and Fees, read on Dec 27, 2026)", links: { "Penalties and Fees": CITY_PAGES.penalties } };
}

// On the card of a violation, in the same words, short. None where the owner has reported the correction and the city has not
// found otherwise, nor where the copy cannot say whether there is a report. Past the date it says by how many days, and not
// that a penalty is due: a court sets it.
function penaltyLine(v, st) {
  const row = penaltyRow(v);
  const open = st.city_found ? st.city_found !== "corrected" : st.reported === false;
  if (!row || !open) return null;
  return { text: `${v.daysLeft < 0 ? `${plural(-v.daysLeft, "day")} late. ` : "If late, "}${COURT}: ${PENALTIES[row].from}`, links: { "civil penalty": CITY_PAGES.penalties } };
}

// ---- licenses ----

// Valid on the given day: status Active or Ready for Renewal, and not expiring before that day. The page that asks (license.html) has no visit.
export function licenseOnDay(lic, day) {
  if (!VALID_LICENSE_STATUSES.includes(lic.status)) return { valid: false, reason: `status ${lic.status}` };
  if (!lic.expires) return { valid: false, reason: "no expiry date in the register" };
  if (lic.expires < day) return { valid: false, reason: `expires ${shortDate(lic.expires)}, before that day` };
  return { valid: true, reason: `status ${lic.status}, expires ${shortDate(lic.expires)}` };
}

// ---- the copy ----

const NEAREST = 12; // how many neighbours of an address are looked at for an order that a visit can be planned for (nearby)

export class NycCopy {
  // copyBase: where the copy files are; dictBase: where the site's data/ files are.
  constructor({ copyBase = "copy/", dictBase = "data/", fetchJson, now = () => new Date() }) {
    this.copyBase = copyBase.replace(/\/?$/, "/");
    this.dictBase = dictBase.replace(/\/?$/, "/");
    this.fetchJson = fetchJson;
    this.now = now;
    this.requests = 0;      // requests for copy files
    this.bytes = 0;
    this.files = new Map();
  }

  async get(name) {
    const r = await this.fetchJson(this.copyBase + name);
    this.requests += 1;
    this.bytes += r.bytes;
    return r.data;
  }

  // On page open: meta.json for the source line and the examples, and the three dictionaries.
  async open() {
    const dict = (name) => this.fetchJson(this.dictBase + name).then((r) => r.data);
    const [meta, statusMap, workTypes, streetAliases] = await Promise.all([
      this.get("meta.json"), dict("status-map.json"), dict("work-types.json"), dict("street-aliases.json")]);
    this.meta = meta;
    this.dicts = compileDictionaries({ statusMap, workTypes, streetAliases });
    return this;
  }

  today() { return nyToday(this.now()); }
  source() { return sourceLine(this.meta, this.today()); }
  async examples() {
    const today = this.today();
    return pickVisits(this.meta.example_visits ?? await this.visitsInExamples(), today);
  }

  // One candidate for each kind of example, for a copy whose meta.json names none: found in the busiest
  // buildings it lists, the one with the shortest list first, each in another borough. Reads their files.
  async visitsInExamples() {
    const buildings = [...this.meta.examples].sort((a, b) => a.violations - b.violations);
    const found = {};
    for (const [kind, { is, left }] of Object.entries(EXAMPLES)) {
      if (kind === "door" && found.cabinet) continue;
      for (const e of buildings.filter((x) => !Object.values(found).some(([f]) => f.boro === x.boro))) {
        const { violations } = await this.building({ id: String(e.buildingid), file: e.file });
        const v = violations.filter((x) => x.plan.offered && is(x) && left(x.daysLeft)).at(-1);
        if (!v) continue;
        found[kind] = [{ ...e, violationid: v.id, correct_by: v.correctBy }];
        break;
      }
    }
    return found;
  }

  async loadBuildings() {
    if (this.list) return;
    const b = await this.get("buildings.json");
    this.streetNames = b.streets;
    this.fileNames = b.files;
    this.zips = new Set(b.files.map((f) => f.split("-")[1]));
    const norms = b.streets.map(normStreet), keys = norms.map(streetKey);
    this.streetWords = norms.map((s) => s.split(" "));
    this.streetKeys = new Set([...keys, ...this.dicts.aliases.keys()]);
    this.list = b.rows.map((r) => ({ id: String(r[0]), street: r[1], file: r[2], violations: r[3],
      hn: r[4], lo: r[5] || r[4], hi: r[6] || r[4] }));
    this.byStreet = new Map();
    for (const x of this.list) {
      const k = keys[x.street];
      if (!this.byStreet.has(k)) this.byStreet.set(k, []);
      this.byStreet.get(k).push(x);
    }
  }

  boroOf(x) { return this.fileNames[x.file].split("-")[0]; }

  label(x) {
    const [boro, zip] = this.fileNames[x.file].split("-");
    const num = x.lo !== x.hi ? `${x.hn} (${x.lo}–${x.hi})` : x.hn;
    return `${num} ${this.streetNames[x.street]}, ${BORO_NAMES[boro] || ""} ${zip === "nozip" ? "" : zip}`.trim();
  }

  // Whether the copy has a street of this name, or one whose name begins so.
  knowsStreet(street) {
    const key = streetKey(street);
    return this.streetKeys.has(key) || [...this.streetKeys].some((k) => k.startsWith(key));
  }

  // Typed text read by the copy's own ZIP codes and streets: an apartment written right after the street with
  // no word before it ("206 East 118 Street 4B") is one when the copy has the street without it and not with it.
  read(text) {
    const typed = parseAddress(text, this.zips), a = this.besideArea(typed) ?? typed;
    if (this.knowsStreet(a.street)) return a;
    // A house behind another one or in front of it has that in its number: "187 REAR" on Hester Street.
    const [, side, street] = a.street.match(/^(REAR|FRONT) (.+)$/) ?? [];
    const readings = a.number && side ? [a, { ...a, number: `${a.number} ${side}`, street: normStreet(street) }] : [a];
    for (const r of readings) {
      const known = this.onStreet(r);
      if (known) return known;
    }
    return a;
  }

  // "East 179 Street South Bronx": the side is the area's, and not the street's, when the copy has East 179 Street in that borough
  // and no East 179 Street South. The address without it, sided being the street as typed; else null.
  besideArea(a) {
    const inBoro = (name) => (this.byStreet.get(streetKey(name)) ?? []).some((x) => this.boroOf(x) === a.boro)
      || (this.dicts.aliases.get(streetKey(name)) ?? []).some((al) => al.borough === a.boro);
    if (!a.area || inBoro(a.street)) return null;
    const known = this.onStreet({ ...a, street: a.street.slice(0, a.street.lastIndexOf(" ")) });
    return known && inBoro(known.street) ? { ...known, sided: a.street } : null;
  }

  // The address when its street is one of the copy, with an apartment that stands right after it told apart; else null.
  onStreet(a) {
    const has = (name) => this.streetKeys.has(streetKey(name));
    if (has(a.street)) return a;
    const words = a.street.split(" ");
    for (const n of [1, 2]) {
      const before = words.slice(0, -n).join(" "), apartment = words.slice(-n).join(" ");
      if (BARE_APARTMENT.test(apartment) && has(before)) return { ...a, street: before, apartment: a.apartment ?? apartment };
    }
    return null;
  }

  // The address without the neighborhood written after its street with no comma, up to three words of it, when the rest is
  // a street of the copy; else null.
  withoutPlace(a) {
    const words = a.street.split(" ");
    for (let n = 1; n <= 3 && n < words.length; n++) {
      const known = this.onStreet({ ...a, street: words.slice(0, -n).join(" ") });
      if (!known) continue;
      // Of "East New York" the last two words have been read as the city.
      if (a.boroSoft && n === 1 && words.at(-1) === "EAST") return { ...known, boro: "3", boroSoft: false };
      return namesPlaceAfter(known.street.split(" "), words.slice(-n)) ? known : null;
    }
    return null;
  }

  // Buildings of the copy that match the typed text, best first. fit: 2 same number, 1 inside
  // the range, 0 only the start of a number (a suggestion while typing).
  suggest(text, limit = 8) {
    return this.matching(this.read(text), limit);
  }

  // The same for an address already read.
  matching(a, limit = 8) {
    if (!a.street) return [];
    const key = streetKey(a.street);
    const pool = new Set(this.byStreet.get(key) || []);
    const fromAlias = (al) => (this.byStreet.get(al.key) || []).filter((x) => this.boroOf(x) === al.borough);
    for (const al of this.dicts.aliases.get(key) || []) for (const x of fromAlias(al)) pool.add(x);
    const wholeStreet = pool.size > 0;
    if (!wholeStreet) {
      for (const [k, v] of this.byStreet) if (k.startsWith(key)) for (const x of v) pool.add(x);
      for (const [k, list] of this.dicts.aliases) {
        if (k.startsWith(key)) for (const al of list) for (const x of fromAlias(al)) pool.add(x);
      }
    }
    const score = (useBoro) => {
      const out = [];
      for (const x of pool) {
        const [boro, zip] = this.fileNames[x.file].split("-");
        if ((useBoro && a.boro && boro !== a.boro) || (a.zip && zip !== a.zip)) continue;
        let fit = 0;
        if (a.number) {
          fit = numberFits(a.number, x.hn, x.lo, x.hi);
          if (!fit && !String(x.hn).startsWith(a.number)) continue;
        }
        out.push({ x, fit, score: fit * 10 + (wholeStreet ? 5 : 0) });
      }
      return out;
    };
    let scored = score(true);
    if (a.boroSoft && !scored.some((p) => p.fit > 0)) scored = score(false);   // "New York" for another borough
    scored.sort((p, q) => q.score - p.score || q.x.violations - p.x.violations);
    return scored.slice(0, limit).map((p) => ({ ...p.x, fit: p.fit, label: this.label(p.x) }));
  }

  // The borough that a typed address names, or its ZIP code does; undefined when neither says.
  typedBoro(a) {
    return (!a.boroSoft && a.boro) || this.fileNames.map((name) => name.split("-")).find(([, zip]) => zip === a.zip)?.[0];
  }

  // The street of the copy that a typed one, not in it, is but for a slip or a shortened word (likeness): { name, address },
  // the address being the typed one with that street. null when there is none, or more than one, in the typed borough or the
  // ZIP code's. a: a typed address, read.
  streetMeant(a) {
    const boro = this.typedBoro(a);
    const streets = [...this.byStreet.values()].map((list) => [this.streetNames[list[0].street], this.streetWords[list[0].street], list]);
    for (const [key, to] of this.dicts.aliases) {
      const name = this.dicts.aliasNames.get(key);
      streets.push([name, normStreet(name).split(" "), to.flatMap((al) => (this.byStreet.get(al.key) ?? []).filter((x) => this.boroOf(x) === al.borough))]);
    }
    // An apartment may stand right after the street, as in read(); a number written together with the word before it ("E109TH") is parted.
    const words = a.street.split(" ");
    const readings = [0, 1, 2].filter((n) => n === 0 || (n < words.length && BARE_APARTMENT.test(words.slice(-n).join(" ")))).map((n) => ({
      typed: normStreet(words.slice(0, words.length - n).join(" ").replace(/([A-Z])(?=\d)/g, "$1 ")).split(" "), apartment: a.apartment ?? (n ? words.slice(-n).join(" ") : null) }));
    const found = new Map();
    for (const [name, street, list] of streets) {
      // The kind of street may be left out, where a name is left; not its side: Riverside Drive is not Riverside Drive West.
      const kind = street.at(-1), before = street.slice(0, -1);
      const said = KIND_WORDS.has(kind) && !SIDES.has(kind) && before.some((w) => /^[A-Z]{2}/.test(w) && !KIND_WORDS.has(w)) ? [street, before] : [street];
      for (const { typed, apartment } of readings) {
        const like = Math.max(...said.map((s) => likeness(typed, s)));
        if (!like) continue;
        const here = list.filter((x) => !boro || this.boroOf(x) === boro);
        const there = here.some((x) => (!a.zip || this.fileNames[x.file].split("-")[1] === a.zip) && numberFits(a.number, x.hn, x.lo, x.hi));
        // Once for a street, also when another name leads to it.
        const id = [...new Set(here.map((x) => x.street))].join();
        if (id && (there || like === 2) && !found.has(id)) found.set(id, { name, apartment });
      }
    }
    if (found.size !== 1) return null;
    const [{ name, apartment }] = found.values();
    const unit = apartment && (namesFloor(apartment) || /^(?:PH|PENTHOUSE)/.test(apartment) ? ` ${apartment}` : ` Apt ${apartment}`);
    const place = [a.boroSoft ? "New York" : BORO_NAMES[a.boro], a.zip].filter(Boolean).join(" ");
    return { name, address: `${a.number} ${name}${unit ?? ""}${place && `, ${place}`}` };
  }

  // The buildings of Queens at an address whose house number was typed without its hyphen: { hits, note }, the note for the
  // visitor; null when there are none. With no borough typed, not where the number may as well be of another one's street
  // of that name: the copy has that street there with numbers as high.
  hyphened(a) {
    const number = withHyphen(a.number), queens = { ...a, number, boro: "4", boroSoft: false };
    if (!number || (a.boro && a.boro !== "4" && !a.boroSoft)) return null;
    const hits = this.matching(queens).filter((h) => h.fit > 0);
    if (!hits.length) return null;
    const elsewhere = (this.byStreet.get(streetKey(a.street)) ?? []).filter((x) => this.boroOf(x) !== "4" && parseNumber(x.hi)?.[0] >= Number(a.number));
    if (!a.zip && a.boro !== "4" && elsewhere.length) return null;
    return { hits, note: `Showing ${number} ${this.streetNames[hits[0].street]}, Queens: house numbers in Queens are written with a hyphen.` };
  }

  // The answer to a typed address: found, with the apartment when the text names one and a note when the building was
  // found by another writing of its number, or one of four different "not found" answers; with a street that is not in the
  // copy, the one it may be (street: streetMeant).
  async find(text) {
    await this.loadBuildings();                            // its ZIP codes count as the city's
    let a = this.read(text);
    if (a.outside) return { kind: "outside", address: a, why: a.outside };
    if (!a.number || !a.street) return { kind: "unparsed", address: a };
    let hits = this.matching(a).filter((h) => h.fit > 0), note = null;
    if (!hits.length && !this.knowsStreet(a.street)) {
      const street = this.streetMeant(a), known = street ? null : this.withoutPlace(a);
      if (!known) return { kind: "no-street", address: a, street };
      a = known;
      hits = this.matching(a).filter((h) => h.fit > 0);
    }
    if (!hits.length) ({ hits, note } = this.hyphened(a) ?? { hits, note });
    if (!hits.length) return { kind: "none", address: a };
    // Another street of the city may have that name, which the copy does not have: the visitor is told how the address was read.
    if (a.sided) note ??= `Showing ${a.number} ${this.streetNames[hits[0].street]}, ${BORO_NAMES[a.boro]}: this copy has no ${a.sided} there, so “${a.area}” is read as the area.`;
    return { kind: "found", hits, note, apartment: a.apartment, building: await this.building(hits[0]) };
  }

  // What the city's address service says of a typed address (answers: askCity in city-address.js). null when none of its
  // answers is that address; else { at, hits }: the address as the service has it, and the copy's buildings with its
  // number of the building, the one with the most violations first, or none.
  async atCity(text, answers) {
    await this.loadBuildings();
    const a = this.read(text), boro = this.typedBoro(a);
    const typed = (x) => sameAddress(a, x) || Boolean(a.sided && sameAddress({ ...a, street: a.sided }, x));
    const same = answers.map((x) => ({ ...x, boro: BOROS[x.boro.toUpperCase()] })).filter((x) => typed(x) && x.boro && (!boro || x.boro === boro))
      .sort((x, y) => (y.zip === a.zip) - (x.zip === a.zip));
    if (!same.length) return null;
    const at = ({ number, street, boro: b, zip }) => `${(b === "4" && withHyphen(number)) || number} ${street}, ${BORO_NAMES[b]} ${zip}`.trim();
    for (const x of same) {
      const hits = await this.byBin(x);
      if (hits.length) return { at: at(x), hits };
    }
    return { at: at(same[0]), hits: [] };
  }

  // The city's number of a building is in the files of the violations, which are by borough and ZIP code. Some buildings of
  // the copy have none, or one of zeros: they are found by the same house number on the same street.
  async byBin({ bin, boro, zip, number, street }) {
    const ids = new Set();
    for (const f of /^[1-5](?!0{6})\d{6}$/.test(bin) ? await Promise.all(this.fileNames.filter((name) => `${name}-`.startsWith(`${boro}-${zip}-`)).map((name) => this.file(name))) : []) {
      const i = f.building_fields.indexOf("bin");
      for (const [id, b] of Object.entries(f.buildings)) if (b.address[i] === bin) ids.add(id);
    }
    const hits = this.list.filter((x) => ids.has(x.id)).sort((x, y) => y.violations - x.violations).map((x) => ({ ...x, fit: 2, label: this.label(x) }));
    return hits.length ? hits : this.matching({ number, street: normStreet(street), boro, zip: null }).filter((h) => h.fit === 2);
  }

  // The way on from an address at which no visit can be planned: the nearest building on its street, by the house number, with a violation that one
  // can be planned for. a: the address as find has read it, or the { number, street, boro } of a building of the copy, whose id is except.
  // { building, violation }, or null when none of the nearest ones has any. The files are by ZIP code: neighbours are in one or two of them.
  async nearby(a, except = null) {
    const from = parseNumber(a.number), key = streetKey(a.street), boro = this.typedBoro(a);
    const pool = new Set([...(this.byStreet.get(key) ?? []), ...(this.dicts.aliases.get(key) ?? []).flatMap((al) => (this.byStreet.get(al.key) ?? []).filter((x) => this.boroOf(x) === al.borough))]);
    const far = new Map();
    for (const x of pool) {
      const at = parseNumber(x.hn);
      if (x.id !== except && from && at?.length === from.length && (!boro || this.boroOf(x) === boro)) far.set(x, at.reduce((sum, n, i) => sum * 1000 + Math.abs(n - from[i]), 0));
    }
    for (const [x] of [...far].sort((p, q) => p[1] - q[1]).slice(0, NEAREST)) {
      const building = await this.building(x);
      const violation = building && listOrder(building.violations).find((v) => v.plan.offered);
      if (violation) return { building, violation };
    }
    return null;
  }

  async file(name) {
    if (!this.files.has(name)) this.files.set(name, await this.get(`violations/${name}.json`));
    return this.files.get(name);
  }

  // One building: a hit from suggest(), or an example from examples() (its file is known, so
  // the list of buildings is not needed).
  async building(x) {
    const f = await this.file(typeof x.file === "string" ? x.file : this.fileNames[x.file]);
    const b = f.buildings[x.id];
    if (!b) return null;
    const address = Object.fromEntries(f.building_fields.map((k, i) => [k, b.address[i]]));
    const range = address.lowhousenumber && address.lowhousenumber !== address.highhousenumber
      ? ` (${address.lowhousenumber}–${address.highhousenumber})` : "";
    return {
      id: x.id, address, officialUrl: officialBuildingUrl(x.id),
      label: `${address.housenumber}${range} ${address.streetname}, ${BORO_NAMES[address.boroid] || ""} ${address.zip || ""}`.trim(),
      ...this.described(b.violations.map((v) => Object.fromEntries(f.violation_fields.map((k, i) => [k, v[i]]))), this.today()),
    };
  }

  // The rows of one building as the page shows them on a day, and their counts. No visit is
  // planned in a place that another row says is about an order to vacate; an order for the
  // whole building is about every place in it.
  described(rows, today) {
    // An apartment with no number is nobody's but its own row's.
    const at = (v) => (wholeBuilding(v.apartment) ? "" : v.apartment === NUMBER_HIDDEN ? v : String(v.apartment).trim().toUpperCase());
    const alone = rows.map((v) => describeViolation(v, today, this.dicts));
    const orders = alone.filter((v) => v.work.verdict === "order");
    const violations = alone.map((v, i) => {
      const o = orders.find((x) => ["", at(v)].includes(at(x)));
      return o && v.work.verdict !== "order" ? describeViolation(rows[i], today, this.dicts, { id: o.id, whole: at(o) === "" }) : v;
    });
    const count = (test) => violations.filter(test).length;
    return { violations, counts: { total: violations.length, planable: count((v) => v.plan.offered), overdue: count((v) => v.overdue), ownerReported: count((v) => v.reported) } };
  }

  // A building recorded earlier (data/example-run.json), described again by today's rules for the
  // day it was recorded on: what the page says of its rows does not depend on when that was.
  describedAgain(building, today) {
    return { ...building, ...this.described(building.violations.map((v) => ({
      violationid: v.id, class: v.class, apartment: v.apartment, story: v.story, novdescription: v.text, novissueddate: v.issued,
      originalcorrectbydate: v.correctByWas ?? v.correctBy, newcorrectbydate: v.correctByWas ? v.correctBy : "",
      newcertifybydate: v.certifyBy, currentstatus: v.status, currentstatusdate: v.statusDate, certifieddate: v.certified })), today) };
  }

  // The lines shown with a violation of a building, for the day it was described for.
  words(violation, building, today = this.today()) {
    return violationWords(violation, { today, dicts: this.dicts, officialUrl: building.officialUrl });
  }

  // A DCWP home improvement contractor license from the copy of the register, and whether it is
  // valid on the given day. One request: the file of the number's last digit.
  async license(number, day = this.today()) {
    const digits = String(number || "").match(/\d+/)?.[0];
    if (!digits) return { found: false, text: "That is not a license number." };
    const f = await this.get(`licenses/${digits.at(-1)}.json`);
    const row = f.rows.find((r) => Number(String(r[0]).match(/\d+/)?.[0]) === Number(digits));
    const register = `the copy of the city register (DCWP, home improvement contractors; updated ${f.dataset_modified})`;
    if (!row) return { found: false, number: digits, text: `No license ${digits} in ${register}.` };
    const lic = Object.fromEntries(f.fields.map((k, i) => [k, row[i]]));
    const found = { number: lic.license_nbr, name: lic.business_name, status: lic.license_status, expires: lic.lic_expir_dd };
    const v = licenseOnDay(found, day);
    return { found: true, ...found, day, valid: v.valid,
      text: `${found.number}, ${found.name}: ${v.valid ? "valid" : "not valid"} on ${shortDate(day)} (${v.reason}).` };
  }
}

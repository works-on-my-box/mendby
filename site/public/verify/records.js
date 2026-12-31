// What this site's copies of the city's record and of the license registers have now of what a receipt says and
// nobody signs: at which address, where in the building and to be corrected by when the violation is, and each contractor's license. Read
// again for the receipt check page (verify.js), which says it in words (words.js).
//
//   place     { state, date, address, apartment, due, order, city }: where the city has the violation, the building's address as the copy
//             writes it and the city's apartment field: "same", as on the receipt; "elsewhere": at another address than
//             the receipt's, or in another borough than its contractors were told; "other": in another place of that
//             building. "gone": the copy, made on date, does not have the violation in the building the receipt names, by
//             its number or by its address. It has open violations up to 30 days past their deadline, so a good
//             receipt's comes to that in time; "unread": the copy could not be read. null when the receipt names no
//             building or no violation. due: { now, said } when the receipt has another date to correct than the city's,
//             with moved: true when it is the one the city had before the present one, and renewed, a day, when the city
//             sent a new notice of the violation after the day of the receipt: it has its own date then, and the copy
//             does not have the one before; else null. order: { now, said } when the order that the contractors signed is
//             not the one in the city's text of the violation; null when it is, and on a receipt from before they signed it.
//             city: { class, order, text, status, certifyBy } of the violation in the record now, order as the contractors get
//             it and certifyBy the last day for the owner's report, or null; no city when the copy does not have the violation.
//   licenses  [{ party, number, state, now, said }], one for each contractor of this site with an offer on the receipt:
//             "same"; "refuted": the register has the license expired before the day of the receipt, which says
//             that it is valid; "changed": anything else, as a license may be renewed, expire or be suspended after
//             that day; "unread". now, said: { status, expires } in the register and on the receipt, now.status
//             null when the register does not have the number.
import { BORO_NAMES, NUMBER_HIDDEN, VALID_LICENSE_STATUSES, normStreet, numberFits, parseAddress, streetKey, wholeBuilding, withoutNumber } from "../js/nyc-copy.js";
import { fetchJson, openCopy } from "../js/open-violations.js";
import { isOrderOf, orderOf } from "../js/repair.js";
import { COPY_BASE, PARTNERS } from "../js/site-config.js";

const ROOT = new URL("../", import.meta.url);
const READ_MS = 10_000; // for each file; the copy's list of buildings is the largest
const within = (reading) => {
  let timer;
  return Promise.race([reading, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("no answer in time")), READ_MS); })]).finally(() => clearTimeout(timer));
};

// Read at the first check that needs them, once; again after a read that failed.
const once = (read) => {
  let reading = null;
  return () => {
    reading ??= within(read()).catch((error) => {
      reading = null;
      throw error;
    });
    return reading;
  };
};
const cityCopy = once(() => openCopy(ROOT, COPY_BASE));
const sampleRegister = once(() => fetchJson(new URL("data/sample-register.json", ROOT).href).then((r) => r.data.licenses));

async function registered(number) {
  if (/^SAMPLE-/.test(number)) {
    const row = (await sampleRegister()).find((l) => l.license_nbr === number);
    return { status: row?.license_status ?? null, expires: row?.lic_expir_dd ?? null };
  }
  const { found, status, expires } = await within((await cityCopy()).license(number));
  return found ? { status, expires } : { status: null, expires: null };
}

const unit = (apartment) => String(apartment ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
const samePlace = (a, b) => (wholeBuilding(a) || wholeBuilding(b) ? wholeBuilding(a) && wholeBuilding(b) : unit(a) === unit(b));

// Whether an address as a receipt writes it is a house of this building of the city's: the street in any spelling the
// search reads, in the same borough, and a number in the building's range. The city writes some buildings
// another way later, with a longer range or another number in it: that is the same house. A few numbers are more than
// a number ("187 REAR", "168 1/2"): these are compared as they are written.
export function sameHouse(address, { housenumber, lowhousenumber, highhousenumber, streetname, boroid }) {
  const { number, street, boro } = parseAddress(address);
  if (boro && boro !== String(boroid)) return false;
  return written(address.split(",")[0]) === written(`${housenumber} ${streetname}`)
    || (Boolean(number) && streetKey(street) === streetKey(normStreet(streetname)) && numberFits(number, housenumber, lowhousenumber, highhousenumber) > 0);
}
const written = (text) => text.toUpperCase().replace(/\([^)]*\)/g, " ").replace(/[^A-Z0-9/]+/g, " ").trim();

// The borough that an address names after its street, as this site writes it: "213 EAST 26 STREET, Manhattan 10010". Null
// when that is none of the five, or two of them.
export function boroughIn(address) {
  if (typeof address !== "string") return null;
  const parts = address.split(",").slice(1).map((part) => part.replace(/\s+/g, " ").trim().toUpperCase().replace(/(^| )NY( |$)/, " ").replace(/ ?\b\d{5}$/, "").trim());
  const named = Object.values(BORO_NAMES).filter((name) => parts.includes(name.toUpperCase()));
  return named.length === 1 ? named[0] : null;
}

// The receipt has the date to correct twice: the violation's own, and the one that the contractors signed.
function dueOf({ violation, correctBy }, asOf, { correctBy: now, correctByWas: was, issued }) {
  const other = [violation.correctBy, correctBy].filter((said) => said != null && said !== now);
  if (!other.length) return null;
  const said = other.find((date) => date !== was);
  return said === undefined ? { now, said: was, moved: true } : { now, said, ...(issued > asOf ? { renewed: issued } : {}) };
}

async function placeNow({ building, violation, borough, correctBy, order }, asOf) {
  try {
    const copy = await cityCopy();
    const date = copy.meta.copied_at_new_york.slice(0, 10);
    const address = typeof building.address === "string" ? building.address.trim() : "";
    await within(copy.loadBuildings());
    // The building by its number, and by its address: a receipt with another number of the building has the right address, or none that is right.
    const [listed, there] = [copy.list.find((b) => b.id === String(building.id)), copy.suggest(address).find((b) => b.fit > 0)];
    for (const b of listed?.id === there?.id ? [listed] : [listed, there]) {
      const house = b && await within(copy.building(b));
      const row = house?.violations.find((v) => v.id === String(violation.id));
      if (!row) continue;
      // A receipt of this site's example has no apartment's number, and none is said here: it is held against the record without it.
      const found = violation.apartment === NUMBER_HIDDEN ? withoutNumber(row) : row;
      // An address that names a borough is held against the receipt's other one without the city's record (words.js).
      const elsewhere = (address && !sameHouse(address, house.address)) || (borough != null && !boroughIn(address) && borough !== BORO_NAMES[house.address.boroid].toUpperCase());
      const state = elsewhere ? "elsewhere" : samePlace(found.apartment, violation.apartment) ? "same" : "other";
      const given = orderOf(found, house.label);
      const { class: letter, text, status, certifyBy } = found;
      return { state, date, address: house.label, apartment: found.apartment, due: dueOf({ violation, correctBy }, asOf, found),
        order: order === undefined || isOrderOf(order, found, house.label) ? null : { now: given, said: order }, city: { class: letter, order: given, text, status, certifyBy } };
    }
    return { state: "gone", date };
  } catch {
    return { state: "unread" };
  }
}

async function licenseNow({ party, number, said }, asOf) {
  try {
    const now = await registered(number);
    const state = now.status === said.status && now.expires === said.expires ? "same"
      : VALID_LICENSE_STATUSES.includes(said.status) && now.expires && now.expires < asOf ? "refuted" : "changed";
    return { party, number, state, now, said };
  } catch {
    return { party, number, state: "unread", said };
  }
}

// Each contractor of this site declares one number (site-config.js); another one next to its offer does not fit its signature.
function licensesOn({ parties }) {
  return PARTNERS.filter((p) => p.role === "contractor").flatMap(({ id, licence: { number } }) => {
    const terms = parties.find((p) => p?.id === id)?.terms;
    const { credential } = (Array.isArray(terms) ? terms : []).find((t) => t?.kind === "offer" && t.credential?.number === number) ?? {};
    return credential ? [{ party: id, number, said: { status: credential.status ?? null, expires: credential.expires ?? null } }] : [];
  });
}

// text: what may be a receipt. Null when it is none: the check itself says so.
export async function lookUp(text) {
  let receipt = null;
  try { receipt = JSON.parse(text); } catch {}
  if (!Array.isArray(receipt?.parties)) return null;
  const { building, violation } = receipt.subject ?? {};
  const [place, ...licenses] = await Promise.all([(building?.id || building?.address) && violation?.id ? placeNow(receipt.subject, receipt.asOf) : null,
    ...licensesOn(receipt).map((license) => licenseNow(license, receipt.asOf))]);
  return { place, licenses };
}

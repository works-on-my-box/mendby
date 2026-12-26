// What this site's copies of the city's record and of the license registers have now of what a receipt says and
// nobody signs: at which address and where in the building the violation is, and each contractor's license. Read
// again for the receipt check page (verify.js), which says it in words (words.js).
//
//   place     { state, date, address, apartment }: where the city has the violation, the building's address as the copy
//             writes it and the city's apartment field: "same", as on the receipt; "elsewhere": at another address than
//             the receipt's; "other": in another place of that building. "gone": the copy, made on date, does not have
//             the violation in the building the receipt names, by its number or by its address. It has open
//             violations up to 30 days past their deadline, so a good receipt's comes to that in time;
//             "unread": the copy could not be read. null when the receipt names no building or no violation.
//   licenses  [{ party, number, state, now, said }], one for each contractor of this site with an offer on the receipt:
//             "same"; "refuted": the register has the license expired before the day of the receipt, which says
//             that it is valid; "changed": anything else, as a license may be renewed, expire or be suspended after
//             that day; "unread". now, said: { status, expires } in the register and on the receipt, now.status
//             null when the register does not have the number.
import { VALID_LICENSE_STATUSES, normStreet, numberFits, parseAddress, streetKey, wholeBuilding } from "../js/nyc-copy.js";
import { fetchJson, openCopy } from "../js/open-violations.js";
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

async function placeNow({ building, violation }) {
  try {
    const copy = await cityCopy();
    const date = copy.meta.copied_at_new_york.slice(0, 10);
    const address = typeof building.address === "string" ? building.address.trim() : "";
    await within(copy.loadBuildings());
    // The building by its number, and by its address: a receipt with another number of the building has the right address, or none that is right.
    const [listed, there] = [copy.list.find((b) => b.id === String(building.id)), copy.suggest(address).find((b) => b.fit > 0)];
    for (const b of listed?.id === there?.id ? [listed] : [listed, there]) {
      const house = b && await within(copy.building(b));
      const found = house?.violations.find((v) => v.id === String(violation.id));
      if (!found) continue;
      const state = address && !sameHouse(address, house.address) ? "elsewhere" : samePlace(found.apartment, violation.apartment) ? "same" : "other";
      return { state, date, address: house.label, apartment: found.apartment };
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
  const [place, ...licenses] = await Promise.all([(building?.id || building?.address) && violation?.id ? placeNow({ building, violation }) : null,
    ...licensesOn(receipt).map((license) => licenseNow(license, receipt.asOf))]);
  return { place, licenses };
}

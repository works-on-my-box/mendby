// A contractor's signed list of the times it offered: what the tenant's page asks for before it says
// yes or no to a time (tenant.js). It is JSON text with no price in it:
//
//   { "format": "offered-times/1", "party": "larkspur", "day": "2026-12-07", "validUntil": "2026-12-09",
//     "windows": ["2026-12-09T09:00", "2026-12-09T13:00", "2026-12-10T09:00"] }
//
// The contractor's server signs the text with the key it signs the offer with and gives the two next
// to the offer, { statement, sig } (sign.js). The site that asks the tenant passes them on as they are.
// The format is another one than on a receipt (accord-signed/1, offer-line.js), so neither statement
// can pass for the other.

import { isDate, isWindow } from "./dates.js";
import { madeBy } from "./sign.js";

export const MAX_LISTS = 8;         // in one request
export const MAX_STATEMENT = 1024;  // characters; eight times need fewer than 300
const FORMAT = "offered-times/1";
const FIELDS = ["day", "format", "party", "validUntil", "windows"];
const MAX_TIMES = 8;

export function timesStatement(party, offer, day) {
  return { format: FORMAT, party: party.id, day, validUntil: offer.validUntil, windows: offer.windows };
}

// The list as an object when a contractor of this name signed it; null for anything else, however
// malformed. known: { "<contractor's id>": its public keys }. The day is for the reader to compare.
export async function readTimes(signed, known) {
  if (!hasOnly(signed, ["sig", "statement"]) || typeof signed.sig !== "string"
    || typeof signed.statement !== "string" || signed.statement.length > MAX_STATEMENT) return null;
  let list;
  try {
    list = JSON.parse(signed.statement);
  } catch {
    return null;
  }
  const fits = hasOnly(list, FIELDS) && list.format === FORMAT && typeof list.party === "string" && Object.hasOwn(known, list.party)
    && isDate(list.day) && isDate(list.validUntil) && list.day <= list.validUntil
    && Array.isArray(list.windows) && list.windows.length >= 1 && list.windows.length <= MAX_TIMES && list.windows.every(isWindow);
  return fits && await madeBy(signed, known[list.party]) ? list : null;
}

// An object with exactly these fields, named in alphabetical order.
function hasOnly(value, fields) {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value) && Object.keys(value).sort().join() === fields.join();
}

// Where in a building a violation is, by the city's apartment field: for every page that says it, the
// main site's, a contractor's window and the receipt check. The same module runs in Node.

// The city's apartment field also holds a few words that are not an apartment: the whole
// building (BLDG, ENTIRE), a floor (1STFLO, 2NDFLO), the basement (BASEME, BSMT) or a private house of
// one to three homes (PVT, PRIVAT, PVTHOU, HOUSE), inside which a violation has a door to open all the same.
const WHOLE_BUILDING = new Set(["BLDG", "ENTIRE"]);
// In the place of an apartment's number where this site does not give it: in its example, which is a real order in somebody's home
// (withoutNumbers in nyc-copy.js). No word of the city's.
export const NUMBER_HIDDEN = "HIDDEN";
const PLACES = { "1STFLO": "1st floor", "2NDFLO": "2nd floor", BASEME: "basement", BSMT: "basement",
  PVT: "private house", PRIVAT: "private house", PVTHOU: "private house", HOUSE: "private house", [NUMBER_HIDDEN]: "apartment (number hidden)" };

// A violation with no apartment, or one the city marks as the whole building.
export function wholeBuilding(apartment) {
  const a = String(apartment ?? "").trim().toUpperCase();
  return !a || WHOLE_BUILDING.has(a);
}

// Where the violation is, as the page shows it: label "Apartment 11E", "2nd floor",
// "Basement", "Private house" or "Whole building"; tenant: the household of that place.
export function placeOf(apartment) {
  const a = String(apartment ?? "").trim();
  if (wholeBuilding(a)) return { whole: true, label: "Whole building", tenant: "Tenant" };
  const named = PLACES[a.toUpperCase()];
  if (!named) return { whole: false, label: `Apartment ${a}`, tenant: `Tenant of apartment ${a}`, apartment: a };
  return { whole: false, label: named[0].toUpperCase() + named.slice(1), tenant: `Tenant ${/floor$/.test(named) ? "on" : "in"} the ${named}`, floor: named };
}

// The same after an address: "apartment 11E", "2nd floor", "basement", "private house" or "common parts of the
// building".
export function placeWords(apartment) {
  const { whole, label } = placeOf(apartment);
  return whole ? "common parts of the building" : label[0].toLowerCase() + label.slice(1);
}

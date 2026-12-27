// New York City's own address service, NYC GeoSearch of the Department of City Planning: which building an address is. A
// building on a corner has an address on each street, and the city's violations are listed under one of them only.
//
// The page asks it only when the visitor presses "Look up this address with the city" (main.js), one question a press.
// Nothing else calls it: not a search, not a link that opens the page on an address, not the assistant. It gets the address
// and nothing else, no cookie and not the address of this page.
import { withoutApartment } from "./nyc-copy.js";

export const ADDRESS_SERVICE = "https://geosearch.planninglabs.nyc/v2/search";
const WAIT_MS = 5000;

// The service's answers for a typed address, the likeliest first: [{ number, street, boro, zip, bin }], bin being the city's
// number of the building. It answers with addresses like the typed one, too: NycCopy.atCity takes only that one.
// Rejects when the service does not answer in time or refuses.
export async function askCity(typed, { fetch = globalThis.fetch, wait = WAIT_MS } = {}) {
  const url = `${ADDRESS_SERVICE}?${new URLSearchParams({ text: withoutApartment(typed), size: "2" })}`;
  const response = await fetch(url, { credentials: "omit", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(wait) });
  if (!response.ok) throw new Error(`The city's address service answered with HTTP ${response.status}`);
  const { features } = await response.json();
  return features.map(({ properties: p }) => ({ number: p.housenumber ?? "", street: p.street ?? "", boro: p.borough ?? "", zip: p.postalcode ?? "", bin: p.addendum?.pad?.bin ?? "" }));
}

// What the page says before the press and after it. since: the copy's first date to correct, in words.
export const CITY_BUTTON = "Look up this address with the city";
export const CITY_NOTE = "The button sends the address you typed, without the apartment, to New York City's address service (NYC GeoSearch), and nothing else.";
export const cityWords = {
  found: (typed, at) => `The city's address service says ${withoutApartment(typed)} is the building at ${at}. Its violations are listed under that address.`,
  known: (at, since) => `The city knows this address as ${at}. This copy has no violation of that building with a date to correct from ${since} on: it may have none, or only older ones. HPD Online lists every one.`,
  unknown: "New York City's address service does not know this address. Check the spelling, or search HPD Online.",
  silent: "New York City's address service did not answer. Try again, or search HPD Online.",
};

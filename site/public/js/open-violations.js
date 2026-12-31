// The read this site shares with every other agent site: the open violations at an address,
// from the same dated copy the page shows. It runs on the page for this site's assistant and
// in the action bridge (a hidden frame on this site's origin, with no page) for any caller.

import { inApartment, namesFloor, NO_STREET, notListed, NycCopy, placeLabel, wholeBuilding } from "./nyc-copy.js";

export const MAX_ROWS = 25;

export const OPEN_VIOLATIONS_DESCRIPTION = "Read the open housing code violations at one New York City address, or of one apartment there, from the site's dated copy of NYC Open Data: for each, its class, apartment, text, correct-by date and days left or overdue, the last day for the owner to report the correction to the city (reportBy), the status as the city writes it, the kind of work, whether a repair visit can be planned, and what else the city's record says of the owner's report or the city's own check. At most 25, the deadlines still ahead first, the nearest at the top, then those that have passed, the oldest first, with the totals. Also says when the address is outside the city, not found or not an address, and where a tenant can turn. Changes nothing.";

export const OPEN_VIOLATIONS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["address"],
  properties: {
    address: { type: "string", minLength: 3, maxLength: 120, description: "A street address in New York City, such as 19 E 109th St, Manhattan." },
    apartment: { type: "string", maxLength: 20, description: "Only this apartment's violations, such as 6C. Leave it out for the whole building." },
  },
};

// Where a tenant can turn, said once with an address: 311, HPD's letter and this site's own section.
// The links are Markdown's, as the chat shows an address without them as plain text.
const YOUR_HOME = "Not fixed, or a new problem: make a complaint to [311](https://portal.311.nyc.gov/). "
  + "When the record says the owner reported it corrected and it is not, the tenant can challenge that report, as HPD's letter to the tenant (form CIV-14) says. "
  + `More: [Is this your home?](${new URL("../about.html#your-home", import.meta.url).href})`;

// This site's page opened on a building: a caller's assistant cannot plan a visit there itself. The brackets of a range
// of house numbers, "2201 (2201–2205) DAVIDSON AVENUE", would end a Markdown link in the middle of its address.
const pageOf = (building) => new URL(`../?q=${encodeURIComponent(building.label).replace(/[()]/g, (c) => (c === "(" ? "%28" : "%29"))}`, import.meta.url).href;

export function fetchJson(url) {
  return fetch(url).then(async (r) => {
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    const text = await r.text();
    return { data: JSON.parse(text), bytes: new TextEncoder().encode(text).length };
  });
}

// copy: an opened NycCopy. Returns plain data for a model. A model may give an empty apartment for none, or
// the apartment within the address ("19 E 109th St Apt 6C").
export async function openViolations(copy, { address, apartment: asked = "" }) {
  const r = await copy.find(address);
  // A floor in the address counts only where a record names it: the city may have written it in another way.
  const written = r.apartment && namesFloor(r.apartment) && !r.building.violations.some(inApartment(r.apartment)) ? "" : r.apartment;
  const apartment = asked.trim() || (written ?? "");
  const source = copy.source();
  const base = { today: copy.today(), source: source.text, copyWarning: source.warning };
  if (r.kind === "outside") return { ...base, found: false, answer: `Outside New York City: ${r.why}.` };
  if (r.kind === "unparsed") return { ...base, found: false, answer: "Not an address yet: give a house number and a street." };
  if (r.kind !== "found") return { ...base, found: false, ifThisIsYourHome: YOUR_HOME,
    answer: r.kind === "no-street" ? NO_STREET : notListed(copy.meta, copy.today()) };
  const b = r.building;
  const of = apartment ? b.violations.filter(inApartment(apartment)) : b.violations;
  // The deadlines ahead come first: with more records than the answer has room for, none of them is left out for one long past.
  const rows = [...of].sort((x, y) => (x.daysLeft < 0) - (y.daysLeft < 0) || x.daysLeft - y.daysLeft);
  const count = (test) => rows.filter(test).length;
  return {
    ...base,
    found: true,
    building: b.label,
    ...(r.note ? { addressNote: r.note } : {}),
    officialPage: b.officialUrl,
    // Of one apartment: its own counts, and in words, which a model cannot take for another number, the rest.
    ...(apartment ? { apartment,
      counts: { total: rows.length, planable: count((v) => v.plan.offered), overdue: count((v) => v.overdue), ownerReported: count((v) => v.reported) },
      notListedHere: `The other open violations at this address: ${b.counts.total - rows.length}, of which ${b.violations.filter((v) => wholeBuilding(v.apartment)).length} are about the whole building, such as its halls, and not about one apartment.`,
    } : { counts: b.counts }),
    ...(rows.length ? {} : { answer: `This copy has no open violation of apartment ${apartment} with a correct-by date from ${copy.meta.scope_cutoff} on. Older ones are only on the city's page.` }),
    ...(count((v) => v.plan.offered) ? { planAVisit: `Only on this site's own page, where the owner sets a limit and allows each request: [${b.label}](${pageOf(b)})` } : {}),
    ifThisIsYourHome: YOUR_HOME,
    shown: Math.min(rows.length, MAX_ROWS),
    violations: rows.slice(0, MAX_ROWS).map((v) => {
      // The page's lines about the record: not the one that is the reason already, nor what a
      // tenant can do, which is said once above.
      const record = copy.words(v, b).lines.map((line) => line.text).filter((text) => text !== v.plan.reason && !text.startsWith("Not fixed?")).join(" ");
      return {
        id: v.id, class: `${v.class} (${v.classWord})`, apartment: wholeBuilding(v.apartment) ? placeLabel(v) || "building" : v.apartment, text: v.text,
        correctBy: v.correctBy, when: v.when, ...(v.certifyBy ? { reportBy: v.certifyBy } : {}), status: v.status, work: v.work.title ?? v.work.label,
        visit: v.plan.offered ? "can be planned" : v.plan.reason,
        ...(record ? { record } : {}),
      };
    }),
  };
}

// Where the page's copy is: at the address the build gave. A page on this computer also takes
// ?copy=<address>, for a copy on this computer; online the parameter does nothing, so no link
// can put somebody else's data under this site's name. page: the page's location.
const THIS_COMPUTER = ["127.0.0.1", "localhost", "[::1]"];

export function copyAddress(siteRoot, copyBase, page) {
  const built = new URL(copyBase, siteRoot).href;
  const asked = THIS_COMPUTER.includes(page?.hostname) ? new URLSearchParams(page.search).get("copy") : null;
  if (!asked) return built;
  const url = new URL(asked, siteRoot);
  return THIS_COMPUTER.includes(url.hostname) ? url.href : built;
}

// A copy opened from files next to the given module URL (the site's root by default).
export async function openCopy(siteRoot, copyBase) {
  const copy = new NycCopy({ copyBase: new URL(copyBase, siteRoot).href, dictBase: new URL("data/", siteRoot).href, fetchJson });
  return copy.open();
}

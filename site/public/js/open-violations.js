// The read this site shares with every other agent site: the open violations at an address,
// from the same dated copy the page shows. It runs on the page for this site's assistant and
// in the action bridge (a hidden frame on this site's origin, with no page) for any caller.

import { NycCopy } from "./nyc-copy.js";

export const MAX_ROWS = 25;

export const OPEN_VIOLATIONS_DESCRIPTION = "Read the open housing code violations at one New York City address from the site's dated copy of NYC Open Data: for each, its class, apartment, text, correct-by date and days left or overdue, the status as the city writes it, the kind of work and whether a repair visit can be planned. At most 25, the nearest deadlines first, with the totals. Also says when the address is outside the city, not found or not an address. Changes nothing.";

export const OPEN_VIOLATIONS_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["address"],
  properties: {
    address: { type: "string", minLength: 3, maxLength: 120, description: "A street address in New York City, such as 19 E 109th St, Manhattan." },
  },
};

export function fetchJson(url) {
  return fetch(url).then(async (r) => {
    if (!r.ok) throw new Error(`${url}: HTTP ${r.status}`);
    const text = await r.text();
    return { data: JSON.parse(text), bytes: new TextEncoder().encode(text).length };
  });
}

// copy: an opened NycCopy. Returns plain data for a model.
export async function openViolations(copy, { address }) {
  const r = await copy.find(address);
  const source = copy.source();
  const base = { today: copy.today(), source: source.text, copyWarning: source.warning };
  if (r.kind === "outside") return { ...base, found: false, answer: `Outside New York City: ${r.why}.` };
  if (r.kind === "unparsed") return { ...base, found: false, answer: "Not an address yet: give a house number and a street." };
  if (r.kind === "none") return { ...base, found: false, answer: `No building at this address has open violations with a correct-by date in this copy (from ${copy.meta.scope_cutoff} on).` };
  const b = r.building;
  const rows = [...b.violations].sort((x, y) => (x.correctBy < y.correctBy ? -1 : x.correctBy > y.correctBy ? 1 : 0));
  return {
    ...base,
    found: true,
    building: b.label,
    officialPage: b.officialUrl,
    counts: b.counts,
    shown: Math.min(rows.length, MAX_ROWS),
    violations: rows.slice(0, MAX_ROWS).map((v) => ({
      id: v.id, class: `${v.class} (${v.classWord})`, apartment: v.apartment || "building", text: v.text,
      correctBy: v.correctBy, when: v.when, status: v.status, work: v.work.label,
      visit: v.plan.offered ? "can be planned" : v.plan.reason,
    })),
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

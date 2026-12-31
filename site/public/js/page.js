// The page's objects, shared by the page script, the board and the assistant's actions:
// the dated copy and the repair being agreed.

import { NycCopy, nyTime } from "./nyc-copy.js";
import { copyAddress, fetchJson } from "./open-violations.js";
import { partyFile } from "./party-file.js";
import { Repair } from "./repair.js";
import { COPY_BASE, PARTNERS } from "./site-config.js";

const ROOT = new URL("../", import.meta.url);

export const copy = new NycCopy({ copyBase: copyAddress(ROOT, COPY_BASE, globalThis.location), dictBase: new URL("data/", ROOT).href, fetchJson });

let sampleRegister = null;

// A licence by number: the sample contractors' licences are in a sample register, which the
// page names as such; any other number is looked up in the copy of the city register.
async function licence(number) {
  if (/^SAMPLE-/.test(number)) {
    sampleRegister ??= (await fetchJson(new URL("data/sample-register.json", ROOT).href)).data;
    const row = sampleRegister.licenses.find((l) => l.license_nbr === number);
    return { number, status: row?.license_status ?? null, expires: row?.lic_expir_dd ?? null, register: "sample register, not the city register" };
  }
  const r = await copy.license(number);
  return { number, status: r.found ? r.status : null, expires: r.found ? r.expires : null, register: "copy of the city register (DCWP)" };
}

const keysOf = new Map();
// What each contractor calls the lines of its price list and what belongs to each, { tradeNames, tradeNotes }, by its id: out
// of the same file as its keys, so there for every offer on the board. Not signed: the offer has the line's code.
export const priceLists = new Map();

// A partner's public keys, from the file its own site publishes (party-file.js). Read when the
// partner's first answer comes, a contractor's as soon as the visitor has let the request out to it
// (Board.readList), not before: no partner site is contacted until the visitor allows it. Kept for the page; fresh: read again, the site may have a new key. A read that failed is not kept.
function keys(partner, { fresh = false } = {}) {
  if (fresh || !keysOf.has(partner.id)) {
    const reading = partyFile(partner.page).then(({ keys: list, ...priceList }) => {
      if (!list.length) throw new Error(`No keys in the party file of ${partner.id}.`);
      priceLists.set(partner.id, priceList);
      return list;
    });
    reading.catch(() => { if (keysOf.get(partner.id) === reading) keysOf.delete(partner.id); });
    keysOf.set(partner.id, reading);
  }
  return keysOf.get(partner.id);
}

export const repair = new Repair({ partners: PARTNERS, licence, keys, today: () => copy.today(), clock: () => nyTime(copy.now()) });

// Every request that the visitor has let out of this page to a partner's site, the earliest first, with its text and what came back of it
// (Board.noteSent, Board.cameBack): what the assistant tells of them it reads here (gotLines in board-words.js). None of the recorded run's.
export const requests = [];

// What the receipt of a repair planned now says of the data it was planned from.
export const sources = () => [
  { name: copy.meta.source, datasetModified: copy.meta.dataset_modified, copiedAtNewYork: copy.meta.copied_at_new_york },
  { name: "Sample license register of the sample contractors", note: "not the city register" },
];

export const ready = copy.open().then(() => {
  repair.sources = sources();
  return copy;
});

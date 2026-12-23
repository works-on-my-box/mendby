// The page's objects, shared by the page script, the board and the assistant's actions:
// the dated copy and the repair being agreed.

import { NycCopy } from "./nyc-copy.js";
import { copyAddress, fetchJson } from "./open-violations.js";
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

const partyKeys = new Map();
const KEYS_MS = 10_000;

// A partner's public keys, from the file its own site publishes. Read when the partner's first
// answer comes, not before: no partner site is contacted until the visitor allows it. Kept for
// the page; fresh: read again, the site may have a new key. A read that failed is not kept.
function keys(partner, { fresh = false } = {}) {
  if (fresh || !partyKeys.has(partner.id)) {
    const reading = fetch(new URL(".well-known/accord-party.json", partner.page), { cache: "no-store", signal: AbortSignal.timeout?.(KEYS_MS) })
      .then(async (response) => {
        const file = response.ok ? await response.json() : null;
        if (!Array.isArray(file?.keys) || !file.keys.length) throw new Error(`No keys in the party file of ${partner.id}.`);
        return file.keys;
      });
    reading.catch(() => { if (partyKeys.get(partner.id) === reading) partyKeys.delete(partner.id); });
    partyKeys.set(partner.id, reading);
  }
  return partyKeys.get(partner.id);
}

export const repair = new Repair({ partners: PARTNERS, licence, keys, today: () => copy.today() });

export const ready = copy.open().then(() => {
  repair.sources = [
    { name: copy.meta.source, datasetModified: copy.meta.dataset_modified, copiedAtNewYork: copy.meta.copied_at_new_york },
    { name: "Sample license register of the sample contractors", note: "not the city register" },
  ];
  return copy;
});

// The sample receipt: a repair visit agreed by the sample party sites in parties/, worked out
// by their own code and private terms on a fixed day, so the receipt never changes.
//
//   node kit/examples/sample-deal.mjs            prints the receipt's hash and the receipt
//   node kit/examples/sample-deal.mjs --write    writes sample-receipt.json, sample-receipt.sha256
//                                                and sample-keys.json
//
// Every party, licence and price here is a sample. The contractors' offers and the tenant's
// answers come from parties/lib/ exactly as their sites give them, each signed with the example
// key of its site (parties/sites/<id>/private/key.json); sample-keys.json holds the public parts of
// those keys, { "<id>": [key] }. Anyone can read the example keys, so the signatures show how the
// check works and nothing else. The licences come from the sample register, the way a
// coordinator looks a declared number up.

import { readFileSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { issueReceipt } from "../../accord/index.js";
import { makeOffer } from "../../parties/lib/contractor.js";
import { publicKey } from "../../parties/lib/sign.js";
import { answerWithLine } from "../../parties/lib/tenant.js";

export const SAMPLE_DAY = "2026-12-07";
const JOB = { borough: "BROOKLYN", correctBy: "2026-12-18",
  order: "REPAIR THE BROKEN OR DEFECTIVE PLASTERED SURFACES AND PAINT IN A UNIFORM COLOR AT CEILING IN THE KITCHEN" };
// The line of its own price list to which each contractor's assistant puts such an order.
const PRICED_AS = { larkspur: "plaster_paint", tamarack: "walls_ceilings", thriftwell: "paint_and_patch" };
const LICENCE = "Home improvement contractor license";
const VALID = ["Active", "Ready for Renewal"]; // valid on the day of the visit with an expiry not before it

const read = (rel) => JSON.parse(readFileSync(new URL(`../../parties/${rel}`, import.meta.url), "utf8"));
const keyOf = (id) => read(`sites/${id}/private/key.json`);

const CONTRACTORS = ["larkspur", "thriftwell"];
const offerOf = (id, today, job = JOB) => makeOffer({ ...job, trade: job.trade ?? PRICED_AS[id] }, read(`sites/${id}/party.json`), read(`sites/${id}/private/terms.json`), today, keyOf(id));

// What each contractor's site answers, as its party entry in the deal, with its signature. job:
// { borough, correctBy, order }, and trade when the job is another kind of work than the sample's.
export async function contractorParty(id, today = SAMPLE_DAY, job = JOB) {
  const offer = await offerOf(id, today, job);
  if (!offer.ok) throw new Error(`${id}: ${offer.reason}`);
  const row = read("sample-register.json").licenses.find((l) => l.license_nbr === offer.licence);
  return { id, role: "contractor", sample: true, signed: offer.signed, terms: [{ kind: "offer", id: offer.offerId, work: offer.trade, usd: offer.usd, windows: offer.windows, hours: offer.hours, finishDays: offer.finishDays,
    credential: { number: offer.licence, status: row?.license_status ?? null, expires: row?.lic_expir_dd ?? null } }] };
}

// What the tenant's page answers for the given windows, as its party entry, with its signature. It
// answers only for times in the contractors' signed lists of that day, which go with the windows.
export async function tenantParty(windows, today = SAMPLE_DAY) {
  const offered = (await Promise.all(CONTRACTORS.map((id) => offerOf(id, today)))).map((offer) => offer.times);
  const known = Object.fromEntries(CONTRACTORS.map((id) => [id, [publicKey(keyOf(id))]]));
  const reply = await answerWithLine({ windows, offered }, read("sites/tenant-door/party.json"), read("sites/tenant-door/private/door.json"), known, today, keyOf("tenant-door"));
  if (!reply.ok) throw new Error(`tenant-door: ${reply.reason}`);
  return { id: "tenant-door", role: "tenant", sample: true, signed: reply.signed,
    terms: [{ kind: "access", answers: Object.fromEntries(reply.answers.map((a) => [a.window, a.answer])), maxHours: reply.maxHours }] };
}

export async function sampleDeal() {
  const contractors = await Promise.all(CONTRACTORS.map((id) => contractorParty(id)));
  const windows = [...new Set(contractors.flatMap((p) => p.terms[0].windows))].sort();
  return {
    asOf: SAMPLE_DAY,
    subject: { ...JOB, sample: true },
    sources: [{ name: "Sample license register", note: "sample licenses, not in the city register" }],
    parties: [
      { id: "owner", role: "owner", terms: [
        { kind: "maxPrice", usd: 350, visibility: "private" },
        { kind: "deadline", date: JOB.correctBy },
        { kind: "credential", label: LICENCE, statuses: VALID },
      ] },
      ...contractors,
      await tenantParty(windows),
    ],
  };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { receipt, sha256 } = await issueReceipt(await sampleDeal());
  if (process.argv.includes("--write")) {
    const keys = Object.fromEntries(receipt.parties.filter((p) => p.signed).map((p) => [p.id, [publicKey(keyOf(p.id))]]));
    await writeFile(new URL("./sample-receipt.json", import.meta.url), `${JSON.stringify(receipt, null, 2)}\n`);
    await writeFile(new URL("./sample-receipt.sha256", import.meta.url), `${sha256}\n`);
    await writeFile(new URL("./sample-keys.json", import.meta.url), `${JSON.stringify(keys, null, 2)}\n`);
  }
  console.log(sha256);
  console.log(JSON.stringify(receipt, null, 2));
}

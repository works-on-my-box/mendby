// The signatures on a receipt: a real receipt of the sample parties' own code, each party with a
// key of its own, and what the check says when the receipt, a statement, a signature or the keys
// are not what they should be.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { makeOffer } from "../../parties/lib/contractor.js";
import { newKey, publicKey, signStatement } from "../../parties/lib/sign.js";
import { answerWithLine } from "../../parties/lib/tenant.js";
import { canCheckSignatures, checkSignatures, holdsOn, issueReceipt, madeBy, readSigned, readStatement, verifyReceipt } from "../index.js";

const DAY = "2026-12-07";
const JOB = { borough: "BROOKLYN", correctBy: "2026-12-18", order: "REPAIR THE BROKEN OR DEFECTIVE PLASTERED SURFACES AT CEILING IN THE KITCHEN" };
const TRADE = { larkspur: "plaster_paint", thriftwell: "paint_and_patch" }; // the same job by each contractor's own name
const LICENCES = { larkspur: { number: "SAMPLE-HIC-1001", status: "Active", expires: "2027-09-30" }, thriftwell: { number: "SAMPLE-HIC-2002", status: "Expired", expires: "2026-11-15" } };
const read = (rel) => JSON.parse(readFileSync(new URL(`../../parties/sites/${rel}`, import.meta.url), "utf8"));
const party = Object.fromEntries(["larkspur", "thriftwell", "tenant-door"].map((id) => [id, read(`${id}/party.json`)]));

const key = {};
let stranger, deal, receipt;
const keysFor = async (id) => (key[id] ? [publicKey(key[id])] : null);
const offerFor = (id, job = JOB) => makeOffer({ ...job, trade: TRADE[id] }, party[id], read(`${id}/private/terms.json`), DAY, key[id]);

before(async () => {
  for (const id of Object.keys(party)) key[id] = await newKey();
  stranger = await newKey();
  const offers = { larkspur: await offerFor("larkspur"), thriftwell: await offerFor("thriftwell") };
  const windows = [...new Set(Object.values(offers).flatMap((o) => o.windows))].sort();
  const door = { hours: { Tue: ["13:00"], Wed: ["13:00"], Thu: ["09:00"] }, away: [], longestVisitHours: 3 };
  const known = { larkspur: [publicKey(key.larkspur)], thriftwell: [publicKey(key.thriftwell)] };
  const answer = await answerWithLine({ windows, offered: Object.values(offers).map((o) => o.times) }, party["tenant-door"], door, known, DAY, key["tenant-door"]);
  deal = {
    asOf: DAY,
    subject: { violation: { id: "SAMPLE-V-1", correctBy: JOB.correctBy }, ...JOB },
    parties: [
      { id: "owner", role: "owner", terms: [{ kind: "maxPrice", usd: 400, visibility: "private" }, { kind: "deadline", date: JOB.correctBy }] },
      ...Object.entries(offers).map(([id, o]) => ({ id, role: "contractor", sample: true, signed: o.signed,
        terms: [{ kind: "offer", id: o.offerId, work: o.trade, usd: o.usd, windows: o.windows, hours: o.hours, finishDays: o.finishDays, credential: LICENCES[id] }] })),
      { id: "tenant-door", role: "tenant", sample: true, signed: answer.signed,
        terms: [{ kind: "access", answers: Object.fromEntries(answer.answers.map((a) => [a.window, a.answer])), maxHours: answer.maxHours }] },
    ],
  };
  ({ receipt } = await issueReceipt(deal));
});

const of = (r, id) => r.parties.find((p) => p.id === id);
// The receipt with a change made to it, as anyone can write one.
const changed = (change) => {
  const r = structuredClone(receipt);
  change(r);
  return r;
};
// What the check says of one party: "signed", "bad/terms", "unsigned/signs"...
const says = async (r, id, keys = keysFor) => {
  const s = (await checkSignatures(r, keys)).find((x) => x.party === id);
  return [s.state, s.why, s.signs === undefined ? null : s.signs ? "signs" : "no keys"].filter(Boolean).join("/");
};
// A statement of one party with some fields other than it signed, signed with that party's own key.
const restated = async (r, id, fields) => {
  const p = of(r, id);
  p.signed = await signStatement({ ...JSON.parse(p.signed.statement), ...fields }, key[id]);
};
// A refusal that is read from the receipt itself: the same with the site's keys and with none.
const bad = async (why, id, r, name = why) => {
  assert.equal(await says(r, id), `bad/${why}`, name);
  assert.equal(await says(r, id, async () => null), `bad/${why}`, `${name}, with no key`);
};

test("a receipt of signed answers: each party's signature fits, with the days its statement holds; the owner signs nothing", async () => {
  assert.equal(await canCheckSignatures(), true);
  assert.deepEqual(await checkSignatures(receipt, keysFor), [
    { party: "larkspur", answers: true, state: "signed", day: DAY, validUntil: "2026-12-09" },
    { party: "owner", answers: false, state: "unsigned", signs: false },
    { party: "tenant-door", answers: true, state: "signed", day: DAY, validUntil: DAY },
    { party: "thriftwell", answers: true, state: "signed", day: DAY, validUntil: "2026-12-09" },
  ]);
  // The signatures are inside what the hash covers, and the solver picks the same visit with and without them.
  const bare = await issueReceipt({ ...deal, parties: deal.parties.map(({ signed, ...p }) => p) });
  const { sha256 } = await issueReceipt(deal);
  assert.notEqual(bare.sha256, sha256);
  assert.deepEqual(bare.receipt.decision, receipt.decision);
  const check = await verifyReceipt(receipt, sha256);
  assert.deepEqual([check.hashMatches, check.choiceFollows], [true, true]);
});

test("the receipt gives other terms than the party signed: a price, an answer, one more time, a term that is not well formed", async () => {
  await bad("terms", "larkspur", changed((r) => { of(r, "larkspur").terms[0].usd = 95; }), "the price");
  await bad("terms", "tenant-door", changed((r) => { const { answers } = of(r, "tenant-door").terms[0]; for (const w of Object.keys(answers)) answers[w] = "yes"; }), "the answers");
  await bad("terms", "thriftwell", changed((r) => { of(r, "thriftwell").terms[0].windows.push("2026-12-11T09:00"); }), "one more time");
  // How long a visit takes, when its work is finished, how long a visit the yes is for: changed, or taken off.
  for (const [id, field, value] of [["larkspur", "hours", 1], ["larkspur", "finishDays", 1], ["tenant-door", "maxHours", 9]]) {
    await bad("terms", id, changed((r) => { of(r, id).terms[0][field] = value; }), field);
    await bad("terms", id, changed((r) => { delete of(r, id).terms[0][field]; }), `no ${field}`);
  }
  for (const windows of [5, {}, true, null]) await bad("terms", "larkspur", changed((r) => { of(r, "larkspur").terms[0].windows = windows; }), `windows ${JSON.stringify(windows)}`);
  await bad("terms", "larkspur", changed((r) => { of(r, "larkspur").terms.push(null); }), "a term that is null");
  // The order of the times does not count, nor a time named twice.
  assert.equal(await says(changed((r) => { const o = of(r, "larkspur").terms[0]; o.windows = [...o.windows, o.windows[0]].reverse(); }), "larkspur"), "signed");
});

test("the licence: its status is the coordinator's, its number the party's", async () => {
  assert.equal(await says(changed((r) => { of(r, "thriftwell").terms[0].credential.status = "Active"; }), "thriftwell"), "signed", "nobody signs the status");
  await bad("licence", "thriftwell", changed((r) => { of(r, "thriftwell").terms[0].credential = { ...LICENCES.larkspur }; }));
  // A party that declares a number has it next to each of its offers: one with no credential is not the offer it made.
  for (const credential of [undefined, null, {}]) {
    await bad("licence", "thriftwell", changed((r) => { of(r, "thriftwell").terms[0].credential = credential; }), JSON.stringify(credential));
  }
  const undeclared = structuredClone(receipt);
  await restated(undeclared, "thriftwell", { licence: undefined });
  delete of(undeclared, "thriftwell").terms[0].credential;
  assert.equal(await says(undeclared, "thriftwell"), "signed", "a party that declares no number needs none");
  // A credential in the statement is a claim the coordinator did not check: not the terms of the receipt.
  const own = structuredClone(receipt);
  const [term] = of(own, "thriftwell").terms;
  await restated(own, "thriftwell", { terms: [{ ...term, credential: LICENCES.thriftwell }] });
  await bad("terms", "thriftwell", own, "a credential the party signed");
});

test("the sample mark, the job, the day and the party are the ones of the statement", async () => {
  for (const id of ["larkspur", "tenant-door"]) await bad("sample", id, changed((r) => { delete of(r, id).sample; }), `${id} without its mark`);
  for (const id of ["larkspur", "thriftwell"]) await bad("about", id, changed((r) => { r.subject.order = "REPAIR THE BROKEN OR DEFECTIVE WOOD FLOOR"; }), `another order than ${id} priced`);
  await bad("terms", "larkspur", changed((r) => { of(r, "larkspur").terms[0].work = "paint_and_patch"; }), "work by another name than its own");
  await bad("about", "larkspur", changed((r) => { r.subject.borough = "QUEENS"; }), "another borough");
  for (const field of ["order", "borough", "correctBy"]) await bad("about", "larkspur", changed((r) => { delete r.subject[field]; }), `no ${field} in the subject`);
  await bad("about", "larkspur", changed((r) => { delete r.subject; }), "no subject");
  assert.equal(await says(changed((r) => { delete r.subject; }), "tenant-door"), "signed", "the tenant signs nothing about the job");
  // An offer holds to its last day, an answer on its own day only.
  await bad("day", "larkspur", changed((r) => { r.asOf = "2026-12-10"; }));
  await bad("day", "larkspur", changed((r) => { r.asOf = "2026-12-06"; }));
  assert.equal(await says(changed((r) => { r.asOf = "2026-12-09"; }), "larkspur"), "signed");
  await bad("day", "tenant-door", changed((r) => { r.asOf = "2026-12-08"; }));
  await bad("party", "larkspur", changed((r) => { of(r, "larkspur").signed = of(r, "thriftwell").signed; }));
  await bad("party", "larkspur", changed((r) => { of(r, "larkspur").signed = of(r, "tenant-door").signed; }), "the tenant's statement");
});

test("a text that is not a statement is said as that, also with the party's own signature under it", async () => {
  for (const [name, fields] of Object.entries({ "another format": { format: "offered-times/1" }, "day as a list": { day: [DAY] }, "validUntil as a list": { validUntil: [DAY] },
    "terms as an object": { terms: {} }, "sample as a word": { sample: "true" }, "licence as a number": { licence: 1001 }, "about as a list": { about: [] } })) {
    const r = structuredClone(receipt);
    await restated(r, "larkspur", fields);
    await bad("format", "larkspur", r, name);
  }
  for (const signed of [null, "x", {}, { statement: "not JSON", sig: "A".repeat(86) }, { statement: "[]", sig: "A".repeat(86) }, { statement: receipt.parties[0].signed.statement }]) {
    await bad("format", "larkspur", changed((r) => { of(r, "larkspur").signed = signed; }), JSON.stringify(signed));
  }
});

test("a signature counts when one of the site's keys made it; a key or a signature that is not well formed is one that does not fit", async () => {
  const other = async () => [publicKey(stranger)];
  assert.equal(await says(receipt, "larkspur", other), "bad/signature", "another key");
  assert.equal(await says(receipt, "larkspur", async () => []), "bad/signature", "no key at all");
  // The site's list may hold a key it does not use, or one that is broken, before the right one.
  const right = publicKey(key.larkspur);
  for (const first of [publicKey(stranger), { kty: "OKP", crv: "Ed25519", x: "short" }, null, {}]) {
    assert.equal(await says(receipt, "larkspur", async () => [first, right]), "signed", JSON.stringify(first));
  }
  // The same signature with spare bits set in its last character is another text on the receipt: refused.
  const { sig } = of(receipt, "larkspur").signed;
  assert.match(sig, /^[A-Za-z0-9_-]{85}[AQgw]$/);
  const spare = sig.slice(0, -1) + { A: "B", Q: "R", g: "h", w: "x" }[sig.at(-1)];
  for (const wrong of [spare, sig.slice(1), `${sig}A`, "", `${sig.slice(0, -2)}==`]) {
    assert.equal(await says(changed((r) => { of(r, "larkspur").signed.sig = wrong; }), "larkspur"), "bad/signature", wrong);
  }
  // The text is signed as it is: the same statement written another way is not the one that was signed.
  const spaced = changed((r) => { const s = of(r, "larkspur").signed; s.statement = JSON.stringify(JSON.parse(s.statement), null, 1); });
  assert.equal(await says(spaced, "larkspur"), "bad/signature");
  assert.equal(await madeBy(of(receipt, "larkspur").signed, "not a list"), false);
  assert.equal(await readSigned(of(receipt, "larkspur").signed, await other()), null);
  assert.equal((await readSigned(of(receipt, "larkspur").signed, [right])).party, "larkspur");
  assert.equal(readStatement(undefined), null);
});

test("no signature, no site for the id, or a site whose keys could not be read", async () => {
  const taken = changed((r) => { for (const p of r.parties) delete p.signed; });
  assert.equal(await says(taken, "larkspur"), "unsigned/signs", "its site publishes keys");
  assert.equal(await says(taken, "larkspur", async () => null), "unsigned/no keys");
  assert.equal(await says(taken, "larkspur", async () => []), "unsigned/no keys");
  const unread = async () => { throw new Error("no answer"); };
  assert.equal(await says(taken, "larkspur", unread), "unsigned/unread");
  assert.equal(await says(receipt, "larkspur", unread), "unchecked/unread");
  assert.equal(await says(receipt, "larkspur", async () => null), "unchecked/no-site");
  assert.deepEqual((await checkSignatures(receipt)).map((s) => s.state), ["unchecked", "unsigned", "unchecked", "unchecked"], "no keys given at all");
  // What is not a receipt has no signatures, and nothing throws.
  for (const value of [null, {}, { parties: 5 }, { parties: [null, 5, { id: "x" }] }]) assert.deepEqual(await checkSignatures(value, keysFor), []);
});

test("a runtime without Ed25519, or without WebCrypto, says that it cannot check a signature; what the receipt itself shows it still says", async (t) => {
  // Whether signatures can be checked is asked once: each case loads the module anew.
  const without = async (name, take) => {
    take();
    const signed = await import(`../signed.js?without-${name}`);
    assert.equal(await signed.canCheckSignatures(), false, name);
    const states = async (r) => (await signed.checkSignatures(r, async () => [])).filter((s) => s.answers).map((s) => `${s.state}/${s.why}`);
    assert.deepEqual(await states(receipt), ["unchecked/platform", "unchecked/platform", "unchecked/platform"], name);
    assert.equal((await states(changed((r) => { of(r, "larkspur").terms[0].usd = 95; })))[0], "bad/terms", name);
    t.mock.restoreAll();
  };
  await without("ed25519", () => t.mock.method(globalThis.crypto.subtle, "importKey", async () => { throw new DOMException("Unrecognized name.", "NotSupportedError"); }));
  await without("webcrypto", () => t.mock.getter(globalThis.crypto, "subtle", () => undefined));
});

test("a statement holds from its day to its last day, and with none on its day only", () => {
  const offer = { day: "2026-12-07", validUntil: "2026-12-09" };
  assert.deepEqual(["2026-12-06", "2026-12-07", "2026-12-09", "2026-12-10"].map((d) => holdsOn(offer, d)), [false, true, true, false]);
  assert.deepEqual(["2026-12-06", "2026-12-07", "2026-12-08"].map((d) => holdsOn({ day: "2026-12-07" }, d)), [false, true, false]);
});

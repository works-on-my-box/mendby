// Signed statements: who gave the terms on a receipt.
//
// A party may sign what it states. The statement is JSON text:
//
//   { "format": "accord-signed/1", "party": "<its id>", "sample": true (a demonstration party),
//     "day": "YYYY-MM-DD", "validUntil": "YYYY-MM-DD" (optional), "terms": [ ... ],
//     "licence": "<the number it declares>" (optional), "about": { ... } (optional) }
//
// day is the date the party gives its statement; it writes that date itself. The statement holds
// from that day to validUntil, and on that day only when it names no validUntil. terms are the
// party's terms as it gave them, with no private term and no credential: whoever builds the deal
// finds a credential in a register. licence is the number the party declares for itself. about
// says what the terms are for, in fields the receipt's subject must carry with the same values.
// The party signs the exact text with Ed25519 and gives { statement, sig }, sig in base64url. In a
// deal and on a receipt the two are the party's field "signed", inside what the receipt's hash
// covers.
//
// A signature is checked with the party's public keys, which the party publishes in
// /.well-known/accord-party.json as "keys": [{ "kty": "OKP", "crv": "Ed25519", "x": "..." }].
// Whoever checks decides which site a party id stands for and reads the keys there: a receipt
// never says where its parties' keys are. A good signature shows that whoever holds that site's
// key stated these terms, with that date on them. It does not show that the site is a real
// business, that the key was not taken, that the date is the day it signed, or that the party
// would say the same again now.

import { canonicalJson } from "./canonical.js";

export const SIGNED_FORMAT = "accord-signed/1";
const ED = "Ed25519";
const isDate = (s) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
// 64 bytes in base64url: 86 characters, the last one with no spare bits set.
const SIG = /^[A-Za-z0-9_-]{85}[AQgw]$/;
const fromBase64Url = (text) => Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
// The public key of the first test of RFC 8032: importing it shows whether Ed25519 is known here.
const TEST_KEY = { kty: "OKP", crv: ED, x: "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo" };
let known = null;

// Whether this browser or runtime can check Ed25519 signatures. Asked once. Never throws: a page
// that is not served over https has no crypto.subtle at all.
export function canCheckSignatures() {
  known ??= Promise.resolve().then(() => globalThis.crypto.subtle.importKey("jwk", TEST_KEY, ED, false, ["verify"])).then(() => true, () => false);
  return known;
}

// The statement of { statement, sig } as an object, read without any key: null when the text is
// not a statement of this format.
export function readStatement(signed) {
  if (!signed || typeof signed.statement !== "string" || typeof signed.sig !== "string") return null;
  let s;
  try {
    s = JSON.parse(signed.statement);
  } catch {
    return null;
  }
  const fits = isObject(s) && s.format === SIGNED_FORMAT && typeof s.party === "string" && isDate(s.day)
    && (s.validUntil === undefined || isDate(s.validUntil)) && Array.isArray(s.terms)
    && (s.sample === undefined || typeof s.sample === "boolean") && (s.licence === undefined || typeof s.licence === "string")
    && (s.about === undefined || isObject(s.about));
  return fits ? s : null;
}

// Whether one of the keys made the signature of { statement, sig }. A key or a signature that is
// not well formed counts as one that does not fit.
export async function madeBy(signed, keys) {
  if (!signed || typeof signed.statement !== "string" || typeof signed.sig !== "string" || !SIG.test(signed.sig) || !Array.isArray(keys)) return false;
  const sig = fromBase64Url(signed.sig);
  const text = new TextEncoder().encode(signed.statement);
  for (const key of keys) {
    try {
      const imported = await globalThis.crypto.subtle.importKey("jwk", { kty: "OKP", crv: ED, x: key?.x }, ED, false, ["verify"]);
      if (await globalThis.crypto.subtle.verify(ED, imported, sig, text)) return true;
    } catch {
      // not a key of this kind: the next one
    }
  }
  return false;
}

// The statement as an object when one of the keys signed it; null otherwise.
export async function readSigned(signed, keys) {
  const statement = readStatement(signed);
  return statement && await madeBy(signed, keys) ? statement : null;
}

// Whether a statement holds on a day: from its day to its validUntil, or on its day only.
export const holdsOn = (statement, day) => statement.day <= day && day <= (statement.validUntil ?? statement.day);

// Terms in one form for comparing: slots once each and in time order, the terms in a fixed order.
// onReceipt: an offer's credential is left out, the party never states it. A term that is not
// well formed is compared as it is.
function stated(terms, onReceipt) {
  return canonicalJson(terms.map((term) => {
    if (term?.kind !== "offer" || !Array.isArray(term.windows)) return canonicalJson(term ?? null);
    const { credential, ...own } = term;
    const offer = onReceipt || credential === undefined ? own : term;
    return canonicalJson({ ...offer, windows: [...new Set(term.windows)].sort() });
  }).sort());
}

// Why a statement is not this party's statement of this receipt, read from the receipt alone, or
// null when it is: "party", "sample", "terms", "licence", "about", "day". "licence": an offer of a
// party that declares a number has another one next to it, or none.
function misfit(statement, party, receipt) {
  if (statement.party !== party.id) return "party";
  if (Boolean(statement.sample) !== (party.sample === true)) return "sample";
  if (stated(statement.terms, false) !== stated(party.terms, true)) return "terms";
  if (statement.licence !== undefined && party.terms.some((t) => t?.kind === "offer" && t.credential?.number !== statement.licence)) return "licence";
  const subject = isObject(receipt.subject) ? receipt.subject : {};
  for (const [key, value] of Object.entries(statement.about ?? {})) {
    if (!Object.hasOwn(subject, key) || canonicalJson(subject[key]) !== canonicalJson(value)) return "about";
  }
  return holdsOn(statement, receipt.asOf) ? null : "day";
}

// The signatures on a receipt: one entry for each party.
//   keysFor(id) -> the public keys of the site that stands for this id; null when no site is
//   known for it; it may throw when the site's file could not be read.
// Each entry: { party, answers, state, ... }. answers: the party gave an offer or an access
// answer, the terms a signature is for.
//   "signed"    one of the site's keys signed a statement that is this party's statement of this
//               receipt: its id, its sample mark, exactly its terms, its licence number, a subject
//               that carries what the statement is about, and a day on which it held; day, validUntil
//   "unsigned"  the party's entry has no signature; signs: its site publishes keys (true or
//               false), or why: "unread" when that could not be read
//   "unchecked" a statement that fits the receipt, and no way to check its signature; why:
//               "no-site" (no site known for the id), "unread" (the site's keys could not be
//               read), "platform" (no Ed25519 here)
//   "bad"       why: "format" (not a statement), or as misfit() gives it, both seen with no key at
//               all; "signature" (none of the site's keys made it); day, validUntil when read
export async function checkSignatures(receipt, keysFor = async () => null) {
  const able = await canCheckSignatures();
  const out = [];
  for (const party of Array.isArray(receipt?.parties) ? receipt.parties : []) {
    if (!isObject(party) || !Array.isArray(party.terms)) continue;
    const entry = { party: party.id, answers: party.terms.some((t) => t?.kind === "offer" || t?.kind === "access") };
    const statement = party.signed === undefined ? null : readStatement(party.signed);
    const days = statement ? { day: statement.day, validUntil: statement.validUntil ?? statement.day } : {};
    const why = party.signed === undefined ? null : !statement ? "format" : misfit(statement, party, receipt);
    if (why) {
      out.push({ ...entry, state: "bad", why, ...days });
      continue;
    }
    let keys = null;
    let unread = false;
    try {
      keys = await keysFor(party.id);
    } catch {
      unread = true;
    }
    if (party.signed === undefined) out.push({ ...entry, state: "unsigned", ...(unread ? { why: "unread" } : { signs: Array.isArray(keys) && keys.length > 0 }) });
    else if (!Array.isArray(keys)) out.push({ ...entry, state: "unchecked", why: unread ? "unread" : "no-site", ...days });
    else if (!able) out.push({ ...entry, state: "unchecked", why: "platform", ...days });
    else if (await madeBy(party.signed, keys)) out.push({ ...entry, state: "signed", ...days });
    else out.push({ ...entry, state: "bad", why: "signature", ...days });
  }
  return out;
}

// The receipt check in words, for the page and for Node: recompute the hash of the receipt,
// compare it with the hash the other side showed, run the solver again on the receipt's own
// data, and check who signed the terms on it, when whoever checks gives the parties' keys. The
// same module runs in the browser and in Node. On the page ./accord/ and ./place.js, the words for a
// place in a building (site/public/js/place.js), sit next to it (kit/build.mjs puts them there);
// kit/check.mjs passes both in instead.

const HASH = /^[0-9a-f]{64}$/;
// A receipt is a few KB. The solver's work grows much faster than the text: a long one, which
// anybody can put into a link, would hold the page for minutes.
const MAX_TEXT = 65_536;
const MAX_BOOKING = 4_096; // a booking is one statement: about a fifth of this

// What the check comes to, by name: a page may say it in its own words (outcome in the result).
const VERDICTS = {
  refused: "The receipt does not check out.",
  bad: "The receipt does not check out.",
  "no-booking": "What came next to this receipt is not a signed booking.",
  "stranger-booking": "The booking next to this receipt is not signed by its contractor's site.",
  "other-booking": "The booking next to this receipt is for another receipt, visit or address.",
  booked: "The receipt checks out, and the contractor's site signed the booking for it.",
  unsigned: "The choice follows from this receipt's data, but not every party's terms are signed with a key you gave.",
  unread: "The choice follows from this receipt's data. Its signatures were not checked: a party's keys could not be read.",
  platform: "The choice follows from this receipt's data. Its signatures were not checked: there is no Ed25519 here.",
  missing: "The choice follows from this receipt's data, but a party you named is not on it.",
  "no-hash": "The choice follows from this receipt's data. Paste the hash you were shown to check that it is the same receipt.",
  link: "The choice follows from this receipt's data. Its hash came in the same link: compare it with the one you were shown.",
  unchecked: "The receipt checks out. Its signatures were not checked.",
  good: "The receipt checks out.",
};
const TONES = { good: "yes", unchecked: "yes", booked: "yes", refused: "no", bad: "no", "no-booking": "no", "stranger-booking": "no", "other-booking": "no" };
const AGAINST = { format: "no-booking", stranger: "stranger-booking", other: "other-booking" }; // by the booking's state
const result = (outcome, rest) => ({ ok: TONES[outcome] === "yes", outcome, verdict: VERDICTS[outcome], tone: TONES[outcome] ?? "", ...rest });
const refuse = (line) => result("refused", { lines: [line] });

// text: the receipt as JSON text; expected: the SHA-256 hash the other side showed (optional);
// accord: the Accord module, by default ./accord/index.js next to this file; and
//   fromLink  the hash came in one link with the receipt. Whoever writes a link writes both, so
//             such a hash only shows that the two belong together: the check never says of it
//             that the receipt checks out.
//   keysFor   (id) -> the public keys of the site that stands for this party; null when none is
//             known for it; it throws when the site's file could not be read. With it the
//             receipt checks out only when every party that gave an offer or an answer is signed
//             with one of its keys: anything else is not shown, whatever it is. Where the keys
//             come from is the checker's choice: a receipt never says where they are.
//   named     the ids the checker named: each must be on the receipt, and signed.
//   sample    { sha256, keys }, the kit's sample receipt (readSample below). The receipt with
//             that hash, and no other, is checked with those keys, which are examples that
//             anyone can read, and not with keysFor.
//   booking   { text, bookedStatement, wholeBuilding }, the booking of the visit that its contractor's
//             site signed, as text (checkBooking below). With one the receipt checks out only when it
//             is for this receipt and one of that site's keys signed it. The contractor signed the
//             receipt's hash in it, so no other hash is needed then to compare with.
//   placeWords  (apartment) -> where that is in the building, in words; by default the one in ./place.js.
// Without any keys the signatures are not checked, and the verdict says so. Terms on the receipt
// that are not the ones in the statement next to them fail it with keys and without.
export async function checkReceipt(text, expected = "", accord, options = {}) {
  const modules = accord ?? await import("./accord/index.js");
  const placeWords = options.placeWords ?? (await import("./place.js")).placeWords;
  try {
    return await check(text, expected, modules, { ...options, placeWords });
  } catch (error) {
    return refuse(`This receipt cannot be read: ${error.message}`);
  }
}

// Whether a contractor's site signed the booking of exactly the visit on this receipt. What it signs is
// worked out from the receipt and compared whole: the receipt's hash, the offer, the time, the price
// and the license, the address, the apartment and the violation, and the tenant's signed answer.
//   text     the booking, { statement, sig } as JSON text, as the contractor's window gave it back
//   receipt  the receipt, an object
//   keysFor  as in checkReceipt; without it the signature is not checked
//   bookedStatement, wholeBuilding   what a contractor signs for a booking (parties/lib/offer-line.js),
//            and whether an apartment on a receipt stands for the whole building, which a booking gives
//            as null (site/public/js/nyc-copy.js); from the caller, as accord is
// Gives { state, party, said }: the contractor's id on the receipt and the statement, once it is one.
//   "signed"     one of the site's keys signed the booking of this visit
//   "format"     it is not a booking
//   "stranger"   none of the site's keys made the signature
//   "other"      it is for another receipt, visit or address; differs: the fields that are not this
//                receipt's
//   "unchecked"  it is for this receipt, and nobody checked who signed it; why: "no-keys" (no keysFor),
//                "no-site", "unread" or "platform", as checkSignatures gives them
export async function checkBooking(text, receipt, { keysFor = null, bookedStatement, wholeBuilding, accord = null }) {
  const { canCheckSignatures, canonicalJson, madeBy, sha256Hex } = accord ?? await import("./accord/index.js");
  const { decision, subject } = receipt;
  const parties = Array.isArray(receipt.parties) ? receipt.parties : [];
  const party = decision?.party;
  const signed = readBooking(text);
  if (!signed) return { state: "format", party };
  const said = JSON.parse(signed.statement);

  let made = null;
  let why = "no-keys";
  if (keysFor) {
    try {
      const keys = await keysFor(party);
      why = !Array.isArray(keys) ? "no-site" : "platform";
      if (Array.isArray(keys) && await canCheckSignatures()) made = await madeBy(signed, keys);
    } catch {
      why = "unread";
    }
  }
  if (made === false) return { state: "stranger", party, said };

  const terms = (p) => (Array.isArray(p?.terms) ? p.terms : []);
  const contractor = parties.find((p) => p?.id === party);
  const { building, violation } = subject ?? {};
  const apartment = wholeBuilding(violation?.apartment) ? null : violation.apartment;
  // Whatever is not on the receipt as it should be is left out, and so equals nothing that was signed.
  const own = await bookedStatement({ id: party, sample: contractor?.sample }, {
    offer: { offerId: decision?.offer, usd: decision?.usd, licence: terms(contractor).find((t) => t?.id === decision?.offer)?.credential?.number },
    window: decision?.window,
    receiptSha256: await sha256Hex(canonicalJson(receipt)),
    place: { address: building?.address, apartment, violation: violation?.id },
    door: apartment === null ? null : parties.find((p) => terms(p).some((t) => t?.kind === "access"))?.signed ?? null,
  }, said.day).catch(() => ({}));
  const form = (value) => { try { return canonicalJson(value); } catch { return null; } };
  const differs = [...new Set([...Object.keys(own), ...Object.keys(said)])].filter((key) => form(said[key]) === null || form(said[key]) !== form(own[key])).sort();
  if (differs.length) return { state: "other", party, differs, said };
  return made ? { state: "signed", party, said } : { state: "unchecked", party, why, said };
}

// { statement, sig } from the text of a booking, when it is exactly that and the statement is one of a
// booking, with a day that is in the calendar; null for anything else.
function readBooking(text) {
  if (text.length > MAX_BOOKING) return null;
  try {
    const signed = JSON.parse(text);
    if (Object.keys(signed).sort().join() !== "sig,statement") return null;
    const { format, day } = JSON.parse(signed.statement);
    return format === "accord-booked/1" && typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day) && new Date(`${day}T00:00:00Z`).toISOString().startsWith(day) ? signed : null;
  } catch {
    return null;
  }
}

async function check(text, expected, accord, { fromLink = false, keysFor = null, named = [], sample = null, booking = null, placeWords }) {
  const { SOLVER_VERSION, checkSignatures, verifyReceipt } = accord;
  if (text.length > MAX_TEXT) return refuse("This receipt is too large to check.");
  let receipt;
  try {
    receipt = JSON.parse(text);
  } catch (error) {
    return refuse(`This is not JSON: ${error.message}`);
  }
  if (!receipt || typeof receipt !== "object" || Array.isArray(receipt)) return refuse("This is not a receipt: expected a JSON object.");
  const want = String(expected ?? "").trim().toLowerCase();
  if (want && !HASH.test(want)) return refuse("The hash to compare must be 64 hex characters.");

  const r = await verifyReceipt(receipt, want);
  const bySample = Boolean(sample) && r.sha256 === sample.sha256;
  const keys = bySample ? async (id) => (Object.hasOwn(sample.keys, id) ? sample.keys[id] : null) : keysFor;
  const signatures = await checkSignatures(receipt, keys ?? undefined);
  const booked = booking && await checkBooking(booking.text, receipt, { ...booking, keysFor: keys, accord });
  const lines = [`SHA-256 of this receipt: ${r.sha256}`];
  lines.push(!want ? "No hash given to compare with."
    : !fromLink ? `Same as the hash you have: ${r.hashMatches ? "yes" : "no, the receipt was changed or it is another receipt"}`
      : r.hashMatches ? "The hash in the link is this receipt's. It came with the receipt, so compare it with the one you were shown."
        : "The hash in the link is not this receipt's: the receipt was changed, or it is another one.");
  // Parties the receipt itself marks as demonstrations: the mark is inside what is hashed.
  const parties = Array.isArray(receipt.parties) ? receipt.parties : [];
  const samples = parties.filter((p) => p?.sample === true).map((p) => p.id);
  if (samples.length) lines.push(`Sample parties (demonstrations, not real businesses or households): ${samples.join(", ")}.`);
  lines.push(r.sameSolver ? `Solver: ${receipt.solver}, the one this check runs.` : `Solver: ${receipt.solver ?? "not named"}; this check runs ${SOLVER_VERSION}.`);
  for (const a of r.assumed) {
    lines.push(`${a.party}'s ${a.kind} is private and not on the receipt; checked with the lowest value that allows the choice, $${a.usd}.`);
  }
  lines.push(`The choice follows from the receipt's own data: ${r.choiceFollows ? "yes" : "no"}`);
  if (r.reason) lines.push(r.reason);

  // Who must be signed: whoever gave an offer or an answer, and whoever the checker named. A
  // named party whose answer was taken out of its entry gave none, and counts as not signed.
  const must = signatures.filter((s) => s.answers || named.includes(s.party));
  const missing = named.filter((id) => !parties.some((p) => p?.id === id));
  if (bySample) lines.push("This sample is signed with the example keys of the source, which anyone can read: its signatures show how the check works, not who signed.");
  lines.push(...signatureLines(signatures, must, Boolean(keys), receipt.asOf), ...missing.map((id) => `${id} is not on this receipt.`));
  // Where in the building the work is, in words; what is no text at all is quoted, and so is the apartment that a
  // receipt with no violation does not have.
  const place = (at) => (at && (at.apartment == null || typeof at.apartment === "string") ? placeWords(at.apartment) : `apartment ${written(at?.apartment)}`);
  if (booked) lines.push(bookingLine(booked, place));
  // Where the work is: on a receipt it stands in its subject, which no party signs.
  const { building, violation } = receipt.subject ?? {};
  if (booked?.state !== "signed" && (building?.address || violation?.id)) {
    lines.push(`Nobody signed the address and the violation on this receipt: ${written(building?.address)}, ${place(violation)}, violation ${written(violation?.id)}. A booking signed by the contractor's site covers them.`);
  }
  // A party that gave conditions and no offer or answer, such as the owner, need not be signed, and
  // the check does not know what its conditions were, or whether there were any: whoever checks
  // compares them.
  if (keys) {
    const isAnswer = (kind) => kind === "offer" || kind === "access";
    let conditions = false;
    for (const { id, signed, terms } of parties.filter((p) => Array.isArray(p?.terms))) {
      const kinds = [...new Set(terms.map((t) => String(t?.kind)))].sort();
      conditions ||= !kinds.every(isAnswer);
      if (signed === undefined && kinds.length && !kinds.some(isAnswer)) lines.push(`Nobody signs the terms of ${id} (${kinds.join(", ")}): compare them with what you know.`);
    }
    if (!conditions) lines.push("No party on this receipt sets a condition, such as a limit or a deadline.");
  }

  const d = receipt.decision;
  if (d && typeof d === "object") lines.push(`On the receipt: ${d.party}, offer ${d.offer}, ${written(d.window)}, $${d.usd}.`);
  // The work goes on after the slot: what was agreed, and what a yes was given for, is the slot alone.
  const later = r.choiceFollows && parties.flatMap((p) => p.terms).find((t) => t.kind === "offer" && t.id === d.offer).finishDays;
  if (later) lines.push(`By that offer the work is finished ${later} day${later === 1 ? "" : "s"} after the day of that slot. No later visit is on this receipt: a yes on it is for the slot it names only.`);
  for (const { party, date } of r.choiceFollows ? d.deadlines.filter((x) => x.overdueDays) : []) {
    lines.push(`The date of ${party}, ${date}, was past on the day of the receipt: it cut nothing off, and the earliest finish was taken.`);
  }
  if (r.recomputed && !r.choiceFollows) {
    const c = r.recomputed;
    lines.push(`The solver picks: ${c.party}, offer ${c.offer}, ${c.window}, $${c.usd}.`);
  }

  // The first that applies. The receipt checks out when it is the receipt with the hash you were
  // shown, or that the contractor's site signed in the booking, its choice follows from its data and,
  // with keys, every party in must is signed and every party named is there.
  const some = (test) => must.some(test);
  const outcome = signatures.some((s) => s.state === "bad") ? "bad"
    : !r.choiceFollows || (want && !r.hashMatches) ? "refused"
      : AGAINST[booked?.state] ? AGAINST[booked.state]
        : keys && some((s) => s.state === "unsigned" || s.why === "no-site") ? "unsigned"
          : keys && some((s) => s.why === "unread") ? "unread"
            : keys && some((s) => s.why === "platform") ? "platform"
              : missing.length ? "missing"
                : booked?.state === "signed" ? "booked"
                  : !want ? "no-hash"
                    : fromLink ? "link"
                      : !keys && (booked || signatures.some((s) => s.state !== "unsigned")) ? "unchecked" : "good";
  return result(outcome, { ...r, expected: want || null, samples, signatures, bySample, booking: booked, lines });
}

function bookingLine({ state, party, said, differs }, place) {
  if (state === "format") return "The booking is not { statement, sig } with a statement of the format accord-booked/1.";
  if (state === "stranger") return `The booking: none of the keys given for ${party} made its signature.`;
  if (state === "other") return `The booking is for another receipt, visit or address. Not this receipt's: ${differs.join(", ")}.`;
  if (state === "unchecked") return "The booking is for this receipt, and its signature was not checked.";
  const { address, apartment, violation } = said.place;
  return `Booked: ${party} signed on ${said.day} the booking of offer ${said.offer} for this receipt, ${said.window}, $${said.usd}, at ${address}, ${apartment === null ? "not in an apartment" : place(said.place)}, violation ${violation}`
    + `${said.door ? `, on the signed answer of ${said.door.party}, dated ${said.door.day}` : ""}.`;
}

// A day or a time as the receipt writes it; what is no text at all is quoted.
const written = (value) => (typeof value === "string" ? value : `"${JSON.stringify(value) ?? ""}"`);

const ILL_FITTING = {
  signature: () => "none of the keys given for it made it.",
  party: () => "the statement is another party's.",
  sample: () => "the statement and the receipt disagree on whether it is a sample.",
  terms: () => "the receipt gives other terms than it signed.",
  licence: () => "the receipt gives it another licence number than it signed.",
  about: () => "the receipt's subject does not carry what the statement is about.",
  day: (s, asOf) => `the statement is dated ${s.day} and holds to ${s.validUntil}, and the receipt is of ${written(asOf)}.`,
};

// What the check says of the signatures: a line for each party of which there is something to
// say, then the parties that share a line. must: the signatures the verdict asks for.
function signatureLines(signatures, must, withKeys, asOf) {
  const lines = [];
  for (const s of signatures) {
    if (s.state === "signed") lines.push(`Signed by ${s.party}, dated ${s.day}, holding to ${s.validUntil}: its terms on the receipt are the ones it signed.`);
    if (s.state === "bad") lines.push(s.why === "format" ? `${s.party}: what it signed is not a statement of terms.` : `${s.party}: the signature does not fit: ${ILL_FITTING[s.why](s, asOf)}`);
    if (s.state === "unsigned" && s.signs) lines.push(`${s.party} publishes keys, and its terms on this receipt are not signed.`);
    if (s.state === "unsigned" && s.why === "unread") lines.push(`${s.party}: its terms are not signed, and its keys could not be read.`);
    if (s.state === "unchecked" && s.why === "unread") lines.push(`${s.party}: its keys could not be read, so its signature was not checked.`);
  }
  const ids = (list) => list.map((s) => s.party).join(", ");
  const noSite = signatures.filter((s) => s.why === "no-site");
  if (!withKeys) {
    if (signatures.every((s) => s.state === "unsigned")) lines.push("No signed terms on this receipt: it does not show who gave them.");
    if (noSite.length) lines.push(`Signed terms on this receipt, not checked: ${ids(noSite)}.`);
    return lines;
  }
  const unsigned = must.filter((s) => s.state === "unsigned" && !s.signs && !s.why);
  if (unsigned.length) lines.push(`Not signed: ${ids(unsigned)}.`);
  if (noSite.length) lines.push(`Signed, and no keys given for: ${ids(noSite)}.`);
  if (signatures.some((s) => s.why === "platform")) lines.push("This runtime cannot check Ed25519 signatures.");
  return lines;
}

// The sample receipt's hash and the example keys that signed it, from the files next to this one
// on a check page; null when they cannot be read: then no receipt is taken for the sample.
export async function readSample() {
  try {
    const read = async (file) => {
      const response = await fetch(new URL(file, import.meta.url));
      if (!response.ok) throw new Error(`${file}: HTTP ${response.status}`);
      return response.text();
    };
    const [sha256, keys] = await Promise.all([read("./sample-receipt.sha256"), read("./sample-keys.json")]);
    return { sha256: sha256.trim(), keys: JSON.parse(keys) };
  } catch {
    return null;
  }
}

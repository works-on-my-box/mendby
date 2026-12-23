// The receipt check in words, for the page and for Node: recompute the hash of the receipt,
// compare it with the hash the other side showed, run the solver again on the receipt's own
// data, and check who signed the terms on it, when whoever checks gives the parties' keys. The
// same module runs in the browser and in Node. On the page ./accord/ sits next to it
// (kit/build.mjs puts it there); kit/check.mjs passes the Accord code in instead.

const HASH = /^[0-9a-f]{64}$/;
// A receipt is a few KB. The solver's work grows much faster than the text: a long one, which
// anybody can put into a link, would hold the page for minutes.
const MAX_TEXT = 65_536;

// What the check comes to, by name: a page may say it in its own words (outcome in the result).
const VERDICTS = {
  refused: "The receipt does not check out.",
  bad: "The receipt does not check out.",
  unsigned: "The choice follows from this receipt's data, but not every party's terms are signed with a key you gave.",
  unread: "The choice follows from this receipt's data. Its signatures were not checked: a party's keys could not be read.",
  platform: "The choice follows from this receipt's data. Its signatures were not checked: there is no Ed25519 here.",
  missing: "The choice follows from this receipt's data, but a party you named is not on it.",
  "no-hash": "The choice follows from this receipt's data. Paste the hash you were shown to check that it is the same receipt.",
  link: "The choice follows from this receipt's data. Its hash came in the same link: compare it with the one you were shown.",
  unchecked: "The receipt checks out. Its signatures were not checked.",
  good: "The receipt checks out.",
};
const TONES = { good: "yes", unchecked: "yes", refused: "no", bad: "no" };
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
// Without any keys the signatures are not checked, and the verdict says so. Terms on the receipt
// that are not the ones in the statement next to them fail it with keys and without.
export async function checkReceipt(text, expected = "", accord, options = {}) {
  const modules = accord ?? await import("./accord/index.js");
  try {
    return await check(text, expected, modules, options);
  } catch (error) {
    return refuse(`This receipt cannot be read: ${error.message}`);
  }
}

async function check(text, expected, { SOLVER_VERSION, checkSignatures, verifyReceipt }, { fromLink = false, keysFor = null, named = [], sample = null }) {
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
  if (r.recomputed && !r.choiceFollows) {
    const c = r.recomputed;
    lines.push(`The solver picks: ${c.party}, offer ${c.offer}, ${c.window}, $${c.usd}.`);
  }

  // The first that applies. The receipt checks out when it is the receipt with the hash you were
  // shown, its choice follows from its data and, with keys, every party in must is signed and
  // every party named is there.
  const some = (test) => must.some(test);
  const outcome = signatures.some((s) => s.state === "bad") ? "bad"
    : !r.choiceFollows || (want && !r.hashMatches) ? "refused"
      : keys && some((s) => s.state === "unsigned" || s.why === "no-site") ? "unsigned"
        : keys && some((s) => s.why === "unread") ? "unread"
          : keys && some((s) => s.why === "platform") ? "platform"
            : missing.length ? "missing"
              : !want ? "no-hash"
                : fromLink ? "link"
                  : !keys && signatures.some((s) => s.state !== "unsigned") ? "unchecked" : "good";
  return result(outcome, { ...r, expected: want || null, samples, signatures, bySample, lines });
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

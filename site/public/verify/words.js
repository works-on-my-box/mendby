// What the receipt check page says: the result of the Accord kit's check (check.js) in a
// visitor's words. The verdict; where the work is, by the receipt; which parties are samples;
// whether it is the receipt you were shown; the owner's limit as the check took it; whether the
// visit follows from the receipt and who signed the answers it follows from; the booking, when one
// came with the receipt; what no signature on it shows; and the visit.
import { VALID_LICENSE_STATUSES, placeOf, wholeBuilding } from "../js/nyc-copy.js";
import { plain } from "../js/plain.js";
import { PARTNERS, SITE_NAME } from "../js/site-config.js";
import { day, hoursLong, time, timeRange } from "../js/when.js";

// What stands on the receipt where this page has no words of its own for it: as it is, in quotes.
const quoted = (value) => `"${typeof value === "string" ? value : JSON.stringify(value) ?? ""}"`;
const partnerOf = (id) => PARTNERS.find((p) => p.id === id);
const nameOf = (id) => partnerOf(id)?.name.replace(/^Sample /, "") ?? quoted(id);
const list = (names) => (names.length < 3 ? names.join(" and ") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);
// A day or a time in words; one that is not in the calendar or on the clock is quoted.
const isDay = (value) => typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) && new Date(`${value}T00:00:00Z`).getUTCDate() === Number(value.slice(8));
const isTime = (value) => typeof value === "string" && isDay(value.slice(0, 10)) && /^T([01]\d|2[0-3]):[0-5]\d$/.test(value.slice(10));
const dated = (date) => (isDay(date) ? day(date, { year: true }) : quoted(date));
const timed = (window) => (isTime(window) ? time(window, { year: true }) : quoted(window));
// The hours of a visit as an offer or an answer line can carry them (offer-line.js).
const isHours = (value) => Number.isInteger(value) && value >= 1 && value <= 99;
// Where in the building, by the city's apartment field: "apartment 11E", "2nd floor", "basement".
const placed = (apartment) => {
  if (apartment != null && typeof apartment !== "string") return quoted(apartment);
  const place = placeOf(plain(apartment ?? ""));
  return place.whole ? "common parts of the building" : place.label[0].toLowerCase() + place.label.slice(1);
};

// The check's outcomes that this page says in its own words. For the others the check's verdict
// says it, and a receipt with no tenant's answer on it has a verdict of its own (below).
const VERDICTS = {
  bad: "The receipt does not check out: a signature on it does not fit.",
  unsigned: "The visit follows from this receipt, but not every answer on it is signed.",
  unread: "The visit follows from this receipt. Its signatures could not be checked just now.",
  platform: "The visit follows from this receipt. This browser cannot check its signatures.",
  link: "The visit follows from this receipt, and each site signed its own answer. Nobody has signed the address and the violation on it yet: a booking signed by the contractor's site covers them.",
};
// The same under every other verdict of a receipt that came with no booking.
const NOT_SIGNED_YET = "Nobody has signed the address and the violation on this receipt yet: a booking signed by the contractor's site covers them.";
const NO_TENANT = "The visit follows from this receipt, but no tenant's answer is on it.";
const NOT_OURS = `The visit follows from this receipt, but the owner's terms on it are not the ones ${SITE_NAME} works with: a limit, the violation's deadline and a valid license.`;
const NO_LENGTH = `The visit follows from this receipt, but an offer on it does not say how long the visit takes or that it finishes the work. ${SITE_NAME} takes no such offer.`;
const NO_DOOR_LENGTH = `The visit follows from this receipt, but the tenant's answer on it does not say how long a visit its yes covers. ${SITE_NAME} takes no such answer.`;

// Whether the terms on a receipt are the ones this site makes a visit from (repair.js). Nobody signs
// the owner's, so nothing but this rule shows that one was taken off or changed: the owner has a
// limit, the deadline the contractors were told, which is the violation's, and a valid license, and
// nothing else; next to the owner stand this site's partners only, with offers and answers only.
function ourTerms({ subject }, parties) {
  const owner = parties.find((p) => p.id === "owner")?.terms ?? [];
  const { maxPrice, deadline, credential } = Object.fromEntries(owner.map((t) => [t.kind, t]));
  return owner.length === 3 && Boolean(maxPrice && deadline && credential)
    && deadline.date === subject?.correctBy && (!subject.violation || subject.violation.correctBy === subject.correctBy)
    && credential.statuses.length === VALID_LICENSE_STATUSES.length && VALID_LICENSE_STATUSES.every((s) => credential.statuses.includes(s))
    && parties.every((p) => p.id === "owner" || (partnerOf(p.id) && p.terms.every((t) => t.kind === "access" || (t.kind === "offer" && t.credential))));
}

// The words for an offer or a tenant's answer that this site would not have taken: it agrees one visit,
// whose hours the contractor signed, that finishes the work, and the tenant's yes is for visits up to
// the hours that the tenant's page signed. null when every one of them is such.
function noLength(terms) {
  if (terms.some((t) => t.kind === "offer" && !finishesInOneVisit(t))) return NO_LENGTH;
  return terms.some((t) => t.kind === "access" && t.maxHours === undefined) ? NO_DOOR_LENGTH : null;
}
const finishesInOneVisit = (offer) => isHours(offer.hours) && offer.finishDays === 0;

// result: what checkReceipt gave for the text, with the keys of the partner sites; fromLink: the
// receipt's hash came in the same link. Returns { verdict, tone, lines }; tone: "yes" (green),
// "no" (red) or "" (neither shown nor refuted).
export function checkWords(result, text, { fromLink = false } = {}) {
  // Not JSON, not a receipt, a hash that is not one: the check's own sentence says it.
  if (!result.sha256) return { verdict: result.verdict, tone: result.tone, lines: result.lines };
  const receipt = JSON.parse(text);
  const parties = Array.isArray(receipt.parties) ? receipt.parties : [];
  const terms = parties.flatMap((p) => p?.terms ?? []);
  // A violation of the whole building has no apartment door to ask about. One that the receipt
  // does not name is not taken for such: the answer would be missing with no word of it.
  const violation = receipt.subject?.violation;
  const noTenant = !terms.some((t) => t?.kind === "access");
  const whole = Boolean(violation) && wholeBuilding(violation.apartment);
  // The check itself has nothing against it: then this page's own questions, the terms first.
  const passed = ["no-hash", "link", "good", "booked"].includes(result.outcome);
  const own = !passed ? null : !ourTerms(receipt, parties) ? NOT_OURS : noLength(terms) ?? (noTenant && !whole ? NO_TENANT : null);
  const verdict = own ?? VERDICTS[result.outcome] ?? result.verdict;
  return { verdict, tone: own ? "" : result.tone, lines: linesOf(result, receipt, parties, { fromLink, noTenant, whole, verdict }) };
}

function linesOf(result, receipt, parties, { fromLink, noTenant, whole, verdict }) {
  const { booking } = result;
  const lines = [whatFor(receipt.subject)];
  if (!booking && lines[0] !== FOR_NOTHING && verdict !== VERDICTS.link) lines.push(NOT_SIGNED_YET);
  // The samples: those the receipt marks, and those this site knows as its own samples.
  const samples = parties.filter((p) => p?.sample === true || partnerOf(p?.id)?.sample);
  const hoursOf = (d) => parties.flatMap((p) => p?.terms ?? []).find((t) => t?.kind === "offer" && t.id === d.offer)?.hours;
  const when = (d) => (isTime(d.window) && isHours(hoursOf(d)) ? timeRange(d.window, hoursOf(d), { year: true }) : timed(d.window));
  const visit = (d) => `a visit by ${nameOf(d.party)}${samples.some((p) => p.id === d.party) ? " (sample site)" : ""} on ${when(d)}, for $${d.usd}`;
  if (samples.length) lines.push(sandbox(parties, samples));
  // A hash that came with the receipt shows nothing by itself, unless the contractor's site signed it.
  lines.push(result.expected && !fromLink ? `Same as the receipt you were shown: ${result.hashMatches ? "yes" : "no, it was changed or it is another receipt"}`
    : result.expected && !result.hashMatches ? "The hash in the link is not this receipt's: the receipt was changed, or it is another one."
      : booking?.state === "signed" ? `The hash ${short(result.sha256)} is in the booking that the contractor's site signed: it is the receipt that was booked.`
        : result.expected ? `The hash ${short(result.sha256)} came in the same link as the receipt, so it only shows that the two belong together. Compare it with the one in the contractor's window, or paste that one under Details.`
          : "No hash to compare with: paste the one you were shown under Details.");
  for (const a of result.assumed) {
    const whose = a.party === "owner" ? "The owner's limit" : `${nameOf(a.party)}'s limit`;
    if (a.kind === "maxPrice") lines.push(`${whose} is private and not on the receipt; the check took the lowest limit that allows this visit, $${a.usd}.`);
  }
  const known = receipt.format === "accord-receipt/1";
  if (known && result.sameSolver) {
    lines.push(`The visit follows from the receipt's own data: ${result.choiceFollows ? "yes" : "no"}`);
    if (result.choiceFollows) lines.push(whatItShows(result));
  }
  lines.push(...signatureLines(result, receipt.asOf, parties));
  const booked = booking && bookingLine(booking);
  if (booked && booked !== verdict) lines.push(booked);
  if (known) lines.push(...notShown(parties));
  if (known && noTenant) {
    lines.push(whole
      ? "No tenant's answer is on this receipt: the violation is for the whole building, so no apartment door was asked about."
      : "No tenant's answer is on this receipt.");
  }
  if (!result.choiceFollows) {
    lines.push(!known ? "This receipt is in a format the check does not know; see Details."
      : !result.sameSolver ? "This receipt was made by another version of the check; see Details."
      : /finds no agreement/.test(result.reason ?? "") ? "On the receipt's own data no visit fits."
        : /picks a different visit/.test(result.reason ?? "") ? "On the receipt's own data the check picks a different visit."
          : "The receipt's data is not complete; see Details.");
  }
  const d = receipt.decision;
  if (d?.party && d.window) lines.push(`On the receipt: ${visit(d)}.`);
  if (result.recomputed && !result.choiceFollows) lines.push(`The check picks: ${visit(result.recomputed)}.`);
  return lines;
}

// Where the work is, by the receipt's subject. The site that made the receipt wrote it there, and
// anybody who edits a receipt can write another: the line says whose words these are.
const FOR_NOTHING = "For: this receipt names no address and no violation.";
function whatFor(subject) {
  const { building, violation } = subject ?? {};
  const given = (value) => (typeof value === "string" && value.trim() ? plain(value) : value == null || value === "" ? null : quoted(value));
  const [address, id] = [given(building?.address), given(violation?.id)];
  if (!address && !violation) return FOR_NOTHING;
  return `For: ${[address ?? "no address", ...(violation ? [placed(violation.apartment)] : []), id ? `violation ${id}` : "no violation"].join(" · ")}, as the owner's site wrote it.`;
}

// The booking that came with the receipt, by its state (checkBooking in check.js): what its
// contractor's site signed, or why it stands for nothing.
function bookingLine({ state, party, said }) {
  if (state === "signed") {
    const { address, apartment } = said.place;
    return `Booked: a key of the site of ${nameOf(party)} signed this booking on ${dated(said.day)} for this receipt, ${timed(said.window)}, $${said.usd}, at ${plain(address)}, ${placed(apartment)}`
      + `${apartment === null ? ": no apartment door is part of it" : said.door ? ", with the tenant's signed yes" : ", with no answer of the tenant"}.`;
  }
  if (state === "stranger") return `The signature on the booking does not fit: no key that the site of ${nameOf(party)} publishes made it.`;
  if (state === "unchecked") return "The booking next to this receipt is for it, and its signature was not checked.";
  return state === "other" ? "The booking next to this receipt is for another receipt, visit or address." : "What came next to this receipt is not a signed booking.";
}

// The parties that are samples: with nobody but samples next to the owner, no real company or
// household has answered.
function sandbox(parties, marked) {
  const tenants = (p) => partnerOf(p.id)?.role === "tenant";
  const names = [...marked.filter((p) => !tenants(p)).map((p) => nameOf(p.id)), ...marked.filter(tenants).map(() => "the tenant")];
  const who = `${list(names)} ${names.length === 1 ? "is a sample site" : "are sample sites"}`;
  const ours = marked.every((p) => partnerOf(p.id)) && parties.every((p) => p?.role === "owner" || marked.includes(p));
  return ours ? `This receipt is from ${SITE_NAME}'s partner sandbox: ${who}. No real company or household gave these answers, and no one is coming.`
    : `On this receipt ${who}, not a real company or household.`;
}

// The hash as the contractor's window shows it: "1f56ebdb…739558ed".
const short = (sha256) => `${sha256.slice(0, 8)}…${sha256.slice(-8)}`;

// What the check shows of the answers the visit follows from: who gave them only where a
// signature was checked and fits.
function whatItShows({ signatures, bySample }) {
  const answers = signatures.filter((s) => s.answers);
  const signed = answers.filter((s) => s.state === "signed").length;
  if (!signed) return "The check shows that the visit follows from the answers on the receipt. It does not prove who gave them.";
  if (signed < answers.length) return "The check shows that the visit follows from the answers on the receipt. Who gave them is shown only for the signed ones.";
  return `The check shows that the visit follows from the answers on the receipt, and that each answer is signed with ${bySample
    ? "one of the example keys that come with this sample" : "a key its site publishes now"}.`;
}

// Whose signatures are on the receipt, party by party: those that gave an offer or an answer, and
// any other whose signature does not fit. A party this site does not know is quoted by its id: it
// is not named as a partner or as the tenant's page, whatever the receipt calls it. Under a signature
// that fits stands what it was given for: its terms on the receipt are the signed ones.
function signatureLines({ signatures, bySample }, asOf, parties) {
  const lines = bySample ? ["This sample is signed with the example keys of the source, which anyone can read: its signatures show how the check works, not who signed."] : [];
  for (const s of signatures) {
    const words = partnerOf(s.party)?.role === "tenant" ? TENANT : CONTRACTOR;
    const say = s.state === "bad" ? words.bad[s.why] ?? CONTRACTOR.bad[s.why]
      : !s.answers ? null
        : s.state === "signed" ? (bySample ? words.sample : words.signed)
          : s.state === "unsigned" ? (s.signs ? words.unsigned : s.why === "unread" ? words.unsignedUnread : words.nobody)
            : words[s.why];
    const terms = parties.filter((p) => p?.id === s.party).flatMap((p) => p.terms);
    if (say) lines.push(say(nameOf(s.party), s, asOf, terms.find((t) => t?.kind === "offer" || t?.kind === "access")));
  }
  if (signatures.some((s) => s.why === "platform")) lines.push("This browser cannot check signatures. Open this page in a current browser to check them.");
  return lines;
}

const NOBODY = (_, s) => `Not signed: nothing shows who gave the terms of ${quoted(s.party)}.`;
const NO_SITE = (_, s) => `Not checked: this site does not know a party ${quoted(s.party)}, so it has no key to check its signature with.`;
const CONTRACTOR = {
  signed: (name, s, asOf, offer) => `Signed: a key of the site of ${name} signed this offer, dated ${dated(s.day)}${finishesInOneVisit(offer) ? `: one visit of ${hoursLong(offer.hours)} that finishes the work` : ""}.`,
  sample: (name, s) => `Signed with the example key of ${name}: this offer, dated ${dated(s.day)}.`,
  unsigned: (name) => `Not signed: the site of ${name} signs its offers, and this one carries no signature. Nothing shows that the site gave it.`,
  unsignedUnread: (name) => `Not signed: this offer of ${name} carries no signature. The key file of its site could not be read just now.`,
  nobody: NOBODY,
  "no-site": NO_SITE,
  unread: (name) => `Not checked: the key file of the site of ${name} could not be read just now. Load this page again to try once more.`,
  bad: {
    format: (name) => `What the site of ${name} signed is not a statement of terms.`,
    signature: (name) => `The signature on the offer of ${name} does not fit: no key that its site publishes made it.`,
    party: (name) => `The signed statement next to the offer of ${name} is another party's.`,
    sample: (name) => `The receipt and the signed statement of ${name} disagree on whether it is a sample site.`,
    terms: (name) => `The receipt gives other terms for ${name} than its site signed.`,
    licence: (name) => `The receipt gives ${name} another license number than the one its site signed.`,
    about: (name) => `The site of ${name} signed this offer for other work, another borough or another deadline than this receipt names.`,
    day: (name, s, asOf) => `The offer of ${name} is dated ${dated(s.day)} and holds to ${dated(s.validUntil)}, and the receipt is of ${dated(asOf)}.`,
  },
};
const TENANT = {
  signed: (_, s, asOf, answer) => `Signed: a key of the tenant's page signed these answers, dated ${dated(s.day)}${isHours(answer.maxHours) ? `, for visits of up to ${hoursLong(answer.maxHours)}` : ""}.`,
  sample: (_, s) => `Signed with the example key of the tenant's page: these answers, dated ${dated(s.day)}.`,
  unsigned: () => "Not signed: the tenant's page signs its answers, and these carry no signature. Nothing shows that the page gave them.",
  unsignedUnread: () => "Not signed: these answers of the tenant's page carry no signature. Its key file could not be read just now.",
  nobody: NOBODY,
  "no-site": NO_SITE,
  unread: () => "Not checked: the key file of the tenant's page could not be read just now. Load this page again to try once more.",
  bad: {
    format: () => "What the tenant's page signed is not a statement of terms.",
    signature: () => "The signature on the tenant's answers does not fit: no key that the tenant's page publishes made it.",
    party: () => "The signed statement next to the tenant's answers is another party's.",
    sample: () => "The receipt and the signed statement of the tenant's page disagree on whether it is a sample page.",
    terms: () => "The receipt gives other answers than the tenant's page signed.",
    day: (_, s, asOf) => `The tenant's answers are dated ${dated(s.day)} and hold for that day only, and the receipt is of ${dated(asOf)}.`,
  },
};

// What no signature shows: the status of a licence, which whoever wrote the receipt found in the
// register, and an offer that is not there. A contractor of this site whose offer is not on the
// receipt is named: it may have been over the owner's limit, not taken, such as one whose work needs a
// second visit, or left off by hand.
function notShown(parties) {
  const offers = (p) => (Array.isArray(p?.terms) ? p.terms : []).filter((t) => t?.kind === "offer");
  const lines = [];
  if (parties.some((p) => offers(p).some((t) => t.credential))) lines.push("The license status on the receipt is not signed, and this check does not look it up again.");
  const absent = PARTNERS.filter((x) => x.role === "contractor" && !parties.some((p) => p?.id === x.id && offers(p).length));
  if (absent.length) {
    lines.push(`Not on this receipt: ${list(absent.map((p) => nameOf(p.id)))}. A receipt names the offers that were taken, were within the owner's limit and finish the work in one visit. `
      + "An answer left off a receipt leaves no trace on it.");
  }
  return lines;
}

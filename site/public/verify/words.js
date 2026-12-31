// What the receipt check page says: the result of the Accord kit's check (check.js) in a
// visitor's words. The verdict; under it four lines, what the receipt is for, the visit, the contractor with its
// price and the owner's limit, and who signed, with all that speaks against the receipt or is to be known before
// trusting it; and under Details in full what fits: the hash, the visit, each signature, the booking, the city's
// record and the licenses.
import { solve } from "./accord/index.js";
import { BORO_NAMES, NUMBER_HIDDEN, VALID_LICENSE_STATUSES, addDays, daysBetween, placeOf, wholeBuilding } from "../js/nyc-copy.js";
import { lineOf } from "../js/party-file.js";
import { plain } from "../js/plain.js";
import { DEMO_TAG, PARTNERS, SITE_NAME } from "../js/site-config.js";
import { day, hoursLong, time, timeRange } from "../js/when.js";
import { EARLIER, notPriced, pricedFor } from "./priced.js";
import { boroughIn } from "./records.js";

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
// The hours of a visit, and the days after it on which its work is finished, as an offer or an answer line
// can carry them (offer-line.js).
const isHours = (value) => Number.isInteger(value) && value >= 1 && value <= 99;
const isDays = (value) => Number.isInteger(value) && value >= 0 && value <= 99;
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
const NO_LENGTH = `The visit follows from this receipt, but an offer on it does not say how long the visit takes. ${SITE_NAME} takes no such offer.`;
const NO_DOOR_LENGTH = `The visit follows from this receipt, but the tenant's answer on it does not say how long a visit its yes covers. ${SITE_NAME} takes no such answer.`;
// In place of a green verdict when the copy does not have the violation, as with a good receipt once the city closes it, or
// cannot be read. A contractor signs the address of a booking as it was given to it, so its signature does not make up for that.
const NOT_COMPARED = "The signatures on this receipt fit. Its address and violation could not be compared with the city's record.";

// Whether the terms on a receipt are the ones this site makes a visit from (repair.js). Nobody signs
// the owner's, so nothing but this rule shows that one was taken off or changed: the owner has a
// limit, the deadline the contractors were told, which is the violation's, and a valid license, and
// nothing else; next to the owner stand this site's partners only, with offers and answers only. The
// owner of a late visit names no deadline, while the violation's has not passed (withDeadlineBack).
function ourTerms({ asOf, subject }, parties) {
  const owner = parties.find((p) => p.id === "owner")?.terms ?? [];
  const { maxPrice, deadline, credential } = Object.fromEntries(owner.map((t) => [t.kind, t]));
  return owner.length === (deadline ? 3 : 2) && Boolean(maxPrice && credential)
    && (deadline ? deadline.date === subject?.correctBy : isDay(subject?.correctBy) && subject.correctBy >= asOf) && (!subject.violation || subject.violation.correctBy === subject.correctBy)
    && credential.statuses.length === VALID_LICENSE_STATUSES.length && VALID_LICENSE_STATUSES.every((s) => credential.statuses.includes(s))
    && parties.every((p) => p.id === "owner" || (partnerOf(p.id) && p.terms.every((t) => t.kind === "access" || (t.kind === "offer" && t.credential))));
}

// A receipt of this site's terms on which the owner names no deadline: whether a visit on it finishes the work by
// the violation's date all the same. The owner can take a late visit only when none does (takeLate in repair.js).
// The offers on a receipt are within the owner's limit, so the one it stands for is left out of the question.
function withDeadlineBack({ asOf, subject }, parties) {
  return solve({ asOf, parties: parties.map((p) => (p.id !== "owner" ? p
    : { ...p, terms: [...p.terms.filter((t) => t.kind !== "maxPrice"), { kind: "deadline", date: subject.correctBy }] })) }).agreed;
}

// The words for an offer or a tenant's answer that this site would not have taken: the contractor signed
// how many hours its visit takes, and the tenant's yes is for visits up to the hours that the tenant's
// page signed. null when every one of them is such.
function noLength(terms) {
  if (terms.some((t) => t.kind === "offer" && !isHours(t.hours))) return NO_LENGTH;
  return terms.some((t) => t.kind === "access" && t.maxHours === undefined) ? NO_DOOR_LENGTH : null;
}

// result: what checkReceipt gave for the text, with the keys of the partner sites; fromLink: the
// receipt's hash came in the same link; records: what the city's record and the license registers have now
// (lookUp in records.js), null when they could not be read; tradeNames: what the picked contractor's site calls the lines of
// its price list (partyFile in js/party-file.js). Returns { verdict, tone, lines, more }; tone: "yes"
// (green), "no" (red) or "" (neither shown nor refuted); lines stand under the verdict, more is folded under Details (linesOf).
export function checkWords(result, text, { fromLink = false, records = null, tradeNames = {} } = {}) {
  // Not JSON, not a receipt, a hash that is not one: the check's own sentence says it.
  if (!result.sha256) return { verdict: result.verdict, tone: result.tone, lines: result.lines, more: [] };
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
  const ours = result.tone !== "no" && ourTerms(receipt, parties);
  // The owner took a visit after the deadline: null with a deadline among the owner's terms.
  const late = !ours || parties.find((p) => p.id === "owner").terms.some((t) => t.kind === "deadline") ? null : lateWords(receipt, parties);
  // For what the prices on it were signed (priced.js): a receipt of the earlier form is not green, and one that does not show it is red.
  const priced = pricedFor(receipt, result);
  const earlier = [...priced.values()].includes("work");
  const own = !passed ? null : !ours ? NOT_OURS : late?.verdict ?? noLength(terms) ?? (noTenant && !whole ? NO_TENANT : earlier ? EARLIER : result.tone === "yes" && !compared(receipt, records) ? NOT_COMPARED : null);
  const refuted = receipt.format === "accord-receipt/1" ? [againstItself(receipt), notPriced(receipt, result, priced, nameOf), against(receipt, records)].filter(Boolean) : [];
  const red = result.tone === "no" ? null : refuted[0];
  const verdict = red ?? own ?? VERDICTS[result.outcome] ?? result.verdict;
  return { verdict, tone: red ? "no" : own ? "" : result.tone, ...linesOf(result, receipt, parties, { fromLink, noTenant, whole, verdict, late: late?.line, refuted, records, priced, earlier, tradeNames }) };
}

// A visit after the deadline: a line when no visit on the receipt could finish the work by it, else the verdict. The offers
// that are not on the receipt may have an earlier one: the owner can take a later and cheaper visit (take in repair.js). The
// visit follows from the receipt, so it is the one whose work is finished first: the earliest, but for a sooner one that needs
// a second visit.
function lateWords(receipt, parties) {
  const { asOf, decision, subject } = receipt;
  const by = dated(subject.correctBy);
  const start = "The owner's terms name no deadline: on this receipt's data";
  const sooner = parties.some((p) => p.terms.some((t) => t.kind === "offer" && t.finishDays > 0 && t.windows.some((w) => w >= asOf && w < decision.window)));
  const first = sooner ? "the one that finishes the work first" : "the earliest";
  return withDeadlineBack(receipt, parties) ? { verdict: `${start} a visit by ${by} was possible; ${SITE_NAME} allows a late visit only when none is.` }
    : { line: `${start} no visit could finish the work by ${by}; the visit on it is ${first} after that date among the offers on this receipt.` };
}

// What stands under the verdict (lines) and what is folded (more). Under the verdict: first why a receipt does not check
// out; then the same four lines on every receipt, what for, when, by whom and who signed, with the city's order under the
// contractor's, which says as what it was priced; then all that a visitor has to know
// before trusting it: that sites are samples, that a second visit is not agreed, that something is late, not signed, not
// compared, changed since or not there. Folded is only what fits, said in full.
function linesOf(result, receipt, parties, { fromLink, noTenant, whole, verdict, late, refuted, records, priced, earlier, tradeNames }) {
  const { booking } = result;
  const [reasons, warnings, more] = [[], [], []];
  // The samples: those the receipt marks, and those this site knows as its own samples.
  const samples = parties.filter((p) => p?.sample === true || partnerOf(p?.id)?.sample);
  const offerOf = (d) => parties.flatMap((p) => p?.terms ?? []).find((t) => t?.kind === "offer" && t.id === d.offer);
  const when = (d) => (isTime(d.window) && isHours(offerOf(d)?.hours) ? timeRange(d.window, offerOf(d).hours, { year: true }) : timed(d.window));
  // A real company whose booking here is a demo: the receipt cannot say it, this site knows it of the pages that it runs.
  const demos = parties.filter((p) => partnerOf(p?.id)?.demoBooking).map((p) => p.id);
  const who = (d) => `${nameOf(d.party)}${samples.some((p) => p.id === d.party) ? " (sample site)" : demos.includes(d.party) ? ` (${DEMO_TAG})` : ""}`;
  const visit = (d) => `a visit by ${who(d)} on ${when(d)}, for $${d.usd}`;
  if (samples.length) warnings.push(sandbox(parties, samples));
  for (const id of demos) warnings.push(`${nameOf(id)}: ${DEMO_TAG}. ${SITE_NAME} runs the page that answered for it and holds that page's key: the company itself has signed nothing and was sent nothing, and no one is coming.`);
  if (result.bySample) warnings.push("This sample is signed with the example keys of the source, which anyone can read: its signatures show how the check works, not who signed.");

  const d = receipt.decision?.party && receipt.decision.window ? receipt.decision : null;
  const finishDays = d && isDays(offerOf(d)?.finishDays) ? offerOf(d).finishDays : 0;
  // A visit that does not finish the work: what the receipt and the yes on it do not cover. Not on a receipt that does not check out.
  if (finishDays && result.tone !== "no") {
    warnings.push(noTenant ? `Second visit: not booked here. ${nameOf(d.party)} agrees its time at the first visit.`
      : `Second visit: not booked here, and the tenant was not asked about it. ${nameOf(d.party)} agrees its time with the tenant at the first visit.`);
  }
  if (late) warnings.push(late);
  if (earlier && verdict !== EARLIER) warnings.push(EARLIER);

  const what = whatFor(receipt.subject, records);
  if (!booking && what !== FOR_NOTHING && verdict !== VERDICTS.link) warnings.push(NOT_SIGNED_YET);
  // A hash that came with the receipt shows nothing by itself, unless the contractor's site signed it.
  if (result.expected && !fromLink) (result.hashMatches ? more : reasons).push(`Same as the receipt you were shown: ${result.hashMatches ? "yes" : "no, it was changed or it is another receipt"}`);
  else if (result.expected && !result.hashMatches) reasons.push("The hash in the link is not this receipt's: the receipt was changed, or it is another one.");
  else if (booking?.state === "signed") more.push(`The hash ${short(result.sha256)} is in the booking that the contractor's site signed: it is the receipt that was booked.`);
  else if (result.expected) warnings.push(`The hash ${short(result.sha256)} came in the same link as the receipt, so it only shows that the two belong together. Compare it with the one in the contractor's window, or paste that one under Details.`);
  else warnings.push("No hash to compare with: paste the one you were shown under Details.");
  for (const a of result.assumed) {
    const whose = a.party === "owner" ? "The owner's limit" : `${nameOf(a.party)}'s limit`;
    if (a.kind === "maxPrice") more.push(`${whose} is private and not on the receipt; the check took the lowest limit that allows this visit, $${a.usd}.`);
  }
  const known = receipt.format === "accord-receipt/1";
  if (known && result.sameSolver) {
    (result.choiceFollows ? more : reasons).push(`The visit follows from the receipt's own data: ${result.choiceFollows ? "yes" : "no"}`);
    if (result.choiceFollows) more.push(whatItShows(result), "Of the visits that fit, the check takes the one whose work is finished first. The price decides only between visits at the same time.");
  }
  for (const { state, line } of signatureLines(result, receipt.asOf, parties)) (state === "signed" ? more : state === "bad" ? reasons : warnings).push(line);
  const booked = booking && bookingLine(booking);
  if (booked && booked !== verdict) (booking.state === "signed" ? more : booking.state === "unchecked" ? warnings : reasons).push(booked);
  reasons.push(...refuted.filter((line) => line !== verdict));
  if (known) for (const { fits, line } of notShown(receipt, parties, records)) (fits ? more : warnings).push(line);
  if (known && noTenant) {
    warnings.push(whole && !["other", "elsewhere"].includes(records?.place?.state)
      ? "No tenant's answer is on this receipt: the violation is for the whole building, so no apartment door was asked about."
      : "No tenant's answer is on this receipt.");
  }
  if (!result.choiceFollows) {
    reasons.push(!known ? "This receipt is in a format the check does not know; see Details."
      : !result.sameSolver ? "This receipt was made by another version of the check; see Details."
      : /finds no agreement/.test(result.reason ?? "") ? "On the receipt's own data no visit fits."
        : /picks a different visit/.test(result.reason ?? "") ? "On the receipt's own data the check picks a different visit."
          : "The receipt's data is not complete; see Details.");
  }
  if (d) more.push(`On the receipt: ${visit(d)}.`);
  if (result.recomputed && !result.choiceFollows) reasons.push(`The check picks: ${visit(result.recomputed)}.`);
  // As what the contractor priced the city's order: only by its own signature, checked, and at the price of the visit.
  const offer = d && priced.get(d.party) === "order" && result.signatures.some((s) => s.party === d.party && s.state === "signed") ? offerOf(d) : null;
  const read = offer?.usd === d?.usd && typeof offer?.work === "string" ? ` priced the city's order as its “${lineName(offer.work, tradeNames)}”: $${d.usd}. Its assistant chose that line; no signature shows that it is the right line for this order.` : null;
  const four = [what, d ? `Visit: ${finishDays ? "the first of two, " : ""}${when(d)}${deadlineWords(d, finishDays, receipt.subject, records)}` : "Visit: this receipt names none.",
    d ? `Contractor: ${read ? `${nameOf(d.party)}${read}` : `${who(d)}, ${typeof d.usd === "number" ? `$${d.usd}` : quoted(d.usd)}.`}${limitWords(result, parties)}` : "Contractor: this receipt names none.",
    ...orderLine(receipt.subject, records), signedWords(result)];
  return { lines: [...reasons, ...four, ...warnings], more };
}

// The name of a line of a contractor's price list, somebody else's text: on one line, and with no mark in it that ends the quotation.
const lineName = (work, names) => plain(lineOf(work, names).replace(/\s+/g, " ").replace(/[“”„‟]/g, '"'));

// What the city ordered, by its record: the order as the contractors get it. By the receipt itself only when the copy does not
// have the violation or could not be read, with all else that the receipt says of the record.
function orderLine(subject, records) {
  const { city, date } = records?.place ?? {};
  if (city) return [`The city's order, by this site's copy of ${dated(date)}: “${plain(city.order)}”`];
  const { order, violation } = subject ?? {};
  const text = [order, violation?.text].find((said) => typeof said === "string" && said.trim());
  const said = [...(text ? [`“${plain(text)}”`] : []), ...(violation?.class == null ? [] : [`class ${letter(violation.class)}`]), ...recordFacts(violation ?? {})];
  return said.length ? [`The receipt says: ${said.join(", ")}.`] : [];
}
const letter = (value) => (typeof value === "string" ? plain(value) : quoted(value));
// The city's status of a violation and the last day for the owner's report, of its record or of a receipt.
const recordFacts = ({ status, certifyBy }) => [...(status == null ? [] : [`the status ${typeof status === "string" ? `“${plain(status)}”` : quoted(status)}`]),
  ...(certifyBy == null ? [] : [`${dated(certifyBy)} as the last day to report the correction`])];

// The same of the city's record in words, folded; under the verdict when the receipt has another status or another last day,
// which the city may have changed since, or another text of the city's.
function recordLines({ asOf, subject }, records) {
  const { city } = records?.place ?? {};
  if (!city || !names(subject ?? {})) return [];
  const { violation } = subject;
  const words = (text) => String(text).replace(/\s+/g, " ").trim();
  const facts = list(recordFacts(city));
  const other = Object.fromEntries(["status", "certifyBy"].filter((name) => violation[name] != null && violation[name] !== city[name]).map((name) => [name, violation[name]]));
  const said = list(recordFacts(other));
  return [{ fits: !said, line: `The city's record has violation ${plain(String(violation.id))} as class ${plain(city.class)}${facts && `, with ${facts}`}.${said && ` The receipt of ${dated(asOf)} says ${said}; the record may have changed since.`}` },
    ...(violation.text != null && words(violation.text) !== words(city.text) ? [{ line: "The receipt writes the city's text otherwise than the city's record; the record's text is shown." }] : [])];
}

// After the time of the visit: how many days there are from the end of its work to the date to correct, or from that to it. The date is
// the city's when the copy of its record has it so, and else the receipt's.
function deadlineWords({ window }, finishDays, subject, records) {
  const by = subject?.correctBy ?? subject?.violation?.correctBy;
  const finished = isTime(window) ? addDays(window.slice(0, 10), finishDays) : null;
  const work = finishDays && finished ? `; by the contractor's offer the work is finished on ${dated(finished)}` : ""; // on a visit that nobody has agreed
  if (by == null) return `${work}. This receipt names no date to correct.`;
  const due = `${records?.place?.state === "same" && !records.place.due ? "the city's date to correct" : "the date to correct on this receipt"}, ${dated(by)}`;
  if (!finished || !isDay(by)) return `${work}; ${due}.`;
  const left = daysBetween(finished, by);
  return `${work}, ${left ? `${Math.abs(left)} day${Math.abs(left) === 1 ? "" : "s"} ${left > 0 ? "before" : "after"}` : "on"} ${due}.`;
}

// The owner's limit next to the price: it is private, and the check takes the lowest that allows the visit; or as a receipt gives it.
function limitWords({ assumed }, parties) {
  const taken = assumed.find((a) => a.party === "owner" && a.kind === "maxPrice");
  if (taken) return ` The owner's limit is private; the check took the lowest that allows this visit, $${taken.usd}.`;
  const given = parties.find((p) => p?.id === "owner")?.terms?.find?.((t) => t?.kind === "maxPrice" && typeof t.usd === "number");
  return given ? ` The owner's limit is $${given.usd}.` : " The check took no limit of the owner's.";
}

// Whose answers are signed, of those whose signature was checked and fits, and whether the contractor signed the booking too.
function signedWords({ signatures, bySample, booking }) {
  const signed = signatures.filter((s) => s.answers && s.state === "signed").map((s) => s.party);
  const sites = [...new Set(signed.filter((id) => partnerOf(id)?.role !== "tenant").map(nameOf)), ...(signed.some((id) => partnerOf(id)?.role === "tenant") ? ["the tenant's page"] : [])];
  return `Signed: ${sites.length ? `${list(sites)}, ${sites.length > 1 ? "each its own answer" : "its own answer"}${bySample ? ", with example keys" : ""}` : "no answer on this receipt, as far as the check can show"}.${
    booking?.state === "signed" ? ` ${nameOf(booking.party)} signed the booking too.` : ""}`;
}

// Where the work is, by the receipt's subject. The site that made the receipt wrote it there, and anybody who edits a receipt
// can write another: the line says whose words these are, the city's too when the copy of its record has the violation there.
const FOR_NOTHING = "For: this receipt names no address and no violation.";
function whatFor(subject, records) {
  const { building, violation } = subject ?? {};
  const given = (value) => (typeof value === "string" && value.trim() ? plain(value) : value == null || value === "" ? null : quoted(value));
  const [address, id] = [given(building?.address), given(violation?.id)];
  if (!address && !violation) return FOR_NOTHING;
  return `For: ${[address ?? "no address", ...(violation ? [placed(violation.apartment)] : []), id ? `violation ${id}` : "no violation"].join(" · ")}, ${records?.place?.state === "same"
    ? `as in the city's record (copy of ${dated(records.place.date)})` : "as the owner's site wrote it"}.`;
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
  const lines = [];
  for (const s of signatures) {
    const words = partnerOf(s.party)?.role === "tenant" ? TENANT : CONTRACTOR;
    const say = s.state === "bad" ? words.bad[s.why] ?? CONTRACTOR.bad[s.why]
      : !s.answers ? null
        : s.state === "signed" ? (bySample ? words.sample : words.signed)
          : s.state === "unsigned" ? (s.signs ? words.unsigned : s.why === "unread" ? words.unsignedUnread : words.nobody)
            : words[s.why];
    const terms = parties.filter((p) => p?.id === s.party).flatMap((p) => p.terms);
    if (say) lines.push({ state: s.state, line: say(nameOf(s.party), s, asOf, terms.find((t) => t?.kind === "offer" || t?.kind === "access")) });
  }
  if (signatures.some((s) => s.why === "platform")) lines.push({ state: "unchecked", line: "This browser cannot check signatures. Open this page in a current browser to check them." });
  return lines;
}

const NOBODY = (_, s) => `Not signed: nothing shows who gave the terms of ${quoted(s.party)}.`;
const NO_SITE = (_, s) => `Not checked: this site does not know a party ${quoted(s.party)}, so it has no key to check its signature with.`;
// What a contractor signed of its visits: one that finishes the work, or a first one and in how many days after it
// the work is finished. Nothing of an offer that does not say both.
const visits = ({ hours, finishDays }) => (!isHours(hours) || !isDays(finishDays) ? ""
  : !finishDays ? `: one visit of ${hoursLong(hours)} that finishes the work`
    : `: a first visit of ${hoursLong(hours)}; the work is finished ${finishDays} day${finishDays === 1 ? "" : "s"} later, on a second visit`);
const CONTRACTOR = {
  signed: (name, s, asOf, offer) => `Signed: a key of the site of ${name} signed this offer, dated ${dated(s.day)}${visits(offer)}.`,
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

// What the receipt says against itself, with no record of the city's: the contractors signed the borough on it, and the
// address next to it is in another.
function againstItself({ subject }) {
  const { building, borough } = subject ?? {};
  const is = boroughIn(building?.address);
  const says = Object.values(BORO_NAMES).find((name) => name.toUpperCase() === borough);
  if (!is || borough == null || says === is) return null;
  const named = (name) => (name === "Bronx" ? "the Bronx" : name);
  return `This receipt does not match itself: it says the borough is ${says ? named(says) : quoted(borough)}, and its address is in ${named(is)}.`;
}

// What the city's record and the license registers have now (records.js), against a receipt that says otherwise in a
// way that no later change explains: the verdict. A violation keeps its address and its place there, its class, its order, and its
// date to correct, but for a later one that the city gave (due in records.js); a license that had expired before the day of the receipt was not valid on it.
function against(receipt, records) {
  const { place, licenses } = records ?? {};
  const { violation } = receipt.subject ?? {};
  if (place?.state === "elsewhere") {
    return `This receipt does not match the city's record: the city has violation ${plain(String(violation.id))} at ${plain(place.address)}, and the receipt gives another address.`;
  }
  if (place?.state === "other") {
    const at = placeOf(place.apartment);
    const city = at.whole ? "for the whole building" : at.floor ? `${/floor$/.test(at.floor) ? "on" : "in"} the ${at.floor}` : `in ${placed(place.apartment)}`;
    const said = placeOf(plain(String(violation.apartment ?? "")));
    return `This receipt does not match the city's record: the city has violation ${plain(String(violation.id))} ${city}, and the receipt says ${said.whole ? "the whole building" : said.floor ? `the ${said.floor}` : placed(violation.apartment)}.`;
  }
  if (place?.city && violation?.class != null && violation.class !== place.city.class && !place.due?.renewed) {
    return `This receipt does not match the city's record: the city has violation ${plain(String(violation.id))} as class ${plain(place.city.class)}, and the receipt says class ${letter(violation.class)}.`;
  }
  if (place?.due && !place.due.moved && !place.due.renewed) {
    return `This receipt does not match the city's record: the city's date to correct violation ${plain(String(violation.id))} is ${dated(place.due.now)}, and the receipt says ${dated(place.due.said)}.`;
  }
  if (place?.order && !place.due?.renewed) {
    return `This receipt does not match the city's record: the city's order for violation ${plain(String(violation.id))} is “${plain(place.order.now)}”, and the contractors on the receipt priced another one.`;
  }
  const refuted = licenses?.find((l) => l.state === "refuted");
  return refuted ? `This receipt does not match the license register: the license ${refuted.number} of ${nameOf(refuted.party)} expired on ${dated(refuted.now.expires)}, and the receipt of ${dated(receipt.asOf)} says ${standing(refuted.said)}.` : null;
}

// Whether a receipt names a violation in a building, which the copy of the city's record can be asked for (lookUp in records.js).
const names = ({ building, violation }) => Boolean((building?.id || building?.address) && violation?.id);
const compared = ({ subject }, records) => !names(subject ?? {}) || (!["gone", "unread"].includes(records?.place?.state ?? "unread") && !records.place.due?.renewed);

// Where the violation is, next to the city's record of it: one that the copy does not have any more is nothing
// against the receipt, and nothing for it.
function placeLine({ subject }, records) {
  const { building, violation } = subject ?? {};
  if (!names({ building, violation })) return [];
  const { state, date, address, due } = records?.place ?? { state: "unread" };
  const id = plain(String(violation.id));
  if (state === "same") {
    // The city may write a building another way by now, or the receipt another number of the same one.
    const said = typeof building.address === "string" && building.address.trim();
    const where = violation.apartment === NUMBER_HIDDEN ? `at ${plain(address)}, in an apartment. The receipt leaves out the number of that apartment, as this site's example does` : `in the same place: ${plain(address)}, ${placed(violation.apartment)}`;
    return [{ fits: true, line: `The city's record, by this site's copy of ${dated(date)}, has violation ${id} ${where}.${said && said !== address ? ` The receipt writes the address as ${plain(said)}.` : ""}` },
      ...(due?.moved ? [{ line: `The city's record now has ${dated(due.now)} as the date to correct violation ${id}. It was ${dated(due.said)} before, as the receipt says.` }] : []),
      ...(due?.renewed ? [{ line: `The city sent a new notice of violation ${id} on ${dated(due.renewed)}, after this receipt. Its date to correct is now ${dated(due.now)}, and the receipt says ${dated(due.said)}.` }] : [])];
  }
  if (state === "gone") {
    const at = (typeof building.address === "string" && plain(building.address).trim().replace(/ \d{5}$/, "")) || "the building on this receipt";
    return [{ line: `This site's copy of ${dated(date)} has no violation ${id} at ${at}: it is closed, more than 30 days past its date, or not of this building.` }];
  }
  return state === "unread" ? [{ line: "This site's copy of the city's record could not be read just now, so the place of the violation on the receipt was not compared with it." }] : [];
}

// "Active", to Sep 30, 2027; as the register or the receipt has it.
const standing = ({ status, expires }) => `${quoted(status)}${expires ? `, to ${dated(expires)}` : ""}`;
function licenseLines({ asOf }, some, records) {
  if (!some) return [];
  const licenses = records?.licenses ?? [];
  const [same, changed] = ["same", "changed"].map((state) => licenses.filter((l) => l.state === state));
  const lines = same.length ? [{ fits: true, line: `The license status on the receipt is not signed. Looked up again in this site's copies of the registers, ${same.length === 1 ? "it is" : "they are"} as the receipt says: ${list(same.map((l) => l.number))}.` }] : [];
  for (const l of changed) {
    lines.push({ line: `The license ${l.number} of ${nameOf(l.party)}: the register now ${l.now.status === null ? "does not have it" : `says ${standing(l.now)}`}, and the receipt of ${dated(asOf)} says ${l.said.status === null ? "that it was not there" : standing(l.said)}. It may have changed since.` });
  }
  if (!licenses.length || licenses.some((l) => l.state === "unread")) lines.push({ line: "The license status on the receipt is not signed, and the register could not be read just now to look it up again." });
  return lines;
}

// What no signature shows: where the violation is and the status of a licence, which whoever wrote the
// receipt found in the city's record and in the register, and an offer that is not there. A contractor of this site whose offer is not on the
// receipt is named: it may have been over the owner's limit, dearer than the offer the owner took (take
// in repair.js; the receipt does not tell the two apart), not taken by the board, or left off by hand.
// Gives [{ line, fits }]; fits: the city's record or the register has it as the receipt says.
function notShown(receipt, parties, records) {
  const offers = (p) => (Array.isArray(p?.terms) ? p.terms : []).filter((t) => t?.kind === "offer");
  const lines = [...placeLine(receipt, records), ...recordLines(receipt, records), ...licenseLines(receipt, parties.some((p) => offers(p).some((t) => t.credential)), records)];
  const absent = PARTNERS.filter((x) => x.role === "contractor" && !parties.some((p) => p?.id === x.id && offers(p).length));
  if (absent.length) {
    lines.push({ line: `Not on this receipt: ${list(absent.map((p) => nameOf(p.id)))}. A receipt names the offers that were taken and were within the owner's limit, or cost no more than the offer the owner chose. `
      + "An answer left off a receipt leaves no trace on it." });
  }
  return lines;
}

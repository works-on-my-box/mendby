// What the board says, in the visitor's words, built from the same data the site's code
// works with. The messages to the partner sites and what the assistant reads stay as the code
// writes them; only the board's own lines are written here. The same module runs in Node for
// the tests.

import { CITY_SEARCH_URL, namesAddress, officialBuildingUrl, placeLabel, placeOf, shortStreet } from "./nyc-copy.js";
import { lineOf } from "./party-file.js";
import { plain } from "./plain.js";
import { DOOR_DAYS, tradeFor } from "./repair.js";
import { day, hoursLong, time } from "./when.js";

// The kinds of work that a violation's text names, for its heading; the rest of general repair is called so.
const TRADE_TITLES = { plaster_paint: "Plaster and paint", doors_floors: "Doors and floors" };
const titleCase = (s) => String(s).toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
const boroughWords = (borough) => (borough === "BRONX" ? "the Bronx" : titleCase(borough));
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
export const whose = (name) => (name.endsWith("s") ? `${name}'` : `${name}'s`);
// "Mon, Dec 28" of a day or a visit time: the weekday says which year's it is, so near. And its hour, "9 AM".
const onDay = (when) => new Date(`${when.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const atHour = (window) => time(window).split(", ").at(-1);
// What the contractor of the picked visit gets of the violation (bookingArgs in repair.js), and signs the number of.
const CITY_RECORD = "the city's number and text of the violation";

// A violation in plain words, "Plaster and paint · Apartment 11E": its kind of work, by the name the copy has for it
// (work.title) when it has one, and where it is. Null when the kind of work is not known (not a repair job, or not in the repair list):
// the city's own text is then the only description. The kind alone when the place is not known, as when only the city's
// text names an apartment, or is the kind itself ("Fire escape").
export function violationTitle(violation) {
  if (!violation?.work?.type) return null;
  const kind = violation.work.title ?? TRADE_TITLES[tradeFor(violation)] ?? violation.work.label;
  const place = placeLabel(violation);
  return place && place !== kind ? `${kind} · ${place}` : kind;
}

// The way between the board and the building's list, over the violation the board is for. count: how many violations
// the list has, when that is known, which are not all that the building has; open: the whole list is open, next to the board.
export const listLink = (count, open) => (open ? "Back to the repair visit →" : count > 1 ? `← All ${count} in this list` : "← This building's list");

// "1f56ebdb…739558ed": a receipt's hash, short.
export const shortHash = (sha256) => `${sha256.slice(0, 8)}…${sha256.slice(-8)}`;

// A party's name as the board shows it: without the "Sample" its data carries, which the tag
// next to the name says instead.
export const isSample = (name) => /^Sample\b/.test(String(name));
export const shownName = (name) => String(name).replace(/^Sample /, "");

// "License active until Sep 30, 2027 · signed", in the row of an offer that can be used; signed: the contractor's site
// signed the offer. The number is on the receipt and in the contractor's window.
export function licenseLine(c, { today, signed = false }) {
  const until = c.expires ? ` until ${day(c.expires, { today })}` : "";
  return `License ${c.status === "Ready for Renewal" ? "ready for renewal" : c.status.toLowerCase()}${until}${signed ? " · signed" : ""}`;
}

// The consent card's question and, a line each, what the partner gets and what it does not (gets), for the
// request the code wrote to this partner on this step. Null for any other text, also for that request with a
// space added: the card would not show the space, and spaces can carry a number. With no step running it is
// always null: a request from the open chat goes on the card as it is.
export function consentWords(repair, step, partnerId, requestText) {
  const request = step ? repair.requestTo(partnerId, step) : null;
  if (!request || request !== String(requestText ?? "")) return null;
  const name = shownName(repair.partners.find((p) => p.id === partnerId).name);
  if (step === 1) {
    return { title: `Ask ${name} for a sealed offer?`,
      gets: [`Gets: the city's order without your address or apartment, the borough (${titleCase(repair.borough)}), the deadline (${day(repair.violation.correctBy, { today: repair.today() })}).`,
        "Does not get: your address, your limit, your name."] };
  }
  if (step === 2) {
    const count = repair.doorWindows.length;
    return { title: "Ask the tenant's page about the door?",
      gets: [`Gets: ${plural(count, "visit time")} and the contractors' signed lists of ${count === 1 ? "it" : "them"}.`, "Does not get: the address, the apartment, the prices."] };
  }
  // What goes with the request is what bookingArgs in repair.js sends. The tenant's page signs all its
  // answers at once, so the one to this time does not go without the others.
  const { whole, floor, apartment } = placeOf(repair.receipt.receipt.subject.violation.apartment);
  const place = floor ? `the ${floor}` : `apartment ${apartment}`;
  return { title: `Ask ${name} to book the visit?`,
    gets: [`Gets: ${["your address", ...(whole ? [] : [place]), CITY_RECORD, "the visit time", ...(whole ? [] : ["the tenant's signed answers"])].join(", ")}.`,
      "Does not get: your limit, the other offers.", "You confirm and type your contact details in its own window."] };
}

// Under a booking with a sample contractor: that nobody is coming, and with a sample tenant's page asked
// about the door, that nobody at the address was asked. "" for a contractor that is no sample.
export function sandboxTail(repair, visit) {
  if (!isSample(visit.contractor)) return "";
  const contractor = shownName(visit.contractor);
  const who = repair.doorNeeded && isSample(repair.tenant.name)
    ? `${contractor} and the tenant's page are samples, so no one is coming and nobody at this address was asked`
    : `${contractor} is a sample site, so no one is coming`;
  return `Sandbox booking: ${who}. With a connected contractor this is their real calendar.`;
}

// What a text of the open chat tells the partner it goes to, of what a step's request to a partner keeps
// back: the owner's limit, the address and the apartment of the repair being planned. A sentence each, for its
// card. The numbers and names are read as people write them ("$1,200", "19 E 109th St", "apt 11-E");
// one told in other words ("three hundred") is not noticed, so no sentence is no promise.
// partnerId: who it goes to. The contractor of the picked visit can book it only from a text with the receipt's code
// in it (isPickedVisit), and its window then gets what it gets in step 3 (bookingArgs): the last sentence says so.
export function textTells(text, repair, partnerId = null) {
  if (!repair.violation) return [];
  const said = String(text).normalize("NFKC");
  const tells = [];
  const numbers = said.matchAll(/(?<!\w|\d[:.,/-])(?:USD? ?)?\$? ?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(?:usd|dollars?|bucks)?(?!\w|[:.,/-]\d)/gi);
  if ([...numbers].some(([, whole, cents = ""]) => Number(whole.replaceAll(",", "") + cents) === repair.ownerLimit)) tells.push(`This message tells them your limit ($${repair.ownerLimit}).`);
  if (namesAddress(said, repair.building.label)) tells.push("This message has the address in it.");
  if (namesPlace(said, placeOf(repair.apartment))) tells.push("This message names the apartment.");
  if (repair.receipt?.receipt.decision.party === partnerId && said.includes(repair.receipt.sha256)) {
    tells.push(`This message can book the picked visit. If the contractor's window opens for that, this site gives it ${repair.doorNeeded
      ? `the address, the apartment, ${CITY_RECORD} and the tenant's signed answer` : `the address and ${CITY_RECORD}`} too.`);
  }
  return tells;
}

// Whether a text names this apartment or floor: "11E" or "11-e" by itself, a plain number or letter only
// after a word for an apartment ("apt 5").
function namesPlace(text, { whole, floor, apartment }) {
  if (whole) return false;
  const sign = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (floor) return new RegExp(`\\b${floor}\\b`, "i").test(text);
  const name = apartment.split(/[ -]+|(?<=\d)(?=[A-Z])|(?<=[A-Z])(?=\d)/i).map(sign).join("[ -]?");
  const alone = /\d/.test(apartment) && /[A-Z]/i.test(apartment) ? `|(?<![\\w-])${name.replaceAll("[ -]?", "-?")}(?!\\w|-\\w)` : "";
  return new RegExp(`(?:\\b(?:apartment|apt|unit)\\.? ?#?|#) ?${name}(?!\\w)${alone}`, "i").test(text);
}

// Whether a link the assistant wrote may be clicked: only this site's own pages, the partners' pages
// and the city's pages that this site links itself, each with exactly that address. Anything added to
// an address goes to whoever runs that site, and the assistant knows the owner's limit.
// site: this site's origin; pages: the partners' pages.
export function linkKept(href, { site, pages }) {
  return href.startsWith(`${site}/`) || pages.includes(href) || [CITY_SEARCH_URL, "https://portal.311.nyc.gov/"].includes(href)
    || (/\/\d+$/.test(href) && href === officialBuildingUrl(href.split("/").at(-1)));
}

// The line of the contractor's own price list that its assistant read the city's order as, by the name that the
// contractor's site gives it, and without one by its code there ("walls_ceilings"), which is what the offer has and its
// site signed. list: { tradeNames, tradeNotes }, as the site publishes them (party-file.js): somebody else's text.
const tradeWords = (trade, list) => `“${plain(lineOf(trade, list?.tradeNames))}”`;
export const readAsWords = ({ trade }, list) => `Read as its ${tradeWords(trade, list)}`;

// Over the contractors' rows: what each of them prices.
export const orderWords = (order) => `The city's order, as each contractor gets it: “${order}”`;
export const orderedWords = (order) => `The city ordered: “${order}”`;
// Under a picked visit: the city's order next to the line that the picked contractor's assistant read it as, for the owner to
// compare, as nobody else does. name: the contractor's; trade: the line's code; list: as in readAsWords.
export function compareWords(order, { name, trade }, list) {
  const note = Object.hasOwn(list?.tradeNotes ?? {}, trade) ? `: ${plain(list.tradeNotes[trade])}` : "";
  return [orderedWords(order), `${whose(shownName(name))} assistant read this as its ${tradeWords(trade, list)}${note}.`];
}
export const CHECK_THE_LINE = "An assistant can read an order wrong or only in part. If the city's order asks for more than this line, the visit does not finish it: ask the contractor before you confirm.";
// How long the work of an offer takes, as its site signed it: one visit, or a first one and the days until a second one.
export const lengthWords = ({ hours, finishDays }) => (finishDays
  ? `first of two visits, ${hoursLong(hours)}; the second, ${plural(finishDays, "day")} later` : `one visit, ${hoursLong(hours)}`);

// Under the contractors, once they have answered: what their assistants made of the one city order. priced: how many of
// them found it on their site's price list; declined: how many did not, and have read it all the same. "" with fewer than
// two of them, which say nothing of different price lists.
const inWord = (n) => ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"][n] ?? String(n);
export function oneOrderWords(priced, declined) {
  const read = priced + declined;
  if (read < 2) return "";
  const lists = priced ? ` into ${inWord(priced)} price list${priced === 1 ? "" : "s"}` : "";
  const no = !declined ? "" : `; ${priced ? inWord(declined) : read === 2 ? "both" : `all ${inWord(read)}`} declined`;
  return `One city order, read by ${inWord(read)} assistants${lists}${no}.`;
}
// After it, once the action of every one of them is known: its name on each site. actions: the names, in the board's order.
export const throughWords = (actions) => `Each through its site's own action: ${actions.map(plain).join(", ")}.`;
// Under that line, folded: the request they all got, which has the order in it, and over their actions (calls: how many)
// what these are. site: this site's name.
export const callsTitle = (calls) => `The order and the ${inWord(calls)} calls`;
export const sentWords = (request, site) => `${site} sent each site the same sentence: “${request}”`;
export const turnedWords = (site) => `Each site's own assistant turned it into that site's own action, and ${site}'s code added the order's text to it:`;
// The action that a contractor's assistant ran for the offer, with the arguments it wrote: somebody else's text, on one line.
const RAN_MAX = 200;
export function ranWords({ name, args }) {
  const written = plain(Object.entries(args ?? {}).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join(", "));
  return `${plain(name)}(${written.length > RAN_MAX ? `${written.slice(0, RAN_MAX)}…` : written})`;
}
// A contractor's assistant asked something and gave no offer. quoted: its words as repair.js quotes them.
export const askedWords = (quoted) => `Its assistant asked instead of offering: ${quoted}. This board takes offers only.`;

// Why a contractor's offer is not usable, or its line was refused: one sentence.
export function offerWhy(problems, { today }) {
  if (!problems.length) return "";
  const first = problems[0];
  if (first.kind === "changed") return "Offer refused: the offer line was changed on the way, so it does not match what the contractor's site wrote.";
  if (first.kind === "other-license") return "Offer refused: the license number on the offer is not the one its site declares.";
  if (first.kind === "other-site") return "Offer refused: this offer line is another contractor's.";
  if (first.kind === "not-given") return "Offer refused: the contractor's site did not give this offer line.";
  if (first.kind === "unsigned") return "Offer refused: the contractor's site did not sign this offer.";
  if (first.kind === "signature") return "Offer refused: the signature on this offer does not fit the key on the contractor's site.";
  if (first.kind === "no-key") return "Offer refused: the contractor's signing key could not be read from its site. Press step 1 again.";
  if (first.kind === "day") return "Offer refused: the contractor's site signed this offer on a later day than today on this computer. Check the computer's date.";
  if (first.kind === "times") return "Offer refused: one of its dates or times cannot be read.";
  if (first.kind === "no-length") return "Offer refused: the offer does not say how long the visit takes and whether it needs a second one.";
  if (first.kind === "unknown-key") return "Offer refused: the tenant's page does not know the key this contractor signs with now.";
  if (first.kind === "no-list") return "Offer refused: it came without the signed list of its times, which the tenant's page asks for.";
  if (first.kind === "browser") return "Offer refused: this browser cannot check signatures. Update the browser, or see the example run.";
  if (first.kind === "expired") return `Offer refused: the offer was valid until ${day(first.valid, { today })}.`;
  if (first.kind === "order") return "Offer refused: its site did not sign the city's order that it priced.";
  if (first.kind === "declined") return "Declined: its assistant read the city's order, and this site does not do this kind of work.";
  if (first.kind === "borough") return `Offer refused: the offer is for work in ${boroughWords(first.borough)}, and this building is in ${boroughWords(first.needed)}.`;
  if (first.kind === "by") return `Offer refused: the offer was worked out for a deadline of ${day(first.by, { today })}, and this violation's deadline is ${day(first.needed, { today })}.`;
  const why = problems.map((p) => {
    if (p.kind === "price") return `$${p.usd} is over your limit of $${p.limit}`;
    if (p.kind === "far") return `none of its times is within ${DOOR_DAYS} days, as far ahead as the tenant's page answers`;
    // finishDays: the work goes on after the visit, and it is the day of its end that is too late.
    if (p.kind === "deadline") return `${p.finishDays ? "the work would be finished after" : "none of its times is by"} the deadline (${day(p.date, { today })})`;
    if (p.reason === "not-found") return "its license number is not in the register";
    if (p.reason === "expires") return `its license expires on ${day(p.expires, { today })}, before the ${p.finishDays ? "work would be finished" : "offered times"}`;
    if (p.status === "Expired") return p.expires ? `its license expired on ${day(p.expires, { today })}` : "its license has expired";
    return `its license status is ${p.status}`;
  });
  return `Not usable: ${why.join("; ")}.`;
}

// No visit by the deadline is possible, and there is one after it that the owner can take (outcome.late in repair.js):
// why none is, and by when the earliest other one is done, by its contractor's offer.
const NONE_BY = { door: "The tenant's door is not open at any offered time by the deadline", unusable: "No usable offer has a time by the deadline", offers: "No offered time is by the deadline" };
const noneBy = (reason, date) => `${NONE_BY[reason] ?? NONE_BY.offers} (${onDay(date)}).`;
const lateWords = ({ reason, date, finishedOn, laterDays }, over) => `${over ?? noneBy(reason, date)} By its offer the earliest ${reason === "door" ? `other visit ${over ? "within your limit " : ""}` : ""}is done on ${
  onDay(finishedOn)}, ${plural(laterDays, "day")} late.`;
// The tenant's page has refused the times by the deadline within the limit, and a dearer offer has others that nobody has
// asked it about (outcome.over in repair.js): not a shut door, and what a higher limit may bring. refused: how many times it
// refused; null when it said yes to some, only for shorter visits, which has its own line.
const overWords = ({ party, usd, raiseUsd, refused }, repair) => `${refused ? `The tenant's page said no to ${refused === 1 ? "the one time" : `all ${refused} times`} by the deadline within your limit. ` : ""}${
  shownName(repair.nameOf(party))} has times by the deadline at $${usd}, $${raiseUsd} over your limit; the tenant has not been asked about them.`;
// The limits that the lines of outcomeWords tell of, a button each: the lowest one that lets each such offer in.
export const helpfulLimits = (outcome, repair) => [...new Set([outcome.over?.usd, ...(outcome.gaps ?? []).filter((g) => g.kind === "maxPrice").map((g) => Math.round((repair.ownerLimit + g.raiseUsd) * 100) / 100)].filter(Boolean))];
export const setLimitWords = (usd) => `Set limit to $${usd}`;
export const takeLateWords = ({ laterDays }) => `Take the earliest visit, ${plural(laterDays, "day")} late`;
// The tenant's page has said no to every later time too (outcome.shut). Asked again on the same day a contractor gives the same offer.
const NO_LATER = "The tenant's door is not open at any later offered time either. The contractors offer new times on another day: press step 1 again then.";
// Every contractor's site has said that it does not do this kind of work: what the owner can still do, and under it the button
// that the violation has in the building's list (main.js).
const allDeclinedWords = (contractors) => `${contractors === 2 ? "Both" : `All ${inWord(contractors)}`} contractors declined this kind of work. Press step 1 to ask them again, or send the job to a contractor of your own.`;
export const COPY_JOB = "Copy this job for your contractor";

// No visit fits: the contractors that did not answer (silent: their names), what would change it, and the
// refusals no change can fix.
export function outcomeWords(outcome, repair, silent = []) {
  const today = repair.today();
  const offerOf = (offerId) => [...repair.offers.values()].find((o) => o.offerId === offerId);
  const nameOf = (offerId) => shownName(offerOf(offerId)?.name ?? "A contractor");
  const { late, shut } = outcome;
  const allDeclined = repair.contractors?.every((p) => repair.refusals.get(p.id)?.kind === "declined");
  const over = outcome.over ? overWords(outcome.over, repair) : null;
  // Once the owner has taken the late visit, why none is by the deadline has been said.
  const lines = late ? [lateWords(late, over)] : shut ? [...(repair.late ? [] : [over ?? noneBy(repair.lateReason(), repair.violation.correctBy)]), NO_LATER] : over ? [over] : [];
  for (const g of outcome.gaps ?? []) {
    if (g.kind === "maxPrice") lines.push(`Raise your limit by $${g.raiseUsd} and an offer fits.`);
    // Every later time is further ahead than the tenant's page answers: there is none to take.
    if (g.kind === "deadline" && !late && !over) lines.push(noneBy(repair.lateReason(), repair.violation.correctBy));
  }
  for (const f of outcome.facts ?? []) {
    if (f.kind === "credential") lines.push(`${nameOf(f.offer)}: ${offerWhy([{ ...f, kind: "license", finishDays: offerOf(f.offer)?.finishDays }], { today }).replace(/^Not usable: /, "")}`);
    if (f.kind === "access" && !shut) {
      const short = f.reason === "too-long";
      const declined = short || over || late?.reason === "door" ? [] : f.windows.filter((w) => repair.answers?.[w] === "no");
      if (short) lines.push(`The tenant's page said yes only to visits of up to ${hoursLong(f.maxHours)}, and the visits offered at those times take longer.`);
      if (declined.length === 1) lines.push("The tenant's page said no to the one time we asked about.");
      if (declined.length > 1) lines.push(`The tenant's page said no to all ${declined.length} times we asked about.`);
      if ((short || declined.length) && repair.later?.length) lines.push(`Press step 2 again to ask about ${repair.later.length === 1 ? "the one later time" : `the ${repair.later.length} later times`}.`);
    }
    if (f.kind === "far") lines.push(`No offered time is within ${DOOR_DAYS} days, as far ahead as the tenant's page answers.`);
    // With no offer on the board there is no offered time to speak of.
    if (f.kind === "offer") lines.push(repair.offers.size ? "No offered time is today or later." : allDeclined ? allDeclinedWords(repair.contractors.length)
      : "There is no offer to pick from: the contractors' rows say why.");
  }
  const missing = silent.length ? `${listed(silent)} did not answer. ` : "";
  return `${missing}${late || shut ? "" : "No visit fits yet. "}${lines.length ? lines.join(" ") : "None of the offered times works."}`;
}

// The line under the step buttons once contractors have answered: how many did, how many of the offers can be used and
// at what prices, how many cannot, and how many contractors do not do such work (declined). usable: the prices of those that
// can. "" with no answer.
export function answeredWords(answered, usable, declined = 0) {
  if (!answered) return "";
  const [low, high] = [Math.min(...usable), Math.max(...usable)];
  const unusable = answered - usable.length - declined;
  const parts = [usable.length ? `${usable.length} usable, $${low}${high > low ? `–$${high}` : ""}` : "", unusable ? `${unusable} not usable` : "", declined ? `${declined} declined` : ""];
  return `${answered} answered: ${parts.filter(Boolean).join("; ")}.`;
}
// The same line while the step still waits for some of them.
export const waitingWords = (left) => `Waiting for ${left} more ${left === 1 ? "answer" : "answers"}.`;
// A step pressed while a message runs goes out when that one has ended.
export const startsNext = (step) => `Step ${step} starts as soon as the assistant finishes this one.`;

// "Larkspur Repairs", "Larkspur Repairs and Thriftwell Repairs", "A, B and C".
export const listed = (names) => names.map((name, i, all) => (!i ? name : `${i === all.length - 1 ? " and " : ", "}${name}`)).join("");

// Why the owner took a visit after the deadline, by visit.late. A dearer offer may have had a time by it, so with offered
// times by the deadline this speaks of the owner's limit only.
const notBy = ({ reason }) => (reason === "offers" ? "No offered time was by the deadline" : "No visit within your limit was possible by the deadline");

// The owner's row with a visit picked (Repair.visit): the price next to the limit, and the day of the visit next to the
// deadline. That the visit finishes what the city ordered is for nobody here to say: the board has only what a contractor's
// site signed of its own line. So the day that hangs on a second visit (finishDays above 0) is said as its word: nobody has
// agreed that visit. A visit after the deadline has no deadline on its receipt: late says why none is by it.
// signed: this browser has checked the sites' signatures.
export function ownerYes({ contractor, priceUsd, window, finishDays = 0, finishedOn, deadlines, late, taken }, limit, { signed = true } = {}) {
  const within = `Yes: $${priceUsd} is within your limit of $${limit}`;
  const second = (when) => `${signed ? `${whose(shownName(contractor))} site signed that` : `${shownName(contractor)} says`} the work is finished on ${when}, on a second visit that is not agreed here.`;
  if (late) {
    const [took, when] = [taken ? "this one" : "the earliest", `${onDay(finishedOn)}, ${plural(late.laterDays, "day")} late`];
    return `${within}. ${notBy(late)}; you took ${finishDays ? `${took}. ${second(when)}` : `${took}, on ${when}.`}`;
  }
  if (finishDays) return `${within}. ${second(onDay(finishedOn))}`;
  const [{ overdueDays, spareDays }] = deadlines;
  if (overdueDays) return `${within}, and ${taken ? `the visit is on ${onDay(window)}` : "this is the earliest visit"}.`;
  return `${within}, and the visit is on ${onDay(window)}, ${spareDays ? `${plural(spareDays, "day")} before the deadline` : "the day of the deadline"}.`;
}

// Under a picked visit whose offer needs a second one (finishDays above 0): that this one is not booked, and that nobody has
// asked the tenant about it. "" for any other visit.
export function secondVisitWords({ contractor, finishDays }, doorNeeded) {
  if (!finishDays) return "";
  return `Second visit: not booked here${doorNeeded ? ", and the tenant was not asked about it" : ""}. ${shownName(contractor)} agrees its time ${doorNeeded ? "with the tenant " : ""}at the first visit.`;
}

// The tenant's row once its page has answered. A yes that is only for shorter visits than the offered ones is no
// yes to any of them, and no "no" either. With other times it was not asked about, later ones or those of a dearer offer,
// its no is to these only.
export function doorWords({ receipt, outcome, later }) {
  if (receipt) return "Yes";
  if (outcome?.facts?.some((f) => f.reason === "too-long")) return "Yes, but only to shorter visits";
  return later.length || outcome?.over || outcome?.gaps?.some((g) => g.kind === "maxPrice") ? "No to these times" : "No: none of the offered times works";
}

// "Why this one", under the picked visit: why this time, what the sites signed about its length, and who
// picked it, the code or the owner (visit.taken). The code takes the visit whose work is done first by the contractors' signed
// offers, which is not the earliest one when another that fits is sooner and needs a second visit. site: this site's name;
// list: the picked contractor's, as in readAsWords.
export function whyThisOne(repair, visit, site, list) {
  const overdue = Boolean(visit.deadlines?.[0]?.overdueDays);
  const terms = [...(overdue || visit.late ? [] : ["the deadline"]), "a valid license", ...(repair.doorNeeded ? ["the tenant's yes"] : [])];
  const sooner = repair.alsoFits().some((o) => o.window < visit.window);
  if (visit.taken) {
    return `You took this offer. On the receipt it is the ${sooner ? "visit to be done first" : "earliest visit"} at $${visit.priceUsd} or less that fits ${listed(terms)}${sooner ? ", by the sites' signed offers" : ""}; `
      + "dearer offers are left out, as with any limit.";
  }
  const why = overdue ? "The deadline has passed" : visit.late ? notBy(visit.late) : "";
  const fits = listed(["your limit", ...terms]);
  const { parties } = repair.receipt.receipt;
  const signed = (id) => !repair.signaturesUnchecked && parties.some((p) => p.id === id && p.signed);
  const { party } = repair.receipt.receipt.decision;
  const work = tradeWords(repair.offers.get(party).trade, list);
  const length = signed(party) ? `${whose(shownName(visit.contractor))} site signed ${visit.finishDays
    ? `a first visit of ${hoursLong(visit.hours)}, with its ${work} work finished ${plural(visit.finishDays, "day")} later, on a second visit` : `that this one visit of ${hoursLong(visit.hours)} finishes its ${work} work`}`
    + `${signed(repair.tenant.id) ? `, and the tenant's page signed a yes for this time and for visits of up to ${hoursLong(repair.doorMaxHours)}` : ""}. ` : "";
  return `${sooner ? `${why ? `${why}. ` : ""}Of the visits that fit ${fits}, this one is done first, by the sites' signed offers.` : `${why ? `${why}, so this is the earliest time` : "The earliest time"} that fits ${fits}.`} ${length}`
    + `Picked by ${site}'s code from the sites' signed answers, not by an AI model. Each contractor's assistant read the order and chose the line of its price list; its server set and signed the price. No assistant can change a price, a time or a license check.`;
}

// "Also fits", under the picked visit, for another offer that fits too (alsoFits in repair.js): when and for how much,
// next to the picked visit, by the day on which each contractor's own work is done. An offer that some limit of the owner's
// would pick (limitBelow) can be taken; of any other the line says why the code never picks it: it is no cheaper, or
// cheaper than the picked one and behind a third (behind). An offer that needs a second visit (finishDays above 0) says so
// first, and that the day is by it. picked: the window of the picked visit.
export function alsoFitsWords({ contractor, window, usd, finishDays = 0, laterDays, lessUsd, limitBelow, behind }, picked) {
  const offer = `Also fits: ${shownName(contractor)}, ${onDay(window)}, ${atHour(window)}, $${usd} — ${finishDays ? "needs a second visit, " : ""}`;
  if (limitBelow === null && lessUsd <= 0) {
    return `${offer}${window === picked && !laterDays ? "at the same time" : window < picked ? "done later by its offer" : "later"} and no cheaper, so the code never picks it.`;
  }
  const when = laterDays ? `${plural(laterDays, "day")} later` : "the same day";
  const next = `${offer}${finishDays ? `done ${when} by its offer` : when}, $${lessUsd} less.`;
  return limitBelow === null ? `${next} ${shownName(behind)} is sooner and costs no more, so the code never picks it.` : next;
}

// The visit the owner took in place of the one the code picks, "Tamarack Repairs, Thu, Dec 31, 9–11 AM, $219.", and
// the one passed over (Repair.passedOver).
export function takenWords({ contractor, window, hours, priceUsd }) {
  const end = new Date(Date.parse(`${window}:00Z`) + hours * 3_600_000).toISOString().slice(0, 16);
  const [from, to] = [atHour(window), atHour(end)];
  return `${shownName(contractor)}, ${onDay(window)}, ${from.slice(-2) === to.slice(-2) ? from.slice(0, -3) : from}–${to}, $${priceUsd}.`;
}
export const passedOverWords = ({ contractor, window, usd }) => `You passed over ${shownName(contractor)}, ${onDay(window)}, $${usd}.`;

// What the code went around on the way to the picked visit, in one line: the contractors it left out, each with why, and the
// times at which the tenant's door is shut. silent: the ids of the contractors that were asked and did not answer. "" when
// there was nothing in the way.
const LEFT_OUT = { price: () => "over your limit", declined: () => "does not do this kind of work", far: () => "no time soon enough for the tenant's page", expired: () => "offer expired",
  deadline: (p) => (p.finishDays ? "finished after the deadline" : "no time by the deadline"),
  license: (p, today) => (p.reason === "not-found" ? "license not in the register" : p.reason === "expires" ? `license expires ${day(p.expires, { today })}`
    : `license ${p.status.toLowerCase()}${p.status === "Expired" && p.expires ? ` ${day(p.expires, { today })}` : ""}`) };
const leftOut = (problems, today) => problems.map((x) => LEFT_OUT[x.kind]?.(x, today) ?? "offer refused").join(", ");
export function onTheWayWords(repair, silent = new Set()) {
  const today = repair.today();
  const out = repair.contractors.flatMap((p) => {
    const problems = repair.problems(p.id);
    const why = problems.length ? leftOut(problems, today) : silent.has(p.id) && !repair.offers.has(p.id) ? "no answer" : "";
    return why ? [`${shownName(p.name)} left out (${why})`] : [];
  });
  const answers = Object.values(repair.answers ?? {});
  const shut = answers.filter((a) => a === "no").length;
  if (shut) out.push(`the tenant's door shut at ${shut} of ${answers.length} times`);
  return out.length ? `Before this visit was picked: ${out.join("; ")}.` : "";
}

// A partner's row once a visit is picked, folded to a line, after the partner's name: the kind of work by the contractor's own
// price list, its price and what became of its offer, or why there is none to use; to how many of the times the tenant's page
// said yes, also when the owner's limit has left none of them to ask about. visit: Repair.visit();
// fits: the ids of the contractors whose offers fit too; over: the one that the owner has passed over; silent, questions:
// as Board keeps them; lists: the contractors' price lists by their ids, each as in readAsWords.
export function foldedWords(repair, id, { visit = null, fits = [], over = null, silent = new Set(), questions = new Map(), lists = new Map() }) {
  if (id === repair.tenant.id) {
    if (!repair.doorNeeded) return "not needed";
    const { said } = repair;
    const answers = Object.values(repair.answers ?? (!repair.doorWindows.length && said?.day === repair.today() ? said.answers : {}));
    if (answers.length) return `yes to ${answers.filter((a) => a === "yes").length} of ${plural(answers.length, "time")}`;
    return repair.rejected.has(id) ? "answer refused" : repair.doorWindows.length ? "not asked" : "no time to ask about";
  }
  const offer = repair.offers.get(id);
  const problems = repair.problems(id);
  // Declined by the contractor's site, or by the visitor on its card.
  if (!offer) {
    if (problems.length) return problems[0].kind === "declined" ? "declined" : "offer refused";
    return repair.asked.get(id) === "declined" ? "you declined" : questions.has(id) ? "asked a question" : silent.has(id) ? "no answer" : "not asked";
  }
  const picked = visit?.offerId === offer.offerId;
  const kind = `${tradeWords(offer.trade, lists.get(id))} · `;
  // A booked offer stays booked when the day it was good for is over.
  if (problems.length && !(picked && repair.booking)) return `${kind}${problems.every((p) => p.kind === "price") ? `$${offer.usd} · over your limit` : `not usable: ${leftOut(problems, repair.today())}`}`;
  const times = repair.usableWindows(id);
  const said = (answer) => (window) => repair.answers?.[window] === answer;
  const what = picked ? `${repair.booking ? "booked" : "picked"}${visit.late ? `, ${plural(visit.late.laterDays, "day")} late` : ""}`
    : fits.includes(id) ? "also fits" : over === id ? "passed over" : times.every(said("no")) ? "tenant's door shut at its times"
      : times.some(said("yes")) ? "visit longer than the tenant's yes" : "tenant not asked about its times";
  return `${kind}$${offer.usd} · ${what}`;
}

// Under a booked visit, after the line on the owner's report to the city (Repair.reportLine): how to make it.
export const HOW_TO_CERTIFY = { words: "How to certify (HPD)", href: "https://www.nyc.gov/site/hpd/services-and-information/clear-violations.page" };

// The owner took another offer, and its time is not among those the tenant's page has answered for.
export const ASK_AGAIN = "Press step 2 again: the tenant's page has not answered for this time yet.";
// In the example run, with a visit picked of a contractor that the recorded run did not book. booked: the name of the
// one it did; limit: the limit it had, when another one has picked this visit, else null.
export const notRecordedWords = (contractor, booked, limit) => `No booking with ${shownName(contractor)} was recorded: this example run booked ${shownName(booked)}.${
  limit === null ? "" : ` Set the limit back to $${limit} to go on with that one.`}`;
// In it, too, with a limit that lets in times the recorded run did not ask the tenant's page about: with that run's limit it goes on.
export const notAskedWords = (limit) => `In the recorded run the tenant's page was not asked about these times. Set the limit back to $${limit} to go on.`;

// The first screen's panel (Example.showFirst): how many price lists read the one order, and what came of it in each. read: the
// offer, { trade, usd }; null for a no; undefined when that contractor gave no answer. list: as in readAsWords.
export const firstRunTitle = (contractors) => `One city order, ${inWord(contractors)} price list${contractors === 1 ? "" : "s"}`;
export const firstReadWords = (read, list) => (read ? `read as its ${tradeWords(read.trade, list)} · $${read.usd}` : read === null ? "declined: no such line on its price list" : "no answer");

// A building's address as people write it: "705 Gerard Ave, Bronx" of the one that the copy lists as "705 GERARD AVENUE, Bronx 10451".
export const shortAddress = ({ address, label }) => `${address.housenumber} ${shortStreet(address.streetname)}, ${label.split(", ").at(-1).replace(/ \d{5}$/, "")}`;

// The line under the step buttons: how many model calls this repair has taken, whose they were, and what the provider
// itself said of their tokens and price; nothing is worked out in its place. calls: as Board.calls has them; site: this site's
// name; on: the model, and who pays for it; again: the page was loaded again, and the calls before that are not here.
export function callsWords(calls, { site, on, again = false }) {
  const add = (list, what) => list.reduce((sum, call) => sum + call[what], 0);
  const whose = [["send", `by ${site}'s assistant to send the requests`], ["read", "by the other sites' assistants to read them"], ["chat", "for the open chat"]]
    .map(([by, words]) => [calls.filter((call) => call.by === by).length, words]).filter(([n]) => n).map((part) => part.join(" "));
  const lost = calls.filter((call) => !call.answered).length;
  const counted = calls.filter((call) => call.tokens !== null);
  const spent = [counted.length ? `${add(counted, "tokens").toLocaleString("en-US")} tokens` : "", counted.length && counted.every((call) => call.usd !== null) ? usdWords(add(counted, "usd")) : ""].filter(Boolean).join(", ");
  const some = counted.length < calls.length ? ` for the ${plural(counted.length, "call")} the provider counted` : "";
  return `Model calls ${again ? "since the page was loaded again" : "for this repair"}: ${calls.length} — ${whose.join(", ")}. ${lost ? `${lost} brought no answer. ` : ""}${spent ? `${spent}${some}, on` : "On"} ${on}.`;
}

// The calls one by one, the first row their headings: whose assistant made each, for what, and the provider's own tokens
// and price; no column of prices when it sent none.
export function callsTable(calls) {
  const FOR = { send: "send the requests", read: "read the request" };
  const priced = calls.some((call) => call.usd !== null);
  const line = (whose, what, tokens, usd) => [whose, what, tokens, ...(priced ? [usd] : [])];
  return [line("Whose assistant", "What for", "Tokens", "Price"), ...calls.map((call) => line(call.whose, call.step ? `step ${call.step}: ${FOR[call.by]}` : "open chat",
    call.tokens !== null ? call.tokens.toLocaleString("en-US") : call.answered ? "not said" : "no answer", call.usd !== null ? usdWords(call.usd) : "—"))];
}

// A provider's price of a few calls, which is mostly a part of a cent.
const usdWords = (usd) => (!usd ? "$0" : usd < 0.0001 ? "less than $0.0001" : `$${usd.toFixed(usd < 1 ? 4 : 2)}`);

// The tenant's row: whose answers these are. A sample page is called one, and none of its answers is a person's (said,
// next to the answers).
export function tenantWords(tenant, apartment) {
  const place = placeOf(apartment);
  if (!isSample(tenant.name)) return { name: place.tenant, said: "" };
  const where = place.floor ? `${/floor$/.test(place.floor) ? "on" : "in"} the ${place.floor}` : `in apartment ${place.apartment}`;
  return { name: "Sample tenant page", said: place.whole ? "" : `Sample answers: nobody ${where} was asked.` };
}

// Under the tenant's answers: how long a visit its yes covers, when there is a yes, and that its page signed them.
export function doorTerms(answers, maxHours, signed) {
  const yes = Object.values(answers).includes("yes") ? `Yes to visits of up to ${hoursLong(maxHours)}` : "";
  return `${yes}${signed ? (yes ? " · signed" : "Signed") : ""}`;
}

// The folded lines at the foot of the board, by what they are about: "About this run: sample partners, trial model,
// 7 model calls". samples: whether the partners' sites are samples; on: whose model the steps run on, "" when that is
// not known or none does; calls: how many model calls the steps have made.
export const aboutRunWords = ({ samples, on, calls }) => `About this run: ${[samples ? "sample partners" : "", on, calls ? plural(calls, "model call") : ""].filter(Boolean).join(", ")}`;

// The conversation as the assistant reads it before a step's message: without the steps sent before
// it and without every turn that ended in one of the two fixed lines. The runtime keeps of a turn the
// visitor's text and the assistant's last words, not its calls, so an earlier step reads as "a step's
// message is answered with that line", and a model then answers the next step with the line, asking
// no one. history: the runtime's turns, [{ role, content }]; sent: the texts of the steps' messages
// the board has sent; fixed: the two lines. A text with no answer yet stays.
export function withoutSteps(history, sent, fixed) {
  const kept = [];
  let turn = [];
  for (const entry of history) {
    turn.push(entry);
    if (entry?.role !== "assistant") continue;
    const step = fixed.includes(String(entry.content ?? "").trim()) || turn.some((e) => e?.role === "user" && sent.has(String(e.content ?? "").trim()));
    if (!step) kept.push(...turn);
    turn = [];
  }
  return [...kept, ...turn];
}

// Whether a step's message ended with no site asked and nothing in the way of asking again: the
// assistant answered (answers: its model calls that came back) and called no tool at all (tools: the
// results it got, a call the page stopped among them), so no card was shown (cards), no partner
// answered (heard) and no partner's page returned anything (returned); the provider refused nothing
// and asks for no wait (trouble, notice, hold); and the violation is the one the message began with
// (moved).
export function noSiteAsked({ step, moved, cards, heard, returned, tools, answers, trouble, notice, hold }) {
  return Boolean(step) && !moved && !cards && !heard && !returned && !tools && answers > 0 && !trouble && !notice && !hold;
}

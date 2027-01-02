// One repair visit, agreed in three steps with the partner sites:
//   1. sealed offers from the contractors' sites,
//   2. the tenant's door: yes or no for the windows that are still possible (a violation of
//      the whole building has no apartment door, so the code picks the visit after step 1),
//   3. the booking, confirmed in the chosen contractor's own window.
// The site's code, not the model, writes every request, checks every offer line and licence,
// and picks the visit with the Accord solver. The model only sends the requests the code
// wrote; each partner's answer comes back to the code directly (takeAnswer), and what counts in
// it is checked here. An offer and the tenant's yes or no count only as the line the partner's
// server wrote, and only when that partner's own page returned that line to this page through its
// bridge in the same message, with the server's signature next to it. The line is taken from what the
// page returned, and the assistant's words are not read: a line it left out, changed or wrote
// itself changes nothing (ownOffer, ownAnswer). They count only in a step, whose request the code
// wrote: nothing a partner says in the open chat comes here. The line's checksum shows that it was not
// changed on the way, but it is not a signature, and anyone can compute one. The signature must be
// made with a key the partner's site publishes, on exactly the terms the line gives, a contractor's for
// exactly the city's order that this code sent with the request (offerArgs), and hold today (checkSigned).
// It goes onto the receipt, where anyone can check it again (accord/signed.js). The contractor of the picked visit, and no other, gets the address and the tenant's
// signed answer, from this code (bookingArgs). A booking is read from what the contractor's window
// returned, not from its assistant's words, and must be for the picked visit, its price and its receipt;
// its reference is one the code works out itself, and its site must have signed exactly this booking.
//
// The same module runs in the browser and in Node.

import { KINDS, canCheckSignatures, canonicalJson, daysBetween, holdsOn, issueReceipt, madeBy, readSigned, readStatement, sha256Hex, solve } from "../accord/index.js";
import { answerStatement, readAnswerLine } from "./answer-line.js";
import { MAX_ORDER, bookedStatement, bookingReference, isOrder, offerStatement, readOfferLine } from "./offer-line.js";
import { VALID_LICENSE_STATUSES, namesAddress, shortDate, wholeBuilding } from "./nyc-copy.js";
import { plain } from "./plain.js";
import { checkBooking } from "../verify/check.js";

export const MAX_REQUEST = 140;            // the longest request to a partner's site, but for step 1's
export const MAX_ORDER_REQUEST = 400;      // step 1's, which has the city's order in it
const MAX_ASKED = 6;                       // the most visit times one step 2 asks about: more do not fit in a request
export const DOOR_DAYS = 14;               // how far ahead the tenant's page answers (HORIZON_DAYS in parties/lib/tenant.js)
export const LICENCE_LABEL = "Home improvement contractor license";
// Step 1 with no limit yet, and what is no limit (setOwnerLimit).
export const LIMIT_FIRST = "Type your limit first: the most you would pay for this repair. The contractors do not get it.";
export const NOT_A_LIMIT = "The limit must be a number of dollars, 0 or more.";
// Once a visit is booked: another limit or another choice would give another receipt, and a second booking.
export const BOOKED_STAYS = "This visit is booked, so the limit and the choice stay as they are.";
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// What the page looks for in a partner's answer.
const OFFER_START = /offer=[A-Z0-9-]{4,24}; /;
const REFERENCE_IN_TEXT = /\b[A-Z]{2,4}B-[0-9A-F]{6}\b/;
const HASH_IN_TEXT = /\b[0-9a-f]{64}\b/;
const WINDOW_IN_TEXT = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/g;
// How much of a partner's own words its row quotes: its server's longest refusal fits whole, and a longer text ends
// after a whole word. They are quoted as one line; no character in them can turn it around (kit/plain.js), and no quotation
// mark in them ends the quotation.
const QUOTE_MAX = 160;
const LONG_WORD = 30;
const oneLine = (words) => {
  const line = plain(words.replace(/\s+/g, " ").replace(/[“”„‟]/g, '"'));
  if (line.length <= QUOTE_MAX) return line;
  const end = line.lastIndexOf(" ", QUOTE_MAX);
  return `${line.slice(0, end > QUOTE_MAX - LONG_WORD ? end : QUOTE_MAX)}…`;
};
const quote = (words) => `“${oneLine(words)}”`;
// Why the tenant's answer was refused, as the board shows it.
const ANSWER_REFUSED = {
  noLine: "Answer refused: the tenant's page answered without its answer line, so the site cannot check it. Ask the tenant's page again.",
  changed: "Answer refused: the tenant's answer was changed on the way, so it does not match what the tenant's page wrote. Ask the tenant's page again.",
  otherPage: "Answer refused: this answer line is not from the tenant's page.",
  notGiven: "Answer refused: the tenant's page did not give this answer line. Ask the tenant's page again.",
  noLength: "Answer refused: the tenant's page did not say how long a visit its yes covers. Ask the tenant's page again.",
  otherTimes: "Answer refused: the tenant's page answered for other times than the ones it was asked about. Ask the tenant's page again.",
  unsigned: "Answer refused: the tenant's page did not sign this answer. Ask the tenant's page again.",
  signature: "Answer refused: the signature on this answer does not fit the key on the tenant's page. Ask the tenant's page again.",
  "no-key": "Answer refused: the signing key of the tenant's page could not be read. Ask the tenant's page again.",
  day: "Answer refused: the tenant's page signed this answer on another day than today on this computer. Check the computer's date, then ask the tenant's page again.",
  browser: "Answer refused: this browser cannot check signatures. Update the browser, or see the example run.",
};
// Why a contractor's signature was refused, as the assistant reads it; the board has its own words
// (offerWhy in board-words.js).
const OFFER_NOT_SIGNED = {
  signature: (name, offerId) => `The signature on offer ${offerId} does not fit the key on ${name}'s site.`,
  order: (name, offerId) => `${name}'s site did not sign the city's order that it priced in offer ${offerId}.`,
  "no-key": (name) => `The signing key of ${name}'s site could not be read.`,
  day: (name, offerId) => `Offer ${offerId} was signed for a later day than today on this computer.`,
  browser: () => "This browser cannot check signatures.",
};

// Step 3 ended with no booking: the contractor's window gave none.
export const NOT_CONFIRMED = "Not booked: the contractor's window did not confirm a booking.";
const MAX_TEXT = 600;                      // how much of the city's text a contractor's window takes
// Why the booking the contractor's window gave does not count, by what checkBooking says of its signature.
const BOOKING_REFUSED = {
  unsigned: "Not booked: the contractor's site did not sign the booking.",
  other: "Not booked: the contractor's site signed a booking for another visit, address or receipt.",
  "no-key": "Not booked: the contractor's signing key could not be read from its site. Press “Book this visit” again.",
  browser: "Not booked: this browser cannot check signatures. Update the browser, or see the example run.",
};

// Whether a partner's page returned this line. returned: what its bridge gave in the message;
// null when that is not known: an example run recorded before the sites signed their answers.
const gave = (returned, line) => !returned || returned.some((v) => v?.line === line);
// The booking the contractor's window returned, if it did: its reference and the price it is for.
const bookingIn = (returned) => returned?.find((v) => v?.ok === true && typeof v.reference === "string" && typeof v.usd === "number");

// The city's order as the contractors get it in step 1 and sign it: what is to be done, in the city's own words, and not
// where. Each contractor's assistant finds the work in its own price list. The city's text starts with the law and ends
// with the place, "… LOCATED AT APT 3H, 3rd STORY, 2nd APARTMENT FROM NORTH AT EAST"; some older ones have the place
// before the work, or none of these words. So the order starts at the first of the verbs that these texts order with,
// and ends before the first words that say where: an apartment, a story or a floor with a number, a house, a street, a
// section of the building or one of its houses by a number, an elevator's number at the city, a tenant by name. Which room and
// which wall are in it.
const ORDER_VERB = /\b(?:REPAIR|REPLACE|REFIT|INSTALL|PAINT|PROVIDE|REMOVE|ABATE|SCRAPE|RESTORE|SECURE|MAKE|FURNISH|ARRANGE|PLASTER|FIX|ADJUST|CLEAN|SEAL|RESET|WHITEWASH|SAFEGUARD|CLOSE|PAVE|FIRE RETARD|MAINTAIN)\b/;
const ORDER_WHERE = new RegExp([
  "LOCATED AT",
  "(?:APARTMENT|APT|UNIT)S?(?:\\d|\\b[ .]*(?:NO\\b)?[ .(#']*(?:[A-Z]{0,2}\\d|([A-Z])\\1?\\b|NUMBER HIDDEN))", // the last: as the example has it (withoutNumber in nyc-copy.js)
  "(?:\\d+ ?(?:ST|ND|RD|TH)?|FIRST|SECOND|THIRD|FOURTH|FIFTH|SIXTH|SEVENTH|EIGHTH|NINTH|TENTH)[ .-]*(?:STOR(?:Y|IES|EY)|(?:STYS?|FLR?|FLOORS?(?! (?:TILES?|BOARDS?)))\\b)",
  "\\d+(?:-\\d+)?(?:[A-Z]|ST|ND|RD|TH)? (?:(?!FROM|TO|AT|ON|IN|THE)[A-Z0-9]+ ){0,3}(?:STREET|AVENUE|AVE|ROAD|PLACE|BOULEVARD|BLVD|DRIVE|PARKWAY)\\b",
  "AKA\\b",
  "SECTION '", "(?:SECTION|BUILDING|BLDG)[ (']*(?:(?:AT|S) )?[A-Z]?\\d{3}", "(?:BUILDING|BLDG)[ (']*\\d{1,2}[A-Z]?\\b(?! ?ST[YO])",
  "(?:\\d[A-Z]\\d|[A-Z]\\d\\d)\\d\\d",
  "(?:MRS?|MS)\\b",
].map((words) => `\\b(?:${words})`).join("|"));
// What is left open at the end once the place is cut off: "… AT DOOR LEADING TO".
const LEFT_OPEN = /(?:[ ,;:(#./=&-]|\b(?:AT|TO|BY|IN|OF|ON|FOR|FROM|BETWEEN|THE|AND|NEAR|WITH|LEADING|MARKED|LABELL?ED|NYC|ID))+$/;

// address: the building's, as this site writes it. The few texts that have no such verb, or name the violation's house all
// the same, give no more than that it is a repair.
export function orderOf(violation, address = "") {
  const text = cityWords(violation.text);
  const from = text.search(ORDER_VERB);
  let order = from < 0 ? "" : withoutApartment(text.slice(from).split(ORDER_WHERE)[0], violation.apartment);
  if (order.length > MAX_ORDER) order = order.slice(0, order.lastIndexOf(" ", MAX_ORDER));
  order = order.replace(LEFT_OPEN, "");
  if (order.includes(" ") && !namesAddress(order, address)) return order;
  return `GENERAL REPAIR IN ${wholeBuilding(violation.apartment) ? "A COMMON PART OF THE BUILDING" : "AN APARTMENT"}`;
}
// The city's text in the letters and marks that an order has.
const cityWords = (text) => String(text ?? "").toUpperCase().replace(/[^A-Z0-9]/g, (mark) => (isOrder(mark) ? mark : " ")).replace(/ +/g, " ").replace(/ (?=[,.;])/g, "");
// "4D" by itself, and in other spellings, with the word that leads to it ("AT ENTRANCE TO 4D"): what the text says after it
// is of the work. An apartment that is only a number or letters, and one that the city calls "1ST", are in the text for
// other things; after a word for an apartment they are cut off with it (ORDER_WHERE).
function withoutApartment(order, apartment) {
  const name = String(apartment ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (!/\d/.test(name) || !/[A-Z]/.test(name) || /^\d+(?:ST|ND|RD|TH)$/.test(name)) return order;
  return order.replace(new RegExp(`(?:\\b(?:AT|TO|OF|IN|ON|FROM|FOR|BY|NEAR) )?\\b${[...name].join("[ -]?")}\\b`, "g"), "").replace(/ +/g, " ").replace(/ (?=[,.;])/g, "");
}

// Whether an order that a contractor signed is this violation's: the one orderOf gives, or one that goes on after it in the
// city's own words, as those of the days when the places after it were not all cut off.
export function isOrderOf(said, violation, address) {
  const order = orderOf(violation, address);
  return said === order || (typeof said === "string" && said.startsWith(order) && !/^[A-Z0-9]/.test(said.slice(order.length)) && cityWords(violation.text).includes(said));
}

// The kind of work by which the page heads a violation (violationTitle in board-words.js), by the first rule that matches
// the city's text; the contractors do not get it.
const TRADE_RULES = [
  ["plaster_paint", /PLASTER|PAINT/],
  ["doors_floors", /\bDOORS?\b|FLOOR|SADDLE|THRESHOLD|\bTILES?\b/],
];
const DEFAULT_TRADE = "carpentry";
const BORO_WORDS = { 1: "MANHATTAN", 2: "BRONX", 3: "BROOKLYN", 4: "QUEENS", 5: "STATEN ISLAND" };

export function tradeFor(violation) {
  if (violation.work?.type !== "general_repair") return null;
  const text = String(violation.text || "").toUpperCase();
  return TRADE_RULES.find(([, re]) => re.test(text))?.[0] ?? DEFAULT_TRADE;
}

// "Sat, Jan 2, 2027"; today: a day whose year is not named.
export const withWeekday = (date, today) => `${DAY_NAMES[new Date(`${date}T00:00:00Z`).getUTCDay()]}, ${shortDate(date, today)}`;

const addDays = (date, days) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
// The day on which the work of a visit is finished: its own, or so many days later on a second visit.
const finishDay = (window, finishDays = 0) => addDays(window.slice(0, 10), finishDays);

// The offers of a deal that fit every term too, next to the one the solver picks: each with the visit of its
// own that finishes the work first, in the order in which the solver would pick them if the ones before were not there.
// [{ party, offer, window, usd, laterDays, lessUsd, limitBelow }]: laterDays, how many days after the work of
// the picked visit its own is finished, 0 on the same day; lessUsd, how much cheaper than it, below 0 when dearer.
// limitBelow: with the owner's limit below this many dollars, and not below its own usd, the solver picks
// this offer, since every offer before it is then over the limit; null when no limit does that, because an
// offer before it costs no more: behind, the party of the first such one. Empty when no visit fits.
export function alsoFits(deal) {
  const picks = [];
  const without = () => ({ ...deal, parties: deal.parties.map((p) => ({ ...p, terms: p.terms.filter((t) => t.kind !== "offer" || !picks.some((d) => d.offer === t.id)) })) });
  for (let next = solve(deal); next.agreed; next = solve(without())) picks.push(next.decision);
  const [picked, ...others] = picks;
  const finished = (d) => finishDay(d.window, deal.parties.flatMap((p) => p.terms).find((t) => t.kind === "offer" && t.id === d.offer).finishDays);
  return others.map(({ party, offer, window, usd }, i) => {
    const before = picks.slice(0, i + 1);
    const behind = before.find((d) => d.usd <= usd)?.party ?? null;
    return { party, offer, window, usd, laterDays: daysBetween(finished(picked), finished({ window, offer })),
      lessUsd: Math.round((picked.usd - usd) * 100) / 100, limitBelow: behind ? null : Math.min(...before.map((d) => d.usd)), behind };
  });
}

export class Repair {
  // partners: [{ id, role, name, sample?, demoBooking?, network, url, page, tool, offerPrefix?, licence?, doorKey? }]
  // licence(number) -> Promise<{ number, status, expires, register }>, status null when the
  //   register has no such number
  // keys(partner, { fresh }) -> Promise<the public keys the partner's site publishes>; rejects when
  //   they cannot be read. fresh: read again, not from what was read before
  // today() -> "YYYY-MM-DD" in New York; clock() -> the hour there, "15:04", null when nobody gives it; sources: the
  //   data copies, for the receipt
  // ownerLimit: null until the owner gives one, and step 1 asks nobody before that. The page never puts a
  // number of its own there: the limit is the owner's yes.
  constructor({ partners, licence, keys = null, today, clock = null, sources = [], ownerLimit = null }) {
    this.partners = partners;
    this.contractors = partners.filter((p) => p.role === "contractor");
    this.tenant = partners.find((p) => p.role === "tenant");
    this.lookUpLicence = licence;
    this.lookUpKeys = keys;
    this.canCheck = canCheckSignatures; // () -> Promise<whether signatures can be checked here>
    this.signaturesUnchecked = false;   // only the example run sets it, where they cannot be: see checkSigned
    this.listsNeeded = true;            // only the example run unsets it: it asks no tenant's page, and its record has no lists of times
    this.today = today;
    this.clock = clock;
    this.sources = sources;
    this.ownerLimit = ownerLimit;
    this.building = null;
    this.violation = null;
    this.plans = 0;                 // how many times a violation was planned: an answer belongs to the plan it came in
    this.reset();
  }

  reset() {
    this.offers = new Map();        // partner id -> accepted offer
    this.rejected = new Map();      // partner id -> why its line was refused
    this.refusals = new Map();      // contractor's id -> the same, as data for the board: { kind, ... }
    this.asked = new Map();         // partner id -> "allowed" | "declined" | "skipped", in the last step
    this.askedWindows = null;       // the windows the owner's terms allow: step 2 asks the tenant about them
    this.later = [];                // the later windows they allow, which that request has no room for
    this.askedUpTo = null;          // the highest price of the offers these windows are of (cap)
    this.checkedOn = null;          // the day on which they were worked out
    this.answers = null;            // window -> "yes" | "no"
    this.doorMaxHours = null;       // the longest visit the yeses among them are for, in hours
    this.doorSigned = null;         // the tenant's signature on those answers: { statement, sig }
    this.said = null;               // every answer the tenant's page gave for this repair on a day: { day, answers, maxHours }
    this.late = null;               // the owner takes the earliest visit after the deadline: why none is by it (lateReason)
    this.taken = null;              // the offer the owner took in place of the one the code picks: { offerId, usd }
    this.outcome = null;           // the solver's answer after step 1 or step 2
    this.receipt = null;            // { receipt, text, sha256 }
    this.booking = null;
  }

  // building: { id, label, address: { boroid }, officialUrl }; violation: a row from
  // describeViolation() in nyc-copy.js.
  start(building, violation) {
    this.building = building;
    this.violation = violation;
    this.plans += 1;
    this.reset();
    return this.view();
  }

  // A new limit changes what the code accepts: the offers stay, and the visit is worked out again.
  // An empty field is not a limit of 0: the limit stays as it was. So it does once the visit is booked.
  async setOwnerLimit(usd) {
    if (this.booking) return { ok: false, reason: BOOKED_STAYS };
    const value = usd === "" ? NaN : Number(usd);
    if (!Number.isFinite(value) || value < 0) return { ok: false, reason: NOT_A_LIMIT };
    this.ownerLimit = Math.round(value * 100) / 100;
    this.taken = null;
    await this.workAgain();
    return { ok: true, ownerLimitUsd: this.ownerLimit };
  }

  // The owner takes one of the other offers that fit (alsoFits), one that a limit could pick: until a new
  // limit, a new offer or a new plan the deal is as with a limit at its price (cap), on the same answers.
  // So its receipt is the one of such a limit, and the check follows it. The owner's limit stays as it is.
  async take(offerId) {
    if (this.booking) return { ok: false, reason: BOOKED_STAYS };
    const other = this.alsoFits().find((o) => o.offer === offerId && o.limitBelow !== null);
    if (other) await this.choose({ offerId, usd: other.usd });
    return other && this.taken ? { ok: true } : { ok: false, reason: "That offer cannot be taken now." };
  }

  // Back to the visit the code picks, the one whose work is finished first.
  async backToEarliest() {
    if (this.booking) return { ok: false, reason: BOOKED_STAYS };
    if (!this.taken) return { ok: false, reason: "No other offer has been taken." };
    await this.choose(null);
    return { ok: true };
  }

  // With a visit picked today, the tenant's page has been asked all that the choice needs: at once. Else, and when it
  // was asked under a lower price than the one that counts now, the times are looked at again (workAgain).
  async choose(taken) {
    this.taken = taken;
    if (this.receipt?.receipt.asOf === this.today() && this.cap <= this.askedUpTo) await this.decide();
    else await this.workAgain();
  }

  // The highest price in the deal and in what the tenant is asked about. A contractor's row on the board goes by
  // the owner's limit: an offer the owner passed over is as usable as before.
  get cap() { return this.taken ? Math.min(this.ownerLimit, this.taken.usd) : this.ownerLimit; }

  // The owner takes the earliest visit after the deadline, offered when no visit by it is possible
  // (outcome.late): the owner then names no deadline, and the steps go on as usual. It is over with a new
  // plan, and as soon as a visit by the deadline is possible again (checkOffers).
  async takeLate() {
    if (this.booking) return { ok: false, reason: BOOKED_STAYS };
    if (!this.outcome?.late) return { ok: false, reason: "No visit after the deadline to take now." };
    this.late = this.outcome.late.reason;
    await this.workAgain();
    return { ok: true };
  }

  // The owner's terms have changed: the windows and the decision are worked out again. Answers the
  // tenant already gave are kept while they cover every window still possible; otherwise step 2 is
  // asked again. Signed answers go onto the receipt as the tenant's page signed them, so they are kept
  // whole, also those for windows of an offer that is over the limit, and only while the signature
  // holds. With no apartment door the visit is picked again at once.
  async workAgain() {
    const { answers, doorMaxHours, doorSigned: signed } = this;
    if (this.offers.size) this.checkOffers();
    if (!this.doorNeeded) {
      if (this.askedWindows?.length) await this.decide();
    } else if (answers && this.askedWindows.length && this.askedWindows.every((w) => w in answers)
      && (!signed || holdsOn(readStatement(signed), this.today()))) {
      this.answers = signed ? answers : Object.fromEntries(this.askedWindows.map((w) => [w, answers[w]]));
      this.doorMaxHours = doorMaxHours;
      this.doorSigned = signed;
      await this.decide();
    }
  }

  // What the contractors are asked to price (orderOf); null for work that no contractor here does.
  get order() { return this.violation?.work?.type === "general_repair" ? orderOf(this.violation, this.building.label) : null; }
  get borough() { return this.building ? BORO_WORDS[this.building.address.boroid] : null; }
  // The violation's apartment as the city writes it; "" for a violation of the whole building.
  get apartment() { return this.violation ? String(this.violation.apartment ?? "").trim() : ""; }
  // A violation of the whole building has no tenant's door to ask about: the owner or the super
  // lets the contractor in. Step 2 is not needed, and the code picks the visit after step 1.
  // The city marks some such violations with an apartment of BLDG or ENTIRE.
  get doorNeeded() { return !wholeBuilding(this.apartment); }
  // The windows step 2 asks about now: the first of them (checkOffers), and the next once the answers open the
  // door for no visit offered at them: a no to all, or a yes only for shorter visits.
  get doorWindows() {
    const shut = this.answers && !this.receipt && !this.askedWindows.some((w) => this.answers[w] === "yes"
      && [...this.offers.values()].some((o) => this.usableWindows(o.partner).includes(w) && (this.doorMaxHours === null || o.hours <= this.doorMaxHours)));
    return shut && this.later.length ? this.later.slice(0, MAX_ASKED).sort() : this.askedWindows;
  }
  // The day on which the offers and their times are judged: today, and once a visit is booked the day of its receipt.
  get dealDay() { return this.booking ? this.receipt.receipt.asOf : this.today(); }
  // The tenant's page refuses a whole request for one window further ahead than it answers.
  inReach(window) { return !this.doorNeeded || window.slice(0, 10) <= addDays(this.dealDay, DOOR_DAYS); }

  // The next step: 1, 2, 3 or "done"; null when no violation is chosen.
  get step() {
    if (!this.violation) return null;
    if (this.booking) return "done";
    if (this.receipt) return 3;
    if (this.doorNeeded && this.offers.size && this.askedWindows?.length) return 2;
    return 1;
  }

  partnerByTool(tool) { return this.partners.find((p) => p.tool === tool) ?? null; }
  partnerByHost(host) { return this.partners.find((p) => new URL(p.url).host === host) ?? null; }

  // The exact requests for a step: one per partner to ask, each at most MAX_REQUEST long, in step 1 MAX_ORDER_REQUEST.
  requests(step) {
    this.newDay();
    step ??= this.step;
    if (!this.violation) return { ok: false, reason: "Choose a violation first: press Plan the repair next to it." };
    if (!this.violation.plan?.offered) return { ok: false, reason: this.violation.plan?.reason ?? "No visit can be planned for this violation." };
    if (!this.order) return { ok: false, reason: `The sample contractors here do general repair only; this is ${this.violation.work.label.toLowerCase()} work.` };
    let list;
    if (step === 1) {
      if (this.ownerLimit === null) return { ok: false, reason: LIMIT_FIRST };
      const job = `Sealed offer in ${this.borough}, correct by ${this.violation.correctBy}, for this city order: ${this.order}`;
      // Retrying the step asks only the contractors with no answer yet (an offer line, a
      // line the code refused, or a no); with every answer in, or none, it asks them all. So it does with an
      // offer of an earlier day on the board: the tenant's page answers only for offers of today.
      const missing = [...this.offers.values()].some((o) => this.earlier(o)) ? [] : this.contractors.filter((p) => !this.offers.has(p.id) && !this.rejected.has(p.id));
      const asked = missing.length && missing.length < this.contractors.length ? missing : this.contractors;
      list = asked.map((p) => ({ partner: p.name, tool: p.tool, request: job }));
    } else if (step === 2) {
      if (!this.doorNeeded) {
        return { ok: false, reason: "This violation is for the whole building, so there is no apartment door to ask about. The visit is picked once the contractors have answered, and then it can be booked." };
      }
      if (!this.offers.size) return { ok: false, reason: "Ask the contractors first: there is no offer that is valid today." };
      if (!this.askedWindows?.length) return { ok: false, reason: this.outcome?.text ?? "No offered window is still possible." };
      // The tenant's page is one household's and knows its own apartment: neither it nor a model is told.
      list = [{ partner: this.tenant.name, tool: this.tenant.tool, request: `Is the apartment door open at ${this.doorWindows.join(",")}?` }];
    } else if (step === 3) {
      if (!this.receipt) return { ok: false, reason: `Ask ${this.doorNeeded && this.offers.size ? "the tenant's page" : "the contractors"} first: no visit has been picked yet.` };
      const d = this.receipt.receipt.decision;
      const offer = this.offers.get(d.party);
      if (this.past(offer)) return { ok: false, reason: `The picked offer was valid until ${shortDate(offer.validUntil)}. Ask the contractors again for a new one.` };
      const over = this.tooLate();
      if (over) return { ok: false, reason: over };
      // Left open past midnight: the contractor would refuse yesterday's yes. The tenant's page answers for offers of today only, so step 1 comes first.
      const yes = this.doorSigned && readStatement(this.doorSigned).day;
      if (yes && yes !== this.today()) {
        return { ok: false, reason: `The tenant's page gave its yes on ${shortDate(yes)}, and a contractor books only on a yes of the same day. Ask the contractors again for offers of today, then the tenant's page.` };
      }
      const partner = this.partners.find((p) => p.id === d.party);
      list = [{ partner: partner.name, tool: partner.tool,
        request: `Book window ${d.window} of offer ${d.offer}, receipt hash ${this.receipt.sha256}.` }];
    } else {
      return { ok: false, reason: "The steps are 1, 2 and 3." };
    }
    const most = step === 1 ? MAX_ORDER_REQUEST : MAX_REQUEST;
    for (const r of list) if (r.request.length > most) throw new Error(`Request longer than ${most}: ${r.request}`);
    return { ok: true, step, requests: list };
  }

  // The request the code wrote to one partner for a step; null when the step has none for it.
  requestTo(partnerId, step) {
    const written = this.requests(step);
    const partner = this.partners.find((p) => p.id === partnerId);
    return written.ok ? written.requests.find((q) => q.tool === partner?.tool)?.request ?? null : null;
  }

  // The step message a step button sends: what the step is, and each request exactly.
  stepMessage(step) {
    const r = this.requests(step);
    if (!r.ok) return r;
    const title = { 1: "Step 1, sealed offers", 2: "Step 2, the tenant's door", 3: "Step 3, confirm" }[step];
    return { ok: true, text: `${title}. ${r.requests.map((q) => `Ask ${q.tool}: ${q.request}`).join(" ")}` };
  }

  // A consent card's answer, or a call the page skipped, for the board. The tenant asked again
  // may answer again: an earlier refused answer no longer stands.
  noteAsked(partnerId, decision) {
    this.asked.set(partnerId, decision);
    if (partnerId === this.tenant.id && decision === "allowed") this.rejected.delete(partnerId);
  }

  // A partner's answer to a step: a contractor's offer line, the tenant's answer line, or the chosen
  // contractor's booking, which may also have been asked for in the open chat (the board hands in nothing
  // else of the chat: Board.traced). In steps 1 and 2 the board gives it as soon as the partner's own page
  // has returned its line (Board.watchBridges), with no words of that partner's assistant (text is "");
  // else when the assistant is done, with its words. This site's model never carries it. Answers are taken
  // one at a time, in the order they came.
  // step: the step whose message asked, when the board says so (3 also for a booking it still finds
  // when a message has ended). In step 3 nothing but a booking is read: an offer that the
  // contractor's page returned on the way to it does not take the picked visit and its receipt off
  // the board. Nor does an offer that comes once a visit is booked.
  // plan: the plan (this.plans) in which the partner was asked. An offer or a tenant's answer to a
  // plan that is no longer the board's is dropped without a word, also when another violation is
  // planned while its signing key or its licence is being read.
  // returned: what the partner's own page returned through its bridge in the same message (a
  // live run always gives the list, empty when there was nothing). An offer and the tenant's answer
  // are taken from it. When it has no line, the line is read from the assistant's words, and does not
  // count unless it is in the list with a good signature next to it. A booking is taken from it,
  // whatever the assistant wrote. Only the example run, where it plays recorded words with no
  // recorded signature (its booking always), and the tests of the checks below leave it out (null).
  takeAnswer(partnerId, text, { step = null, returned = null, plan = this.plans } = {}) {
    const take = async () => {
      const partner = this.partners.find((p) => p.id === partnerId);
      if (!partner || !this.violation) return { ok: false, reason: "No repair is being planned." };
      const said = String(text ?? "");
      // Its page returned nothing and its assistant said nothing: no answer, for the board to say so.
      if (!said.trim() && !returned?.length) return { ok: false };
      if (partner.role === "tenant") return this.takeDoorAnswer(said, returned, plan);
      const booked = bookingIn(returned);
      if (booked) return this.recordBooking(booked, partner.id);
      if (this.booking) return { ok: false };
      if (step !== 3) {
        const own = await this.ownOffer(partner, returned);
        if (own) return this.acceptOffers([own.line], partner.id, [own], plan);
        if (OFFER_START.test(said)) return this.acceptOffers([said], partner.id, returned, plan);
        const no = returned?.findLast((v) => v?.ok === false && v.declined === true);
        if (no) return this.takeNo(partner, no, plan);
      }
      const reference = REFERENCE_IN_TEXT.exec(said)?.[0];
      if (reference && returned) return { ok: false, reason: NOT_CONFIRMED };
      const hash = HASH_IN_TEXT.exec(said)?.[0];
      if (reference && hash) {
        const windows = said.match(WINDOW_IN_TEXT) ?? [];
        const picked = this.receipt?.receipt.decision.window;
        return this.recordBooking({ reference, window: windows.includes(picked) ? picked : windows[0], receiptSha256: hash }, partner.id);
      }
      if (this.receipt?.receipt.decision.party === partner.id) return { ok: false, reason: `Not booked. The contractor's site answered: ${quote(said)}` };
      return { ok: false, reason: `No offer line in the answer: ${quote(said)}` };
    };
    this.answering = (this.answering ?? Promise.resolve()).then(take, take);
    return this.answering;
  }

  // A contractor's site does not do this kind of work: its assistant read the city's order and chose none of its trades, and
  // its own page returned that, with its reason. The deal is as it was, and an offer that the site signed before stands.
  takeNo(partner, { reason }, plan) {
    if (plan !== this.plans) return { ok: false };
    const why = oneLine(String(reason ?? ""));
    const words = `${partner.name}'s site does not do this kind of work${why ? `: “${why}”` : "."}`;
    if (!this.offers.has(partner.id)) {
      this.rejected.set(partner.id, words);
      this.refusals.set(partner.id, { kind: "declined", reason: why });
      if (!this.offers.size) this.checkOffers(); // the solver says that there is nothing to pick from
    }
    return { ok: false, declined: true, results: [{ ok: false, partner: partner.name, reason: words }], ...this.offerVerdicts() };
  }

  // The offer a contractor's own page returned in the message: the latest line that is this
  // contractor's and for this borough and deadline; with none such, the latest line, which
  // acceptOffers then refuses with its reason. A page asked twice may have returned an offer for
  // another job next to the right one.
  async ownOffer(partner, returned) {
    let last = null;
    let job = null;
    for (const v of returned ?? []) {
      if (typeof v?.line !== "string") continue;
      const read = await readOfferLine(v.line);
      if (read.line !== v.line) continue;
      last = v;
      const o = read.offer;
      if (read.ok && o.offerId.startsWith(`${partner.offerPrefix}-`) && o.borough === this.borough && o.correctBy === this.violation.correctBy) job = v;
    }
    return job ?? last;
  }

  // The answer the tenant's own page returned in the message: the latest line of its door for
  // exactly the windows asked, each once; else the latest that has them all and others too; with none
  // such, the latest line, which is then refused with its reason. Answers in parts are not put
  // together: the receipt carries one signature, on all the answers.
  async ownAnswer(returned) {
    const asked = this.doorWindows;
    let last = null;
    let covers = null;
    let exact = null;
    for (const v of returned ?? []) {
      if (typeof v?.line !== "string") continue;
      const read = await readAnswerLine(v.line);
      if (read.line !== v.line) continue;
      last = v;
      if (!read.ok || read.door !== this.tenant.id || !asked.every((w) => read.answers.some((a) => a.window === w))) continue;
      covers = v;
      if (read.answers.length === asked.length) exact = v;
    }
    return exact ?? covers ?? last;
  }

  // Step 1: the offer lines as the contractors' sites wrote them. Each line's checksum, its
  // contractor, whether that contractor's site returned and signed it, its last day, its licence and
  // the job it was worked out for (borough, deadline, the city's order) are checked here; a line that differs is
  // refused. The line does not have the order: the statement that the site signed has it. The line's trade is the
  // contractor's own name for the work, as its assistant read the order. An offer may say that the work is
  // finished only some days after the visit, on a second one: the tenant is asked about the first, and that one is booked; the deadline and the licence are
  // compared with the day the work is finished. from: the contractor whose site answered; without it a
  // line counts as its own contractor's. returned, plan: as in takeAnswer.
  async acceptOffers(lines, from = null, returned = null, plan = this.plans) {
    if (plan !== this.plans) return { ok: false };
    const results = [];
    const sender = this.contractors.find((p) => p.id === from) ?? null;
    const refuse = (partner, reason, refusal) => {
      this.rejected.set(partner.id, reason);
      this.refusals.set(partner.id, refusal);
      results.push({ ok: false, partner: partner.name, reason });
    };
    for (const line of lines) {
      const read = await readOfferLine(line);
      if (!read.ok && !read.old) {
        const partner = sender ?? this.contractors.find((p) => String(line).includes(`offer=${p.offerPrefix}-`));
        if (partner) refuse(partner, read.reason, { kind: "changed" });
        else results.push({ ok: false, reason: read.reason });
        continue;
      }
      const offer = read.offer;
      const partner = this.contractors.find((p) => offer.offerId.startsWith(`${p.offerPrefix}-`));
      if (sender && partner !== sender) {
        refuse(sender, `Offer ${offer.offerId} is another contractor's, and it came from ${sender.name}'s site.`, { kind: "other-site" });
        continue;
      }
      if (!partner) {
        results.push({ ok: false, reason: `Offer ${offer.offerId} is from none of the contractors this site asked.` });
        continue;
      }
      if (!gave(returned, read.line)) {
        refuse(partner, `${partner.name}'s site did not give the line of offer ${offer.offerId}.`, { kind: "not-given" });
        continue;
      }
      if (read.old) {
        refuse(partner, `Offer ${offer.offerId} does not say how long the visit takes and whether it finishes the work.`, { kind: "no-length" });
        continue;
      }
      // A time or a last day that is no date, or a visit of 0 hours, would stop the whole board or the
      // whole of step 2, not only this row: the solver reads them, the last day as a deadline.
      try {
        solve({ asOf: this.today(), parties: [{ id: partner.id, terms: [{ kind: "offer", id: offer.offerId, usd: offer.usd, windows: offer.windows, hours: offer.hours, finishDays: offer.finishDays },
          { kind: "deadline", date: offer.validUntil }] }] });
      } catch {
        refuse(partner, `Offer ${offer.offerId} has a date or a time that cannot be read.`, { kind: "times" });
        continue;
      }
      if (offer.validUntil < this.today()) {
        refuse(partner, `Offer ${offer.offerId} was valid until ${offer.validUntil}.`, { kind: "expired", valid: offer.validUntil });
        continue;
      }
      const mark = await this.checkSigned(partner, returned, read.line, (day) => offerStatement(partner, { ...offer, order: this.order }, day));
      if (plan !== this.plans) return { ok: false };
      if (mark.kind) {
        refuse(partner, OFFER_NOT_SIGNED[mark.kind](partner.name, offer.offerId), mark);
        continue;
      }
      if (offer.licence !== partner.licence.number) {
        refuse(partner, `The licence on offer ${offer.offerId} is ${offer.licence}; ${partner.name}'s site declares ${partner.licence.number}.`, { kind: "other-license" });
        continue;
      }
      if (offer.borough !== this.borough) {
        refuse(partner, `Offer ${offer.offerId} is for work in ${offer.borough}; this building is in ${this.borough}.`, { kind: "borough", borough: offer.borough, needed: this.borough });
        continue;
      }
      if (offer.correctBy !== this.violation.correctBy) {
        refuse(partner, `Offer ${offer.offerId} was worked out for a deadline of ${offer.correctBy}; this violation's is ${this.violation.correctBy}.`,
          { kind: "by", by: offer.correctBy, needed: this.violation.correctBy });
        continue;
      }
      // Without its list the tenant's page would refuse the whole of step 2, the other offers' times too.
      if (this.doorNeeded && this.listsNeeded && mark.signed && !mark.times) {
        if (mark.unknownKey) refuse(partner, `The tenant's page does not know the key ${partner.name}'s site signs with now.`, { kind: "unknown-key" });
        else refuse(partner, `Offer ${offer.offerId} came without the signed list of its times, which the tenant's page asks for.`, { kind: "no-list" });
        continue;
      }
      const credential = await this.lookUpLicence(offer.licence);
      if (plan !== this.plans) return { ok: false };
      this.offers.set(partner.id, { partner: partner.id, name: partner.name, ...offer, line: read.line, credential, signed: mark.signed, times: mark.times ?? null });
      this.rejected.delete(partner.id);
      this.refusals.delete(partner.id);
      this.rejected.delete(this.tenant.id); // the tenant's page refused the offers before this one
      // With an offer of today here, the ones of an earlier day go: the tenant's page would refuse the
      // whole of step 2 for them. Their contractors have no answer again, and step 1 asks them. With no
      // apartment door only the ones with a time earlier today go: the solver goes by the day, and could pick it.
      if (!this.booking && !this.earlier(this.offers.get(partner.id))) {
        const stale = (o) => this.doorNeeded || o.windows.some((window) => window.startsWith(this.today()) && this.over(window));
        for (const o of this.offers.values()) if (this.earlier(o) && stale(o)) this.offers.delete(o.partner);
      }
      results.push({ ok: true, partner: partner.name, offerId: offer.offerId });
    }
    this.taken = null;
    this.checkOffers();
    if (!this.doorNeeded && this.askedWindows.length) await this.decide();
    return { ok: results.some((r) => r.ok), results, ...this.offerVerdicts() };
  }

  // An offer is good to its last day, also when the page stays open longer. One whose visit is
  // booked already stays.
  past(offer) { return !this.booking && offer.validUntil < this.today(); }

  // Signed on another day than today, however long it is good.
  earlier(offer) { return Boolean(offer.signed) && readStatement(offer.signed).day !== this.today(); }

  // Whether a visit's time has come or gone in New York: its day, and on the day itself its hour.
  over(window) { return window <= `${this.today()}T${this.clock?.() ?? ""}`; }

  // Why the picked visit cannot be booked any more on a page that was left open: its time is over. The contractor's
  // server would book it, as it goes by the day alone. Null while the time is ahead.
  tooLate() {
    const window = this.receipt?.receipt.decision.window;
    return window && this.over(window) ? `The picked time, ${withWeekday(window.slice(0, 10))} at ${window.slice(11)}, has passed. Ask the contractors again for new times.` : null;
  }

  // An offer past its last day goes out of the deal, and its contractor's row says so in the words
  // of an offer that came too late.
  dropPast() {
    for (const o of this.offers.values()) {
      if (!this.past(o)) continue;
      this.offers.delete(o.partner);
      this.rejected.set(o.partner, `Offer ${o.offerId} was valid until ${o.validUntil}.`);
      this.refusals.set(o.partner, { kind: "expired", valid: o.validUntil });
    }
  }

  // The day has changed since the windows were worked out, and no visit is picked yet: an offer may
  // be past its last day by now, and a window gone.
  newDay() {
    if (!this.receipt && this.checkedOn && this.checkedOn !== this.today()) this.checkOffers();
  }

  // After step 1: which offered windows the owner's terms still allow (limit, deadline,
  // licence on the day the work is finished). Those are the windows the tenant is asked about; with no
  // apartment door, the code picks one of them at once (see doorNeeded). Several contractors can leave more
  // windows than one request holds: the tenant is then asked about MAX_ASKED of them, the ones whose work
  // is finished first. The code picks the visit that finishes the work first, so the times left out do not
  // come before the ones asked about; when these open none, step 2 asks about the next ones (doorWindows).
  checkOffers() {
    this.dropPast();
    this.checkedOn = this.today();
    if (this.late) this.late = this.lateReason();
    // An offer the owner took and that has no time left is no choice any more.
    if (this.taken && !this.windowsOf([...this.offers.values()].filter((o) => o.offerId === this.taken.offerId)).length) this.taken = null;
    this.askedUpTo = this.cap;
    const all = this.windowsOf([...this.offers.values()].filter((o) => o.usd <= this.cap)).map((t) => t.window);
    this.askedWindows = all.slice(0, this.doorNeeded ? MAX_ASKED : all.length).sort();
    this.later = all.slice(this.askedWindows.length);
    this.answers = null;
    this.doorMaxHours = null;
    this.doorSigned = null;
    this.receipt = null;
    // With no window left, the solver says why and what would change it, on the answers that the tenant's page gave
    // before, too: of a late visit on these alone, else with the times it was not asked about today as open.
    const { answers = null, maxHours = null } = (this.late ? this.said : this.said?.day === this.today() && { ...this.said, answers: this.unrefused() }) || {};
    const result = this.askedWindows.length ? null : solve(this.deal(answers, { maxHours }));
    const far = `No offered slot is within ${DOOR_DAYS} days, as far ahead as the tenant's page answers.`;
    this.outcome = result?.agreed ? { agreed: false, gaps: [], facts: [{ kind: "far", text: far }], text: `No agreement. ${far}`, late: this.lateVisit(), over: null } : result && this.explain(result);
  }

  // The tenant's page's answers of today, with a yes for the offered times that it was not asked about.
  unrefused(windows = [...this.offers.values()].flatMap((o) => o.windows)) {
    return Object.fromEntries(windows.map((w) => [w, this.said.answers[w] ?? "yes"]));
  }

  // What the tenant's page said of a time today: whether it leaves the door open for this offer's visit. A
  // time it was not asked about may be open, for a visit no longer than its yes covers.
  opens(offer, window) {
    if (this.said?.day !== this.today()) return true;
    const { answers, maxHours } = this.said;
    return answers[window] !== "no" && (maxHours === null || offer.hours <= maxHours);
  }

  // Why no visit finishes the work by the deadline, on the offers and the answers there are; null while one
  // still can, and when the deadline has passed: then there is none to miss. "door": times that fit the owner's
  // terms were offered, and the tenant's door is not open at any; "unusable": the offers with a time by
  // the deadline are not usable, such as one over the limit; "offers": no offered time is by it.
  lateReason() {
    const date = this.violation.correctBy;
    const today = this.today();
    if (date < today) return null;
    const offers = [...this.offers.values()].filter((o) => !this.past(o));
    const inTime = offers.flatMap((o) => this.timesOf(o, { late: false }).map((window) => [o, window]));
    if (inTime.some(([o, window]) => this.opens(o, window))) return null;
    if (inTime.length) return "door";
    return offers.some((o) => o.windows.some((w) => w.slice(0, 10) >= today && finishDay(w, o.finishDays) <= date)) ? "unusable" : "offers";
  }

  // The visit after the deadline that the owner can take, for the board: { reason, date, finishedOn, laterDays, over }: why
  // none is by the deadline (lateReason), the deadline, the day on which the earliest other visit finishes the
  // work, how many days late that is, and what a higher limit may still bring by the deadline (overLimit). Null when a
  // visit by the deadline is still possible, also with later times by it left to ask about; when none is left after it
  // either; and once the owner has taken it.
  lateVisit() {
    const reason = this.late || this.later.length ? null : this.lateReason();
    const [first] = reason ? this.windowsOf([...this.offers.values()], { late: true }) : [];
    const date = this.violation.correctBy;
    return first ? { reason, date, finishedOn: first.day, laterDays: daysBetween(date, first.day), over: this.overLimit() } : null;
  }

  // The tenant's page has said no to the times by the deadline within the owner's limit, and an offer over the limit has
  // others by it that nobody has asked about: the cheapest such offer, { party, usd, raiseUsd, refused }: how much over the
  // limit it is, and how many times were refused, null when some of them were not: a yes only for shorter visits. Null when
  // there is none, and when the page has said yes to one of its times today: the solver's gap on the limit says that.
  overLimit() {
    if (this.later.length || this.lateReason() !== "door") return null;
    const { answers } = this.said;
    const offers = [...this.offers.values()];
    const times = (o, limit) => this.timesOf(o, { late: false, limit });
    const over = offers.filter((o) => o.usd > this.ownerLimit).map((o) => ({ ...o, open: times(o, o.usd).filter((w) => this.opens(o, w)) })).filter((o) => o.open.length);
    const usd = Math.min(...over.map((o) => o.usd));
    const cheapest = over.filter((o) => o.usd === usd);
    if (!cheapest.length || cheapest.some((o) => o.open.some((w) => answers[w] === "yes"))) return null;
    const within = [...new Set(offers.flatMap((o) => times(o)))];
    return { party: cheapest[0].partner, usd, raiseUsd: Math.round((usd - this.ownerLimit) * 100) / 100, refused: within.every((w) => answers[w] === "no") ? within.length : null };
  }

  // The deadline has passed, and the tenant's page has said no to the times it was asked about: the gap on the limit, as the
  // solver writes it, to the cheapest dearer offer with a time that it has not said no to, whose work is finished sooner
  // than at the times within the limit that are left to ask about (later), if there are any. Null when there is none.
  overdueRaise() {
    if (this.violation.correctBy >= this.today() || this.said?.day !== this.today()) return null;
    const offers = [...this.offers.values()];
    const rank = (o, window) => `${finishDay(window, o.finishDays)} ${window}`;
    const next = offers.filter((o) => o.usd <= this.cap).flatMap((o) => this.timesOf(o).filter((w) => this.later.includes(w)).map((w) => rank(o, w))).sort()[0];
    const dearer = offers.filter((o) => o.usd > this.ownerLimit && this.timesOf(o, { limit: o.usd }).some((w) => this.opens(o, w) && (!next || rank(o, w) < next)));
    return dearer.length ? { party: "owner", kind: "maxPrice", ...KINDS.maxPrice.gap({ usd: this.ownerLimit }, dearer) } : null;
  }

  // No visit by the deadline is possible (lateReason), and the tenant's page has said no today to every later time within the
  // owner's limit too: nothing is left to ask it or to take before the contractors offer other times. Gives what a higher
  // limit still brings, an offer with a time that the page was not asked about, as the solver's gaps; [] when it brings
  // none. Null in any other state, also when the page said yes to a late time of a dearer offer, or for shorter visits only.
  shutLate() {
    if (!this.doorNeeded || this.said?.day !== this.today() || !this.lateReason()) return null;
    const { answers, maxHours } = this.said;
    const offers = [...this.offers.values()];
    const times = offers.flatMap((o) => this.timesOf(o, { late: true, limit: Infinity })
      .filter((window) => finishDay(window, o.finishDays) > this.violation.correctBy).map((window) => ({ o, window, answer: answers[window] })));
    if (!times.some((t) => t.answer === "no") || times.some((t) => t.answer === "yes")) return null;
    const open = times.filter(({ o, window }) => this.opens(o, window));
    if (open.some(({ o }) => o.usd <= this.ownerLimit)) return null;
    const { gaps } = solve(this.deal(this.unrefused(offers.flatMap((o) => o.windows).filter((w) => this.inReach(w))), { maxHours, limit: this.ownerLimit }));
    return open.length && !gaps.length ? null : gaps;
  }

  // The signature a partner's server gave with a line: the "signed" of the value its page returned
  // with that line. statementOf(day): the statement the line stands for, built as the partner's
  // server builds it. { signed, times } when a key the partner's site publishes signed exactly that
  // statement and it holds today; times is the contractor's list of offered times out of the same
  // value, as it came, or null. Else { kind }: "unsigned" (the tenant's page), "signature" (another key, or another
  // statement than the line's), "order" (a contractor's, for another city order or for none, or none at all), "no-key" (its
  // key file could not be read), "day" or "browser" (no Ed25519 here). The keys are read once the partner has answered, never before: until the
  // visitor allows it, no partner site is asked for anything. With no returned values (the tests
  // of other checks, an example run recorded before the sites signed) nothing is known of a
  // signature: null. signaturesUnchecked: the example run plays in a browser with no Ed25519 too.
  // The recorded signature then goes onto the receipt when its statement is the line's, without a
  // look at who signed it: the receipt would be another one without it, with no recorded booking.
  // The board does not say of such an answer that its site signed it.
  async checkSigned(partner, returned, line, statementOf) {
    if (!returned) return { signed: null };
    const { signed, times } = returned.find((v) => v?.line === line) ?? {};
    // A contractor's site signs a price for the city's order, and none that it was not given one for.
    if (!signed) return { kind: partner.role === "contractor" ? "order" : "unsigned" };
    let statement = null;
    let keys = null;
    if (await this.canCheck()) {
      try {
        // What was read before is used first; when no key fits, the file is read again: the site may
        // have a new key.
        for (const fresh of [false, true]) statement ??= await readSigned(signed, keys = await this.lookUpKeys(partner, { fresh }));
      } catch {
        return { kind: "no-key" };
      }
    } else if (this.signaturesUnchecked) statement = readStatement(signed);
    else return { kind: "browser" };
    if (!statement) return { kind: "signature" };
    const own = statementOf(statement.day);
    // A contractor's site that did sign, and a price for another order or for none, says so apart.
    if (canonicalJson(statement) !== canonicalJson(own)) return { kind: own.about && own.about.order !== statement.about?.order ? "order" : "signature" };
    if (!holdsOn(statement, this.today())) return { kind: "day", day: statement.day };
    return { signed: { statement: signed.statement, sig: signed.sig }, ...await this.checkTimes(partner, times, statement, keys) };
  }

  // The contractor's list of offered times as the tenant's page will check it: exactly the times of
  // this offer, on its day (timesStatement in parties/lib/offered-times.js), signed with a key the
  // tenant's page knows. One bad list would make that page refuse the times of every contractor. The
  // key of a contractor that runs its own site is the one this site was built with (doorKey): when its
  // site signs with another one now, unknownKey says so. keys: the ones its site publishes, null where
  // signatures cannot be checked (the example run).
  async checkTimes(partner, times, { day, validUntil, terms }, keys) {
    if (typeof times?.statement !== "string" || typeof times.sig !== "string") return { times: null };
    const list = { format: "offered-times/1", party: partner.id, day, validUntil, windows: terms[0].windows };
    let same = false;
    try { same = canonicalJson(JSON.parse(times.statement)) === canonicalJson(list); } catch {}
    if (!same) return { times: null };
    const good = !keys || await madeBy(times, partner.doorKey ? [{ x: partner.doorKey }] : keys);
    return good ? { times: { statement: times.statement, sig: times.sig } } : { times: null, unknownKey: Boolean(partner.doorKey) };
  }

  // What the tenant's page asks for before it answers: the signed lists of offered times that came
  // with the offers on the board, each as its contractor's server gave it (parties/lib/offered-times.js),
  // of the offers with one of these windows, the ones it is asked about: a new limit may have changed
  // the board since. The tenant's server checks them, not this page.
  offeredTimes(windows) {
    return [...this.offers.values()].filter((o) => o.times && o.windows.some((w) => windows.includes(w))).map((o) => o.times);
  }

  // Step 2: the tenant's answer, read only from the line its page's server wrote, and only when
  // the tenant's own page returned that line to this page in the same message (returned, as in
  // takeAnswer) with its server's signature. The line is taken from what the page returned, and the
  // assistant's words are not read; when the page returned no line, its words count for nothing,
  // not even a line with a right checksum. When the page itself refused, such as for offers of
  // another day, the row quotes the reason its server gave, never words of its assistant's.
  // returned, plan: as in takeAnswer.
  async takeDoorAnswer(said, returned = null, plan = this.plans) {
    if (plan !== this.plans) return { ok: false };
    if (!this.doorNeeded || !this.askedWindows?.length) return this.pickVisit([]);
    const own = await this.ownAnswer(returned);
    const from = own ? [own] : returned;
    const read = await readAnswerLine(own ? own.line : said);
    let reason = !read.ok && !read.old ? ANSWER_REFUSED[read.changed ? "changed" : "noLine"]
      : read.door !== this.tenant.id ? ANSWER_REFUSED.otherPage
        : !gave(from, read.line) ? ANSWER_REFUSED.notGiven
          : read.old ? ANSWER_REFUSED.noLength : null;
    const mark = reason ? {} : await this.checkSigned(this.tenant, from, read.line, (day) => answerStatement(this.tenant, read, day));
    if (plan !== this.plans) return { ok: false };
    if (mark.kind) reason = ANSWER_REFUSED[mark.kind];
    if (!reason) {
      const picked = await this.pickVisit(read.answers, mark.signed, read.maxHours);
      if (picked.ok || !picked.reason) return picked; // with no reason: the board has moved on (decide)
      reason = ANSWER_REFUSED.otherTimes;
    }
    // The page itself refused and wrote no line in this message: its own reason says what to do.
    const refusal = returned?.some((v) => v?.line) ? null : returned?.findLast((v) => v?.ok === false && typeof v.reason === "string" && v.reason.trim());
    if (refusal) reason = `Answer refused: the tenant's page said: ${quote(refusal.reason)}`;
    this.rejected.set(this.tenant.id, reason);
    return { ok: false, reason };
  }

  // The tenant's answer for each window it was asked about, each once. The code then picks the
  // visit and writes the receipt. signed: the tenant's signature on these answers, for the receipt. A
  // signed answer may have other windows too, such as those of an offer that is over the limit now: it
  // is kept whole, as in setOwnerLimit, since the signature is on all of it.
  // maxHours: the longest visit its yes is for; null, in the tests of other checks, for any.
  async pickVisit(answers, signed = null, maxHours = null) {
    if (!this.doorNeeded) return { ok: false, reason: "This violation is for the whole building: the tenant's door is not part of this visit." };
    if (!this.askedWindows?.length) return { ok: false, reason: "Ask the contractors first: no offered window is still possible." };
    const asked = this.doorWindows;
    const given = new Map();
    for (const a of answers) {
      if (a.answer !== "yes" && a.answer !== "no") return { ok: false, reason: `Answer "${a.answer}" for ${a.window}: only yes or no.` };
      if (!signed && !asked.includes(a.window)) {
        return { ok: false, reason: `${a.window} is not one of the windows the tenant was asked about: ${asked.join(", ")}.` };
      }
      if (given.has(a.window)) return { ok: false, reason: `Two answers for ${a.window}.` };
      given.set(a.window, a.answer);
    }
    const missing = asked.filter((w) => !given.has(w));
    if (missing.length) return { ok: false, reason: `No answer for ${missing.join(", ")}. Pass the tenant's answer for every window.` };
    if (asked !== this.askedWindows) [this.askedWindows, this.later] = [asked, this.later.slice(asked.length)];
    this.answers = Object.fromEntries([...given].sort(([a], [b]) => (a < b ? -1 : 1)));
    this.doorMaxHours = maxHours;
    this.doorSigned = signed;
    const day = this.today();
    this.said = { day, answers: { ...(this.said?.day === day ? this.said.answers : {}), ...this.answers }, maxHours };
    this.rejected.delete(this.tenant.id);
    return this.decide();
  }

  // The visit and its receipt. A receipt is of the board as it was when its writing began: when
  // another violation or another limit has been chosen before its end, or the offers have been
  // looked at again (checkOffers), it is dropped without a word.
  async decide() {
    this.dropPast();
    const { plans, ownerLimit, taken, askedWindows } = this;
    const result = solve(this.deal(this.answers));
    this.receipt = null;
    if (!result.agreed) {
      this.outcome = this.explain(result);
      return { ok: true, agreed: false, ...this.outcome };
    }
    // The receipt names only the offers within the limit. One above it is never picked, so the
    // choice stays the same, and its price next to the picked one would show a range for the limit.
    const receipt = await issueReceipt(this.deal(this.answers, { withinLimit: true }));
    if (plans !== this.plans || ownerLimit !== this.ownerLimit || taken !== this.taken || askedWindows !== this.askedWindows) return { ok: false };
    this.receipt = receipt;
    this.outcome = { agreed: true };
    return { ok: true, agreed: true, visit: this.visit(), receiptSha256: this.receipt.sha256 };
  }

  // Step 3: what the contractor's site answered after the visitor confirmed in its window. The
  // reference is a checksum of the visit and its receipt, so the code works it out and accepts
  // no other, and only from the site of the contractor it picked (from). usd: the price the
  // window booked at, which the reference does not cover; the example run's words name none, and
  // a booking of those words has no signature. sly_data.signed: the booking as the contractor's
  // server signed it, which the runtime keeps from the models; without it a window's booking does not count.
  // Working the reference out and checking the signature are the only waits, and they come first, on the
  // receipt as it was: everything is compared with the board as it is when the booking goes onto it,
  // whatever the visitor has chosen meanwhile.
  async recordBooking({ reference, window, receiptSha256, usd, sly_data }, from) {
    const picked = this.receipt?.receipt;
    const partner = picked && this.partners.find((p) => p.id === picked.decision.party);
    const right = picked && await bookingReference(partner.offerPrefix, { offerId: picked.decision.offer, window, receiptSha256 });
    const signed = usd === undefined ? null : sly_data?.signed ?? null;
    const refused = picked && usd !== undefined ? await this.bookingRefused(partner, signed, picked) : null;
    if (!this.receipt) return { ok: false, reason: "No visit has been picked, so there is nothing to book." };
    const d = this.receipt.receipt.decision;
    if (receiptSha256 !== this.receipt.sha256) {
      return { ok: false, reason: `The contractor confirmed receipt ${receiptSha256}; this visit's receipt is ${this.receipt.sha256}.` };
    }
    if (window !== d.window) return { ok: false, reason: `The contractor confirmed ${window}; the picked visit is ${d.window}.` };
    if (from !== d.party || reference !== right) {
      return { ok: false, reason: "Not booked: the booking reference does not match this visit and its receipt. Press “Book this visit” again." };
    }
    if (usd !== undefined && usd !== d.usd) {
      return { ok: false, reason: `The contractor booked this visit at $${usd}, not the $${d.usd} of its offer (reference ${reference}). Check with the contractor before the visit.` };
    }
    if (refused) return { ok: false, reason: refused };
    this.booking = { reference, window, receiptSha256, party: d.party, ...(signed ? { signed } : {}) };
    return { ok: true, booking: this.booking };
  }

  // Why a booking does not count by its signature; null when a key the contractor's site publishes signed
  // today exactly what this receipt says of the visit: the check that the receipt check page makes
  // (checkBooking). As with an offer, the keys are read again when none of the known ones fits.
  async bookingRefused(partner, signed, receipt) {
    let check;
    for (const fresh of [false, true]) {
      check = await checkBooking(JSON.stringify(signed), receipt, { keysFor: () => this.lookUpKeys(partner, { fresh }), bookedStatement, wholeBuilding,
        accord: { canCheckSignatures: this.canCheck, canonicalJson, madeBy, sha256Hex } });
      if (check.state !== "stranger") break;
    }
    const { state, why, said } = check;
    if (state === "signed") return said.day === this.today() ? null : BOOKING_REFUSED.other;
    if (state === "unchecked") return BOOKING_REFUSED[why === "platform" ? "browser" : "no-key"];
    return BOOKING_REFUSED[state === "other" ? "other" : "unsigned"];
  }

  // The arguments of book_visit as the page's code sends them, for a call isPickedVisit allows: the place, as
  // the receipt has it, and the tenant's signed answer are the code's own, or not there when the visit is
  // not in an apartment; whatever the call had in their place is left out.
  bookingArgs({ place, door, ...visit }) {
    const { building, violation } = this.receipt.receipt.subject;
    const inside = !wholeBuilding(violation.apartment);
    return { ...visit,
      place: { address: building.address, ...(inside ? { apartment: violation.apartment } : {}), violation: violation.id, text: violation.text.slice(0, MAX_TEXT) },
      ...(inside && this.doorSigned ? { door: this.doorSigned } : {}) };
  }

  // The arguments of a contractor's own action that reads, as the page's code sends them. In step 1 the city's order goes
  // with them as this code has it, for the contractor's server to sign with its price: its assistant's model chooses the
  // kind of work, and the text is never its own. Whatever the call had in its place is left out, there and in the open
  // chat. takesOrder: the action has a field for it; one that has none would refuse the call, and is asked without.
  offerArgs({ order, ...args }, { step, takesOrder }) {
    return step === 1 && takesOrder && this.order ? { ...args, order: this.order } : args;
  }

  // Whether a contractor's window is asked to open for exactly the visit the code picked: its
  // contractor, its offer, its window and its receipt (the arguments of book_visit).
  isPickedVisit(partnerId, { offerId, window, receiptSha256 } = {}) {
    const d = this.receipt?.receipt.decision;
    return Boolean(d) && d.party === partnerId && d.offer === offerId && d.window === window && this.receipt.sha256 === receiptSha256;
  }

  // The owner's terms: the limit (private: not on the receipt), the deadline, the licence. late: without the
  // deadline, as once the owner has taken the earliest visit after it. limit: another one, as in deal().
  ownerTerms({ late = this.late, limit = this.ownerLimit } = {}) {
    return [
      { kind: "maxPrice", usd: limit, visibility: "private" },
      ...(late ? [] : [{ kind: "deadline", date: this.violation.correctBy }]),
      { kind: "credential", label: LICENCE_LABEL, statuses: VALID_LICENSE_STATUSES },
    ];
  }

  // A sample site is marked as one in the deal, so the receipt says it too, and each party's
  // signature on its terms comes with them. withinLimit: without the offers above the owner's
  // limit, as the receipt has it; what the code says about each offer is worked out from them all.
  // maxHours: the longest visit the yeses among these answers are for. limit: the price of the offer the owner
  // took, once one is taken.
  deal(answers, { withinLimit = false, maxHours = this.doorMaxHours, limit = this.cap } = {}) {
    const v = this.violation;
    const mark = (id) => (this.partners.find((p) => p.id === id).sample ? { sample: true } : {});
    const parties = [{ id: "owner", role: "owner", terms: this.ownerTerms({ limit }) }];
    for (const o of this.offers.values()) {
      if (withinLimit && o.usd > limit) continue;
      parties.push({ id: o.partner, role: "contractor", ...mark(o.partner), ...(o.signed ? { signed: o.signed } : {}), terms: [{ kind: "offer", id: o.offerId, work: o.trade, usd: o.usd, windows: o.windows, hours: o.hours, finishDays: o.finishDays,
        credential: { number: o.credential.number, status: o.credential.status, expires: o.credential.expires ?? null } }] });
    }
    if (answers) parties.push({ id: this.tenant.id, role: "tenant", ...mark(this.tenant.id), ...(this.doorSigned ? { signed: this.doorSigned } : {}),
      terms: [{ kind: "access", answers, ...(maxHours === null ? {} : { maxHours }) }] });
    return {
      asOf: this.dealDay,
      subject: {
        building: { id: this.building.id, address: this.building.label, officialPage: this.building.officialUrl },
        violation: { id: v.id, class: v.class, apartment: v.apartment ?? null, text: v.text, correctBy: v.correctBy,
          certifyBy: v.certifyBy ?? null, status: v.status },
        order: this.order,
        // With signed answers the receipt names the job as the contractors were told it, so that
        // what each of them signed can be compared with it.
        ...(parties.some((p) => p.signed) ? { borough: this.borough, correctBy: v.correctBy } : {}),
      },
      sources: this.sources,
      parties,
    };
  }

  // The solver's "no agreement" in words: each gap on its own, and the refusals as facts.
  explain(result) {
    if (result.agreed) return { agreed: true };
    const shut = this.shutLate();
    const over = this.overLimit();
    const raise = this.overdueRaise();
    // With later windows left, or with some over the limit (over, raise), the solver's count of the offered ones is not what the tenant was asked.
    const words = (f) => (f.kind !== "access" || !(this.later.length || over || raise) ? f.text
      : f.reason === "too-long" ? f.text.replace(/\.$/, this.later.length ? "; step 2 again asks about later ones." : ".")
        : this.later.length ? `${f.party} said no to all ${this.askedWindows.length} slots it was asked about; step 2 again asks about later ones.` : `${f.party} said no to every slot it was asked about.`);
    // over is said apart: the tenant has yet to be asked. Of two hints on the limit the smaller raise stands.
    const solved = shut ?? result.gaps;
    const gaps = raise && !solved.some((g) => g.kind === "maxPrice" && g.raiseUsd <= raise.raiseUsd) ? [raise, ...solved.filter((g) => g.kind !== "maxPrice")]
      : solved.filter((g) => g.kind !== "maxPrice" || g.raiseUsd !== over?.raiseUsd);
    const dear = shut || over || gaps.length ? null : this.dearLate();
    const lines = [...(over ? [`${this.nameOf(over.party)} has times by the deadline at $${over.usd}, $${over.raiseUsd} over the limit; the tenant has not been asked about them.`] : []),
      ...(dear ? [`No offer that can be used is within the limit of $${this.ownerLimit}: the lowest is $${dear.usd}, and its earliest visit is ${dear.laterDays} day${dear.laterDays === 1 ? "" : "s"} after the deadline.`] : []),
      ...gaps.map((g) => g.text), ...result.facts.map(words)];
    return { agreed: false, gaps, facts: result.facts,
      text: `No agreement. ${lines.length ? lines.join(" ") : "No offered window works."}`, late: this.lateVisit(), shut: Boolean(shut), over, dear };
  }

  // Two things are in the way, so the solver names no change that is enough by itself: every offer that can be used is over the owner's limit, and none of
  // them has a time by the deadline. The limit comes first, for the owner can take a late visit once an offer is within it (lateVisit): the lowest
  // price that brings one, { usd, laterDays }: how many days late the earliest visit at that price is. Null in any other state.
  dearLate() {
    if (this.late || !["offers", "unusable"].includes(this.lateReason())) return null;
    const late = [...this.offers.values()].flatMap((o) => this.timesOf(o, { late: true, limit: o.usd }).filter((w) => this.opens(o, w)).map((w) => ({ usd: o.usd, day: finishDay(w, o.finishDays) })))
      .sort((a, b) => a.usd - b.usd || (a.day < b.day ? -1 : 1));
    return late.length && late[0].usd > this.ownerLimit ? { usd: late[0].usd, laterDays: daysBetween(this.violation.correctBy, late[0].day) } : null;
  }

  visit() {
    if (!this.receipt) return null;
    const d = this.receipt.receipt.decision;
    const partner = this.partners.find((p) => p.id === d.party);
    const { hours, finishDays } = this.receipt.receipt.parties.find((p) => p.id === d.party).terms[0];
    const finishedOn = finishDay(d.window, finishDays);
    const date = this.violation.correctBy;
    // late: a visit after the deadline, which the owner took (takeLate): why none is by it, the deadline and the days after it.
    return { contractor: partner.name, offerId: d.offer, window: d.window, when: `${withWeekday(d.window.slice(0, 10))} at ${d.window.slice(11)}`,
      hours, finishDays, finishedOn, priceUsd: d.usd, deadlines: d.deadlines, late: this.late && { reason: this.late, date, laterDays: daysBetween(date, finishedOn) },
      taken: Boolean(this.taken), certifyBy: this.violation.certifyBy ?? null };
  }

  // Under the picked visit, for the board and the assistant alike: until when the owner can report the correction to the
  // city, by the city's record, or that the work is finished after that day. Null with no visit, or no such day.
  reportLine() {
    const visit = this.visit();
    if (!visit?.certifyBy) return null;
    const last = shortDate(visit.certifyBy, this.today());
    return visit.finishedOn > visit.certifyBy ? `The contractor's site signed that the work is finished on ${withWeekday(visit.finishedOn, visit.finishedOn)}, after the city's last day to report it (${last}).`
      : `When all that the city ordered is done, the owner reports the correction to HPD. The city's record gives ${last} as the last day for that.`;
  }

  // The other offers that fit too, next to the picked visit, for the board: alsoFits, with each contractor's
  // name, the hours of its visit and the day its work is finished, on the day of the receipt. Empty with no visit
  // picked. atOnce: below limitBelow the code picks the offer as soon as the limit is given (setOwnerLimit).
  // Otherwise the tenant's page is asked again first: a time that the offers over the limit left no room for has
  // no answer yet, or the signed answer is of another day.
  alsoFits() {
    if (!this.receipt) return [];
    const holds = !this.doorSigned || holdsOn(readStatement(this.doorSigned), this.today());
    const answered = (limit) => holds && this.windowsOf([...this.offers.values()].filter((o) => o.usd < limit)).slice(0, MAX_ASKED).every((t) => t.window in this.answers);
    return alsoFits({ ...this.deal(this.answers), asOf: this.receipt.receipt.asOf })
      .map((o) => ({ ...this.offered(o), laterDays: o.laterDays, lessUsd: o.lessUsd, limitBelow: o.limitBelow, behind: o.behind && this.nameOf(o.behind),
        atOnce: o.limitBelow !== null && (!this.doorNeeded || answered(o.limitBelow)) }));
  }

  // Once the owner has taken an offer: the visit the code would pick, the one that backToEarliest() gives; else null.
  passedOver() {
    if (!this.taken || !this.receipt) return null;
    return this.offered(solve({ ...this.deal(this.answers, { limit: this.ownerLimit }), asOf: this.receipt.receipt.asOf }).decision);
  }

  // Whether the picked visit is the earliest of all that fit, while one of the others costs less: then the board says why this one. Not once the
  // owner has taken another offer, and not where another that fits is as early or earlier: the code picks the work that is done first, and a
  // sooner visit may need a second one. Nor while a time before it is open by the terms and nobody at the tenant's door was asked about it.
  soonest() {
    if (!this.receipt || this.taken) return false;
    const { window, usd } = this.receipt.receipt.decision;
    const others = this.alsoFits();
    const unasked = this.doorNeeded ? this.contractors.flatMap((p) => this.usableWindows(p.id)).filter((w) => !(w in (this.answers ?? {}))) : [];
    return others.some((o) => o.usd < usd) && others.every((o) => o.window > window || (o.window === window && o.usd >= usd)) && unasked.every((w) => w > window);
  }

  // What a tenant's note has changed. windows: the times that were answered by it. The visit that the code would have picked had the
  // answer to each of them been yes, for a visit of any length, next to the one that is picked: { was, picked, no, first }, both as
  // offered() gives them; no: the note says no to that time, else its yes was for shorter visits only; first: no offer on the board has an
  // earlier time. Null when the two are the same, with no visit picked, and once the owner has taken another offer.
  movedBy(windows) {
    if (!this.receipt || this.taken) return null;
    const { asOf, decision } = this.receipt.receipt;
    const said = { ...this.said?.answers, ...this.answers };
    const { decision: open } = solve({ ...this.deal({ ...said, ...Object.fromEntries(windows.map((window) => [window, "yes"])) }, { maxHours: null }), asOf });
    if (!windows.includes(open?.window) || (open.offer === decision.offer && open.window === decision.window)) return null;
    const first = ![...this.offers.values()].some((o) => o.windows.some((window) => window >= asOf && window < open.window));
    return { was: this.offered(open), picked: this.offered(decision), no: said[open.window] === "no", first };
  }

  // A visit the solver names, with what the board says of its offer.
  offered({ party, offer, window, usd }) {
    const { hours, finishDays } = this.offers.get(party);
    return { party, contractor: this.nameOf(party), offer, window, usd, hours, finishDays, finishedOn: finishDay(window, finishDays) };
  }
  nameOf(partnerId) { return this.partners.find((p) => p.id === partnerId).name; }

  // What the code says about each contractor's offer, for the agent and the board.
  offerVerdicts() {
    if (!this.violation) return { verdicts: [] };
    const facts = this.offers.size ? solve(this.deal(null)).facts : [];
    const verdicts = this.contractors.map((p) => {
      const o = this.offers.get(p.id);
      if (!o) return { partner: p.name, offer: null, verdict: this.rejected.get(p.id) ?? null };
      const usable = this.usableWindows(p.id);
      const why = facts.filter((f) => f.offer === o.offerId).map((f) => f.text);
      if (this.past(o)) why.unshift(`It was valid until ${o.validUntil}.`);
      if (o.usd > this.ownerLimit) why.push(`$${o.usd} is over the owner's limit of $${this.ownerLimit}.`);
      return { partner: p.name, offer: { offerId: o.offerId, priceUsd: o.usd, windows: o.windows, hours: o.hours, finishDays: o.finishDays, validUntil: o.validUntil,
        licence: `${o.credential.number}: ${licenceWords(o.credential)}` },
      verdict: usable.length ? `usable at ${usable.join(", ")}` : `not usable: ${why.join(" ") || `no window fits ${[...(this.late ? [] : ["the deadline"]), ...(this.doorNeeded ? [`the ${DOOR_DAYS} days the tenant's page answers for`] : [])].join(" and ")}.`}` };
    });
    return { verdicts };
  }

  // For the board: why a contractor's line was refused or its offer is not usable, as data the
  // board puts in words (offerVerdicts keeps the code's own sentences, which the assistant
  // reads). Empty when the offer is usable or there is none. finishDays, next to a deadline or a license
  // that expires: the work is finished so many days after the visit, and it is that day which is too late.
  problems(partnerId) {
    if (this.refusals.has(partnerId)) return [this.refusals.get(partnerId)];
    const o = this.offers.get(partnerId);
    if (!o || this.usableWindows(partnerId).length) return [];
    if (this.past(o)) return [{ kind: "expired", valid: o.validUntil }];
    const second = o.finishDays > 0 ? { finishDays: o.finishDays } : {};
    const out = solve(this.deal(null)).facts.filter((f) => f.offer === o.offerId && f.kind === "credential")
      .map((f) => ({ kind: "license", reason: f.reason, status: f.status ?? null, expires: f.expires ?? null, ...(f.reason === "expires" ? second : {}) }));
    if (o.usd > this.ownerLimit) out.push({ kind: "price", usd: o.usd, limit: this.ownerLimit });
    if (!out.length) {
      const deadline = this.ownerTerms().find((term) => term.kind === "deadline");
      const byDeadline = !deadline || o.windows.some((window) => KINDS.deadline.passes(deadline, { ...o, window }, this.dealDay));
      out.push(byDeadline ? { kind: "far" } : { kind: "deadline", date: this.violation.correctBy, ...second });
    }
    return out;
  }

  // The windows of a contractor's offer that the owner's terms allow, from today (dealDay) on: the deadline and the license
  // are compared with the day on which the work of each is finished, as the solver does it.
  usableWindows(partnerId) {
    const o = this.offers.get(partnerId);
    return o ? this.timesOf(o) : [];
  }

  // late, limit: as in ownerTerms.
  timesOf(o, { late = this.late, limit } = {}) {
    if (this.past(o)) return [];
    const asOf = this.dealDay;
    const owner = this.ownerTerms({ late, limit });
    return o.windows.filter((window) => window.slice(0, 10) >= asOf && this.inReach(window)
      && owner.every((term) => KINDS[term.kind].passes(term, { ...o, window }, asOf)));
  }

  // The usable windows of these offers, each once, in the solver's order, [{ window, day }]: the ones whose work is
  // finished first come first, by the day of that, and on the same day the earlier one. Of a late visit without the
  // ones at which the tenant's door is known to be shut (opens): some of them are by the deadline.
  windowsOf(offers, { late = this.late } = {}) {
    const finish = new Map();
    for (const o of offers) {
      for (const window of this.timesOf(o, { late })) {
        const day = finishDay(window, o.finishDays);
        if ((!late || this.opens(o, window)) && (!finish.has(window) || day < finish.get(window))) finish.set(window, day);
      }
    }
    const rank = (t) => `${t.day} ${t.window}`;
    return [...finish].map(([window, day]) => ({ window, day })).sort((a, b) => (rank(a) < rank(b) ? -1 : 1));
  }

  // Everything the agent and the board read.
  view() {
    this.newDay();
    const today = this.today();
    const v = this.violation;
    const step = this.step;
    const next = step && step !== "done" ? this.requests(step) : null;
    const { signed, ...booking } = this.booking ?? {}; // the signed text is for the receipt check, not for the assistant
    return {
      todayNewYork: today,
      today: withWeekday(today),
      building: this.building ? { id: this.building.id, address: this.building.label, officialPage: this.building.officialUrl } : null,
      violation: v ? { id: v.id, class: `${v.class} (${v.classWord})`, apartment: v.apartment ?? null, text: v.text,
        correctBy: v.correctBy, when: v.when, status: v.status, work: v.work.label, certifyBy: v.certifyBy ?? null } : null,
      ownerLimitUsd: this.ownerLimit,
      step,
      nextRequests: next?.ok ? next.requests : null,
      cannotStart: next && !next.ok ? next.reason : null,
      ...this.offerVerdicts(),
      tenantWindows: this.doorNeeded ? this.doorWindows : null,
      tenantAnswers: this.answers,
      tenantMaxHours: this.doorMaxHours,
      outcome: this.outcome?.agreed === false ? this.outcome.text : null,
      lateVisit: this.outcome?.late ?? null,
      visit: this.visit(),
      reportLine: this.reportLine(),
      receiptSha256: this.receipt?.sha256 ?? null,
      booking: this.booking && booking,
      partnerPages: this.partners.map((p) => ({ name: p.name, page: p.page })),
    };
  }
}

export function licenceWords(c) {
  if (c.status == null) return `not in ${c.register ?? "the register"}`;
  const until = c.expires ? `, expires ${shortDate(c.expires)}` : "";
  return `${c.status}${until} (${c.register ?? "register"})`;
}

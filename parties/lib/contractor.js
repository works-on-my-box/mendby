// A contractor's side of a deal: sealed offers and bookings, worked out from the contractor's
// private terms (lowest prices by trade, working calendar). Only the offer leaves the server.
//
// Nothing here keeps state. The same request on the same day gives the same offer with the
// same id, so asking again never gets a better price, and the site can run on stateless
// functions. The offer id carries what is needed to work the offer out again at booking time:
// the day it was made, the trade, the borough and the correct-by date, with a check over that
// request, the price, the windows, the hours of a visit and the days until the work is finished. The
// offer is worked out again on the terms as they are then: when one of these has changed, the id is
// another one, and the old id gives no offer and books nothing. The check is not a secret and not a
// signature. It ties an id to its offer; it does not stop someone who knows an offer from writing its
// id. An id of a day to come is refused whatever its check: no offer has been made then.
// Bookings are not stored either: this is a sample contractor, and booking the same window twice
// gives the same reference. A booking reference is a checksum of the visit and its receipt
// (bookingReference in offer-line.js), which the calling site works out itself.
//
// A booking names the place and the violation, and a visit inside an apartment is booked only on the
// tenant's signed yes for that time and for a visit of that length (doorProblem). Nobody can check
// here that the place is the one on the receipt: this server has only the receipt's hash. It signs
// what it booked, the place with the hash (bookedStatement in offer-line.js), and whoever has the
// receipt compares the two.
//
// party: the public profile (party.json), with its price list, the names of its own for the kinds of work
// (trades, and tradeNames for people), what its site's assistant answers for a job that is on none of them
// (decline), and the hours one visit takes. terms: the private terms; a
// trade there may have hours of its own, and finishDays when its work goes on after the visit: it is
// finished so many days after the day of the visit. today: "YYYY-MM-DD" in New York.
// key: the private signing key (private/key.json); with it a new offer for a city order comes signed, and
// next to it the list of its times alone, signed for the tenant's page (offered-times.js). An offer
// that is looked up again gets neither: they carry the day they are made on, and only a new offer is
// of today. A booking comes signed too. known: the public keys of the tenant's page this contractor
// knows, { "<id>": [key, ...] }: the build writes them into known-parties.json.

import { addDays, dayName, dayNumber, daysBetween, fromDayNumber, isDate } from "./dates.js";
import { bookedStatement, bookingReference, formatOfferLine, isOrder, offerStatement, sha256Hex } from "./offer-line.js";
import { timesStatement } from "./offered-times.js";
import { readFrom, signStatement } from "./sign.js";
import { hoursLong } from "./when.js";

const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"; // base 32 without I, L, O and U
const QUOTE_EPOCH = dayNumber("2020-01-01");
const DUE_EPOCH = dayNumber("2000-01-01");
const OFFER_COUNT = 3;
const HASH = /^[0-9a-f]{64}$/;
const NOT_SIGNED = "Not signed: a signed offer is for a city order, which the asking site's code sends with the request.";

// input: { trade, borough, correctBy, order }. trade: a line of the price list (party.trades), which the
// site's assistant finds for the job, or declineOf(party) when the job is on none of them. order: the text
// of the city's order that the job is of, which goes from the code of the site that asks straight to this
// server and is signed with the offer. With none, or with a text that is no order, the offer is the same and
// nothing in it is signed, the list of its times neither: this server cannot tell whether the trade is the right
// line for a job, so what it signs has to say which order was priced. The price does not depend on the order.
export async function makeOffer(input, party, terms, today, key = null) {
  if (input?.trade === declineOf(party)) return { ok: false, declined: true, reason: `We do not do this kind of work. ${ourWork(party)}` };
  const problem = requestProblem(input, party);
  if (problem) return { ok: false, reason: problem };
  const offer = await workOut({ quoteDay: today, trade: input.trade, borough: input.borough, correctBy: input.correctBy }, party, terms);
  if (!key || !offer.ok) return offer;
  if (!isOrder(input.order)) return { ...offer, note: NOT_SIGNED };
  return { ...offer, signed: await signStatement(offerStatement(party, { ...offer, order: input.order }, today), key),
    times: await signStatement(timesStatement(party, offer, today), key) };
}

// What the site's assistant gives in place of a line of the price list when the job is on none of them.
export const declineOf = (party) => party.decline ?? "none_of_these";

const ourWork = (party) => `Our price list: ${party.trades.map((trade) => tradeName(party, trade)).join(", ")}.`;

// "walls_ceilings" -> "walls ceilings".
export const tradeWords = (trade) => trade.replaceAll("_", " ");

// A line of the price list as people read it: the name that tradeNames of the profile gives it, or else its
// own words with a capital letter. Nobody signs a name: what a contractor signs is the line itself.
export const tradeName = (party, trade) => party.tradeNames?.[trade] ?? tradeWords(trade).replace(/^./, (c) => c.toUpperCase());

export async function lookUpOffer(offerId, party, terms, today) {
  const key = decodeOfferId(party, offerId);
  if (!key || key.quoteDay > today) return { ok: false, reason: "There is no offer with that id." };
  const offer = await workOut(key, party, terms);
  if (!offer.ok || offer.offerId !== offerId) {
    return { ok: false, reason: "This site has no such offer now. If it was made earlier, the price or the free times have changed since: ask for a new offer." };
  }
  if (today > offer.validUntil) {
    return { ok: false, reason: `Offer ${offerId} expired on ${offer.validUntil}. Ask for a new offer.` };
  }
  return offer;
}

// The offer of a visit that can be booked: everything a booking needs but the visitor's own details.
// The contractor's window asks this before it shows the visit, and book() asks it again.
// input: { offerId, window, receiptSha256, place: { address, apartment, violation }, door }, the
// apartment null or left out when the work is not in one; door: the tenant's signed answer, needed for
// an apartment.
export async function lookUpVisit(input, party, terms, today, known = {}) {
  if (!input || typeof input !== "object") return { ok: false, reason: "The request has no booking." };
  const offer = await lookUpOffer(String(input.offerId ?? ""), party, terms, today);
  if (!offer.ok) return offer;
  const { window, receiptSha256, place, door } = input;
  if (!offer.windows.includes(window)) return { ok: false, reason: "That window is not part of the offer." };
  if (window.slice(0, 10) < today) return { ok: false, reason: "That window has passed." };
  if (typeof receiptSha256 !== "string" || !HASH.test(receiptSha256)) {
    return { ok: false, reason: "The receipt hash is needed: 64 lowercase hex characters." };
  }
  if (!isPlace(place)) return { ok: false, reason: "The booking needs the address and the violation." };
  const problem = place.apartment == null ? null : await doorProblem(door, window, offer.hours, today, known);
  return problem ? { ok: false, reason: problem } : offer;
}

export async function book(input, party, terms, today, known = {}, key = null) {
  const offer = await lookUpVisit(input, party, terms, today, known);
  if (!offer.ok) return offer;
  const { window, receiptSha256, place } = input;
  const name = typeof input.contactName === "string" ? input.contactName.trim() : "";
  if (!name || name.length > 60) return { ok: false, reason: "A contact name of 1 to 60 characters is needed." };
  if (input.phone != null && (typeof input.phone !== "string" || input.phone.length > 20)) {
    return { ok: false, reason: "The phone number is too long." };
  }
  const booked = {
    ok: true,
    reference: await bookingReference(party.offerPrefix, { offerId: offer.offerId, window, receiptSha256 }),
    offerId: offer.offerId,
    window,
    usd: offer.usd,
    licence: offer.licence,
    receiptSha256,
  };
  if (!key) return booked;
  // A door is part of the visit only when the work is in an apartment.
  const door = place.apartment == null ? null : input.door;
  return { ...booked, signed: await signStatement(await bookedStatement(party, { offer, window, receiptSha256, place, door }, today), key) };
}

function isPlace(place) {
  const text = (value, most) => typeof value === "string" && value.trim() !== "" && value.length <= most;
  return Boolean(place) && text(place.address, 120) && typeof place.violation === "string" && /^\d{1,12}$/.test(place.violation)
    && (place.apartment == null || text(place.apartment, 10));
}

// Why the tenant's signed answer opens no door at this time for a visit of so many hours, or null when
// it does. It is the statement that the tenant's page signs (answerStatement in answer-line.js), good on
// its own day only. One that names no longest visit is for a visit of any length.
async function doorProblem(door, window, hours, today, known) {
  const statement = await readFrom(door, known);
  const [term, ...more] = statement?.format === "accord-signed/1" && Array.isArray(statement.terms) ? statement.terms : [];
  const answer = term?.kind === "access" && !more.length && Object.hasOwn(term.answers ?? {}, window) ? term.answers[window] : null;
  if (answer !== "yes" && answer !== "no") {
    return "This site books a visit inside an apartment only with the tenant's signed yes for that time. None came with this request.";
  }
  if (statement.day !== today) return "The tenant's answer is of another day. Ask the tenant's page again.";
  if (answer === "no") return `The tenant's page said no to ${window}.`;
  return term.maxHours < hours ? `The tenant's yes covers a visit of up to ${hoursLong(term.maxHours)}; this visit takes ${hoursLong(hours)}.` : null;
}

function requestProblem(input, party) {
  if (!input || typeof input !== "object") return "The request has no terms.";
  if (!party.trades.includes(input.trade)) {
    return `"${input.trade}" is not on our price list. ${ourWork(party)}`;
  }
  if (!party.boroughs.includes(input.borough)) return `We do not work in ${input.borough}.`;
  if (!isDate(input.correctBy) || input.correctBy < "2000-01-01" || input.correctBy > "2089-12-31") {
    return "The correct-by date must be YYYY-MM-DD.";
  }
  return null;
}

async function workOut(key, party, terms) {
  const { hours = party.visitHours, finishDays = 0 } = terms.trades[key.trade];
  const windows = freeWindows(terms.calendar, key.quoteDay, finishDays);
  if (!windows.length) {
    return { ok: false, reason: `No free visit window in the next ${terms.calendar.horizonDays} days.` };
  }
  const usd = priceFor(terms, key);
  const offer = {
    ok: true,
    offerId: await encodeOfferId(party, key, { usd, windows, hours, finishDays }),
    contractor: party.name,
    trade: key.trade,
    borough: key.borough,
    correctBy: key.correctBy,
    usd,
    currency: "USD",
    windows,
    hours,
    finishDays,
    licence: party.licence.number,
    validUntil: addDays(key.quoteDay, terms.offerValidDays),
  };
  return { ...offer, line: await formatOfferLine(offer) };
}

// The list price, less the discount for work booked well ahead, but never below the
// contractor's own lowest price: below it there is no discount at all.
function priceFor(terms, { quoteDay, trade, correctBy }) {
  const { list, floor } = terms.trades[trade];
  if (daysBetween(quoteDay, correctBy) < terms.longLeadDays) return list;
  const discounted = Math.round(list * (1 - terms.longLeadDiscount));
  return discounted >= floor ? discounted : list;
}

// The first free windows from the calendar: working hours by weekday, closed days, the
// days needed before a first visit and how far ahead the calendar goes. Work that is finished only
// finishDays after the visit has to be finished on a day with working hours too.
function freeWindows(calendar, quoteDay, finishDays) {
  const windows = [];
  const hoursOn = (day) => (calendar.closed.includes(day) ? [] : calendar.hours[dayName(day)] ?? []);
  for (let d = calendar.leadDays; d <= calendar.horizonDays && windows.length < OFFER_COUNT; d += 1) {
    const day = addDays(quoteDay, d);
    if (!hoursOn(addDays(day, finishDays)).length) continue;
    for (const time of hoursOn(day)) {
      if (windows.length < OFFER_COUNT) windows.push(`${day}T${time}`);
    }
  }
  return windows;
}

// Offer id: the contractor's prefix, then 7 characters for the request (day of the offer,
// trade, borough, correct-by date) and 5 for a check over the contractor, the request, the price,
// the windows, the hours of a visit and the days until the work is finished: the first 25 bits of the
// SHA-256 of "<id>|<prefix>|<the request as a number>|<price>|<window>,<window>,...|<hours>|<days>".
export async function encodeOfferId(party, { quoteDay, trade, borough, correctBy }, { usd, windows, hours, finishDays }) {
  const payload = (((dayNumber(quoteDay) - QUOTE_EPOCH) * 8 + party.trades.indexOf(trade)) * 8
    + party.boroughs.indexOf(borough)) * 32768 + (dayNumber(correctBy) - DUE_EPOCH);
  const digest = await sha256Hex(`${party.id}|${party.offerPrefix}|${payload}|${usd}|${windows.join(",")}|${hours}|${finishDays}`);
  return `${party.offerPrefix}-${toBase32(payload, 7)}${toBase32(parseInt(digest.slice(0, 7), 16) >>> 3, 5)}`;
}

// The request an id carries; null when the id is not one of this contractor's. Its check is not
// looked at here: it needs the offer, so lookUpOffer compares the whole id.
export function decodeOfferId(party, offerId) {
  const match = new RegExp(`^${party.offerPrefix}-([0-9A-HJKMNP-TV-Z]{7})[0-9A-HJKMNP-TV-Z]{5}$`).exec(String(offerId));
  if (!match) return null;
  const payload = fromBase32(match[1]);
  const due = payload % 32768;
  const rest = Math.floor(payload / 32768);
  const borough = party.boroughs[rest % 8];
  const trade = party.trades[Math.floor(rest / 8) % 8];
  if (!borough || !trade) return null;
  return {
    quoteDay: fromDayNumber(Math.floor(rest / 64) + QUOTE_EPOCH),
    trade,
    borough,
    correctBy: fromDayNumber(due + DUE_EPOCH),
  };
}

function toBase32(n, width) {
  let out = "";
  for (let i = 0; i < width; i += 1) {
    out = ALPHABET[n % 32] + out;
    n = Math.floor(n / 32);
  }
  return out;
}

function fromBase32(text) {
  return [...text].reduce((n, ch) => n * 32 + ALPHABET.indexOf(ch), 0);
}

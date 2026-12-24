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
// bridge in the same message, with the server's signature next to it. In a step, whose request the
// code wrote, the line is taken from what the page returned, and the assistant's words are not
// read: a line it left out, changed or wrote itself changes nothing (ownOffer, ownAnswer). In the
// open chat its words have to carry the same line. The line's checksum shows that it was not
// changed on the way, but it is not a signature, and anyone can compute one. The signature must be
// made with a key the partner's site publishes, on exactly the terms the line gives, and hold
// today (checkSigned). It goes onto the receipt, where anyone can check it again
// (accord/signed.js). A booking is read from what the contractor's window returned, not from its
// assistant's words, and must be for the picked visit, its price and its receipt; its reference is
// one the code works out itself.
//
// The same module runs in the browser and in Node.

import { KINDS, canCheckSignatures, canonicalJson, holdsOn, issueReceipt, madeBy, readSigned, readStatement, solve } from "../accord/index.js";
import { answerStatement, readAnswerLine } from "./answer-line.js";
import { bookingReference, offerStatement, readOfferLine } from "./offer-line.js";
import { VALID_LICENSE_STATUSES, shortDate, wholeBuilding } from "./nyc-copy.js";
import { plain } from "./plain.js";

export const MAX_REQUEST = 140;            // the longest request to a partner's site
const MAX_ASKED = 6;                       // the most visit times one step 2 asks about: more do not fit in a request
export const DOOR_DAYS = 14;               // how far ahead the tenant's page answers (HORIZON_DAYS in parties/lib/tenant.js)
export const LICENCE_LABEL = "Home improvement contractor license";
// The apartment as step 2 names it: the city's own text when it is letters, digits, spaces and
// hyphens, at most 10 characters (with MAX_ASKED windows the request is then at most 140); any other
// value is left out of the request. The copy's longest apartment has 6 characters.
const APARTMENT = /^[A-Za-z0-9 -]{1,10}$/;
const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
// What the page looks for in a partner's answer.
const OFFER_START = /offer=[A-Z0-9-]{4,24}; /;
const REFERENCE_IN_TEXT = /\b[A-Z]{2,4}B-[0-9A-F]{6}\b/;
const HASH_IN_TEXT = /\b[0-9a-f]{64}\b/;
const WINDOW_IN_TEXT = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/g;
// How much of a partner's own words its row quotes: its server's longest refusal fits whole. They
// are quoted as one line; no character in them can turn it around (kit/plain.js), and no quotation
// mark in them ends the quotation.
const QUOTE_MAX = 160;
const quote = (words) => {
  const line = plain(words.replace(/\s+/g, " ").replace(/[“”„‟]/g, '"'));
  return `“${line.slice(0, QUOTE_MAX)}${line.length > QUOTE_MAX ? "…" : ""}”`;
};
// Why the tenant's answer was refused, as the board shows it.
const ANSWER_REFUSED = {
  noLine: "Answer refused: the tenant's page answered without its answer line, so the site cannot check it. Press step 2 again to ask it.",
  changed: "Answer refused: the tenant's answer was changed on the way, so it does not match what the tenant's page wrote. Press step 2 again to ask it.",
  otherPage: "Answer refused: this answer line is not from the tenant's page.",
  notGiven: "Answer refused: the tenant's page did not give this answer line. Press step 2 again to ask it.",
  otherTimes: "Answer refused: the tenant's page answered for other times than the ones it was asked about. Press step 2 again to ask it.",
  unsigned: "Answer refused: the tenant's page did not sign this answer. Press step 2 again to ask it.",
  signature: "Answer refused: the signature on this answer does not fit the key on the tenant's page. Press step 2 again to ask it.",
  "no-key": "Answer refused: the signing key of the tenant's page could not be read. Press step 2 again to ask it.",
  day: "Answer refused: the tenant's page signed this answer on another day than today on this computer. Check the computer's date, then press step 2 again.",
  browser: "Answer refused: this browser cannot check signatures. Update the browser, or see the example run.",
};
// Why a contractor's signature was refused, as the assistant reads it; the board has its own words
// (offerWhy in board-words.js).
const OFFER_NOT_SIGNED = {
  unsigned: (name, offerId) => `${name}'s site did not sign offer ${offerId}.`,
  signature: (name, offerId) => `The signature on offer ${offerId} does not fit the key on ${name}'s site.`,
  "no-key": (name) => `The signing key of ${name}'s site could not be read.`,
  day: (name, offerId) => `Offer ${offerId} was signed for a later day than today on this computer.`,
  browser: () => "This browser cannot check signatures.",
};

// Whether a partner's page returned this line. returned: what its bridge gave in the message;
// null when that is not known: an example run recorded before the sites signed their answers.
const gave = (returned, line) => !returned || returned.some((v) => v?.line === line);
// The booking the contractor's window returned, if it did: its reference and the price it is for.
const bookingIn = (returned) => returned?.find((v) => v?.ok === true && typeof v.reference === "string" && typeof v.usd === "number");

// The sample contractors quote general repair by trade; the trade comes from the
// violation's text, first rule that matches.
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

export const withWeekday = (date) => `${DAY_NAMES[new Date(`${date}T00:00:00Z`).getUTCDay()]}, ${shortDate(date)}`;

export class Repair {
  // partners: [{ id, role, name, sample?, network, url, page, tool, offerPrefix?, licence?, doorKey? }]
  // licence(number) -> Promise<{ number, status, expires, register }>, status null when the
  //   register has no such number
  // keys(partner, { fresh }) -> Promise<the public keys the partner's site publishes>; rejects when
  //   they cannot be read. fresh: read again, not from what was read before
  // today() -> "YYYY-MM-DD" in New York; sources: the data copies, for the receipt
  constructor({ partners, licence, keys = null, today, sources = [], ownerLimit = 300 }) {
    this.partners = partners;
    this.contractors = partners.filter((p) => p.role === "contractor");
    this.tenant = partners.find((p) => p.role === "tenant");
    this.lookUpLicence = licence;
    this.lookUpKeys = keys;
    this.canCheck = canCheckSignatures; // () -> Promise<whether signatures can be checked here>
    this.signaturesUnchecked = false;   // only the example run sets it, where they cannot be: see checkSigned
    this.listsNeeded = true;            // only the example run unsets it: it asks no tenant's page, and its record has no lists of times
    this.today = today;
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
    this.checkedOn = null;          // the day on which they were worked out
    this.answers = null;            // window -> "yes" | "no"
    this.doorSigned = null;         // the tenant's signature on those answers: { statement, sig }
    this.outcome = null;            // the solver's answer after step 1 or step 2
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

  // A new limit changes what the code accepts: the offers stay, and the windows and the
  // decision are worked out again. Answers the tenant already gave are kept while they cover
  // every window still possible; otherwise step 2 is asked again. Signed answers go onto the
  // receipt as the tenant's page signed them, so they are kept only whole, for the same windows,
  // and only while the signature holds. With no apartment door the visit is picked again at once.
  async setOwnerLimit(usd) {
    const value = Number(usd);
    if (!Number.isFinite(value) || value < 0) return { ok: false, reason: "The limit must be a number of dollars, 0 or more." };
    this.ownerLimit = Math.round(value * 100) / 100;
    const answers = this.answers;
    const signed = this.doorSigned;
    if (this.offers.size) this.checkOffers();
    if (!this.doorNeeded) {
      if (this.askedWindows?.length) await this.decide();
    } else if (answers && this.askedWindows.length && this.askedWindows.every((w) => w in answers)
      && (!signed || (Object.keys(answers).length === this.askedWindows.length && holdsOn(readStatement(signed), this.today())))) {
      this.answers = Object.fromEntries(this.askedWindows.map((w) => [w, answers[w]]));
      this.doorSigned = signed;
      await this.decide();
    }
    return { ok: true, ownerLimitUsd: this.ownerLimit };
  }

  get trade() { return this.violation ? tradeFor(this.violation) : null; }
  get borough() { return this.building ? BORO_WORDS[this.building.address.boroid] : null; }
  // The violation's apartment as the city writes it; "" for a violation of the whole building.
  get apartment() { return this.violation ? String(this.violation.apartment ?? "").trim() : ""; }
  // A violation of the whole building has no tenant's door to ask about: the owner or the super
  // lets the contractor in. Step 2 is not needed, and the code picks the visit after step 1.
  // The city marks some such violations with an apartment of BLDG or ENTIRE.
  get doorNeeded() { return !wholeBuilding(this.apartment); }
  // The windows step 2 asks about now: the earliest ones, and after a no to all of them the next.
  get doorWindows() {
    const no = this.answers && !Object.values(this.answers).includes("yes");
    return no && this.later.length ? this.later.slice(0, MAX_ASKED) : this.askedWindows;
  }
  // The tenant's page refuses a whole request for one window further ahead than it answers.
  inReach(window) { return !this.doorNeeded || window.slice(0, 10) <= new Date(Date.parse(`${this.today()}T00:00:00Z`) + DOOR_DAYS * 86_400_000).toISOString().slice(0, 10); }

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

  // The exact requests for a step: one per partner to ask, each at most MAX_REQUEST long.
  requests(step) {
    this.newDay();
    step ??= this.step;
    if (!this.violation) return { ok: false, reason: "Choose a violation first: press Plan the repair next to it." };
    if (!this.violation.plan?.offered) return { ok: false, reason: this.violation.plan?.reason ?? "No visit can be planned for this violation." };
    if (!this.trade) return { ok: false, reason: `The sample contractors here do general repair only; this is ${this.violation.work.label.toLowerCase()} work.` };
    let list;
    if (step === 1) {
      const job = `Sealed offer for ${this.trade} work in ${this.borough}, correct by ${this.violation.correctBy}.`;
      // Retrying the step asks only the contractors with no answer yet (an offer line, or a
      // line the code refused); with every answer in, or none, it asks them all. So it does with an
      // offer of an earlier day on the board: the tenant's page answers only for offers of today.
      const missing = [...this.offers.values()].some((o) => this.earlier(o)) ? [] : this.contractors.filter((p) => !this.offers.has(p.id) && !this.rejected.has(p.id));
      const asked = missing.length && missing.length < this.contractors.length ? missing : this.contractors;
      list = asked.map((p) => ({ partner: p.name, tool: p.tool, request: job }));
    } else if (step === 2) {
      if (!this.doorNeeded) {
        return { ok: false, reason: "This violation is for the whole building, so there is no apartment door to ask about: step 2 is not needed. The visit is picked after step 1, and step 3 books it." };
      }
      if (!this.offers.size) return { ok: false, reason: "Step 1 first: there is no offer that is valid today." };
      if (!this.askedWindows?.length) return { ok: false, reason: this.outcome?.text ?? "No offered window is still possible." };
      const door = APARTMENT.test(this.apartment) ? `the door of apt ${this.apartment}` : "the apartment door";
      list = [{ partner: this.tenant.name, tool: this.tenant.tool, request: `Is ${door} open at ${this.doorWindows.join(",")}?` }];
    } else if (step === 3) {
      if (!this.receipt) return { ok: false, reason: `Step ${this.doorNeeded ? 2 : 1} first: no visit has been picked yet.` };
      const d = this.receipt.receipt.decision;
      const offer = this.offers.get(d.party);
      if (this.past(offer)) return { ok: false, reason: `The picked offer was valid until ${shortDate(offer.validUntil)}. Press step 1 again for a new one.` };
      const partner = this.partners.find((p) => p.id === d.party);
      list = [{ partner: partner.name, tool: partner.tool,
        request: `Book window ${d.window} of offer ${d.offer}, receipt hash ${this.receipt.sha256}.` }];
    } else {
      return { ok: false, reason: "The steps are 1, 2 and 3." };
    }
    for (const r of list) if (r.request.length > MAX_REQUEST) throw new Error(`Request longer than ${MAX_REQUEST}: ${r.request}`);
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

  // A partner's answer, as that partner's own assistant wrote it. The page reads it from the
  // runtime's trace when the partner's network finishes, so this site's model never carries
  // it: a contractor's offer line, the tenant's answer line, or the chosen contractor's
  // booking. Answers are taken one at a time, in the order they came. inStep: a step asked for
  // it, not the open chat.
  // step: the step whose message asked, when the board says so (3 also for a booking it still finds
  // when a message has ended). In step 3 nothing but a booking is read: an offer that the
  // contractor's page returned on the way to it does not take the picked visit and its receipt off
  // the board. Nor does an offer that comes once a visit is booked.
  // plan: the plan (this.plans) in which the partner was asked. An offer or a tenant's answer to a
  // plan that is no longer the board's is dropped without a word, also when another violation is
  // planned while its signing key or its licence is being read.
  // returned: what the partner's own page returned through its bridge in the same message (a
  // live run always gives the list, empty when there was nothing). In a step an offer and the
  // tenant's answer are taken from it. When it has no line, and in the open chat, the line is read
  // from the assistant's words, and does not count unless it is in the list with a good signature
  // next to it. A booking is taken from it, whatever the assistant wrote. Only the example run,
  // where it plays recorded words with no recorded signature (its booking always), and the tests of
  // the checks below leave it out (null).
  takeAnswer(partnerId, text, { inStep = true, step = null, returned = null, plan = this.plans } = {}) {
    const take = async () => {
      const partner = this.partners.find((p) => p.id === partnerId);
      if (!partner || !this.violation) return { ok: false, reason: "No repair is being planned." };
      const said = String(text ?? "");
      if (partner.role === "tenant") return this.takeDoorAnswer(said, inStep, returned, plan);
      const booked = bookingIn(returned);
      if (booked) return this.recordBooking(booked, partner.id);
      if (this.booking) return { ok: false };
      if (step !== 3) {
        const own = inStep ? await this.ownOffer(partner, returned) : null;
        if (own) return this.acceptOffers([own.line], partner.id, [own], plan);
        if (OFFER_START.test(said)) return this.acceptOffers([said], partner.id, returned, plan);
      }
      const reference = REFERENCE_IN_TEXT.exec(said)?.[0];
      if (reference && returned) return { ok: false, reason: "Not booked: the contractor's window did not confirm a booking." };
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

  // The offer a contractor's own page returned in the message: the latest line that is this
  // contractor's and for this work, borough and deadline; with none such, the latest line, which
  // acceptOffers then refuses with its reason. A page asked twice may have returned an offer for
  // another job next to the right one.
  async ownOffer(partner, returned) {
    let last = null;
    let job = null;
    for (const v of returned ?? []) {
      if (typeof v?.line !== "string") continue;
      const read = await readOfferLine(v.line);
      if (!read.ok || read.line !== v.line) continue;
      last = v;
      const o = read.offer;
      if (o.offerId.startsWith(`${partner.offerPrefix}-`) && o.trade === this.trade && o.borough === this.borough && o.correctBy === this.violation.correctBy) job = v;
    }
    return job ?? last;
  }

  // The answer the tenant's own page returned in the message: the latest line of its door for
  // exactly the windows asked, each once; with none such, the latest line, which is then refused
  // with its reason. Answers in parts are not put together: the receipt carries one signature, on
  // all the answers.
  async ownAnswer(returned) {
    const asked = this.doorWindows;
    let last = null;
    let exact = null;
    for (const v of returned ?? []) {
      if (typeof v?.line !== "string") continue;
      const read = await readAnswerLine(v.line);
      if (!read.ok || read.line !== v.line) continue;
      last = v;
      if (read.door === this.tenant.id && read.answers.length === asked.length && asked.every((w) => read.answers.some((a) => a.window === w))) exact = v;
    }
    return exact ?? last;
  }

  // Step 1: the offer lines as the contractors' sites wrote them. Each line's checksum, its
  // contractor, whether that contractor's site returned and signed it, its last day, its licence
  // and the job it was worked out for (trade, borough, deadline) are checked here; a line that
  // differs is refused. from: the contractor whose site answered; without it a line counts as its
  // own contractor's. returned, plan: as in takeAnswer.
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
      if (!read.ok) {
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
      // A time or a last day that is no date would stop the whole board or the whole of step 2, not only
      // this row: the solver reads both, the last day as a deadline.
      try {
        solve({ asOf: this.today(), parties: [{ id: partner.id, terms: [{ kind: "offer", id: offer.offerId, usd: offer.usd, windows: offer.windows },
          { kind: "deadline", date: offer.validUntil }] }] });
      } catch {
        refuse(partner, `Offer ${offer.offerId} has a date or a time that cannot be read.`, { kind: "times" });
        continue;
      }
      if (offer.validUntil < this.today()) {
        refuse(partner, `Offer ${offer.offerId} was valid until ${offer.validUntil}.`, { kind: "expired", valid: offer.validUntil });
        continue;
      }
      const mark = await this.checkSigned(partner, returned, read.line, (day) => offerStatement(partner, offer, day));
      if (plan !== this.plans) return { ok: false };
      if (mark.kind) {
        refuse(partner, OFFER_NOT_SIGNED[mark.kind](partner.name, offer.offerId), mark);
        continue;
      }
      if (offer.licence !== partner.licence.number) {
        refuse(partner, `The licence on offer ${offer.offerId} is ${offer.licence}; ${partner.name}'s site declares ${partner.licence.number}.`, { kind: "other-license" });
        continue;
      }
      if (offer.trade !== this.trade) {
        refuse(partner, `Offer ${offer.offerId} is for ${offer.trade} work; this violation needs ${this.trade}.`, { kind: "trade", trade: offer.trade, needed: this.trade });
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
      // whole of step 2 for them. Their contractors have no answer again, and step 1 asks them.
      if (this.doorNeeded && !this.booking && !this.earlier(this.offers.get(partner.id))) {
        for (const o of this.offers.values()) if (this.earlier(o)) this.offers.delete(o.partner);
      }
      results.push({ ok: true, partner: partner.name, offerId: offer.offerId });
    }
    this.checkOffers();
    if (!this.doorNeeded && this.askedWindows.length) await this.decide();
    return { ok: results.some((r) => r.ok), results, ...this.offerVerdicts() };
  }

  // An offer is good to its last day, also when the page stays open longer. One whose visit is
  // booked already stays.
  past(offer) { return !this.booking && offer.validUntil < this.today(); }

  // Signed on another day than today, however long it is good.
  earlier(offer) { return Boolean(offer.signed) && readStatement(offer.signed).day !== this.today(); }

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
  // licence on the day). Those are the windows the tenant is asked about; with no apartment
  // door, the code picks the earliest of them (see doorNeeded). Several contractors can leave more
  // windows than one request holds: the tenant is then asked about the earliest MAX_ASKED. The code
  // picks the earliest visit, so a yes to any of them is the same visit as with all of them asked;
  // after a no to all of them, step 2 asks about the next ones (doorWindows).
  checkOffers() {
    this.dropPast();
    const asOf = this.today();
    this.checkedOn = asOf;
    const owner = this.ownerTerms();
    const windows = new Set();
    for (const o of this.offers.values()) {
      for (const window of o.windows) {
        if (window.slice(0, 10) < asOf || !this.inReach(window)) continue;
        const c = { window, usd: o.usd, credential: o.credential };
        if (owner.every((term) => KINDS[term.kind].passes(term, c, asOf))) windows.add(window);
      }
    }
    const all = [...windows].sort();
    this.askedWindows = this.doorNeeded ? all.slice(0, MAX_ASKED) : all;
    this.later = all.slice(this.askedWindows.length);
    // With no window left, the solver says why and what would change it.
    const result = this.askedWindows.length ? null : solve(this.deal(null));
    const far = `No offered slot is within ${DOOR_DAYS} days, as far ahead as the tenant's page answers.`;
    this.outcome = result?.agreed ? { agreed: false, gaps: [], facts: [{ kind: "far", text: far }], text: `No agreement. ${far}` } : result && this.explain(result);
    this.answers = null;
    this.doorSigned = null;
    this.receipt = null;
  }

  // The signature a partner's server gave with a line: the "signed" of the value its page returned
  // with that line. statementOf(day): the statement the line stands for, built as the partner's
  // server builds it. { signed, times } when a key the partner's site publishes signed exactly that
  // statement and it holds today; times is the contractor's list of offered times out of the same
  // value, as it came, or null. Else { kind }: "unsigned", "signature" (another key, or another
  // statement than the line's), "no-key" (its key file could not be read), "day" or "browser" (no
  // Ed25519 here). The keys are read once the partner has answered, never before: until the
  // visitor allows it, no partner site is asked for anything. With no returned values (the tests
  // of other checks, an example run recorded before the sites signed) nothing is known of a
  // signature: null. signaturesUnchecked: the example run plays in a browser with no Ed25519 too.
  // The recorded signature then goes onto the receipt when its statement is the line's, without a
  // look at who signed it: the receipt would be another one without it, with no recorded booking.
  // The board does not say of such an answer that its site signed it.
  async checkSigned(partner, returned, line, statementOf) {
    if (!returned) return { signed: null };
    const { signed, times } = returned.find((v) => v?.line === line) ?? {};
    if (!signed) return { kind: "unsigned" };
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
    if (!statement || canonicalJson(statement) !== canonicalJson(statementOf(statement.day))) return { kind: "signature" };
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
  // takeAnswer) with its server's signature. In step 2 the line is taken from what the page
  // returned, and the assistant's words are not read; when the page returned no line, its words
  // count for nothing, not even a line with a right checksum. Asked in the chat, the page may answer
  // anything at any time: only step 2's answer counts. A line its page did not give, or whose
  // signature is not good, is refused there too, in the row's note and not as step 2's answer. When
  // the page itself refused in step 2, such as for offers of another day, the row quotes the reason
  // its server gave, never words of its assistant's.
  // returned, plan: as in takeAnswer.
  async takeDoorAnswer(said, inStep, returned = null, plan = this.plans) {
    if (plan !== this.plans || (!inStep && this.step !== 2)) return { ok: false };
    if (!this.doorNeeded || !this.askedWindows?.length) return this.pickVisit([]);
    const own = inStep ? await this.ownAnswer(returned) : null;
    const from = own ? [own] : returned;
    const read = await readAnswerLine(own ? own.line : said);
    let reason = !read.ok ? ANSWER_REFUSED[read.changed ? "changed" : "noLine"]
      : read.door !== this.tenant.id ? ANSWER_REFUSED.otherPage
        : !gave(from, read.line) ? ANSWER_REFUSED.notGiven : null;
    const mark = reason ? {} : await this.checkSigned(this.tenant, from, read.line, (day) => answerStatement(this.tenant, read.answers, day));
    if (plan !== this.plans) return { ok: false };
    if (mark.kind) reason = ANSWER_REFUSED[mark.kind];
    if (!reason) {
      const picked = await this.pickVisit(read.answers, mark.signed);
      if (picked.ok || !picked.reason) return picked; // with no reason: the board has moved on (decide)
      reason = ANSWER_REFUSED.otherTimes;
    }
    if (!inStep) return reason === ANSWER_REFUSED.notGiven || mark.kind ? { ok: false, reason } : { ok: false };
    // The page itself refused and wrote no line in this message: its own reason says what to do.
    const refusal = returned?.some((v) => v?.line) ? null : returned?.findLast((v) => v?.ok === false && typeof v.reason === "string" && v.reason.trim());
    if (refusal) reason = `Answer refused: the tenant's page said: ${quote(refusal.reason)}`;
    this.rejected.set(this.tenant.id, reason);
    return { ok: false, reason };
  }

  // The tenant's answer for each window it was asked about, each once. The code then picks the
  // visit and writes the receipt. signed: the tenant's signature on these answers, for the receipt.
  async pickVisit(answers, signed = null) {
    if (!this.doorNeeded) return { ok: false, reason: "This violation is for the whole building: the tenant's door is not part of this visit." };
    if (!this.askedWindows?.length) return { ok: false, reason: "Step 1 first: no offered window is still possible." };
    const asked = this.doorWindows;
    const given = new Map();
    for (const a of answers) {
      if (a.answer !== "yes" && a.answer !== "no") return { ok: false, reason: `Answer "${a.answer}" for ${a.window}: only yes or no.` };
      if (!asked.includes(a.window)) {
        return { ok: false, reason: `${a.window} is not one of the windows the tenant was asked about: ${asked.join(", ")}.` };
      }
      if (given.has(a.window)) return { ok: false, reason: `Two answers for ${a.window}.` };
      given.set(a.window, a.answer);
    }
    const missing = asked.filter((w) => !given.has(w));
    if (missing.length) return { ok: false, reason: `No answer for ${missing.join(", ")}. Pass the tenant's answer for every window.` };
    if (asked !== this.askedWindows) [this.askedWindows, this.later] = [asked, this.later.slice(asked.length)];
    this.answers = Object.fromEntries(asked.map((w) => [w, given.get(w)]));
    this.doorSigned = signed;
    this.rejected.delete(this.tenant.id);
    return this.decide();
  }

  // The visit and its receipt. A receipt is of the board as it was when its writing began: when
  // another violation or another limit has been chosen before its end, or the offers have been
  // looked at again (checkOffers), it is dropped without a word.
  async decide() {
    this.dropPast();
    const { plans, ownerLimit, askedWindows } = this;
    const result = solve(this.deal(this.answers));
    this.receipt = null;
    if (!result.agreed) {
      this.outcome = this.explain(result);
      return { ok: true, agreed: false, ...this.outcome };
    }
    // The receipt names only the offers within the limit. One above it is never picked, so the
    // choice stays the same, and its price next to the picked one would show a range for the limit.
    const receipt = await issueReceipt(this.deal(this.answers, { withinLimit: true }));
    if (plans !== this.plans || ownerLimit !== this.ownerLimit || askedWindows !== this.askedWindows) return { ok: false };
    this.receipt = receipt;
    this.outcome = { agreed: true };
    return { ok: true, agreed: true, visit: this.visit(), receiptSha256: this.receipt.sha256 };
  }

  // Step 3: what the contractor's site answered after the visitor confirmed in its window. The
  // reference is a checksum of the visit and its receipt, so the code works it out and accepts
  // no other, and only from the site of the contractor it picked (from). usd: the price the
  // window booked at, which the reference does not cover; the example run's words name none.
  // Working the reference out is the only wait, and it comes first: everything is compared with the
  // board as it is when the booking goes onto it, whatever the visitor has chosen meanwhile.
  async recordBooking({ reference, window, receiptSha256, usd }, from) {
    const asked = this.receipt?.receipt.decision;
    const right = asked && await bookingReference(this.partners.find((p) => p.id === asked.party).offerPrefix, { offerId: asked.offer, window, receiptSha256 });
    if (!this.receipt) return { ok: false, reason: "No visit has been picked, so there is nothing to book." };
    const d = this.receipt.receipt.decision;
    if (receiptSha256 !== this.receipt.sha256) {
      return { ok: false, reason: `The contractor confirmed receipt ${receiptSha256}; this visit's receipt is ${this.receipt.sha256}.` };
    }
    if (window !== d.window) return { ok: false, reason: `The contractor confirmed ${window}; the picked visit is ${d.window}.` };
    if (from !== d.party || reference !== right) {
      return { ok: false, reason: "Not booked: the booking reference does not match this visit and its receipt. Press step 3 again." };
    }
    if (usd !== undefined && usd !== d.usd) {
      return { ok: false, reason: `The contractor booked this visit at $${usd}, not the $${d.usd} of its offer (reference ${reference}). Check with the contractor before the visit.` };
    }
    this.booking = { reference, window, receiptSha256, party: d.party };
    return { ok: true, booking: this.booking };
  }

  // Whether a contractor's window is asked to open for exactly the visit the code picked: its
  // contractor, its offer, its window and its receipt (the arguments of book_visit).
  isPickedVisit(partnerId, { offerId, window, receiptSha256 } = {}) {
    const d = this.receipt?.receipt.decision;
    return Boolean(d) && d.party === partnerId && d.offer === offerId && d.window === window && this.receipt.sha256 === receiptSha256;
  }

  // The owner's terms: the limit (private: not on the receipt), the deadline, the licence.
  ownerTerms() {
    return [
      { kind: "maxPrice", usd: this.ownerLimit, visibility: "private" },
      { kind: "deadline", date: this.violation.correctBy },
      { kind: "credential", label: LICENCE_LABEL, statuses: VALID_LICENSE_STATUSES },
    ];
  }

  // A sample site is marked as one in the deal, so the receipt says it too, and each party's
  // signature on its terms comes with them. withinLimit: without the offers above the owner's
  // limit, as the receipt has it; what the code says about each offer is worked out from them all.
  deal(answers, { withinLimit = false } = {}) {
    const v = this.violation;
    const mark = (id) => (this.partners.find((p) => p.id === id).sample ? { sample: true } : {});
    const parties = [{ id: "owner", role: "owner", terms: this.ownerTerms() }];
    for (const o of this.offers.values()) {
      if (withinLimit && o.usd > this.ownerLimit) continue;
      parties.push({ id: o.partner, role: "contractor", ...mark(o.partner), ...(o.signed ? { signed: o.signed } : {}), terms: [{ kind: "offer", id: o.offerId, usd: o.usd, windows: o.windows,
        credential: { number: o.credential.number, status: o.credential.status, expires: o.credential.expires ?? null } }] });
    }
    if (answers) parties.push({ id: this.tenant.id, role: "tenant", ...mark(this.tenant.id), ...(this.doorSigned ? { signed: this.doorSigned } : {}), terms: [{ kind: "access", answers }] });
    return {
      asOf: this.today(),
      subject: {
        building: { id: this.building.id, address: this.building.label, officialPage: this.building.officialUrl },
        violation: { id: v.id, class: v.class, apartment: v.apartment ?? null, text: v.text, correctBy: v.correctBy,
          certifyBy: v.certifyBy ?? null, status: v.status },
        work: this.trade,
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
    // With later windows left, the solver's count of the offered ones is not what the tenant was asked.
    const words = (f) => (f.kind === "access" && this.later.length ? `${f.party} said no to all ${this.askedWindows.length} slots it was asked about; step 2 again asks about later ones.` : f.text);
    const lines = [...result.gaps.map((g) => g.text), ...result.facts.map(words)];
    return { agreed: false, gaps: result.gaps, facts: result.facts,
      text: `No agreement. ${lines.length ? lines.join(" ") : "No offered window works."}` };
  }

  visit() {
    if (!this.receipt) return null;
    const d = this.receipt.receipt.decision;
    const partner = this.partners.find((p) => p.id === d.party);
    return { contractor: partner.name, offerId: d.offer, window: d.window, when: `${withWeekday(d.window.slice(0, 10))} at ${d.window.slice(11)}`,
      priceUsd: d.usd, deadlines: d.deadlines, certifyBy: this.violation.certifyBy ?? null };
  }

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
      return { partner: p.name, offer: { offerId: o.offerId, priceUsd: o.usd, windows: o.windows, validUntil: o.validUntil,
        licence: `${o.credential.number}: ${licenceWords(o.credential)}` },
      verdict: usable.length ? `usable at ${usable.join(", ")}` : `not usable: ${why.join(" ") || `no window fits the deadline${this.doorNeeded ? ` and the ${DOOR_DAYS} days the tenant's page answers for` : ""}.`}` };
    });
    return { verdicts };
  }

  // For the board: why a contractor's line was refused or its offer is not usable, as data the
  // board puts in words (offerVerdicts keeps the code's own sentences, which the assistant
  // reads). Empty when the offer is usable or there is none.
  problems(partnerId) {
    if (this.refusals.has(partnerId)) return [this.refusals.get(partnerId)];
    const o = this.offers.get(partnerId);
    if (!o || this.usableWindows(partnerId).length) return [];
    if (this.past(o)) return [{ kind: "expired", valid: o.validUntil }];
    const out = solve(this.deal(null)).facts.filter((f) => f.offer === o.offerId && f.kind === "credential")
      .map((f) => ({ kind: "license", reason: f.reason, status: f.status ?? null, expires: f.expires ?? null }));
    if (o.usd > this.ownerLimit) out.push({ kind: "price", usd: o.usd, limit: this.ownerLimit });
    if (!out.length) {
      const deadline = this.ownerTerms().find((term) => term.kind === "deadline");
      const byDeadline = o.windows.some((window) => KINDS.deadline.passes(deadline, { window }, this.today()));
      out.push(byDeadline ? { kind: "far" } : { kind: "deadline", date: this.violation.correctBy });
    }
    return out;
  }

  // The windows of a contractor's offer that the owner's terms allow, from today on.
  usableWindows(partnerId) {
    const o = this.offers.get(partnerId);
    if (!o || this.past(o)) return [];
    const asOf = this.today();
    const owner = this.ownerTerms();
    return o.windows.filter((window) => window.slice(0, 10) >= asOf && this.inReach(window)
      && owner.every((term) => KINDS[term.kind].passes(term, { window, usd: o.usd, credential: o.credential }, asOf)));
  }

  // Everything the agent and the board read.
  view() {
    this.newDay();
    const today = this.today();
    const v = this.violation;
    const step = this.step;
    const next = step && step !== "done" ? this.requests(step) : null;
    return {
      todayNewYork: today,
      today: withWeekday(today),
      building: this.building ? { id: this.building.id, address: this.building.label, officialPage: this.building.officialUrl } : null,
      violation: v ? { id: v.id, class: `${v.class} (${v.classWord})`, apartment: v.apartment ?? null, text: v.text,
        correctBy: v.correctBy, when: v.when, status: v.status, work: v.work.label, trade: this.trade, certifyBy: v.certifyBy ?? null } : null,
      ownerLimitUsd: this.ownerLimit,
      step,
      nextRequests: next?.ok ? next.requests : null,
      cannotStart: next && !next.ok ? next.reason : null,
      ...this.offerVerdicts(),
      tenantWindows: this.doorNeeded ? this.doorWindows : null,
      tenantAnswers: this.answers,
      outcome: this.outcome?.agreed === false ? this.outcome.text : null,
      visit: this.visit(),
      receiptSha256: this.receipt?.sha256 ?? null,
      booking: this.booking,
      partnerPages: this.partners.map((p) => ({ name: p.name, page: p.page })),
    };
  }
}

export function licenceWords(c) {
  if (c.status == null) return `not in ${c.register ?? "the register"}`;
  const until = c.expires ? `, expires ${shortDate(c.expires)}` : "";
  return `${c.status}${until} (${c.register ?? "register"})`;
}

// What this browser tab keeps of the board, so that the page loaded again can put it back: a new connection to
// an AI provider loads the page anew (Save and start, Delete setup, a provider's sign-in and the way back).
// Kept in the tab's session storage, which goes with the tab: the day in New York, the building and the violation
// as they were at Plan the repair, what the receipt says of the copy, and, in the order they came, each limit the
// owner gave, each choice of the owner's (a visit after the deadline, another offer that fits, back to the earliest)
// and each answer that counted, as that partner's own page returned it, with its signature, or a contractor's no to
// the kind of work, with the call that its assistant ran for it. An answer that was refused is not kept, nor are the
// contact details, which the page never gets.
//
// A board whose visit is booked is kept apart as well, by its violation and to the end of the tab: another repair
// planned after it, or another day, does not take it away (bookedVisits, read).
//
// Nothing that is kept is believed. The page works the board out again on a repair of its own (workedOutAgain),
// through the same ways in as live, setOwnerLimit, takeLate, take, backToEarliest and takeAnswer: the signatures,
// the day, the licenses, the receipt and the booking are checked again, with the keys that the partners' sites
// publish now. The board gets the whole of it or nothing, but for the calls and that a tenant's note was answered by, which nobody
// signs: they stand on it as the tab keeps them, and change nothing else. No model is asked, and of the partners' sites only their key files.
import { Repair } from "./repair.js";

const ITEM = "mendby.board/2";
// The version before had limits and answers only, written the same way: a tab open since then is read as well.
const BEFORE = "mendby.board/1";
// The boards with a booked visit, each written as the one above, in the order of the bookings.
const BOOKED = "mendby.booked/1";

// The signature under what a partner's page returned: next to an answer line, or a booking's.
const signedOf = (value) => value?.sly_data?.signed ?? value?.signed;

// The booking on a kept board: nothing comes after it, as the limit and the choice stay as they are then (BOOKED_STAYS).
const bookingOf = ({ log }) => (log.at(-1)?.step === 3 ? log.at(-1) : null);
function bookedBoards() {
  try {
    return JSON.parse(sessionStorage.getItem(BOOKED)).filter((kept) => kept.violation.id && bookingOf(kept).gave.reference);
  } catch {
    return [];
  }
}

// The visits booked in this tab, for the building's list: [{ violation, reference, party }], the violation's number, the
// reference of the booking and the contractor's id, in the order of the bookings. As the tab keeps them, unchecked:
// the board that opens on one checks it (workedOutAgain).
export const bookedVisits = () => bookedBoards().map((kept) => ({ violation: kept.violation.id, reference: bookingOf(kept).gave.reference, party: bookingOf(kept).from }));

// The calls of step 1 in a kept log, by the same keys as the board has them (answer, ran). A board that the version before
// kept has none, and one that is no call any more is left out: the board is opened without it.
const callsIn = (log) => new Map(log.filter(({ from, call }) => from && typeof call?.name === "string" && call.args && typeof call.args === "object" && !Array.isArray(call.args))
  .map(({ from, gave, call: { name, args } }) => [gave.line ?? from, { name, args }]));

// A violation's date as described on another day: without the days left or gone by then.
const undated = (violation) => ({ ...violation, when: violation.when.split(" · ").filter((part) => !/\bdays?\b|\btoday\b/.test(part)).join(" · ") });

export const KeptBoard = {
  now: null,     // what the tab keeps of the repair on the board; null when it can keep nothing

  // A repair is planned. Nothing is written before its first limit.
  begin(repair) {
    const { id, label, address, officialUrl } = repair.building;
    this.now = { day: repair.today(), building: { id, label, address, officialUrl }, violation: repair.violation, sources: repair.sources, log: [], receipt: null };
  },

  limit(repair) {
    this.add(repair, { limit: repair.ownerLimit });
  },

  // The owner took the earliest visit after the deadline (Repair.takeLate).
  late(repair) {
    this.add(repair, { late: true });
  },

  // The owner took another offer that fits (Repair.take), or went back to the earliest visit (Repair.backToEarliest).
  take(repair) {
    this.add(repair, { take: repair.taken?.offerId ?? null });
  },

  // A partner's answer counted. booking: what it became on the board, when it is one; returned: what the partner's page
  // returned in the message. Of it the value that counted is kept, the one with the signature the board has. A contractor's
  // no to the kind of work counts as well: it has no signature, and changes nothing but its own row. ran: the calls that the
  // contractors' assistants ran in step 1, as the board has them (Board.ran): { name, args } by the line of the offer it
  // brought, or by the contractor's id for a no. The answer's own is kept next to it, as call. Nobody signs it either. Nor that it
  // was a note by which the tenant's page has answered (by), which is kept in the same way.
  answer(repair, partner, booking, returned, ran = new Map()) {
    const called = (by) => (ran.has(by) ? { call: ran.get(by) } : {});
    if (!booking && repair.refusals.get(partner.id)?.kind === "declined") {
      const { ok, declined, reason } = returned.findLast((v) => v?.declined === true) ?? {};
      if (declined) this.add(repair, { from: partner.id, step: 1, gave: { ok, declined, reason }, ...called(partner.id) });
      return;
    }
    const signed = booking ? booking.signed : partner.id === repair.tenant.id ? repair.doorSigned : repair.offers.get(partner.id)?.signed;
    const value = signed && returned.findLast((v) => signedOf(v)?.sig === signed.sig);
    if (!value) return;
    const { ok, reference, window, receiptSha256, usd, line, times } = value;
    const step = booking ? 3 : partner.id === repair.tenant.id ? 2 : 1;
    this.add(repair, { from: partner.id, step, gave: booking ? { ok, reference, window, receiptSha256, usd, sly_data: { signed } } : { line, signed, times }, ...(step === 1 ? called(line) : {}),
      ...(step === 2 && value.by === "note" ? { by: "note" } : {}) });
    if (!booking || !this.now) return;
    try {
      sessionStorage.setItem(BOOKED, JSON.stringify([...bookedBoards().filter((kept) => kept.violation.id !== repair.violation.id), this.now]));
    } catch {} // no room: the board above is kept, for this day and until another repair is planned
  },

  add(repair, entry) {
    const { now } = this;
    if (!now) return;
    const today = repair.today();
    if (now.day !== today && !repair.booking) {
      // The page stayed open past midnight: what counts today is the limit, the offers on the board, this one among them,
      // and what the owner has chosen of them.
      now.day = today;
      const calls = callsIn([...now.log, entry]);
      now.log = [{ limit: repair.ownerLimit }, ...[...repair.offers.values()].map(({ partner, line, signed, times }) => ({ from: partner, step: 1, gave: { line, signed, times }, ...(calls.has(line) ? { call: calls.get(line) } : {}) })),
        ...(repair.late ? [{ late: true }] : []), ...(repair.taken ? [{ take: repair.taken.offerId }] : [])];
    } else now.log.push(entry);
    now.receipt = repair.receipt?.sha256 ?? null;
    try {
      sessionStorage.setItem(ITEM, JSON.stringify(now));
    } catch {
      // No room, or a browser that keeps nothing. What was kept before is only a part by now, and would come back as the whole.
      this.now = null;
      this.forget();
    }
  },

  // Plan the repair pressed: the board before it is over, but for a booked one.
  forget() {
    try { for (const item of [ITEM, BEFORE]) sessionStorage.removeItem(item); } catch {}
  },

  // What the tab keeps of the repair of this building and violation, which the page's address names; null when it
  // keeps nothing of it. What cannot be read is no board either, but something was there: { log: null }. A booked visit
  // comes first, whatever the building is called by now.
  read(label, violationId) {
    const booked = bookedBoards().find((kept) => kept.violation.id === violationId);
    if (booked) return booked;
    let text = null;
    try { text = sessionStorage.getItem(ITEM) ?? sessionStorage.getItem(BEFORE); } catch {}
    if (text === null) return null;
    try {
      const kept = JSON.parse(text);
      if (!Array.isArray(kept.log)) return { log: null };
      return kept.building.label === label && kept.violation.id === violationId ? kept : null;
    } catch {
      return { log: null };
    }
  },

  // Whether a partner's answer is among what was kept: with none there is nothing to say about it.
  hasAnswers(kept) {
    return !kept.log || kept.log.some((entry) => entry?.from);
  },

  // The kept board worked out again: { repair, booked, ran, doorBy, noteTimes }, a repair as the one that was on the board, the last booking
  // on it, the calls of the contractors' assistants, as in answer, and whether the tenant's answers are a note's and to which times, as the
  // board has it; or null when anything of it does not count now as it did then. repair: the page's, for its partners, its licenses, keys and day. copy: { building, violation, sources } as the
  // page has them now: while the copy of the city's data is the same, the building and the violation are taken from there;
  // the kept ones only after a newer one came online.
  // The answers of another day do not count any more, but a booked visit stands: it is worked out as on its day. The
  // contractor signed the hash of its receipt and its place in the building, so what the tab keeps of its violation does
  // when the copy has moved on or the page is on another building; the copy's own comes first, which is told for today.
  async workedOutAgain(kept, page, copy) {
    try {
      const today = kept.day === page.today();
      if (!bookingOf(kept)) return today ? await workOut(kept, page, JSON.stringify(kept.sources) === JSON.stringify(copy.sources) ? copy : kept) : null;
      return (copy.violation && await workOut(kept, page, copy)) || await workOut(kept, page, today ? kept : { ...kept, violation: undated(kept.violation) });
    } catch {
      return null;
    }
  },
};

// The kept board as in workedOutAgain, on this building and violation; null when it does not come out as it was.
async function workOut(kept, page, { building, violation }) {
  if (!violation) return null;
  let { day } = kept;
  const repair = new Repair({ partners: page.partners, licence: page.lookUpLicence, keys: page.lookUpKeys, today: () => day, sources: kept.sources });
  repair.canCheck = page.canCheck;
  repair.start(building, violation);
  let booked = null;
  let doorBy = "";
  const noteTimes = new Set();
  for (const { limit, late, take, from, step, gave, by } of kept.log) {
    let taken;
    if (from) {
      // With no apartment door to ask about, a visit may be booked on a later day than its receipt's.
      if (step === 3) ({ day } = JSON.parse(gave.sly_data.signed.statement));
      taken = await repair.takeAnswer(from, "", { step, returned: [gave] });
    } else {
      // The version before took a new limit after a booking, too: the booking came back only with the receipt it was made for.
      booked = repair.booking ?? booked;
      repair.booking = null;
      taken = late ? await repair.takeLate() : take ? await repair.take(take) : take === null ? await repair.backToEarliest() : await repair.setOwnerLimit(limit);
      if (booked && repair.receipt?.sha256 === booked.receiptSha256) repair.booking = booked;
    }
    if (!taken.ok && !taken.declined) return null;
    if (step !== 2) continue;
    doorBy = by === "note" ? by : "";
    for (const window of Object.keys(repair.answers ?? {})) noteTimes[doorBy ? "add" : "delete"](window);
  }
  if ((repair.receipt?.sha256 ?? null) !== kept.receipt) return null;
  Object.assign(repair, { today: page.today, clock: page.clock });
  return { repair, booked, ran: callsIn(kept.log), doorBy, noteTimes };
}

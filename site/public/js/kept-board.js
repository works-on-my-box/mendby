// What this browser tab keeps of the board, so that the page loaded again can put it back: a new connection to
// an AI provider loads the page anew (Save and start, Delete setup, a provider's sign-in and the way back).
// Kept in the tab's session storage, which goes with the tab: the day in New York, the building and the violation
// as they were at Plan the repair, what the receipt says of the copy, and, in the order they came, each limit the
// owner gave, each choice of the owner's (a visit after the deadline, another offer that fits, back to the earliest)
// and each answer that counted, as that partner's own page returned it, with its signature. An answer that was
// refused is not kept, nor are the contact details, which the page never gets.
//
// Nothing that is kept is believed. The page works the board out again on a repair of its own (workedOutAgain),
// through the same ways in as live, setOwnerLimit, takeLate, take, backToEarliest and takeAnswer: the signatures,
// the day, the licenses, the receipt and the booking are checked again, with the keys that the partners' sites
// publish now. The board gets the whole of it or nothing. No model is asked, and of the partners' sites only their
// key files.
import { Repair } from "./repair.js";

const ITEM = "mendby.board/2";
// The version before had limits and answers only, written the same way: a tab open since then is read as well.
const BEFORE = "mendby.board/1";

// The signature under what a partner's page returned: next to an answer line, or a booking's.
const signedOf = (value) => value?.sly_data?.signed ?? value?.signed;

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
  // returned in the message. Of it the value that counted is kept, the one with the signature the board has.
  answer(repair, partner, booking, returned) {
    const signed = booking ? booking.signed : partner.id === repair.tenant.id ? repair.doorSigned : repair.offers.get(partner.id)?.signed;
    const value = signed && returned.findLast((v) => signedOf(v)?.sig === signed.sig);
    if (!value) return;
    const { ok, reference, window, receiptSha256, usd, line, times } = value;
    this.add(repair, { from: partner.id, step: booking ? 3 : partner.id === repair.tenant.id ? 2 : 1, gave: booking ? { ok, reference, window, receiptSha256, usd, sly_data: { signed } } : { line, signed, times } });
  },

  add(repair, entry) {
    const { now } = this;
    if (!now) return;
    const today = repair.today();
    if (now.day !== today && !repair.booking) {
      // The page stayed open past midnight: what counts today is the limit, the offers on the board, this one among them,
      // and what the owner has chosen of them.
      now.day = today;
      now.log = [{ limit: repair.ownerLimit }, ...[...repair.offers.values()].map(({ partner, line, signed, times }) => ({ from: partner, step: 1, gave: { line, signed, times } })),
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

  // Plan the repair pressed: the board before it is over.
  forget() {
    try { for (const item of [ITEM, BEFORE]) sessionStorage.removeItem(item); } catch {}
  },

  // What the tab keeps of the repair of this building and violation, which the page's address names; null when it
  // keeps nothing of it. What cannot be read is no board either, but something was there: { log: null }.
  read(label, violationId) {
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

  // The kept board worked out again: { repair, booked }, a repair as the one that was on the board and the last booking on it, or
  // null when anything of it does not count now as it did then. repair: the page's, for its partners, its licenses, keys and
  // day. copy: { building, violation, sources } as the page has them now: while the copy of the city's data is the
  // same, the building and the violation are taken from there; the kept ones only after a newer one came online.
  async workedOutAgain(kept, page, copy) {
    try {
      if (kept.day !== page.today()) return null;
      const repair = new Repair({ partners: page.partners, licence: page.lookUpLicence, keys: page.lookUpKeys, today: page.today, sources: kept.sources });
      repair.canCheck = page.canCheck;
      const { building, violation } = JSON.stringify(kept.sources) === JSON.stringify(copy.sources) ? copy : kept;
      if (!violation) return null;
      repair.start(building, violation);
      let booked = null;
      for (const { limit, late, take, from, step, gave } of kept.log) {
        let taken;
        if (from) taken = await repair.takeAnswer(from, "", { step, returned: [gave] });
        else {
          // As on the board (Board.setLimit): a booking comes back only with the receipt it was made for.
          booked = repair.booking ?? booked;
          repair.booking = null;
          taken = late ? await repair.takeLate() : take ? await repair.take(take) : take === null ? await repair.backToEarliest() : await repair.setOwnerLimit(limit);
          if (booked && repair.receipt?.sha256 === booked.receiptSha256) repair.booking = booked;
        }
        if (!taken.ok) return null;
      }
      return (repair.receipt?.sha256 ?? null) === kept.receipt ? { repair, booked } : null;
    } catch {
      return null;
    }
  },
};

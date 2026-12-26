// An offer as one line of text, so it can pass through a chat unchanged, with a checksum
// that the contractor's server computes:
//
//   offer=LK-0A1B2C3D4E5F; trade=plaster_paint; borough=BROOKLYN; by=2026-12-18; usd=310; windows=2026-12-03T09:00,2026-12-03T13:00,2026-12-04T09:00; licence=SAMPLE-HIC-1001; valid=2026-12-03; hours=2; finish=0; sum=3f9a1c2b
//
// trade is the contractor's own name for the work, a line of its price list. borough and by (the
// correct-by date) are of the job the price was worked out for: whoever asked compares them with its
// own request. hours: how long one visit takes; finish: how many days
// after the day of the visit the work is finished, 0 for in the visit itself. Whoever receives the
// line computes the checksum again and refuses a line in which an id, a price or a time was changed
// on the way. The checksum is not a signature: anyone can compute it. It catches a line that was
// altered in transit, not one that was forged. The signature comes next to the line, not in it: the
// contractor's server signs offerStatement() below (sign.js).

const FIELDS = "offer=([A-Z0-9-]{4,24}); trade=([a-z_]{1,32}); borough=([A-Z][A-Z ]{1,31}); by=(\\d{4}-\\d{2}-\\d{2}); "
  + "usd=(\\d{1,6}(?:\\.\\d{1,2})?); windows=(\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}(?:,\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}){0,7}); "
  + "licence=([A-Za-z0-9-]{1,32}); valid=(\\d{4}-\\d{2}-\\d{2})";
const VISIT = "; hours=(\\d{1,2}); finish=(\\d{1,2})";
const LINE = new RegExp(`(${FIELDS}(?:${VISIT})?); sum=([0-9a-f]{8})`);

// offer: { offerId, trade, borough, correctBy, usd, windows, licence, validUntil, hours, finishDays }
export async function formatOfferLine(offer) {
  const body = `offer=${offer.offerId}; trade=${offer.trade}; borough=${offer.borough}; by=${offer.correctBy}; usd=${offer.usd}; `
    + `windows=${offer.windows.join(",")}; licence=${offer.licence}; valid=${offer.validUntil}; hours=${offer.hours}; finish=${offer.finishDays}`;
  if (!new RegExp(`^${FIELDS}${VISIT}$`).test(body)) throw new TypeError(`This offer cannot be written as a line: ${body}`);
  return `${body}; sum=${await checksum(body)}`;
}

// Finds the first offer line in a text (an agent's reply, say) and checks its checksum. old: a line as
// servers wrote it before it had hours and finish; it is unchanged, and not an offer any more.
export async function readOfferLine(text) {
  const match = LINE.exec(String(text ?? ""));
  if (!match) return { ok: false, reason: "No offer line found." };
  const [, body, offerId, trade, borough, correctBy, usd, windows, licence, validUntil, hours, finishDays, sum] = match;
  if (await checksum(body) !== sum) {
    return { ok: false, reason: "The checksum does not match: the line was changed after the contractor's server wrote it." };
  }
  const read = { line: `${body}; sum=${sum}`, offer: { offerId, trade, borough, correctBy, usd: Number(usd), windows: windows.split(","), licence, validUntil } };
  if (hours === undefined) return { ok: false, old: true, reason: "The offer line does not say how long the visit takes and whether it finishes the work.", ...read };
  return { ok: true, line: read.line, offer: { ...read.offer, hours: Number(hours), finishDays: Number(finishDays) } };
}

// The reference of a booking: the contractor's prefix and a checksum of the visit and its
// receipt, so the site that asked for the booking works it out too and compares.
export async function bookingReference(offerPrefix, { offerId, window, receiptSha256 }) {
  return `${offerPrefix}B-${(await checksum(`${offerId}|${window}|${receiptSha256}`)).slice(0, 6).toUpperCase()}`;
}

// The first 8 hex digits of a text's SHA-256.
export async function checksum(text) {
  return (await sha256Hex(text)).slice(0, 8);
}

export async function sha256Hex(text) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// The city's order that a job is of, as the code of the site that asks sends it next to the request: capital
// letters, digits and the marks of the city's texts, 1 to 300 characters. A text with anything else in it is
// not taken for an order.
export const MAX_ORDER = 300;
const ORDER = new RegExp(`^[A-Z0-9 .,;:'()/&%#=+-]{1,${MAX_ORDER}}$`);
export const isOrder = (text) => typeof text === "string" && ORDER.test(text) && text.trim() !== "";

// What a contractor signs for an offer (accord/signed.js): its terms as a deal takes them, with the
// work by its own name, the day it made the offer, its last day, the licence number it declares and the
// job, in the fields a receipt's subject names it with. The site that asked builds the same from the
// offer's line and its own order. offer.order: with none the statement names none, and no contractor's
// server signs such a one (makeOffer in contractor.js).
// party: { id, sample? }.
export function offerStatement(party, offer, day) {
  return { format: "accord-signed/1", party: party.id, ...(party.sample ? { sample: true } : {}), day, validUntil: offer.validUntil,
    terms: [{ kind: "offer", id: offer.offerId, work: offer.trade, usd: offer.usd, windows: offer.windows, hours: offer.hours, finishDays: offer.finishDays }],
    licence: offer.licence,
    about: { borough: offer.borough, correctBy: offer.correctBy, ...(offer.order === undefined ? {} : { order: offer.order }) } };
}

// What a contractor signs for a booking (sign.js): the visit and its price, the receipt it was booked
// for, the place, and the tenant's signed answer that it saw, by the hash of its text. The site that
// asked builds the same for the visit it picked, with the day of the statement, and compares. The format
// is another one than on a receipt (accord-signed/1): a booking cannot pass for an offer.
// party: { id, sample? }; offer: { offerId, usd, licence }; place: { address, apartment, violation },
// the apartment null when the work is not in one; door: the tenant's { statement, sig }, or null.
export async function bookedStatement(party, { offer, window, receiptSha256, place, door }, day) {
  const answer = door && JSON.parse(door.statement);
  return { format: "accord-booked/1", party: party.id, ...(party.sample ? { sample: true } : {}), day,
    offer: offer.offerId, window, usd: offer.usd, licence: offer.licence, receiptSha256,
    place: { address: place.address, apartment: place.apartment ?? null, violation: place.violation },
    door: door ? { party: answer.party, day: answer.day, sha256: await sha256Hex(door.statement) } : null };
}

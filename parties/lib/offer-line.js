// An offer as one line of text, so it can pass through a chat unchanged, with a checksum
// that the contractor's server computes:
//
//   offer=LK-0A1B2C3D4E5F; trade=plaster_paint; borough=BROOKLYN; by=2026-12-18; usd=310; windows=2026-12-03T09:00,2026-12-03T13:00,2026-12-04T09:00; licence=SAMPLE-HIC-1001; valid=2026-12-03; sum=3f9a1c2b
//
// trade, borough and by (the correct-by date) are the job the price was worked out for: whoever
// asked compares them with its own request. Whoever receives the line computes the checksum
// again and refuses a line in which an id, a price or a time was changed on the way. The
// checksum is not a signature: anyone can compute it. It catches a line that was altered in
// transit, not one that was forged. The signature comes next to the line, not in it: the
// contractor's server signs offerStatement() below (sign.js).

const FIELDS = "offer=([A-Z0-9-]{4,24}); trade=([a-z_]{1,32}); borough=([A-Z][A-Z ]{1,31}); by=(\\d{4}-\\d{2}-\\d{2}); "
  + "usd=(\\d{1,6}(?:\\.\\d{1,2})?); windows=(\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}(?:,\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}){0,7}); "
  + "licence=([A-Za-z0-9-]{1,32}); valid=(\\d{4}-\\d{2}-\\d{2})";
const LINE = new RegExp(`(${FIELDS}); sum=([0-9a-f]{8})`);

// offer: { offerId, trade, borough, correctBy, usd, windows, licence, validUntil }
export async function formatOfferLine(offer) {
  const body = `offer=${offer.offerId}; trade=${offer.trade}; borough=${offer.borough}; by=${offer.correctBy}; usd=${offer.usd}; `
    + `windows=${offer.windows.join(",")}; licence=${offer.licence}; valid=${offer.validUntil}`;
  if (!new RegExp(`^${FIELDS}$`).test(body)) throw new TypeError(`This offer cannot be written as a line: ${body}`);
  return `${body}; sum=${await checksum(body)}`;
}

// Finds the first offer line in a text (an agent's reply, say) and checks its checksum.
export async function readOfferLine(text) {
  const match = LINE.exec(String(text ?? ""));
  if (!match) return { ok: false, reason: "No offer line found." };
  const [, body, offerId, trade, borough, correctBy, usd, windows, licence, validUntil, sum] = match;
  if (await checksum(body) !== sum) {
    return { ok: false, reason: "The checksum does not match: the line was changed after the contractor's server wrote it." };
  }
  return {
    ok: true,
    line: `${body}; sum=${sum}`,
    offer: { offerId, trade, borough, correctBy, usd: Number(usd), windows: windows.split(","), licence, validUntil },
  };
}

// The reference of a booking: the contractor's prefix and a checksum of the visit and its
// receipt, so the site that asked for the booking works it out too and compares.
export async function bookingReference(offerPrefix, { offerId, window, receiptSha256 }) {
  return `${offerPrefix}B-${(await checksum(`${offerId}|${window}|${receiptSha256}`)).slice(0, 6).toUpperCase()}`;
}

// The first 8 hex digits of a text's SHA-256.
export async function checksum(text) {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest).slice(0, 4)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// What a contractor signs for an offer (accord/signed.js): its terms as a deal takes them, the
// day it made the offer, its last day, the licence number it declares and the job, in the fields
// a receipt's subject names it with. The site that asked builds the same from the offer's line.
// party: { id, sample? }.
export function offerStatement(party, offer, day) {
  return { format: "accord-signed/1", party: party.id, ...(party.sample ? { sample: true } : {}), day, validUntil: offer.validUntil,
    terms: [{ kind: "offer", id: offer.offerId, usd: offer.usd, windows: offer.windows }],
    licence: offer.licence,
    about: { work: offer.trade, borough: offer.borough, correctBy: offer.correctBy } };
}

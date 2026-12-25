// POST /api/book { offerId, window, receiptSha256, place: { address, apartment, violation }, door,
// contactName, phone? } -> the booking: its reference and this site's signature on what it booked.
// door: the tenant's signed answer, { statement, sig }, needed when the work is in an apartment.
import party from "../../party.json" with { type: "json" };
import known from "../../known-parties.json" with { type: "json" };
import key from "../../private/key.json" with { type: "json" };
import terms from "../../private/terms.json" with { type: "json" };
import { book } from "../../lib/contractor.js";
import { post } from "../../lib/http.js";

export const onRequestPost = post((input, today) => book(input, party, terms, today, known, key));

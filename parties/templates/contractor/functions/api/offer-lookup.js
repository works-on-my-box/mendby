// POST /api/offer-lookup { offerId, window, receiptSha256, place, door } -> the offer again when this
// visit of it can be booked, or why not. The booking window asks it before it shows the visit.
import party from "../../party.json" with { type: "json" };
import known from "../../known-parties.json" with { type: "json" };
import terms from "../../private/terms.json" with { type: "json" };
import { lookUpVisit } from "../../lib/contractor.js";
import { post } from "../../lib/http.js";

export const onRequestPost = post((input, today) => lookUpVisit(input, party, terms, today, known));

// POST /api/offer-lookup { offerId } -> the offer again, while it is valid.
import party from "../../party.json" with { type: "json" };
import terms from "../../private/terms.json" with { type: "json" };
import { lookUpOffer } from "../../lib/contractor.js";
import { post } from "../../lib/http.js";

export const onRequestPost = post((input, today) => lookUpOffer(String(input?.offerId ?? ""), party, terms, today));

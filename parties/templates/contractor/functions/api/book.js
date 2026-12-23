// POST /api/book { offerId, window, receiptSha256, contactName, phone? } -> booking reference.
import party from "../../party.json" with { type: "json" };
import terms from "../../private/terms.json" with { type: "json" };
import { book } from "../../lib/contractor.js";
import { post } from "../../lib/http.js";

export const onRequestPost = post((input, today) => book(input, party, terms, today));

// POST /api/offer { trade, borough, correctBy } -> this contractor's sealed offer, signed, and the
// signed list of its times for the tenant's page.
import party from "../../party.json" with { type: "json" };
import key from "../../private/key.json" with { type: "json" };
import terms from "../../private/terms.json" with { type: "json" };
import { makeOffer } from "../../lib/contractor.js";
import { post } from "../../lib/http.js";

export const onRequestPost = post((input, today) => makeOffer(input, party, terms, today, key));

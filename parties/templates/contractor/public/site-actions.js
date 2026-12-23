// The actions this page offers its own assistant: the same sealed offer the bridge shares.
import { OFFER_DESCRIPTION, OFFER_SCHEMA, requestOffer } from "./js/offers.js";

export function registerActions(actions) {
  actions.register({
    name: "get_offer",
    description: OFFER_DESCRIPTION,
    effect: "read",
    inputSchema: OFFER_SCHEMA,
    execute: requestOffer,
  });
}

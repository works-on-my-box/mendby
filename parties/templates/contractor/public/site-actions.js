// The actions this page offers its own assistant: the same sealed offer the bridge shares.
import { OFFER_ACTION, OFFER_DESCRIPTION, OFFER_SCHEMA, requestOffer } from "./js/offers.js";

export function registerActions(actions) {
  actions.register({
    name: OFFER_ACTION,
    description: OFFER_DESCRIPTION,
    effect: "read",
    inputSchema: OFFER_SCHEMA,
    execute: requestOffer,
  });
}

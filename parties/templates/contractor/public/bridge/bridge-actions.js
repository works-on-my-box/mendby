// The actions this site shares with other agent sites through its action bridge:
// the sealed offer (a read, run in a hidden frame on this origin, which asks this site's
// server) and the visit booking (a write, made in a window on this site).
import { OFFER_DESCRIPTION, OFFER_SCHEMA, requestOffer } from "../js/offers.js";
import { VisitWindow } from "./visit-window.js";

const CALLERS = {{callersJson}};

export function registerActions(actions) {
  actions.register({
    name: "get_offer",
    description: OFFER_DESCRIPTION,
    effect: "read",
    availability: "bridge",
    callerOrigins: CALLERS,
    inputSchema: OFFER_SCHEMA,
    execute: requestOffer,
  });
  actions.register(VisitWindow.definition(CALLERS));
}

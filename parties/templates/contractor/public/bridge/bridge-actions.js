// The actions this site shares with other agent sites through its action bridge:
// the sealed offer (a read, run in a hidden frame on this origin, which asks this site's
// server) and the visit booking (a write, made in a window on this site). An offer is for any site, as
// this site's server gives it to anybody; a visit is booked only from the sites this one was built with.
import { OFFER_ACTION, OFFER_DESCRIPTION, OFFER_SCHEMA, requestOffer } from "../js/offers.js";
import { VisitWindow } from "./visit-window.js";

const CALLERS = {{callersJson}};

export function registerActions(actions) {
  actions.register({
    name: OFFER_ACTION,
    description: OFFER_DESCRIPTION,
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: OFFER_SCHEMA,
    execute: requestOffer,
  });
  actions.register(VisitWindow.definition(CALLERS));
  // globalThis: checks of this module read it outside a browser, too.
  if (globalThis.opener && globalThis.top === globalThis) VisitWindow.open();
}

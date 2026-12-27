// The page's own actions for its assistant. The site's code writes every partner request,
// reads each partner's answer itself, checks every offer line and licence, and picks the
// visit; these actions only let the model read that. None of them changes anything.
import { gotLines } from "./js/board-words.js";
import { priceLists, ready, repair, requests } from "./js/page.js";
import { OPEN_VIOLATIONS_DESCRIPTION, OPEN_VIOLATIONS_SCHEMA, openViolations } from "./js/open-violations.js";

export function registerActions(actions) {
  actions.register({
    name: "open_violations",
    description: OPEN_VIOLATIONS_DESCRIPTION,
    effect: "read",
    inputSchema: OPEN_VIOLATIONS_SCHEMA,
    execute: async (args) => {
      const read = await openViolations(await ready, args);
      // For the page, which offers the visit under the assistant's answer (Board.offerPlans).
      globalThis.document?.dispatchEvent(new CustomEvent("violations-read", { detail: read }));
      return read;
    },
  });
  actions.register({
    name: "get_case",
    description: "Read what this page is on: the building whose violations it lists, for a question that names no address, and the repair being planned: today's New York date, the building, the chosen violation and its correct-by date, the owner's limit, the next step and its exact partner requests, each contractor's offer with the site's verdict, the tenant's answers, the picked visit and its receipt hash, the booking, and the partner sites' pages. whatEachSiteGot says of each other site, in a finished line, the exact text it was sent, what was not sent to it and what it answered: asked what was sent, what a site has or knows, or why it declined, give the lines asked about word for word, and add no other account or reason: what this page itself has of the violation no site was asked about. Changes nothing.",
    effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: async () => {
      await ready;
      return { buildingOnThePage: globalThis.document?.querySelector("#answer [data-building]")?.textContent ?? null, whatEachSiteGot: gotLines(repair, requests, priceLists), ...repair.view() };
    },
  });
  actions.register({
    name: "get_request",
    description: "Get the exact request for each partner in one step (1 sealed offers, 2 the tenant's door, 3 confirm), written by the site's code. Only for a message that names a step and gives no request. Send each one exactly as given. Changes nothing.",
    effect: "read",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["step"],
      properties: { step: { type: "integer", minimum: 1, maximum: 3, description: "The step: 1, 2 or 3." } },
    },
    execute: async ({ step }) => {
      await ready;
      return repair.requests(step);
    },
  });
  actions.register({
    name: "get_receipt",
    description: "Read the receipt of the picked visit: what was agreed and from what data, as canonical JSON, and its SHA-256 hash. The owner's limit is not on it. Changes nothing.",
    effect: "read",
    inputSchema: { type: "object", properties: {}, additionalProperties: false },
    execute: async () => {
      await ready;
      return repair.receipt ? { ok: true, sha256: repair.receipt.sha256, receipt: repair.receipt.receipt } : { ok: false, reason: "No visit has been picked yet." };
    },
  });
}

// The one read this site shares with other agent sites, through its action bridge: the open
// violations at an address. These are facts the public page shows to anyone, so every site
// may call it ("*"). It runs in a hidden frame on this site's origin, which has no page, and
// reads the same dated copy the page reads.
import { COPY_BASE } from "../js/site-config.js";
import { OPEN_VIOLATIONS_DESCRIPTION, OPEN_VIOLATIONS_SCHEMA, openCopy, openViolations } from "../js/open-violations.js";

const ROOT = new URL("../", import.meta.url);
let opened = null;

export function registerActions(actions) {
  actions.register({
    name: "open_violations",
    description: OPEN_VIOLATIONS_DESCRIPTION,
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: OPEN_VIOLATIONS_SCHEMA,
    execute: async (args) => {
      opened ??= openCopy(ROOT, COPY_BASE);
      return openViolations(await opened, args);
    },
  });
}

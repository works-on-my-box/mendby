// The one read this page shares with other agent sites: yes or no for proposed windows that a
// contractor has offered, as the signed lists the calling site brings show.
import { ANSWER_DESCRIPTION, ANSWER_SCHEMA, answerWindows } from "../js/door-times.js";

const CALLERS = {{callersJson}};

export function registerActions(actions) {
  actions.register({
    name: "answer_windows",
    description: ANSWER_DESCRIPTION,
    effect: "read",
    availability: "bridge",
    callerOrigins: CALLERS,
    inputSchema: ANSWER_SCHEMA,
    execute: answerWindows,
  });
}

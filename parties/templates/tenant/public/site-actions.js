// The same read for this page's own assistant. It has no contractor's list to bring, so to a question
// asked here the server gives its reason in place of an answer.
import { ANSWER_DESCRIPTION, ANSWER_SCHEMA, answerWindows } from "./js/door-times.js";

export function registerActions(actions) {
  actions.register({
    name: "answer_windows",
    description: ANSWER_DESCRIPTION,
    effect: "read",
    inputSchema: ANSWER_SCHEMA,
    execute: answerWindows,
  });
}

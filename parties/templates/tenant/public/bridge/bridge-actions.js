// What this page shares with other agent sites: yes or no for proposed windows that a contractor has offered, as the
// signed lists the calling site brings show. In the hidden frame that is one read, answered by the page's door times. In a
// window that the calling site opened the same answer goes by a note that is written there (note-window.js); the frame's
// list of actions does not name it, so no assistant can call it.
import { ANSWER_DESCRIPTION, ANSWER_SCHEMA, answerWindows } from "../js/door-times.js";
import { NoteWindow } from "./note-window.js";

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
  // globalThis: checks of this module read it outside a browser, too.
  if (!globalThis.opener || globalThis.top !== globalThis) return;
  actions.register(NoteWindow.definition(CALLERS));
  NoteWindow.open();
}

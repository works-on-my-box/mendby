// The window this page opens for a repair site: whoever stands in for the tenant writes when the door is open in their own words,
// says whether it was read right and how long a visit may take, and this page's server answers the site's times by that. The site
// that asked gets what it would get with no window, yes or no for each of its times, the longest visit that a yes is for and the
// signature, and by: "note" or "sample hours". The note, its rows and their signed reading stay in this window and in this site's
// own storage: nothing here hands them on.
//
// The window is there as soon as it opens, before the times are: the site's assistant may still be asking for them. The site may name them
// ahead in the window's address after the #, where no server sees them: by that the example note is written (js/example-for.js), and nothing
// is answered.
import { ANSWER_SCHEMA, answerWindows } from "../js/door-times.js";
import { DoorNote } from "../js/door-note.js";
import { wayBack } from "../js/way-back.js";
import { hoursLong, time } from "../js/when.js";

const STYLES_MS = 4000;

// What was answered, as the server signed it: a note that names an end can leave less than the length that was chosen. With no yes there is
// no visit for a length to be of.
const answeredWords = ({ answers, maxHours }) => `Answered: ${answers.map(({ answer }) => answer).join(", ")}.${answers.some(({ answer }) => answer === "yes") ? ` Visits of up to ${hoursLong(maxHours)}.` : ""}`;

export class NoteWindow {
  static definition(callers) {
    return {
      name: "answer_by_note",
      description: "The same answer as answer_windows, yes or no for each proposed visit window, by a note that the tenant writes and confirms in this page's own window. Changes nothing.",
      effect: "read",
      availability: "top-level",
      callerOrigins: callers,
      inputSchema: ANSWER_SCHEMA,
      execute: (asked, context) => NoteWindow.answer(asked, context?.callerOrigin),
    };
  }

  // Shows the window. Not for a hidden frame, where this page answers without one.
  static async open() {
    NoteWindow.asked = new Promise((resolve) => { NoteWindow.ask = resolve; });
    NoteWindow.answered = new Promise((resolve, reject) => { NoteWindow.done = { resolve, reject }; });
    NoteWindow.answered.catch(() => {}); // the site that asked is told; a window that nobody asked anything has no one to tell
    document.title = "Sample tenant page";
    await NoteWindow.dress();
    const band = Object.assign(document.createElement("div"), { className: "sample-band", textContent: "Sample tenant page in the {{product}} partner sandbox — not a real household." });
    const main = Object.assign(document.createElement("main"), { className: "note-window" });
    const heading = Object.assign(document.createElement("h1"), { tabIndex: -1, textContent: "Sample tenant page" });
    // Whoever is here was the owner a moment ago, on the site that asked, and answers for the tenant now.
    const you = Object.assign(document.createElement("p"), { className: "you", textContent: "In this run you answer for the tenant." });
    NoteWindow.line = Object.assign(document.createElement("p"), { className: "asked" });
    NoteWindow.root = Object.assign(document.createElement("div"), { className: "door-note" });
    main.append(heading, you, NoteWindow.line, NoteWindow.root);
    document.body.append(band, main);
    new DoorNote(NoteWindow.root, { onRight: ({ reading, longest }) => NoteWindow.send("note", { reading, longest }), onSample: () => NoteWindow.send("sample hours"), asked: location.hash });
    heading.focus();
    const { asked: { windows }, from } = await NoteWindow.asked;
    NoteWindow.line.textContent = `${from ? new URL(from).host : "A repair site"} asks if someone can open the door: ${windows.map((window) => time(window, { today: window })).join("; ")}.`;
  }

  static answer(asked, from) {
    NoteWindow.ask({ asked, from });
    return NoteWindow.answered;
  }

  // note: { reading, longest }, the note as this page's server has read and signed it and the hours of the longest visit, for the server alone.
  static async send(by, note = {}) {
    NoteWindow.say("Waiting for the repair site's times…");
    const { asked, from } = await NoteWindow.asked;
    try {
      const reply = await answerWindows({ ...asked, ...note });
      wayBack(NoteWindow.say(reply.ok ? answeredWords(reply) : reply.reason), from);
      NoteWindow.done.resolve({ ...reply, by });
    } catch (error) {
      wayBack(NoteWindow.say(error.message), from);
      NoteWindow.done.reject(error);
    }
  }

  static say(text) {
    const line = Object.assign(document.createElement("p"), { className: "done", role: "status", textContent: text });
    NoteWindow.root.replaceChildren(line);
    return line;
  }

  // The bridge page has neither a viewport nor this site's styles: as in the contractor's window, it is shown once they are in.
  static dress() {
    const viewport = Object.assign(document.createElement("meta"), { name: "viewport", content: "width=device-width, initial-scale=1" });
    const sheet = Object.assign(document.createElement("link"), { rel: "stylesheet", href: new URL("../styles.css", import.meta.url).href });
    const ready = new Promise((done) => {
      for (const end of ["load", "error"]) sheet.addEventListener(end, done);
      setTimeout(done, STYLES_MS);
    });
    document.head.append(viewport, sheet);
    return ready;
  }
}

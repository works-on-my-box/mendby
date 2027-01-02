// The tenant's note about their door, on this page and in the window it opens for a repair site
// (bridge/note-window.js): it is written here, this site's server has a small model read it, the page shows what each
// row was read from, and whoever wrote it says whether that is right. The note goes to this site's own server and
// nowhere else. Once it is confirmed it lies in this browser alone, for the rest of the day.
//
// How long a visit may take the model does not read: whoever answers here says it with a button, and there is no going
// on before that, with the page's own example note either: the yes that this page signs is for the length that was pressed. In the window that
// a repair site opens the example note is written for the times that it is about to ask about (example-for.js).
import { examplesFor } from "./example-for.js";
import { day, hoursLong } from "./when.js";

const API = new URL("../api/", import.meta.url);
const MAX_NOTE = {{maxNote}};
const LONGEST_VISIT = {{longestVisit}}; // hours: this page says yes to no longer visit
const EXAMPLES = {{notesJson}}; // [{ name, lang, note }], the first is the one the page opens with; how the model read it once is on the server
const KEPT = "door-note";
const NOTHING = "This note does not say when the door is open.";
const NO_MORE_TODAY = ["off", "used-up", "visitor-day"]; // states of lib/read-note.js

const node = (tag, props = {}, ...children) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
};
const newYorkDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

// The note that was confirmed in this browser today, { day, note, rows, reading, longest, example }, or null; example: it was one of the page's
// examples, and nobody's word. A browser that keeps nothing for a page has none, and the note is good for the window it was written in all the same.
const kept = {
  read() {
    try {
      const read = JSON.parse(localStorage.getItem(KEPT));
      if (read?.day === newYorkDay()) return read;
      localStorage.removeItem(KEPT);
    } catch {
      // nothing to be read
    }
    return null;
  },
  write(read) {
    try {
      localStorage.setItem(KEPT, JSON.stringify(read));
    } catch {
      // nothing is kept
    }
  },
};

async function readNote(note) {
  try {
    const response = await fetch(new URL("note", API), { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ note }) });
    return await response.json();
  } catch {
    return { ok: false, reason: "This page's server did not answer. Try again." };
  }
}

export class DoorNote {
  // root: where it is shown. onRight(read): the visitor said that the rows are right; read is { day, note, rows, reading, longest },
  // longest the hours of the longest visit they have chosen, not there when no row opens the door.
  // onSample(): the note could not be read, and the visitor takes the page's sample hours; without it that is not offered.
  // asked: the part of the window's address after the #, by which the examples are written for the times to come (example-for.js).
  constructor(root, { onRight, onSample = null, asked = "" }) {
    Object.assign(this, { root, onRight, onSample, examples: examplesFor(asked, EXAMPLES) });
    let read = kept.read();
    // An example that was confirmed for other times is nobody's word, and would not show what a note changes here.
    if (read && this.forTheseTimes() && (read.example || EXAMPLES.some(({ note }) => note === read.note)) && !this.forTheseTimes(read.note)) read = null;
    this.note = read?.note ?? this.examples[0].note;
    if (read) this.showRead(read);
    else this.showForm();
  }

  // Whether the examples are written for the times that this window is asked about; with a note, whether it is one of those.
  forTheseTimes(note = this.examples[0].note) {
    return this.examples !== EXAMPLES && this.examples.some((example) => example.note === note);
  }

  // The example that a note is, one of those here or of the page's own; undefined for any other.
  exampleOf(note) {
    return [...this.examples, ...EXAMPLES].find((example) => example.note === note);
  }

  // problem: why the note was not read, { state, reason } as the server gives it.
  showForm(problem = null) {
    const field = node("textarea", { id: "door-note", rows: 3, maxLength: MAX_NOTE, value: this.note, spellcheck: false });
    const tag = node("span", { className: "tag", textContent: "example note" });
    const samples = this.examples.map(({ name, lang, note }) => {
      const button = this.button(name, () => {
        field.value = note;
        look();
      });
      return Object.assign(button, { className: "sample", lang });
    });
    const look = () => {
      const example = this.exampleOf(field.value.trim());
      tag.hidden = !example;
      field.lang = example?.lang ?? "";
      samples.forEach((button, i) => button.setAttribute("aria-pressed", String(this.examples[i] === example)));
    };
    field.addEventListener("input", look);
    look();
    const send = node("button", { type: "submit", textContent: "Read my note" });
    const acts = [send];
    if (problem && this.onSample) {
      // The way on first: with a model that reads no more today, that is not to press the same button again.
      const sample = this.button("Answer by the sample hours", this.onSample);
      const over = NO_MORE_TODAY.includes(problem.state);
      acts[over ? "unshift" : "push"](sample);
      acts[1].className = "second";
    }
    const form = node("form", {},
      node("label", { htmlFor: field.id, textContent: "When is your door open? Write it your way, in any language." }),
      node("div", { className: "sheet" }, tag, field),
      node("div", { className: "samples" }, ...samples),
      ...(problem ? [node("p", { className: "problem", role: "alert", textContent: problem.reason })] : []),
      node("div", { className: "acts" }, ...acts),
      node("p", { className: "note", textContent: "Only this site's AI model reads your note. The owner gets yes or no for exact times, and how long a visit may take. The contractor that is booked gets the same, your no to the other times too." }),
      node("p", { className: "note", textContent: "This page is not told which time is picked: the owner has to tell you." }),
      node("p", { className: "note", textContent: "This sample page reads notes on its own trial model." }));
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      this.note = field.value.normalize("NFC").trim();
      if (!this.note) return field.focus();
      for (const el of form.querySelectorAll("button, textarea")) el.disabled = true;
      send.textContent = "Reading your note…";
      let answer = await readNote(this.note);
      // No use can be made of the example that is written for these times: the page's own first one is read in its place, once. The server
      // knows how the model has read that before, for when it does not answer.
      if (this.forTheseTimes(this.note) && !(answer.ok && answer.rows.some((row) => row.open))) {
        const own = await readNote(EXAMPLES[0].note);
        if (own.ok) [this.note, answer] = [EXAMPLES[0].note, own];
      }
      const { ok, state, reason, ...read } = answer;
      if (!ok) return this.showForm({ state, reason });
      this.showRead({ note: this.note, ...read, ...(this.exampleOf(this.note) ? { example: true } : {}) });
      this.root.querySelector("h2").focus();
    });
    this.root.replaceChildren(form);
    if (problem) acts[0].focus();
  }

  // read: { day, note, rows: [{ days, when, open, at }], reading, readOn?, longest? }; at is where the note says it.
  showRead(read) {
    const { note, rows, readOn } = read;
    const open = rows.some((row) => row.open);
    const right = () => {
      kept.write(read);
      this.onRight(read);
    };
    const change = () => {
      this.showForm();
      this.root.querySelector("textarea").focus();
    };
    const sheet = marked(note, rows);
    const unread = sheet.some((part) => typeof part === "string" && /[\p{L}\p{N}]/u.test(part));
    const goOn = this.button("That's right", right);
    const [lengths, ask] = open ? this.lengths(read, goOn) : [];
    this.root.replaceChildren(
      node("p", { className: "sheet" }, ...sheet),
      ...(rows.length && unread ? [node("p", { className: "note", textContent: "Only the marked words were read as times. The rest of your note is not part of the answer." })] : []),
      node("h2", { tabIndex: -1, textContent: rows.length ? "Read as:" : NOTHING }),
      ...(rows.length ? [node("ul", {}, ...rows.map(({ days, when, open: yes, at }) => node("li", { className: yes ? "open" : "shut" },
        node("b", { textContent: days }), " · ", node("span", { textContent: when }), " · ", node("i", { textContent: `“${note.slice(...at)}”` }))))] : []),
      ...(rows.length && !open ? [node("p", { className: "problem", textContent: NOTHING })] : []),
      ...(readOn ? [node("p", { className: "note", textContent: `The trial model is not reading now. This example note was read on ${day(readOn, { today: read.day })}.` })] : []),
      ...(open ? [lengths] : []),
      node("div", { className: "acts" }, ...(open ? [goOn, this.second("Change my note", change)]
        : [this.button("Change my note", change), this.second("Answer no to every time", right)])),
      ...(open ? [ask] : []));
  }

  // How long a visit may take, for a note that opens the door: a button for each length, and what is said while none is chosen, when
  // the button that goes on (goOn) is off. It comes last here, and the styles put it between the two: on a phone all of it is in sight, and
  // goOn stays where it is when a length is chosen. The choice is kept in read.
  lengths(read, goOn) {
    const ask = node("p", { id: "choose-length", className: "choose", textContent: "Choose how long a visit may take." });
    const buttons = Array.from({ length: LONGEST_VISIT }, (_, i) => {
      const button = this.button("Up to ", () => {
        read.longest = i + 1;
        look();
      });
      button.append(node("span", { textContent: hoursLong(i + 1) }));
      return Object.assign(button, { className: "sample" });
    });
    const look = () => {
      const chosen = buttons[read.longest - 1];
      for (const button of buttons) button.setAttribute("aria-pressed", String(button === chosen));
      goOn.disabled = !chosen;
      ask.hidden = Boolean(chosen);
      if (chosen) goOn.removeAttribute("aria-describedby");
      else goOn.setAttribute("aria-describedby", ask.id);
    };
    look();
    return [node("fieldset", {}, node("legend", { textContent: "How long may a visit take?" }), node("div", { className: "samples" }, ...buttons)), ask];
  }

  button(text, press) {
    const button = node("button", { type: "button", textContent: text });
    button.addEventListener("click", () => press());
    return button;
  }

  second(text, press) {
    return Object.assign(this.button(text, press), { className: "second" });
  }
}

// The note with the places of its rows marked; places that touch or cover each other are one mark.
function marked(note, rows) {
  const parts = [];
  let done = 0;
  for (const [start, end] of rows.map((row) => row.at).sort((a, b) => a[0] - b[0])) {
    const from = Math.max(start, done);
    if (end <= from) continue;
    parts.push(note.slice(done, from), node("mark", { textContent: note.slice(from, end) }));
    done = end;
  }
  return [...parts, note.slice(done)];
}

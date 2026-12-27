// The tenant's note about their door, on this page and in the window it opens for a repair site
// (bridge/note-window.js): it is written here, this site's server has a small model read it, the page shows what each
// row was read from, and whoever wrote it says whether that is right. The note goes to this site's own server and
// nowhere else. Once it is confirmed it lies in this browser alone, for the rest of the day.
import { day } from "./when.js";

const API = new URL("../api/", import.meta.url);
const MAX_NOTE = {{maxNote}};
const EXAMPLES = {{notesJson}}; // [{ name, lang, note }], the first is the one the page opens with
const KEPT = "door-note";
const NOTHING = "This note does not say when the door is open.";
const NO_MORE_TODAY = ["off", "used-up", "visitor-day"]; // states of lib/read-note.js

const node = (tag, props = {}, ...children) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
};
const newYorkDay = () => new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());

// The note that was confirmed in this browser today, { day, note, rows, reading }, or null. A browser that keeps nothing for a page
// has none, and the note is good for the window it was written in all the same.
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
  // root: where it is shown. onRight(read): the visitor said that the rows are right; read is { day, note, rows, reading }.
  // onSample(): the note could not be read, and the visitor takes the page's sample hours; without it that is not offered.
  constructor(root, { onRight, onSample = null }) {
    Object.assign(this, { root, onRight, onSample });
    const read = kept.read();
    this.note = read?.note ?? EXAMPLES[0].note;
    if (read) this.showRead(read);
    else this.showForm();
  }

  // problem: why the note was not read, { state, reason } as the server gives it.
  showForm(problem = null) {
    const field = node("textarea", { id: "door-note", rows: 3, maxLength: MAX_NOTE, value: this.note, spellcheck: false });
    const tag = node("span", { className: "tag", textContent: "example note" });
    const samples = EXAMPLES.map(({ name, lang, note }) => {
      const button = this.button(name, () => {
        field.value = note;
        look();
      });
      return Object.assign(button, { className: "sample", lang });
    });
    const look = () => {
      const example = EXAMPLES.findIndex(({ note }) => note === field.value.trim());
      tag.hidden = example < 0;
      field.lang = EXAMPLES[example]?.lang ?? "";
      samples.forEach((button, i) => button.setAttribute("aria-pressed", String(i === example)));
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
      node("p", { className: "note", textContent: "Your note stays on this site. It goes to the AI model this site runs on, and to nobody else. The owner and the contractors get only yes or no for exact times." }),
      node("p", { className: "note", textContent: "This sample page reads notes on its own trial model." }));
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      this.note = field.value.normalize("NFC").trim();
      if (!this.note) return field.focus();
      for (const el of form.querySelectorAll("button, textarea")) el.disabled = true;
      send.textContent = "Reading your note…";
      const { ok, state, reason, ...read } = await readNote(this.note);
      if (!ok) return this.showForm({ state, reason });
      this.showRead({ note: this.note, ...read });
      this.root.querySelector("h2").focus();
    });
    this.root.replaceChildren(form);
    if (problem) acts[0].focus();
  }

  // read: { day, note, rows: [{ days, when, open, at }], reading, readOn? }; at is where the note says it.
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
    this.root.replaceChildren(
      node("p", { className: "sheet" }, ...marked(note, rows)),
      node("h2", { tabIndex: -1, textContent: rows.length ? "Read as:" : NOTHING }),
      ...(rows.length ? [node("ul", {}, ...rows.map(({ days, when, open: yes, at }) => node("li", { className: yes ? "open" : "shut" },
        node("b", { textContent: days }), " · ", node("span", { textContent: when }), " · ", node("i", { textContent: `“${note.slice(...at)}”` }))))] : []),
      ...(rows.length && !open ? [node("p", { className: "problem", textContent: NOTHING })] : []),
      ...(readOn ? [node("p", { className: "note", textContent: `The trial model is not reading now. This example note was read on ${day(readOn, { today: read.day })}.` })] : []),
      node("div", { className: "acts" }, ...(open ? [this.button("That's right", right), this.second("Change my note", change)]
        : [this.button("Change my note", change), this.second("Answer no to every time", right)])));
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

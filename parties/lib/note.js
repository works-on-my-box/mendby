// A tenant's note, "After 4 on weekdays, never on Friday", as a timetable. A model reads the note
// (read-note.js) and writes rows; everything after that is code, and all of it is here:
//
// - rowsOf() takes a row of the model only when it has days, a time and open or shut in the few words
//   below, and a quote that is in the note, letter by letter. Any other row is dropped, as if the note
//   did not say it.
// - openAt() answers for one exact time by the rows. What they do not say is no.
// - The page's server signs the rows (readingStatement), so that later that day it answers by rows it has read
//   itself, and by no others. It keeps nothing: the signed rows, with no word of the note in them, stay in
//   the browser of whoever wrote it, next to the note.
//
// A row: { days: ["Mon", "2026-12-31", ...], when: "after 16:00", open: true, at: [start, end] }. at is
// where the quote is in the note. when is one of: any, morning, afternoon, evening, after HH:MM,
// before HH:MM, at HH:MM, HH:MM-HH:MM.

import { addDays, DAY_NAMES, dayName } from "./dates.js";
import { hasOnly, MAX_STATEMENT, publicKey, readFrom } from "./sign.js";
import { day as dayWords } from "./when.js";

export const MAX_NOTE = 400; // characters
const MAX_ROWS = 14;
const WEEK = [...DAY_NAMES.slice(1), DAY_NAMES[0]]; // Mon to Sun
const FORMAT = "door-note/1";
const HOUR = 60;
const MIDNIGHT = 24 * HOUR;

// The parts of a day, in minutes from midnight.
export const PARTS = { morning: [6 * HOUR, 12 * HOUR], afternoon: [12 * HOUR, 17 * HOUR], evening: [17 * HOUR, 22 * HOUR] };

// The note as everything here counts its letters: one way of writing each, no space at the ends.
// Null for a text that is no note, or too long to be one.
export function tidyNote(text) {
  const note = typeof text === "string" ? text.normalize("NFC").trim() : "";
  return note && note.length <= MAX_NOTE ? note : null;
}

// ---- from the model's answer to rows ----

// answer: the model's text, { "rows": [{ quote, days, when, open }] }. dates: the days that a row can name by their
// date. Null when the answer is no such text; when it is, the rows that can be taken, in the order of the note.
export function rowsOf(note, answer, dates) {
  const text = String(answer ?? "");
  let said;
  try {
    said = JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
  } catch {
    return null;
  }
  if (!Array.isArray(said?.rows)) return null;
  const known = [...WEEK, ...dates];
  const rows = said.rows.slice(0, MAX_ROWS).flatMap((row) => {
    const at = placeOf(row?.quote, note);
    const when = whenOf(row?.when);
    const days = Array.isArray(row?.days) ? known.filter((day) => row.days.includes(day)) : [];
    return at && when && days.length && typeof row.open === "boolean" ? [{ days, when, open: row.open, at }] : [];
  });
  return settled(rows).map((row, _, all) => ({ ...row, at: ownWords(row, all, note) })).sort((a, b) => a.at[0] - b.at[0]);
}

// A quote that has another row's whole quote at its end or its start is shown without it: "after 4 on weekdays, never on
// Friday" is "after 4 on weekdays" when "never on Friday" is a row too.
function ownWords({ at: [start, end] }, rows, note) {
  const inside = rows.map((row) => row.at).filter(([from, to]) => from >= start && to <= end && to - from < end - start);
  const last = Math.min(end, ...inside.filter(([, to]) => to === end).map(([from]) => from));
  const first = Math.max(start, ...inside.filter(([from]) => from === start).map(([, to]) => to));
  const own = first < last ? /[\p{L}\p{N}](?:.*[\p{L}\p{N}])?/su.exec(note.slice(first, last)) : null;
  return own && last - first < end - start ? [first + own.index, first + own.index + own[0].length] : [start, end];
}

// Rows that say open and shut of the same days and hours contradict each other: the note says neither. A day that is
// shut for the whole of it is no day of a row that says it is open: "after 4 on weekdays, never on Friday" is
// open from Monday to Thursday. Rows that say the same with other words of the note are one. When two open rows name one day and
// the hours of one are all in the other's, the note says something of that day besides the general word: "any day, on Thursdays
// from 1" is open on Thursday from 1. The row that names fewer days counts there, and of as many days the one with fewer hours.
function settled(rows) {
  const same = (a, b) => a.days.join() === b.days.join() && a.when === b.when;
  const kept = rows.filter((row, i) => !rows.some((other) => same(row, other) && other.open !== row.open)
    && !rows.slice(0, i).some((other) => same(row, other)));
  const shut = new Set(kept.filter((row) => !row.open && row.when === "any").flatMap((row) => row.days));
  const open = kept.filter((row) => row.open);
  const inside = (a, b) => hoursOf(a.when).from >= hoursOf(b.when).from && hoursOf(a.when).to <= hoursOf(b.when).to;
  const closer = (a, b) => a.days.length - b.days.length || (inside(a, b) ? -1 : 1);
  const saidCloser = (row, day) => open.some((other) => other !== row && other.days.includes(day) && (inside(other, row) || inside(row, other)) && closer(other, row) < 0);
  return kept.flatMap((row) => {
    const days = row.open ? row.days.filter((day) => !shut.has(day) && !saidCloser(row, day)) : row.days;
    return days.length ? [{ ...row, days }] : [];
  });
}

// Where the quote is in the note, [start, end], or null. The model may have changed the case, the kind of quotes and
// dashes and the spaces: the place is still found, and what the page shows is the note's own letters there.
function placeOf(quote, note) {
  if (typeof quote !== "string") return null;
  const [, sought] = plain(quote.normalize("NFC").replace(/^[\s\p{P}]+|[\s\p{P}]+$/gu, ""));
  if (!/[\p{L}\p{N}]/u.test(sought)) return null;
  const [places, letters] = plain(note);
  const found = letters.indexOf(sought);
  return found < 0 ? null : [places[found], places[found + sought.length]];
}

// A text in small letters with one kind of quotes, dashes and spaces, and for each unit of it where that comes from.
function plain(text) {
  const places = [];
  let letters = "";
  let at = 0;
  for (const letter of text) {
    const small = /\s/u.test(letter) ? " " : /[‘’ʼ`]/u.test(letter) ? "'" : /[“”«»„]/u.test(letter) ? '"' : /[‐-―−]/u.test(letter) ? "-"
      : /[，、]/u.test(letter) ? "," : letter === "：" ? ":" : letter.toLowerCase();
    if (small !== " " || !letters.endsWith(" ")) {
      letters += small;
      for (let i = 0; i < small.length; i += 1) places.push(at);
    }
    at += letter.length;
  }
  places.push(at);
  return [places, letters];
}

// The hours of a row in the one way they are written here, or null. Nobody comes to repair before six in the morning: an hour
// from 1:00 to 5:59 is the one of the afternoon, whatever the model made of "after 2".
function whenOf(text) {
  const when = typeof text === "string" ? text.trim().replace(/\b0([1-5])(?=:\d\d)/g, (_, h) => String(Number(h) + 12)) : "";
  if (when === "any" || Object.hasOwn(PARTS, when)) return when;
  const [, word, from, to] = /^(?:(after|before|at) )?(\d\d:\d\d)(?:-(\d\d:\d\d))?$/.exec(when) ?? [];
  if (!from || Boolean(word) === Boolean(to)) return null;
  const [start, end] = [minutes(from), to ? minutes(to) : null];
  if (start === null || start === MIDNIGHT || (to && (end === null || end <= start)) || (word === "before" && !start)) return null;
  // From midnight, or to it: the same hours by their other name.
  if (word === "after" && !start) return "any";
  if (to && !start) return whenOf(`before ${to}`) ?? "any";
  return to && end >= MIDNIGHT - 1 ? `after ${from}` : when;
}

const minutes = (clock) => {
  const [h, m] = clock.split(":").map(Number);
  return m < 60 && h * HOUR + m <= MIDNIGHT ? h * HOUR + m : null;
};

// ---- the answer for a time ----

// What a row's hours are, in minutes: from, to, and whether the end is one that the note names, "until noon", which a
// visit may not go past. "In the morning" and "after 4" say when the door opens, and not when it shuts.
function hoursOf(when) {
  if (when === "any") return { from: 0, to: MIDNIGHT, named: false };
  if (PARTS[when]) return { from: PARTS[when][0], to: PARTS[when][1], named: false };
  const clocks = when.match(/\d\d:\d\d/g).map(minutes);
  if (when.startsWith("after")) return { from: clocks[0], to: MIDNIGHT, named: false };
  if (when.startsWith("at")) return { from: clocks[0], to: clocks[0] + 1, named: false };
  return when.startsWith("before") ? { from: 0, to: clocks[0], named: true } : { from: clocks[0], to: clocks[1], named: true };
}

// The longest visit, in whole hours up to longest, that can start at this time by the rows; 0 when nobody opens the door.
// What the note says of a date goes before what it says of a weekday, and shut goes before open.
export function openAt(rows, window, longest) {
  const [date, clock] = window.split("T");
  const start = minutes(clock);
  const of = (day) => rows.filter((row) => row.days.includes(day)).map((row) => ({ ...hoursOf(row.when), open: row.open }));
  const [dated, weekly] = [of(date), of(dayName(date))];
  const open = dated.some((row) => row.open) ? dated : weekly;
  const shut = [...dated, ...(open === dated ? [] : weekly)].filter((row) => !row.open);
  // The hours from the start to where the door shuts for this row, by the row itself and by the ones that say it is shut.
  const until = (row) => Math.min(longest, ...[...(row.named ? [row.to] : []), ...shut.filter((no) => no.to > start).map((no) => Math.max(no.from, start))]
    .map((end) => Math.floor((end - start) / HOUR)));
  return Math.max(0, ...open.filter((row) => row.open && row.from <= start && start < row.to).map(until));
}

// Yes or no for each time, and the longest visit that every yes is for: one number goes with all of them (answer-line.js).
export function answersOf(rows, windows, longest) {
  const hours = windows.map((window) => openAt(rows, window, longest));
  return { answers: windows.map((window, i) => ({ window, answer: hours[i] ? "yes" : "no" })), maxHours: Math.min(longest, ...hours.filter(Boolean)) };
}

// ---- the rows in words ----

// { days: "Mon–Thu", when: "after 4 PM" }, for whoever wrote the note to say whether it was read right.
export function rowWords({ days, when, open }, today) {
  return { days: daysWords(days, today), when: open ? OPEN_WORDS[when] ?? clockWords(when) : when === "any" ? "never" : SHUT_WORDS[when] ?? `not ${clockWords(when)}` };
}
const OPEN_WORDS = { any: "any time" };
const SHUT_WORDS = { morning: "not in the morning", afternoon: "not in the afternoon", evening: "not in the evening" };

// "4 PM", with a no-break space, as when.js writes a time.
const hourWords = (clock) => {
  const [h, m] = clock.split(":").map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h % 24 < 12 ? "AM" : "PM"}`;
};
const clockWords = (when) => (when.includes("-") ? when.split("-").map(hourWords).join(" to ") : when.replace(/\d\d:\d\d/, hourWords));

// "Every day", "Mon–Thu", "Tue, Sat", "Thu Dec 31": days next to each other, three or more, as one span.
function daysWords(days, today) {
  const week = WEEK.filter((day) => days.includes(day));
  const spans = [];
  for (const day of week) {
    const last = spans.at(-1);
    if (last && WEEK.indexOf(day) === WEEK.indexOf(last.at(-1)) + 1) last.push(day);
    else spans.push([day]);
  }
  const named = week.length === 7 ? ["Every day"] : spans.flatMap((span) => (span.length > 2 ? [`${span[0]}–${span.at(-1)}`] : span));
  return [...named, ...datesWords(days.filter((day) => !WEEK.includes(day)), today)].join(", ");
}

function datesWords(dates, today) {
  const words = (date) => `${dayName(date)} ${dayWords(date, { today })}`;
  const spans = [];
  for (const date of dates) {
    if (spans.length && addDays(spans.at(-1).at(-1), 1) === date) spans.at(-1).push(date);
    else spans.push([date]);
  }
  return spans.flatMap((span) => (span.length > 2 ? [`${words(span[0])} – ${words(span.at(-1))}`] : span.map(words)));
}

// ---- the rows, signed ----

// What the page's server signs when it has read a note: the rows alone. The format is none of a receipt's and none of a
// contractor's list, so that no one takes this for an answer.
export function readingStatement(party, rows, today) {
  return { format: FORMAT, party: party.id, day: today, rows: rows.map(({ days, when, open }) => `${days.join()} ${when} ${open ? "open" : "shut"}`) };
}

// Whether the statement is short enough to come back (sign.js).
export const fitsStatement = (statement) => JSON.stringify(statement).length <= MAX_STATEMENT;

// The rows of a reading that this page's server signed today, or null for anything else.
export async function rowsRead(signed, party, key, today) {
  const said = key && await readFrom(signed, { [party.id]: [publicKey(key)] });
  if (!hasOnly(said, ["day", "format", "party", "rows"]) || said.format !== FORMAT || said.day !== today) return null;
  return said.rows.map((row) => {
    const [, days, when, open] = /^(\S+) (.+) (open|shut)$/.exec(row);
    return { days: days.split(","), when, open: open === "open" };
  });
}

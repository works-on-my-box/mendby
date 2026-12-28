// A tenant's side of a deal: "yes" or "no" for exact visit windows, worked out from the
// tenant's private door times. The server never gives the door times as a list, and it does not
// answer just anyone: a caller brings the lists of offered times that contractors signed today
// (offered-times.js) and gets an answer only for times in them, at most MAX_WINDOWS at a time and
// only from today to HORIZON_DAYS ahead. No refusal says anything about the door: the door times
// are looked at only once every window has passed. Nothing here counts requests, so whoever gets an
// offer from a contractor can learn the answer for its times.
//
// It is not told how long a visit takes: with the answers it says the longest visit its yes is for,
// and whoever books compares.
//
// door: the private door times ({ hours: { Mon: ["13:00"], ... }, away: ["YYYY-MM-DD", ...] }), and
// longestVisitHours, that longest visit.
// known: the public keys of the contractors this page knows, { "<id>": [key, ...] }: the build writes
// them into known-parties.json, so the page asks no contractor's site for them.
// today: "YYYY-MM-DD" in New York. key: the page's private signing key (private/key.json); with it
// an answer comes signed.
//
// Whoever writes a note on this page about their door gets it read into rows that this server signs
// (read-note.js). A request that brings such a reading of today is answered by its rows and not by the door times.
// Only the page's own window sends one: the action that other sites call takes the windows and the lists alone.
//
// Next to a reading the window sends longest, the hours of the longest visit that whoever wrote the note has chosen. It needs no
// signature: it can only make the yes one for shorter visits than the page's own longest visit, never for longer ones.

import { answerStatement, formatAnswerLine } from "./answer-line.js";
import { addDays, dayName, isWindow } from "./dates.js";
import { answersOf, rowsRead } from "./note.js";
import { MAX_LISTS, readTimes } from "./offered-times.js";
import { signStatement } from "./sign.js";

export const MAX_WINDOWS = 8;
export const HORIZON_DAYS = 14;

// What the site's function answers: yes or no for each window and maxHours, the hours of the longest
// visit a yes is for, and the same as one line with a checksum, which the site that asked reads and
// checks (answer-line.js), and the page's signature.
// input: { windows: ["YYYY-MM-DDTHH:MM", ...], offered: [{ statement, sig }, ...], reading: { statement, sig } or not there,
//   longest: a whole number of hours; any other, one past the page's own longest visit and one with no reading count as not there }.
export async function answerWithLine(input, party, door, known, today, key = null) {
  const reason = windowsProblem(input?.windows, today) ?? await offeredProblem(input, known, today);
  if (reason) return { ok: false, reason };
  const rows = input.reading === undefined ? null : await rowsRead(input.reading, party, key, today);
  // A reading that is not this server's own of today is not answered by the door times instead: the visitor said something else.
  if (input.reading !== undefined && !rows) return { ok: false, reason: "This page has not read that note today. Read the note again." };
  const said = rows ? answersOf(rows, input.windows, lengthOf(input.longest, door.longestVisitHours))
    : { answers: input.windows.map((window) => ({ window, answer: opens(door, window) ? "yes" : "no" })), maxHours: door.longestVisitHours };
  const reply = { ok: true, ...said, line: await formatAnswerLine(party.id, said) };
  return key ? { ...reply, signed: await signStatement(answerStatement(party, said, today), key) } : reply;
}

// The hours of the longest visit that an answer by a note is for: the ones chosen next to it, up to the page's own.
const lengthOf = (chosen, most) => (Number.isInteger(chosen) && chosen >= 1 && chosen <= most ? chosen : most);

function windowsProblem(windows, today) {
  if (!Array.isArray(windows) || !windows.length) return `Send a list of 1 to ${MAX_WINDOWS} windows, YYYY-MM-DDTHH:MM.`;
  if (windows.length > MAX_WINDOWS) return `At most ${MAX_WINDOWS} windows per request; this one has ${windows.length}.`;
  const bad = windows.find((w) => !isWindow(w));
  if (bad !== undefined) return `${JSON.stringify(bad)} is not one exact window, YYYY-MM-DDTHH:MM.`;
  const last = addDays(today, HORIZON_DAYS);
  const outside = windows.find((w) => w.slice(0, 10) < today || w.slice(0, 10) > last);
  return outside ? `Only windows from ${today} to ${last} are answered; ${outside} is not.` : null;
}

// Only times that a contractor this page knows has offered today. A list of another day opens nothing,
// so that a caller learns the answer for the times of one day's offers in a day, and no more. Whoever
// asks every day still learns the usual hours in time: the answers of the days add up.
async function offeredProblem({ windows, offered }, known, today) {
  const given = Array.isArray(offered) && offered.length <= MAX_LISTS ? offered : [];
  const lists = (await Promise.all(given.map((signed) => readTimes(signed, known)))).filter(Boolean);
  if (!lists.length) return "This page answers a repair site that brings a contractor's signed list of offered times. It gives no answer to other requests.";
  const todays = lists.filter((list) => list.day === today);
  const other = windows.find((w) => !todays.some((list) => list.windows.includes(w)));
  if (!other) return null;
  // Offered on another day: what helps is a new offer.
  if (lists.some((list) => list.windows.includes(other))) return "This page answers only for offers made today. Ask the contractors again.";
  return `Only times that a contractor has offered are answered; ${other} is not one of them.`;
}

function opens(door, window) {
  const [day, time] = window.split("T");
  return !door.away.includes(day) && (door.hours[dayName(day)] ?? []).includes(time);
}

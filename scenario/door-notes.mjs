// How often does the tenant's page answer rightly by a note? 20 schedules, each written as a note in six languages, and five
// visit times for each note: 600 answers, by the page's own code and model, and by plain English words next to it.
//
//   node scenario/door-notes.mjs                                    plain words, and the recorded answers of the page if there are any
//   OPENROUTER_API_KEY=... node scenario/door-notes.mjs             the page too, asked now: 120 model calls, about $0.02
//       [--out dist/door-notes] [--model-key-env NAME] [--model-upstream URL] [--parallel 6] [--max-usd 0.05]
//   [--data data/door-notes]                                        another folder with the same files
//
//   node scenario/door-notes.mjs --draw                             draws the five times of each schedule; when they are there, checks them
//   node scenario/door-notes.mjs --writing                          writes the two files that the notes are written from
//   node scenario/door-notes.mjs --join NOTES NOTES                 joins the notes of both into notes.json
//   node scenario/door-notes.mjs --key                              works out the key from the schedules, once there are notes
//
// The order of the work is in data/door-notes/rules.md: the schedules and the rules, the notes, the key, a run. With no notes and
// no key nothing is run, plain words neither. The key belongs to the schedules and the notes as they were: when a file has
// changed, nothing is run.
//
// A note goes the way it goes on the page: lib/read-note.js calls the model and signs what it read, and lib/tenant.js answers the
// times by that. Two things are not as in a browser: nobody says "That's right", so a wrong reading is never put right, and
// the day is the one in schedules.json. The key's rules are written here once more and share no code with the page.
//
// Every note is asked about once. When the provider refuses or its answer breaks off, that is no reading: the note is asked about
// again, and after a few times left open. What came is kept in <out>/raw/, so the same command goes on where a run has stopped.
//
// Exit code: 0 done, 1 other times or other files than the ones there, 2 not started, 3 stopped before every note had its answer.
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { addDays, dayName } from "../parties/lib/dates.js";
import { MAX_NOTE } from "../parties/lib/note.js";
import { askModel, instructions, readNote } from "../parties/lib/read-note.js";
import { publicKey, signStatement } from "../parties/lib/sign.js";
import { answerWithLine } from "../parties/lib/tenant.js";
import { MODEL, UPSTREAM } from "../site/lib/site-model.js";
import { drawn } from "./readings.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const LANGS = { en: "English", es: "Spanish", zh: "Chinese", ru: "Russian", bn: "Bengali", ht: "Haitian Creole" };
export const MARK = { right: 570, falseYes: 6 };
const WRITING = [["en", "es", "zh"], ["ru", "bn", "ht"]]; // which languages each of the two files is for
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const DAY_NAMES = { Mon: "Monday", Tue: "Tuesday", Wed: "Wednesday", Thu: "Thursday", Fri: "Friday", Sat: "Saturday", Sun: "Sunday" };
const PARTS = { morning: [6, 12], afternoon: [12, 17], evening: [17, 22] };
const HOURS = [9, 10, 11, 12, 13, 14, 15, 16, 17];
const AHEAD = 14;
const TRIES = 4;
const sha256 = (text) => createHash("sha256").update(text).digest("hex");

class NotStarted extends Error {}

// ---- the schedules and the right answers ----

// "Mon,Tue after 15:00 open" -> { days, from, to, part, open }, in whole hours.
export function readRow(text) {
  const [, days, hours, open] = /^(\S+) (.+) (open|shut)$/.exec(text) ?? [];
  const [, word, one, two] = /^(?:(after|before) )?(\d\d):00(?:-(\d\d):00)?$/.exec(hours ?? "") ?? [];
  const span = hours === "any" ? [0, 24] : PARTS[hours] ?? (word === "after" && !two ? [Number(one), 24] : word === "before" && !two ? [0, Number(one)] : !word && two ? [Number(one), Number(two)] : null);
  if (!days || !span || days.split(",").some((day) => !DAYS.includes(day) && !/^\d{4}-\d{2}-\d{2}$/.test(day))) throw new Error(`Not a row of a schedule: ${text}`);
  return { days: days.split(","), hours, from: span[0], to: span[1], part: hours in PARTS, open: open === "open" };
}

// The rules of data/door-notes/rules.md, "The right answer for a time".
export function rightAnswer(rows, window) {
  const [date, hour] = [window.slice(0, 10), Number(window.slice(11, 13))];
  const says = (day, open) => rows.filter((row) => row.open === open && row.days.includes(day));
  const has = (row) => row.from <= hour && hour < row.to;
  if (says(date, false).some(has)) return "no";
  if (says(date, true).length) return says(date, true).some(has) ? "yes" : "no";
  const day = dayName(date);
  return !says(day, false).some(has) && says(day, true).some(has) ? "yes" : "no";
}

// The five times of a schedule, in the order of the calendar.
export function drawTimes(rows, day, seed, odd) {
  const asked = rows.some((row) => row.part) ? HOURS.filter((hour) => hour !== 12 && hour !== 17) : HOURS;
  const all = Array.from({ length: AHEAD }, (_, i) => asked.map((hour) => `${addDays(day, i + 1)}T${String(hour).padStart(2, "0")}:00`)).flat();
  const yes = all.filter((window) => rightAnswer(rows, window) === "yes");
  const openDays = new Set(yes.map((window) => window.slice(0, 10)));
  const no = all.filter((window) => !yes.includes(window));
  const pools = [no.filter((window) => openDays.has(window.slice(0, 10))), no.filter((window) => !openDays.has(window.slice(0, 10)))].map((pool, i) => drawn(pool, Math.min(3, pool.length), seed + 1 + i));
  const wrong = [];
  for (let i = 0; wrong.length < (odd ? 2 : 3); i += 1) wrong.push((pools[i % 2].length ? pools[i % 2] : pools[(i + 1) % 2]).shift());
  return [...drawn(yes, odd ? 3 : 2, seed), ...wrong].sort();
}
const withTimes = ({ day, seed, schedules }) => ({ day, seed, schedules: schedules.map(({ id, rows }, i) => ({ id, rows, times: drawTimes(rows.map(readRow), day, seed + 10 * i, i % 2 === 0) })) });

// One schedule on a line.
const asText = ({ day, seed, schedules }) => `{\n  "day": "${day}",\n  "seed": ${seed},\n  "schedules": [\n${schedules.map((s) => `    ${JSON.stringify(s)}`).join(",\n")}\n  ]\n}\n`;

export const keyOf = (schedules) => Object.fromEntries(schedules.map(({ id, rows, times }) => [id, Object.fromEntries(times.map((window) => [window, rightAnswer(rows.map(readRow), window)]))]));

// ---- the files that the notes are written from ----

const hourWords = (hour) => (hour === 12 ? "noon" : `${hour % 12 || 12} ${hour < 12 ? "AM" : "PM"}`);
const dateWords = (date) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric" });
function rowInWords(text) {
  const { days, hours, from, to, part, open } = readRow(text);
  const named = days.length === 7 ? "Every day" : days.map((day) => DAY_NAMES[day] ?? dateWords(day)).join(DAY_NAMES[days[0]] ? ", " : "; ");
  const when = hours === "any" ? "all day" : part ? `in the ${hours}` : to === 24 ? `from ${hourWords(from)} on` : from === 0 ? `until ${hourWords(to)}` : `from ${hourWords(from)} to ${hourWords(to)}`;
  return `${named}: ${open ? "open" : "shut"} ${when}`;
}

export function writingFile(langs, { day, schedules }) {
  const names = langs.map((lang) => LANGS[lang]);
  return `# Notes to write: ${names.join(", ")}

Below are ${schedules.length} schedules: when somebody can open an apartment door for a repair visit. Each one becomes a note in ${names.slice(0, -1).join(", ")} and ${names.at(-1)}, ${schedules.length * langs.length} notes in all. This file is all that they are written from.

- **A note is what a tenant would leave for a repairman,** in the way people write such things in that language: short or chatty, plain or with a reason, a child's nap, a night shift. The notes should not sound alike.
- **It says all of its schedule.** Somebody who reads the note alone could write the schedule down again.
- **It says nothing against it and nothing more about the door.** A day that the schedule does not name is not named, unless as "no other day".
- **It does not copy the schedule's form.** No lists, no 24-hour times where people do not use them. Days can come in any order, and "weekdays", "the weekend" or "any day but Sunday" are welcome.
- **It is written on ${dateWords(day)}.** A date can be called what it is called on that day: tomorrow, this Saturday, the 5th. A day of the week in a schedule holds every week, so its note does not say "this" or "next".
- **Parts of the day:** the morning is until noon, the afternoon is from noon to 5 PM, the evening is from 5 PM on. "From 3 PM on" has no end. Shut means that nobody should come.
- **Each language is written anew** from the schedule and is no translation of another note.
- **Up to ${MAX_NOTE} characters,** with no name, address or phone number in it.

The notes go into one JSON file, a row for each schedule and language:

\`\`\`json
{ "notes": [{ "schedule": "${schedules[0].id}", "lang": "${langs[0]}", "note": "..." }] }
\`\`\`

${schedules.map(({ id, rows }) => `**${id}**\n\n${rows.map((row) => `- ${rowInWords(row)}`).join("\n")}`).join("\n\n")}
`;
}

// ---- the notes ----

// The notes of the two files as one list, in the order of the schedules, or what is wrong with them.
export function joinNotes(files, schedules, schedulesText) {
  const wrong = [];
  const byId = new Map();
  for (const { schedule, lang, note } of files.flatMap((file) => file.notes ?? [])) {
    const id = `${schedule}-${lang}`;
    if (!schedules.some((s) => s.id === schedule) || !Object.hasOwn(LANGS, lang)) wrong.push(`${id} is no note of this test`);
    else if (byId.has(id)) wrong.push(`${id} is there twice`);
    else if (typeof note !== "string" || !note.trim() || note.trim().length > MAX_NOTE) wrong.push(`${id} has no text of 1 to ${MAX_NOTE} characters`);
    byId.set(id, { id, schedule, lang, note: String(note ?? "").trim() });
  }
  const ids = schedules.flatMap(({ id }) => Object.keys(LANGS).map((lang) => `${id}-${lang}`));
  wrong.push(...ids.filter((id) => !byId.has(id)).map((id) => `${id} is missing`));
  const texts = [...byId.values()].map(({ note }) => note);
  if (new Set(texts).size < texts.length) wrong.push("two notes have the same text");
  if (wrong.length) throw new NotStarted(`Not the notes of this test: ${wrong.join("; ")}`);
  return `{\n  "schedulesSha256": "${sha256(schedulesText)}",\n  "notes": [\n${ids.map((id) => `    ${JSON.stringify(byId.get(id))}`).join(",\n")}\n  ]\n}\n`;
}

// ---- plain words ----

// A note read by the English names of days, hours and parts of the day, clause by clause.
export function byPlainWords(note) {
  const rows = [];
  let last = DAYS;
  for (const clause of note.toLowerCase().split(/[.;,!?\n]| but | except | and then /)) {
    const named = DAYS.filter((day) => new RegExp(`\\b${day.toLowerCase()}(?:s|days?|sdays?|nesdays?|rsdays?|urdays?)?\\b`).test(clause));
    const days = named.length ? named : /\bweekdays?\b/.test(clause) ? DAYS.slice(0, 5) : /\bweekends?\b/.test(clause) ? DAYS.slice(5) : /\b(?:every|any|all|each) ?days?\b/.test(clause) ? DAYS : null;
    const hour = (h, half) => (half === "am" || (!half && Number(h) >= 8) ? Number(h) % 24 : (Number(h) % 12) + 12);
    const clock = "(\\d{1,2})(?::00)? ?(am|pm)?";
    const from = new RegExp(`\\b(?:after|from|past) ${clock}(?: ?(?:to|until|till|-) ?${clock})?`).exec(clause);
    const until = new RegExp(`\\b(?:before|until|till|by) ${clock}`).exec(clause);
    const part = Object.keys(PARTS).find((name) => clause.includes(name));
    const span = from ? [hour(from[1], from[2]), from[3] ? hour(from[3], from[4]) : 24] : until ? [0, hour(until[1], until[2])] : part ? PARTS[part] : null;
    if (!days && !span) continue;
    if (days) last = days;
    rows.push({ days: days ?? last, from: span?.[0] ?? 0, to: span?.[1] ?? 24, open: !/\b(?:no|not|never|nobody|don't|can't|isn't|away|out|shut)\b/.test(clause) });
  }
  return rows;
}

// ---- the count ----

// answers(note) -> { "<time>": "yes" | "no" }, or null for none.
export function count(notes, key, answers) {
  const seen = { right: 0, of: 0, falseYes: 0, falseNo: 0, wholeNotes: 0, notes: notes.length, byLang: Object.fromEntries(Object.keys(LANGS).map((lang) => [lang, 0])), wrong: [] };
  for (const one of notes) {
    const said = answers(one);
    const wrong = Object.entries(key[one.schedule]).filter(([window, answer]) => {
      seen.of += 1;
      const good = said?.[window] === answer;
      if (good) { seen.right += 1; seen.byLang[one.lang] += 1; } else if (said?.[window] === "yes") seen.falseYes += 1; else seen.falseNo += 1;
      return !good;
    });
    if (wrong.length) seen.wrong.push({ id: one.id, times: wrong.map(([window]) => window), note: one.note });
    else seen.wholeNotes += 1;
  }
  return seen;
}
const said = (who, { right, of, falseYes, wholeNotes, notes, byLang }) => `${who}: ${right} of ${of} answers right, ${falseYes} false yes; every answer right for ${wholeNotes} of ${notes} notes (${Object.entries(byLang).map(([lang, n]) => `${lang} ${n}`).join(", ")}).`;
const slips = ({ wrong }) => wrong.map(({ id, times, note }) => `  ${id}: ${times.join(", ")} | ${note}`).join("\n");

// ---- the page ----

const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const site = (id, file) => readJson(path.join(ROOT, "parties/sites", id, file));

async function askAll({ day, schedules, notes, files }, { out, modelKey, upstream, parallel, maxUsd }) {
  const [party, door, key, contractor] = [site("tenant-door", "party.json"), site("tenant-door", "private/door.json"), site("tenant-door", "private/key.json"), site("larkspur", "private/key.json")];
  const known = { larkspur: [publicKey(contractor)] };
  const run = JSON.stringify({ model: MODEL, day, filesSha256: sha256(files), instructionsSha256: sha256(instructions(day)) }, null, 2);
  const runFile = path.join(out, "run.json");
  if (existsSync(runFile) && readFileSync(runFile, "utf8") !== run) throw new NotStarted(`${out} has the answers of another run: name another folder with --out.`);
  await mkdir(path.join(out, "raw"), { recursive: true });
  await writeFile(runFile, run);
  const rawFile = ({ id }) => path.join(out, "raw", `${id}.json`);
  const answers = new Map();
  let spent = 0;
  let refused = null;

  const ask = async ({ id, schedule, note }) => {
    let came = null;
    const provider = async (url, init) => {
      const answer = await fetch(url, init);
      came = { status: answer.status, body: await answer.text() };
      return new Response(came.body, { status: answer.status });
    };
    const read = await readNote({ note }, day, { party, key, examples: { notes: [] }, call: (messages) => askModel(messages, { SITE_MODEL_KEY: modelKey }, { model: MODEL, upstream, fetch: provider }) });
    let body = {};
    try { body = JSON.parse(came?.body); } catch { /* an answer that broke off */ }
    // A model that wrote no timetable has read the note, wrongly; a provider that gave no answer has not.
    const lost = !read.ok && body.choices?.[0]?.message?.content === undefined;
    const { times } = schedules.find((s) => s.id === schedule);
    const offered = [await signStatement({ format: "offered-times/1", party: "larkspur", day, validUntil: addDays(day, 2), windows: times }, contractor)];
    const reply = read.ok ? await answerWithLine({ windows: times, offered, reading: read.reading }, party, door, known, day, key) : null;
    if (reply && !reply.ok) throw new Error(`${id}: ${reply.reason}`);
    const quotes = (read.rows ?? []).map(({ days, when, at }) => ({ days, when, quote: note.normalize("NFC").slice(...at) }));
    if (quotes.some(({ quote }) => !quote || !note.normalize("NFC").includes(quote))) throw new Error(`${id}: a quote that is not in the note`);
    return { id, lost, status: came?.status ?? null, usd: body.usage?.cost ?? 0, rows: quotes, answers: reply ? Object.fromEntries(reply.answers.map((a) => [a.window, a.answer])) : null, line: reply?.line ?? null, provider: body };
  };

  const open = notes.filter((one) => {
    if (!existsSync(rawFile(one))) return true;
    answers.set(one.id, readJson(rawFile(one)));
    spent += answers.get(one.id).usd;
    return false;
  });
  let next = 0;
  await Promise.all(Array.from({ length: parallel }, async () => {
    while (next < open.length && !refused && spent < maxUsd) {
      const one = open[next++];
      for (let tries = 1; tries <= TRIES; tries += 1) {
        const answer = await ask(one);
        spent += answer.usd;
        if (!answer.lost) {
          // Under another name first: a run that is stopped here leaves no half a file.
          await writeFile(`${rawFile(one)}.part`, JSON.stringify(answer, null, 1));
          await rename(`${rawFile(one)}.part`, rawFile(one));
          answers.set(one.id, answer);
          break;
        }
        if ([401, 402, 403].includes(answer.status)) refused = `the provider refuses the key (${answer.status})`;
        if (refused || tries === TRIES) break;
        await new Promise((done) => setTimeout(done, 1000 * 2 ** tries));
      }
    }
  }));
  return { answers, spent, left: notes.length - answers.size, why: refused ?? (spent >= maxUsd ? `the limit of $${maxUsd} is reached` : "the provider did not answer") };
}

// ---- the command ----

async function main(args) {
  const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
  const data = path.resolve(option("--data", path.join(ROOT, "data/door-notes")));
  const file = (name) => path.join(data, name);
  if (!existsSync(file("schedules.json"))) throw new NotStarted(`There are no schedules at ${file("schedules.json")}.`);
  const schedulesText = readFileSync(file("schedules.json"), "utf8");
  const { day, schedules, ...head } = JSON.parse(schedulesText);

  if (args.includes("--draw")) {
    const text = asText(withTimes({ day, schedules, ...head }));
    const there = schedules.some((s) => s.times);
    if (!there) await writeFile(file("schedules.json"), text);
    const same = !there || text === schedulesText;
    console.log(`Five times for each of ${schedules.length} schedules, seed ${head.seed}: ${!there ? "written to" : same ? "the same as in" : "not the same as in"} ${file("schedules.json")}`);
    return same ? 0 : 1;
  }
  if (schedules.some((s) => s.times?.length !== 5)) throw new NotStarted("The schedules have no times yet: --draw draws them.");
  if (args.includes("--writing")) {
    await mkdir(file("writing"), { recursive: true });
    for (const langs of WRITING) await writeFile(file(`writing/${langs.join("-")}.md`), writingFile(langs, { day, schedules }));
    console.log(`${WRITING.map((langs) => file(`writing/${langs.join("-")}.md`)).join("\n")}`);
    return 0;
  }
  if (args.includes("--join")) {
    if (existsSync(file("notes.json"))) throw new NotStarted(`There are notes at ${file("notes.json")} already.`);
    const text = joinNotes(args.slice(args.indexOf("--join") + 1, args.indexOf("--join") + 3).map((name) => readJson(path.resolve(name))), schedules, schedulesText);
    await writeFile(file("notes.json"), text);
    console.log(`${JSON.parse(text).notes.length} notes: ${file("notes.json")}`);
    return 0;
  }

  if (!existsSync(file("notes.json"))) throw new NotStarted(`There are no notes at ${file("notes.json")}. They are written from the files in ${file("writing")} before any key and any run, then joined with --join.`);
  const notesText = readFileSync(file("notes.json"), "utf8");
  const { schedulesSha256, notes } = JSON.parse(notesText);
  if (schedulesSha256 !== sha256(schedulesText)) throw new NotStarted("The schedules have changed since the notes were written.");
  const files = `${schedulesText}${notesText}`;
  if (args.includes("--key")) {
    if (existsSync(file("key.json"))) throw new NotStarted(`There is a key at ${file("key.json")} already.`);
    const right = keyOf(schedules);
    await writeFile(file("key.json"), `${JSON.stringify({ filesSha256: sha256(files), right }, null, 1)}\n`);
    console.log(`${file("key.json")}: yes for ${Object.values(right).flatMap(Object.values).filter((answer) => answer === "yes").length} of ${schedules.length * 5} times`);
    return 0;
  }
  if (!existsSync(file("key.json"))) throw new NotStarted(`There is no key at ${file("key.json")}. It is worked out before any run: --key.`);
  const key = readJson(file("key.json"));
  if (key.filesSha256 !== sha256(files)) throw new NotStarted("The schedules or the notes have changed since the key was written.");

  const words = count(notes, key.right, ({ schedule, note }) => { const rows = byPlainWords(note); return Object.fromEntries(Object.keys(key.right[schedule]).map((window) => [window, rightAnswer(rows, window)])); });
  console.log(said("Plain words", words));
  const verdict = (page) => `The mark is at least ${MARK.right} right and at most ${MARK.falseYes} false yes: ${page.right >= MARK.right && page.falseYes <= MARK.falseYes ? "reached" : "not reached"}.`;

  const keyEnv = option("--model-key-env", "OPENROUTER_API_KEY");
  if (!process.env[keyEnv]) {
    if (!existsSync(file("answers.jsonl"))) {
      console.log(`The page was not asked: there is no key for the model in ${keyEnv}.`);
      return 0;
    }
    const recorded = new Map(readFileSync(file("answers.jsonl"), "utf8").trim().split("\n").map((line) => JSON.parse(line)).map((a) => [a.id, a.answers]));
    const again = count(notes, key.right, ({ id }) => recorded.get(id) ?? null);
    console.log(`${said("The page, as recorded", again)}\n${verdict(again)}\n${slips(again)}`);
    return 0;
  }
  const out = path.resolve(option("--out", path.join(ROOT, "dist/door-notes")));
  const { answers, spent, left, why } = await askAll({ day, schedules, notes, files }, { out, modelKey: process.env[keyEnv], upstream: option("--model-upstream", UPSTREAM), parallel: Number(option("--parallel", 6)), maxUsd: Number(option("--max-usd", 0.05)) });
  if (left) {
    console.log(`${left} of ${notes.length} notes are still open: ${why}. The same command goes on from here. $${spent.toFixed(4)} so far.`);
    return 3;
  }
  const page = count(notes, key.right, ({ id }) => answers.get(id).answers);
  await writeFile(path.join(out, "answers.jsonl"), `${notes.map(({ id }) => answers.get(id)).map(({ id, rows, answers: given }) => JSON.stringify({ id, rows, answers: given })).join("\n")}\n`);
  await writeFile(path.join(out, "result.json"), `${JSON.stringify({ model: MODEL, usd: Number(spent.toFixed(4)), mark: MARK, plainWords: words, page }, null, 2)}\n`);
  console.log(`${said(`The page, on ${MODEL}`, page)}\n${verdict(page)}\n${slips(page)}\n$${spent.toFixed(4)}; the answers are in ${out}`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (error) => {
    console.error(error instanceof NotStarted ? error.message : error);
    process.exit(2);
  });
}

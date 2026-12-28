// How the test of the door notes is drawn, keyed and counted (scenario/door-notes.mjs), on notes made up here and a scripted
// provider: nothing runs before there are notes and a key, the key's rules and the page's own answers agree on the same
// timetable, and a call that broke off is asked again and never counted as a wrong reading.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { byPlainWords, count, drawTimes, joinNotes, keyOf, LANGS, readRow, rightAnswer, writingFile } from "../../scenario/door-notes.mjs";
import { addDays, dayName } from "../lib/dates.js";
import { MAX_NOTE, openAt, readingStatement, rowWords } from "../lib/note.js";
import { publicKey, signStatement } from "../lib/sign.js";
import { answerWithLine } from "../lib/tenant.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const DATA = path.join(ROOT, "data/door-notes");
const text = await readFile(path.join(DATA, "schedules.json"), "utf8");
const { day, seed, schedules } = JSON.parse(text);
let temp;
before(async () => { temp = await mkdtemp(path.join(os.tmpdir(), "door-notes-")); });
after(() => rm(temp, { recursive: true, force: true }));

const run = (args, env = {}) => new Promise((done) => {
  const { OPENROUTER_API_KEY, ...rest } = process.env;
  const child = spawn(process.execPath, [path.join(ROOT, "scenario/door-notes.mjs"), ...args], { env: { ...rest, ...env } });
  let out = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { out += chunk; });
  child.on("close", (code) => done({ code, out }));
});
const rowsOf = ({ rows }) => rows.map(readRow);

test("twenty schedules, five times each in the two weeks after the day, half of the answers yes", () => {
  assert.equal(schedules.length, 20);
  assert.equal(new Set(schedules.map(({ rows }) => rows.join())).size, 20);
  const right = keyOf(schedules);
  for (const [i, schedule] of schedules.entries()) {
    const { id, times } = schedule;
    assert.deepEqual(times, drawTimes(rowsOf(schedule), day, seed + 10 * i, i % 2 === 0), `${id}: the drawn ones`);
    assert.equal(new Set(times).size, 5, id);
    assert.ok(times.every((window) => window.slice(0, 10) > day && window.slice(0, 10) <= addDays(day, 14) && /T(09|1[0-7]):00$/.test(window)), id);
    assert.equal(Object.values(right[id]).filter((answer) => answer === "yes").length, i % 2 === 0 ? 3 : 2, id);
    if (rowsOf(schedule).some((row) => row.part)) assert.ok(times.every((window) => !/T1[27]:/.test(window)), `${id}: noon and 5 PM`);
  }
  assert.equal(Object.values(right).flatMap(Object.values).filter((answer) => answer === "yes").length, 50);
});

test("the right answer by the rules: the first hour in and the last one not, shut before open, a date before its day of the week", () => {
  // 2026-12-31 is a Thursday, 2027-01-07 the next one.
  for (const [rows, window, answer] of [
    [["Thu after 16:00 open"], "2026-12-31T16:00", "yes"], [["Thu after 16:00 open"], "2026-12-31T15:00", "no"], [["Thu after 16:00 open"], "2027-01-01T16:00", "no"],
    [["Thu before 12:00 open"], "2026-12-31T12:00", "no"], [["Thu 09:00-11:00 open"], "2026-12-31T10:00", "yes"], [["Thu morning open"], "2026-12-31T11:00", "yes"],
    [["Thu any open", "Thu 12:00-14:00 shut"], "2026-12-31T13:00", "no"], [["Thu any open", "Thu 12:00-14:00 shut"], "2026-12-31T14:00", "yes"],
    [["Thu any open", "2026-12-31 any shut"], "2026-12-31T10:00", "no"], [["Thu any open", "2026-12-31 any shut"], "2027-01-07T10:00", "yes"],
    [["Thu any shut", "2026-12-31 morning open"], "2026-12-31T10:00", "yes"], [["Thu after 09:00 open", "2026-12-31 morning open"], "2026-12-31T15:00", "no"],
  ]) assert.equal(rightAnswer(rows.map(readRow), window), answer, `${rows.join("; ")} at ${window}`);
  for (const wrong of ["Thu 16:00 open", "Someday any open", "Thu after 16:30 open", "Thu any"]) assert.throws(() => readRow(wrong), /Not a row/, wrong);
});

test("on the same timetable the page's code gives the key's answer, for every hour of every schedule", () => {
  for (const schedule of schedules) {
    const rows = schedule.rows.map((row) => { const [, days, when, open] = /^(\S+) (.+) (open|shut)$/.exec(row); return { days: days.split(","), when, open: open === "open" }; });
    for (let d = 1; d <= 14; d += 1) for (let hour = 9; hour <= 17; hour += 1) {
      const window = `${addDays(day, d)}T${String(hour).padStart(2, "0")}:00`;
      assert.equal(openAt(rows, window, 4) ? "yes" : "no", rightAnswer(rowsOf(schedule), window), `${schedule.id} ${dayName(window.slice(0, 10))} ${window}`);
    }
  }
});

test("the files that the notes are written from have every schedule in words, and neither the times nor the site's own form", async () => {
  for (const langs of [["en", "es", "zh"], ["ru", "bn", "ht"]]) {
    const file = await readFile(path.join(DATA, `writing/${langs.join("-")}.md`), "utf8");
    assert.equal(file, writingFile(langs, { day, schedules }), "as --writing writes it");
    assert.ok(langs.every((lang) => file.includes(LANGS[lang])) && schedules.every(({ id }) => file.includes(`**${id}**`)));
    assert.ok(!/\d\d:\d\d|\d{4}-\d\d-\d\d|T\d\d:|model|undefined|null/.test(file), langs.join());
  }
  assert.match(writingFile(["en", "es"], { day, schedules: [{ id: "a", rows: ["Mon,Tue 10:00-13:00 open", "2027-01-04,2027-01-05 before 12:00 shut"] }] }),
    /- Monday, Tuesday: open from 10 AM to 1 PM\n- Monday, January 4, 2027; Tuesday, January 5, 2027: shut until noon\n/);
});

test("plain words: English days, hours and parts of the day; nothing in another language", () => {
  const at = (note, window) => rightAnswer(byPlainWords(note), window);
  assert.equal(at("After 1 on weekdays, never on Friday. Saturday morning is fine.", "2026-12-31T13:00"), "yes");
  assert.equal(at("After 1 on weekdays, never on Friday. Saturday morning is fine.", "2027-01-01T13:00"), "no");
  assert.equal(at("Tuesdays from 10 to 1", "2027-01-05T12:00"), "yes");
  assert.equal(at("Tuesdays from 10 to 1", "2027-01-05T13:00"), "no");
  assert.deepEqual(byPlainWords("Entre semana después de la 1, el viernes no."), []);
});

// Notes in the place of real ones: each says its schedule's number, by which the scripted provider knows what to answer.
const notes = () => schedules.flatMap(({ id }) => Object.keys(LANGS).map((lang) => ({ schedule: id, lang, note: `Note ${id} in ${lang}` })));
const halves = async () => {
  const files = [path.join(temp, "one.json"), path.join(temp, "two.json")];
  const all = notes();
  await writeFile(files[0], JSON.stringify({ notes: all.filter(({ lang }) => ["en", "es", "zh"].includes(lang)) }));
  await writeFile(files[1], JSON.stringify({ notes: all.filter(({ lang }) => ["ru", "bn", "ht"].includes(lang)) }));
  return files;
};

test("two files of notes are joined only when each schedule has one note in each language, of a length that the page takes", () => {
  const all = notes();
  const joined = JSON.parse(joinNotes([{ notes: all.slice(60) }, { notes: all.slice(0, 60) }], schedules, text));
  assert.deepEqual([joined.notes.length, joined.notes[0], joined.notes[119].id], [120, { id: "s01-en", schedule: "s01", lang: "en", note: "Note s01 in en" }, "s20-ht"]);
  for (const [wrong, why] of [[all.slice(1), /s01-en is missing/], [[...all, all[0]], /s01-en is there twice/], [[...all, { schedule: "s21", lang: "en", note: "x" }], /s21-en is no note/],
    [all.map((one, i) => (i ? one : { ...one, note: "a".repeat(MAX_NOTE + 1) })), /s01-en has no text of 1 to 400/], [all.map((one, i) => (i === 1 ? { ...one, note: all[0].note } : one)), /same text/]]) {
    assert.throws(() => joinNotes([{ notes: wrong }], schedules, text), why);
  }
});

test("schedules, notes, key, run: each step waits for the one before, and a changed file stops everything", async (t) => {
  const data = path.join(temp, "data");
  const out = path.join(temp, "out");
  await mkdir(data);
  await copyFile(path.join(DATA, "schedules.json"), path.join(data, "schedules.json"));
  const at = ["--data", data, "--out", out];
  const env = { OPENROUTER_API_KEY: "test" };
  assert.deepEqual(await run([...at, "--draw"]).then(({ code, out: said }) => [code, /the same as in/.test(said)]), [0, true]);
  for (const [args, given, why] of [[at, env, /There are no notes/], [[...at, "--key"], {}, /There are no notes/]]) {
    const { code, out: said } = await run(args, given);
    assert.equal(code, 2, said);
    assert.match(said, why);
  }
  assert.equal((await run([...at, "--join", ...await halves()])).code, 0);
  assert.match((await run(at, env)).out, /There is no key/);
  const keyed = await run([...at, "--key"]);
  assert.match(keyed.out, /yes for 50 of 100 times/);
  assert.match((await run(at)).out, /^Plain words: 300 of 600 answers right, 0 false yes; .*\nThe page was not asked/, "no English word of a day is in these notes: every answer is no");

  // The provider answers with the schedule itself, but for two notes: one read as open all the time, one with no timetable. Its first
  // answer of all breaks off, and its second is a refusal that passes.
  let calls = 0;
  const server = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    calls += 1;
    if (calls === 1) return res.writeHead(200, { "Content-Type": "application/json" }).end('{"choices": [{"mess');
    if (calls === 2) return res.writeHead(503).end("{}");
    const { messages } = JSON.parse(body);
    assert.ok(messages[0].content.includes("Today is Tue 2026-12-29"), "the day of the schedules, whenever it is run");
    const [quote, id, lang] = /Note (s\d\d) in (\w\w)/.exec(messages[1].content);
    const rows = schedules.find((s) => s.id === id).rows.map((row) => { const [, days, when, open] = /^(\S+) (.+) (open|shut)$/.exec(row); return { quote, days: days.split(","), when, open: open === "open" }; });
    const content = `${id}-${lang}` === "s07-zh" ? JSON.stringify({ rows: [{ quote, days: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"], when: "any", open: true }] }) : `${id}-${lang}` === "s07-en" ? "I cannot say." : JSON.stringify({ rows });
    res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ choices: [{ message: { content } }], usage: { cost: 0.0001 } }));
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { server.closeAllConnections(); server.close(); });
  const ask = [...at, "--model-upstream", `http://127.0.0.1:${server.address().port}`];
  const part = await run([...ask, "--max-usd", "0.004", "--parallel", "1"], env);
  assert.equal(part.code, 3, part.out);
  assert.match(part.out, /still open: the limit of \$0\.004 is reached/);
  const whole = await run(ask, env);
  assert.equal(whole.code, 0, whole.out);
  assert.equal(calls, 122, "each note once, and the two that broke off once more");
  // s07 has three yes and two no: open all the time is two false yes, and no timetable is no answer right.
  assert.match(whole.out, /: 593 of 600 answers right, 2 false yes; every answer right for 118 of 120 notes/);
  assert.match(whole.out, /The mark is at least 570 right and at most 6 false yes: reached\./);
  assert.match(whole.out, /\$0\.0120;/);

  // The recorded answers are counted again with no model, and nothing runs once a file has changed.
  await copyFile(path.join(out, "answers.jsonl"), path.join(data, "answers.jsonl"));
  assert.match((await run(at)).out, /The page, as recorded: 593 of 600/);
  await writeFile(path.join(data, "notes.json"), (await readFile(path.join(data, "notes.json"), "utf8")).replace("Note s01 in en", "Note s01 in English"));
  assert.match((await run(at, env)).out, /have changed since the key was written/);
  assert.equal(calls, 122);
});

test("the second set: from the rows that the model once read, the page's code gives today the answers that were counted then, 595 of 600 right and 4 false yes", async () => {
  const data = path.join(ROOT, "data/door-notes-2");
  const read = async (file) => JSON.parse(await readFile(file, "utf8"));
  const [set, { notes }, { right }] = await Promise.all(["schedules.json", "notes.json", "key.json"].map((name) => read(path.join(data, name))));
  const own = (id, file) => read(path.join(ROOT, "parties/sites", id, file));
  const [party, door, key, contractor] = await Promise.all([own("tenant-door", "party.json"), own("tenant-door", "private/door.json"), own("tenant-door", "private/key.json"), own("larkspur", "private/key.json")]);
  const known = { larkspur: [publicKey(contractor)] };
  // The recorded rows are in the words of the page: every one of these words is a list of days or an hour of one of these.
  const week = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
  const dates = Array.from({ length: 15 }, (_, i) => addDays(set.day, i));
  const days = new Map([...Array.from({ length: 127 }, (_, i) => week.filter((_day, at) => (i + 1) & (1 << at))), ...dates.flatMap((_, from) => dates.slice(from).map((_date, n) => dates.slice(from, from + n + 1)))]
    .map((list) => [rowWords({ days: list, when: "any", open: true }, set.day).days, list]));
  const hours = Array.from({ length: 24 }, (_, h) => `${String(h).padStart(2, "0")}:00`);
  const when = new Map([true, false].flatMap((open) => ["any", "morning", "afternoon", "evening", ...hours.flatMap((from, i) => [`after ${from}`, `before ${from}`, `at ${from}`, ...hours.slice(i + 1).map((to) => `${from}-${to}`)])]
    .map((text) => [rowWords({ days: ["Mon"], when: text, open }, set.day).when, { when: text, open }])));
  const recorded = new Map((await readFile(path.join(data, "answers.jsonl"), "utf8")).trim().split("\n").map((line) => JSON.parse(line)).map((one) => [one.id, one]));
  const answers = new Map();
  for (const { id, schedule } of notes) {
    const rows = recorded.get(id).rows.map((row) => ({ days: days.get(row.days), ...when.get(row.when) }));
    assert.ok(rows.every((row) => row.days && row.when), `${id}: ${JSON.stringify(recorded.get(id).rows)}`);
    const { times } = set.schedules.find((one) => one.id === schedule);
    const offered = [await signStatement({ format: "offered-times/1", party: "larkspur", day: set.day, validUntil: addDays(set.day, 2), windows: times }, contractor)];
    const reading = await signStatement(readingStatement(party, rows, set.day), key);
    for (const longest of [4, undefined, 1, 2, 3]) {
      const reply = await answerWithLine({ windows: times, offered, reading, longest }, party, door, known, set.day, key);
      const said = Object.fromEntries(reply.answers.map((a) => [a.window, a.answer]));
      assert.deepEqual(said, recorded.get(id).answers, `${id}, up to ${longest} hours`);
      if (longest === 4) answers.set(id, said);
    }
  }
  const seen = count(notes, right, ({ id }) => answers.get(id));
  assert.deepEqual([seen.of, seen.right, seen.falseYes], [600, 595, 4]);
  assert.match((await run(["--data", data])).out, /The page, as recorded: 595 of 600 answers right, 4 false yes;/);
});

test("the repository has the schedules, the rules and the files for writing, and no key before there are notes", () => {
  if (!existsSync(path.join(DATA, "notes.json"))) for (const early of ["key.json", "answers.jsonl", "result.json"]) assert.ok(!existsSync(path.join(DATA, early)), early);
});

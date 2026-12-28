// The example note that the tenant's window has for the times it is about to be asked about (templates/tenant/public/js/example-for.js):
// which days it rules out, in three languages, and when it stays the page's own. That the page's model reads every one of them as it is
// meant is measured on the model itself; here the answers are worked out from such a reading.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, test } from "node:test";
import { addDays, dayName } from "../lib/dates.js";
import { answersOf, rowsOf } from "../lib/note.js";
import { examplesFor } from "../templates/tenant/public/js/example-for.js";

const OWN = JSON.parse(await readFile(new URL("../sites/tenant-door/examples.json", import.meta.url), "utf8")).notes;
const notesFor = (hash) => examplesFor(hash, OWN).map(({ note }) => note);
const hashOf = (...groups) => `#asked=${groups.map((times) => times.join(",")).join(";")}`;
const SUNDAY = "2026-12-27";
const at = (days, time = "09:00") => `${addDays(SUNDAY, days)}T${time}`;

const EN = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const ES = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const ZH = ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"];

describe("the example note for the times of a visit", () => {
  test("rules out the days of the first offer, in each language as it is written there", () => {
    assert.deepEqual(notesFor(hashOf([at(1, "13:00"), at(2)], [at(6)])), ["Not on Monday or Tuesday, nobody is home. Any other day is fine.",
      "El lunes y el martes no, no hay nadie en casa. Cualquier otro día está bien.", "星期一和星期二不行，家里没人。其他日子都可以。"]);
    assert.deepEqual(notesFor(hashOf([at(1), at(1, "13:00")], [at(6)])), ["Not on Monday, nobody is home. Any other day is fine.",
      "El lunes no, no hay nadie en casa. Cualquier otro día está bien.", "星期一不行，家里没人。其他日子都可以。"]);
    assert.deepEqual(notesFor(hashOf([at(1), at(2), at(3)], [at(6)])), ["Not on Monday, Tuesday or Wednesday, nobody is home. Any other day is fine.",
      "El lunes, el martes y el miércoles no hay nadie en casa. Cualquier otro día está bien.", "星期一、星期二、星期三都不行，家里没人。其他日子都可以。"]);
  });

  test("from every day of the week on, with one, two and three days, next to each other and apart", () => {
    const list = (names, and) => (names.length > 1 ? `${names.slice(0, -1).join(", ")}${and}${names.at(-1)}` : names[0]);
    for (let from = 0; from < 7; from += 1) for (const steps of [[0], [0, 1], [0, 2], [0, 5], [0, 1, 2], [0, 2, 3], [0, 3, 6]]) {
      const days = steps.map((step) => (from + step) % 7);
      const other = [0, 1, 2, 3, 4, 5, 6].find((step) => !steps.includes(step));
      const [en, es, zh] = notesFor(hashOf(steps.map((step) => at(from + step)), [at(from + other)]));
      assert.equal(en, `Not on ${list(days.map((day) => EN[day]), " or ")}, nobody is home. Any other day is fine.`);
      assert.equal(es, `${list(days.map((day) => `el ${ES[day]}`), " y ").replace(/^el/, "El")} ${days.length === 3 ? "" : "no, "}no hay nadie en casa. Cualquier otro día está bien.`);
      assert.equal(zh, `${{ 1: ZH[days[0]], 2: `${ZH[days[0]]}和${ZH[days[1]]}`, 3: `${ZH[days[0]]}、${ZH[days[1]]}、${ZH[days[2]]}都` }[days.length]}不行，家里没人。其他日子都可以。`);
    }
  });

  test("keeps the names and the languages of the page's own notes, and one in a language that it has no words for", () => {
    const hash = hashOf([at(1)], [at(6)]);
    assert.deepEqual(examplesFor(hash, OWN).map(({ name, lang }) => [name, lang]), OWN.map(({ name, lang }) => [name, lang]));
    const french = { name: "Français", lang: "fr", note: "Samedi matin." };
    assert.equal(examplesFor(hash, [...OWN, french]).at(-1), french);
  });

  test("is the page's own when it could not move the visit, or the address says nothing of the kind", () => {
    const own = [
      "", "#", "#asked=", "#asked", "#other=1", hashOf([at(1), at(2)]),          // no times, or those of one offer
      hashOf([at(1), at(2)], [at(1, "13:00"), at(8)]),                             // another offer on the same days of the week alone
      hashOf([at(1), at(2), at(3), at(4)], [at(6)]),                               // four days
      "#asked=2026-12-28T09:00,x;2027-01-02T09:00", "#asked=2026-13-41T09:00;2027-01-02T09:00", "#asked=;2027-01-02T09:00", "#asked=<b>;2027-01-02T09:00",
    ];
    for (const hash of own) assert.equal(examplesFor(hash, OWN), OWN, hash);
    // One of three offers is enough.
    assert.notEqual(examplesFor(hashOf([at(1), at(2)], [at(1, "13:00")], [at(2), at(4)]), OWN), OWN);
  });

  test("read as it is meant, it says no to every time of the first offer and yes to another one", () => {
    const today = "2026-12-28";
    const dates = Array.from({ length: 15 }, (_, i) => addDays(today, i));
    const [first, second] = [[at(2, "13:00"), at(3), at(3, "13:00")], [at(6), at(8, "16:00"), at(10)]];
    const [{ note }] = examplesFor(hashOf(first, second), OWN);
    const rows = rowsOf(note, JSON.stringify({ rows: [{ quote: "Not on Tuesday or Wednesday", days: ["Tue", "Wed"], when: "any", open: false },
      { quote: "Any other day is fine", days: ["Mon", "Thu", "Fri", "Sat", "Sun"], when: "any", open: true }] }), dates);
    const { answers, maxHours } = answersOf(rows, [...first, ...second], 4);
    assert.deepEqual(answers.map(({ answer }) => answer), ["no", "no", "no", "yes", "yes", "no"], answers.map(({ window }) => dayName(window.slice(0, 10))).join());
    assert.equal(maxHours, 4);
  });
});

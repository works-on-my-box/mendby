// How the board is laid out: the order of its parts as the page has them, which is the order the keyboard and a
// screen reader go through, and its lines about the building's list and about the contractors' answers. Where it
// stands on the screen is for a browser: scenario/run.mjs plays it.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildSite } from "../build.mjs";

let index, answeredWords, listLink, waitingWords;
before(async () => {
  const out = fileURLToPath(new URL("../../dist/test-site-layout/", import.meta.url));
  await buildSite({ out });
  index = await readFile(`${out}public/index.html`, "utf8");
  ({ answeredWords, listLink, waitingWords } = await import(pathToFileURL(`${out}public/js/board-words.js`).href));
});

test("the board from its top: the limit and step 1 in one form, the contractors, the tenant, steps 2 and 3, what they came to, then the lines about the sandbox and the model", () => {
  const board = /<section id="board"[^]*?<\/section>/.exec(index)[0];
  const parts = ['id="board-violation"', 'id="recorded-run"', 'id="owner-limit"', 'data-step="1"', 'id="contractor-cards"', 'id="systems"', 'id="tenant-card"', 'data-step="2"', 'data-step="3"',
    'id="step-3-note"', 'id="board-answers"', 'id="board-activity"', 'id="board-message"', 'id="board-result"', 'class="sandbox-band"', 'id="key-panel"', 'class="board-how"', 'class="steps-note"', 'id="board-calls"'];
  const at = parts.map((part) => board.indexOf(part));
  assert.ok(at.every((place) => place > 0), parts.filter((part, i) => at[i] < 0).join());
  assert.deepEqual(at, [...at].sort((a, b) => a - b));
  for (const step of [1, 2, 3]) assert.equal(index.match(new RegExp(`data-step="${step}"`, "g")).length, 1);
  // Enter in the limit's field sends this form.
  assert.match(board, /<form id="limit-form"[^>]* novalidate>[^]*id="owner-limit"[^]*data-step="1"[^]*<\/form>/);
});

test("how it works is told on the board with no repair on it; under the steps of a planned one a short line is left of it", () => {
  const lines = (part) => [...part.matchAll(/<p class="board-how">([^<]*)<\/p>/g)].map((m) => m[1]);
  const board = /<section id="board"[^]*?<\/section>/.exec(index)[0];
  const empty = /<section class="board-empty"[^]*?<\/section>/.exec(index)[0];
  assert.deepEqual(lines(empty), ["You decide. Code writes each question; each site's own assistant turns it into that site's own action; its server signs the answer. Code checks every answer.",
    "Each side answers from its own site, through its own AI assistant. Nothing is sent to them until you allow it."]);
  assert.deepEqual(lines(board), ["You decide. Code writes each question and checks every answer."]);
});

test("the main column ends with the building's list, and the board comes after it there; the chat and the license check are in the side column", () => {
  assert.match(index, /<main class="col-main">[^]*<p id="plan-bar" hidden><button[^>]* id="plan-list"><\/button><\/p>\s*<div id="answer" aria-live="polite"><\/div>\s*<\/main>/);
  const side = /<aside class="col-side">[^]*?<\/aside>/.exec(index)[0];
  assert.ok(side.indexOf('id="assistant"') > side.indexOf('class="board-empty"') && side.indexOf('class="licence-check"') > side.indexOf('id="assistant"'));
});

test("the link over the violation: the whole list and how long it is, or the way back", () => {
  assert.equal(listLink(137, false), "← All 137 violations of this building");
  for (const count of [1, undefined]) assert.equal(listLink(count, false), "← All violations of this building");
  assert.equal(listLink(137, true), "Back to the repair visit →");
});

test("the line under the steps: how many answered, how many can be used and at what prices, how many cannot; while the step waits, for how many more", () => {
  assert.equal(answeredWords(3, [290, 219]), "3 answered: 2 usable, $219–$290; 1 not usable.");
  assert.equal(answeredWords(3, [290, 219, 235]), "3 answered: 3 usable, $219–$290.");
  assert.equal(answeredWords(2, [219]), "2 answered: 1 usable, $219; 1 not usable.");
  assert.equal(answeredWords(2, [219, 219]), "2 answered: 2 usable, $219.");
  assert.equal(answeredWords(1, []), "1 answered: 1 not usable.");
  assert.equal(answeredWords(0, []), "");
  assert.deepEqual([waitingWords(2), waitingWords(1)], ["Waiting for 2 more answers.", "Waiting for 1 more answer."]);
});

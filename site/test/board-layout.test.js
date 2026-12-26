// How the board is laid out: the order of its parts as the page has them, which is the order the keyboard and a
// screen reader go through, and its lines about the building's list and about the contractors' answers. Where it
// stands on the screen is for a browser: scenario/run.mjs plays it.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildSite } from "../build.mjs";

let index, aboutRunWords, answeredWords, listLink, waitingWords;
before(async () => {
  const out = fileURLToPath(new URL("../../dist/test-site-layout/", import.meta.url));
  await buildSite({ out });
  index = await readFile(`${out}public/index.html`, "utf8");
  ({ aboutRunWords, answeredWords, listLink, waitingWords } = await import(pathToFileURL(`${out}public/js/board-words.js`).href));
});

test("the board from its top: the limit and step 1 in one form, the contractors, the tenant, steps 2 and 3, what they came to, then, folded, what the run is made of", () => {
  const board = /<section id="board"[^]*?<\/section>/.exec(index)[0];
  const parts = ['id="board-violation"', 'id="recorded-run"', 'id="owner-limit"', 'data-step="1"', 'id="city-order"', 'id="contractor-cards"', 'id="one-order"', 'id="systems"', 'id="tenant-card"', 'data-step="2"', 'data-step="3"',
    'id="board-answers"', 'id="board-activity"', 'id="board-message"', 'id="board-result"', '<details id="about-run"><summary>', "<b>Partner sandbox:</b>", 'class="board-how"', 'class="steps-note"', 'id="key-panel"', 'id="board-calls"', "</details>\n  </section>"];
  const at = parts.map((part) => board.lastIndexOf(part));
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
  assert.deepEqual(lines(empty), ["No shared API: each site's own AI assistant reads the request, its server signs the answer, and Mendby's code checks it and picks the visit. Nothing is sent until you allow it."]);
  assert.deepEqual(lines(board), ["You decide. Code writes each question and checks every answer."]);
});

test("the first screen: what the site is for, and right under it a line for the copy's own numbers, which the page has none of", () => {
  assert.match(index, /<h1 id="intro-heading" class="page-title">Fix a New York City housing violation before its legal deadline\.<\/h1>\s*<!--[^>]*-->\s*<p id="copy-lead" class="copy-lead"><\/p>\s*<main /);
  assert.doesNotMatch(index, /open violations in/);
});

test("the first screen's panel stands under the examples, with nothing in it that the recorded run is to say, and is out of sight until that is there; next to it what works today without a contractor", () => {
  const intro = /<section class="intro"[^]*?<\/form>\s*([^]*)<p id="plan-bar"/.exec(index)[1];
  const at = ['id="examples"', '<section id="first-run"', 'id="source"', 'id="stale"'].map((part) => intro.indexOf(part));
  assert.ok(at.every((place, i) => place > (at[i - 1] ?? -1)), at.join());
  const panel = /<section id="first-run"[^]*?<\/section>/.exec(intro)[0];
  assert.match(panel, /^<section id="first-run" [^>]*hidden>/);
  assert.deepEqual([...panel.matchAll(/>([^<>]*[^<>\s][^<>]*)</g)].map((m) => m[1]),
    ["Each contractor's own AI assistant read the city's words into its own price list. No shared list, no API.", "See this run"]);
  assert.match(panel, /<a class="button-link" href="#recorded-run">See this run<\/a>/);
  const empty = /<section class="board-empty"[^]*?<\/section>/.exec(index)[0].replace(/<\/?b>/g, "");
  assert.ok(empty.includes("Works today for every address here: the city's order, its date, a message to your landlord, a job sheet for your own contractor. The visit itself runs on sample contractors until real ones connect."));
  assert.equal(index.match(/<a href="about\.html">How it works<\/a>/g).length, 2);
});

test("the summary of the folded lines: samples, whose model, how many calls the steps have made", () => {
  assert.equal(aboutRunWords({ samples: true, on: "trial model", calls: 7 }), "About this run: sample partners, trial model, 7 model calls");
  assert.equal(aboutRunWords({ samples: true, on: "your AI provider", calls: 1 }), "About this run: sample partners, your AI provider, 1 model call");
  assert.equal(aboutRunWords({ samples: true, on: "trial model", calls: 0 }), "About this run: sample partners, trial model");
  assert.equal(aboutRunWords({ samples: true, on: "", calls: 0 }), "About this run: sample partners");
});

test("the main column ends with the building's list, and the board comes after it there; the chat and the license check are in the side column", () => {
  assert.match(index, /<main class="col-main">[^]*<p id="plan-bar" hidden><button[^>]* id="plan-list"><\/button><\/p>\s*<div id="answer" aria-live="polite"><\/div>\s*<\/main>/);
  const side = /<aside class="col-side">[^]*?<\/aside>/.exec(index)[0];
  assert.ok(side.indexOf('id="assistant"') > side.indexOf('class="board-empty"') && side.indexOf('class="licence-check"') > side.indexOf('id="assistant"'));
});

test("the link over the violation: the whole list and how long it is, or the way back", () => {
  assert.equal(listLink(137, false), "← All 137 in this list");
  for (const count of [1, undefined]) assert.equal(listLink(count, false), "← This building's list");
  assert.equal(listLink(137, true), "Back to the repair visit →");
});

test("the line under the steps: how many answered, how many can be used and at what prices, how many cannot, how many declined; while the step waits, for how many more", () => {
  assert.equal(answeredWords(3, [290, 219]), "3 answered: 2 usable, $219–$290; 1 not usable.");
  assert.equal(answeredWords(3, [290, 219], 1), "3 answered: 2 usable, $219–$290; 1 declined.");
  assert.equal(answeredWords(3, [290], 1), "3 answered: 1 usable, $290; 1 not usable; 1 declined.");
  assert.equal(answeredWords(3, [], 3), "3 answered: 3 declined.");
  assert.equal(answeredWords(3, [290, 219, 235]), "3 answered: 3 usable, $219–$290.");
  assert.equal(answeredWords(2, [219]), "2 answered: 1 usable, $219; 1 not usable.");
  assert.equal(answeredWords(2, [219, 219]), "2 answered: 2 usable, $219.");
  assert.equal(answeredWords(1, []), "1 answered: 1 not usable.");
  assert.equal(answeredWords(0, []), "");
  assert.deepEqual([waitingWords(2), waitingWords(1)], ["Waiting for 2 more answers.", "Waiting for 1 more answer."]);
});

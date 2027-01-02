// How the board is laid out: the order of its parts as the page has them, which is the order the keyboard and a
// screen reader go through, and its lines about the building's list and about the contractors' answers. Where it
// stands on the screen is for a browser: scenario/run.mjs plays it.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { day } from "../../parties/lib/when.js";
import { buildSite } from "../build.mjs";

let index, aboutRunWords, answeredWords, listLink, waitingWords;
before(async () => {
  const out = fileURLToPath(new URL("../../dist/test-site-layout/", import.meta.url));
  await buildSite({ out });
  index = await readFile(`${out}public/index.html`, "utf8");
  ({ aboutRunWords, answeredWords, listLink, waitingWords } = await import(pathToFileURL(`${out}public/js/board-words.js`).href));
});

test("the board from its top: the city's order, the limit and step 1 in one form, where the visit stands now, what the board says without a scene, steps 2 and 3, the contractors, the tenant, the folds, the card that waits and the journal, then, folded, what the run is made of", () => {
  const board = /<section id="board"[^]*?<\/section>/.exec(index)[0];
  const parts = ['id="recorded-run"', 'data-row="owner"', 'id="notice"', 'id="board-violation"', 'id="owner-limit"', 'data-step="1"', 'id="limit-trace"', 'id="now"', 'class="now-title"', 'class="now-line"', 'class="now-note"', 'class="now-act"', 'id="board-message"', 'id="board-result"', 'data-step="2"', 'data-step="3"', 'id="board-answers"', 'id="board-activity"',
    'id="city-order"', 'id="contractor-cards"', 'id="how-sure"', 'id="how-read"', 'id="one-order"', 'id="systems"', 'id="tenant-card"', 'id="about-booking"', 'id="after-visit"', 'id="receipt-details"', 'id="dock"', "Your decision", '<div class="dock-slot"></div>', 'id="journal"', "What has left this page", 'class="j-lines"', '<details id="about-run"><summary>', "<b>Partner sandbox:</b>", 'class="board-how"', 'class="steps-note"', 'id="wm-order"', 'id="key-panel"', 'id="board-calls"', "</details>\n  </section>"];
  const at = parts.map((part) => board.lastIndexOf(part));
  assert.ok(at.every((place) => place > 0), parts.filter((part, i) => at[i] < 0).join());
  assert.deepEqual(at, [...at].sort((a, b) => a - b));
  for (const step of [1, 2, 3]) assert.equal(index.match(new RegExp(`data-step="${step}"`, "g")).length, 1);
  // Enter in the limit's field sends this form.
  assert.match(board, /<form id="limit-form"[^>]* novalidate>[^]*id="owner-limit"[^]*data-step="1"[^]*<\/form>/);
});

test("under the steps of a planned repair a short line says how it works", () => {
  const board = /<section id="board"[^]*?<\/section>/.exec(index)[0];
  assert.deepEqual([...board.matchAll(/<p class="board-how">([^<]*)<\/p>/g)].map((m) => m[1]), ["You decide. Code writes each question and checks every answer."]);
});

test("the bar of the working screen: live or recorded, never both in words that do not say which, and what the visit needs, none of it there yet", async () => {
  const bar = /<header id="run-bar"[^]*?<\/header>/.exec(index)[0].replace(/<(?!\/?(?:p|span|button|i)\b)[^>]*>/g, "");
  const record = JSON.parse(await readFile(new URL("../../data/example-run.json", import.meta.url), "utf8"));
  assert.ok(index.indexOf('id="run-bar"') < index.indexOf('class="hero"'));
  const [live, recording] = ["live", "recording"].map((mode) => new RegExp(`<p class="mode" data-mode="${mode}">([^]*?)</p>`).exec(bar)[1].replace(/<span class="mode-more">([^<]*)<\/span>/g, "$1").replace(/<[^>]+>/g, "|").replace(/\|+/g, "|"));
  assert.equal(live, "Live |Qwen3.8 Flash answers now, on each site. No API key needed.|Your AI provider answers now, on each site.|");
  assert.equal(recording, `Recording |of ${day(record.asOf, { year: true })}. No model is asked, nothing is sent.|`);
  assert.deepEqual([...bar.matchAll(/<button type="button" id="([^"]+)">([^<]+)</g)].map((m) => [m[1], m[2]]), [["run-live", "Run it live"], ["run-settings", "AI model settings"], ["leave-example", "Leave the example"]]);
  const yeses = /<ul id="yeses"[^]*?<\/ul>/.exec(index)[0];
  assert.deepEqual([...yeses.matchAll(/<li data-yes="(\w+)">([^<]+)<\/li>/g)].map((m) => [m[1], m[2]]), [["limit", "Your limit"], ["contractor", "A licensed contractor"], ["door", "The tenant's door"]]);
  assert.match(index, /<\/header>[^]*?<p id="opening" class="wrap" role="status" hidden><\/p>/);
});

test("the first screen: what the site is for, the one button and the way to the recording, the address and the stage", () => {
  const hero = /<div class="hero">([^]*?)<div class="wrap layout">/.exec(index)[1];
  const parts = ['class="topbar"', '<h1 id="intro-heading">The city ordered a repair in your building. Book it.</h1>',
    '<p class="hero-lead when-open">See how it works, on a real order from the city:</p>', '<ol class="hero-steps when-open">',
    "<li>Ask three sample contractors for a price. Their AI assistants answer.</li>", "<li>Answer for a sample tenant: when to come.</li>", "<li>Book the visit.</li>", 'id="run-order"', '<span class="cta-live">Run this order live</span>', '<span class="cta-recorded">Watch the recorded run</span>', '<span class="cta-live">about two minutes · free, nothing to set up</span>',
    "Today's share of the trial model is used up. ", "No AI model is connected. ", "Connect your own AI provider to run it live.", '<button type="button" id="watch-recording" class="cta-live">or watch the recording play by itself</button>',
    '<label for="q">Owner or tenant of a New York City rental: type the address.</label>', 'id="q"', 'id="run-again"', 'id="stage"'];
  const at = parts.map((part) => hero.indexOf(part));
  assert.ok(at.every((place, i) => place > (at[i - 1] ?? -1)), parts.filter((_, i) => at[i] <= (at[i - 1] ?? -1)).join());
  assert.doesNotMatch(index, /open violations in/);
  assert.doesNotMatch(index, /%[A-Z_]+%/);
});

test("why an assistant on each site: the count of 300 orders, out of its file, with the way to how it was counted", async () => {
  const { assistants, wordMatching } = JSON.parse(await readFile(new URL("../../data/readings/result.json", import.meta.url), "utf8"));
  const why = /<section class="why-ai when-empty"[^]*?<\/section>/.exec(index)[0];
  assert.match(why, /<h2 id="why-ai-heading">Why an AI assistant on each site\?<\/h2>/);
  assert.deepEqual([...why.matchAll(/<div style="--right: (\d+); --of: (\d+)"><dt>([^<]+)<\/dt><dd>([^<]+)<\/dd>/g)].map((m) => m.slice(1)), [
    [String(wordMatching.right), String(wordMatching.of), "Plain word matching", `${wordMatching.right} of ${wordMatching.of}`],
    [String(assistants.right), String(assistants.of), "Each site's own assistant", `${assistants.right} of ${assistants.of}`]]);
  assert.ok(why.includes(`<p>${assistants.of} city orders drawn at random. The answer key was written before any run. <a href="about.html#how-well">How it was counted</a></p>`));
});

test("the face comes after the styles, and what folds the first screen of a page with an address before both", async () => {
  const head = /<head>[^]*?<\/head>/.exec(index)[0];
  const at = ['<script src="js/first.js"></script>', 'href="styles.css"', 'href="face.css"', 'href="show.css"', 'href="desk.css"'].map((part) => head.indexOf(part));
  assert.ok(at.every((place, i) => place > (at[i - 1] ?? -1)), at.join());
  const pages = { "about.html": "", "price-list.html": "", "verify/index.html": "../", "404.html": "/" };
  for (const [file, up] of Object.entries(pages)) {
    const page = await readFile(fileURLToPath(new URL(`../../dist/test-site-layout/public/${file}`, import.meta.url)), "utf8");
    assert.ok(page.indexOf(`href="${up}face.css"`) > page.indexOf(`href="${up}styles.css"`), file);
    const bar = /<header class="topbar">[^]*?<\/header>/.exec(page)[0];
    assert.deepEqual([...bar.matchAll(/<a [^>]*href="([^"]+)"[^>]*>(?:<svg[^]*?<\/svg>)?([^<]+)/g)].map((m) => [m[1], m[2]]),
      [[up || "./", "Mendby"], [`${up}about.html`, "How it works"], [`${up}price-list.html`, "For contractors"], [`${up}verify/`, "Check a receipt"]], file);
    assert.equal([...bar.matchAll(/aria-current="page"/g)].length, file === "404.html" ? 0 : 1, file);
    assert.doesNotMatch(bar, /top-settings|class="live"/);
  }
  assert.match(index, /<button type="button" id="top-settings">AI model settings<\/button>/);
  for (const [key, words] of [["trial", "AI model ready: Qwen3.8 Flash. No API key needed."], ["set", "Your AI provider is connected."], ["needed", "No AI model connected yet."]]) assert.ok(index.includes(`<span data-for="${key}">${words}</span>`), key);
});

test("under the first screen: a line for the copy's own numbers, which the page has none of, the examples of the day, the line on the copy, who has to agree, what works today without a contractor, that no contractor pays this site, and the ways on; then the building's list", () => {
  const main = /<main class="col-main">[^]*<\/main>/.exec(index)[0].replace(/<\/?b>/g, "");
  const parts = ['id="stale"', '<p id="copy-lead" class="when-empty"></p>', "Real addresses to try today:", 'id="examples"', 'id="source"', "Why an AI assistant on each site?", "Who has to agree before a visit is booked", "You type the most you would pay. No contractor and no tenant's page gets it.",
    "Each contractor's site answers with a sealed, signed offer. Code checks the price, the times and the license.", "The tenant's page says yes or no to exact times. It gets no address and no price.",
    "Works today for every address here: the city's order, its date, a message to your landlord, a job sheet for your own contractor. The visit itself runs on sample contractors until real ones connect.",
    "No contractor pays Mendby. It earns nothing from which offer you take. Of the visits that fit, code picks the one that is done first.",
    '<a href="price-list.html">A contractor? Try your own price list</a>', "For developers:", 'id="plan-bar"', 'id="answer"'];
  const at = parts.map((part) => main.indexOf(part));
  assert.ok(at.every((place, i) => place > (at[i - 1] ?? -1)), parts.filter((_, i) => at[i] <= (at[i - 1] ?? -1)).join());
  // Who a page with an address has come for does not scroll past what is for a first visitor.
  for (const part of ['class="try when-empty"', 'class="yeses when-empty"']) assert.ok(main.includes(part), part);
});

test("the summary of the folded lines: samples, whose model, how many calls the steps have made", () => {
  assert.equal(aboutRunWords({ samples: true, on: "trial model", calls: 7 }), "About this run: sample partners, trial model, 7 model calls");
  assert.equal(aboutRunWords({ samples: true, on: "your AI provider", calls: 1 }), "About this run: sample partners, your AI provider, 1 model call");
  assert.equal(aboutRunWords({ samples: true, on: "trial model", calls: 0 }), "About this run: sample partners, trial model");
  assert.equal(aboutRunWords({ samples: true, on: "", calls: 0 }), "About this run: sample partners");
});

test("the main column ends with the building's list, and the board comes after it there; the chat is in the side column, and last in it", () => {
  assert.match(index, /<main class="col-main">[^]*<p id="plan-bar" hidden><button[^>]* id="plan-list"><\/button><\/p>\s*<div id="answer" aria-live="polite"><\/div>\s*<\/main>/);
  const side = /<aside class="col-side">[^]*?<\/aside>/.exec(index)[0];
  assert.ok(side.indexOf('id="assistant"') > side.indexOf('id="board"'));
  assert.match(side, /<section id="assistant"[^]*<\/section>\s*<\/aside>$/);
});

test("the license check has a page of its own: the form, its script and nothing else; the first page has the way to it at its foot and none of its parts", async () => {
  const page = await readFile(fileURLToPath(new URL("../../dist/test-site-layout/public/license.html", import.meta.url)), "utf8");
  const main = /<main[^]*<\/main>/.exec(page)[0];
  for (const part of ["<h1>Check a contractor license</h1>", '<form id="license-form" autocomplete="off">', 'DCWP license number <input id="license-number" size="16" placeholder="7 digits and -DCWP">', '<input id="license-day" type="date">', '<button type="submit">Check</button>', '<p id="license" role="status"></p>']) assert.ok(main.includes(part), part);
  assert.deepEqual([...page.matchAll(/<script[^>]*>/g)].map((m) => m[0]), ['<script type="module" src="js/license.js">']);
  assert.doesNotMatch(page, /%[A-Z_]+%/);
  const script = await readFile(new URL("../public/js/license.js", import.meta.url), "utf8");
  // The copy of the register and nothing else: no model, no key, no party's site.
  assert.deepEqual([...script.matchAll(/ from "([^"]+)"/g)].map((m) => m[1]), ["./nyc-copy.js", "./open-violations.js", "./site-config.js"]);
  assert.match(script, /copy\.license\(\$\("license-number"\)\.value, \$\("license-day"\)\.value \|\| copy\.today\(\)\)/);
  assert.match(script, /\$\("license"\)\.textContent = r\.text;/);
  assert.match(/<footer[^]*<\/footer>/.exec(index)[0], / · <a href="license\.html">Check a contractor license<\/a> · /);
  const first = await Promise.all(["main.js", "js/board.js", "desk.css"].map((file) => readFile(new URL(`../public/${file}`, import.meta.url), "utf8")));
  for (const text of [index, ...first]) assert.doesNotMatch(text, /licen[cs]e-(?:check|form|number|day|heading)/);
});

test("while the example runs the assistant is off the page, for the keyboard and a screen reader, too; the assistant's section comes back for what the visitor needs in it, and the focus that was there goes to the bar", async () => {
  const css = await readFile(new URL("../public/desk.css", import.meta.url), "utf8");
  assert.match(css, /^body\[data-run\] #assistant:not\(\[data-wanted\]\) \{ display: none; \}$/m);
  assert.match(index, /<header id="run-bar" class="run-bar" tabindex="-1">/);
  const board = await readFile(new URL("../public/js/board.js", import.meta.url), "utf8");
  // The buttons and the line that lead to the model's settings, before they open them; a question in the chat; a card of it; a model that has refused.
  assert.match(board, /closest\?\.\('#run-settings, #open-settings, a\[href="#settings-panel"\]'\)\) Board\.showAssistant\(\); \}, true\);/);
  assert.match(board, /askedInChat\(\) \{\s*this\.showAssistant\(\);/);
  assert.match(board, /if \(beforePlan\) this\.showAssistant\(\);/);
  assert.match(board, /if \(tone === "refusal"\) this\.showAssistant\(\);/);
  // Each run begins without it, and so it is once the run has gone over to the recording.
  assert.match(board, /new MutationObserver\(\(\) => Board\.runChanged\(\)\)\.observe\(document\.body, \{ attributes: true, attributeFilter: \["data-run"\] \}\);/);
});

test("what has left the page is one line until the visitor opens it, whatever the window; in the example no line under the limit says what the card does; the sheet of a site that nobody has asked is empty on a phone alone", async () => {
  const face = await readFile(new URL("../public/js/face.js", import.meta.url), "utf8");
  // Folded once, as the page begins: nothing else there opens or folds it.
  assert.deepEqual(face.match(/#journal"?\)[^;]*;/g), ['#journal").open = false;']);
  assert.doesNotMatch(face, /matchMedia/);
  const css = await readFile(new URL("../public/desk.css", import.meta.url), "utf8");
  assert.match(css, /^body\[data-plan="on"\]\[data-run\] #limit-form \.limit-stays \{ display: none; \}$/m);
  // The lines of a price list before its site is asked: out of sight on a phone alone.
  const rules = css.split("\n").filter((line) => /\[data-untouched\][^{]*\.s-lines/.test(line));
  assert.equal(rules.length, 1);
  const phone = css.lastIndexOf("\n@media ", css.indexOf(rules[0]));
  assert.ok(css.startsWith("\n@media (max-width: 699px) {", phone), css.slice(phone, phone + 40));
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

// The rules of the site's assistants (site/network.mjs), as the runtime puts them before a model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { network } from "../network.mjs";
import { missedDateCost } from "../public/js/nyc-copy.js";

const net = network({ name: "Mendby", networkName: "mendby", partners: [
  { id: "larkspur", role: "contractor", name: "Sample Larkspur Repairs", url: "https://larkspur.example/larkspur_repairs" },
  { id: "tamarack", role: "contractor", name: "Sample Tamarack Repairs", url: "https://tamarack.example/tamarack_repairs" },
  { id: "thriftwell", role: "contractor", name: "Sample Thriftwell Repairs", url: "https://thriftwell.example/thriftwell_repairs" },
  { id: "tenant-door", role: "tenant", name: "Sample tenant page", url: "https://door.example/door_times" }] });
const strings = net.commondefs.replacement_strings;
const [front] = net.tools;
const rules = front.instructions.replace(/\{([A-Za-z0-9_]+)\}/g, (m, key) => strings[key] ?? m);

test("the assistant's rules leave room under the 5,000 characters its builder allows", () => {
  assert.doesNotMatch(rules, /\{[a-z_]+\}/);
  assert.ok(rules.length < 4900, `${rules.length} characters`);
});

test("a date is given as a tool wrote it, and once", () => {
  assert.ok(rules.split("\n").includes("Give a date only as a tool result writes it, once."), rules);
});

test("step 1 names every contractor, as a list is read", () => {
  assert.match(rules, /- Step 1, sealed offers: ask larkspur_repairs, tamarack_repairs and thriftwell_repairs, or when the step is retried, /);
});

// The partner rules of the shared template keep a request under 140 characters; step 1's has the city's order in it.
test("a step's request goes out whole, however long", () => {
  assert.match(strings.partner_rules, /shows the first 140 characters of your request, so keep it shorter/);
  assert.ok(front.instructions.includes("A step message gives each request as “Ask <partner>: <request>”: in your first reply, send every one of them, exactly as given, all at once, and nothing else; call no website tool. "
    + "A step's request may be longer than other requests: still send it whole."), front.instructions);
});

test("a question about prices in the open chat asks no contractor and names the board's button, in the words on it", () => {
  assert.ok(front.instructions.includes("- A message that wants prices or offers but has no “Ask <partner>:” is not a step message, even if it says step 1: call no tool. "
    + "Reply: press Plan the repair, type a limit, then “Ask three contractors”."), front.instructions);
  // What the button says: stepName, tried in scenes.test.js.
  assert.ok(readFileSync(new URL("../public/js/board-words.js", import.meta.url), "utf8").includes("${inWord(asked.length)} contractors`"));
  // A step's message has those words.
  assert.match(readFileSync(new URL("../public/js/repair.js", import.meta.url), "utf8"), /r\.requests\.map\(\(q\) => `Ask \$\{q\.tool\}: \$\{q\.request\}`\)/);
});

// The board has what a missed date can cost under the violation (main.js), and the chat next to it said that this site knows of no penalty.
test("what a missed date can cost: the reader has the board's own line for every class and for a self-closing door, and no other amount, and the assistant repeats it", () => {
  const reader = net.tools.find((t) => t.name === "violation_reader");
  // Violation 19376223 of the city's record.
  const door = missedDateCost({ class: "C", issued: "2026-12-01", work: { type: "general_repair", verdict: "assign" },
    text: "§ 27-2005, 27-2007, 27-2041.1 HMC, §238, § 309; § 107 (2) ( C) MDL AND 28 RCNY §25-171: REPLACE OR REPAIR THE SELF-CLOSING DOORS THAT IS MISSING OR DEFECTIVE HINGES IN THE ENTRANCE LOCATED AT APT 9W, 5th STORY, 1st APARTMENT FROM NORTH AT EAST" }).text;
  assert.match(door, /for a self-closing door\. /);
  const board = [...["A", "B", "C"].map((letter) => missedDateCost(letter).text), door];
  for (const line of board) assert.ok(reader.instructions.split("\n").includes(line), line);
  assert.ok(reader.instructions.trim().endsWith(`but for a violation of class C whose text has the word SELF-CLOSING, this line instead:\n${door}`));
  const amounts = (text) => [...new Set(text.match(/\$[\d,]+/g))].sort();
  assert.deepEqual(amounts(reader.instructions), amounts(board.join(" ")));
  assert.doesNotMatch(rules, /\$\d/, "the assistant itself has no amount to give");
  assert.match(front.instructions, /- Asked what a violation means or a missed date costs, read the one on the page and give violation_reader question, class and text\. Repeat its cost line word for word\./);
  assert.match(rules, /gives no legal advice\./);
  assert.doesNotMatch(rules, /says nothing about what the law/);
});

// Another site that asks this one runs the same rules with one of the actions, open_violations: a model
// that reads the names of the others looks for them and says that it has no tool.
test("the rules name only the action every caller gets; the partner rules, word for word the shared template's, name one more", () => {
  const own = `${front.instructions}\n${strings.grounding_rules}`;
  assert.deepEqual([...new Set(own.match(/website_[a-z_]+\w/g))], ["website_open_violations"]);
  assert.deepEqual(strings.partner_rules.match(/website_[a-z_]+\w/g), ["website_get_case"]);
  assert.match(front.instructions, /When website_open_violations is your only website tool, another site's assistant is asking for its visitor: answer from it and ask no partner, because a repair visit is planned only on the \{site_name\} page itself\./);
});

// The runtime gives a model the action's own description; a reader of the network file, and a checker of it, has only this one.
test("every agent in the network file says what it does, the page's own actions too", () => {
  const missing = net.tools.filter((t) => !/^[A-Z].{20,}\.$/.test(t.function?.description ?? "")).map((t) => t.name);
  assert.deepEqual(missing, []);
  assert.deepEqual(net.tools.slice(2).map((t) => [t.name, t.toolbox]), ["open_violations", "get_case", "get_request", "get_receipt"].map((n) => [`website_${n}`, `website_${n}`]));
});

test("what each of the page's own actions is for stands in its description", () => {
  const actions = readFileSync(new URL("../public/site-actions.js", import.meta.url), "utf8");
  assert.match(actions, /name: "get_request",\s+description: "[^"]*Only for a message that names a step and gives no request\.[^"]*"/);
});

test("a tenant is told of 311 and of the section Is this your home?; the apartment goes into the read", () => {
  assert.ok(front.instructions.includes("- When someone says it is their home or asks where to complain, give the link [311](https://portal.311.nyc.gov/) and the section “Is this your home?” of the About page."), front.instructions);
  assert.match(front.instructions, /call website_open_violations with the address, and with the apartment when the question is about one/);
});

test("the two lines that end a step's message are the ones the board knows", () => {
  const board = readFileSync(new URL("../public/js/board.js", import.meta.url), "utf8");
  for (const line of ["The answers are in. The board shows the result.", "One site did not answer. The board shows which."]) {
    assert.ok(front.instructions.includes(`"${line}"`), line);
    assert.ok(board.includes(`"${line}"`), line);
  }
});

test("get_case names the building whose list is on the page, also before a repair is planned", async () => {
  const actions = readFileSync(new URL("../public/site-actions.js", import.meta.url), "utf8");
  assert.match(actions, /name: "get_case",\s+description: "Read what this page is on: the building whose violations it lists, for a question that names no address, /);
  assert.match(actions, /buildingOnThePage: globalThis\.document\?\.querySelector\("#answer \[data-building\]"\)/, "and answers with no page, as the runtime's checks in Node call it");
  assert.match(readFileSync(new URL("../public/main.js", import.meta.url), "utf8"), /<h2 data-building="\$\{esc\(b\.id\)\}">\$\{esc\(b\.label\)\}<\/h2>/);
});

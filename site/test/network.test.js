// The rules of the site's assistants (site/network.mjs), as the runtime puts them before a model.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { network } from "../network.mjs";
import { missedDateCost } from "../public/js/nyc-copy.js";

const CONTRACTORS = ["Larkspur", "Tamarack", "Thriftwell"].map((name) => ({ id: name.toLowerCase(), role: "contractor", name: `Sample ${name} Repairs`,
  url: `https://${name.toLowerCase()}.example/${name.toLowerCase()}_repairs`, page: `https://${name.toLowerCase()}.example/` }));
const TENANT = { id: "tenant-door", role: "tenant", name: "Sample tenant page", url: "https://door.example/door_times", page: "https://door.example/" };
const net = network({ name: "Mendby", networkName: "mendby", partners: [...CONTRACTORS, TENANT] });
const strings = net.commondefs.replacement_strings;
const [front] = net.tools;
const models = net.tools.filter((t) => t.instructions);
const named = (name) => net.tools.find((t) => t.name === name);
const [contractorAsker, tenantAsker, reader] = ["contractor_asker", "tenant_asker", "violation_reader"].map(named);
const rulesOf = (agent) => agent.instructions.replace(/\{([A-Za-z0-9_]+)\}/g, (m, key) => strings[key] ?? m);
const rules = rulesOf(front);

test("every assistant's rules leave room under the 5,000 characters their builder allows", () => {
  for (const agent of models) {
    assert.doesNotMatch(rulesOf(agent), /\{[a-z_]+\}/);
    assert.ok(rulesOf(agent).length < 4900, `${agent.name}: ${rulesOf(agent).length} characters`);
  }
});

// A small model picks well among a few tools; and the build takes a fourth contractor (MAX_CONTRACTORS in build.mjs).
test("no assistant has more than four tools, with a fourth contractor too, and each has a job of its own", () => {
  assert.deepEqual(models.map((t) => [t.name, t.tools]), [
    ["mendby_assistant", ["violation_reader", "contractor_asker", "tenant_asker", "website_get_case"]],
    ["contractor_asker", CONTRACTORS.map((p) => p.url)],
    ["tenant_asker", [TENANT.url]],
    ["violation_reader", ["website_open_violations"]]]);
  const four = network({ name: "Mendby", networkName: "mendby", partners: [...CONTRACTORS, { ...CONTRACTORS[0], id: "fourth", url: "https://fourth.example/fourth_repairs" }, TENANT] });
  assert.equal(Math.max(...four.tools.map((t) => t.tools?.length ?? 0)), 4);
});

test("a date is given as a tool wrote it, and once", () => {
  for (const agent of models) assert.ok(rulesOf(agent).split("\n").includes("Give a date only as a tool result writes it, once."), agent.name);
});

test("step 1 names every contractor, as a list is read; steps 1 and 3 are the contractors' assistant's, step 2 the tenant's one's", () => {
  assert.match(contractorAsker.instructions, /- Step 1, sealed offers: ask larkspur_repairs, tamarack_repairs and thriftwell_repairs, or when the step is retried, only the contractor the message names\. Step 3, confirm: ask the contractor the request names; /);
  assert.match(tenantAsker.instructions, /- Step 2, the tenant's door: ask door_times\./);
  assert.doesNotMatch(contractorAsker.instructions, /Step 2|door_times/);
  assert.doesNotMatch(tenantAsker.instructions, /Step [13]|_repairs/);
});

// The partner rules of the shared template keep a request under 140 characters; step 1's has the city's order in it.
test("a step's request goes out whole, however long", () => {
  assert.match(strings.partner_rules, /shows the first 140 characters of your request, so keep it shorter/);
  for (const asker of [contractorAsker, tenantAsker]) {
    assert.ok(rulesOf(asker).includes("A message that begins with “Step” is a step of the page's board and gives each request as “Ask <partner>: <request>”: in your first reply, send every one of them, exactly as given, all at once, and nothing else. "
      + "A step's request may be longer than other requests: still send it whole."), asker.name);
  }
  // Every message of a step begins so.
  assert.ok(readFileSync(new URL("../public/js/repair.js", import.meta.url), "utf8").includes('{ 1: "Step 1, sealed offers", 2: "Step 2, the tenant\'s door", 3: "Step 3, confirm" }[step]'));
});

// A real model answered a visitor's question with the line that ends a step, and the contractor's answer was lost.
test("to a visitor's question the answer is the partner's own, not the line that ends a step", () => {
  for (const asker of [contractorAsker, tenantAsker]) {
    assert.ok(rulesOf(asker).trim().split("\n").at(-1).startsWith("A message that does not begin with “Step” is a visitor's question. Ask the partner it names, once, and reply with what that partner answered: "), asker.name);
  }
});

// An answer about a building with 30 open violations, a line for each, was cut off at the trial model's length limit (MAX_TOKENS in lib/site-model.js).
test("of a long list the reader gives eight violations at most, and the totals", () => {
  assert.match(reader.instructions, /at most eight violations, the nearest deadlines ahead first, .+; how many there are in all and how many are overdue; /);
});

test("those who ask the partners cannot read what the page has, and know each site's link", () => {
  for (const [asker, sites] of [[contractorAsker, CONTRACTORS], [tenantAsker, [TENANT]]]) {
    assert.doesNotMatch(rulesOf(asker), /website_[a-z]/);
    for (const { name, page } of sites) assert.ok(asker.instructions.includes(`[${name}](${page})`), name);
  }
});

test("a question about prices in the open chat asks no contractor and names the board's button, in the words on it", () => {
  assert.ok(front.instructions.includes("- A message that wants prices or offers is no question for a contractor's site, even if it says step 1: call no tool. "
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

// Another site that asks this one runs the same rules with one of the actions, open_violations, which the reader has: a model
// that reads the names of the others looks for them and says that it has no tool.
test("the rules name only the action every caller gets, in the reader that has it", () => {
  assert.deepEqual([...new Set(models.map(rulesOf).join("\n").match(/website_[a-z_]+\w/g))], ["website_open_violations"]);
  assert.doesNotMatch(rules, /website_open_violations/);
  assert.match(reader.instructions, /call website_open_violations with the address, and with the apartment when the question is about one\./);
  assert.match(front.instructions, /When you have no website_\* tool, another site's assistant is asking for its visitor: ask violation_reader and no one else, because a repair visit is planned only on the \{site_name\} page itself\./);
});

// What another site's agent reads before it calls: it gets one read of the city's record, so nothing else is promised or shown as a question, and no
// question needs a page that the caller does not have.
test("the public description and the sample questions promise a caller what it gets: the city's violations, and no price, no visit and no payment", () => {
  const { description, sample_queries: asked } = net.metadata;
  for (const words of [description, front.function.description]) {
    assert.match(words, /open housing code violations at a New York City address, or in one apartment there/);
    assert.ok(words.endsWith("epair visit is planned only on this site's own page."), words);
    assert.doesNotMatch(words, /agree a repair visit|contractors|tenant's page/);
  }
  assert.ok(asked.length >= 4 && asked.length <= 6);
  for (const question of asked) {
    assert.match(question, /19 E 109th St|for a class [ABC] violation/, question);
    assert.doesNotMatch(question, /price|contractor|visit|book|pay\b/i, question);
  }
});

// The runtime gives a model the action's own description; a reader of the network file, and a checker of it, has only this one.
test("every agent in the network file says what it does, the page's own actions too", () => {
  const missing = net.tools.filter((t) => !/^[A-Z].{20,}\.$/.test(t.function?.description ?? "")).map((t) => t.name);
  assert.deepEqual(missing, []);
  assert.deepEqual(net.tools.slice(models.length).map((t) => [t.name, t.toolbox]), ["open_violations", "get_case"].map((n) => [`website_${n}`, `website_${n}`]));
  const actions = readFileSync(new URL("../public/site-actions.js", import.meta.url), "utf8");
  assert.deepEqual([...actions.matchAll(/actions\.register\(\{\s+name: "(\w+)"/g)].map(([, name]) => name), ["open_violations", "get_case"], "and the page has these two");
});

test("a tenant is told of 311 and of the section Is this your home?; the apartment goes into the read", () => {
  assert.ok(front.instructions.includes("- When someone says it is their home or asks where to complain, give the link [311](https://portal.311.nyc.gov/) and the section “Is this your home?” of the About page."), front.instructions);
  assert.match(front.instructions, /give violation_reader the question with the address, and with the apartment when it is about one\./);
});

test("the two lines that end a step's message are the ones the board knows", () => {
  const board = readFileSync(new URL("../public/js/board.js", import.meta.url), "utf8");
  for (const line of ["The answers are in. The board shows the result.", "One site did not answer. The board shows which."]) {
    for (const asker of [contractorAsker, tenantAsker]) assert.ok(rulesOf(asker).includes(`"${line}"`), line);
    assert.ok(board.includes(`"${line}"`), line);
  }
});

test("get_case names the building whose list is on the page, also before a repair is planned", async () => {
  const actions = readFileSync(new URL("../public/site-actions.js", import.meta.url), "utf8");
  assert.match(actions, /name: "get_case",\s+description: "Read what this page is on: the building whose violations it lists, for a question that names no address, /);
  assert.match(actions, /buildingOnThePage: globalThis\.document\?\.querySelector\("#answer \[data-building\]"\)/, "and answers with no page, as the runtime's checks in Node call it");
  assert.match(readFileSync(new URL("../public/main.js", import.meta.url), "utf8"), /<h2 data-building="\$\{esc\(b\.id\)\}">\$\{esc\(b\.label\)\}<\/h2>/);
});

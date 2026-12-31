// What each site has got from the page and what it answered, in the finished lines that the assistant of the open chat gives as they stand
// (gotLines in site/public/js/board-words.js, get_case in site-actions.js), and what a contractor's own price list says about an order that it
// has declined (listSays). That a model repeats them is for a run with one.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildSite } from "../build.mjs";

const json = (file) => JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), "utf8"));
const lists = new Map(["larkspur", "tamarack", "thriftwell"].map((id) => [id, json(`parties/sites/${id}/party.json`)]));
const ORDER = "SECURE THE LOOSE UPPER CABINET AT EAST WALL IN THE KITCHEN";
const OFFER = `Sealed offer in BRONX, correct by 2027-01-26, for this city order: ${ORDER}`;
const NO = "We do not do this kind of work. Our price list: Paint and patch, Door repair, Handyman jobs.";
const SHA = "7".repeat(64);
let gotLines, listSays, partners;
before(async () => {
  const out = fileURLToPath(new URL("../../dist/test-site-got/", import.meta.url));
  ({ partners } = await buildSite({ out }));
  ({ gotLines, listSays } = await import(pathToFileURL(`${out}public/js/board-words.js`).href));
});

// The repair on the board, as far as the lines read it.
const deal = (more = {}) => ({ violation: { id: "19546666" }, plans: 2, apartment: "HIDDEN", doorNeeded: true, order: ORDER, partners, offers: new Map(), rejected: new Map(), asked: new Map(), answers: null,
  problems: (id) => (id === "thriftwell" ? [{ kind: "declined", reason: NO }] : []), ...more });
const sent = (party, step, text, more = {}) => ({ plan: 2, party, step, text, leaves: "", back: "", opened: null, ...more });
// A time has a narrow space of its own before AM.
const line = (lines, name) => (lines.find((l) => l.includes(name)) ?? "").replace(/\s/g, " ");
const run = () => [
  sent("larkspur", 1, OFFER, { back: "offer", usd: 204, signed: true }),
  sent("tamarack", 1, OFFER, { back: "offer", usd: 185, signed: true }),
  sent("thriftwell", 1, OFFER, { back: "declined", no: NO }),
  sent("tenant-door", 2, "Is the apartment door open at 2027-01-02T09:00,2027-01-04T15:00?", { back: "answers", answers: { "2027-01-02T09:00": "yes", "2027-01-04T15:00": "no" }, leaves: "2 visit times, the contractors' signed lists" }),
  sent("tamarack", 3, `Book window 2027-01-02T09:00 of offer TM-4ZHB, receipt hash ${SHA}.`, { back: "booked", code: "TMB-B28E02", leaves: "your address, the apartment (number hidden), the city's number and text, the visit time, the tenant's signed answers" }),
];

test("every site has one line: the text it was sent, word for word, what was not sent to it, and its answer", () => {
  const lines = gotLines(deal(), run(), lists);
  assert.equal(lines.length, 4);
  assert.equal(line(lines, "Larkspur"), `Larkspur Repairs' site got this text and nothing else: “${OFFER}”. Not sent to it: your address, your apartment, your limit, your name. It answered with a signed offer of $204.`);
  assert.equal(line(lines, "Thriftwell"), `Thriftwell Repairs' site got this text and nothing else: “${OFFER}”. Not sent to it: your address, your apartment, your limit, your name. It declined in these words: “${NO}” It gave no other reason. Its price list says “no cabinets”.`);
  assert.equal(line(lines, "Tamarack"), `For the offer Tamarack Repairs' site got this text: “${OFFER}”. Not sent with it: your address, your apartment, your limit, your name. It answered with a signed offer of $185. `
    + `For the booking it got this text: “Book window 2027-01-02T09:00 of offer TM-4ZHB, receipt hash ${SHA}.”, and once you opened its window: your address, the apartment (number hidden), the city's number and text, the visit time, the tenant's signed answers. `
    + "Not sent to it: your limit, the other offers. Your contact details you confirmed in that window yourself. It booked the visit: TMB-B28E02.");
  assert.equal(line(lines, "The tenant's page"), "The tenant's page got this text: “Is the apartment door open at 2027-01-02T09:00,2027-01-04T15:00?”, and the contractors' signed lists of these times. "
    + "Not sent to it: the address, the apartment, the prices, your limit. It answered yes to Sat, Jan 2, 9 AM, no to Mon, Jan 4, 3 PM.");
  // No line has what a model made up when it was left to tell this itself: the page's own word for the kind of work.
  assert.doesNotMatch(lines.join(" "), /General repair|because/i);
});

test("a site that has got nothing, one that was declined, one that has not answered, a window that was not opened, a text of the open chat", () => {
  assert.deepEqual(gotLines({ violation: null }, []), ["No other site has got anything from this page."]);
  const none = gotLines(deal({ asked: new Map([["larkspur", "declined"]]) }), []);
  assert.equal(line(none, "Larkspur"), "Larkspur Repairs' site has got nothing for this repair: you declined its request.");
  assert.equal(line(none, "Tamarack"), "Tamarack Repairs' site has got nothing for this repair.");
  assert.equal(line(gotLines(deal({ doorNeeded: false, apartment: "" }), []), "The tenant's page"), "The tenant's page has got nothing for this repair: there is no apartment door to ask about.");
  assert.match(line(gotLines(deal(), [sent("larkspur", 1, OFFER)]), "Larkspur"), / It has not answered yet\.$/);
  assert.match(line(gotLines(deal(), [sent("larkspur", 1, OFFER, { back: "failed" })]), "Larkspur"), / No answer came back that this page could take\.$/);
  const [, , , , book] = run();
  const closed = line(gotLines(deal(), [{ ...book, back: "failed", opened: false }]), "Tamarack");
  assert.match(closed, /^Tamarack Repairs' site got this text: “Book window .+”\. Its window was not opened, so your address did not go to it\. It booked nothing\.$/);
  assert.equal(line(gotLines(deal(), [sent("larkspur", null, "Which days are you free?", { back: "chat" })]), "Larkspur"), "Larkspur Repairs' site got this text: “Which days are you free?”.");
  const waits = line(gotLines(deal(), [{ ...book, back: "", code: null }]), "Tamarack");
  assert.match(waits, /”, and once you open its window it gets: your address, .+\. Not sent to it: your limit, the other offers\. It has not answered yet\.$/, "nothing of it has gone before the window opens");
  // A step pressed again: every text that went is told, and the answer is the one that came.
  const [first, , , door] = run();
  assert.equal(line(gotLines(deal(), [{ ...first, back: "failed" }, first]), "Larkspur").split(". Not")[0], `Larkspur Repairs' site got this text 2 times and nothing else: “${OFFER}”`);
  assert.match(line(gotLines(deal(), [first, { ...first, back: "failed" }]), "Larkspur"), / It answered with a signed offer of \$204\.$/);
  const later = "Is the apartment door open at 2027-01-06T09:00?";
  assert.ok(line(gotLines(deal(), [door, { ...door, text: later, answers: { "2027-01-06T09:00": "yes" } }]), "The tenant's page").startsWith(`The tenant's page got these 2 texts: “${door.text}”, “${later}”, and the contractors' signed lists of these times.`));
  assert.match(line(gotLines(deal(), [{ ...book, back: "failed", opened: true }, { ...book, back: "failed", opened: false }]), "Tamarack"), / got this text 2 times: “Book .+”, and once you opened its window: your address, .+ It booked nothing\.$/, "it has the address from the first time");
  // The open chat, with no repair planned, and a text of it that booked the picked visit.
  assert.deepEqual(gotLines({ violation: null, partners }, [sent("larkspur", null, "Which days are you free?", { plan: 0, back: "chat" })]), ["Larkspur Repairs' site got this text: “Which days are you free?”."]);
  assert.equal(line(gotLines(deal(), [sent("tamarack", null, `Book ${SHA}`, { back: "booked", code: "TMB-B28E02" })]), "Tamarack"),
    `Tamarack Repairs' site got this text: “Book ${SHA}”, and once you opened its window your address and what its card named. It booked the visit: TMB-B28E02.`);
  // Of a violation of the whole building there is no apartment to speak of.
  assert.match(line(gotLines(deal({ apartment: "" }), [run()[0]]), "Larkspur"), /Not sent to it: your address, your limit, your name\./);
});

test("answers from before the page was loaded again, and requests of a repair that was planned before, are said to be such", () => {
  const back = gotLines(deal({ offers: new Map([["larkspur", {}]]), answers: { "2027-01-02T09:00": "yes" } }), []);
  for (const name of ["Larkspur Repairs' site", "The tenant's page"]) assert.equal(line(back, name), `${name} answered before this page was loaded again, and the text that it got then is not kept here.`);
  const [first, second] = run();
  const lines = gotLines(deal(), [{ ...first, plan: 1 }, second], lists);
  assert.equal(line(lines, "Larkspur"), "Larkspur Repairs' site has got nothing for this repair.");
  assert.equal(lines.at(-1), "For repairs planned before this one 1 request went out; these lines are not about it.");
});

test("a no and the words of the contractor's own price list next to it: only of one that declined, and only words that stand there", () => {
  assert.equal(listSays(deal(), "thriftwell", lists.get("thriftwell")), "Its price list says “no cabinets”.");
  assert.equal(listSays(deal(), "thriftwell", undefined), "", "its list has not been read yet");
  assert.equal(listSays(deal(), "larkspur", lists.get("larkspur")), "", "it has made an offer");
  assert.equal(listSays(deal({ order: "REPAIR THE ROOF SO THAT IT WILL NOT LEAK" }), "thriftwell", lists.get("thriftwell")), "", "its list says nothing about roofs");
  assert.equal(listSays(deal({ order: null }), "thriftwell", lists.get("thriftwell")), "");
});

test("the assistant reads the lines first of all on the repair, and is told to give them word for word", () => {
  const actions = readFileSync(new URL("../public/site-actions.js", import.meta.url), "utf8");
  assert.match(actions, /name: "get_case",\s+description: "[^"]*asked what was sent, what a site has or knows, or why it declined, give the lines asked about word for word, and add no other account or reason: what this page itself has of the violation no site was asked about\. Changes nothing\."/);
  assert.ok(readFileSync(new URL("../network.mjs", import.meta.url), "utf8").includes("- Asked what a site got or why it declined: its line alone, word for word.\n"));
  assert.match(actions, /whatEachSiteGot: gotLines\(repair, requests, priceLists\), \.\.\.repair\.view\(\)/);
  // The page keeps what went out as it went, live only: the recorded run sends nothing.
  const board = readFileSync(new URL("../public/js/board.js", import.meta.url), "utf8");
  assert.match(board, /const request = \{ id, step, live, plan: repair\.plans, [^}]*party: partner\.id, text, leaves: says \?\? "" \};\s+this\.letOut\.set\(partner\.id, request\);\s+if \(live\) \{\s+requests\.push\(request\);/);
});

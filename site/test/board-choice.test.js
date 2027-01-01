// The board's words on what the owner may choose and on what an offer promises: how long the work takes, a second visit,
// a visit after the deadline, another offer taken in place of the picked one. The data are as js/repair.js gives
// them (its own tests work them out); that the board shows each line in its state, and that the buttons do what
// they say, is for a browser: scenario/run.mjs.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildSite } from "../build.mjs";

let words, pickVisits, readRefusal;
before(async () => {
  const out = fileURLToPath(new URL("../../dist/test-site-choice/", import.meta.url));
  await buildSite({ out });
  const load = (file) => import(pathToFileURL(`${out}public/js/${file}`).href);
  words = await load("board-words.js");
  ({ pickVisits } = await load("nyc-copy.js"));
  ({ readRefusal } = await load("provider-refusal.js"));
});
const shown = (text) => text.replaceAll("\u00a0", " ");
const today = "2026-12-25";

// The names and the notes of a price list, as a contractor's site publishes them (parties/sites/*/party.json).
const LISTS = new Map([["larkspur", { tradeNames: { plaster_paint: "Plaster and paint" }, tradeNotes: { plaster_paint: "walls and ceilings, and painting of any surface" } }],
  ["tamarack", { tradeNames: { walls_ceilings: "Walls and ceilings" }, tradeNotes: {} }]]);

test("an offer's row: the line of the contractor's own price list that its assistant read the city's order as, by its name there; one visit and its hours, or a first visit and the days until a second one", () => {
  const { lengthWords, readAsWords } = words;
  assert.equal(`${readAsWords({ trade: "walls_ceilings" }, LISTS.get("tamarack"))} · ${lengthWords({ hours: 3, finishDays: 0 })}`, "Read as its “Walls and ceilings” · one visit, 3 hours");
  // With no name, or no list, its code.
  for (const list of [undefined, { tradeNames: {}, tradeNotes: {} }, LISTS.get("larkspur")]) assert.equal(readAsWords({ trade: "walls_ceilings" }, list), "Read as its “Walls ceilings”");
  assert.equal(readAsWords({ trade: "handyman" }), "Read as its “Handyman”");
  // Somebody else's text: one line, and nothing in it turns the line around.
  assert.equal(readAsWords({ trade: "a" }, { tradeNames: { a: "Roofs\n\u202eand" } }), "Read as its “Roofs\ufffd\ufffdand”");
  assert.equal(lengthWords({ hours: 1, finishDays: 0 }), "one visit, 1 hour");
  assert.equal(lengthWords({ hours: 2, finishDays: 2 }), "first of two visits, 2 hours; the second, 2 days later");
  assert.equal(lengthWords({ hours: 2, finishDays: 1 }), "first of two visits, 2 hours; the second, 1 day later");
});

test("the city's order over the rows, and under a picked visit next to the line it was read as, with what belongs to that line; and what the owner is to do with the two", () => {
  const { CHECK_THE_LINE, compareWords, orderWords } = words;
  assert.equal(orderWords("PAINT THE CEILING"), "The city's order, as each contractor gets it: “PAINT THE CEILING”");
  const says = (trade, list) => compareWords("PAINT THE CEILING", { name: "Sample Larkspur Repairs", trade }, list);
  assert.deepEqual(says("plaster_paint", LISTS.get("larkspur")), ["The city ordered: “PAINT THE CEILING”",
    "Larkspur Repairs' assistant read this as its “Plaster and paint”: walls and ceilings, and painting of any surface."]);
  for (const list of [undefined, LISTS.get("larkspur")]) assert.equal(says("roof_leaks", list)[1], "Larkspur Repairs' assistant read this as its “Roof leaks”.");
  assert.equal(CHECK_THE_LINE, "An assistant can read an order wrong or only in part. If the city's order asks for more than this line, the visit does not finish it: ask the contractor before you confirm.");
});

test("a contractor's sheet: what plain word matching would have picked there, and next to a no; on how many lists it goes another way, with the numbers of the count", async () => {
  const { disagreeWords, READINGS, wordMatchWords } = words;
  assert.equal(wordMatchWords("walls_ceilings", { tradeNames: { walls_ceilings: "Walls and ceilings" } }), "Plain word matching would have picked “Walls and ceilings”.");
  assert.equal(wordMatchWords("paint_and_patch", undefined, { declined: true }), "Plain word matching would have priced it as “Paint and patch”.");
  assert.equal(disagreeWords(2, 3), "Plain word matching and the assistants disagree on 2 of 3 price lists here.");
  const { wordMatching, assistants } = JSON.parse(await readFile(new URL("../../data/readings/result.json", import.meta.url), "utf8"));
  assert.equal(READINGS, `${wordMatching.right} against ${assistants.right} of ${assistants.of} orders`);
});

test("how far the readings can be trusted: a line in sight under the sheets as soon as a visit is picked, by the count of 300 orders; folded, whose count it is, and no more said of the code than it checks", async () => {
  const [index, board, result] = await Promise.all(["../../dist/test-site-choice/public/index.html", "../public/js/board.js", "../../data/readings/result.json"].map((file) => readFile(new URL(file, import.meta.url), "utf8")));
  const { assistants, model } = JSON.parse(result);
  const count = `${assistants.right} of ${assistants.of}`;
  assert.ok(index.includes(`<p id="how-sure" hidden>How sure? <a href="about.html#how-well">${count}</a> test orders read right.</p>`));
  assert.ok(index.includes(`<p id="how-sure-why">On the trial model the three sample sites read ${count} test orders right, on all three price lists. This reading may be wrong all the same: code checks prices, times and licenses, not the reading. Compare it with the order.</p>`));
  assert.ok(index.indexOf('id="contractor-cards"') < index.indexOf('id="how-sure"') && index.indexOf('<details id="how-read"') < index.indexOf('id="how-sure-why"'));
  assert.match(board, /\$\("#how-sure"\)\.hidden = fold\.hidden \|\| !v\.visit;/);
  assert.equal(model, (await import("../lib/site-model.js")).MODEL);
});

test("a live run: the limit typed for the visitor, and an example of the day in place of the recorded violation", () => {
  const { limitName, liveInstead, liveLimit } = words;
  assert.equal(liveLimit(150), "Example limit: $150. You can change it.");
  assert.deepEqual([true, false].map(limitName), ["Example limit for this repair, USD", "Your limit for this repair, USD"]);
  assert.equal(liveInstead(true), "Live on today's example of the same kind: the recorded order has left the city's list.");
  assert.equal(liveInstead(false), "Live on today's example: the recorded order has left the city's list.");
});

test("an address as people write it", () => {
  const { shortAddress } = words;
  assert.equal(shortAddress({ address: { housenumber: "705", streetname: "GERARD AVENUE" }, label: "705 GERARD AVENUE, Bronx 10451" }), "705 Gerard Ave, Bronx");
  assert.equal(shortAddress({ address: { housenumber: "19", streetname: "EAST 109 STREET" }, label: "19-21 EAST 109 STREET, Manhattan 10029" }), "19 E 109th St, Manhattan");
});

test("an offer's license in a line, without its number: until when it is good, and in whose register that stands, as the page looks it up", async () => {
  const { licenseLine } = words;
  const active = { number: "SAMPLE-HIC-1001", status: "Active", expires: "2027-09-30", register: "sample register, not the city register" };
  const city = "copy of the city register (DCWP)";
  assert.equal(licenseLine(active, { today }), "License active until Sep 30, 2027 · sample register");
  assert.equal(licenseLine({ ...active, register: city }, { today }), "License active until Sep 30, 2027 · city register");
  assert.equal(licenseLine({ ...active, status: "Ready for Renewal", expires: null }, { today }), "License ready for renewal · sample register");
  // The names are the page's own, for the two places where it looks.
  const page = await readFile(new URL("../public/js/page.js", import.meta.url), "utf8");
  for (const register of [active.register, city]) assert.ok(page.includes(`register: "${register}"`), register);
});

test("under an answer: in how many seconds it came, or the day of the recording, and that its site signed it", () => {
  const { tookWords } = words;
  assert.equal(tookWords(6.2, { signed: true }), "answered in 6.2 s · signed");
  assert.equal(tookWords(11), "answered in 11.0 s");
  assert.equal(tookWords(null, { recorded: "2026-12-26", signed: true }), "recorded Dec 26 · signed");
  assert.equal(tookWords(null, { recorded: "2026-12-26" }), "recorded Dec 26");
});

test("the tenant's answers in a line: how long a visit its yes covers, when there is one, and that its page signed them", () => {
  const { doorTerms } = words;
  const [yes, no] = [{ "2026-12-28T09:00": "no", "2026-12-28T13:00": "yes" }, { "2026-12-28T09:00": "no" }];
  assert.equal(doorTerms(yes, 4, true), "Yes to visits of up to 4 hours · signed");
  assert.equal(doorTerms(yes, 1, false), "Yes to visits of up to 1 hour");
  assert.equal(doorTerms(no, 4, true), "Signed");
  assert.equal(doorTerms(no, 4, false), "");
});

test("a violation's title: the name the copy has for its kind of work, when it has one", () => {
  const violation = { work: { type: "general_repair", label: "General repair" }, text: "REPAIR THE SMOKE DETECTOR", apartment: "4B", plan: { offered: true, reason: null } };
  assert.equal(words.violationTitle(violation), "General repair · Apartment 4B");
  assert.equal(words.violationTitle({ ...violation, work: { ...violation.work, title: "Smoke and CO detectors" } }), "Smoke and CO detectors · Apartment 4B");
});

test("an offer next to the picked one that needs a second visit says so before its day and its price", () => {
  const other = { contractor: "Sample Tamarack Repairs", window: "2026-12-31T14:00", usd: 219, finishDays: 2, laterDays: 5, lessUsd: 71, limitBelow: 290, behind: null };
  const says = (over) => shown(words.alsoFitsWords({ ...other, ...over }, "2026-12-28T13:00"));
  assert.equal(says({}), "Also fits: Tamarack Repairs, Thu, Dec 31, 2 PM, $219 — needs a second visit, done 5 days later by its offer, $71 less.");
  assert.equal(says({ laterDays: 0 }), "Also fits: Tamarack Repairs, Thu, Dec 31, 2 PM, $219 — needs a second visit, done the same day by its offer, $71 less.");
  assert.equal(says({ finishDays: 0 }), "Also fits: Tamarack Repairs, Thu, Dec 31, 2 PM, $219 — 5 days later, $71 less.");
  assert.equal(says({ usd: 290, lessUsd: 0, limitBelow: null }), "Also fits: Tamarack Repairs, Thu, Dec 31, 2 PM, $290 — needs a second visit, later and no cheaper, so the code never picks it.");
});

test("a second visit is said only of an offer that has one, and of the tenant only where the tenant's door was asked about", () => {
  const { secondVisitWords } = words;
  const contractor = "Sample Tamarack Repairs";
  assert.equal(secondVisitWords({ contractor, finishDays: 2 }, true),
    "Second visit: not booked here, and the tenant was not asked about it. Tamarack Repairs agrees its time with the tenant at the first visit.");
  assert.equal(secondVisitWords({ contractor, finishDays: 2 }, false), "Second visit: not booked here. Tamarack Repairs agrees its time at the first visit.");
  assert.equal(secondVisitWords({ contractor, finishDays: 0 }, true), "");
});

test("the owner's yes: the day of the visit next to the deadline; a visit after it, with why; one the owner took; that the work is finished is only said as what the contractor's site signed", () => {
  const visit = { contractor: "Sample Tamarack Repairs", priceUsd: 175, window:"2026-12-28T09:00", finishDays: 0, finishedOn: "2026-12-28", deadlines: [{ spareDays: 7 }], late: null, taken: false };
  const says = (over, limit = 300) => words.ownerYes({ ...visit, ...over }, limit);
  assert.equal(says({}), "Yes: $175 is within your limit of $300, and the visit is on Mon, Dec 28, 7 days before the deadline.");
  const second = { window: "2026-12-31T09:00", finishDays: 2, finishedOn: "2027-01-02" };
  // A day that hangs on a second visit is the contractor's word, whatever is left until the deadline: nobody has agreed that visit.
  const ITS_WORD = "Yes: $175 is within your limit of $300. Tamarack Repairs' site signed that the work is finished on Sat, Jan 2, on a second visit that is not agreed here.";
  for (const deadline of [{ spareDays: 25 }, { spareDays: 0 }, { overdueDays: 3 }]) assert.equal(says({ ...second, deadlines: [deadline] }), ITS_WORD);
  // Nothing is said of a signature that this browser cannot check.
  assert.equal(words.ownerYes({ ...visit, ...second }, 300, { signed: false }), ITS_WORD.replace("Repairs' site signed that", "Repairs says"));
  // The deadline had passed already: no claim to be the earliest when it is not one visit, or not the code's pick.
  assert.equal(says({ deadlines: [{ overdueDays: 3 }] }), "Yes: $175 is within your limit of $300, and this is the earliest visit.");
  assert.equal(says({ taken: true, deadlines: [{ overdueDays: 3 }] }), "Yes: $175 is within your limit of $300, and the visit is on Mon, Dec 28.");
  // After the deadline there is none among the receipt's own.
  const late = (reason, over = {}) => says({ deadlines: [], late: { reason, date: "2026-12-26", laterDays: 2 }, ...over });
  assert.equal(late("offers"), "Yes: $175 is within your limit of $300. No offered time was by the deadline; you took the earliest, on Mon, Dec 28, 2 days late.");
  // A dearer offer may have had a time by the deadline.
  for (const reason of ["door", "unusable"]) {
    assert.equal(late(reason), "Yes: $175 is within your limit of $300. No visit within your limit was possible by the deadline; you took the earliest, on Mon, Dec 28, 2 days late.");
  }
  assert.equal(late("door", { taken: true, finishedOn: "2027-01-04", late: { reason: "door", date: "2026-12-26", laterDays: 9 } }),
    "Yes: $175 is within your limit of $300. No visit within your limit was possible by the deadline; you took this one, on Mon, Jan 4, 9 days late.");
  assert.equal(late("door", { ...second, late: { reason: "door", date: "2026-12-30", laterDays: 3 } }),
    "Yes: $175 is within your limit of $300. No visit within your limit was possible by the deadline; you took the earliest. Tamarack Repairs' site signed that the work is finished on Sat, Jan 2, 3 days late, on a second visit that is not agreed here.");
});

test("no visit by the deadline: why, and when the earliest other one is done by its offer; the other reasons stand after it", () => {
  const offers = new Map([["thriftwell", { offerId: "TW-1", name: "Sample Thriftwell Repairs", finishDays: 0 }], ["tamarack", { offerId: "TM-1", name: "Sample Tamarack Repairs", finishDays: 2 }]]);
  const repair = { today: () => today, offers, violation: { correctBy: "2026-12-26" }, answers: { "2026-12-26T09:00": "no", "2026-12-26T13:00": "no" }, later: [] };
  const late = (reason, laterDays = 2) => ({ reason, date: "2026-12-26", finishedOn: "2026-12-28", laterDays });
  const says = (outcome, silent) => words.outcomeWords({ gaps: [], facts: [], late: null, ...outcome }, repair, silent);
  const deadline = { kind: "deadline", laterDays: 2 };
  const OFFERS = "No offered time is by the deadline (Sat, Dec 26). By its offer the earliest is done on Mon, Dec 28, 2 days late.";
  assert.equal(says({ gaps: [deadline], late: late("offers") }), OFFERS);
  assert.equal(says({ gaps: [deadline], late: late("offers", 1) }), OFFERS.replace("2 days late", "1 day late"));
  const shut = { kind: "access", reason: "no", windows: Object.keys(repair.answers) };
  assert.equal(says({ facts: [shut], late: late("door") }),
    "The tenant's door is not open at any offered time by the deadline (Sat, Dec 26). By its offer the earliest other visit is done on Mon, Dec 28, 2 days late.");
  const expired = { kind: "credential", offer: "TW-1", status: "Expired", expires: "2026-11-15" };
  assert.equal(says({ gaps: [{ kind: "maxPrice", raiseUsd: 10 }, deadline], facts: [expired], late: late("unusable") }),
    "No usable offer has a time by the deadline (Sat, Dec 26). By its offer the earliest is done on Mon, Dec 28, 2 days late. Raise your limit by $10 and an offer fits. Thriftwell Repairs: its license expired on Nov 15.");
  assert.equal(says({ gaps: [deadline], late: late("offers") }, ["Larkspur Repairs"]), `Larkspur Repairs did not answer. ${OFFERS}`);
  // Every later time is further ahead than the tenant's page answers: nothing to take.
  repair.lateReason = () => "offers";
  assert.equal(says({ gaps: [deadline] }), "No visit fits yet. No offered time is by the deadline (Sat, Dec 26).");
  repair.lateReason = () => "unusable";
  assert.equal(says({ gaps: [deadline] }), "No visit fits yet. No usable offer has a time by the deadline (Sat, Dec 26).");
  assert.equal(says({ facts: [shut] }), "No visit fits yet. The tenant's page said no to all 2 times we asked about.");
  assert.deepEqual([1, 2].map((laterDays) => words.takeLateWords({ laterDays })), ["Take the earliest visit, 1 day late", "Take the earliest visit, 2 days late"]);
});

test("the tenant's page refused the times within the limit, and a dearer offer has others by the deadline: what was asked, what was not, and a button for each limit that helps", () => {
  const { helpfulLimits, setLimitWords } = words;
  const offers = new Map([["tamarack", { offerId: "TM-1", name: "Sample Tamarack Repairs", finishDays: 0 }], ["larkspur", { offerId: "LK-1", name: "Sample Larkspur Repairs", finishDays: 0 }]]);
  const repair = { today: () => today, offers, ownerLimit: 250, violation: { correctBy: "2026-12-30" }, answers: { "2026-12-30T10:00": "no" }, later: [], nameOf: () => "Sample Larkspur Repairs", lateReason: () => "door" };
  const over = { party: "larkspur", usd: 265, raiseUsd: 15, refused: 1 };
  const late = { reason: "door", date: "2026-12-30", finishedOn: "2026-12-31", laterDays: 1, over };
  const facts = [{ kind: "access", reason: "no", windows: ["2026-12-30T10:00"] }];
  const says = (outcome) => words.outcomeWords({ gaps: [], facts, late: null, over, ...outcome }, repair);
  const UNASKED = "Larkspur Repairs has times by the deadline at $265, $15 over your limit; the tenant has not been asked about them.";
  const ONE = `The tenant's page said no to the one time by the deadline within your limit. ${UNASKED}`;
  assert.equal(says({}), `No visit fits yet. ${ONE}`);
  assert.equal(says({ late }), `${ONE} By its offer the earliest other visit within your limit is done on Thu, Dec 31, 1 day late.`);
  assert.equal(says({ over: { ...over, refused: 3 }, gaps: [{ kind: "deadline" }] }), `No visit fits yet. The tenant's page said no to all 3 times by the deadline within your limit. ${UNASKED}`);
  // A yes only for shorter visits is no "no".
  assert.equal(says({ over: { ...over, refused: null }, facts: [{ kind: "access", reason: "too-long", maxHours: 2, windows: ["2026-12-30T10:00"] }] }),
    `No visit fits yet. ${UNASKED} The tenant's page said yes only to visits of up to 2 hours, and the visits offered at those times take longer.`);
  assert.equal(says({ shut: true }), `${ONE} The tenant's door is not open at any later offered time either. The contractors offer new times on another day: ask them again then.`);
  assert.doesNotMatch(says({ late }) + says({}), /The tenant's door is not open at any offered time by the deadline/);
  // The buttons: the limit of each line, the unasked offer's first, none twice.
  assert.deepEqual(helpfulLimits({ over, gaps: [{ kind: "maxPrice", raiseUsd: 40.5 }, { kind: "deadline" }, { kind: "maxPrice", raiseUsd: 15 }] }, repair), [265, 290.5]);
  assert.deepEqual(helpfulLimits({ over: null, gaps: [] }, repair), []);
  assert.equal(setLimitWords(265), "Set limit to $265");
  // In the tenant's row, too, the no is to the times it was asked about.
  assert.equal(words.doorWords({ receipt: null, outcome: { facts, over }, later: [] }), "No to these times");
  assert.equal(words.doorWords({ receipt: null, outcome: { facts, over: null, gaps: [{ kind: "maxPrice", raiseUsd: 40 }] }, later: [] }), "No to these times", "a dearer offer has others");
  assert.equal(words.doorWords({ receipt: null, outcome: { facts, over: null, gaps: [{ kind: "deadline" }] }, later: [] }), "No: none of the offered times works");
});

test("on the way to the visit: the contractors left out, each with why, and the times the tenant's door is shut; nothing when nothing was in the way", () => {
  const contractors = [["larkspur", "Larkspur"], ["tamarack", "Tamarack"], ["thriftwell", "Thriftwell"]].map(([id, name]) => ({ id, name: `Sample ${name} Repairs` }));
  const says = (problems, answers, silent) => words.onTheWayWords({ today: () => today, contractors, problems: (id) => problems[id] ?? [], answers, offers: new Map() }, silent);
  const expired = { kind: "license", status: "Expired", expires: "2026-11-15" };
  const six = Object.fromEntries(["no", "yes", "no", "no", "yes", "no"].map((a, i) => [`2026-12-${26 + i}T09:00`, a]));
  assert.equal(says({ thriftwell: [expired] }, six), "Before this visit was picked: Thriftwell Repairs left out (license expired Nov 15); the tenant's door shut at 4 of 6 times.");
  assert.equal(says({ thriftwell: [expired, { kind: "price", usd: 310, limit: 300 }], larkspur: [{ kind: "changed" }] }, null),
    "Before this visit was picked: Larkspur Repairs left out (offer refused); Thriftwell Repairs left out (license expired Nov 15, over your limit).");
  assert.equal(says({ larkspur: [{ kind: "deadline", date: "2026-12-30" }] }, null, new Set(["tamarack"])), "Before this visit was picked: Larkspur Repairs left out (no time by the deadline); Tamarack Repairs left out (no answer).");
  assert.equal(says({ larkspur: [{ kind: "license", reason: "not-found" }] }, { "2026-12-26T09:00": "yes" }), "Before this visit was picked: Larkspur Repairs left out (license not in the register).");
  assert.equal(says({}, { "2026-12-26T09:00": "yes" }), "");
});

test("a folded row in a line: the kind of work by the contractor's price list, the price and what became of the offer, or why there is none to use; and to how many times the tenant's page said yes", () => {
  const contractors = ["larkspur", "tamarack", "thriftwell"].map((id) => ({ id }));
  const offers = new Map([["larkspur", { offerId: "L1", trade: "plaster_paint", usd: 290 }], ["tamarack", { offerId: "T1", trade: "walls_ceilings", usd: 219 }], ["thriftwell", { offerId: "W1", trade: "paint_and_patch", usd: 235 }]]);
  const expired = { kind: "license", status: "Expired", expires: "2026-11-15" };
  const six = Object.fromEntries(["no", "yes", "no", "no", "yes", "no"].map((a, i) => [`2026-12-${26 + i}T09:00`, a]));
  const says = (id, { problems = {}, times = {}, rejected = [], asked = {}, booking = null, late = null, ...more } = {}, state = {}) => words.foldedWords({ today: () => today, contractors, tenant: { id: "tenant-door" }, offers, doorNeeded: true, doorWindows: Object.keys(six), answers: six, booking,
    problems: (p) => problems[p] ?? [], usableWindows: (p) => times[p] ?? ["2026-12-27T09:00"], rejected: new Map(rejected.map((p) => [p, "why"])), asked: new Map(Object.entries(asked)), ...more }, id,
  { visit: { offerId: "L1", late }, fits: ["tamarack"], lists: LISTS, ...state });
  assert.equal(says("larkspur"), "“Plaster and paint” · $290 · picked");
  assert.equal(says("tamarack"), "“Walls and ceilings” · $219 · also fits");
  assert.equal(says("thriftwell", { problems: { thriftwell: [expired] } }), "“Paint and patch” · not usable: license expired Nov 15");
  assert.equal(says("tenant-door"), "yes to 2 of 6 times");
  // The picked visit misses the deadline, the owner has passed an offer over, the visit is booked, on the next day too.
  assert.equal(says("larkspur", { late: { laterDays: 3 } }), "“Plaster and paint” · $290 · picked, 3 days late");
  assert.equal(says("larkspur", { late: { laterDays: 1 }, booking: { reference: "LKB-1" }, problems: { larkspur: [{ kind: "expired" }] } }), "“Plaster and paint” · $290 · booked, 1 day late");
  assert.equal(says("tamarack", {}, { fits: [], over: "tamarack" }), "“Walls and ceilings” · $219 · passed over");
  // Offers that can be used, and the tenant's page leaves them no time.
  assert.equal(says("tamarack", { times: { tamarack: ["2026-12-26T09:00", "2026-12-28T09:00"] } }, { fits: [] }), "“Walls and ceilings” · $219 · tenant's door shut at its times");
  assert.equal(says("tamarack", { times: { tamarack: ["2026-12-26T09:00", "2027-01-02T09:00"] } }, { fits: [] }), "“Walls and ceilings” · $219 · tenant not asked about its times");
  assert.equal(says("tamarack", {}, { fits: [] }), "“Walls and ceilings” · $219 · visit longer than the tenant's yes");
  // With no visit left within the limit.
  assert.equal(says("larkspur", { problems: { larkspur: [{ kind: "price", usd: 290, limit: 200 }] } }, { visit: null, fits: [] }), "“Plaster and paint” · $290 · over your limit");
  assert.equal(says("larkspur", { problems: { larkspur: [expired, { kind: "price", usd: 290, limit: 200 }] } }, { visit: null, fits: [] }), "“Plaster and paint” · not usable: license expired Nov 15, over your limit");
  // No offer on the board.
  const none = (more, state) => says("tamarack", { offers: new Map(), ...more }, state);
  assert.equal(none({ problems: { tamarack: [{ kind: "signature" }] } }), "offer refused");
  assert.equal(none({ problems: { tamarack: [{ kind: "declined", reason: "Not our work." }] } }), "declined");
  assert.equal(none({ asked: { tamarack: "declined" } }), "you declined");
  assert.equal(none({}, { questions: new Map([["tamarack", "“Which floor?”"]]) }), "asked a question");
  assert.equal(none({}, { silent: new Set(["tamarack"]) }), "no answer");
  assert.equal(none({ asked: { tamarack: "allowed" } }), "no price", "it has answered with something else");
  assert.equal(none({}), "not asked");
  assert.equal(says("tenant-door", { doorNeeded: false, answers: null }), "not needed");
  assert.equal(says("tenant-door", { answers: { "2026-12-26T09:00": "yes" } }), "yes to 1 of 1 time");
  assert.equal(says("tenant-door", { answers: null, rejected: ["tenant-door"] }), "answer refused");
  assert.equal(says("tenant-door", { answers: null }), "not asked");
  assert.equal(says("tenant-door", { answers: null, doorWindows: [] }), "no time to ask about", "no offer within the limit has any");
  // The tenant's page has answered today, and the owner's limit now leaves no time to ask about.
  const said = { day: today, answers: six };
  assert.equal(says("tenant-door", { answers: null, doorWindows: [], said }), "yes to 2 of 6 times");
  assert.equal(says("tenant-door", { answers: null, doorWindows: [], said: { ...said, day: "2026-12-24" } }), "no time to ask about", "not today");
  assert.equal(says("tenant-door", { answers: null, said }), "not asked", "about other times");
});

test("an offer that is not usable for the day its work would be finished on says that, and not that its times are late", () => {
  const says = (problem) => words.offerWhy([problem], { today });
  assert.equal(says({ kind: "deadline", date: "2026-12-30", finishDays: 2 }), "Not usable: the work would be finished after the deadline (Dec 30).");
  assert.equal(says({ kind: "deadline", date: "2026-12-30" }), "Not usable: none of its times is by the deadline (Dec 30).");
  assert.equal(says({ kind: "license", reason: "expires", expires: "2026-12-30", finishDays: 2 }), "Not usable: its license expires on Dec 30, before the work would be finished.");
  assert.equal(says({ kind: "license", reason: "expires", expires: "2026-12-30" }), "Not usable: its license expires on Dec 30, before the offered times.");
  // The same of an offer among the reasons that no visit fits.
  const repair = { today: () => today, offers: new Map([["tamarack", { offerId: "TM-1", name: "Sample Tamarack Repairs", finishDays: 2 }]]), later: [] };
  assert.equal(words.outcomeWords({ facts: [{ kind: "credential", offer: "TM-1", reason: "expires", expires: "2026-12-30" }] }, repair),
    "No visit fits yet. Tamarack Repairs: its license expires on Dec 30, before the work would be finished.");
});

test("a visit the owner took: which, what it passed over, and why it is on the receipt", () => {
  const { takenWords, passedOverWords } = words;
  const taken = { contractor: "Sample Tamarack Repairs", window: "2026-12-31T09:00", hours: 2, priceUsd: 219 };
  assert.equal(shown(takenWords(taken)), "Tamarack Repairs, Thu, Dec 31, 9–11 AM, $219.");
  assert.equal(shown(takenWords({ ...taken, hours: 4 })), "Tamarack Repairs, Thu, Dec 31, 9 AM–1 PM, $219.");
  assert.equal(shown(takenWords({ ...taken, window: "2026-12-31T13:00", hours: 1 })), "Tamarack Repairs, Thu, Dec 31, 1–2 PM, $219.");
  assert.equal(passedOverWords({ contractor: "Sample Larkspur Repairs", window: "2026-12-28T13:00", usd: 290 }), "You passed over Larkspur Repairs, Mon, Dec 28, $290.");
});

test("Why this one: the code's pick and the owner's, before the deadline and after it, with a door and without, and when a sooner visit needs a second one", () => {
  const why = (visit, { door = true, sooner = false } = {}) => words.whyThisOne({
    doorNeeded: door, doorMaxHours: 4, tenant: { id: "tenant-door" }, offers: new Map([["tamarack", { trade: "walls_ceilings" }]]), alsoFits: () => (sooner ? [{ window: "2026-12-28T09:00" }] : [{ window: "2026-12-31T09:00" }]),
    receipt: { receipt: { decision: { party: "tamarack" }, parties: [{ id: "tamarack", signed: {} }, { id: "tenant-door", signed: {} }] } } },
  { contractor: "Sample Tamarack Repairs", window: "2026-12-29T09:00", hours: 2, finishDays: 0, priceUsd: 219, deadlines: [{ spareDays: 5 }], late: null, taken: false, ...visit }, "Mendby", LISTS.get("tamarack"));
  const LEFT_OUT = "; dearer offers are left out, as with any limit.";
  assert.equal(why({ taken: true }), `You took this offer. On the receipt it is the earliest visit at $219 or less that fits the deadline, a valid license and the tenant's yes${LEFT_OUT}`);
  assert.equal(why({ taken: true }, { door: false }), `You took this offer. On the receipt it is the earliest visit at $219 or less that fits the deadline and a valid license${LEFT_OUT}`);
  const late = { deadlines: [], late: { reason: "door", laterDays: 2 } };
  assert.equal(why({ taken: true, ...late }), `You took this offer. On the receipt it is the earliest visit at $219 or less that fits a valid license and the tenant's yes${LEFT_OUT}`);
  assert.equal(why({ taken: true, ...late }, { door: false }), `You took this offer. On the receipt it is the earliest visit at $219 or less that fits a valid license${LEFT_OUT}`);
  assert.equal(why({ taken: true }, { sooner: true }), `You took this offer. On the receipt it is the visit to be done first at $219 or less that fits the deadline, a valid license and the tenant's yes, by the sites' signed offers${LEFT_OUT}`);

  const FITS = "your limit, the deadline, a valid license and the tenant's yes";
  const [ONE, TWO] = ["Tamarack Repairs' site signed that this one visit of 2 hours finishes its “Walls and ceilings” work",
    "Tamarack Repairs' site signed a first visit of 2 hours, with its “Walls and ceilings” work finished 2 days later, on a second visit"];
  const YES = ", and the tenant's page signed a yes for this time and for visits of up to 4 hours. Picked by Mendby's code ";
  assert.ok(why({}).startsWith(`The earliest time that fits ${FITS}. ${ONE}${YES}`));
  assert.ok(why({ finishDays: 2 }, { sooner: true }).startsWith(`Of the visits that fit ${FITS}, this one is done first, by the sites' signed offers. ${TWO}${YES}`));
  assert.ok(why({}).endsWith("Picked by Mendby's code from the sites' signed answers, not by an AI model. Each contractor's assistant read the order and chose the line of its price list; "
    + "its server set and signed the price. No assistant can change a price, a time or a license check."));
  assert.ok(why({ deadlines: [{ overdueDays: 2 }] }).startsWith("The deadline has passed, so this is the earliest time that fits your limit, a valid license and the tenant's yes. "));
  assert.ok(why(late).startsWith("No visit within your limit was possible by the deadline, so this is the earliest time that fits your limit, a valid license and the tenant's yes. "));
  assert.ok(why(late, { sooner: true }).startsWith("No visit within your limit was possible by the deadline. Of the visits that fit your limit, a valid license and the tenant's yes, this one is done first, by the sites' signed offers. "));
});

test("under the contractors: how many assistants read the one city order, how many price lists have a line for it, and how many declined; nothing of one alone", () => {
  const { oneOrderWords, callsTitle } = words;
  assert.equal(oneOrderWords(3, 0), "One city order, read by three assistants into three price lists.");
  assert.equal(oneOrderWords(2, 0), "One city order, read by two assistants into two price lists.");
  // A contractor that has no line for it has read the order all the same.
  assert.equal(oneOrderWords(2, 1), "One city order, read by three assistants into two price lists; one declined.");
  assert.equal(oneOrderWords(1, 2), "One city order, read by three assistants into one price list; two declined.");
  assert.equal(oneOrderWords(0, 3), "One city order, read by three assistants; all three declined.");
  assert.equal(oneOrderWords(0, 2), "One city order, read by two assistants; both declined.");
  for (const [priced, declined] of [[0, 0], [1, 0], [0, 1]]) assert.equal(oneOrderWords(priced, declined), "", `${priced}, ${declined}`);
  assert.equal(oneOrderWords(10, 0), "One city order, read by 10 assistants into 10 price lists.");
  assert.deepEqual([callsTitle(3), callsTitle(2)], ["The order and the three calls", "The order and the two calls"]);
  assert.equal(words.throughWords(["get_offer", "price_job", "quote"]), "Each through its site's own action: get_offer, price_job, quote.");
});

test("what a contractor's assistant ran, or asked, and the request that all of them got", () => {
  const { ranWords, askedWords, sentWords, turnedWords } = words;
  assert.equal(ranWords({ name: "price_job", args: { job: "plaster_paint", boro: "BROOKLYN", finish_before: "2027-01-27" } }),
    'price_job(job: "plaster_paint", boro: "BROOKLYN", finish_before: "2027-01-27")');
  // Its model wrote the arguments: they stay on one line, and end.
  const odd = ranWords({ name: "quote", args: { work: `a\u202eb\n${"x".repeat(500)}` } });
  assert.ok(odd.length < 220 && odd.endsWith("…)") && !/[\u202e\n]/.test(odd), odd);
  assert.equal(ranWords({ name: "quote", args: undefined }), "quote()");
  assert.equal(askedWords("“how many square feet of plaster is it?”"), "Its assistant asked instead of offering: “how many square feet of plaster is it?”. This board takes offers only.");
  assert.equal(sentWords("Sealed offer in BROOKLYN, correct by 2027-01-27, for this city order: REPAIR THE CEILING", "Mendby"),
    "Mendby sent each site the same sentence: “Sealed offer in BROOKLYN, correct by 2027-01-27, for this city order: REPAIR THE CEILING”");
  assert.equal(turnedWords("Mendby"), "Each site's own assistant turned it into that site's own action, and Mendby's code added the order's text to it:");
});

test("the example run has a booking of one contractor: with another one's visit picked the board says whose, and the limit that leads back", () => {
  const { notRecordedWords } = words;
  assert.equal(notRecordedWords("Sample Tamarack Repairs", "Larkspur Repairs", null), "No booking with Tamarack Repairs was recorded: this example run booked Larkspur Repairs.");
  assert.equal(notRecordedWords("Sample Tamarack Repairs", "Larkspur Repairs", 400), "No booking with Tamarack Repairs was recorded: this example run booked Larkspur Repairs. Set the limit back to $400 to go on with that one.");
  // The same visit, at a limit that leaves one of the offers off the receipt.
  assert.equal(words.otherLimitWords(210), "No booking at this limit was recorded. Set the limit back to $210 to go on.");
  // With times that the recorded run did not ask the tenant's page about.
  assert.equal(words.notAskedWords(198), "In the recorded run the tenant's page was not asked about these times. Set the limit back to $198 to go on.");
});

test("a violation outside the apartments says where, by the city's text; one whose apartment only that text names, and a place that is the kind of work itself, have the kind alone", () => {
  const violation = { work: { type: "general_repair", label: "General repair" }, text: "REPAIR THE PLASTERED SURFACES AT WEST WALL AT PUBLIC HALL, 3rd STORY", apartment: "", story: "3" };
  assert.equal(words.violationTitle(violation), "Plaster and paint · Public hall, 3rd story");
  assert.equal(words.violationTitle({ ...violation, text: "REPAIR THE PLASTERED SURFACES", story: "" }), "Plaster and paint · Common parts");
  assert.equal(words.violationTitle({ ...violation, text: "REPAIR THE PLASTERED SURFACES AT APT 3R", unnamedApartment: true }), "Plaster and paint");
  assert.equal(words.violationTitle({ ...violation, work: { type: "fire_escape", label: "Fire escape" }, text: "REPAIR THE FIRE ESCAPE", story: "" }), "Fire escape");
});

test("the first example of the day says what is to be repaired, not whose door it is behind", () => {
  const candidate = { buildingid: 1, file: "3-11213", violationid: "2", boro: "BROOKLYN", housenumber: "921", streetname: "ST MARKS AVENUE", correct_by: "2027-01-27" };
  assert.equal(pickVisits({ door: [candidate] }, today)[0].label, "921 St Marks Ave, Brooklyn · plaster in an apartment, due Jan 27");
});

test("a call of a tool that the provider's model spoilt is an error of its own, not a refusal of the request", () => {
  const groq = '{"error":{"message":"Failed to parse tool call arguments as JSON","type":"invalid_request_error","code":"tool_use_failed","status_code":400}}';
  const { kind, said } = readRefusal(400, groq);
  assert.deepEqual([kind, said], ["error", "Failed to parse tool call arguments as JSON"]);
});

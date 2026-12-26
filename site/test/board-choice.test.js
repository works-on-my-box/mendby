// The board's words on what the owner may choose and on what an offer promises: how long the work takes, a second visit,
// a visit after the deadline, another offer taken in place of the picked one. The data are as js/repair.js gives
// them (its own tests work them out); that the board shows each line in its state, and that the buttons do what
// they say, is for a browser: scenario/run.mjs.
import assert from "node:assert/strict";
import { before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildSite } from "../build.mjs";

let words, UNNAMED_APARTMENT, pickVisits, readRefusal;
before(async () => {
  const out = fileURLToPath(new URL("../../dist/test-site-choice/", import.meta.url));
  await buildSite({ out });
  const load = (file) => import(pathToFileURL(`${out}public/js/${file}`).href);
  words = await load("board-words.js");
  ({ UNNAMED_APARTMENT, pickVisits } = await load("nyc-copy.js"));
  ({ readRefusal } = await load("provider-refusal.js"));
});
const shown = (text) => text.replaceAll("\u00a0", " ");
const today = "2026-12-25";

test("an offer's row: one visit and its hours, or a first visit and the days until a second one finishes the work", () => {
  const { lengthWords } = words;
  assert.equal(lengthWords({ hours: 4, finishDays: 0 }), "Its site says: one visit of 4 hours finishes the work.");
  assert.equal(lengthWords({ hours: 1, finishDays: 0 }), "Its site says: one visit of 1 hour finishes the work.");
  assert.equal(lengthWords({ hours: 2, finishDays: 2 }), "Its site says: a first visit of 2 hours; the work is finished 2 days later, on a second visit.");
  assert.equal(lengthWords({ hours: 2, finishDays: 1 }), "Its site says: a first visit of 2 hours; the work is finished 1 day later, on a second visit.");
});

test("a second visit is said only of an offer that has one, and of the tenant only where the tenant's door was asked about", () => {
  const { secondVisitWords } = words;
  const contractor = "Sample Tamarack Repairs";
  assert.equal(secondVisitWords({ contractor, finishDays: 2 }, true),
    "Second visit: Tamarack Repairs agrees its time with the tenant at the first visit. It is not booked here, and the tenant's yes on this receipt is for the first visit only.");
  assert.equal(secondVisitWords({ contractor, finishDays: 2 }, false), "Second visit: Tamarack Repairs agrees its time at the first visit. It is not booked here.");
  assert.equal(secondVisitWords({ contractor, finishDays: 0 }, true), "");
});

test("the owner's yes: the day the work is finished next to the deadline; a visit after it, with why; one the owner took", () => {
  const visit = { priceUsd: 175, window: "2026-12-28T09:00", finishDays: 0, finishedOn: "2026-12-28", deadlines: [{ spareDays: 7 }], late: null, taken: false };
  const says = (over, limit = 300) => words.ownerYes({ ...visit, ...over }, limit, { today });
  assert.equal(says({}), "Yes: $175 is within your limit of $300, and the visit finishes the work on Dec 28, 7 days before the deadline.");
  const second = { window: "2026-12-31T09:00", finishDays: 2, finishedOn: "2027-01-02" };
  assert.equal(says({ ...second, deadlines: [{ spareDays: 25 }] }), "Yes: $175 is within your limit of $300, and the work is finished on Sat, Jan 2, 25 days before the deadline.");
  assert.equal(says({ ...second, deadlines: [{ spareDays: 0 }] }), "Yes: $175 is within your limit of $300, and the work is finished on Sat, Jan 2, the day of the deadline.");
  // The deadline had passed already: no claim to be the earliest when it is not one visit, or not the code's pick.
  assert.equal(says({ deadlines: [{ overdueDays: 3 }] }), "Yes: $175 is within your limit of $300, and this is the earliest visit that finishes the work.");
  assert.equal(says({ ...second, deadlines: [{ overdueDays: 3 }] }), "Yes: $175 is within your limit of $300, and the work is finished on Sat, Jan 2.");
  assert.equal(says({ taken: true, deadlines: [{ overdueDays: 3 }] }), "Yes: $175 is within your limit of $300, and the work is finished on Mon, Dec 28.");
  // After the deadline there is none among the receipt's own.
  const late = (reason, over = {}) => says({ deadlines: [], late: { reason, date: "2026-12-26", laterDays: 2 }, ...over });
  assert.equal(late("offers"), "Yes: $175 is within your limit of $300. No offered time was by the deadline; you took the earliest, finished on Mon, Dec 28, 2 days late.");
  for (const reason of ["door", "unusable"]) {
    assert.equal(late(reason), "Yes: $175 is within your limit of $300. No visit was possible by the deadline; you took the earliest, finished on Mon, Dec 28, 2 days late.");
  }
  assert.equal(late("door", { taken: true, finishedOn: "2027-01-04", late: { reason: "door", date: "2026-12-26", laterDays: 9 } }),
    "Yes: $175 is within your limit of $300. No visit was possible by the deadline; you took this one, finished on Mon, Jan 4, 9 days late.");
});

test("no visit by the deadline: why, and when the earliest other one finishes the work; the other reasons stand after it", () => {
  const offers = new Map([["thriftwell", { offerId: "TW-1", name: "Sample Thriftwell Repairs", finishDays: 0 }], ["tamarack", { offerId: "TM-1", name: "Sample Tamarack Repairs", finishDays: 2 }]]);
  const repair = { today: () => today, offers, violation: { correctBy: "2026-12-26" }, answers: { "2026-12-26T09:00": "no", "2026-12-26T13:00": "no" }, later: [] };
  const late = (reason, laterDays = 2) => ({ reason, date: "2026-12-26", finishedOn: "2026-12-28", laterDays });
  const says = (outcome, silent) => words.outcomeWords({ gaps: [], facts: [], late: null, ...outcome }, repair, silent);
  const deadline = { kind: "deadline", laterDays: 2 };
  const OFFERS = "No offered time is by the deadline (Sat, Dec 26). The earliest finishes the work on Mon, Dec 28, 2 days late.";
  assert.equal(says({ gaps: [deadline], late: late("offers") }), OFFERS);
  assert.equal(says({ gaps: [deadline], late: late("offers", 1) }), OFFERS.replace("2 days late", "1 day late"));
  const shut = { kind: "access", reason: "no", windows: Object.keys(repair.answers) };
  assert.equal(says({ facts: [shut], late: late("door") }),
    "The tenant's door is not open at any offered time by the deadline (Sat, Dec 26). The earliest other visit finishes the work on Mon, Dec 28, 2 days late.");
  const expired = { kind: "credential", offer: "TW-1", status: "Expired", expires: "2026-11-15" };
  assert.equal(says({ gaps: [{ kind: "maxPrice", raiseUsd: 10 }, deadline], facts: [expired], late: late("unusable") }),
    "No usable offer has a time by the deadline (Sat, Dec 26). The earliest finishes the work on Mon, Dec 28, 2 days late. Raise your limit by $10 and an offer fits. Thriftwell Repairs: its license expired on Nov 15.");
  assert.equal(says({ gaps: [deadline], late: late("offers") }, ["Larkspur Repairs"]), `Larkspur Repairs did not answer. ${OFFERS}`);
  // Every later time is further ahead than the tenant's page answers: nothing to take.
  repair.lateReason = () => "offers";
  assert.equal(says({ gaps: [deadline] }), "No visit fits yet. No offered time is by the deadline (Sat, Dec 26).");
  repair.lateReason = () => "unusable";
  assert.equal(says({ gaps: [deadline] }), "No visit fits yet. No usable offer has a time by the deadline (Sat, Dec 26).");
  assert.equal(says({ facts: [shut] }), "No visit fits yet. The tenant's page said no to all 2 times we asked about.");
  assert.deepEqual([1, 2].map((laterDays) => words.takeLateWords({ laterDays })), ["Take the earliest visit, 1 day late", "Take the earliest visit, 2 days late"]);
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

test("Why this one: the code's pick and the owner's, before the deadline and after it, with a door and without, and when a sooner visit finishes the work later", () => {
  const why = (visit, { door = true, sooner = false } = {}) => words.whyThisOne({
    doorNeeded: door, doorMaxHours: 4, tenant: { id: "tenant-door" }, alsoFits: () => (sooner ? [{ window: "2026-12-28T09:00" }] : [{ window: "2026-12-31T09:00" }]),
    receipt: { receipt: { decision: { party: "tamarack" }, parties: [{ id: "tamarack", signed: {} }, { id: "tenant-door", signed: {} }] } } },
  { contractor: "Sample Tamarack Repairs", window: "2026-12-29T09:00", hours: 2, finishDays: 0, priceUsd: 219, deadlines: [{ spareDays: 5 }], late: null, taken: false, ...visit }, "Mendby");
  const LEFT_OUT = "; dearer offers are left out, as with any limit.";
  assert.equal(why({ taken: true }), `You took this offer. On the receipt it is the earliest visit at $219 or less that fits the deadline, a valid license and the tenant's yes${LEFT_OUT}`);
  assert.equal(why({ taken: true }, { door: false }), `You took this offer. On the receipt it is the earliest visit at $219 or less that fits the deadline and a valid license${LEFT_OUT}`);
  const late = { deadlines: [], late: { reason: "door", laterDays: 2 } };
  assert.equal(why({ taken: true, ...late }), `You took this offer. On the receipt it is the earliest visit at $219 or less that fits a valid license and the tenant's yes${LEFT_OUT}`);
  assert.equal(why({ taken: true, ...late }, { door: false }), `You took this offer. On the receipt it is the earliest visit at $219 or less that fits a valid license${LEFT_OUT}`);
  assert.equal(why({ taken: true }, { sooner: true }), `You took this offer. On the receipt it is the visit that finishes the work first at $219 or less that fits the deadline, a valid license and the tenant's yes${LEFT_OUT}`);

  const FITS = "your limit, the deadline, a valid license and the tenant's yes";
  const [ONE, TWO] = ["Tamarack Repairs' site signed that this one visit of 2 hours finishes the work", "Tamarack Repairs' site signed a first visit of 2 hours, with the work finished 2 days later, on a second visit"];
  const YES = ", and the tenant's page signed a yes for this time and for visits of up to 4 hours. Picked by Mendby's code ";
  assert.ok(why({}).startsWith(`The earliest time that fits ${FITS}. ${ONE}${YES}`));
  assert.ok(why({ finishDays: 2 }, { sooner: true }).startsWith(`Of the visits that fit ${FITS}, this one finishes the work first. ${TWO}${YES}`));
  assert.ok(why({ deadlines: [{ overdueDays: 2 }] }).startsWith("The deadline has passed, so this is the earliest time that fits your limit, a valid license and the tenant's yes. "));
  assert.ok(why(late).startsWith("No visit was possible by the deadline, so this is the earliest time that fits your limit, a valid license and the tenant's yes. "));
  assert.ok(why(late, { sooner: true }).startsWith("No visit was possible by the deadline. Of the visits that fit your limit, a valid license and the tenant's yes, this one finishes the work first. "));
});

test("what a contractor's assistant ran, or asked; and three systems only when each of the three ran another action", () => {
  const { ranWords, askedWords, sentWords, systemsWords } = words;
  assert.equal(ranWords({ name: "price_job", args: { job: "plaster_paint", boro: "BROOKLYN", finish_before: "2027-01-27" } }),
    'price_job(job: "plaster_paint", boro: "BROOKLYN", finish_before: "2027-01-27")');
  // Its model wrote the arguments: they stay on one line, and end.
  const odd = ranWords({ name: "quote", args: { work: `a\u202eb\n${"x".repeat(500)}` } });
  assert.ok(odd.length < 220 && odd.endsWith("…)") && !/[\u202e\n]/.test(odd), odd);
  assert.equal(ranWords({ name: "quote", args: undefined }), "quote()");
  assert.equal(askedWords("“how many square feet of plaster is it?”"), "Its assistant asked instead of offering: “how many square feet of plaster is it?”. This board takes offers only.");
  assert.equal(systemsWords(["get_offer", "price_job", "quote"], "Mendby"), "One sentence from Mendby, three different systems");
  assert.equal(sentWords("Sealed offer for plaster_paint work in BROOKLYN, correct by 2027-01-27.", "Mendby"),
    "Mendby sent each site the same sentence: “Sealed offer for plaster_paint work in BROOKLYN, correct by 2027-01-27.”");
  for (const names of [[], ["get_offer", "price_job"], ["get_offer", "get_offer", "quote"], ["a", "b", "c", "d"]]) assert.equal(systemsWords(names, "Mendby"), "", names.join());
});

test("the example run has a booking of one contractor: with another one's visit picked the board says whose, and the limit that leads back", () => {
  const { notRecordedWords } = words;
  assert.equal(notRecordedWords("Sample Tamarack Repairs", "Larkspur Repairs", null), "No booking with Tamarack Repairs was recorded: this example run booked Larkspur Repairs.");
  assert.equal(notRecordedWords("Sample Tamarack Repairs", "Larkspur Repairs", 400), "No booking with Tamarack Repairs was recorded: this example run booked Larkspur Repairs. Set the limit back to $400 to go on with that one.");
});

test("a violation whose apartment only the city's text names is not called one of the whole building", () => {
  const violation = { work: { type: "general_repair", label: "General repair" }, text: "REPAIR THE PLASTERED SURFACES AT APT 3R", apartment: "" };
  assert.equal(words.violationTitle({ ...violation, plan: { offered: false, reason: UNNAMED_APARTMENT } }), "Plaster and paint");
  assert.equal(words.violationTitle({ ...violation, plan: { offered: true, reason: null } }), "Plaster and paint · Whole building");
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

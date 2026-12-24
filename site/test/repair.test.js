// The three steps as the site's code runs them, without a browser or a model: the requests
// it writes, the offer lines it accepts or refuses, the visit it picks and the booking it
// records. Offer lines come from the sample contractors' own code and private terms, and the
// signatures from keys made here, one for each partner.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkSignatures, solve, verifyReceipt } from "../../accord/index.js";
import { answerStatement, readAnswerLine } from "../../parties/lib/answer-line.js";
import { book, makeOffer } from "../../parties/lib/contractor.js";
import { addDays, todayIn } from "../../parties/lib/dates.js";
import { offerStatement, readOfferLine } from "../../parties/lib/offer-line.js";
import { timesStatement } from "../../parties/lib/offered-times.js";
import { newKey, publicKey, signStatement } from "../../parties/lib/sign.js";
import { HORIZON_DAYS, answerWithLine } from "../../parties/lib/tenant.js";
import { day, time } from "../../parties/lib/when.js";
import { buildSite, checkConfig } from "../build.mjs";

const read = (rel) => JSON.parse(readFileSync(new URL(`../../parties/${rel}`, import.meta.url), "utf8"));
const party = { larkspur: read("sites/larkspur/party.json"), thriftwell: read("sites/thriftwell/party.json"), "tenant-door": read("sites/tenant-door/party.json") };
const terms = { larkspur: read("sites/larkspur/private/terms.json"), thriftwell: read("sites/thriftwell/private/terms.json") };
const register = read("sample-register.json").licenses;
const key = { larkspur: await newKey(), thriftwell: await newKey(), "tenant-door": await newKey() };
// The public keys each partner's site publishes, as the page reads them.
const published = Object.fromEntries(Object.entries(key).map(([id, k]) => [id, [publicKey(k)]]));
const keys = async (partner) => published[partner.id];

let Repair, DOOR_DAYS, tradeFor, partners, consentWords, linkKept, offerWhy, outcomeWords, placeOf, tenantWords, textTells, violationTitle, whyThisOne;
const today = todayIn();
const correctBy = addDays(today, 20);

before(async () => {
  const out = fileURLToPath(new URL("../../dist/test-site/", import.meta.url));
  ({ partners } = await buildSite({ out }));
  ({ Repair, DOOR_DAYS, tradeFor } = await import(pathToFileURL(`${out}public/js/repair.js`).href));
  ({ consentWords, linkKept, offerWhy, outcomeWords, tenantWords, textTells, violationTitle, whyThisOne } = await import(pathToFileURL(`${out}public/js/board-words.js`).href));
  ({ placeOf } = await import(pathToFileURL(`${out}public/js/nyc-copy.js`).href));
});

const building = { id: "300001", label: "100 SAMPLE STREET, Brooklyn 11201", address: { boroid: "3" },
  officialUrl: "https://hpdonline.nyc.gov/hpdonline/building/300001" };
const violation = (over = {}) => ({
  id: "17000001", class: "B", classWord: "hazardous", apartment: "11E", status: "NOV SENT OUT",
  text: "§ 27-2013 PAINT WITH LIGHT COLORED PAINT THE PLASTERED SURFACES IN THE ENTIRE APARTMENT",
  correctBy, certifyBy: addDays(correctBy, 5), when: `correct by ${correctBy}`,
  work: { type: "general_repair", label: "General repair" }, plan: { offered: true, reason: null }, ...over,
});
const licence = async (number) => {
  const row = register.find((l) => l.license_nbr === number);
  return { number, status: row?.license_status ?? null, expires: row?.lic_expir_dd ?? null, register: "sample register" };
};
const fresh = (limit = 350) => {
  const r = new Repair({ partners, licence, keys, today: () => today, sources: [{ name: "test copy" }], ownerLimit: limit });
  r.start(building, violation());
  return r;
};
const lineOf = async (id, over = {}) => (await makeOffer({ trade: "plaster_paint", borough: "BROOKLYN", correctBy, ...over }, party[id], terms[id], today)).line;
// The tenant's answer line and the booking reference, worked out here from their descriptions
// (parties/lib/answer-line.js, parties/README.md), not with the code under test.
const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const answerLine = (answers, door = "tenant-door") => {
  const body = `door=${door}; answers=${answers.map(([window, answer]) => `${window}=${answer}`).join(",")}`;
  return `${body}; sum=${sha256(body).slice(0, 8)}`;
};
const referenceOf = (r) => {
  const d = r.receipt.receipt.decision;
  return `${party[d.party].offerPrefix}B-${sha256(`${d.offer}|${d.window}|${r.receipt.sha256}`).slice(0, 6).toUpperCase()}`;
};

test("the trade comes from the violation's text; only general repair is quoted by the sample contractors", () => {
  assert.equal(tradeFor(violation()), "plaster_paint");
  assert.equal(tradeFor(violation({ text: "REPLACE THE BROKEN DOOR SADDLE AT ENTRANCE" })), "doors_floors");
  assert.equal(tradeFor(violation({ text: "REPAIR THE BROKEN CABINET IN THE KITCHEN" })), "carpentry");
  assert.equal(tradeFor(violation({ work: { type: "plumbing", label: "Plumbing" } })), null);
  const r = fresh();
  r.start(building, violation({ work: { type: "plumbing", label: "Plumbing" } }));
  assert.match(r.requests(1).reason, /general repair only/);
});

test("a violation in plain words: the trade its text names, else its kind of work, and where it is; none when the kind is not known", () => {
  assert.equal(violationTitle(violation()), "Plaster and paint · Apartment 11E");
  assert.equal(violationTitle(violation({ text: "REPLACE THE SELF-CLOSING DOORS", apartment: "" })), "Doors and floors · Whole building");
  assert.equal(violationTitle(violation({ text: "REPAIR THE BROKEN CABINET IN THE KITCHEN", apartment: "2NDFLO" })), "General repair · 2nd floor");
  assert.equal(violationTitle(violation({ work: { type: "heat_hot_water", label: "Heat and hot water", verdict: "specialist" } })), "Heat and hot water · Apartment 11E");
  assert.equal(violationTitle(violation({ work: { type: null, label: "Not a repair job", verdict: "unmatched", notRepair: true } })), null);
  assert.equal(violationTitle(violation({ work: { type: null, label: "Not in the repair list", verdict: "unmatched" } })), null);
});

test("step 1: the code writes one request per contractor, under 140 characters", () => {
  const r = fresh();
  const step = r.requests(1);
  assert.equal(step.ok, true);
  assert.deepEqual(step.requests.map((q) => q.tool), ["larkspur_repairs", "thriftwell_repairs"]);
  for (const q of step.requests) {
    assert.equal(q.request, `Sealed offer for plaster_paint work in BROOKLYN, correct by ${correctBy}.`);
    assert.ok(q.request.length <= 140);
  }
  assert.match(r.stepMessage(1).text, /^Step 1, sealed offers\. Ask larkspur_repairs: Sealed offer/);
  assert.equal(r.step, 1);
  assert.equal(r.requests(2).ok, false);
});

test("step 1: both lines accepted; the expired licence is refused as a fact with its date; step 2 asks only usable windows", async () => {
  const r = fresh();
  const result = await r.acceptOffers([await lineOf("larkspur"), await lineOf("thriftwell")]);
  assert.equal(result.ok, true);
  assert.ok(result.results.every((x) => x.ok));
  const [lark, thrift] = result.verdicts;
  assert.match(lark.verdict, /^usable at /);
  assert.match(thrift.verdict, /^not usable: .*SAMPLE-HIC-2002 has status "Expired" \(expires 2026-11-15\)/);
  const larkOffer = r.offers.get("larkspur");
  assert.deepEqual(r.askedWindows, larkOffer.windows.filter((w) => w.slice(0, 10) <= correctBy).sort());
  assert.equal(r.step, 2);
  const step2 = r.requests(2);
  assert.equal(step2.requests[0].tool, "door_times");
  assert.equal(step2.requests[0].request, `Is the apartment door open at ${r.askedWindows.join(",")}?`);
  assert.ok(step2.requests[0].request.length <= 140);
});

test("step 2 names no apartment, in the request and in the step's message, whatever the city wrote there", async () => {
  for (const apartment of ["11E", "4G", "BASEME", "UNIT 1", "1-A", ".4E", "32/31", "6 'O'", "ABCDEFGHIJK", "11E<b>", "1\nB"]) {
    const r = fresh();
    r.start(building, violation({ apartment }));
    await r.acceptOffers([await lineOf("larkspur")]);
    // Six windows (two contractors, three each, none shared) are the longest request.
    r.askedWindows = [1, 2, 3, 4, 5, 6].map((d) => `${addDays(today, d)}T${d % 2 ? "09" : "13"}:00`);
    const step2 = r.requests(2);
    assert.equal(step2.ok, true, apartment);
    assert.equal(step2.requests[0].request, `Is the apartment door open at ${r.askedWindows.join(",")}?`, apartment);
    assert.ok(step2.requests[0].request.length <= 140);
    assert.equal(r.stepMessage(2).text, `Step 2, the tenant's door. Ask door_times: ${step2.requests[0].request}`);
    assert.equal(r.view().violation.apartment, apartment, "the board shows the apartment as the city writes it");
  }
});

test("a violation of the whole building: no step 2; after step 1 the code picks the earliest usable window and writes the receipt without the tenant", async () => {
  for (const apartment of [null, "", "  "]) {
    const r = fresh();
    r.start(building, violation({ apartment }));
    assert.equal(r.doorNeeded, false);
    assert.match(r.requests(2).reason, /whole building.*step 2 is not needed/);
    assert.match(r.requests(3).reason, /^Step 1 first/);
    await r.acceptOffers([await lineOf("larkspur"), await lineOf("thriftwell")]);
    assert.equal(r.step, 3);
    assert.ok(r.receipt, "a receipt after step 1");
    assert.deepEqual(r.receipt.receipt.parties.map((p) => p.role).sort(), ["contractor", "contractor", "owner"]);
    assert.ok(!r.receipt.text.includes('"tenant"'));
    const larkOffer = r.offers.get("larkspur");
    const usable = larkOffer.windows.filter((w) => w.slice(0, 10) <= correctBy).sort();
    assert.equal(r.receipt.receipt.decision.window, usable[0], "the earliest usable window");
    assert.equal(r.receipt.receipt.decision.party, "larkspur");
    assert.equal(r.view().tenantWindows, null);
    assert.match(r.requests(2).reason, /step 2 is not needed/);
    assert.equal(r.requests(3).requests[0].request, `Book window ${usable[0]} of offer ${larkOffer.offerId}, receipt hash ${r.receipt.sha256}.`);
    const check = await verifyReceipt(r.receipt.text, r.receipt.sha256);
    assert.equal(check.hashMatches, true);
    assert.equal(check.choiceFollows, true);
    // A tenant's answer that comes anyway changes nothing.
    const sha = r.receipt.sha256;
    assert.equal((await r.takeAnswer("tenant-door", answerLine(usable.map((w) => [w, "no"])))).ok, false);
    assert.equal(r.receipt.sha256, sha);
  }
});

test("a violation of the whole building: a new limit picks the visit again at once", async () => {
  const r = fresh();
  r.start(building, violation({ apartment: null }));
  // Both offers usable, so a lower limit can move the visit to the cheaper contractor.
  r.lookUpLicence = async (number) => ({ number, status: "Active", expires: null, register: "sample register" });
  await r.acceptOffers([await lineOf("larkspur"), await lineOf("thriftwell")]);
  const lark = r.offers.get("larkspur");
  const thrift = r.offers.get("thriftwell");
  const [cheap, dear] = lark.usd < thrift.usd ? [lark, thrift] : [thrift, lark];
  const earliest = (offers) => offers.flatMap((o) => o.windows.filter((w) => w.slice(0, 10) <= correctBy).map((w) => ({ w, o })))
    .sort((a, b) => (a.w < b.w ? -1 : a.w > b.w ? 1 : a.o.usd - b.o.usd))[0];
  const first = earliest([lark, thrift]);
  assert.equal(r.receipt.receipt.decision.window, first.w);
  assert.equal(r.receipt.receipt.decision.party, first.o.partner);
  // Below the dearer price only the cheaper offer is left: the code picks from it at once.
  await r.setOwnerLimit(cheap.usd);
  assert.equal(r.step, 3);
  assert.equal(r.receipt.receipt.decision.party, cheap.partner);
  assert.equal(r.receipt.receipt.decision.window, earliest([cheap]).w);
  // Below every price: no visit, and the smallest raise.
  await r.setOwnerLimit(Math.min(lark.usd, thrift.usd) - 10);
  assert.equal(r.receipt, null);
  assert.equal(r.step, 1);
  assert.match(r.view().outcome, /^No agreement\. Raise the limit by \$10\./);
  // Back up: the visit comes back.
  await r.setOwnerLimit(dear.usd);
  assert.equal(r.step, 3);
  assert.equal(r.receipt.receipt.decision.window, first.w);
});

test("step 1 again: only the contractor with no answer is asked; with both answers in, both are asked", async () => {
  const r = fresh();
  await r.acceptOffers([await lineOf("larkspur")]);
  assert.deepEqual(r.requests(1).requests.map((q) => q.tool), ["thriftwell_repairs"]);
  assert.match(r.stepMessage(1).text, /^Step 1, sealed offers\. Ask thriftwell_repairs: Sealed offer[^]*\.$/);
  assert.doesNotMatch(r.stepMessage(1).text, /larkspur/);
  await r.acceptOffers([await lineOf("thriftwell")]);
  assert.deepEqual(r.requests(1).requests.map((q) => q.tool), ["larkspur_repairs", "thriftwell_repairs"]);
  const refused = fresh();
  await refused.acceptOffers([(await lineOf("larkspur")).replace(/usd=(\d+)/, (m, usd) => `usd=${usd - 20}`)]);
  assert.deepEqual(refused.requests(1).requests.map((q) => q.tool), ["thriftwell_repairs"]);
});

test("a line the model changed is refused: price, time or id; a line of another trade too", async () => {
  const r = fresh();
  const line = await lineOf("larkspur");
  const price = Number(/usd=(\d+)/.exec(line)[1]);
  for (const changed of [line.replace(`usd=${price}`, `usd=${price - 20}`), line.replace(/T09:00/, "T10:00"), line.replace(/offer=LK-./, "offer=LK-Z")]) {
    const result = await r.acceptOffers([changed]);
    assert.equal(result.ok, false);
    assert.match(result.results[0].reason, /checksum does not match/);
  }
  assert.equal(r.offers.size, 0);
  assert.match(r.offerVerdicts().verdicts[0].verdict, /checksum does not match/);
  const other = (await makeOffer({ trade: "carpentry", borough: "BROOKLYN", correctBy }, party.larkspur, terms.larkspur, today)).line;
  assert.match((await r.acceptOffers([other])).results[0].reason, /is for carpentry work/);
  assert.match((await r.acceptOffers(["no line here at all, sorry"])).results[0].reason, /No offer line found/);
});

test("step 2: the code picks the earliest window with a yes and writes the receipt; the owner's limit is not on it", async () => {
  const r = fresh();
  await r.acceptOffers([await lineOf("larkspur"), await lineOf("thriftwell")]);
  const [first, second, ...rest] = r.askedWindows;
  const answers = [{ window: first, answer: "no" }, { window: second, answer: "yes" }, ...rest.map((w) => ({ window: w, answer: "yes" }))];
  const picked = await r.pickVisit(answers);
  assert.equal(picked.agreed, true);
  assert.equal(picked.visit.window, second);
  assert.equal(picked.visit.contractor, "Sample Larkspur Repairs");
  assert.match(picked.receiptSha256, /^[0-9a-f]{64}$/);
  assert.ok(!r.receipt.text.includes('"maxPrice","usd"'));
  assert.ok(r.receipt.text.includes('"visibility":"private"'));
  assert.deepEqual(r.receipt.receipt.parties.map((p) => [p.id, p.sample]),
    [["larkspur", true], ["owner", undefined], ["tenant-door", true], ["thriftwell", true]], "the sample sites are marked on the receipt, the owner is not");
  const check = await verifyReceipt(r.receipt.text, picked.receiptSha256);
  assert.equal(check.hashMatches, true);
  assert.equal(check.choiceFollows, true);
  assert.equal(r.step, 3);
});

test("step 2 refuses answers for windows it did not ask about, and missing answers", async () => {
  const r = fresh();
  await r.acceptOffers([await lineOf("larkspur")]);
  const asked = r.askedWindows;
  assert.match((await r.pickVisit([{ window: "2030-01-01T09:00", answer: "yes" }])).reason, /not one of the windows/);
  assert.match((await r.pickVisit([{ window: asked[0], answer: "yes" }])).reason, /No answer for/);
  assert.match((await r.pickVisit(asked.map((w) => ({ window: w, answer: "maybe" })))).reason, /only yes or no/);
  assert.equal(r.receipt, null);
});

test("no agreement: a limit below every usable price stops at step 1 with the smallest raise", async () => {
  const r = fresh(100);
  await r.acceptOffers([await lineOf("larkspur"), await lineOf("thriftwell")]);
  const price = r.offers.get("larkspur").usd;
  assert.deepEqual(r.askedWindows, []);
  assert.equal(r.step, 1);
  assert.match(r.view().outcome, new RegExp(`^No agreement\\. Raise the limit by \\$${price - 100}\\.`));
  assert.equal(r.requests(2).ok, false);
  await r.setOwnerLimit(price);
  assert.equal(r.step, 2);
});

test("no agreement: the tenant says no to every window", async () => {
  const r = fresh();
  await r.acceptOffers([await lineOf("larkspur")]);
  const result = await r.pickVisit(r.askedWindows.map((w) => ({ window: w, answer: "no" })));
  assert.equal(result.agreed, false);
  assert.match(result.text, /said yes to none of the 3 offered slots/);
  assert.equal(r.step, 2);
});

test("no agreement in words: the tenant said no to the times it was asked about, not to every offered time", async () => {
  // Thriftwell's license has expired, so the tenant is asked about Larkspur's times only.
  const r = fresh();
  await r.acceptOffers([await lineOf("larkspur"), await lineOf("thriftwell")]);
  assert.equal(r.askedWindows.length, 3);
  await r.pickVisit(r.askedWindows.map((w) => ({ window: w, answer: "no" })));
  assert.ok(r.outcome.facts.find((f) => f.kind === "access").windows.length > 3, "more times were offered than asked about");
  assert.match(outcomeWords(r.outcome, r), /The tenant's page said no to all 3 times we asked about\./);
  const words = (answers) => outcomeWords({ facts: [{ kind: "access", windows: ["2026-12-14T09:00", "2026-12-14T13:00"] }] }, { today: () => today, offers: new Map(), answers });
  assert.equal(words({ "2026-12-14T13:00": "no" }), "No visit fits yet. The tenant's page said no to the one time we asked about.");
  assert.doesNotMatch(words(null), /tenant/);
});

test("step 3: the booking request carries the window, the offer and the receipt hash; the booking must match them", async () => {
  const r = fresh();
  await r.acceptOffers([await lineOf("larkspur")]);
  await r.pickVisit(r.askedWindows.map((w) => ({ window: w, answer: "yes" })));
  const d = r.receipt.receipt.decision;
  const step3 = r.requests(3).requests[0];
  assert.equal(step3.tool, "larkspur_repairs");
  assert.equal(step3.request, `Book window ${d.window} of offer ${d.offer}, receipt hash ${r.receipt.sha256}.`);
  assert.ok(step3.request.length <= 140);
  const right = { reference: referenceOf(r), window: d.window, receiptSha256: r.receipt.sha256 };
  assert.match((await r.recordBooking({ ...right, receiptSha256: "0".repeat(64) }, "larkspur")).reason, /receipt is/);
  assert.match((await r.recordBooking({ ...right, window: "2030-01-01T09:00" }, "larkspur")).reason, /picked visit is/);
  // The reference is worked out from the visit and its receipt: one that only looks like a
  // reference is refused, and so is the right one from another contractor's site.
  const refused = { ok: false, reason: "Not booked: the booking reference does not match this visit and its receipt. Press step 3 again." };
  assert.deepEqual(await r.recordBooking({ ...right, reference: "LKB-ABC123" }, "larkspur"), refused);
  assert.deepEqual(await r.takeAnswer("larkspur", `Booked. Reference LKB-ABC123, window ${d.window}, receipt hash ${r.receipt.sha256}.`), refused);
  assert.deepEqual(await r.takeAnswer("thriftwell", `Booked. Reference ${right.reference}, window ${d.window}, receipt hash ${r.receipt.sha256}.`), refused);
  assert.equal(r.booking, null);
  assert.equal(r.step, 3);
  assert.equal((await r.recordBooking(right, "larkspur")).ok, true);
  assert.equal(r.step, "done");
  assert.equal(r.view().booking.reference, right.reference);
});

test("the booking reference a contractor's site gives is the one this site works out", async () => {
  const r = fresh();
  await r.takeAnswer("larkspur", await lineOf("larkspur"));
  await r.takeAnswer("tenant-door", answerLine(r.askedWindows.map((w) => [w, "yes"])));
  const d = r.receipt.receipt.decision;
  const booked = await book({ offerId: d.offer, window: d.window, receiptSha256: r.receipt.sha256, contactName: "Dana" }, party.larkspur, terms.larkspur, today);
  assert.equal(booked.reference, referenceOf(r));
  assert.equal((await r.takeAnswer("larkspur", `Booked. Reference ${booked.reference}, window ${booked.window}, receipt hash ${booked.receiptSha256}.`)).ok, true);
});

test("step 2 reads only the tenant's answer line: words, a changed line, other times and another page's line are refused, with no visit and no receipt", async () => {
  const r = fresh();
  await r.takeAnswer("larkspur", await lineOf("larkspur"));
  const [first, ...rest] = r.askedWindows;
  const line = answerLine([[first, "no"], ...rest.map((w) => [w, "yes"])]);
  const refused = async (text, reason) => {
    const got = await r.takeAnswer("tenant-door", text);
    assert.deepEqual(got, { ok: false, reason });
    assert.equal(r.receipt, null);
    assert.equal(r.answers, null);
    assert.equal(r.step, 2);
    assert.equal(r.rejected.get("tenant-door"), reason, "the board shows the tenant's row as refused");
  };
  const NO_LINE = "Answer refused: the tenant's page answered without its answer line, so the site cannot check it. Press step 2 again to ask it.";
  const CHANGED = "Answer refused: the tenant's answer was changed on the way, so it does not match what the tenant's page wrote. Press step 2 again to ask it.";
  const OTHER_TIMES = "Answer refused: the tenant's page answered for other times than the ones it was asked about. Press step 2 again to ask it.";
  // Every time with a yes, in words.
  await refused(r.askedWindows.map((w) => `${w} yes`).join("\n"), NO_LINE);
  await refused("Nobody is home this week.", NO_LINE);
  // One no turned into a yes under the same checksum.
  await refused(line.replace("=no", "=yes"), CHANGED);
  // A right line of the tenant's page, but not for the times asked: others, not all, one more, one twice.
  const later = r.askedWindows.map((w) => `${addDays(w.slice(0, 10), 7)}${w.slice(10)}`);
  await refused(answerLine(later.map((w) => [w, "yes"])), OTHER_TIMES);
  await refused(answerLine(rest.map((w) => [w, "yes"])), OTHER_TIMES);
  await refused(answerLine([...r.askedWindows, later[0]].map((w) => [w, "yes"])), OTHER_TIMES);
  await refused(answerLine([[first, "no"], ...r.askedWindows.map((w) => [w, "yes"])]), OTHER_TIMES);
  await refused(answerLine(r.askedWindows.map((w) => [w, "yes"]), "other-door"), "Answer refused: this answer line is not from the tenant's page.");
  // The line as the page's server wrote it, with a sentence next to it.
  const picked = await r.takeAnswer("tenant-door", `${line}\nSomeone can open the door at two of these times.`);
  assert.equal(picked.agreed, true);
  assert.equal(picked.visit.window, rest[0]);
  assert.equal(r.rejected.has("tenant-door"), false);
});

test("an offer worked out for another deadline or another borough, or another contractor's line, is refused", async () => {
  const refusedFor = async (id, text, want, words) => {
    const r = fresh();
    const got = await r.takeAnswer(id, text);
    assert.equal(got.ok, false, text);
    assert.equal(r.offers.size, 0);
    assert.deepEqual(r.problems(id), [want]);
    assert.equal(offerWhy(r.problems(id), { today }), words);
    return r;
  };
  // Thriftwell's price depends on the deadline: a right line for a nearer one is $25 dearer.
  const near = addDays(today, 5);
  const dear = await lineOf("thriftwell", { correctBy: near });
  assert.notEqual(/usd=(\d+)/.exec(dear)[1], /usd=(\d+)/.exec(await lineOf("thriftwell"))[1]);
  await refusedFor("thriftwell", dear, { kind: "by", by: near, needed: correctBy },
    `Offer refused: the offer was worked out for a deadline of ${day(near, { today })}, and this violation's deadline is ${day(correctBy, { today })}.`);
  await refusedFor("larkspur", await lineOf("larkspur", { borough: "QUEENS" }), { kind: "borough", borough: "QUEENS", needed: "BROOKLYN" },
    "Offer refused: the offer is for work in Queens, and this building is in Brooklyn.");
  // Larkspur's own right line, in the answer of Thriftwell's site.
  const r = await refusedFor("thriftwell", await lineOf("larkspur"), { kind: "other-site" }, "Offer refused: this offer line is another contractor's.");
  assert.deepEqual(r.problems("larkspur"), [], "Larkspur's row is as it was");
});

test("an overdue violation has no cut-off: the earliest yes wins and the receipt says how overdue", async () => {
  const r = new Repair({ partners, licence, today: () => today, ownerLimit: 400 });
  const due = addDays(today, -10);
  r.start(building, violation({ correctBy: due }));
  const line = (await makeOffer({ trade: "plaster_paint", borough: "BROOKLYN", correctBy: due }, party.larkspur, terms.larkspur, today)).line;
  await r.acceptOffers([line]);
  const result = await r.pickVisit(r.askedWindows.map((w) => ({ window: w, answer: "yes" })));
  assert.equal(result.agreed, true);
  assert.equal(result.visit.deadlines[0].overdueDays, 10);
});

test("the partners' own answers drive the three steps: offer lines, the tenant's yes or no, the booking", async () => {
  const r = fresh();
  const lark = await lineOf("larkspur");
  // Answers as the partners' assistants write them, taken in the order they came.
  const both = await Promise.all([
    r.takeAnswer("larkspur", `${lark}\n$310, three windows, valid for two days.`),
    r.takeAnswer("thriftwell", `Here is the offer:\n${await lineOf("thriftwell")}`),
  ]);
  assert.deepEqual(both.map((x) => x.ok), [true, true]);
  assert.equal(r.offers.size, 2);
  assert.equal(r.step, 2);
  const [first, ...rest] = r.askedWindows;
  const picked = await r.takeAnswer("tenant-door", `Here is the answer:\n${answerLine([[first, "no"], ...rest.map((w) => [w, "yes"])])}`);
  assert.equal(picked.agreed, true);
  assert.equal(picked.visit.window, rest[0]);
  const d = r.receipt.receipt.decision;
  const booked = await r.takeAnswer("larkspur", `Booked. Reference ${referenceOf(r)} for ${d.window}; receipt hash ${r.receipt.sha256}.`);
  assert.equal(booked.ok, true);
  assert.equal(r.step, "done");
});

test("a partner's answer with a changed line, no line or no booking changes nothing and says why", async () => {
  const r = fresh();
  const lark = await lineOf("larkspur");
  const changed = await r.takeAnswer("larkspur", lark.replace(/usd=(\d+)/, (_, n) => `usd=${Number(n) - 25}`));
  assert.match(changed.results[0].reason, /checksum does not match/);
  assert.match((await r.takeAnswer("thriftwell", "Sorry, we do not quote this trade.")).reason, /^No offer line in the answer: “Sorry/);
  assert.equal(r.offers.size, 0);
  assert.match((await r.takeAnswer("tenant-door", "Nobody is home this week.")).reason, /^Step 1 first/);
  await r.takeAnswer("larkspur", lark);
  await r.takeAnswer("tenant-door", answerLine(r.askedWindows.map((w) => [w, "yes"])));
  assert.match((await r.takeAnswer("larkspur", "Not booked: Action window cancelled; action not started.")).reason, /^Not booked\. The contractor's site answered/);
  assert.equal(r.booking, null);
});

// What a partner's own page returned through its bridge in the message (Board.returned): its
// server's answers with their lines, each signed with the partner's key, and a booking as the
// contractor's window gives it. on: the day the server signed; by: another key than the partner's;
// as: the party as the statement names it.
async function signed(line, { on = today, by = null, as = null } = {}) {
  const { offer } = await readOfferLine(line);
  const id = offer ? Object.keys(terms).find((c) => offer.offerId.startsWith(`${party[c].offerPrefix}-`)) : "tenant-door";
  const statement = offer ? offerStatement(as ?? party[id], offer, on) : answerStatement(as ?? party[id], (await readAnswerLine(line)).answers, on);
  return signStatement(statement, by ?? key[id]);
}
const given = (...lines) => Promise.all(lines.map(async (line) => {
  const { offer } = await readOfferLine(line);
  const id = offer && Object.keys(terms).find((c) => offer.offerId.startsWith(`${party[c].offerPrefix}-`));
  return { ok: true, line, signed: await signed(line), ...(offer ? { times: await signStatement(timesStatement(party[id], offer, today), key[id]) } : {}) };
}));
const windowGave = (r, over = {}) => {
  const d = r.receipt.receipt.decision;
  return { ok: true, reference: referenceOf(r), window: d.window, usd: d.usd, licence: party[d.party].licence.number, receiptSha256: r.receipt.sha256, ...over };
};
// Steps 1 and 2 done with both answers returned by their own pages: Larkspur's visit is picked.
const pickedRepair = async () => {
  const r = fresh();
  const lark = await lineOf("larkspur");
  assert.equal((await r.takeAnswer("larkspur", lark, { returned: await given(lark) })).ok, true);
  const yes = answerLine(r.askedWindows.map((w) => [w, "yes"]));
  assert.equal((await r.takeAnswer("tenant-door", yes, { returned: await given(yes) })).agreed, true);
  return r;
};

test("step 2 takes the answer from what the tenant's own page returned in this message: a line it did not give counts for nothing, and its own stands whatever the assistant wrote", async () => {
  const NOT_GIVEN = "Answer refused: the tenant's page did not give this answer line. Press step 2 again to ask it.";
  const r = fresh();
  await r.takeAnswer("larkspur", await lineOf("larkspur"));
  // A line with a right checksum that nobody's server wrote, and what the tenant's page did return.
  const yes = answerLine(r.askedWindows.map((w) => [w, "yes"]));
  const real = answerLine(r.askedWindows.map((w) => [w, "no"]));
  for (const returned of [[], [{ ok: false }], [null, "yes"]]) {
    assert.deepEqual(await r.takeAnswer("tenant-door", yes, { returned }), { ok: false, reason: NOT_GIVEN });
    assert.equal(r.receipt, null);
    assert.equal(r.answers, null);
    assert.equal(r.step, 2);
    assert.equal(r.rejected.get("tenant-door"), NOT_GIVEN, "the board shows the tenant's row as refused");
  }
  // The page's own answer, a no to every time, stands under a yes that the assistant made up.
  const stands = fresh();
  await stands.takeAnswer("larkspur", await lineOf("larkspur"));
  const no = await stands.takeAnswer("tenant-door", yes, { returned: await given(real) });
  assert.deepEqual([no.ok, no.agreed], [true, false]);
  assert.ok(Object.values(stands.answers).every((a) => a === "no"));
  assert.deepEqual([stands.receipt, stands.rejected.has("tenant-door")], [null, false]);
  const picked = await r.takeAnswer("tenant-door", `${yes}\nYes to all.`, { returned: await given(real, yes) });
  assert.equal(picked.agreed, true);
  assert.equal(r.rejected.has("tenant-door"), false);
});

test("step 1 takes the offer from what the contractor's own site returned: a line with another price and a right checksum counts for nothing", async () => {
  const r = fresh();
  const real = await lineOf("larkspur");
  const body = real.replace(/; sum=.*$/, "").replace(/usd=[\d.]+/, "usd=1");
  const forged = `${body}; sum=${sha256(body).slice(0, 8)}`;
  assert.equal((await r.takeAnswer("larkspur", forged, { returned: [] })).ok, false);
  assert.equal(r.offers.size, 0);
  assert.deepEqual(r.problems("larkspur"), [{ kind: "not-given" }]);
  assert.equal(offerWhy(r.problems("larkspur"), { today }), "Offer refused: the contractor's site did not give this offer line.");
  assert.match(r.offerVerdicts().verdicts[0].verdict, /did not give/, "the assistant reads why too");
  // The site gave its offer: that one is on the board, at its own price, whatever the assistant wrote.
  assert.equal((await r.takeAnswer("larkspur", forged, { returned: await given(real) })).ok, true);
  assert.equal(r.offers.get("larkspur").usd, Number(/usd=([\d.]+)/.exec(real)[1]));
  assert.deepEqual(r.problems("larkspur"), []);
  assert.equal(r.step, 2);
  assert.equal((await r.takeAnswer("larkspur", `${real}\n$310.`, { returned: await given(real) })).ok, true);
  assert.deepEqual(r.problems("larkspur"), []);
  assert.equal(r.step, 2);
});

test("step 3 books what the contractor's window returned, whatever its assistant wrote; words alone book nothing", async () => {
  const NOT_CONFIRMED = { ok: false, reason: "Not booked: the contractor's window did not confirm a booking." };
  const r = await pickedRepair();
  const d = r.receipt.receipt.decision;
  // The right reference, which anyone can work out, with no booking from the window.
  const words = `Booked. Reference ${referenceOf(r)}, window ${d.window}, receipt hash ${r.receipt.sha256}.`;
  for (const returned of [[], [{ ok: false, reason: "The visitor chose not to book." }], [{ reference: referenceOf(r) }]]) {
    assert.deepEqual(await r.takeAnswer("larkspur", words, { returned }), NOT_CONFIRMED);
    assert.equal(r.booking, null);
  }
  // Without a reference the contractor's own words are shown.
  assert.deepEqual(await r.takeAnswer("larkspur", "Not booked: The visitor chose not to book.", { returned: [{ ok: false, reason: "The visitor chose not to book." }] }),
    { ok: false, reason: "Not booked. The contractor's site answered: “Not booked: The visitor chose not to book.”" });
  // The window's booking counts when the assistant leaves the hash out or gets it wrong.
  for (const text of ["Booked.", words.replace(r.receipt.sha256, "0".repeat(64)), ""]) {
    const own = await pickedRepair();
    assert.equal((await own.takeAnswer("larkspur", text, { returned: [windowGave(own)] })).ok, true, text);
    assert.deepEqual(own.booking, { reference: referenceOf(own), window: d.window, receiptSha256: own.receipt.sha256, party: "larkspur" });
    assert.equal(own.step, "done");
  }
  // The window's booking for another visit, or from another contractor's site, does not.
  assert.match((await r.takeAnswer("larkspur", words, { returned: [windowGave(r, { window: r.askedWindows.at(-1) })] })).reason, /picked visit is/);
  assert.match((await r.takeAnswer("thriftwell", words, { returned: [windowGave(r)] })).reason, /^Not booked: the booking reference does not match/);
  assert.equal(r.booking, null);
});

test("a booking at another price than the offer's is not recorded, and the board says both prices", async () => {
  const r = await pickedRepair();
  assert.equal(r.receipt.receipt.decision.usd, 310);
  const dearer = await r.takeAnswer("larkspur", "Booked.", { returned: [windowGave(r, { usd: 450 })] });
  assert.deepEqual(dearer, { ok: false,
    reason: `The contractor booked this visit at $450, not the $310 of its offer (reference ${referenceOf(r)}). Check with the contractor before the visit.` });
  assert.equal(r.booking, null);
  assert.equal(r.step, 3);
  // A window that names no price confirms no price.
  assert.equal((await r.takeAnswer("larkspur", "Booked.", { returned: [windowGave(r, { usd: undefined })] })).ok, false);
  assert.equal(r.booking, null);
});

test("a contractor's window may open only for the picked visit: its contractor, offer, window and receipt", async () => {
  const before = fresh();
  assert.equal(before.isPickedVisit("larkspur", {}), false, "no visit is picked yet");
  const r = await pickedRepair();
  const d = r.receipt.receipt.decision;
  const visit = { offerId: d.offer, window: d.window, receiptSha256: r.receipt.sha256 };
  assert.equal(r.isPickedVisit("larkspur", visit), true);
  assert.equal(r.isPickedVisit("thriftwell", visit), false);
  for (const change of [{ offerId: "LK-000000000000" }, { window: r.askedWindows.find((w) => w !== d.window) }, { receiptSha256: "0".repeat(64) }, { window: undefined }]) {
    assert.equal(r.isPickedVisit("larkspur", { ...visit, ...change }), false, JSON.stringify(change));
  }
  assert.equal(r.isPickedVisit("larkspur", undefined), false);
});

test("an offer past its last day is refused, and the board names the day", async () => {
  // Made three days ago and good for two: yesterday was its last day.
  const at = async (day) => (await makeOffer({ trade: "plaster_paint", borough: "BROOKLYN", correctBy }, party.larkspur, terms.larkspur, addDays(today, day))).line;
  const r = fresh();
  assert.equal((await r.takeAnswer("larkspur", await at(-3))).ok, false);
  assert.equal(r.offers.size, 0);
  assert.deepEqual(r.problems("larkspur"), [{ kind: "expired", valid: addDays(today, -1) }]);
  assert.equal(offerWhy(r.problems("larkspur"), { today }), `Offer refused: the offer was valid until ${day(addDays(today, -1), { today })}.`);
  // On its last day it still counts.
  assert.equal((await r.takeAnswer("larkspur", await at(-2))).ok, true);
  assert.deepEqual(r.problems("larkspur"), []);
});

// The offers of both contractors, signed today and good for two days, both licenses valid, on a board
// that stays open past them.
const openBoard = async ({ apartment = "11E" } = {}) => {
  const r = fresh(400);
  r.start(building, violation({ apartment }));
  r.lookUpLicence = async (number) => ({ number, status: "Active", expires: null, register: "sample register" });
  for (const id of ["larkspur", "thriftwell"]) {
    const offer = await makeOffer({ trade: "plaster_paint", borough: "BROOKLYN", correctBy }, party[id], terms[id], today, key[id]);
    assert.equal((await r.takeAnswer(id, offer.line, { returned: [offer] })).ok, true);
  }
  return r;
};
const yesOn = async (r, on) => {
  const line = answerLine(r.askedWindows.map((w) => [w, "yes"]));
  return [line, { returned: [{ ok: true, line, signed: await signed(line, { on: addDays(today, on) }) }] }];
};
const allSigned = async (r) => (await checkSignatures(r.receipt.receipt, async (id) => published[id] ?? null)).filter((s) => s.answers).map((s) => `${s.party}=${s.state}`).join(" ");

test("an offer past its last day leaves a board that stayed open: not asked about, not on a receipt, its row says until when it was valid, and step 1 asks again", async () => {
  const gone = (id) => [{ kind: "expired", valid: addDays(today, id) }];
  const WORDS = `Offer refused: the offer was valid until ${day(addDays(today, 2), { today })}.`;
  // On its last day it still counts, to the receipt.
  const last = await openBoard();
  last.today = () => addDays(today, 2);
  assert.equal(last.view().step, 2);
  await last.takeAnswer("tenant-door", ...await yesOn(last, 2));
  assert.equal(await allSigned(last), "larkspur=signed tenant-door=signed thriftwell=signed");
  // The day after: whatever the visitor does first, no receipt comes of the two offers.
  for (const [name, act] of [["the board is drawn", (r) => assert.equal(r.view().step, 1)], ["step 2 is pressed", (r) => assert.equal(r.stepMessage(2).ok, false)], ["a new limit", (r) => r.setOwnerLimit(390)],
    ["the tenant's answer comes", async (r) => { const [line, given_] = await yesOn(r, 3); assert.notEqual((await r.takeAnswer("tenant-door", line, given_)).agreed, true); }]]) {
    const r = await openBoard();
    r.today = () => addDays(today, 3);
    await act(r);
    assert.equal(r.receipt, null, name);
    const v = r.view();
    assert.deepEqual([v.step, r.offers.size, r.askedWindows, r.problems("larkspur"), r.problems("thriftwell")], [1, 0, [], gone(2), gone(2)], name);
    assert.equal(offerWhy(r.problems("larkspur"), { today }), WORDS);
    assert.match(v.verdicts[0].verdict, new RegExp(`^Offer LK-[0-9A-Z]{12} was valid until ${addDays(today, 2)}\\.$`), "what the assistant reads");
    assert.deepEqual(r.requests(1).requests.map((q) => q.tool), ["larkspur_repairs", "thriftwell_repairs"], `${name}: step 1 asks both again`);
  }
  // A violation of the whole building: a new limit picks the visit at once, and not from such offers.
  const whole = await openBoard({ apartment: "" });
  assert.ok(whole.receipt);
  whole.today = () => addDays(today, 3);
  await whole.setOwnerLimit(390);
  assert.deepEqual([whole.receipt, whole.step, whole.problems("thriftwell")], [null, 1, gone(2)]);
});

test("one offer past its last day: the tenant is asked about the other's times only, and the receipt has the other only", async () => {
  // Both made today, and Larkspur's is good for five days.
  const r = await openBoard();
  const lark = await makeOffer({ trade: "plaster_paint", borough: "BROOKLYN", correctBy }, party.larkspur, { ...terms.larkspur, offerValidDays: 5 }, today, key.larkspur);
  await r.takeAnswer("larkspur", lark.line, { returned: [lark] });
  assert.equal(r.offers.size, 2);
  r.today = () => addDays(today, 3);
  const { request } = r.requests(2).requests[0];
  assert.equal(request, `Is the apartment door open at ${lark.windows.filter((w) => w.slice(0, 10) >= addDays(today, 3)).join(",")}?`);
  assert.deepEqual([[...r.offers.keys()], r.problems("thriftwell")[0].kind, r.problems("larkspur")], [["larkspur"], "expired", []]);
  await r.takeAnswer("tenant-door", ...await yesOn(r, 3));
  assert.equal(await allSigned(r), "larkspur=signed tenant-door=signed");
});

test("the picked offer runs out before step 3: the contractor is not asked, the row says why, and a visit that is booked stays as it is", async () => {
  const r = await openBoard();
  await r.takeAnswer("tenant-door", ...await yesOn(r, 0));
  const { sha256, receipt } = r.receipt;
  const id = receipt.decision.party;
  const booked = windowGave(r);
  assert.equal(r.requests(3).ok, true);
  r.today = () => addDays(today, 3);
  assert.deepEqual(r.requests(3), { ok: false, reason: `The picked offer was valid until ${day(addDays(today, 2), { year: true })}. Press step 1 again for a new one.` });
  assert.deepEqual([r.problems(id)[0].kind, r.usableWindows(id), r.step, r.receipt.sha256], ["expired", [], 3, sha256]);
  // The contractor's window was open over midnight, and its booking comes in now: the visit is booked, and its offer is not called past.
  assert.equal((await r.takeAnswer(id, "Booked.", { returned: [booked] })).ok, true);
  assert.deepEqual([r.view().step, r.offers.size, r.problems(id).some((p) => p.kind === "expired")], ["done", 2, false]);
});

test("a receipt does not land on another violation, nor at another limit, chosen while it was being written", async () => {
  // decide() is held at the start of the writing: what the visitor does then comes before its end.
  const writing = async () => {
    const r = await openBoard();
    const [line, answer] = await yesOn(r, 0);
    const real = r.decide.bind(r);
    let begun;
    const started = new Promise((resolve) => { begun = resolve; });
    r.decide = () => {
      const done = real();
      r.decide = real;
      begun();
      return done;
    };
    const taken = r.takeAnswer("tenant-door", line, answer);
    await started;
    return { r, taken };
  };
  const other = await writing();
  other.r.start(building, violation({ id: "17000002", apartment: "2B" }));
  assert.deepEqual(await other.taken, { ok: false });
  assert.deepEqual([other.r.receipt, other.r.step, other.r.rejected.size, other.r.outcome], [null, 1, 0, null], "the new violation's board is as it was opened");
  const low = await writing();
  await Promise.all([low.r.setOwnerLimit(100), low.taken]);
  assert.deepEqual([low.r.receipt, low.r.outcome.agreed, low.r.rejected.size], [null, false, 0], "$100 is below both prices");
  // Between the two prices, and there and back: the board ends with what the last limit gives.
  const between = await writing();
  await Promise.all([between.r.setOwnerLimit(226), between.taken]);
  assert.deepEqual([between.r.step, between.r.receipt, between.r.answers], [2, null, null], "fewer times are asked about, so the tenant is asked again");
  const back = await writing();
  await Promise.all([back.r.setOwnerLimit(100), back.r.setOwnerLimit(400), back.taken]);
  assert.deepEqual([back.r.step, back.r.receipt, back.r.answers], [2, null, null], "the limit is the same again, the answers are gone");
  const same = await writing();
  await Promise.all([same.r.setOwnerLimit(390), same.taken]);
  assert.deepEqual([same.r.step, same.r.receipt.receipt.decision.usd, Object.keys(same.r.answers).length], [3, 225, same.r.askedWindows.length], "both offers still fit");
});

test("a booking does not land on another violation, nor at another limit, chosen while it was being checked; on the same receipt it does", async () => {
  const picked = async () => {
    const r = await openBoard();
    await r.takeAnswer("tenant-door", ...await yesOn(r, 0));
    return { r, id: r.receipt.receipt.decision.party, booking: windowGave(r) };
  };
  const other = await picked();
  const late = other.r.recordBooking(other.booking, other.id);
  other.r.start(building, violation({ id: "17000002", apartment: "2B" }));
  assert.deepEqual(await late, { ok: false, reason: "No visit has been picked, so there is nothing to book." });
  assert.deepEqual([other.r.booking, other.r.step, other.r.receipt], [null, 1, null]);
  const low = await picked();
  const [booked] = await Promise.all([low.r.recordBooking(low.booking, low.id), low.r.setOwnerLimit(100)]);
  assert.deepEqual([booked.ok, low.r.booking, low.r.step], [false, null, 1]);
  // Another receipt on the board by then: the reason names both.
  const next = await picked();
  const was = next.r.receipt;
  const refused = next.r.recordBooking(next.booking, next.id);
  next.r.receipt = { ...was, sha256: "0".repeat(64) };
  assert.deepEqual(await refused, { ok: false, reason: `The contractor confirmed receipt ${was.sha256}; this visit's receipt is ${"0".repeat(64)}.` });
  assert.equal(next.r.booking, null);
  // A new limit that gives the same receipt again, worked out before the booking comes: it is the same visit.
  const same = await picked();
  await same.r.setOwnerLimit(390);
  assert.equal((await same.r.recordBooking(same.booking, same.id)).ok, true);
  assert.equal(same.r.step, "done");
});

// An answer a partner's page returned, in every way its signature can fail, with the kind of the
// refusal: how the answer is signed, and the keys the partner's site publishes (its own unless said).
// other: another line of the same partner; wrongDay: a day on which its statement does not hold today.
const stranger = await newKey();
const failures = (line, id, { other, wrongDay }) => [
  ["unsigned", async () => ({ ok: true, line })],
  ["signature", async () => ({ ok: true, line, signed: await signed(line, { by: stranger }) })],
  // A true signature of the partner, but of the other line.
  ["signature", async () => ({ ok: true, line, signed: await signed(other) })],
  // The partner list says that the site is a sample, and its statement does not.
  ["signature", async () => ({ ok: true, line, signed: await signed(line, { as: { id } }) })],
  ["signature", async () => ({ ok: true, line, signed: "a signature" })],
  ["no-key", async () => (await given(line))[0], async () => { throw new Error("The key file did not answer."); }],
  ["day", async () => ({ ok: true, line, signed: await signed(line, { on: wrongDay }) })],
];

test("step 1 counts only an offer the contractor's site signed: no signature, another key, another offer's, no key to read, a day to come", async () => {
  const WORDS = {
    unsigned: ["Offer refused: the contractor's site did not sign this offer.", (o) => `Sample Larkspur Repairs's site did not sign offer ${o}.`],
    signature: ["Offer refused: the signature on this offer does not fit the key on the contractor's site.", (o) => `The signature on offer ${o} does not fit the key on Sample Larkspur Repairs's site.`],
    "no-key": ["Offer refused: the contractor's signing key could not be read from its site. Press step 1 again.", () => "The signing key of Sample Larkspur Repairs's site could not be read."],
    day: ["Offer refused: the contractor's site signed this offer on a later day than today on this computer. Check the computer's date.", (o) => `Offer ${o} was signed for a later day than today on this computer.`],
  };
  const lark = await lineOf("larkspur");
  const { offerId } = (await readOfferLine(lark)).offer;
  // The same offer at $1: a line anyone can write, next to the true signature of the real one.
  const body = lark.replace(/; sum=.*$/, "").replace(/usd=[\d.]+/, "usd=1");
  const cheap = `${body}; sum=${sha256(body).slice(0, 8)}`;
  const one = fresh();
  assert.equal((await one.takeAnswer("larkspur", cheap, { returned: [{ ok: true, line: cheap, signed: await signed(lark) }] })).ok, false);
  assert.deepEqual(one.problems("larkspur").map((p) => p.kind), ["signature"]);
  for (const [kind, answer, lookUp = keys] of failures(lark, "larkspur", { other: await lineOf("larkspur", { trade: "carpentry" }), wrongDay: addDays(today, 1) })) {
    const r = fresh();
    r.lookUpKeys = lookUp;
    assert.equal((await r.takeAnswer("larkspur", lark, { returned: [await answer()] })).ok, false, kind);
    assert.equal(r.offers.size, 0);
    assert.equal(r.problems("larkspur")[0].kind, kind);
    assert.equal(offerWhy(r.problems("larkspur"), { today }), WORDS[kind][0]);
    assert.equal(r.rejected.get("larkspur"), WORDS[kind][1](offerId), "what the assistant reads");
    // Asked again, with its own signature and its key there, the offer is taken.
    r.lookUpKeys = keys;
    assert.equal((await r.takeAnswer("larkspur", lark, { returned: await given(lark) })).ok, true, kind);
    assert.deepEqual(r.problems("larkspur"), []);
  }
});

test("step 2 counts only an answer the tenant's page signed today", async () => {
  const WORDS = {
    unsigned: "Answer refused: the tenant's page did not sign this answer. Press step 2 again to ask it.",
    signature: "Answer refused: the signature on this answer does not fit the key on the tenant's page. Press step 2 again to ask it.",
    "no-key": "Answer refused: the signing key of the tenant's page could not be read. Press step 2 again to ask it.",
    day: "Answer refused: the tenant's page signed this answer on another day than today on this computer. Check the computer's date, then press step 2 again.",
  };
  const lark = await lineOf("larkspur");
  const r = fresh();
  await r.takeAnswer("larkspur", lark, { returned: await given(lark) });
  const yes = answerLine(r.askedWindows.map((w) => [w, "yes"]));
  const no = answerLine(r.askedWindows.map((w) => [w, "no"]));
  for (const [kind, answer, lookUp = keys] of failures(yes, "tenant-door", { other: no, wrongDay: addDays(today, -1) })) {
    r.lookUpKeys = lookUp;
    const refused = { ok: false, reason: WORDS[kind] };
    assert.deepEqual(await r.takeAnswer("tenant-door", yes, { returned: [await answer()] }), refused, kind);
    assert.equal(r.rejected.get("tenant-door"), WORDS[kind]);
    assert.deepEqual([r.receipt, r.answers, r.doorSigned, r.step], [null, null, null, 2]);
    r.noteAsked("tenant-door", "allowed");
  }
  r.lookUpKeys = keys;
  assert.equal((await r.takeAnswer("tenant-door", yes, { returned: await given(yes) })).agreed, true);
});

test("a partner's keys are read once for the page, and once more when none of them fits: the site may have a new key", async () => {
  const lark = await lineOf("larkspur");
  const asked = [];
  const old = [publicKey(stranger)];
  const r = fresh();
  r.lookUpKeys = async (partner, { fresh: again }) => {
    asked.push([partner.id, again]);
    return again ? [...old, ...published.larkspur] : old;
  };
  assert.equal((await r.takeAnswer("larkspur", lark, { returned: await given(lark) })).ok, true, "the new key is in the file read again");
  assert.deepEqual(asked, [["larkspur", false], ["larkspur", true]]);
  asked.length = 0;
  r.lookUpKeys = async (partner, { fresh: again }) => {
    asked.push(again);
    return published[partner.id];
  };
  await r.takeAnswer("larkspur", lark, { returned: await given(lark) });
  assert.deepEqual(asked, [false], "a key that fits is not read again");
});

test("the signatures go onto the receipt and pass its check; the subject then names the job as the contractors were told it", async () => {
  const r = await pickedRepair();
  const { receipt, text, sha256 } = r.receipt;
  assert.deepEqual((await checkSignatures(receipt, async (id) => published[id] ?? null)).map((s) => [s.party, s.state]),
    [["larkspur", "signed"], ["owner", "unsigned"], ["tenant-door", "signed"]]);
  assert.deepEqual([receipt.subject.work, receipt.subject.borough, receipt.subject.correctBy], ["plaster_paint", "BROOKLYN", correctBy]);
  const check = await verifyReceipt(text, sha256);
  assert.deepEqual([check.hashMatches, check.choiceFollows], [true, true]);
  // Only the text and its signature go onto the receipt, whatever else the partner's page put next to them.
  const lark = await lineOf("larkspur");
  const [answer] = await given(lark);
  const own = fresh();
  await own.takeAnswer("larkspur", lark, { returned: [{ ...answer, signed: { ...answer.signed, more: undefined } }] });
  assert.deepEqual(own.offers.get("larkspur").signed, answer.signed);
  // A violation of the whole building: the contractors' signatures, and no tenant.
  const whole = fresh();
  whole.start(building, violation({ apartment: "" }));
  for (const id of ["larkspur", "thriftwell"]) {
    const line = await lineOf(id);
    await whole.takeAnswer(id, line, { returned: await given(line) });
  }
  assert.deepEqual((await checkSignatures(whole.receipt.receipt, async (id) => published[id] ?? null)).filter((s) => s.answers).map((s) => [s.party, s.state]),
    [["larkspur", "signed"], ["thriftwell", "signed"]]);
  // With no signature in the deal (an example run recorded before the sites signed) the receipt is as before.
  const bare = fresh();
  await bare.takeAnswer("larkspur", lark);
  await bare.takeAnswer("tenant-door", answerLine(bare.askedWindows.map((w) => [w, "yes"])));
  assert.deepEqual(Object.keys(bare.receipt.receipt.subject), ["building", "violation", "work"]);
  assert.ok(!bare.receipt.text.includes('"signed"'));
});

// Both offers in, signed, each license valid or Thriftwell's expired, and the tenant's yes to every
// time asked at this limit.
const agreedAt = async (limit, { thriftwell = "Active" } = {}) => {
  const r = fresh(limit);
  r.lookUpLicence = async (number) => ({ number, status: number === party.thriftwell.licence.number ? thriftwell : "Active", expires: null, register: "sample register" });
  for (const id of ["larkspur", "thriftwell"]) {
    const line = await lineOf(id);
    await r.takeAnswer(id, line, { returned: await given(line) });
  }
  if (r.step === 2) {
    const yes = answerLine(r.askedWindows.map((w) => [w, "yes"]));
    await r.takeAnswer("tenant-door", yes, { returned: await given(yes) });
  }
  return r;
};
const offersOn = ({ receipt }) => receipt.parties.flatMap((p) => p.terms.filter((t) => t.kind === "offer").map((t) => ({ party: p.id, usd: t.usd })));
const PRICES = { larkspur: 310, thriftwell: 225 };

test("a limit between the two prices: the dearer contractor is not on the receipt, and the visit is the one picked from both offers", async () => {
  for (const limit of [225, 226, 300, 309, 309.99]) {
    const r = await agreedAt(limit);
    assert.deepEqual(offersOn(r.receipt), [{ party: "thriftwell", usd: PRICES.thriftwell }], `$${limit}`);
    assert.ok(!r.receipt.text.includes(r.offers.get("larkspur").offerId) && !r.receipt.text.includes("SAMPLE-HIC-1001"));
    const whole = solve(r.deal(r.answers));
    assert.equal(r.deal(r.answers).parties.length, 4, "the visit is picked from both offers");
    assert.deepEqual(r.receipt.receipt.decision, whole.decision);
    const check = await verifyReceipt(r.receipt.text, r.receipt.sha256);
    assert.deepEqual([check.hashMatches, check.choiceFollows], [true, true]);
    assert.deepEqual((await checkSignatures(r.receipt.receipt, async (id) => published[id] ?? null)).filter((s) => s.answers).map((s) => [s.party, s.state]),
      [["tenant-door", "signed"], ["thriftwell", "signed"]]);
    // On the board both offers stay, the dearer one with its reason.
    assert.deepEqual([...r.offers.keys()], ["larkspur", "thriftwell"]);
    assert.deepEqual(r.problems("larkspur"), [{ kind: "price", usd: PRICES.larkspur, limit }]);
  }
});

test("a limit at the dearer price or above it: both contractors are on the receipt, also one whose license has expired", async () => {
  for (const limit of [310, 311, 800]) {
    for (const thriftwell of ["Active", "Expired"]) {
      const r = await agreedAt(limit, { thriftwell });
      assert.deepEqual(offersOn(r.receipt), Object.entries(PRICES).map(([id, usd]) => ({ party: id, usd })), `$${limit}, ${thriftwell}`);
      assert.deepEqual(r.receipt.receipt.decision, solve(r.deal(r.answers)).decision);
    }
  }
});

test("a limit below every usable price: no receipt, and the smallest raise still counts the dearer offer", async () => {
  for (const [limit, options, raise] of [[200, {}, 25], [309, { thriftwell: "Expired" }, 1], [200, { thriftwell: "Expired" }, 110]]) {
    const r = await agreedAt(limit, options);
    assert.equal(r.receipt, null);
    assert.match(r.view().outcome, new RegExp(`^No agreement\\. Raise the limit by \\$${raise}\\.`));
  }
  // The tenant's no to every time of the cheaper offer: the reasons, too, are worked out from both.
  const r = await agreedAt(309);
  const no = answerLine(r.askedWindows.map((w) => [w, "no"]));
  assert.equal((await r.takeAnswer("tenant-door", no, { returned: await given(no) })).agreed, false);
  assert.equal(r.outcome.text, r.explain(solve(r.deal(r.answers))).text);
  assert.notEqual(r.outcome.text, r.explain(solve(r.deal(r.answers, { withinLimit: true }))).text);
});

test("a new limit keeps a signed answer only whole: for the same times and on the day it was signed", async () => {
  // Both offers usable, at two prices: the limit decides whose times are asked about.
  const r = fresh();
  r.lookUpLicence = async (number) => ({ number, status: "Active", expires: null, register: "sample register" });
  for (const id of ["larkspur", "thriftwell"]) {
    const line = await lineOf(id);
    await r.takeAnswer(id, line, { returned: await given(line) });
  }
  const { usd: cheap } = r.offers.get("thriftwell");
  const all = r.askedWindows;
  const yes = answerLine(all.map((w) => [w, "yes"]));
  await r.takeAnswer("tenant-door", yes, { returned: await given(yes) });
  const { sha256 } = r.receipt;
  await r.setOwnerLimit(345);
  assert.deepEqual(r.askedWindows, all);
  assert.deepEqual([r.step, r.receipt?.sha256], [3, sha256], "the same times: the answer stays, with its signature");
  await r.setOwnerLimit(cheap);
  assert.ok(r.askedWindows.length < all.length && r.askedWindows.every((w) => all.includes(w)));
  assert.deepEqual([r.step, r.answers, r.doorSigned, r.receipt], [2, null, null, null], "fewer times: the tenant's page is asked again");
  // The day after, the same times: the answer was signed for its own day only.
  const next = await pickedRepair();
  const times = next.askedWindows;
  next.today = () => addDays(today, 1);
  await next.setOwnerLimit(345);
  assert.deepEqual(next.askedWindows, times);
  assert.deepEqual([next.step, next.answers, next.doorSigned, next.receipt], [2, null, null, null]);
});

test("an answer does not land on another violation planned before it came in, or while its signing key or its license was being read", async () => {
  // The next violation needs the same work by the same date in the same building: nothing but the plan tells the two apart.
  const next = () => violation({ id: "17000002", apartment: "2B" });
  const pause = () => new Promise((resolve) => setTimeout(resolve, 20));
  const lark = await lineOf("larkspur");
  const thrift = await lineOf("thriftwell");
  for (const slow of ["lookUpKeys", "lookUpLicence"]) {
    const r = fresh();
    const quick = r[slow];
    let open;
    const gate = new Promise((resolve) => { open = resolve; });
    r[slow] = async (...args) => {
      await gate;
      return quick(...args);
    };
    // Two answers: the second waits in the queue for the first.
    const taken = [r.takeAnswer("larkspur", lark, { returned: await given(lark) }), r.takeAnswer("thriftwell", thrift, { returned: await given(thrift) })];
    await pause();
    r.start(building, next());
    open();
    assert.deepEqual(await Promise.all(taken), [{ ok: false }, { ok: false }], slow);
    assert.deepEqual([r.offers.size, r.rejected.size, r.refusals.size, r.askedWindows, r.step], [0, 0, 0, null, 1], slow);
    assert.equal((await r.takeAnswer("larkspur", lark, { returned: await given(lark) })).ok, true, "an answer to the new plan counts");
  }
  // A refusal that comes late is not written in the new plan's rows either.
  const late = fresh();
  let fail;
  late.lookUpKeys = () => new Promise((_, reject) => { fail = reject; });
  const refused = late.takeAnswer("larkspur", lark, { returned: await given(lark) });
  await pause();
  late.start(building, next());
  fail(new Error("The key file did not answer."));
  assert.deepEqual(await refused, { ok: false });
  assert.deepEqual([late.rejected.size, late.refusals.size, late.askedWindows], [0, 0, null]);
  // Nor does an answer that only comes in then: the board says in which plan the partner was asked.
  late.lookUpKeys = keys;
  const before = late.plans - 1;
  for (const text of [lark, lark.replace("usd=310", "usd=290")]) assert.deepEqual(await late.takeAnswer("larkspur", text, { returned: await given(lark), plan: before }), { ok: false }, text);
  assert.deepEqual(await late.takeAnswer("tenant-door", answerLine([[`${addDays(today, 2)}T09:00`, "yes"]]), { returned: [], plan: before }), { ok: false });
  assert.deepEqual([late.offers.size, late.rejected.size, late.askedWindows], [0, 0, null]);
  assert.equal((await late.takeAnswer("larkspur", lark, { returned: await given(lark), plan: late.plans })).ok, true);
  const all = answerLine(late.askedWindows.map((w) => [w, "yes"]));
  assert.deepEqual(await late.takeAnswer("tenant-door", all, { returned: await given(all), plan: before }), { ok: false });
  assert.deepEqual([late.answers, late.receipt, late.rejected.size], [null, null, 0]);
  const r = fresh();
  await r.takeAnswer("larkspur", lark, { returned: await given(lark) });
  const yes = answerLine(r.askedWindows.map((w) => [w, "yes"]));
  let open;
  const gate = new Promise((resolve) => { open = resolve; });
  r.lookUpKeys = async (partner) => {
    await gate;
    return published[partner.id];
  };
  const answer = r.takeAnswer("tenant-door", yes, { returned: await given(yes) });
  await pause();
  r.start(building, next());
  open();
  assert.deepEqual(await answer, { ok: false });
  assert.deepEqual([r.rejected.size, r.answers, r.receipt], [0, null, null]);
});

// The servers of the partners, with their own code and the keys above: a contractor's offer made on a
// day (0 is today), and what the tenant's page answers today to step 2 as the page asks it, the times
// of the step and the contractors' lists the page has for them. This tenant is home at every time;
// with the door nobody, at none.
const offerOf = (id, on = 0, over = {}) => makeOffer({ trade: "plaster_paint", borough: "BROOKLYN", correctBy, ...over }, party[id], terms[id], addDays(today, on), key[id]);
const home = { hours: Object.fromEntries(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => [d, ["09:00", "13:00"]])), away: [] };
const nobody = { hours: {}, away: [] };
const doorAnswer = (r, { windows = r.askedWindows, offered = r.offeredTimes(windows), door = home } = {}) =>
  answerWithLine({ windows, offered }, party["tenant-door"], door, published, today, key["tenant-door"]);
const listsOf = (r) => r.offeredTimes(r.askedWindows ?? []);
const take = (r, id, offer) => r.takeAnswer(id, offer.line, { returned: [offer] });

test("the lists for the tenant's page are those of the offers whose times are asked about, each out of the value its offer came in", async () => {
  const [lark, thrift] = [await offerOf("larkspur"), await offerOf("thriftwell")];
  const both = fresh(400);
  both.lookUpLicence = async (number) => ({ number, status: "Active", expires: null, register: "sample register" });
  assert.deepEqual(listsOf(both), []);
  // The contractor's page returned another offer first, with another list: the one next to the taken line counts.
  const other = await offerOf("larkspur", 0, { trade: "carpentry" });
  other.times = await signStatement({ ...JSON.parse(other.times.statement), windows: [`${addDays(today, 9)}T09:00`] }, key.larkspur);
  await both.takeAnswer("larkspur", lark.line, { returned: [other, { ...lark, times: { ...lark.times, more: 1 } }] });
  assert.deepEqual(listsOf(both), [lark.times], "the text and its signature, and nothing else");
  await take(both, "thriftwell", thrift);
  assert.deepEqual(listsOf(both), [lark.times, thrift.times]);
  assert.equal((await doorAnswer(both)).ok, true);
  // Only the offers with one of the times that are asked about, whatever the board asks about by now: a
  // limit below the dearer price is set while the tenant's page is being asked about both offers' times.
  assert.deepEqual(both.offeredTimes([thrift.windows.find((w) => !lark.windows.includes(w))]), [thrift.times]);
  assert.deepEqual(both.offeredTimes([]), []);
  const asked = both.askedWindows;
  await both.setOwnerLimit(thrift.usd);
  assert.ok(both.askedWindows.length < asked.length);
  const answered = await doorAnswer(both, { windows: asked });
  assert.equal(answered.ok, true, "no refusal that is not true");
  assert.match((await both.takeAnswer("tenant-door", answered.line, { returned: [answered] })).reason, /answered for other times than the ones it was asked about\. Press step 2 again/);
  assert.equal((await doorAnswer(both)).ok, true, "and the step pressed again is answered");
  // With the offers go their lists: past their last day, and at another violation.
  for (const leave of [(r) => { r.today = () => addDays(today, 3); r.view(); }, (r) => r.start(building, violation())]) {
    const r = fresh();
    await take(r, "larkspur", lark);
    assert.deepEqual(r.offeredTimes(lark.windows), [lark.times]);
    leave(r);
    assert.deepEqual(r.offeredTimes(lark.windows), []);
  }
  // A list is on no receipt and in nothing the assistant reads.
  const r = fresh();
  await take(r, "larkspur", lark);
  const good = await doorAnswer(r);
  assert.equal((await r.takeAnswer("tenant-door", good.line, { returned: [good] })).agreed, true);
  assert.ok(!`${r.receipt.text}${JSON.stringify(r.view())}`.includes("offered-times"));
});

test("an offer without the list of its times is refused in its contractor's row, and step 2 goes on with the other's; a violation of the whole building needs no list", async () => {
  const [lark, thrift] = [await offerOf("larkspur"), await offerOf("thriftwell")];
  for (const times of [undefined, null, "x", {}, { statement: "x" }, { sig: "x" }]) {
    const r = fresh(400);
    r.lookUpLicence = async (number) => ({ number, status: "Active", expires: null, register: "sample register" });
    assert.equal((await take(r, "larkspur", { ...lark, times })).ok, false);
    assert.equal(r.rejected.get("larkspur"), `Offer ${lark.offerId} came without the signed list of its times, which the tenant's page asks for.`, "what the assistant reads");
    assert.deepEqual([r.offers.size, r.step, r.problems("larkspur")], [0, 1, [{ kind: "no-list" }]]);
    assert.equal(offerWhy(r.problems("larkspur"), { today }), "Offer refused: it came without the signed list of its times, which the tenant's page asks for.");
    // The other contractor's times alone are asked about, and one of them is picked.
    await take(r, "thriftwell", thrift);
    assert.deepEqual([r.step, r.askedWindows], [2, [...thrift.windows].sort()]);
    const answered = await doorAnswer(r);
    assert.equal((await r.takeAnswer("tenant-door", answered.line, { returned: [answered] })).agreed, true);
    assert.equal(r.receipt.receipt.decision.party, "thriftwell");
  }
  const whole = fresh(400);
  whole.start(building, violation({ apartment: "" }));
  assert.equal((await take(whole, "larkspur", { ...lark, times: undefined })).ok, true);
  assert.equal(whole.receipt.receipt.decision.party, "larkspur");
});

const NOT_TODAY = "Answer refused: the tenant's page said: “This page answers only for offers made today. Ask the contractors again.”";
const NO_LINE = "Answer refused: the tenant's page answered without its answer line, so the site cannot check it. Press step 2 again to ask it.";

test("a board left open past midnight: the tenant's row says why its page refused, step 1 asks again, and then step 2 picks the visit", async () => {
  const r = fresh();
  r.today = () => addDays(today, -1);
  for (const id of ["larkspur", "thriftwell"]) await take(r, id, await offerOf(id, -1));
  r.today = () => today;
  assert.equal(r.view().step, 2, "the offers are still good, and step 2 can be pressed");
  const refused = await doorAnswer(r);
  assert.deepEqual(await r.takeAnswer("tenant-door", `Could not answer: ${refused.reason}`, { returned: [refused] }), { ok: false, reason: NOT_TODAY });
  assert.equal(r.rejected.get("tenant-door"), NOT_TODAY);
  assert.deepEqual([r.step, r.answers, r.receipt], [2, null, null]);
  // Step 1 asks both again; with the first offer of today what the tenant's page said is over, and
  // those offers open the door.
  assert.deepEqual(r.requests(1).requests.map((q) => q.tool), ["larkspur_repairs", "thriftwell_repairs"]);
  assert.equal((await take(r, "larkspur", { ...await offerOf("larkspur"), signed: undefined })).ok, false);
  assert.equal(r.rejected.get("tenant-door"), NOT_TODAY, "an offer that is refused changes nothing in the tenant's row");
  for (const id of ["larkspur", "thriftwell"]) {
    assert.equal((await take(r, id, await offerOf(id))).ok, true);
    assert.equal(r.rejected.has("tenant-door"), false);
  }
  const answered = await doorAnswer(r);
  assert.equal((await r.takeAnswer("tenant-door", answered.line, { returned: [answered] })).agreed, true);
  assert.deepEqual([r.step, r.rejected.size], [3, 0]);
});

test("step 1 asks every contractor when an offer on the board is of an earlier day, also those that declined or did not answer", async () => {
  const both = ["larkspur_repairs", "thriftwell_repairs"];
  const asked = (r) => r.requests(1).requests.map((q) => q.tool);
  // One contractor answered yesterday; the other was declined.
  const r = fresh();
  r.today = () => addDays(today, -1);
  await take(r, "larkspur", await offerOf("larkspur", -1));
  assert.deepEqual(asked(r), ["thriftwell_repairs"], "on the same day only the one with no answer");
  r.today = () => today;
  assert.equal(r.step, 2);
  assert.deepEqual(asked(r), both);
  await take(r, "larkspur", await offerOf("larkspur"));
  assert.deepEqual(asked(r), ["thriftwell_repairs"]);
  assert.equal((await doorAnswer(r)).ok, true);
  // The picked offer has run out before step 3, which says to press step 1 for a new one.
  const picked = fresh();
  picked.today = () => addDays(today, -3);
  await take(picked, "larkspur", await offerOf("larkspur", -3));
  const yes = answerLine(picked.askedWindows.map((w) => [w, "yes"]));
  await picked.takeAnswer("tenant-door", yes, { returned: [{ ok: true, line: yes, signed: await signed(yes, { on: addDays(today, -3) }) }] });
  picked.today = () => today;
  assert.match(picked.requests(3).reason, /Press step 1 again for a new one\.$/);
  assert.deepEqual(asked(picked), both);
  assert.equal((await take(picked, "larkspur", await offerOf("larkspur"))).ok, true);
  assert.equal(picked.step, 2);
});

test("an offer of today takes the ones of an earlier day off the board: step 2 goes on without a contractor that does not answer again, and step 1 asks it", async () => {
  const valid = async (number) => ({ number, status: "Active", expires: null, register: "sample register" });
  // Both answered yesterday, both licenses are valid.
  const yesterdays = async (apartment = "11E") => {
    const r = fresh(400);
    r.start(building, violation({ apartment }));
    r.lookUpLicence = valid;
    r.today = () => addDays(today, -1);
    for (const id of ["larkspur", "thriftwell"]) await take(r, id, await offerOf(id, -1));
    r.today = () => today;
    return r;
  };
  for (const [silent, first] of [["larkspur", "thriftwell"], ["thriftwell", "larkspur"]]) {
    const r = await yesterdays();
    const one = await offerOf(first);
    assert.equal((await take(r, first, one)).ok, true);
    assert.deepEqual([[...r.offers.keys()], r.problems(silent), r.rejected.size, r.step], [[first], [], 0, 2], "no offer of the other, and no refusal of it");
    assert.deepEqual(r.askedWindows, one.windows.filter((w) => w.slice(0, 10) >= today).sort());
    const answered = await doorAnswer(r);
    assert.equal((await r.takeAnswer("tenant-door", answered.line, { returned: [answered] })).agreed, true);
    assert.equal(r.receipt.receipt.decision.party, first);
    assert.deepEqual(r.requests(1).requests.map((q) => q.tool), [`${silent}_repairs`]);
    // It answers after all, later than the first: both offers are of today, and both stay.
    assert.equal((await take(r, silent, await offerOf(silent))).ok, true);
    assert.deepEqual([...r.offers.keys()].sort(), ["larkspur", "thriftwell"]);
    assert.equal((await doorAnswer(r)).ok, true);
  }
  // An offer that is itself of yesterday, on its way at midnight, takes nothing off.
  const late = await yesterdays();
  assert.equal((await take(late, "thriftwell", await offerOf("thriftwell", -1))).ok, true);
  assert.equal(late.offers.size, 2);
  // Nor does a refused one, nor any once a visit is booked.
  const unsigned = await yesterdays();
  assert.equal((await take(unsigned, "thriftwell", { ...await offerOf("thriftwell"), signed: undefined })).ok, false);
  assert.equal(unsigned.offers.size, 2);
  const booked = await yesterdays();
  booked.booking = { reference: "LKB-000000" };
  await take(booked, "thriftwell", await offerOf("thriftwell"));
  assert.equal(booked.offers.size, 2);
  // A violation of the whole building asks no tenant's page: the offers are good to their last day.
  const whole = await yesterdays("");
  await take(whole, "thriftwell", await offerOf("thriftwell"));
  assert.equal(whole.offers.size, 2);
  assert.ok(whole.receipt);
});

test("the tenant's row quotes only a refusal that the tenant's page itself returned in the message, and only when the page gave no line, and above the assistant's words", async () => {
  const lark = await offerOf("larkspur");
  const r = fresh();
  await take(r, "larkspur", lark);
  const refused = await doorAnswer(r, { offered: [] });
  const NO_LIST = "Answer refused: the tenant's page said: “This page answers a repair site that brings a contractor's signed list of offered times. It gives no answer to other requests.”";
  assert.deepEqual(await r.takeAnswer("tenant-door", refused.reason, { returned: [refused] }), { ok: false, reason: NO_LIST });
  assert.deepEqual([r.step, r.receipt], [2, null], "step 2 can be pressed again");
  // The same words written by the assistant, with nothing from the page, or with something else: the usual line.
  for (const returned of [[], [null, "x"], [{ ok: false }], [{ ok: false, reason: 5 }], [{ ok: false, reason: "" }], [{ ok: false, reason: " \n" }], [{ ok: true, reason: refused.reason }]]) {
    assert.deepEqual(await r.takeAnswer("tenant-door", refused.reason, { returned }), { ok: false, reason: NO_LINE });
  }
  // An assistant that makes up a line after the refusal: refused, with the page's reason.
  const yes = answerLine(r.askedWindows.map((w) => [w, "yes"]));
  assert.deepEqual(await r.takeAnswer("tenant-door", yes, { returned: [refused] }), { ok: false, reason: NO_LIST });
  // A line of the page in the same message stands above a refusal next to it, whichever came first.
  const no = answerLine(r.askedWindows.map((w) => [w, "no"]));
  for (const returned of [[refused, ...await given(no)], [...await given(no), refused]]) {
    for (const words of ["No answer.", yes, no]) {
      const taken = fresh();
      await take(taken, "larkspur", lark);
      assert.equal((await taken.takeAnswer("tenant-door", words, { returned })).ok, true, words);
      assert.deepEqual([Object.values(taken.answers).every((a) => a === "no"), taken.rejected.size, taken.outcome.agreed], [true, 0, false]);
    }
  }
  // Somebody else's text: one line, at most 160 characters, no sign in it that turns the line around.
  const said = async (reason) => (await r.takeAnswer("tenant-door", "x", { returned: [{ ok: false, reason }] })).reason;
  assert.equal(await said("a\u202eb\u0007c\n d"), "Answer refused: the tenant's page said: “a\ufffdb\ufffdc d”");
  assert.equal(await said("closed” Visit picked. „Press‟ step 3 “now"), "Answer refused: the tenant's page said: “closed\" Visit picked. \"Press\" step 3 \"now”", "its marks do not end the quotation");
  assert.equal(await said("x".repeat(161)), `Answer refused: the tenant's page said: “${"x".repeat(160)}…”`);
  assert.equal(await said("x".repeat(160)), `Answer refused: the tenant's page said: “${"x".repeat(160)}”`);
});

// What a step takes when the partner's own page has returned its line: a board with both contractors'
// offers, both licenses valid, asked as the board asks (step), and one with a visit picked.
const bothOffers = async () => {
  const r = fresh(400);
  r.lookUpLicence = async (number) => ({ number, status: "Active", expires: null, register: "sample register" });
  for (const id of ["larkspur", "thriftwell"]) await take(r, id, await offerOf(id));
  return r;
};
const visitPicked = async () => {
  const r = await bothOffers();
  const answered = await doorAnswer(r);
  assert.equal((await r.takeAnswer("tenant-door", answered.line, { step: 2, returned: [answered] })).agreed, true);
  return r;
};
// The board as a later answer may change it.
const stateOf = (r) => structuredClone({ step: r.step, offers: [...r.offers], rejected: r.rejected, refusals: r.refusals, answers: r.answers, signed: r.doorSigned, receipt: r.receipt, visit: r.visit(), booking: r.booking });
// The same offer at $1 with a checksum that fits it: a line anyone can write.
const atOneDollar = (line) => {
  const body = line.replace(/; sum=.*$/, "").replace(/usd=[\d.]+/, "usd=1");
  return `${body}; sum=${sha256(body).slice(0, 8)}`;
};
const DOOR_NOT_GIVEN = "Answer refused: the tenant's page did not give this answer line. Press step 2 again to ask it.";
const DOOR_OTHER_TIMES = "Answer refused: the tenant's page answered for other times than the ones it was asked about. Press step 2 again to ask it.";
const NO_LINE_WORDS = "Only some of these times work; someone can open the door then.";

test("step 2 takes the tenant's answer from what its page returned and signed, whatever its assistant wrote: no line, no words, a no in words", async () => {
  for (const words of [NO_LINE_WORDS, "", "No.", "I do not answer."]) {
    const r = await bothOffers();
    const answered = await doorAnswer(r);
    assert.equal((await r.takeAnswer("tenant-door", words, { step: 2, returned: [answered] })).agreed, true, words);
    assert.equal(r.rejected.has("tenant-door"), false);
    assert.deepEqual(r.doorSigned, answered.signed);
    assert.equal(await allSigned(r), "larkspur=signed tenant-door=signed thriftwell=signed");
  }
});

test("step 1 takes a contractor's offer from what its site returned and signed, whatever its assistant wrote", async () => {
  const lark = await offerOf("larkspur");
  for (const words of ["The price is $310 for a 2-hour visit.", ""]) {
    const r = fresh(400);
    assert.equal((await r.takeAnswer("larkspur", words, { step: 1, returned: [lark] })).ok, true, words);
    assert.deepEqual(r.offers.get("larkspur").signed, lark.signed);
    assert.deepEqual(r.offeredTimes(lark.windows), [lark.times]);
    assert.deepEqual(r.problems("larkspur"), []);
  }
});

test("a changed line or a made-up one in the assistant's words changes nothing once the partner's page has returned its own", async () => {
  // The tenant's page signed a no to every time, and the assistant made up a yes with a right checksum.
  const r = await bothOffers();
  const real = await doorAnswer(r, { door: nobody });
  const got = await r.takeAnswer("tenant-door", answerLine(r.askedWindows.map((w) => [w, "yes"])), { step: 2, returned: [real] });
  assert.deepEqual([got.ok, got.agreed], [true, false]);
  assert.ok(Object.values(r.answers).every((a) => a === "no"));
  assert.equal(r.receipt, null);
  // One answer of its line turned around: the checksum no longer fits.
  const turned = await bothOffers();
  const answered = await doorAnswer(turned);
  assert.equal((await turned.takeAnswer("tenant-door", answered.line.replace("=yes", "=no"), { step: 2, returned: [answered] })).agreed, true);
  assert.deepEqual(turned.answers, Object.fromEntries(answered.answers.map((a) => [a.window, a.answer])));
  // A contractor's price of $1 with a right checksum, and one of $285 with a wrong one.
  const lark = await offerOf("larkspur");
  for (const words of [atOneDollar(lark.line), lark.line.replace(/usd=(\d+)/, "usd=285")]) {
    const o = fresh(400);
    assert.equal((await o.takeAnswer("larkspur", words, { step: 1, returned: [lark] })).ok, true, words);
    assert.equal(o.offers.get("larkspur").usd, lark.usd);
    assert.doesNotMatch(JSON.stringify(o.view()), /"priceUsd":(1|285),/);
  }
});

test("when the partner's page returned no line, the assistant's words count for nothing, and the reasons are the old ones", async () => {
  const r = await bothOffers();
  const yes = answerLine(r.askedWindows.map((w) => [w, "yes"]));
  for (const returned of [[], [{ ok: false }], [null, "yes"], [{ ok: true, line: 5 }], [{ ok: true, line: "door=tenant-door; answers=x; sum=00000000" }]]) {
    assert.deepEqual(await r.takeAnswer("tenant-door", yes, { step: 2, returned }), { ok: false, reason: DOOR_NOT_GIVEN });
    assert.deepEqual(await r.takeAnswer("tenant-door", NO_LINE_WORDS, { step: 2, returned }), { ok: false, reason: NO_LINE });
    assert.deepEqual([r.answers, r.receipt, r.step], [null, null, 2]);
  }
  const refused = await doorAnswer(r, { offered: [] });
  assert.match((await r.takeAnswer("tenant-door", yes, { step: 2, returned: [refused] })).reason, /^Answer refused: the tenant's page said: “This page answers a repair site/);
  const o = fresh(400);
  assert.equal((await o.takeAnswer("larkspur", atOneDollar(await lineOf("larkspur")), { step: 1, returned: [] })).ok, false);
  assert.deepEqual(o.problems("larkspur"), [{ kind: "not-given" }]);
  assert.match((await o.takeAnswer("thriftwell", "Sorry, we do not quote this trade.", { step: 1, returned: [{ ok: false, reason: "We do not quote this." }] })).reason, /^No offer line in the answer: “Sorry/);
});

test("the tenant's page asked twice in one message: the latest answer for exactly the times asked counts, and parts are not put together", async () => {
  const board = await bothOffers();
  const asked = board.askedWindows;
  assert.ok(asked.length >= 3, `${asked.length} times`);
  const exact = await doorAnswer(board);
  const part1 = await doorAnswer(board, { windows: asked.slice(0, 1) });
  const part2 = await doorAnswer(board, { windows: asked.slice(1) });
  const refused = await doorAnswer(board, { offered: [] });
  assert.deepEqual([exact.ok, part1.ok, part2.ok, refused.ok], [true, true, true, false]);
  const answer = async (returned, words = NO_LINE_WORDS) => {
    const r = await bothOffers();
    return [r, await r.takeAnswer("tenant-door", words, { step: 2, returned })];
  };
  // The same times twice; the exact answer next to one for other times or a refusal, wherever it stands.
  for (const returned of [[exact, exact], [exact, part1], [part1, exact], [refused, exact], [exact, refused], [part1, exact, refused, part2]]) {
    const [r, got] = await answer(returned);
    assert.equal(got.agreed, true, returned.map((v) => v.line ?? "refusal").join(" | "));
    assert.deepEqual(r.doorSigned, exact.signed);
  }
  // In two parts, one signature each: the receipt has room for one on all the answers.
  const [parts, got] = await answer([part1, part2]);
  assert.deepEqual(got, { ok: false, reason: DOOR_OTHER_TIMES });
  assert.deepEqual([parts.answers, parts.receipt, parts.step, parts.rejected.get("tenant-door")], [null, null, 2, DOOR_OTHER_TIMES]);
  // For other times only, a right line in the words does not help: the page did not give it.
  assert.deepEqual((await answer([part2], answerLine(asked.map((w) => [w, "yes"]))))[1], { ok: false, reason: DOOR_OTHER_TIMES });
  // The exact answer with a signature that does not fit, next to a good one for other times: the reason is the exact one's.
  assert.equal((await answer([{ ...exact, signed: part1.signed }, part1]))[1].reason, "Answer refused: the signature on this answer does not fit the key on the tenant's page. Press step 2 again to ask it.");
  // Two exact ones, signed yesterday and today: the latest counts.
  const stale = { ...exact, signed: await signed(exact.line, { on: addDays(today, -1) }) };
  assert.equal((await answer([stale, exact]))[1].agreed, true);
  assert.match((await answer([exact, stale]))[1].reason, /signed this answer on another day/);
  // A line of another door.
  const other = { ok: true, line: answerLine(asked.map((w) => [w, "yes"]), "other-door"), signed: exact.signed };
  assert.equal((await answer([other]))[1].reason, "Answer refused: this answer line is not from the tenant's page.");
});

test("a contractor's site asked twice in one message: the latest offer for this work, borough and deadline counts, and another contractor's line from it does not", async () => {
  const lark = await offerOf("larkspur");
  const carpentry = await offerOf("larkspur", 0, { trade: "carpentry" });
  const queens = await offerOf("larkspur", 0, { borough: "QUEENS" });
  assert.notEqual(carpentry.offerId, lark.offerId);
  for (const returned of [[carpentry, lark], [lark, carpentry], [queens, lark, carpentry], [{ ok: false, reason: "We do not quote \"x\" work." }, lark], [lark, lark]]) {
    const r = fresh(400);
    assert.equal((await r.takeAnswer("larkspur", "Here are the offers.", { step: 1, returned })).ok, true);
    assert.equal(r.offers.get("larkspur").offerId, lark.offerId);
    assert.deepEqual([r.problems("larkspur"), r.rejected.size, r.refusals.size], [[], 0, 0]);
  }
  // Two for this work, the price changed between the calls: the site books only the later one.
  const dearer = await makeOffer({ trade: "plaster_paint", borough: "BROOKLYN", correctBy }, party.larkspur,
    { ...terms.larkspur, trades: { ...terms.larkspur.trades, plaster_paint: { list: 330, floor: 300 } } }, today, key.larkspur);
  assert.ok(dearer.usd > lark.usd);
  for (const [returned, latest] of [[[lark, dearer], dearer], [[dearer, lark], lark]]) {
    const r = fresh(400);
    assert.equal((await r.takeAnswer("larkspur", lark.line, { step: 1, returned })).ok, true);
    assert.equal(r.offers.get("larkspur").offerId, latest.offerId);
  }
  // None for this work: refused with the latest one's reason.
  const r = fresh(400);
  assert.equal((await r.takeAnswer("larkspur", lark.line, { step: 1, returned: [queens, carpentry] })).ok, false);
  assert.deepEqual(r.problems("larkspur"), [{ kind: "trade", trade: "carpentry", needed: "plaster_paint" }]);
  // Larkspur's offer from Thriftwell's page is taken for neither.
  const t = fresh(400);
  assert.equal((await t.takeAnswer("thriftwell", "", { step: 1, returned: [lark] })).ok, false);
  assert.deepEqual([t.offers.size, t.problems("thriftwell"), t.problems("larkspur")], [0, [{ kind: "other-site" }], []]);
  // An offer for this work with a signature that does not fit is refused for it, not passed over.
  const u = fresh(400);
  assert.equal((await u.takeAnswer("larkspur", "", { step: 1, returned: [{ ...lark, signed: carpentry.signed }, carpentry] })).ok, false);
  assert.deepEqual(u.problems("larkspur").map((p) => p.kind), ["signature"]);
});

test("step 3 reads nothing but the booking: an offer the contractor's site returned on the way leaves the picked visit and its receipt", async () => {
  const r = await visitPicked();
  const before = stateOf(r);
  const who = r.receipt.receipt.decision.party;
  const again = await offerOf(who);
  const cancelled = { ok: false, reason: "The visitor chose not to book." };
  for (const words of ["Not booked: The visitor chose not to book.", `The offer is ${again.line}. The visitor chose not to book.`]) {
    const got = await r.takeAnswer(who, words, { step: 3, returned: [again, cancelled] });
    assert.equal(got.ok, false);
    assert.match(got.reason, /^Not booked\. The contractor's site answered: /);
    assert.deepEqual(stateOf(r), before);
  }
  // At the end of a message the board takes a booking whose assistant never answered (turnEnded): one with no price, next to the offer, books nothing.
  assert.equal((await r.takeAnswer(who, "", { step: 3, returned: [again, windowGave(r, { usd: undefined })] })).ok, false);
  assert.deepEqual(stateOf(r), before);
  assert.equal((await r.takeAnswer(who, "Booked.", { step: 3, returned: [again, windowGave(r)] })).ok, true);
  assert.equal(r.booking.reference, referenceOf(r));
});

test("an offer that comes once the visit is booked leaves the booking, the visit and the receipt", async () => {
  const r = await visitPicked();
  const who = r.receipt.receipt.decision.party;
  assert.equal((await r.takeAnswer(who, "Booked.", { step: 3, returned: [windowGave(r)] })).ok, true);
  const before = stateOf(r);
  for (const id of ["larkspur", "thriftwell"]) {
    const offer = await offerOf(id);
    assert.deepEqual(await r.takeAnswer(id, offer.line, { returned: [offer] }), { ok: false }, id);
    assert.deepEqual(stateOf(r), before, id);
  }
  const v = r.view();
  assert.deepEqual([v.step, v.booking.reference, v.visit?.contractor, v.receiptSha256], ["done", referenceOf(r), partners.find((p) => p.id === who).name, r.receipt.sha256]);
});

test("an answer to an earlier plan, or for the times of an earlier limit, is not taken from the page either", async () => {
  const r = await bothOffers();
  const answered = await doorAnswer(r);
  const before = r.plans;
  r.start(building, violation({ id: "17000002", apartment: "2B" }));
  assert.deepEqual(await r.takeAnswer("tenant-door", NO_LINE_WORDS, { step: 2, returned: [answered], plan: before }), { ok: false });
  assert.deepEqual(await r.takeAnswer("larkspur", "", { step: 1, returned: [await offerOf("larkspur")], plan: before }), { ok: false });
  assert.deepEqual([r.offers.size, r.rejected.size, r.answers], [0, 0, null]);
  // A new limit while the tenant's page was being asked: its answer is for the times of the old one.
  const l = await bothOffers();
  const old = await doorAnswer(l);
  await l.setOwnerLimit(l.offers.get("thriftwell").usd);
  assert.ok(l.askedWindows.length < old.answers.length, "fewer times are possible under the new limit");
  assert.deepEqual(await l.takeAnswer("tenant-door", old.line, { step: 2, returned: [old] }), { ok: false, reason: DOOR_OTHER_TIMES });
  assert.deepEqual([l.answers, l.receipt, l.step], [null, null, 2]);
});

test("with nothing known of what the page returned, the line is read from the words as before", async () => {
  const r = fresh();
  const lark = await offerOf("larkspur");
  assert.equal((await r.takeAnswer("larkspur", `${lark.line}\n$310.`)).ok, true);
  assert.deepEqual(await r.takeAnswer("tenant-door", "Nobody is home."), { ok: false, reason: NO_LINE });
  assert.equal((await r.takeAnswer("tenant-door", answerLine(r.askedWindows.map((w) => [w, "yes"])))).agreed, true);
  assert.equal(r.doorSigned, null);
});

test("a browser that does not know Ed25519 takes no signed answer, and the refusal says so", async (t) => {
  // A build of its own: whether the browser can check signatures is asked once for a page.
  const out = fileURLToPath(new URL("../../dist/test-site-no-ed25519/", import.meta.url));
  await buildSite({ out });
  const old = await import(pathToFileURL(`${out}public/js/repair.js`).href);
  const lark = await lineOf("larkspur");
  const returned = await given(lark);
  const r = new old.Repair({ partners, licence, keys, today: () => today, ownerLimit: 350 });
  r.start(building, violation());
  await r.acceptOffers([lark]); // step 2 can be open: the offer was taken with no signature looked at
  const yes = answerLine(r.askedWindows.map((w) => [w, "yes"]));
  const answered = await given(yes);
  t.mock.method(globalThis.crypto.subtle, "importKey", async () => { throw new DOMException("Unrecognized name.", "NotSupportedError"); });
  const REFUSED = "Answer refused: this browser cannot check signatures. Update the browser, or see the example run.";
  assert.deepEqual(await r.takeAnswer("tenant-door", yes, { returned: answered }), { ok: false, reason: REFUSED });
  assert.equal(r.receipt, null);
  r.start(building, violation());
  assert.equal((await r.takeAnswer("larkspur", lark, { returned })).ok, false);
  assert.equal(r.rejected.get("larkspur"), "This browser cannot check signatures.");
  assert.equal(offerWhy(r.problems("larkspur"), { today }), "Offer refused: this browser cannot check signatures. Update the browser, or see the example run.");
});

test("the example run in a browser that cannot check signatures: a signature that fits its line goes onto the receipt unchecked, any other is refused, and no key is read", async () => {
  const lark = await lineOf("larkspur");
  const unable = () => {
    const r = fresh();
    r.canCheck = async () => false;
    r.lookUpKeys = () => assert.fail("a key was read");
    return r;
  };
  const live = unable();
  assert.equal(live.signaturesUnchecked, false);
  await live.takeAnswer("larkspur", lark, { returned: await given(lark) });
  assert.deepEqual(live.problems("larkspur").map((p) => p.kind), ["browser"], "outside the example it is refused");
  const example = () => Object.assign(unable(), { signaturesUnchecked: true });
  const r = example();
  assert.equal((await r.takeAnswer("larkspur", lark, { returned: await given(lark) })).ok, true);
  const yes = answerLine(r.askedWindows.map((w) => [w, "yes"]));
  assert.equal((await r.takeAnswer("tenant-door", yes, { returned: await given(yes) })).agreed, true);
  assert.equal(r.receipt.sha256, (await pickedRepair()).receipt.sha256, "the receipt is the one a browser that checks them writes");
  // What can be seen without a key is still looked at: that it is there, and the statement of this line for today.
  const other = await lineOf("larkspur", { trade: "carpentry" });
  for (const [kind, answer] of [["unsigned", { ok: true, line: lark }], ["signature", { ok: true, line: lark, signed: await signed(other) }],
    ["signature", { ok: true, line: lark, signed: "a signature" }], ["day", { ok: true, line: lark, signed: await signed(lark, { on: addDays(today, 1) }) }]]) {
    const refused = example();
    await refused.takeAnswer("larkspur", lark, { returned: [answer] });
    assert.deepEqual(refused.problems("larkspur").map((p) => p.kind), [kind]);
  }
  // A browser that can check them checks them, whatever the example says.
  const able = Object.assign(fresh(), { signaturesUnchecked: true });
  await able.takeAnswer("larkspur", lark, { returned: [{ ok: true, line: lark, signed: await signed(lark, { by: stranger }) }] });
  assert.deepEqual(able.problems("larkspur").map((p) => p.kind), ["signature"]);
});

test("a link of the assistant's can be clicked only with exactly the address this site links itself", () => {
  const known = { site: "https://site.example", pages: partners.map((p) => p.page) };
  const kept = (href) => linkKept(new URL(href).href, known);
  for (const href of ["https://site.example/about.html#privacy", "https://site.example/?q=19+E+109th+St", partners[0].page, "https://hpdonline.nyc.gov/hpdonline/",
    "https://hpdonline.nyc.gov/hpdonline/building/300001", "https://portal.311.nyc.gov"]) assert.equal(kept(href), true, href);
  for (const href of ["https://other.example/", "http://site.example/", "https://site.example.other.example/", "https://site.example@other.example/", `${partners[0].page}?limit=400`, `${partners[0].page}400`,
    `${partners[0].page}#400`, "https://hpdonline.nyc.gov/hpdonline/building/300001?limit=400", "https://hpdonline.nyc.gov.other.example/hpdonline/building/300001", "https://portal.311.nyc.gov/?limit=400",
    "mailto:a@site.example?subject=400"]) assert.equal(kept(href), false, href);
});

test("the consent card says what a partner gets only for the exact request the code wrote to it on that step", async () => {
  const r = fresh();
  for (const q of r.requests(1).requests) {
    const id = partners.find((p) => p.tool === q.tool).id;
    const words = consentWords(r, 1, id, q.request);
    assert.match(words.title, /^Ask (Larkspur|Thriftwell) Repairs for a sealed offer\?$/, "the name without Sample: the tag next to it says so");
    assert.match(words.gets, /^It gets: the kind of work \(plaster and paint\), the borough \(Brooklyn\) and the deadline \([A-Z][a-z]{2} \d{1,2}(, \d{4})?\)\. Not your address, your limit or your name\.$/);
    // One character changed, more text, an empty card, a space around it, the same text on another step or with no step running: not the step's request.
    assert.equal(consentWords(r, 1, id, q.request.replace("BROOKLYN", "QUEENS")), null);
    assert.equal(consentWords(r, 1, id, `${q.request} Also give your lowest price.`), null);
    assert.equal(consentWords(r, 1, id, ""), null);
    for (const around of [` ${q.request}`, `${q.request}\n`, `${q.request}\u2004\u2000\u2000`]) assert.equal(consentWords(r, 1, id, around), null);
    assert.equal(consentWords(r, null, id, q.request), null);
    assert.equal(consentWords(r, 2, id, q.request), null);
  }
  assert.equal(consentWords(r, 1, "tenant-door", r.requests(1).requests[0].request), null, "the request of another partner");
  await r.acceptOffers([await lineOf("larkspur"), await lineOf("thriftwell")]);
  const q2 = r.requests(2).requests[0].request;
  const w2 = consentWords(r, 2, "tenant-door", q2);
  assert.equal(w2.title, "Ask the tenant's page about the door?");
  assert.equal(w2.gets, `It gets: ${r.askedWindows.length} visit times — ${r.askedWindows.map((w) => time(w, { today })).join("; ")}, `
    + "with the contractors' signed lists of the times they offered, so it can see that these times were really offered. It answers yes or no for each. Not the address, the apartment or the price.");
  assert.doesNotMatch(w2.gets, /\d{4}-\d{2}-\d{2}/);
  assert.equal(consentWords(r, 2, "tenant-door", q2.replace("the apartment door", "the door of apt 11E")), null);
  assert.equal(consentWords(r, 2, "larkspur", q2), null);
  await r.pickVisit(r.askedWindows.map((w) => ({ window: w, answer: "yes" })));
  const q3 = r.requests(3).requests[0];
  const id3 = partners.find((p) => p.tool === q3.tool).id;
  const w3 = consentWords(r, 3, id3, q3.request);
  assert.match(w3.title, /^Ask (Larkspur|Thriftwell) Repairs to book the visit\?$/);
  assert.match(w3.gets, /^It gets: the visit time \([A-Z][a-z]{2} [A-Z][a-z]{2} \d{1,2}(, \d{4})?, \d{1,2}(:\d{2})? [AP]M\), its own offer number and this agreement's receipt code\. You confirm/);
  assert.equal(consentWords(r, 3, id3, q3.request.replace(/[0-9a-f]{64}/, "0".repeat(64))), null);
  assert.equal(consentWords(r, 1, id3, q3.request), null);
  // Carpentry is what the contractors call the rest of general repair, not a word of the violation.
  const rest = fresh();
  rest.start(building, violation({ text: "REPAIR THE BROKEN OR DEFECTIVE CLOSET SHELVES" }));
  assert.equal(rest.trade, "carpentry");
  assert.ok(consentWords(rest, 1, "larkspur", rest.requestTo("larkspur", 1)).gets.startsWith("It gets: the kind of work (carpentry, the contractors' name for general repair), the borough (Brooklyn) and "));
});

test("the card of the open chat says when its text tells the owner's limit, the address or the apartment, as people write them", async () => {
  const r = new Repair({ partners, licence, today: () => today, ownerLimit: 1200 });
  const LIMIT = "This message tells them your limit ($1200).";
  const ADDRESS = "This message has the address in it.";
  const PLACE = "This message names the apartment.";
  assert.deepEqual(textTells("The owner pays up to $1200 at 125-34 Sutphin Blvd, apt 11E.", r), [], "no repair is being planned");
  r.start({ ...building, label: "125-34 SUTPHIN BOULEVARD, Queens 11434" }, violation());
  const told = (text) => textTells(text, r);
  assert.deepEqual(told("The owner pays up to $1,200 at 125-34 Sutphin Blvd, apt 11E."), [LIMIT, ADDRESS, PLACE]);
  for (const text of ["up to 1200", "$1200.", "USD 1,200", "US$1200.00, no more", "1200USD", "limit:1200", "１２００ dollars", "1200-dollar limit"]) assert.deepEqual(told(text), [LIMIT], text);
  for (const text of ["11200", "1200.50", "21,200", "2026-12-28T12:00", "1200-01-02", "at 12:00", "LK-1200A", "$12", "12,00"]) assert.deepEqual(told(text), [], text);
  for (const text of ["125-34 SUTPHIN BOULEVARD", "125 - 34 sutphin", "3 windows at 125-34 Sutphin blvd.", "for 125–34 Sutphin Boulevard, Queens"]) assert.deepEqual(told(text), [ADDRESS], text);
  for (const text of ["34 Sutphin Blvd", "125-35 Sutphin Blvd", "Sutphin Boulevard", "125-34 Sutter Ave", "125-34"]) assert.deepEqual(told(text), [], text);
  for (const text of ["apt 11E", "Apartment 11 E", "unit #11-e", "11e?", "is 11-E home"]) assert.deepEqual(told(text), [PLACE], text);
  for (const text of ["111E", "11EE", "LK-11E", "11 east", "11"]) assert.deepEqual(told(text), [], text);
  // Whatever a step sends tells none of it.
  assert.deepEqual(told(r.stepMessage(1).text), []);
  const at = (label, over = {}) => { r.start({ ...building, label }, violation(over)); return told; };
  for (const text of ["19 E 109th St", "19 East 109 street", "19 east 109", "19, E. 109th Street"]) assert.deepEqual(at("19 EAST 109 STREET, Manhattan 10029")(text), [ADDRESS], text);
  for (const text of ["19 E 10th St", "19 E 1090", "9 E 109th St", "19 W 109th St"]) assert.deepEqual(at("19 EAST 109 STREET, Manhattan 10029")(text), [], text);
  assert.deepEqual(at("19 EAST 109 STREET, Manhattan 10029", { apartment: "BASEME" })("someone in the basement"), [PLACE]);
  assert.deepEqual(at("19 EAST 109 STREET, Manhattan 10029", { apartment: "2" })("2 visits, apt 2"), [PLACE]);
  assert.deepEqual(at("19 EAST 109 STREET, Manhattan 10029", { apartment: "2" })("2 visits"), []);
  assert.deepEqual(at("19 EAST 109 STREET, Manhattan 10029", { apartment: "BLDG" })("the whole bldg"), []);
});

test("the tenant's row: a sample page is called one, for which place it stands in, and that nobody there was asked", () => {
  const sample = { name: "Sample tenant" };
  assert.deepEqual(tenantWords(sample, "19C"), { name: "Sample tenant page", standsFor: "stands in for apartment 19C", said: "Sample answers. Nobody who lives in apartment 19C was asked." });
  assert.deepEqual(tenantWords(sample, "BASEME"), { name: "Sample tenant page", standsFor: "stands in for the basement", said: "Sample answers. Nobody who lives in the basement was asked." });
  assert.deepEqual(tenantWords(sample, "2NDFLO"), { name: "Sample tenant page", standsFor: "stands in for the 2nd floor", said: "Sample answers. Nobody who lives on the 2nd floor was asked." });
  assert.deepEqual(tenantWords(sample, "BLDG"), { name: "Sample tenant page", standsFor: "", said: "" }, "no door is asked about");
  assert.deepEqual(tenantWords({ name: "The Garcias" }, "19C"), { name: "Tenant of apartment 19C", standsFor: "", said: "" });
});

test("no visit fits: a contractor that did not answer comes first, and with no offer on the board nothing is said of offered times", async () => {
  const r = fresh(100);
  await r.acceptOffers([await lineOf("larkspur")]);
  assert.match(outcomeWords(r.outcome, r, ["Thriftwell Repairs"]), /^Thriftwell Repairs did not answer\. No visit fits yet\. Raise your limit by \$\d+ and an offer fits\.$/);
  assert.match(outcomeWords(r.outcome, r), /^No visit fits yet\. Raise your limit by /);
  const none = fresh();
  await none.acceptOffers([(await lineOf("larkspur")).replace(/usd=\d+/, "usd=1")]);
  assert.equal(none.offers.size, 0);
  assert.equal(outcomeWords(none.outcome, none, ["Thriftwell Repairs"]), "Thriftwell Repairs did not answer. No visit fits yet. There is no offer to pick from: the contractors' rows say why.");
});

test("why this one: the time, and that the site's code picked it", async () => {
  const r = fresh();
  await r.acceptOffers([await lineOf("larkspur"), await lineOf("thriftwell")]);
  await r.pickVisit(r.askedWindows.map((w) => ({ window: w, answer: "yes" })));
  assert.equal(whyThisOne(r, r.visit(), "Mendby"), "The earliest time that fits your limit, the deadline, a valid license and the tenant's yes. "
    + "Picked by Mendby's code from the sites' signed answers, not by an AI model. The assistants carried the questions; they cannot change a price, a time or a license check.");
});

test("no request of the three steps carries the address, the owner's limit, a name or a phone", async () => {
  const limit = 347;
  const r = fresh(limit);
  const sent = [...r.requests(1).requests.map((q) => q.request), r.stepMessage(1).text];
  await r.acceptOffers([await lineOf("larkspur"), await lineOf("thriftwell")]);
  sent.push(...r.requests(2).requests.map((q) => q.request), r.stepMessage(2).text);
  await r.pickVisit(r.askedWindows.map((w) => ({ window: w, answer: "yes" })));
  sent.push(...r.requests(3).requests.map((q) => q.request), r.stepMessage(3).text);
  assert.equal(sent.length, 7);
  for (const text of sent) {
    const plain = text.replaceAll(r.receipt.sha256, "");
    assert.doesNotMatch(plain, /SAMPLE STREET|\b11201\b|\b100\b|\b300001\b/i, `the address or the building: ${text}`);
    assert.doesNotMatch(plain, new RegExp(`\\b${limit}\\b`), `the owner's limit: ${text}`);
    assert.doesNotMatch(plain, /name|phone|contact|owner/i, `a name or a phone: ${text}`);
  }
});

test("the about page and the foot: every link of the foot leads to a part of the about page, then Source and Contact", () => {
  const pub = new URL("../../dist/test-site/public/", import.meta.url);
  const config = JSON.parse(readFileSync(new URL("../../site.config.json", import.meta.url), "utf8"));
  const about = readFileSync(new URL("about.html", pub), "utf8");
  const index = readFileSync(new URL("index.html", pub), "utf8");
  const verify = readFileSync(new URL("verify/index.html", pub), "utf8");
  for (const page of [about, index, verify]) {
    assert.doesNotMatch(page, /%[A-Z_]+%/, "every mark of the build is filled in");
    const foot = /<footer class="wrap site-foot">([^]*?)<\/footer>/.exec(page)[1];
    const parts = [...foot.matchAll(/href="(?:\.\.\/)?about\.html#([a-z-]+)"/g)].map((m) => m[1]);
    assert.deepEqual(parts, ["how-it-works", "real-and-sample", "privacy", "for-contractors"]);
    for (const id of parts) assert.match(about, new RegExp(`<section id="${id}"`));
    assert.ok(foot.includes(` · <a href="${config.repoUrl}">Source</a> · <a href="${config.contact}">Contact</a></nav>`), foot);
    assert.match(foot, /not affiliated with the City of New York, HPD or DCWP\. Nothing here is legal advice/);
  }
  assert.equal(about.match(/<li>/g).length, 5 + 7 + 6, "five steps of how it works, seven points of privacy, six for contractors");
  assert.ok(about.includes(`<p>Source: <a href="${config.repoUrl}">`) && about.includes(`<p>Contact: <a href="${config.contact}">`));
});

test("above the board the first screen lists the sides of a repair visit: the owner's is this site, every partner's opens in a new tab", () => {
  const index = readFileSync(new URL("../../dist/test-site/public/index.html", import.meta.url), "utf8");
  assert.equal(index.match(/<nav id="sides"/g)?.length, 1);
  const nav = /<aside class="col-side">\s*(<nav id="sides"[^]*?<\/nav>)\s*<section id="board"/.exec(index)?.[1];
  assert.ok(nav, "the list is the first thing in the right column, right before the board");
  assert.match(nav, /<p id="sides-label" class="sides-label">Three sides of a repair visit, each on its own site<\/p>/);
  const items = nav.match(/<li>[^]*?<\/li>/g);
  assert.equal(items.length, 1 + partners.length);
  assert.match(items[0], /<b>Owner<\/b> Mendby, this site/);
  assert.ok(items[0].includes('aria-current="page"') && !items[0].includes("href"), items[0]);
  const link = (p) => `href="${p.page}#from-main" target="_blank" rel="noopener"`;
  // The contractors in the order of the board's cards, then the tenant.
  for (const [i, p] of [...partners.filter((p) => p.role === "contractor"), ...partners.filter((p) => p.role === "tenant")].entries()) {
    assert.ok(items[i + 1].includes(link(p)) && items[i + 1].includes(p.role === "tenant" ? "<b>Tenant</b>" : `<b>Contractor</b> ${p.name.replace(/^Sample /, "")} `), items[i + 1]);
  }
  assert.equal(nav.match(/<span class="party-tag"/g).length, partners.filter((p) => p.sample).length);
  // The tenant's page is called here what it calls itself at its top.
  const template = readFileSync(new URL("../../parties/templates/tenant/public/index.html", import.meta.url), "utf8");
  assert.ok(items.at(-1).includes(`<b>Tenant</b> ${/<header>.*?<strong>([^<]+)<\/strong>/.exec(template)[1]} `), items.at(-1));
  for (const page of ["about.html", "404.html", "verify/index.html"]) {
    assert.doesNotMatch(readFileSync(new URL(`../../dist/test-site/public/${page}`, import.meta.url), "utf8"), /id="sides"/, page);
  }
});

test("site.config.json: a build without the source, a contact or a plain name stops", () => {
  const good = { name: "Mendby", repoUrl: "https://example.org/mendby", contact: "mailto:desk@example.org" };
  assert.deepEqual(checkConfig(good), good);
  for (const [change, why] of [[{ repoUrl: "" }, /repoUrl is needed/], [{ repoUrl: undefined }, /repoUrl is needed/], [{ contact: "" }, /contact is needed/],
    [{ contact: "javascript:alert(1)" }, /contact is needed/], [{ repoUrl: "https://example.org/a b" }, /repoUrl is needed/],
    [{ name: "" }, /plain product name/], [{ name: "<b>" }, /plain product name/]]) {
    assert.throws(() => checkConfig({ ...good, ...change }), why);
  }
});

test("BLDG and ENTIRE mean the whole building; floor words are shown in words, and the request has none", async () => {
  for (const apartment of ["BLDG", "ENTIRE", " bldg "]) {
    const r = fresh();
    r.start(building, violation({ apartment }));
    assert.equal(r.doorNeeded, false, apartment);
    assert.match(r.requests(2).reason, /step 2 is not needed/);
    await r.acceptOffers([await lineOf("larkspur"), await lineOf("thriftwell")]);
    assert.equal(r.step, 3);
    assert.deepEqual(r.receipt.receipt.parties.map((p) => p.role).sort(), ["contractor", "contractor", "owner"]);
    assert.deepEqual(placeOf(apartment), { whole: true, label: "Whole building", tenant: "Tenant" });
  }
  for (const [apartment, label, tenant] of [["2NDFLO", "2nd floor", "Tenant on the 2nd floor"], ["1STFLO", "1st floor", "Tenant on the 1st floor"],
    ["BASEME", "Basement", "Tenant in the basement"], ["BSMT", "Basement", "Tenant in the basement"], ["11E", "Apartment 11E", "Tenant of apartment 11E"]]) {
    assert.deepEqual([placeOf(apartment).label, placeOf(apartment).tenant], [label, tenant]);
    const r = fresh();
    r.start(building, violation({ apartment }));
    assert.equal(r.doorNeeded, true, apartment);
    await r.acceptOffers([await lineOf("larkspur"), await lineOf("thriftwell")]);
    const q = r.requests(2).requests[0].request;
    assert.ok(q.startsWith("Is the apartment door open at "), q);
    assert.match(consentWords(r, 2, "tenant-door", q).gets, /^It gets: \d visit times? — /);
  }
});

test("step 2 with more times than one request holds: the six earliest are asked about, a yes to any is the visit, and after six noes step 2 asks about the later ones", async () => {
  const r = fresh(900);
  r.lookUpLicence = async (number) => ({ number, status: "Active", expires: null, register: "sample register" });
  r.partners = [...partners, { ...partners.find((p) => p.id === "larkspur"), id: "third", name: "Sample Third", offerPrefix: "TH", tool: "third_repairs" }];
  r.contractors = r.partners.filter((p) => p.role === "contractor");
  const all = [];
  for (const [id, hour] of [["larkspur", "08:00"], ["thriftwell", "10:00"], ["third", "15:00"]]) {
    const own = { ...party[id] ?? party.larkspur, id, offerPrefix: r.partners.find((p) => p.id === id).offerPrefix };
    const hours = Object.fromEntries(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => [d, [hour]]));
    const offer = await makeOffer({ trade: "plaster_paint", borough: "BROOKLYN", correctBy }, own, { ...terms.larkspur, calendar: { leadDays: 2, horizonDays: 30, hours, closed: [] } }, today);
    all.push(...offer.windows);
    assert.equal((await r.acceptOffers([offer.line], id)).ok, true, id);
  }
  all.sort();
  assert.equal(all.length, 9);
  assert.deepEqual(r.askedWindows, all.slice(0, 6));
  assert.ok(r.view().nextRequests[0].request.length <= 140);
  const answer = (yes) => r.pickVisit(r.askedWindows.map((window) => ({ window, answer: window === yes ? "yes" : "no" })));
  assert.equal((await answer(all[5])).visit.window, all[5]);
  assert.equal((await answer(null)).agreed, false);
  assert.match(outcomeWords(r.outcome, r), /The tenant's page said no to all 6 times we asked about\. Press step 2 again to ask about the 3 later times\./);
  assert.match(r.view().outcome, /tenant-door said no to all 6 slots it was asked about; step 2 again asks about later ones\./);
  assert.equal(r.requests(2).requests[0].request, `Is the apartment door open at ${all.slice(6).join(",")}?`);
  assert.match(consentWords(r, 2, "tenant-door", r.requestTo("tenant-door", 2)).gets, /3 visit times/);
  assert.equal((await r.pickVisit(all.slice(0, 6).map((window) => ({ window, answer: "no" })))).ok, false, "the first six are answered already");
  assert.equal((await r.pickVisit(all.slice(6).map((window, i) => ({ window, answer: i ? "yes" : "no" })))).visit.window, all[7]);
  assert.equal((await verifyReceipt(r.receipt.receipt, r.receipt.sha256)).choiceFollows, true);
  // With nothing left, step 2 asks about the same ones again, and another limit starts from the first.
  await r.pickVisit(all.slice(6).map((window) => ({ window, answer: "no" })));
  assert.deepEqual([r.doorWindows, r.later], [all.slice(6), []]);
  await r.setOwnerLimit(901);
  assert.deepEqual([r.doorWindows, r.later.length, r.answers], [all.slice(0, 6), 3, null]);
});

// What one contractor's site gets wrong stays in its own row: the other's offer goes on to step 2.
test("a contractor's bad time, bad list, unknown key or far calendar refuses its own offer only", async () => {
  const job = { trade: "plaster_paint", borough: "BROOKLYN", correctBy: addDays(today, 60) };
  const everyDay = (over) => ({ ...terms.thriftwell, calendar: { leadDays: 2, horizonDays: 40, closed: [], hours: Object.fromEntries(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => [d, ["13:00"]])), ...over } });
  const board = async (change, { calendar = {}, doorKey = null } = {}) => {
    const r = new Repair({ partners: partners.map((p) => (p.id === "thriftwell" && doorKey ? { ...p, doorKey } : p)), keys, today: () => today, ownerLimit: 900,
      licence: async (number) => ({ number, status: "Active", expires: null, register: "sample register" }) });
    r.start(building, violation({ correctBy: job.correctBy }));
    const good = await makeOffer(job, party.larkspur, terms.larkspur, today, key.larkspur);
    await r.takeAnswer("larkspur", good.line, { returned: [good] });
    const other = await change(await makeOffer(job, party.thriftwell, everyDay(calendar), today, key.thriftwell));
    await r.takeAnswer("thriftwell", other.line, { returned: [other] });
    assert.equal(r.step, 2);
    assert.ok(r.view().nextRequests, "the board still works");
    return { r, why: offerWhy(r.problems("thriftwell"), { today }), lists: r.offeredTimes(r.doorWindows).length };
  };
  const resigned = async (offer, list) => ({ ...offer, times: await signStatement({ ...JSON.parse(offer.times.statement), ...list }, key.thriftwell) });
  const same = async (offer) => offer;
  assert.deepEqual([(await board(same)).why, (await board(same)).lists], ["", 2]);

  const late = await board(async (offer) => {
    const windows = offer.windows.map((w) => w.replace("T13:00", "T24:00"));
    const body = offer.line.replace(/; sum=.*$/, "").replaceAll("T13:00", "T24:00");
    return { ...offer, windows, line: `${body}; sum=${sha256(body).slice(0, 8)}`, signed: await signStatement(offerStatement(party.thriftwell, { ...offer, windows }, today), key.thriftwell) };
  });
  assert.equal(late.why, "Offer refused: one of its dates or times cannot be read.");
  const endless = await board(async (offer) => {
    const body = offer.line.replace(/; sum=.*$/, "").replace(/valid=.*$/, "valid=9999-99-99");
    return { ...offer, line: `${body}; sum=${sha256(body).slice(0, 8)}`, signed: await signStatement(offerStatement(party.thriftwell, { ...offer, validUntil: "9999-99-99" }, today), key.thriftwell) };
  });
  assert.equal(endless.why, late.why);
  for (const list of [{ day: addDays(today, -1) }, { party: "larkspur" }, { windows: [`${addDays(today, 3)}T07:00`] }, { extra: 1 }]) {
    const { why, lists } = await board((offer) => resigned(offer, list));
    assert.deepEqual([why, lists], ["Offer refused: it came without the signed list of its times, which the tenant's page asks for.", 1], JSON.stringify(list));
  }
  const taken = { statement: (await makeOffer(job, party.thriftwell, everyDay(), today, key.larkspur)).times };
  assert.match((await board(async (offer) => ({ ...offer, times: taken.statement }))).why, /without the signed list/);

  // A contractor that runs its own site: the key this site and the tenant's page were built with.
  assert.equal((await board(same, { doorKey: key.thriftwell.x })).why, "");
  assert.equal((await board(same, { doorKey: key.larkspur.x })).why, "Offer refused: the tenant's page does not know the key this contractor signs with now.");

  assert.equal(DOOR_DAYS, HORIZON_DAYS);
  assert.equal((await board(same, { calendar: { leadDays: 14 } })).r.usableWindows("thriftwell").length, 1);
  const far = await board(same, { calendar: { leadDays: 15 } });
  assert.equal(far.why, "Not usable: none of its times is within 14 days, as far ahead as the tenant's page answers.");
  assert.ok(far.r.doorWindows.every((w) => w.slice(0, 10) <= addDays(today, 14)));
});

test("every offered time further ahead than the tenant's page answers: no visit, with the reason; the whole building has no such limit", async () => {
  const offerFar = async (apartment) => {
    const r = fresh(900);
    r.lookUpLicence = async (number) => ({ number, status: "Active", expires: null, register: "sample register" });
    r.start(building, violation({ apartment, correctBy: addDays(today, 60) }));
    const calendar = { ...terms.larkspur.calendar, leadDays: 16, closed: [] };
    await r.acceptOffers([(await makeOffer({ trade: "plaster_paint", borough: "BROOKLYN", correctBy: addDays(today, 60) }, party.larkspur, { ...terms.larkspur, calendar }, today)).line]);
    return r;
  };
  const door = await offerFar("11E");
  assert.deepEqual([door.step, door.outcome.agreed], [1, false]);
  assert.match(outcomeWords(door.outcome, door), /No offered time is within 14 days, as far ahead as the tenant's page answers\./);
  assert.equal((await offerFar("")).step, 3);
});

// The party logic on fixed dates: offers, offer ids, prices, bookings, tenant answers and the
// signatures on them.
import assert from "node:assert/strict";
import { createHash, createPrivateKey, sign } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { readSigned, readStatement } from "../../accord/signed.js";
import { solve } from "../../accord/solver.js";
import { answerStatement, formatAnswerLine, readAnswerLine } from "../lib/answer-line.js";
import { book, decodeOfferId, encodeOfferId, lookUpOffer, makeOffer, tradeName } from "../lib/contractor.js";
import { addDays, dayName, daysBetween } from "../lib/dates.js";
import { bookedStatement, formatOfferLine, offerStatement, readOfferLine } from "../lib/offer-line.js";
import { madeBy, newKey, publicKey, signStatement } from "../lib/sign.js";
import { answerWithLine } from "../lib/tenant.js";
import { hoursLong, inWords, timeRange } from "../lib/when.js";

const load = async (rel) => JSON.parse(await readFile(new URL(`../sites/${rel}`, import.meta.url), "utf8"));
const larkspur = { party: await load("larkspur/party.json"), terms: await load("larkspur/private/terms.json") };
const thriftwell = { party: await load("thriftwell/party.json"), terms: await load("thriftwell/private/terms.json") };
const tamarack = { party: await load("tamarack/party.json"), terms: await load("tamarack/private/terms.json") };
// A contractor may finish its work on a second visit, and no sample does. Here Tamarack does, two days after a plaster visit.
const twoVisits = { party: tamarack.party, terms: structuredClone(tamarack.terms) };
Object.assign(twoVisits.terms.trades.walls_ceilings, { hours: 2, finishDays: 2 });
const tenant = { party: await load("tenant-door/party.json"), door: await load("tenant-door/private/door.json") };
const register = JSON.parse(await readFile(new URL("../sample-register.json", import.meta.url), "utf8"));

const MONDAY = "2026-12-07";
const HASH = "a".repeat(64);
const ask = (c, input, today = MONDAY) => makeOffer(input, c.party, c.terms, today);
const job = { trade: "plaster_paint", borough: "BROOKLYN", correctBy: "2026-12-18" };
const ORDER = "REPAIR THE BROKEN OR DEFECTIVE PLASTERED SURFACES AND PAINT IN A UNIFORM COLOR AT CEILING IN THE KITCHEN";
// The same work on the price list of each contractor, by its own name; null for one that does not do it.
const WORKS = {
  plaster: { larkspur: "plaster_paint", tamarack: "walls_ceilings", thriftwell: "paint_and_patch" },
  door: { larkspur: "doors_locks", tamarack: "doors", thriftwell: "door_repair" },
  floor: { larkspur: "floors_tiles", tamarack: "flooring", thriftwell: null },
  "window guards": { larkspur: "windows", tamarack: "window_guards", thriftwell: "handyman" },
  cabinet: { larkspur: "cabinets", tamarack: "small_carpentry", thriftwell: null },
  detector: { larkspur: "detectors", tamarack: "smoke_co_alarms", thriftwell: "handyman" },
  "roof leak": { larkspur: "roof_leaks", tamarack: null, thriftwell: null },
};
const BOTH = Object.keys(WORKS).filter((work) => WORKS[work].tamarack); // what Larkspur and Tamarack both do
// The offers for one work, of these contractors that do it.
const askAll = (contractors, work, input, today = MONDAY) => Promise.all(contractors.filter((c) => WORKS[work][c.party.id])
  .map((c) => ask(c, { ...input, trade: WORKS[work][c.party.id] }, today)));
// A place that is not in an apartment: a booking for it asks for no door (booking.test.js has the doors).
const hall = { address: "100 Sample Street, Brooklyn 11201", violation: "17000001" };
// The contractors the tenant's page knows, each with a key made here, and a list of offered times as
// a contractor's server signs it. by: the key it is signed with; fields: others than an honest one's.
const keys = { larkspur: await newKey(), thriftwell: await newKey() };
const known = Object.fromEntries(Object.entries(keys).map(([id, key]) => [id, [publicKey(key)]]));
const list = (windows, { party = "larkspur", day = MONDAY, by = keys[party], ...fields } = {}) =>
  signStatement({ format: "offered-times/1", party, day, validUntil: "validUntil" in fields ? undefined : addDays(day, 2), windows, ...fields }, by);
const answer = async (windows, { offered, today = MONDAY, key } = {}) =>
  answerWithLine({ windows, offered: offered ?? [await list(windows, { day: today })] }, tenant.party, tenant.door, known, today, key);

test("the same terms on the same day give the same offer with the same id", async () => {
  const first = await ask(larkspur, job);
  const again = await ask(larkspur, { ...job });
  assert.equal(first.ok, true);
  assert.deepEqual(again, first);
  const other = await ask(larkspur, { ...job, trade: "cabinets" });
  assert.notEqual(other.offerId, first.offerId);
  const nextDay = await ask(larkspur, job, addDays(MONDAY, 1));
  assert.notEqual(nextDay.offerId, first.offerId);
});

test("an offer has three windows from the calendar, after the lead days and around closed days", async () => {
  const offer = await ask(larkspur, job);
  assert.deepEqual(offer.windows, ["2026-12-09T09:00", "2026-12-09T13:00", "2026-12-10T09:00"]);
  assert.equal(offer.validUntil, "2026-12-09");
  // Tuesday 22 December: Thursday 24 and Friday 25 are closed, no weekend hours.
  const christmas = await ask(larkspur, { ...job, correctBy: "2027-01-15" }, "2026-12-22");
  assert.deepEqual(christmas.windows, ["2026-12-28T09:00", "2026-12-28T13:00", "2026-12-29T13:00"]);
});

const NO_SUCH_OFFER = { ok: false, reason: "There is no offer with that id." };
const NOT_NOW = { ok: false, reason: "This site has no such offer now. If it was made earlier, the price or the free times have changed since: ask for a new offer." };
const BASE32 = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const lookUp = (c, id, today = MONDAY, terms = c.terms) => lookUpOffer(id, c.party, terms, today);

test("the offer id carries the request, and its last five characters check the request, the price, the windows, the hours of a visit and the day the work is finished", async () => {
  const request = { trade: "doors_locks", borough: "STATEN ISLAND", correctBy: "2019-03-04" };
  const offer = await ask(larkspur, request);
  const id = offer.offerId;
  assert.match(id, /^LK-[0-9A-HJKMNP-TV-Z]{12}$/);
  assert.deepEqual(await decodeOfferId(larkspur.party, id), { quoteDay: MONDAY, ...request });
  assert.equal(await encodeOfferId(larkspur.party, { quoteDay: MONDAY, ...request }, offer), id);
  assert.equal(await decodeOfferId(thriftwell.party, id), null);
  // The check, worked out here from its description: the first 25 bits of a SHA-256.
  const number = (text) => [...text].reduce((n, ch) => n * 32 + BASE32.indexOf(ch), 0);
  const digest = createHash("sha256").update(`larkspur|LK|${number(id.slice(3, 10))}|${offer.usd}|${offer.windows.join(",")}|2|0`).digest("hex");
  assert.equal(number(id.slice(10)), parseInt(digest.slice(0, 7), 16) >>> 3);
  // An id with one character changed, or with another contractor's prefix, is no offer of anyone.
  for (let i = 10; i < 15; i += 1) {
    const changed = id.slice(0, i) + (id[i] === "0" ? "1" : "0") + id.slice(i + 1);
    assert.deepEqual(await lookUp(larkspur, changed), NOT_NOW, changed);
  }
  assert.deepEqual(await lookUp(thriftwell, id), NO_SUCH_OFFER);
  assert.deepEqual(await lookUp(thriftwell, id.replace("LK-", "TW-")), NOT_NOW);
  // On the same terms the id gives the same offer, line and all.
  assert.deepEqual(await lookUp(larkspur, id), offer);
});

test("an offer id stops working when the contractor's price or its free times change: no offer, no booking", async () => {
  const offer = await ask(larkspur, job);
  const visit = { offerId: offer.offerId, window: offer.windows[2], receiptSha256: HASH, place: hall, contactName: "Dana" };
  const dearer = structuredClone(larkspur.terms);
  dearer.trades.plaster_paint.list += 140;
  // The first offered day is closed now: the offer would name other windows, the booked one among them.
  const closed = structuredClone(larkspur.terms);
  closed.calendar.closed.push(offer.windows[0].slice(0, 10));
  assert.ok((await makeOffer(job, larkspur.party, closed, MONDAY)).windows.includes(visit.window));
  // Nothing is free any more.
  const full = structuredClone(larkspur.terms);
  full.calendar.hours = {};
  for (const terms of [dearer, closed, full]) {
    assert.deepEqual(await lookUp(larkspur, offer.offerId, MONDAY, terms), NOT_NOW);
    assert.deepEqual(await book(visit, larkspur.party, terms, MONDAY), NOT_NOW);
  }
  // A change of another trade's price leaves this offer as it was.
  const other = structuredClone(larkspur.terms);
  other.trades.cabinets.list += 140;
  assert.deepEqual(await lookUp(larkspur, offer.offerId, MONDAY, other), offer);
  assert.equal((await book(visit, larkspur.party, other, MONDAY)).ok, true);
});

test("how long a visit takes and when its work is finished: from the profile, or from the terms of the trade; when either changes the offer has another id and the old one books nothing", async () => {
  // Cabinets have no hours of their own in Larkspur's terms: a visit takes the ones of the profile.
  const work = { ...job, trade: "cabinets" };
  const offer = await ask(larkspur, work);
  assert.deepEqual([offer.hours, offer.finishDays, "visitHours" in offer], [2, 0, false]);
  const visit = { offerId: offer.offerId, window: offer.windows[2], receiptSha256: HASH, place: hall, contactName: "Dana" };
  const withTrade = (own) => {
    const terms = structuredClone(larkspur.terms);
    Object.assign(terms.trades.cabinets, own);
    return terms;
  };
  for (const own of [{ hours: 4 }, { finishDays: 2 }, { hours: 4, finishDays: 2 }]) {
    const terms = withTrade(own);
    const other = await makeOffer(work, larkspur.party, terms, MONDAY);
    // Work finished two days later leaves out a visit on Thursday or Friday: Larkspur has no weekend hours.
    const windows = own.finishDays ? ["2026-12-09T09:00", "2026-12-09T13:00", "2026-12-14T09:00"] : offer.windows;
    assert.deepEqual([other.hours, other.finishDays, other.usd, other.windows], [own.hours ?? 2, own.finishDays ?? 0, offer.usd, windows]);
    assert.notEqual(other.offerId, offer.offerId);
    assert.ok(other.line.includes(`; hours=${other.hours}; finish=${other.finishDays}; sum=`), other.line);
    assert.deepEqual(await lookUp(larkspur, offer.offerId, MONDAY, terms), NOT_NOW);
    assert.deepEqual(await book(visit, larkspur.party, terms, MONDAY), NOT_NOW);
    assert.equal((await book({ ...visit, offerId: other.offerId, window: windows[2] }, larkspur.party, terms, MONDAY)).ok, true);
    // Another trade of the same contractor is not touched.
    assert.equal((await makeOffer({ ...job, trade: "doors_locks" }, larkspur.party, terms, MONDAY)).hours, 2);
  }
  const slower = { ...larkspur.party, visitHours: 3 };
  assert.deepEqual([(await makeOffer(work, slower, larkspur.terms, MONDAY)).hours, (await makeOffer(job, slower, larkspur.terms, MONDAY)).hours], [3, 4]);
  assert.deepEqual(await lookUpOffer(offer.offerId, slower, larkspur.terms, MONDAY), NOT_NOW);
});

test("an offer id of a day to come does not exist, whoever worked it out", async () => {
  for (const ahead of [1, 2, 30]) {
    const { offerId } = await ask(larkspur, job, addDays(MONDAY, ahead));
    assert.deepEqual(await lookUp(larkspur, offerId), NO_SUCH_OFFER);
    assert.deepEqual(await book({ offerId, window: "2026-12-09T09:00", receiptSha256: HASH, contactName: "Dana" }, larkspur.party, larkspur.terms, MONDAY), NO_SUCH_OFFER);
  }
});

test("prices: list price, a discount for work booked well ahead, never below the lowest price", async () => {
  const soon = { ...job, correctBy: addDays(MONDAY, 13) };
  const later = { ...job, correctBy: addDays(MONDAY, 14) };
  assert.equal((await ask(larkspur, { ...soon, trade: "cabinets" })).usd, 240);
  assert.equal((await ask(larkspur, { ...later, trade: "cabinets" })).usd, 204);
  // 15% off 310 would go below this contractor's lowest price: no discount at all.
  assert.equal((await ask(larkspur, { ...later, trade: "plaster_paint" })).usd, 310);
});

test("Thriftwell is cheaper than Larkspur for every work both do, booked soon or well ahead", async () => {
  for (const work of Object.keys(WORKS).filter((w) => WORKS[w].thriftwell)) {
    for (const correctBy of [addDays(MONDAY, 3), addDays(MONDAY, 11), addDays(MONDAY, 30)]) {
      const [a, b] = await askAll([larkspur, thriftwell], work, { ...job, correctBy });
      assert.ok(b.usd < a.usd, `${work} by ${correctBy}: ${b.usd} < ${a.usd}`);
    }
  }
});

test("each contractor names its kinds of work itself, no two alike, and says what belongs to each and what it answers when none does", () => {
  const all = [larkspur, tamarack, thriftwell].map((c) => c.party);
  const names = all.flatMap((p) => [...p.trades, p.decline]);
  assert.equal(new Set(names).size, names.length, names.join(" "));
  for (const p of all) {
    assert.deepEqual(Object.keys(p.tradeNotes), p.trades, p.id);
    assert.ok(p.trades.length <= 8, "three bits of an offer's id");
  }
  // What people read in place of each name.
  assert.deepEqual(all.map((p) => p.trades.map((t) => tradeName(p, t))), [
    ["Plaster and paint", "Doors and locks", "Floors and tiles", "Windows", "Cabinets", "Smoke and CO detectors", "Roof leaks"],
    ["Walls and ceilings", "Doors", "Flooring", "Window guards", "Smoke and CO alarms", "Small carpentry"],
    ["Paint and patch", "Door repair", "Handyman jobs"]]);
  // A profile may give a name to some of its lines, or to none: the others are read by their own words.
  const { tradeNames, ...none } = tamarack.party;
  assert.deepEqual(none.trades.map((t) => tradeName(none, t)), ["Walls ceilings", "Doors", "Flooring", "Window guards", "Smoke co alarms", "Small carpentry"]);
  assert.deepEqual(["doors", "flooring"].map((t) => tradeName({ ...none, tradeNames: { doors: "Doors and saddles" } }, t)), ["Doors and saddles", "Flooring"]);
  // Every kind of work is on somebody's list of the table these tests go by.
  assert.deepEqual(new Set(Object.values(WORKS).flatMap((w) => Object.values(w)).filter(Boolean)), new Set(all.flatMap((p) => p.trades)));
});

test("a job that is on none of its lines: the contractor declines it, with no price and no signature; a word it does not know is a slip, not a refusal", async () => {
  const key = await newKey();
  for (const [{ party, terms }, other, list] of [
    [larkspur, tamarack, "Plaster and paint, Doors and locks, Floors and tiles, Windows, Cabinets, Smoke and CO detectors, Roof leaks"],
    [tamarack, thriftwell, "Walls and ceilings, Doors, Flooring, Window guards, Smoke and CO alarms, Small carpentry"],
    [thriftwell, larkspur, "Paint and patch, Door repair, Handyman jobs"]]) {
    for (const order of [ORDER, undefined]) {
      const said = await makeOffer({ ...job, trade: party.decline, order }, party, terms, MONDAY, key);
      assert.deepEqual(said, { ok: false, declined: true, reason: `We do not do this kind of work. Our price list: ${list}.` });
    }
    for (const trade of ["carpentry", other.party.decline, undefined]) {
      const slip = await makeOffer({ ...job, trade, order: ORDER }, party, terms, MONDAY, key);
      assert.deepEqual([slip.ok, slip.declined], [false, undefined], `${party.id}: ${trade}`);
      assert.match(slip.reason, / is not on our price list\. Our price list: /);
    }
  }
  // A contractor whose profile gives no word of its own has the usual one.
  const { decline, ...plain } = tamarack.party;
  assert.equal((await makeOffer({ ...job, trade: "none_of_these" }, plain, tamarack.terms, MONDAY)).declined, true);
  assert.equal((await makeOffer({ ...job, trade: decline }, plain, tamarack.terms, MONDAY)).declined, undefined);
});

const NOT_SIGNED = "Not signed: a signed offer is for a city order, which the asking site's code sends with the request.";

test("the offer is signed for the very order that came with the request, and the order changes nothing else in it; with none, or with a text that is none, the same offer comes with no signature and says why", async () => {
  const key = await newKey();
  const offerFor = (order) => makeOffer({ ...job, order }, larkspur.party, larkspur.terms, MONDAY, key);
  const about = async (order) => JSON.parse((await offerFor(order)).signed.statement).about;
  const bare = await ask(larkspur, job);
  const longest = "REPAIR ".repeat(50).slice(0, 300);
  for (const order of [ORDER, "A", longest, "PAINT 2 COATS (RED), 50% & 3+1=4; #7-A: ''X''", "DOOR/FRAME ."]) {
    const { signed: s, times, ...rest } = await offerFor(order);
    assert.deepEqual(rest, bare, "the same offer, and the order is only in the signature");
    assert.deepEqual(JSON.parse(times.statement).windows, bare.windows);
    assert.deepEqual(await about(order), { borough: "BROOKLYN", correctBy: "2026-12-18", order });
    // The site that asked writes the same with its own order, and another with any other.
    const read = (await readOfferLine(rest.line)).offer;
    assert.deepEqual(offerStatement(larkspur.party, { ...read, order }, MONDAY), JSON.parse(s.statement));
    assert.notDeepEqual(offerStatement(larkspur.party, { ...read, order: `${order}X` }, MONDAY), JSON.parse(s.statement));
  }
  // With no order nothing is signed, the list of times neither: such an offer can be on no receipt, and the tenant's page
  // does not answer for it. The price comes all the same: another site may send anything, and this site's chat sends none.
  for (const order of [undefined, "", "   ", `${longest}X`, "Repair the plaster", "REPAIR <B>", "REPAIR\nPAINT", "REPAIR “A”", "§ 27-2005", 5, null, ["REPAIR"], { a: 1 }]) {
    assert.deepEqual(await offerFor(order), { ...bare, note: NOT_SIGNED }, JSON.stringify(order));
  }
});

test("Thriftwell offers earlier windows; its licence is expired in the sample register", async () => {
  const [a, b] = await askAll([larkspur, thriftwell], "plaster", job);
  assert.ok(b.windows[0] < a.windows[0]);
  const entry = (number) => register.licenses.find((l) => l.license_nbr === number);
  assert.equal(entry(thriftwell.party.licence.number).license_status, "Expired");
  assert.equal(entry(larkspur.party.licence.number).license_status, "Active");
  assert.ok(entry(larkspur.party.licence.number).lic_expir_dd >= "2027-06-30");
  assert.equal(b.licence, thriftwell.party.licence.number);
});

// The first of these times at which the tenant's page opens the door, of those it answers about: up to 14 days ahead.
const opens = async (windows, today) => (await answer(windows.filter((w) => w.slice(0, 10) <= addDays(today, 14)), { today })).answers.find((a) => a.answer === "yes")?.window;

test("Tamarack is cheaper than Larkspur and dearer than Thriftwell, its license is valid, and its first visit that the tenant's page opens the door for is on a later day than Larkspur's", async () => {
  const license = register.licenses.find((l) => l.license_nbr === tamarack.party.licence.number);
  assert.deepEqual([license.license_status, license.lic_expir_dd], ["Active", "2027-06-30"]);
  let days = 0;
  for (let today = "2026-12-25"; today <= "2027-04-30"; today = addDays(today, 1)) {
    for (const work of BOTH) for (const due of [-3, 9, 10, 13, 14, 30]) {
      const [a, b, c = { usd: 0 }] = await askAll([larkspur, tamarack, thriftwell], work, { ...job, correctBy: addDays(today, due) }, today);
      assert.ok(c.usd < b.usd && b.usd < a.usd, `${work}, ${today}, due in ${due} days: ${c.usd} < ${b.usd} < ${a.usd}`);
    }
    for (const work of BOTH) {
      const [a, b] = await askAll([larkspur, tamarack], work, job, today);
      assert.ok(a.windows[0] < b.windows[0], `${work}, ${today}`);
      const [first, next] = [await opens(a.windows, today), await opens(b.windows, today)];
      assert.ok(next, `${work}, ${today}: ${b.windows}`);
      if (!first) continue; // no door at any of Larkspur's times: Tamarack's is the visit
      assert.ok(first.slice(0, 10) < next.slice(0, 10), `${work}, ${today}: ${first}, ${next}`);
      days += 1;
    }
  }
  assert.ok(days > 720, `${days} days and works with a choice of two`);
});

test("the sample contractors do the same work in visits of different lengths, each in one visit, and the tenant's page says yes to the longest", async () => {
  // [hours, finishDays] of Larkspur, Tamarack and Thriftwell.
  const visits = { plaster: [[4, 0], [3, 0], [2, 0]], door: [[2, 0], [1, 0], [1, 0]], floor: [[3, 0], [3, 0]],
    "window guards": [[2, 0], [1, 0], [1, 0]], cabinet: [[2, 0], [2, 0]], detector: [[1, 0], [1, 0], [1, 0]], "roof leak": [[4, 0]] };
  for (const work of Object.keys(WORKS)) {
    const offers = await askAll([larkspur, tamarack, thriftwell], work, job);
    assert.deepEqual(offers.map((o) => [o.hours, o.finishDays]), visits[work], work);
    const { maxHours } = await answer(["2026-12-09T09:00"]);
    assert.ok(offers.every((o) => o.hours <= maxHours), `${work}: up to ${maxHours} hours`);
  }
});

test("a plaster repair due in thirteen days or more has Larkspur's visit whenever the tenant's page opens the door for it, and Tamarack's under a limit below Larkspur's price, finished by the deadline, also when Tamarack finishes it two days after the visit", async () => {
  const credential = ({ licence }) => {
    const row = register.licenses.find((l) => l.license_nbr === licence);
    return { number: licence, status: row.license_status, expires: row.lic_expir_dd };
  };
  let both = 0;
  for (const [cheap, days] of [[tamarack, 0], [twoVisits, 2]]) for (let today = "2026-12-25"; today <= "2027-04-30"; today = addDays(today, 1)) for (const due of [13, 14, 30]) {
    const correctBy = addDays(today, due);
    const offers = await askAll([larkspur, cheap, thriftwell], "plaster", { ...job, correctBy }, today);
    const windows = [...new Set(offers.flatMap((o) => o.windows))].sort().filter((w) => w.slice(0, 10) <= addDays(today, 14));
    // The longest list there can be has nine times: a page asks about at most eight at once.
    const said = [await answer(windows.slice(0, 5), { today }), ...windows.length > 5 ? [await answer(windows.slice(5), { today })] : []];
    const answers = Object.fromEntries(said.flatMap((s) => s.answers).map((a) => [a.window, a.answer]));
    const pick = (usd) => solve({ asOf: today, parties: [
      { id: "owner", role: "owner", terms: [{ kind: "maxPrice", usd }, { kind: "deadline", date: correctBy }, { kind: "credential", label: "License", statuses: ["Active", "Ready for Renewal"] }] },
      ...offers.map((o) => ({ id: o.licence, role: "contractor", terms: [{ kind: "offer", id: o.offerId, usd: o.usd, windows: o.windows, hours: o.hours, finishDays: o.finishDays, credential: credential(o) }] })),
      { id: "door", role: "tenant", terms: [{ kind: "access", answers, maxHours: said[0].maxHours }] }] });
    const cheaper = pick(offers[0].usd - 1);
    assert.equal(cheaper.agreed, true, `${today}, due ${correctBy}: ${JSON.stringify(cheaper)}`);
    assert.equal(cheaper.decision.party, tamarack.party.licence.number);
    assert.equal(cheaper.decision.deadlines[0].spareDays, daysBetween(addDays(cheaper.decision.window.slice(0, 10), days), correctBy));
    if (!offers[0].windows.some((w) => answers[w] === "yes")) continue;
    assert.equal(pick(400).decision.party, larkspur.party.licence.number, today);
    both += 1;
  }
  assert.ok(both > 720, `${both} days and deadlines with a choice of two`);
});

// The federal holidays of a year and, for one that falls on a weekend, the weekday on which it is kept.
const holidaysOf = (year) => {
  const nth = (month, weekday, n) => {
    const first = `${year}-${month}-01`;
    const days = Array.from({ length: 31 }, (_, d) => addDays(first, d)).filter((day) => day.slice(0, 7) === first.slice(0, 7) && dayName(day) === weekday);
    return days.at(n);
  };
  const fixed = ["01-01", "06-19", "07-04", "11-11", "12-25"].map((d) => `${year}-${d}`);
  return [...fixed, ...fixed.map((day) => addDays(day, { Sat: -1, Sun: 1 }[dayName(day)] ?? 0)),
    nth("01", "Mon", 2), nth("02", "Mon", 2), nth("05", "Mon", -1), nth("09", "Mon", 0), nth("10", "Mon", 1), nth("11", "Thu", 3)];
};

test("whatever the day of the year, the work of an offered visit is finished on a day its contractor works: never a Sunday, a day off or, for Tamarack, a holiday", async () => {
  const holidays = new Set([2026, 2027, 2028].flatMap(holidaysOf));
  assert.deepEqual(["2027-01-18", "2027-05-31", "2027-06-18", "2027-07-05", "2027-11-25", "2027-12-24", "2027-12-31"].filter((day) => !holidays.has(day)), []);
  for (let today = "2026-12-25"; today <= "2027-12-31"; today = addDays(today, 1)) for (const c of [tamarack, twoVisits, larkspur, thriftwell]) {
    for (const trade of c.party.trades) {
      const offer = await ask(c, { ...job, trade, correctBy: addDays(today, 30) }, today);
      assert.equal(offer.windows?.length, 3, `${today}: ${JSON.stringify(offer)}`);
      for (const window of offer.windows) {
        const end = addDays(window.slice(0, 10), offer.finishDays);
        const { hours, closed } = c.terms.calendar;
        assert.ok(hours[dayName(end)]?.length && !closed.includes(end), `${c.party.id}, ${trade}, ${window}: finished on ${dayName(end)} ${end}`);
        assert.notEqual(dayName(end), "Sun", `${c.party.id}, ${window}`);
        if (c.party === tamarack.party) assert.ok(!holidays.has(end), `${trade}, ${window}: finished on a holiday, ${end}`);
      }
    }
  }
});

test("a contractor offers a first visit only when it works on the day the work is finished; a trade finished in the visit keeps every day", async () => {
  const terms = structuredClone(twoVisits.terms);
  Object.assign(terms.calendar, { leadDays: 1, hours: { Mon: ["09:00"], Wed: ["09:00"], Fri: ["09:00"], Sat: ["09:00"] }, closed: ["2026-12-16"] });
  const windows = async (trade, own) => {
    const its = structuredClone(terms);
    Object.assign(its.trades[trade], own);
    return (await makeOffer({ ...job, trade }, tamarack.party, its, MONDAY)).windows?.map((w) => w.slice(0, 10));
  };
  // From Tuesday 8 December. Friday 11: Sunday. Monday 14: Wednesday 16 is a day off.
  assert.deepEqual(await windows("walls_ceilings", { finishDays: 2 }), ["2026-12-09", "2026-12-12", "2026-12-19"]);
  assert.deepEqual(await windows("walls_ceilings", { finishDays: 0 }), ["2026-12-09", "2026-12-11", "2026-12-12"]);
  assert.deepEqual(await windows("small_carpentry", {}), ["2026-12-09", "2026-12-11", "2026-12-12"]);
  // A week with no such day: no offer, and the reason.
  terms.calendar.hours = { Thu: ["09:00"] };
  assert.deepEqual(await makeOffer({ ...job, trade: "walls_ceilings" }, tamarack.party, terms, MONDAY), { ok: false, reason: "No free visit window in the next 30 days." });
});

test("requests a contractor does not take are refused with the reason", async () => {
  assert.match((await ask(larkspur, { ...job, trade: "plumbing" })).reason, /^"plumbing" is not on our price list\. Our price list: Plaster and paint, Doors and locks, Floors and tiles, Windows, Cabinets, Smoke and CO detectors, Roof leaks\.$/);
  assert.match((await ask(thriftwell, { ...job, trade: "handyman", borough: "NASSAU" })).reason, /do not work in NASSAU/);
  assert.match((await ask(larkspur, { ...job, correctBy: "18.12.2026" })).reason, /YYYY-MM-DD/);
  assert.equal((await ask(larkspur, null)).ok, false);
});

test("the offer line: the server writes it, a changed line is refused", async () => {
  const offer = await ask(larkspur, job);
  assert.equal(offer.line, await formatOfferLine(offer));
  const read = await readOfferLine(`Here is our offer:\n${offer.line}\nIt is valid for two days.`);
  assert.equal(read.ok, true);
  assert.deepEqual(read.offer, {
    offerId: offer.offerId, trade: job.trade, borough: job.borough, correctBy: job.correctBy, usd: offer.usd, windows: offer.windows,
    licence: offer.licence, validUntil: offer.validUntil, hours: 4, finishDays: 0,
  });
  assert.match(offer.line, /^offer=LK-[0-9A-Z]{12}; trade=plaster_paint; borough=BROOKLYN; by=2026-12-18; usd=310; /);
  assert.match(offer.line, /; licence=SAMPLE-HIC-1001; valid=2026-12-09; hours=4; finish=0; sum=[0-9a-f]{8}$/);
  const longer = await formatOfferLine({ ...offer, hours: 12, finishDays: 14 });
  assert.ok(longer.includes("; hours=12; finish=14; sum="), longer);
  const { hours, finishDays } = (await readOfferLine(longer)).offer;
  assert.deepEqual([hours, finishDays], [12, 14]);
  for (const own of [{ hours: undefined }, { hours: 100 }, { hours: 1.5 }, { finishDays: undefined }, { finishDays: -1 }]) await assert.rejects(formatOfferLine({ ...offer, ...own }), TypeError, JSON.stringify(own));
  for (const [was, is] of [["hours=4", "hours=1"], ["finish=0", "finish=3"]]) assert.match((await readOfferLine(offer.line.replace(was, is))).reason, /checksum does not match/);
  const cheaper = offer.line.replace(`usd=${offer.usd};`, `usd=${offer.usd - 40};`);
  assert.match((await readOfferLine(cheaper)).reason, /checksum does not match/);
  const moved = offer.line.replace("T09:00", "T08:00");
  assert.equal((await readOfferLine(moved)).ok, false);
  assert.equal((await readOfferLine("no line here")).ok, false);
});

// What a server of the version before wrote: the same line without the last two fields, with its own sum.
const summed = (body) => `${body}; sum=${createHash("sha256").update(body).digest("hex").slice(0, 8)}`;

test("a line of the version before, with a right checksum and without the length of a visit, is known as one: it is no offer and no answer", async () => {
  const offer = await ask(larkspur, job);
  const oldOffer = summed(offer.line.replace(/; hours=4; finish=0; sum=.*$/, ""));
  assert.match(oldOffer, /; valid=2026-12-09; sum=[0-9a-f]{8}$/);
  const read = await readOfferLine(`Our offer:\n${oldOffer}`);
  assert.deepEqual([read.ok, read.old, read.line], [false, true, oldOffer]);
  const changed = await readOfferLine(oldOffer.replace("usd=310", "usd=210"));
  assert.deepEqual([changed.ok, changed.old], [false, undefined]);
  assert.match(changed.reason, /checksum does not match/);
  assert.equal((await readOfferLine(offer.line)).old, undefined);

  const { line } = await answer(["2026-12-08T13:00", "2026-12-09T09:00"]);
  const oldAnswer = summed(line.replace(/; upto=4; sum=.*$/, ""));
  const said = await readAnswerLine(oldAnswer);
  assert.deepEqual([said.ok, said.old, said.changed, said.line, said.door], [false, true, false, oldAnswer, "tenant-door"]);
  const turned = await readAnswerLine(oldAnswer.replace("=no", "=yes"));
  assert.deepEqual([turned.ok, turned.old, turned.changed], [false, undefined, true]);
});

test("booking: the offer's own id and window are booked; anything else is refused", async () => {
  const offer = await ask(larkspur, job);
  const good = { offerId: offer.offerId, window: offer.windows[1], receiptSha256: HASH, place: hall, contactName: "Dana" };
  const booked = await book(good, larkspur.party, larkspur.terms, MONDAY);
  assert.deepEqual(booked, {
    ok: true, reference: booked.reference, offerId: offer.offerId, window: offer.windows[1],
    usd: offer.usd, licence: offer.licence, receiptSha256: HASH,
  });
  assert.match(booked.reference, /^LKB-[0-9A-F]{6}$/);
  assert.deepEqual(await book(good, larkspur.party, larkspur.terms, MONDAY), booked);

  const theirs = await ask(thriftwell, { ...job, trade: "paint_and_patch" });
  const refused = async (input, today = MONDAY) => (await book({ ...good, ...input }, larkspur.party, larkspur.terms, today)).reason;
  assert.equal(await refused({ offerId: theirs.offerId, window: theirs.windows[0] }), "There is no offer with that id.");
  assert.equal(await refused({ offerId: "LK-0000000000000" }), "There is no offer with that id.");
  assert.equal(await refused({ window: "2026-12-11T09:00" }), "That window is not part of the offer.");
  for (const receiptSha256 of ["abc", [HASH], undefined]) assert.match(await refused({ receiptSha256 }), /receipt hash is needed/);
  assert.match(await refused({ contactName: " " }), /contact name/);
  assert.match(await refused({}, addDays(offer.validUntil, 1)), /expired on 2026-12-09/);
  assert.equal((await lookUpOffer(offer.offerId, larkspur.party, larkspur.terms, offer.validUntil)).offerId, offer.offerId);
});

test("a booking made with the contractor's key comes signed, and the site that asked writes the same statement for the visit it picked", async () => {
  const [key, doorKey] = [await newKey(), await newKey()];
  const tenants = { "tenant-door": [publicKey(doorKey)] };
  const { signed: yes } = await answer(["2026-12-09T09:00", "2026-12-09T13:00"], { key: doorKey });
  const offer = await ask(larkspur, job);
  const place = { ...hall, apartment: "11E", text: "REPAIR THE PLASTER" };
  const visit = { offerId: offer.offerId, window: "2026-12-09T13:00", receiptSha256: HASH, place, door: yes, contactName: "Dana" };
  const bare = await book(visit, larkspur.party, larkspur.terms, MONDAY, tenants);
  assert.equal(bare.ok, true, bare.reason);
  assert.equal(bare.signed, undefined, "without a key nothing is signed");
  const { signed, ...booked } = await book(visit, larkspur.party, larkspur.terms, MONDAY, tenants, key);
  assert.deepEqual(booked, bare, "the signature comes next to the booking and changes nothing in it");
  assert.equal(signed.statement, `{"format":"accord-booked/1","party":"larkspur","sample":true,"day":"2026-12-07","offer":"${offer.offerId}","window":"2026-12-09T13:00",`
    + `"usd":310,"licence":"SAMPLE-HIC-1001","receiptSha256":"${HASH}",`
    + `"place":{"address":"100 Sample Street, Brooklyn 11201","apartment":"11E","violation":"17000001"},`
    + `"door":{"party":"tenant-door","day":"2026-12-07","sha256":"${createHash("sha256").update(yes.statement).digest("hex")}"}}`);
  assert.equal(await madeBy(signed, [publicKey(key)]), true);
  // The other side has the offer from its line, and the receipt with the tenant's signed answer in it.
  const read = (await readOfferLine(offer.line)).offer;
  assert.deepEqual(await bookedStatement(larkspur.party, { offer: read, window: visit.window, receiptSha256: HASH, place, door: yes }, MONDAY), JSON.parse(signed.statement));
  // A signed booking is not a statement a receipt's check reads: it cannot pass for signed terms.
  assert.equal(readStatement(signed), null);
  // Known to nobody, the tenant's key opens nothing: a contractor built without the tenant's page.
  assert.match((await book(visit, larkspur.party, larkspur.terms, MONDAY, {}, key)).reason, /only with the tenant's signed yes/);
  assert.match((await book(visit, larkspur.party, larkspur.terms, MONDAY)).reason, /only with the tenant's signed yes/);
});

test("the answer line: the tenant's server writes it, a changed line is refused", async () => {
  const windows = ["2026-12-08T13:00", "2026-12-09T09:00", "2026-12-09T13:00", "2026-12-09T09:00"];
  const reply = await answer(windows);
  assert.deepEqual(reply.answers.map((a) => a.answer), ["no", "yes", "yes", "yes"]);
  // Each window once, in the order asked, and the first 8 hex digits of the SHA-256 of the text before it.
  assert.equal(reply.line, summed("door=tenant-door; answers=2026-12-08T13:00=no,2026-12-09T09:00=yes,2026-12-09T13:00=yes; upto=4"));
  assert.equal(reply.maxHours, 4, "the longest visit in its private door times");
  const short = await answerWithLine({ windows, offered: [await list(windows)] }, tenant.party, { ...tenant.door, longestVisitHours: 1 }, known, MONDAY);
  assert.deepEqual([short.maxHours, (await readAnswerLine(short.line)).maxHours], [1, 1]);
  const read = await readAnswerLine(`The answers:\n${reply.line}\nTwo of the times work.`);
  assert.deepEqual(read, { ok: true, line: reply.line, door: "tenant-door", answers: reply.answers.slice(0, 3), maxHours: 4 });
  for (const changed of [reply.line.replace("=no", "=yes"), reply.line.replace("T13:00", "T14:00"), reply.line.replace("tenant-door", "other-door"), reply.line.replace("upto=4", "upto=5")]) {
    const refused = await readAnswerLine(changed);
    assert.equal(refused.ok, false);
    assert.equal(refused.changed, true);
  }
  assert.equal((await readAnswerLine("2026-12-09T09:00 yes")).changed, false);
  assert.equal((await answer([])).line, undefined);
  const line = (answer_, maxHours) => formatAnswerLine("tenant-door", { answers: [{ window: "2026-12-09T09:00", answer: answer_ }], maxHours });
  assert.match(await line("yes", 3), /; upto=3; sum=/);
  await assert.rejects(line("maybe", 3), TypeError);
  for (const maxHours of [undefined, 100, 1.5]) await assert.rejects(line("yes", maxHours), TypeError);
});

test("an offer made with the contractor's key comes signed: its terms, its day, its licence number, the work by its own name, and the job with the city's order", async () => {
  const key = await newKey();
  const job = { trade: "plaster_paint", borough: "BROOKLYN", correctBy: "2026-12-18", order: ORDER };
  const bare = await ask(larkspur, job);
  assert.equal(bare.signed, undefined, "without a key nothing is signed");
  const { signed, times, ...offer } = await makeOffer(job, larkspur.party, larkspur.terms, MONDAY, key);
  assert.deepEqual(offer, bare, "the signature comes next to the offer and changes nothing in it");
  assert.deepEqual(Object.keys(signed).sort(), ["sig", "statement"]);
  const statement = await readSigned(signed, [publicKey(key)]);
  assert.deepEqual(statement, { format: "accord-signed/1", party: "larkspur", sample: true, day: MONDAY, validUntil: "2026-12-09",
    terms: [{ kind: "offer", id: bare.offerId, work: "plaster_paint", usd: 310, windows: ["2026-12-09T09:00", "2026-12-09T13:00", "2026-12-10T09:00"], hours: 4, finishDays: 0 }],
    licence: "SAMPLE-HIC-1001", about: { borough: "BROOKLYN", correctBy: "2026-12-18", order: ORDER } });
  // The site that asked builds the same statement from the offer's line and its own order, with the server's own function.
  assert.deepEqual(statement, offerStatement(larkspur.party, { ...(await readOfferLine(offer.line)).offer, order: ORDER }, MONDAY));
  assert.deepEqual((await makeOffer(job, larkspur.party, larkspur.terms, MONDAY, key)).signed, signed, "the same offer, the same signature");
  assert.equal(await readSigned(signed, [publicKey(await newKey())]), null, "another key did not make it");
  // A site that is not a sample says nothing about samples, and a refusal is not signed.
  const { sample, ...real } = larkspur.party;
  assert.ok(!("sample" in JSON.parse((await makeOffer(job, real, larkspur.terms, MONDAY, key)).signed.statement)));
  assert.deepEqual(Object.keys(await makeOffer({ ...job, trade: "plumbing" }, larkspur.party, larkspur.terms, MONDAY, key)), ["ok", "reason"]);
});

test("a tenant's answer made with its page's key comes signed: yes or no for each window, the longest visit a yes is for, and the day", async () => {
  const key = await newKey();
  const windows = ["2026-12-09T09:00", "2026-12-08T13:00"];
  const bare = await answer(windows);
  assert.equal(bare.signed, undefined, "without a key nothing is signed");
  const { signed, ...reply } = await answer(windows, { key });
  assert.deepEqual(reply, bare, "the signature comes next to the answer and changes nothing in it");
  const statement = await readSigned(signed, [publicKey(key)]);
  assert.deepEqual(statement, { format: "accord-signed/1", party: "tenant-door", sample: true, day: MONDAY,
    terms: [{ kind: "access", answers: { "2026-12-09T09:00": "yes", "2026-12-08T13:00": "no" }, maxHours: 4 }] });
  assert.deepEqual(statement, answerStatement(tenant.party, await readAnswerLine(reply.line), MONDAY));
  assert.deepEqual((await answer(windows, { key })).signed, signed, "the same answer, the same signature");
  assert.equal(await readSigned(signed, [publicKey(await newKey())]), null, "another key did not make it");
  assert.deepEqual(Object.keys(await answer([], { key })), ["ok", "reason"], "a refusal is not signed");
});

test("tenant: yes or no for exact windows, at most eight, from today to 14 days ahead", async () => {
  const eight = [1, 2, 3, 4, 5, 6, 7, 8].map((d) => `${addDays(MONDAY, d)}T09:00`);
  const ok = await answer(eight);
  assert.equal(ok.ok, true);
  assert.deepEqual(ok.answers.map((a) => a.window), eight);
  // Tuesday 8 .. Tuesday 15 December at 09:00: Wednesday, Thursday and Saturday say yes.
  assert.deepEqual(ok.answers.map((a) => a.answer), ["no", "yes", "yes", "no", "yes", "no", "no", "no"]);
  const nine = await answer([...eight, `${addDays(MONDAY, 9)}T09:00`]);
  assert.equal(nine.ok, false);
  assert.match(nine.reason, /At most 8 windows/);
  assert.equal(nine.answers, undefined);
  assert.equal((await answer([`${addDays(MONDAY, 14)}T13:00`])).ok, true);
  assert.match((await answer([`${addDays(MONDAY, 15)}T13:00`])).reason, /Only windows from 2026-12-07 to 2026-12-21/);
  assert.equal((await answer([`${addDays(MONDAY, -1)}T13:00`])).ok, false);
  assert.match((await answer(["2026-12-09"])).reason, /^"2026-12-09" is not one exact window/);
  assert.equal((await answer(["2026-12-09T25:00"])).ok, false);
  assert.equal((await answer([])).ok, false);
  // A day the tenant is away: no, even at a usual time.
  assert.deepEqual((await answer(["2026-12-16T09:00", "2026-12-16T13:00"])).answers.map((a) => a.answer), ["no", "no"]);
});

test("a new offer comes with its times alone in a second statement, signed with the same key; an offer looked up again has neither", async () => {
  const offer = await makeOffer({ ...job, order: ORDER }, larkspur.party, larkspur.terms, MONDAY, keys.larkspur);
  assert.deepEqual(Object.keys(offer.times).sort(), ["sig", "statement"]);
  assert.equal(offer.times.statement, '{"format":"offered-times/1","party":"larkspur","day":"2026-12-07","validUntil":"2026-12-09",'
    + '"windows":["2026-12-09T09:00","2026-12-09T13:00","2026-12-10T09:00"]}');
  assert.equal(await madeBy(offer.times, known.larkspur), true);
  assert.equal(await madeBy(offer.times, known.thriftwell), false);
  // Neither statement passes for the other: a receipt's check does not read this one as signed terms.
  assert.equal(readStatement(offer.times), null);
  const again = await lookUp(larkspur, offer.offerId);
  assert.deepEqual([again.ok, again.signed, again.times], [true, undefined, undefined]);
  // Yesterday's offer is still good today, and its times would get today's date.
  const yesterdays = await makeOffer({ ...job, order: ORDER }, larkspur.party, larkspur.terms, addDays(MONDAY, -1), keys.larkspur);
  const looked = await lookUp(larkspur, yesterdays.offerId);
  assert.deepEqual([looked.ok, looked.times, looked.note], [true, undefined, undefined]);
});

const NO_LIST = "This page answers a repair site that brings a contractor's signed list of offered times. It gives no answer to other requests.";
const NOT_TODAY = "This page answers only for offers made today. Ask the contractors again.";
const notOffered = (window) => `Only times that a contractor has offered are answered; ${window} is not one of them.`;

test("the tenant's page answers only for times in a list that a contractor it knows signed today", async () => {
  const offers = await Promise.all([larkspur, thriftwell].map((c) => makeOffer({ ...job, trade: WORKS.plaster[c.party.id], order: ORDER }, c.party, c.terms, MONDAY, keys[c.party.id])));
  const offered = offers.map((o) => o.times);
  const both = [...new Set(offers.flatMap((o) => o.windows))].sort();
  assert.deepEqual((await answer(both, { offered })).answers.map((a) => a.window), both);
  assert.equal((await answer(offers[0].windows, { offered: [offered[0]] })).ok, true);
  // Each refusal in its own words, and nothing else in it.
  const refused = async (windows, given, today) => {
    const { reason, ...rest } = await answer(windows, { offered: given, today });
    assert.deepEqual(rest, { ok: false });
    return reason;
  };
  const only = both.find((w) => !offers[0].windows.includes(w));
  assert.equal(await refused(both, [offered[0]]), notOffered(only), "a time of the other contractor's");
  assert.equal(await refused([...offers[0].windows, "2026-12-09T09:30"], offered), notOffered("2026-12-09T09:30"));
  for (const none of [undefined, null, [], {}, "larkspur", 5]) assert.equal(await answerWithLine({ windows: both, offered: none }, tenant.party, tenant.door, known, MONDAY).then((r) => r.reason), NO_LIST);
  // The day after: the offers are still good, and their lists open nothing any more. A list that has
  // run out, and one of a day to come, are the same.
  const later = offers[0].windows.filter((w) => w.slice(0, 10) > addDays(MONDAY, 1));
  assert.equal(await refused(later, offered, addDays(MONDAY, 1)), NOT_TODAY);
  assert.equal(await refused(both, [await list(both, { day: addDays(MONDAY, -5) })]), NOT_TODAY);
  assert.equal(await refused(both, [await list(both, { day: addDays(MONDAY, 1) })]), NOT_TODAY);
  // One contractor's list of today and the other's of yesterday: only today's counts, and a time that
  // was offered yesterday is not called one that no contractor has offered.
  const yesterdays = await list(offers[1].windows, { party: "thriftwell", day: addDays(MONDAY, -1) });
  assert.equal(await refused(both, [offered[0], yesterdays]), NOT_TODAY);
  for (const given of [[offered[0], yesterdays], [yesterdays]]) assert.equal(await refused(["2026-12-09T09:30", ...both], given), notOffered("2026-12-09T09:30"));
  assert.equal((await answer(offers[0].windows, { offered: [yesterdays, offered[0]] })).ok, true);
  // The requests that were always refused are refused in the same words, whatever comes with them.
  for (const given of [offered, undefined]) {
    const said = async (windows) => (await answerWithLine({ windows, offered: given }, tenant.party, tenant.door, known, MONDAY)).reason;
    assert.match(await said([]), /^Send a list of 1 to 8 windows/);
    assert.match(await said(Array(9).fill(both[0])), /^At most 8 windows per request; this one has 9/);
    assert.match(await said(["2026-13-45T09:00"]), /^"2026-13-45T09:00" is not one exact window/);
    assert.match(await said([{ toString: 1 }]), /is not one exact window/);
    assert.match(await said(["2027-01-20T09:00"]), /^Only windows from 2026-12-07 to 2026-12-21 are answered/);
  }
});

test("a list that no known contractor signed, or that is not a list of times, opens nothing", async () => {
  const windows = ["2026-12-09T09:00", "2026-12-09T13:00"];
  const good = await list(windows);
  const offer = await makeOffer({ ...job, order: ORDER }, larkspur.party, larkspur.terms, MONDAY, keys.larkspur);
  assert.equal((await answer(windows, { offered: [good] })).ok, true);
  const stranger = await newKey();
  // A text as it is, signed by Larkspur: spaces after JSON are still JSON.
  const signText = (statement) => ({ statement, sig: sign(null, Buffer.from(statement), createPrivateKey({ key: keys.larkspur, format: "jwk" })).toString("base64url") });
  assert.equal((await answer(windows, { offered: [signText(`${good.statement} `)] })).ok, true);
  const bad = {
    "signed with a stranger's key": await list(windows, { by: stranger }),
    "signed by one contractor in another's name": await list(windows, { party: "thriftwell", by: keys.larkspur }),
    "of a contractor this page does not know": await list(windows, { party: "acme", by: stranger }),
    "of a name every object has": await list(windows, { party: "constructor", by: stranger }),
    "signed terms of the offer, by the contractor itself": offer.signed,
    "of another format": await list(windows, { format: "accord-signed/1" }),
    "with one more field": await list(windows, { note: "x" }),
    "with no last day": await list(windows, { validUntil: undefined }),
    "with a last day before its own": await list(windows, { validUntil: addDays(MONDAY, -1) }),
    "with no such day": await list(windows, { day: "2026-13-45", validUntil: "2026-13-45" }),
    "with its last day in a list": await list(windows, { validUntil: [MONDAY] }),
    "with its times as text": await list(windows.join()),
    "with no times": await list([]),
    "with nine times": await list([...windows, ...[1, 2, 3, 4, 5, 6, 7].map((h) => `2026-12-10T0${h}:00`)]),
    "with a day among its times": await list([...windows, "2026-12-10"]),
    "longer than a list can be": signText(good.statement + " ".repeat(1025 - good.statement.length)),
    "a time put into the text": { ...good, statement: good.statement.replace("T09:00", "T10:00") },
    "spare bits in the signature": { ...good, sig: good.sig.slice(0, -1) + { A: "B", Q: "R", g: "h", w: "x" }[good.sig.at(-1)] },
    "a short signature": { ...good, sig: good.sig.slice(1) },
    "no signature": { statement: good.statement },
    "a signature that is not text": { ...good, sig: [good.sig] },
    "a statement that is not text": { ...good, statement: JSON.parse(good.statement) },
    "a statement that is not JSON": { ...good, statement: "x" },
    "null as its statement": { ...good, statement: "null" },
    "one more field next to the two": { ...good, note: "x" },
    "a list in a list": [good],
    "null": null, "text": "x", "a number": 5,
  };
  for (const [name, given] of Object.entries(bad)) {
    assert.deepEqual(await answer(windows, { offered: [given] }), { ok: false, reason: NO_LIST }, name);
    assert.equal((await answer(windows, { offered: [given, good] })).ok, true, `${name}, next to a good one`);
  }
  // More than one key known for a contractor: any of them will do, and one that is not a key is passed over.
  const several = { larkspur: [{ x: "x" }, publicKey(stranger), ...known.larkspur] };
  assert.equal((await answerWithLine({ windows, offered: [good] }, tenant.party, tenant.door, several, MONDAY)).ok, true);
  // Eight lists are looked at; with nine, none is.
  assert.equal((await answer(windows, { offered: [...Array(7).fill(null), good] })).ok, true);
  assert.equal((await answer(windows, { offered: [...Array(8).fill(null), good] })).reason, NO_LIST);
});

test("no refusal depends on the door: it is looked at only once every time has passed", async () => {
  const door = { get hours() { throw new Error("the door was looked at"); }, get away() { throw new Error("the door was looked at"); } };
  const windows = ["2026-12-09T09:00", "2026-12-09T13:00"];
  const ask_ = async (asked, offered) => answerWithLine({ windows: asked, offered }, tenant.party, door, known, MONDAY, keys.larkspur);
  const good = await list(windows.slice(0, 1));
  for (const [asked, offered, reason] of [[windows, undefined, NO_LIST], [windows, [await list(windows, { day: addDays(MONDAY, -1) })], NOT_TODAY], [windows, [good], notOffered(windows[1])], [["x"], [good], /not one exact window/]]) {
    const reply = await ask_(asked, offered);
    if (reason instanceof RegExp) assert.match(reply.reason, reason);
    else assert.deepEqual(reply, { ok: false, reason });
  }
  await assert.rejects(ask_(windows.slice(0, 1), [good]), /the door was looked at/);
});

test("a visit from its start to its end: the end names its day only when it is another one", () => {
  const said = (...args) => timeRange(...args).replaceAll("\u00a0", " ");
  assert.equal(said("2026-12-28T14:00", 2, { today: MONDAY }), "Mon Dec 28, 2 PM to 4 PM");
  assert.equal(said("2026-12-28T11:30", 1, { year: true }), "Mon Dec 28, 2026, 11:30 AM to 12:30 PM");
  assert.equal(said("2026-12-31T22:00", 4, { today: MONDAY }), "Thu Dec 31, 10 PM to Fri Jan 1, 2027, 2 AM");
  assert.deepEqual([1, 2, 12].map(hoursLong), ["1 hour", "2 hours", "12 hours"]);
});

test("dates and times in a text are put in words, and one that no calendar has stays as it is", () => {
  const said = (text) => inWords(text, { today: MONDAY }).replaceAll("\u00a0", " ");
  assert.equal(said("Only from 2026-12-07 to 2027-01-04; 2026-12-09T09:30 is not."), "Only from Dec 7 to Jan 4, 2027; Wed Dec 9, 9:30 AM is not.");
  assert.equal(said("2026-13-45T99:99, 2026-13-45 and 2026-12-09T25:00"), "2026-13-45T99:99, 2026-13-45 and 2026-12-09T25:00");
  assert.equal(said(undefined), "");
});

test("whoever asks the sample contractors for every offer they give learns the answer for a few times a day: at most six", async () => {
  // Every kind of work, every borough and deadlines near and far, on each day of ten weeks.
  const most = new Map();
  for (let d = 0; d < 70; d += 1) {
    const today = addDays("2026-12-01", d);
    const times = new Set();
    for (const c of [larkspur, thriftwell]) {
      for (const trade of c.party.trades) {
        for (const borough of c.party.boroughs) {
          for (const correctBy of ["2000-01-01", addDays(today, 3), addDays(today, 60)]) {
            for (const w of (await ask(c, { trade, borough, correctBy }, today)).windows) times.add(w);
          }
        }
      }
    }
    most.set(today, times.size);
  }
  const counts = [...most.values()];
  assert.ok(Math.max(...counts) <= 6 && Math.min(...counts) >= 3, JSON.stringify(Object.fromEntries(most)));
});

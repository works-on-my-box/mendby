// What the browser tab keeps of the board (public/js/kept-board.js) and what comes of it when the page is loaded again:
// after every answer and every new limit the same board, and with any value of it changed the same board or none. No
// browser: scenario/kept.mjs plays it on the page. The partners' lines are signed here, with keys made here.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { before, beforeEach, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { answerStatement, readAnswerLine } from "../../parties/lib/answer-line.js";
import { addDays, todayIn } from "../../parties/lib/dates.js";
import { bookedStatement, bookingReference, formatOfferLine, offerStatement } from "../../parties/lib/offer-line.js";
import { timesStatement } from "../../parties/lib/offered-times.js";
import { newKey, publicKey, signStatement } from "../../parties/lib/sign.js";
import { buildSite } from "../build.mjs";

const party = Object.fromEntries(["larkspur", "thriftwell", "tenant-door"].map((id) => [id, JSON.parse(readFileSync(new URL(`../../parties/sites/${id}/party.json`, import.meta.url), "utf8"))]));
const key = Object.fromEntries(await Promise.all(Object.keys(party).map(async (id) => [id, await newKey()])));
const today = todayIn();
const correctBy = addDays(today, 12);
const building = { id: "300001", label: "100 SAMPLE STREET, Brooklyn 11201", address: { boroid: "3", housenumber: "100" }, officialUrl: "https://hpdonline.nyc.gov/hpdonline/building/300001" };
const violation = (over = {}) => ({ id: "17000001", class: "B", classWord: "hazardous", apartment: "11E", status: "NOV SENT OUT", text: "PAINT THE PLASTERED SURFACES IN THE ENTIRE APARTMENT",
  correctBy, certifyBy: addDays(correctBy, 5), when: `correct by ${correctBy}`, work: { type: "general_repair", label: "General repair" }, plan: { offered: true, reason: null }, ...over });
const SOURCES = [{ name: "the city's data", copiedAtNewYork: "2026-12-24T07:38-05:00" }];
const ITEM = "mendby.board/2";
const BEFORE = "mendby.board/1"; // the version before

const BOOKED = "mendby.booked/1"; // the boards with a booked visit

let KeptBoard;
let bookedVisits;
let Repair;
let partners;
let stored;
before(async () => {
  const out = fileURLToPath(new URL("../../dist/test-site-kept/", import.meta.url));
  ({ partners } = await buildSite({ out }));
  ({ KeptBoard, bookedVisits } = await import(pathToFileURL(`${out}public/js/kept-board.js`).href));
  ({ Repair } = await import(pathToFileURL(`${out}public/js/repair.js`).href));
});
// The storage of the tab: full: it takes nothing more; blocked: the browser gives none.
const storage = { full: false, blocked: false };
beforeEach(() => {
  stored = new Map();
  Object.assign(storage, { full: false, blocked: false });
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, get() {
    if (storage.blocked) throw new Error("Blocked");
    return { getItem: (name) => stored.get(name) ?? null, removeItem: (name) => stored.delete(name),
      setItem: (name, value) => { if (storage.full) throw new Error("Full"); stored.set(name, value); } };
  } });
});
const kept = () => JSON.parse(stored.get(ITEM));

// A page with a repair planned on it, and what the board does with an answer and with a limit (Board.take, Board.setLimit).
function open({ apartment = "11E", now = () => today, due = correctBy, id = "17000001", before = false } = {}) {
  const page = new Repair({ partners, licence: async (number) => ({ number, status: "Active", expires: "2099-12-31", register: "sample register" }),
    keys: async (partner) => [publicKey(key[partner.id])], today: now, sources: SOURCES });
  const v = violation({ id, apartment, correctBy: due });
  page.start(building, v);
  KeptBoard.begin(page);
  let booked = null;
  const ran = new Map(); // Board.ran: the call of a contractor's assistant, by the line it brought or, for a no, by the contractor
  const answer = async (id, value, { step, others = [], call = null } = {}) => {
    const returned = [...others, value];
    if (call) ran.set(value.line ?? id, call);
    const r = await page.takeAnswer(id, "", { step, returned });
    if (r.ok || r.declined) KeptBoard.answer(page, partners.find((p) => p.id === id), r.booking, returned, ran);
    return r;
  };
  // A new limit or a choice of the owner's. before: as on the board of the version before, which took them after a booking,
  // too, and brought the booking back only with the receipt it was made for.
  const owner = async (act, keep) => {
    if (before) [booked, page.booking] = [page.booking ?? booked, null];
    const r = await act();
    if (booked && page.receipt?.sha256 === booked.receiptSha256) page.booking = booked;
    if (r.ok) keep.call(KeptBoard, page);
    return r;
  };
  const limit = (usd) => owner(() => page.setOwnerLimit(usd), KeptBoard.limit);
  const late = () => owner(() => page.takeLate(), KeptBoard.late);
  const take = (offerId) => owner(() => (offerId ? page.take(offerId) : page.backToEarliest()), KeptBoard.take);
  return { page, answer, limit, late, take, ran, copy: { building, violation: v, sources: SOURCES }, booked: () => booked };
}
// An offer as the contractor's page returns it, its server's line and signatures with it. at: the visits, as days from today.
// finishDays: the work is finished so many days after the visit; due: the deadline it is worked out for.
async function offer(id, usd, at, { on = today, by = key[id], finishDays = 0, due = correctBy } = {}) {
  const o = { offerId: `${party[id].offerPrefix}-${createHash("sha256").update(`${usd}${at}${on}`).digest("hex").slice(0, 12).toUpperCase()}`, trade: "plaster_paint", borough: "BROOKLYN", correctBy: due, usd,
    windows: at.map((d) => `${addDays(today, d)}T${d % 2 ? "09" : "13"}:00`), licence: party[id].licence.number, validUntil: addDays(on, 2), hours: 2, finishDays };
  return { ok: true, note: "not a field the page takes", line: await formatOfferLine(o), signed: await signStatement(offerStatement(party[id], { ...o, order: violation().text }, on), by), times: await signStatement(timesStatement(party[id], o, on), by) };
}
// The tenant's answer to the times the page asks about now: yes for the ones that open.
async function door(page, open_, { on = today } = {}) {
  const body = `door=tenant-door; answers=${page.doorWindows.map((w) => `${w}=${open_(w) ? "yes" : "no"}`).join(",")}; upto=3`;
  const line = `${body}; sum=${createHash("sha256").update(body).digest("hex").slice(0, 8)}`;
  return { ok: true, line, signed: await signStatement(answerStatement(party["tenant-door"], await readAnswerLine(line), on), key["tenant-door"]) };
}
// The booking as the contractor's window gives it.
async function booking(page) {
  const { decision: d, subject } = page.receipt.receipt;
  const sha = page.receipt.sha256;
  const licence = party[d.party].licence.number;
  const statement = await bookedStatement(party[d.party], { offer: { offerId: d.offer, usd: d.usd, licence }, window: d.window, receiptSha256: sha,
    place: { address: subject.building.address, apartment: page.doorNeeded ? subject.violation.apartment : null, violation: subject.violation.id }, door: page.doorSigned }, page.today());
  return { ok: true, reference: await bookingReference(party[d.party].offerPrefix, { offerId: d.offer, window: d.window, receiptSha256: sha }), window: d.window, usd: d.usd, licence, receiptSha256: sha,
    contactName: "Dana", phone: "555-0100", sly_data: { signed: await signStatement(statement, key[d.party]) } };
}
// Everything the board and the steps read of a repair.
const state = (r) => structuredClone({ view: r.view(), offers: [...r.offers], asked: r.askedWindows, later: r.later, checkedOn: r.checkedOn, answers: r.answers, maxHours: r.doorMaxHours, door: r.doorSigned,
  late: r.late, taken: r.taken, said: r.said?.day === r.today() ? r.said : null, alsoFits: r.alsoFits(), passedOver: r.passedOver(), receipt: r.receipt, booking: r.booking, outcome: r.outcome, limit: r.ownerLimit, sources: r.sources, building: r.building.label, violation: r.violation });
const again = (page, copy) => KeptBoard.workedOutAgain(KeptBoard.read(building.label, "17000001"), page, copy);

test("after every limit and every answer the kept board gives the same one: offers in their order, the times asked about a second time, a visit picked anew, a booking that no limit takes off", async () => {
  for (const apartment of ["11E", ""]) {
    stored = new Map();
    const b = open({ apartment });
    const same = async (what) => {
      const back = await again(b.page, b.copy);
      assert.ok(back, `${what}, apartment "${apartment}"`);
      assert.deepEqual(state(back.repair), state(b.page), what);
      assert.deepEqual(back.booked, b.booked(), what);
    };
    await b.limit("400");
    await same("a limit alone");
    assert.equal((await b.answer("thriftwell", await offer("thriftwell", 235, [5, 6, 7, 8]), { step: 1 })).ok, true);
    await same("the first offer");
    assert.equal((await b.answer("larkspur", await offer("larkspur", 310, [1, 2, 3, 4]), { step: 1 })).ok, true);
    await same("both offers");
    if (apartment) {
      assert.equal(b.page.later.length, 2, "more times than one request holds");
      await b.answer("tenant-door", await door(b.page, () => false), { step: 2 });
      await same("a no to the first six");
      assert.equal((await b.answer("tenant-door", await door(b.page, () => true), { step: 2 })).agreed, true);
      await same("a yes to the later ones");
      assert.match(b.page.receipt.receipt.decision.window, new RegExp(`^${addDays(today, 7)}`));
      await b.limit(500);
      await same("a new limit: the first six are asked about again");
      assert.equal((await b.answer("tenant-door", await door(b.page, (w) => w > addDays(today, 2)), { step: 2 })).agreed, true);
    }
    assert.equal((await b.answer("larkspur", await offer("larkspur", 320, [2, 3]), { step: 1 })).ok, true, "step 1 once more");
    await same("a newer offer of the same contractor");
    if (apartment) assert.equal((await b.answer("tenant-door", await door(b.page, () => true), { step: 2 })).agreed, true);
    assert.equal((await b.answer(b.page.receipt.receipt.decision.party, await booking(b.page), { step: 3 })).ok, true);
    await same("the booking");
    assert.equal(b.page.step, "done");
    const text = stored.get(ITEM);
    for (const usd of [330, 100]) assert.equal((await b.limit(usd)).ok, false);
    await same("the booking stays");
    assert.deepEqual([b.page.ownerLimit, b.page.step, stored.get(ITEM)], [apartment ? 500 : 400, "done", text]);
  }
});

test("a tab open since the version before, whose board took a new limit after a booking: on the same day the board is as it was, on the next one it is none", async () => {
  for (const apartment of ["11E", ""]) {
    stored = new Map();
    const clock = { day: today };
    const b = open({ apartment, now: () => clock.day, before: true });
    await b.limit(400);
    await b.answer("larkspur", await offer("larkspur", 310, [1, 2]), { step: 1 });
    if (apartment) await b.answer("tenant-door", await door(b.page, () => true), { step: 2 });
    await b.answer("larkspur", await booking(b.page), { step: 3 });
    stored.delete(BOOKED); // that version did not keep it
    for (const [usd, there] of [[330, true], [100, false], [330, !apartment]]) {
      await b.limit(usd);
      const back = await again(b.page, b.copy);
      assert.deepEqual([state(back.repair), back.booked], [state(b.page), b.booked()], `$${usd}`);
      assert.equal(Boolean(back.repair.booking), there, `$${usd}: with no door to ask about, the same receipt and its booking are back at once`);
    }
    clock.day = addDays(today, 1);
    assert.equal(await again(b.page, b.copy), null);
  }
});

test("a visit whose work is finished on a second one, and a tenant's answer with more times than were asked about, come back as they were", async () => {
  const b = open();
  await b.limit(400);
  await b.answer("larkspur", await offer("larkspur", 310, [1, 2, 3]), { step: 1 });
  await b.answer("thriftwell", await offer("thriftwell", 235, [4, 5], { finishDays: 2 }), { step: 1 });
  const all = await door(b.page, () => true);
  await b.answer("tenant-door", all, { step: 2 });
  assert.equal(b.page.receipt.receipt.decision.party, "larkspur");
  // Below both prices the answer is gone; up to the cheaper one, and the page's answer of before has its two times and three more.
  await b.limit(100);
  await b.limit(235);
  assert.equal(b.page.askedWindows.length, 2);
  assert.equal((await b.answer("tenant-door", all, { step: 2 })).agreed, true);
  await b.answer("thriftwell", await booking(b.page), { step: 3 });
  const { window, finishedOn } = b.page.visit();
  assert.deepEqual([b.page.step, window.slice(0, 10), finishedOn, Object.keys(b.page.answers).length], ["done", addDays(today, 4), addDays(today, 6), 5]);
  assert.deepEqual(state((await again(b.page, b.copy)).repair), state(b.page));
});

test("a late visit and another offer taken: after every press the page loaded again has the same board, the choice and the way back with it", async () => {
  for (const apartment of ["11E", ""]) {
    stored = new Map();
    // With a door: times by the deadline are offered, and it is shut at them. Without one: none is offered.
    const due = addDays(today, apartment ? 2 : 0);
    const b = open({ apartment, due });
    const same = async (what) => {
      const back = await again(b.page, b.copy);
      assert.ok(back, `${what}, apartment "${apartment}"`);
      assert.deepEqual(state(back.repair), state(b.page), what);
      assert.deepEqual(back.booked, b.booked(), what);
    };
    await b.limit(400);
    await b.answer("larkspur", await offer("larkspur", 310, [1, 2, 3], { due }), { step: 1 });
    await b.answer("thriftwell", await offer("thriftwell", 235, [4, 5], { due, finishDays: 2 }), { step: 1 });
    if (apartment) assert.equal((await b.answer("tenant-door", await door(b.page, () => false), { step: 2 })).agreed, false);
    assert.equal(b.page.outcome.late.reason, apartment ? "door" : "offers");
    await same("before the late visit is taken");
    assert.equal((await b.late()).ok, true);
    await same("the late visit taken");
    if (apartment) {
      assert.deepEqual([b.page.step, b.page.askedWindows.length], [2, 3]);
      await b.answer("tenant-door", await door(b.page, () => true), { step: 2 });
      await same("the late times opened");
    }
    assert.equal(b.page.visit().contractor, "Sample Larkspur Repairs");
    const [other] = b.page.alsoFits();
    assert.equal((await b.take(other.offer)).ok, true);
    await same("the later and cheaper one taken");
    assert.deepEqual([b.page.visit().contractor, b.page.visit().taken, b.page.visit().late.laterDays], ["Sample Thriftwell Repairs", true, apartment ? 4 : 6]);
    await b.take(null);
    await same("back to the earliest");
    await b.take(other.offer);
    await b.answer("thriftwell", await booking(b.page), { step: 3 });
    await same("and booked");
    assert.equal(b.page.step, "done");
    for (const r of [await b.take(null), await b.late(), await b.limit(390)]) assert.equal(r.ok, false);
    await same("the booking stays");
    assert.deepEqual(kept().log.filter((e) => !e.from), [{ limit: 400 }, { late: true }, { take: other.offer }, { take: null }, { take: other.offer }]);
    // Changed by hand: another offer, one that is not there, a late visit that nobody needed.
    const text = stored.get(ITEM);
    const at = (test) => JSON.parse(text).log.findIndex(test);
    for (const [what, i, entry] of [["the picked offer itself", at((e) => e.take), { take: b.page.offers.get("larkspur").offerId }], ["no such offer", at((e) => e.take), { take: "TW-X" }],
      ["a late visit before any offer", 1, { late: true }], ["back with nothing taken", 1, { take: null }]]) {
      assert.equal(await KeptBoard.workedOutAgain(put(text, ["log", i], entry), b.page, b.copy), null, what);
    }
  }
});

test("a choice on a page left open past midnight is kept with the offers of the new day", async () => {
  const clock = { day: addDays(today, -1) };
  const b = open({ apartment: "", now: () => clock.day, due: addDays(today, 0) });
  const on = clock.day;
  const due = today;
  await b.limit(400);
  await b.answer("larkspur", await offer("larkspur", 310, [1, 2, 3], { on, due }), { step: 1 });
  await b.answer("thriftwell", await offer("thriftwell", 235, [4, 5], { on, due }), { step: 1 });
  await b.late();
  clock.day = today;
  const [other] = b.page.alsoFits();
  assert.equal((await b.take(other.offer)).ok, true);
  assert.deepEqual(kept().log.map((e) => e.from ?? Object.keys(e)[0]), ["limit", "larkspur", "thriftwell", "late", "take"]);
  // With no door nobody is asked about the times: which of them stood there before the choice does not matter.
  const { asked: _, ...back } = state((await again(b.page, b.copy)).repair);
  const { asked: __, ...live } = state(b.page);
  assert.deepEqual(back, live);
  assert.deepEqual([b.page.visit().taken, b.page.visit().late.reason], [true, "offers"]);
});

test("what a tab kept before the choices were kept is read as it was, goes on in the new form, and goes with Plan the repair", async () => {
  const b = open();
  await b.limit(400);
  await b.answer("larkspur", await offer("larkspur", 310, [1, 2, 3]), { step: 1 });
  await b.answer("tenant-door", await door(b.page, () => true), { step: 2 });
  const old = stored.get(ITEM);
  stored = new Map([[BEFORE, old]]);
  const read = KeptBoard.read(building.label, "17000001");
  const back = await KeptBoard.workedOutAgain(read, b.page, b.copy);
  assert.deepEqual(state(back.repair), state(b.page));
  // The board goes on from it (Board.putBack).
  KeptBoard.now = read;
  await b.answer("larkspur", await booking(b.page), { step: 3 });
  assert.deepEqual(kept().log.length, 4);
  assert.deepEqual(state((await again(b.page, b.copy)).repair), state(b.page));
  // One whose receipt comes out otherwise now is dropped with a word: something was there.
  stored = new Map([[BEFORE, JSON.stringify({ ...JSON.parse(old), receipt: "0".repeat(64) })]]);
  const other = KeptBoard.read(building.label, "17000001");
  assert.deepEqual([KeptBoard.hasAnswers(other), await KeptBoard.workedOutAgain(other, b.page, b.copy)], [true, null]);
  KeptBoard.forget();
  assert.equal(stored.size, 0);
});

test("kept are the fields the page's code takes, of the value that counted: no refused answer, no contact details", async () => {
  const b = open();
  await b.limit(400);
  // Signed by nobody the page knows, then an earlier line next to the one that counts.
  assert.equal((await b.answer("larkspur", await offer("larkspur", 200, [1, 2], { by: await newKey() }), { step: 1 })).ok, false);
  assert.deepEqual(kept().log, [{ limit: 400 }]);
  const [first, last] = [await offer("larkspur", 300, [1, 2]), await offer("larkspur", 310, [1, 2, 3])];
  await b.answer("larkspur", last, { step: 1, others: [null, { ok: false, reason: "Not this one." }, first] });
  await b.answer("tenant-door", await door(b.page, () => true), { step: 2 });
  const booked = await booking(b.page);
  await b.answer("larkspur", booked, { step: 3 });
  const { note, ok, ...own } = last;
  const { contactName, phone, licence, ...visit } = booked;
  assert.deepEqual(kept().log.map(({ from, step }) => [from, step]), [[undefined, undefined], ["larkspur", 1], ["tenant-door", 2], ["larkspur", 3]]);
  assert.deepEqual([kept().log[1].gave, kept().log[3].gave], [own, visit]);
  assert.deepEqual(Object.keys(kept()).sort(), ["building", "day", "log", "receipt", "sources", "violation"]);
  assert.doesNotMatch(stored.get(ITEM), /Dana|555-0100|not a field/);
});

// Every text, number and yes or no in a value, each changed alone.
function* changed(value, path = []) {
  if (value !== null && typeof value === "object") {
    for (const name of Object.keys(value)) yield* changed(value[name], [...path, name]);
    return;
  }
  const others = typeof value === "string" ? [`${value} `, value.slice(1), value.replace(/\d(?=\D*$)/, (d) => String((Number(d) + 1) % 10)), ""] : typeof value === "number" ? [value + 1, 0, -value, String(value)] : [!value];
  for (const other of others) if (other !== value) yield { path, value, other };
}
const put = (text, path, other) => {
  const k = JSON.parse(text);
  path.slice(0, -1).reduce((o, name) => o[name], k)[path.at(-1)] = other;
  return k;
};

test("any one value of a kept answer changed, taken out, or an answer left out: the same board or none, never another", async () => {
  const b = open();
  await b.limit(400);
  await b.answer("thriftwell", await offer("thriftwell", 235, [5, 6]), { step: 1 });
  await b.answer("larkspur", await offer("larkspur", 310, [1, 2, 3]), { step: 1 });
  await b.answer("tenant-door", await door(b.page, (w) => w > addDays(today, 2)), { step: 2 });
  await b.answer("larkspur", await booking(b.page), { step: 3 });
  const text = stored.get(ITEM);
  const right = state(b.page);
  const seen = { none: 0, same: [] };
  const judge = async (k, what) => {
    const back = await KeptBoard.workedOutAgain(k, b.page, b.copy);
    if (!back) seen.none += 1;
    else {
      assert.deepEqual(state(back.repair), right, what);
      seen.same.push(what);
    }
  };
  const { log } = JSON.parse(text);
  for (const [i, entry] of log.entries()) {
    if (i === 0) continue;
    for (const { path, other } of changed(entry, ["log", i])) await judge(put(text, path, other), `${path.slice(2).join(".")} = ${JSON.stringify(other)}`);
    for (const name of Object.keys(entry.gave)) {
      const k = JSON.parse(text);
      delete k.log[i].gave[name];
      await judge(k, `no ${name}`);
    }
    const k = JSON.parse(text);
    k.log.splice(i, 1);
    // Without its last answer, the booking, what is left is whole: a visit that is picked and not booked.
    if (i < log.length - 1) assert.equal(await KeptBoard.workedOutAgain(k, b.page, b.copy), null, `answer ${i} left out`);
    else assert.equal((await KeptBoard.workedOutAgain(k, b.page, b.copy)).repair.step, 3);
  }
  assert.ok(seen.none > 60, `${seen.none} changes leave no board`);
  // The step that asked decides nothing: the signatures do.
  assert.deepEqual([...new Set(seen.same.map((what) => what.split(" ")[0]))], ["step"], seen.same.join(" | "));
  for (const { path, other } of [...changed({ day: today, receipt: b.page.receipt.sha256 })]) await judge(put(text, path, other), `${path}`);
  assert.equal(seen.same.every((what) => what.startsWith("step")), true, seen.same.join(" | "));
});

test("the building and the violation are the copy's own while the copy is the same, and the kept ones once a newer one is online", async () => {
  const b = open();
  await b.limit(400);
  await b.answer("larkspur", await offer("larkspur", 310, [1, 2, 3]), { step: 1 });
  await b.answer("tenant-door", await door(b.page, () => true), { step: 2 });
  const right = state(b.page);
  const k = kept();
  Object.assign(k.building, { label: "1 OTHER STREET", officialUrl: "https://example.org" });
  Object.assign(k.violation, { text: "BY HAND", apartment: "1A" });
  assert.deepEqual(state((await KeptBoard.workedOutAgain(k, b.page, b.copy)).repair), right);
  // A newer copy: another status there, or no such violation or building any more.
  const newer = [{ name: "the city's data", copiedAtNewYork: "2026-12-25T07:38-05:00" }];
  for (const now of [{ building, violation: violation({ status: "VIOLATION CLOSED" }) }, { building, violation: undefined }, { building: null, violation: undefined }]) {
    assert.deepEqual(state((await again(b.page, { ...now, sources: newer })).repair), right);
  }
  // The same copy without the violation is no copy it can have come from, not even with a limit alone.
  const alone = { ...kept(), log: [{ limit: 400 }], receipt: null };
  assert.equal((await KeptBoard.workedOutAgain(alone, b.page, b.copy)).repair.ownerLimit, 400);
  for (const k of [kept(), alone]) assert.equal(await KeptBoard.workedOutAgain(k, b.page, { ...b.copy, violation: undefined }), null);
});

test("what the sites say now decides: another key, a key file that cannot be read, another license, a browser without the check", async () => {
  const b = open();
  await b.limit(400);
  await b.answer("larkspur", await offer("larkspur", 310, [1, 2, 3]), { step: 1 });
  await b.answer("tenant-door", await door(b.page, () => true), { step: 2 });
  await b.answer("larkspur", await booking(b.page), { step: 3 });
  const right = state(b.page);
  const stranger = publicKey(await newKey());
  const { lookUpKeys, lookUpLicence, canCheck } = b.page;
  for (const [what, now] of [["another key", { lookUpKeys: async () => [stranger] }], ["no key file", { lookUpKeys: async () => { throw new Error("HTTP 503"); } }],
    ["the license has expired", { lookUpLicence: async (number) => ({ number, status: "Expired", expires: addDays(today, -30), register: "sample register" }) }],
    ["the license is another record, still good", { lookUpLicence: async (number) => ({ number, status: "Active", expires: "2027-01-31", register: "sample register" }) }],
    ["no Ed25519", { canCheck: async () => false }]]) {
    Object.assign(b.page, now);
    assert.equal(await again(b.page, b.copy), null, what);
    Object.assign(b.page, { lookUpKeys, lookUpLicence, canCheck });
  }
  assert.deepEqual(state((await again(b.page, b.copy)).repair), right);
  // The kept answers are asked of the key files of the partners that gave them, and of no one else.
  const read = new Set();
  b.page.lookUpKeys = (partner, how) => { read.add(partner.id); return lookUpKeys(partner, how); };
  await again(b.page, b.copy);
  assert.deepEqual([...read].sort(), ["larkspur", "tenant-door"]);
});

test("another day: nothing of the day before; a page left open past midnight keeps what counts on the new day", async () => {
  for (const apartment of ["11E", ""]) {
    stored = new Map();
    const clock = { day: addDays(today, -1) };
    const b = open({ apartment, now: () => clock.day });
    const on = clock.day;
    await b.limit(400);
    for (const id of ["thriftwell", "larkspur"]) assert.equal((await b.answer(id, await offer(id, id === "larkspur" ? 310 : 235, [2, 3], { on }), { step: 1 })).ok, true);
    if (apartment) await b.answer("tenant-door", await door(b.page, () => true, { on }), { step: 2 });
    assert.ok(await again(b.page, b.copy));
    clock.day = today;
    assert.equal(await again(b.page, b.copy), null, "the answers were of the day before");
    // Step 1 again, and only one contractor answers. With no door to ask about, the other's offer of yesterday is still good.
    assert.equal((await b.answer("larkspur", await offer("larkspur", 300, [2, 3]), { step: 1 })).ok, true);
    assert.deepEqual([...b.page.offers.keys()], apartment ? ["larkspur"] : ["thriftwell", "larkspur"]);
    assert.deepEqual(state((await again(b.page, b.copy)).repair), state(b.page));
    if (apartment) await b.answer("tenant-door", await door(b.page, () => true), { step: 2 });
    await b.answer(b.page.receipt.receipt.decision.party, await booking(b.page), { step: 3 });
    const back = await again(b.page, b.copy);
    assert.deepEqual(state(back.repair), state(b.page));
    assert.ok(back.repair.booking);
  }
});

// A board with a booked visit, step by step as the visitor gets there. at: the days of the offers and of the booking.
async function booked({ id, apartment = "11E", limit = 400, clock = { day: today }, bookedOn = clock.day, take = false } = {}) {
  const b = open({ id, apartment, now: () => clock.day });
  const on = clock.day;
  await b.limit(limit);
  await b.answer("larkspur", await offer("larkspur", 310, [2, 3], { on }), { step: 1 });
  await b.answer("thriftwell", await offer("thriftwell", 235, [4, 5], { on }), { step: 1 });
  if (apartment) await b.answer("tenant-door", await door(b.page, () => true, { on }), { step: 2 });
  if (take) await b.take(b.page.alsoFits()[0].offer);
  clock.day = bookedOn;
  const { party: who } = b.page.receipt.receipt.decision;
  assert.equal((await b.answer(who, await booking(b.page), { step: 3 })).ok, true);
  return { ...b, clock, line: { violation: b.page.violation.id, reference: b.page.booking.reference, party: who } };
}
const readBooked = (id = "17000001") => KeptBoard.read(building.label, id);

test("a booked board is kept by its violation: another repair planned after it, another one booked, the page loaded again, and the next days", async () => {
  assert.deepEqual(bookedVisits(), []);
  const a = await booked();
  const right = state(a.page);
  assert.deepEqual(bookedVisits(), [a.line]);
  // Another repair: what the tab keeps of its board is its own.
  KeptBoard.forget();
  const b = open({ id: "17000002", apartment: "" });
  await b.limit(300);
  assert.equal(KeptBoard.read(building.label, "17000002").log.length, 1);
  assert.deepEqual(state((await KeptBoard.workedOutAgain(readBooked(), a.page, a.copy)).repair), right);
  // An earlier number booked after it: in the order of the bookings.
  const c = await booked({ id: "16000009", apartment: "", take: true });
  assert.deepEqual(bookedVisits(), [a.line, c.line]);
  assert.equal(c.line.party, "thriftwell");
  // The page is on another building by now, or a newer copy writes the address another way: the violation's number is the city's.
  const elsewhere = KeptBoard.read("1 OTHER STREET, Brooklyn 11201", "17000001");
  assert.deepEqual(state((await KeptBoard.workedOutAgain(elsewhere, a.page, { building: { ...building, id: "300002" }, violation: undefined, sources: SOURCES })).repair), right);
  for (const one of [a, c]) {
    for (const days of [0, 1, 40]) {
      one.clock.day = addDays(today, days);
      const back = await KeptBoard.workedOutAgain(readBooked(one.line.violation), one.page, one.copy);
      assert.ok(back?.repair.booking, `${one.line.violation}, ${days} days later`);
      assert.deepEqual(state(back.repair), state(one.page), `${one.line.violation}, ${days} days later`);
      assert.deepEqual([back.repair.step, back.repair.view().todayNewYork, back.repair.booking.reference, (await back.repair.setOwnerLimit(100)).ok], ["done", one.clock.day, one.line.reference, false]);
      // The board has its own day again: a repair planned on it next is of today.
      back.repair.start(building, violation());
      assert.equal(back.repair.today(), one.clock.day);
    }
  }
  // Plan the repair and a new board leave the booked ones.
  KeptBoard.forget();
  assert.deepEqual(bookedVisits(), [a.line, c.line]);
});

test("a visit booked on the day after its receipt, which a violation of the whole building allows, comes back too", async () => {
  const clock = { day: addDays(today, -1) };
  const b = await booked({ apartment: "", clock, bookedOn: today });
  assert.deepEqual([b.page.receipt.receipt.asOf, JSON.parse(b.page.booking.signed.statement).day], [addDays(today, -1), today]);
  for (const day of [today, addDays(today, 1)]) {
    clock.day = day;
    assert.deepEqual(state((await KeptBoard.workedOutAgain(readBooked(), b.page, b.copy)).repair), state(b.page), day);
  }
});

test("a booked board when the city's data has moved on: the copy's own violation while the receipt is of it, else the kept one, and no count of days from another day", async () => {
  const b = await booked();
  b.clock.day = addDays(today, 3);
  const newer = [{ name: "the city's data", copiedAtNewYork: "2026-12-28T07:38-05:00" }];
  const fresh = await KeptBoard.workedOutAgain(readBooked(), b.page, { building, violation: violation({ when: "correct by then · 9 days left" }), sources: newer });
  assert.deepEqual([fresh.repair.violation.when, fresh.repair.booking.reference, fresh.repair.sources], ["correct by then · 9 days left", b.line.reference, SOURCES]);
  // Another status, closed, or another building on the page.
  for (const [when, said] of [["correct by Jan 8 · 14 days left", "correct by Jan 8"], ["correct by Jan 8 · due today", "correct by Jan 8"], ["overdue 1 day · was due Dec 22", "was due Dec 22"], ["correct by Jan 8", "correct by Jan 8"]]) {
    const k = readBooked();
    k.violation.when = when;
    for (const now of [{ building, violation: violation({ status: "VIOLATION CLOSED" }) }, { building, violation: undefined }, { building: null, violation: undefined }]) {
      const back = await KeptBoard.workedOutAgain(k, b.page, { ...now, sources: newer });
      assert.deepEqual([back.repair.violation.when, back.repair.booking.reference, back.repair.receipt.sha256], [said, b.line.reference, b.page.receipt.sha256]);
    }
  }
  b.clock.day = today;
  const sameDay = await KeptBoard.workedOutAgain(readBooked(), b.page, { building, violation: undefined, sources: newer });
  assert.equal(sameDay.repair.violation.when, `correct by ${correctBy}`);
});

test("any one value of a booked board changed, on a later day too: the same booking or no board, never another", async () => {
  const b = await booked();
  b.clock.day = addDays(today, 2);
  const right = state(b.page);
  const text = JSON.stringify(readBooked());
  const { log, day, receipt } = JSON.parse(text);
  let none = 0;
  const judge = async (k, what) => {
    const back = await KeptBoard.workedOutAgain(k, b.page, b.copy);
    if (back) assert.deepEqual(state(back.repair), right, what);
    else none += 1;
  };
  const last = log.length - 1;
  for (const { path, other } of [...changed(log[last], ["log", last]), ...changed(log[2], ["log", 2]), ...changed({ day, receipt })]) await judge(put(text, path, other), `${path.join(".")} = ${JSON.stringify(other)}`);
  assert.ok(none > 30, `${none} changes leave no board`);
  // A booking of another visit in the place of this one's.
  const other = await booked({ id: "17000002", apartment: "" });
  await judge(put(text, ["log", last], KeptBoard.read(building.label, "17000002").log.at(-1)), "another visit's booking");
  assert.ok(other.line.reference);
  // Its violation or building changed by hand: the copy's own come back, or with a newer copy nothing.
  b.clock.day = today;
  for (const path of [["violation", "text"], ["building", "label"], ["violation", "apartment"]]) {
    const k = put(text, path, "BY HAND");
    assert.equal((await KeptBoard.workedOutAgain(k, b.page, b.copy)).repair.violation.text, b.page.violation.text);
    assert.equal(await KeptBoard.workedOutAgain(k, b.page, { building: null, violation: undefined, sources: [] }), null, path.join("."));
  }
});

test("the booked boards in a storage that is full, blocked or changed by hand: what can be read, and nothing throws", async () => {
  const a = await booked();
  storage.full = true;
  const lost = await booked({ id: "17000002", apartment: "" });
  assert.equal(lost.page.step, "done");
  assert.deepEqual(bookedVisits(), [a.line]);
  storage.full = false;
  const text = stored.get(BOOKED);
  for (const broken of ["", "{", "null", "5", "{}", "[null]", "[5]", '[{"log":[]}]', '[{"log":"none"}]', '[{"violation":{"id":"17000001"},"log":[{"step":3}]}]']) {
    stored.set(BOOKED, broken);
    assert.deepEqual([bookedVisits(), readBooked()], [[], null], broken);
  }
  // Another booking then begins the list anew.
  const next = await booked({ id: "17000003", apartment: "" });
  assert.deepEqual(bookedVisits(), [next.line]);
  stored.set(BOOKED, text);
  storage.blocked = true;
  assert.deepEqual([bookedVisits(), readBooked()], [[], null]);
});

test("a contractor's no to the kind of work comes back with the board, and goes when an offer of its own comes; it changes nothing but its row", async () => {
  const no = { ok: false, declined: true, reason: "We do not do this kind of work.", note: "not a field the page takes" };
  const b = open();
  const same = async (what) => assert.deepEqual(state((await again(b.page, b.copy)).repair), state(b.page), what);
  await b.limit(400);
  assert.equal((await b.answer("thriftwell", no, { step: 1 })).declined, true);
  assert.deepEqual(kept().log.at(-1), { from: "thriftwell", step: 1, gave: { ok: false, declined: true, reason: no.reason } });
  await same("the no alone");
  await b.answer("larkspur", await offer("larkspur", 310, [1, 2, 3]), { step: 1 });
  await b.answer("tenant-door", await door(b.page, () => true), { step: 2 });
  await same("a visit picked");
  assert.deepEqual((await again(b.page, b.copy)).repair.problems("thriftwell"), [{ kind: "declined", reason: no.reason }]);
  // Another reason in the storage is another row, and the same visit.
  const text = stored.get(ITEM);
  stored.set(ITEM, text.replace(no.reason, "We are closed."));
  const other = (await again(b.page, b.copy)).repair;
  assert.deepEqual([other.problems("thriftwell")[0].reason, other.receipt], ["We are closed.", b.page.receipt]);
  stored.set(ITEM, text);
  await b.answer("thriftwell", await offer("thriftwell", 235, [4, 5]), { step: 1 });
  await same("its offer after all");
  assert.deepEqual([b.page.offers.size, b.page.problems("thriftwell")], [2, []]);
  // A no after its offer is no answer of the board's.
  const { length } = kept().log;
  await b.answer("thriftwell", no, { step: 1 });
  assert.equal(kept().log.length, length);
});

test("the calls that the contractors' assistants ran come back with the board, of an offer and of a no, also once a visit is booked and past midnight", async () => {
  const CALL = { name: "get_offer", args: { trade: "plaster_paint", borough: "BROOKLYN", correctBy } };
  const NO = { name: "quote", args: { work: "no_quote", area: "BROOKLYN" } };
  const no = { ok: false, declined: true, reason: "We do not do this kind of work." };
  const b = open();
  await b.limit(400);
  const lark = await offer("larkspur", 310, [1, 2, 3]);
  await b.answer("larkspur", lark, { step: 1, call: CALL });
  await b.answer("thriftwell", no, { step: 1, call: NO });
  assert.deepEqual(kept().log.slice(1), [{ from: "larkspur", step: 1, gave: { line: lark.line, signed: lark.signed, times: lark.times }, call: CALL }, { from: "thriftwell", step: 1, gave: no, call: NO }]);
  const back = async (what, ran) => {
    const { repair, ran: calls } = await again(b.page, b.copy);
    assert.deepEqual([state(repair), calls], [state(b.page), ran], what);
  };
  const both = new Map([[lark.line, CALL], ["thriftwell", NO]]);
  await back("the answers", both);
  assert.deepEqual(both, b.ran, "as the board has them");
  await b.answer("tenant-door", await door(b.page, () => true), { step: 2 });
  await b.answer("larkspur", await booking(b.page), { step: 3 });
  await back("a visit booked", both);
  assert.deepEqual((await KeptBoard.workedOutAgain(readBooked(), b.page, b.copy)).ran, both);
  // Left open past midnight, with an offer of the day before that is still good.
  const clock = { day: addDays(today, -1) };
  const c = open({ id: "17000002", apartment: "", now: () => clock.day });
  const early = await offer("thriftwell", 235, [2, 3], { on: clock.day });
  await c.limit(400);
  await c.answer("thriftwell", early, { step: 1, call: NO });
  clock.day = today;
  await c.answer("larkspur", lark, { step: 1, call: CALL });
  const { ran } = await KeptBoard.workedOutAgain(KeptBoard.read(building.label, "17000002"), c.page, c.copy);
  assert.deepEqual(ran, new Map([[early.line, NO], [lark.line, CALL]]));
});

test("that a note has answered for the tenant comes back with the board, and for which times; of the sample hours, and of a tab of the version before, nothing", async () => {
  for (const [by, said] of [["note", "note"], ["sample hours", ""], [undefined, ""], ["<b>", ""]]) {
    stored = new Map();
    const b = open();
    await b.limit(400);
    await b.answer("thriftwell", await offer("thriftwell", 235, [5, 6, 7, 8]), { step: 1 });
    await b.answer("larkspur", await offer("larkspur", 310, [1, 2, 3, 4]), { step: 1 });
    // The first six times shut by the page's sample hours, and the later ones answered by what is tried here.
    await b.answer("tenant-door", { ...await door(b.page, () => false), by: "sample hours" }, { step: 2 });
    const first = Object.keys(b.page.answers);
    let back = await again(b.page, b.copy);
    assert.deepEqual([back.doorBy, [...back.noteTimes]], ["", []], "the sample hours");
    await b.answer("tenant-door", { ...await door(b.page, () => true), by }, { step: 2 });
    const later = Object.keys(b.page.answers);
    assert.deepEqual([first.length, later.length], [6, 2]);
    assert.equal(kept().log.at(-1).by, said || undefined, String(by));
    await b.answer(b.page.receipt.receipt.decision.party, await booking(b.page), { step: 3 });
    back = await again(b.page, b.copy);
    assert.deepEqual([state(back.repair), back.doorBy, [...back.noteTimes]], [state(b.page), said, said ? later : []], String(by));
    // Nobody signs it: something else in its place is as none.
    if (said) for (const other of [null, 5, "sample", {}]) assert.equal((await KeptBoard.workedOutAgain(put(stored.get(ITEM), ["log", 4, "by"], other), b.page, b.copy)).doorBy, "");
  }
});

test("a board kept with no calls, as the version before did it, or with something else in their place, opens as it was, without them", async () => {
  const b = open();
  await b.limit(400);
  const lark = await offer("larkspur", 310, [1, 2, 3]);
  await b.answer("larkspur", lark, { step: 1 });
  assert.deepEqual(Object.keys(kept().log[1]), ["from", "step", "gave"], "nothing is kept of a call that the board does not have");
  const text = stored.get(ITEM);
  const opened = async (call) => {
    const back = await KeptBoard.workedOutAgain(put(text, ["log", 1, "call"], call), b.page, b.copy);
    assert.deepEqual(state(back.repair), state(b.page), JSON.stringify(call));
    return back.ran;
  };
  for (const call of [undefined, null, 5, "get_offer()", [], {}, { name: "get_offer" }, { name: 5, args: {} }, { name: "get_offer", args: null }, { name: "get_offer", args: "trade" }, { name: "get_offer", args: ["trade"] }]) {
    assert.deepEqual(await opened(call), new Map(), JSON.stringify(call));
  }
  // Nobody signs a call: another one in the storage is another line on the board, and the same visit.
  assert.deepEqual(await opened({ name: "get_offer", args: { trade: "roof_leaks" }, more: 1 }), new Map([[lark.line, { name: "get_offer", args: { trade: "roof_leaks" } }]]));
  // Of a limit, a choice or the tenant's answer there is no call to keep.
  await b.answer("tenant-door", await door(b.page, () => true), { step: 2, call: { name: "answer_windows", args: {} } });
  assert.deepEqual(kept().log.filter((e) => e.call), []);
});

test("a board that a tab kept before the contractors signed the city's order: none, and nothing throws; its booking stays in the list", async () => {
  const before = async (log) => Promise.all(log.map(async (entry) => {
    if (entry.step !== 1) return entry;
    const { terms: [{ work, ...term }], about: { order, ...about }, ...rest } = JSON.parse(entry.gave.signed.statement);
    return { ...entry, gave: { ...entry.gave, signed: await signStatement({ ...rest, terms: [term], about: { work, ...about } }, key[entry.from]) } };
  }));
  for (const apartment of ["11E", ""]) {
    stored = new Map();
    let day = today;
    const b = open({ apartment, now: () => day });
    await b.limit(400);
    await b.answer("larkspur", await offer("larkspur", 310, [1, 2, 3]), { step: 1 });
    if (apartment) await b.answer("tenant-door", await door(b.page, () => true), { step: 2 });
    await b.answer("larkspur", await booking(b.page), { step: 3 });
    assert.ok(b.page.booking);
    const old = { ...kept(), log: await before(kept().log), receipt: "0".repeat(64) };
    stored.set(BOOKED, JSON.stringify([old]));
    // While the steps went on, and once it was booked: on the day itself and on a later one.
    for (const item of [{ ...old, log: old.log.slice(0, 2), receipt: null }, { ...old, log: old.log.slice(0, -1) }, old]) {
      stored.set(ITEM, JSON.stringify(item));
      for (day of [today, addDays(today, 1)]) assert.equal(await KeptBoard.workedOutAgain(item, b.page, b.copy), null);
    }
    assert.deepEqual(bookedVisits().map((v) => v.reference), [b.page.booking.reference]);
    assert.equal(KeptBoard.hasAnswers(KeptBoard.read(building.label, "17000001")), true, "so the board says that it could not be checked");
  }
});

test("a storage that takes nothing: no part of a board is kept as if it were the whole, and nothing throws", async () => {
  const b = open();
  await b.limit(400);
  await b.answer("larkspur", await offer("larkspur", 310, [1, 2, 3]), { step: 1 });
  assert.equal(kept().log.length, 2);
  storage.full = true;
  await b.answer("tenant-door", await door(b.page, () => true), { step: 2 });
  assert.equal(stored.has(ITEM), false);
  // There is room again: the start of this board is not there any more, so it is not kept from its middle on.
  storage.full = false;
  await b.limit(390);
  assert.equal(stored.has(ITEM), false);
  assert.equal(KeptBoard.read(building.label, "17000001"), null);

  const other = open();
  storage.blocked = true;
  await other.limit(400);
  KeptBoard.forget();
  assert.equal(KeptBoard.read(building.label, "17000001"), null);
  assert.equal(other.page.ownerLimit, 400);
});

test("only the repair that the page's address names is read; what cannot be read is no board, and there is something to say about it", async () => {
  const b = open();
  await b.limit(400);
  assert.equal(KeptBoard.hasAnswers(KeptBoard.read(building.label, "17000001")), false, "a limit alone");
  await b.answer("larkspur", await offer("larkspur", 310, [1, 2, 3]), { step: 1 });
  assert.equal(KeptBoard.hasAnswers(KeptBoard.read(building.label, "17000001")), true);
  assert.equal(KeptBoard.read(building.label, "17000002"), null);
  assert.equal(KeptBoard.read("1 OTHER STREET, Brooklyn 11201", "17000001"), null);
  const text = stored.get(ITEM);
  for (const broken of [text.slice(0, 500), "", "null", "5", "{}", '{"log":"none"}', '{"log":[]}']) {
    stored.set(ITEM, broken);
    const k = KeptBoard.read(building.label, "17000001");
    assert.deepEqual(k, { log: null }, broken);
    assert.equal(KeptBoard.hasAnswers(k), true, broken);
    assert.equal(await KeptBoard.workedOutAgain(k, b.page, b.copy), null, broken);
  }
  for (const log of [[null], [5], [{ from: "stranger", step: 1, gave: {} }], [{ from: "larkspur", step: 1, gave: null }], [{ limit: "as much as it takes" }], [{}]]) {
    stored.set(ITEM, JSON.stringify({ ...JSON.parse(text), log }));
    assert.equal(await again(b.page, b.copy), null, JSON.stringify(log));
  }
  // Plan the repair pressed.
  KeptBoard.forget();
  assert.equal(KeptBoard.read(building.label, "17000001"), null);
});

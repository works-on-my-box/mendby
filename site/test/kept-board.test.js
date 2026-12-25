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
const ITEM = "mendby.board/1";

let KeptBoard;
let Repair;
let partners;
let stored;
before(async () => {
  const out = fileURLToPath(new URL("../../dist/test-site-kept/", import.meta.url));
  ({ partners } = await buildSite({ out }));
  ({ KeptBoard } = await import(pathToFileURL(`${out}public/js/kept-board.js`).href));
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
function open({ apartment = "11E", now = () => today } = {}) {
  const page = new Repair({ partners, licence: async (number) => ({ number, status: "Active", expires: "2099-12-31", register: "sample register" }),
    keys: async (partner) => [publicKey(key[partner.id])], today: now, sources: SOURCES });
  const v = violation({ apartment });
  page.start(building, v);
  KeptBoard.begin(page);
  let booked = null;
  const answer = async (id, value, { step, others = [] } = {}) => {
    const returned = [...others, value];
    const r = await page.takeAnswer(id, "", { step, returned });
    if (r.ok) KeptBoard.answer(page, partners.find((p) => p.id === id), r.booking, returned);
    return r;
  };
  const limit = async (usd) => {
    booked = page.booking ?? booked;
    page.booking = null;
    const r = await page.setOwnerLimit(usd);
    if (booked && page.receipt?.sha256 === booked.receiptSha256) page.booking = booked;
    if (r.ok) KeptBoard.limit(page);
    return r;
  };
  return { page, answer, limit, copy: { building, violation: v, sources: SOURCES }, booked: () => booked };
}
// An offer as the contractor's page returns it, its server's line and signatures with it. at: the visits, as days from today.
async function offer(id, usd, at, { on = today, by = key[id] } = {}) {
  const o = { offerId: `${party[id].offerPrefix}-${createHash("sha256").update(`${usd}${at}${on}`).digest("hex").slice(0, 12).toUpperCase()}`, trade: "plaster_paint", borough: "BROOKLYN", correctBy, usd,
    windows: at.map((d) => `${addDays(today, d)}T${d % 2 ? "09" : "13"}:00`), licence: party[id].licence.number, validUntil: addDays(on, 2), hours: 2, finishDays: 0 };
  return { ok: true, note: "not a field the page takes", line: await formatOfferLine(o), signed: await signStatement(offerStatement(party[id], o, on), by), times: await signStatement(timesStatement(party[id], o, on), by) };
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
  receipt: r.receipt, booking: r.booking, outcome: r.outcome, limit: r.ownerLimit, sources: r.sources, building: r.building.label, violation: r.violation });
const again = (page, copy) => KeptBoard.workedOutAgain(KeptBoard.read(building.label, "17000001"), page, copy);

test("after every limit and every answer the kept board gives the same one: offers in their order, the times asked about a second time, a visit picked anew, a booking off and on the board", async () => {
  for (const apartment of ["11E", ""]) {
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
    await b.limit(330);
    await same("a limit that gives the same receipt keeps the booking");
    assert.ok(b.page.booking);
    await b.limit(100);
    await same("a limit below the price takes it off");
    assert.equal(b.page.booking, null);
    await b.limit(330);
    await same("and the first one back");
    assert.equal(Boolean(b.page.booking), !apartment, "with no door to ask about, the same receipt and its booking are back at once");
  }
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

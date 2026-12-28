// The other offers that fit next to the picked visit (alsoFits in js/repair.js): how much later and cheaper
// each is, and the limit below which the code picks it. What the function says of a limit is tried with the
// solver here, on made deals and on the three sample contractors' own offers.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { solve, verifyReceipt } from "../../accord/index.js";
import { makeOffer } from "../../parties/lib/contractor.js";
import { addDays, dayName } from "../../parties/lib/dates.js";
import { newKey, publicKey } from "../../parties/lib/sign.js";
import { answerWithLine } from "../../parties/lib/tenant.js";
import { buildSite } from "../build.mjs";

const read = (rel) => JSON.parse(readFileSync(new URL(`../../parties/${rel}`, import.meta.url), "utf8"));
const CONTRACTORS = ["larkspur", "tamarack", "thriftwell"];
const party = Object.fromEntries([...CONTRACTORS, "tenant-door"].map((id) => [id, read(`sites/${id}/party.json`)]));
const terms = Object.fromEntries(CONTRACTORS.map((id) => [id, read(`sites/${id}/private/terms.json`)]));
const door = read("sites/tenant-door/private/door.json");
const register = read("sample-register.json").licenses;
const key = Object.fromEntries(await Promise.all(Object.keys(party).map(async (id) => [id, await newKey()])));
const published = Object.fromEntries(Object.entries(key).map(([id, k]) => [id, [publicKey(k)]]));
let alsoFits, alsoFitsWords, Repair, partners;

before(async () => {
  const out = fileURLToPath(new URL("../../dist/test-site-also/", import.meta.url));
  ({ partners } = await buildSite({ out }));
  ({ alsoFits, Repair } = await import(pathToFileURL(`${out}public/js/repair.js`).href));
  ({ alsoFitsWords } = await import(pathToFileURL(`${out}public/js/board-words.js`).href));
});

const DAY = "2026-12-24";
const VALID = { number: "1", status: "Active", expires: null };
// offers: { id: [usd, windows, credential?, finishDays?] }; answers: null with no tenant.
const deal = (offers, { limit = 400, answers = null, by = "2027-01-20" } = {}) => ({ asOf: DAY, parties: [
  { id: "owner", terms: [{ kind: "maxPrice", usd: limit, visibility: "private" }, { kind: "deadline", date: by }, { kind: "credential", label: "License", statuses: ["Active"] }] },
  ...Object.entries(offers).map(([id, [usd, windows, credential = VALID, finishDays]]) => ({ id, terms: [{ kind: "offer", id: `${id}-1`, usd, windows, finishDays, credential }] })),
  ...(answers ? [{ id: "tenant", terms: [{ kind: "access", answers }] }] : [])] });
const at = (d, limit) => {
  const { agreed, decision } = solve({ ...d, parties: d.parties.map((p) => (p.id === "owner" ? { ...p, terms: p.terms.map((t) => (t.kind === "maxPrice" ? { ...t, usd: limit } : t)) } : p)) });
  return agreed ? decision.party : null;
};
const row = (o) => [o.party, o.window, o.usd, o.laterDays, o.lessUsd, o.limitBelow];

test("a later and cheaper offer: the days, the dollars, and the limit below which the code picks it", () => {
  const d = deal({ dear: [245, ["2026-12-28T09:00", "2026-12-28T13:00"]], cheap: [210, ["2026-12-30T09:00", "2026-12-31T09:00"]], expired: [175, ["2026-12-26T09:00"], { ...VALID, status: "Expired" }] });
  assert.equal(solve(d).decision.party, "dear");
  assert.deepEqual(alsoFits(d).map(row), [["cheap", "2026-12-30T09:00", 210, 2, 35, 245]]);
  assert.deepEqual([245, 244.99, 210, 209.99].map((limit) => at(d, limit)), ["dear", "cheap", "cheap", null]);
});

test("only what fits every term is named: not an offer over the limit, after the deadline, with no yes or with no valid license", () => {
  const dear = [245, ["2026-12-28T13:00"]];
  for (const [why, other, over] of [["over the limit", [401, ["2026-12-30T09:00"]]], ["after the deadline", [210, ["2027-01-21T09:00"]]],
    ["no yes", [210, ["2026-12-30T09:00"]], { answers: { "2026-12-28T13:00": "yes", "2026-12-30T09:00": "no" } }], ["license", [210, ["2026-12-30T09:00"], { ...VALID, status: null }]]]) {
    assert.deepEqual(alsoFits(deal({ dear, other }, over)), [], why);
  }
  // Its earliest time with a yes, not its earliest time.
  const answers = { "2026-12-28T13:00": "yes", "2026-12-30T09:00": "no", "2026-12-31T09:00": "yes" };
  assert.deepEqual(alsoFits(deal({ dear, other: [210, ["2026-12-30T09:00", "2026-12-31T09:00"]] }, { answers })).map(row), [["other", "2026-12-31T09:00", 210, 3, 35, 245]]);
  // No visit fits: nothing is named.
  assert.deepEqual(alsoFits(deal({ dear, other: [210, ["2026-12-30T09:00"]] }, { limit: 100 })), []);
});

test("a dearer offer, or one at the same price, comes with no limit: none makes the code pick it; on the same day it is 0 days later", () => {
  const d = deal({ first: [210, ["2026-12-28T09:00"]], dearer: [245.5, ["2026-12-28T13:00"]], same: [210, ["2026-12-29T09:00"]], cheapest: [180, ["2027-01-02T09:00"]] });
  assert.deepEqual(alsoFits(d).map(row), [["dearer", "2026-12-28T13:00", 245.5, 0, -35.5, null], ["same", "2026-12-29T09:00", 210, 1, 0, null], ["cheapest", "2027-01-02T09:00", 180, 5, 30, 210]]);
});

test("work finished on a second visit: the days are counted between the days the work is finished, never below 0", () => {
  // The first visit of the slow offer is a day before the picked one, and its work is finished two days after it.
  const d = deal({ quick: [290, ["2026-12-29T13:00"]], slow: [219, ["2026-12-28T09:00"], VALID, 3], same: [250, ["2026-12-28T13:00"], VALID, 1] });
  assert.equal(solve(d).decision.party, "same");
  assert.deepEqual(alsoFits(d).map(row), [["quick", "2026-12-29T13:00", 290, 0, -40, null], ["slow", "2026-12-28T09:00", 219, 2, 31, 250]]);
});

test("on 2,000 made deals every offer that fits alone is named once, and a limit picks it exactly from its own price to below limitBelow, or never", () => {
  // The same deals every time (mulberry32).
  let seed = 7;
  const random = (n) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % n;
  };
  let named = 0;
  let never = 0;
  for (let i = 0; i < 2000; i += 1) {
    const times = () => Array.from({ length: 3 }, () => `${addDays(DAY, 1 + random(8))}T${["09", "13"][random(2)]}:00`);
    const offers = Object.fromEntries(["a", "b", "c", "d"].slice(0, 2 + random(3)).map((id) => [id, [150 + 25 * random(8), times(), random(5) ? VALID : { ...VALID, status: "Expired" }, random(3) ? 0 : 1 + random(4)]]));
    const finished = (id, window) => addDays(window.slice(0, 10), offers[id][3]);
    const answers = random(3) ? Object.fromEntries(Object.values(offers).flatMap(([, w]) => w).map((w) => [w, random(3) ? "yes" : "no"])) : null;
    const d = deal(offers, { limit: 150 + 25 * random(9), answers, by: addDays(DAY, 4 + random(6)) });
    const picked = solve(d);
    const others = alsoFits(d);
    const alone = (id) => solve({ ...d, parties: d.parties.filter((p) => !offers[p.id] || p.id === id) });
    const fit = picked.agreed ? Object.keys(offers).filter((id) => id !== picked.decision.party && alone(id).agreed) : [];
    assert.deepEqual(others.map((o) => o.party).sort(), fit, JSON.stringify(d));
    const limits = [100, ...new Set(Object.values(offers).flatMap(([usd]) => [usd - 0.01, usd]))];
    for (const o of others) {
      assert.equal(alone(o.party).decision.window, o.window);
      assert.ok(o.laterDays >= 0);
      assert.equal(addDays(finished(picked.decision.party, picked.decision.window), o.laterDays), finished(o.party, o.window));
      for (const limit of limits) assert.equal(at(d, limit) === o.party, o.limitBelow !== null && limit >= o.usd && limit < o.limitBelow, `${JSON.stringify(o)} at ${limit}`);
      named += 1;
      never += o.limitBelow === null ? 1 : 0;
    }
  }
  assert.ok(named > 800 && never > 200 && named - never > 200, `${named} named, ${never} of them with no limit`);
});

test("in words: when, how much later and how much less it costs; or why the code never picks it", () => {
  const picked = "2026-12-28T13:00";
  const say = (o) => alsoFitsWords({ contractor: "Sample Tamarack Repairs", window: "2026-12-31T09:00", usd: 219, laterDays: 5, lessUsd: 71, limitBelow: 290, behind: null, ...o }, picked).replaceAll("\u00a0", " ");
  assert.equal(say({}), "Also fits: Tamarack Repairs, Thu, Dec 31, 9 AM, $219 — 5 days later, $71 less.");
  assert.match(say({ laterDays: 1 }), / — 1 day later, \$71 less\.$/);
  assert.match(say({ laterDays: 0 }), / — the same day, \$71 less\.$/);
  assert.equal(say({ window: "2027-01-02T09:00" }), "Also fits: Tamarack Repairs, Sat, Jan 2, 9 AM, $219 — 5 days later, $71 less.");
  // No cheaper than the picked one: at any limit that takes it, the picked one or another comes first.
  for (const lessUsd of [0, -15.5]) assert.equal(say({ usd: 290 - lessUsd, lessUsd, limitBelow: null }), `Also fits: Tamarack Repairs, Thu, Dec 31, 9 AM, $${290 - lessUsd} — later and no cheaper, so the code never picks it.`);
  assert.match(say({ window: "2026-12-28T15:00", laterDays: 0, lessUsd: 0, limitBelow: null }), / — later and no cheaper, /);
  assert.match(say({ window: picked, laterDays: 0, lessUsd: 0, limitBelow: null }), / — at the same time and no cheaper, /);
  // Its first visit is sooner, and its work is done later, on a second one.
  assert.match(say({ window: "2026-12-28T09:00", finishDays: 6, lessUsd: 0, limitBelow: null }), / — needs a second visit, done later by its offer and no cheaper, /);
  // Cheaper than the picked one, and a third offer that is sooner costs no more.
  assert.equal(say({ usd: 250, lessUsd: 40, limitBelow: null, behind: "Sample Larkspur Repairs" }),
    "Also fits: Tamarack Repairs, Thu, Dec 31, 9 AM, $250 — 5 days later, $40 less. Larkspur Repairs is sooner and costs no more, so the code never picks it.");
});

// A board on this day with the offers of the three sample contractors as their sites give them, and the
// sample tenant's own door.
const today = "2026-12-25";
const DOORS = { larkspur: "doors_locks", tamarack: "doors", thriftwell: "door_repair" };
const board = async (apartment, { job = ["DOOR IN THE KITCHEN", DOORS], limit = 400, licenses = register, own = terms } = {}) => {
  const r = new Repair({ partners, keys: async (p) => published[p.id], today: () => today, sources: [], ownerLimit: limit,
    licence: async (number) => {
      const l = licenses.find((x) => x.license_nbr === number);
      return { number, status: l?.license_status ?? null, expires: l?.lic_expir_dd ?? null, register: "sample register" };
    } });
  const correctBy = addDays(today, 30);
  r.start({ id: "300001", label: "100 SAMPLE STREET, Brooklyn 11201", address: { boroid: "3" }, officialUrl: "https://hpdonline.nyc.gov/hpdonline/building/300001" },
    { id: "17000001", class: "B", apartment, status: "NOV SENT OUT", text: `REPAIR THE ${job[0]}`, correctBy, work: { type: "general_repair", label: "General repair" }, plan: { offered: true } });
  for (const id of CONTRACTORS) {
    const offer = await makeOffer({ trade: job[1][id], borough: "BROOKLYN", correctBy, order: r.order }, party[id], own[id], today, key[id]);
    assert.equal((await r.takeAnswer(id, offer.line, { returned: [offer] })).ok, true, id);
  }
  return r;
};
const askDoor = async (r) => {
  const windows = r.doorWindows;
  const answer = await answerWithLine({ windows, offered: r.offeredTimes(windows) }, party["tenant-door"], door, published, today, key["tenant-door"]);
  return r.takeAnswer("tenant-door", answer.line, { returned: [answer] });
};

test("three sample contractors in one run: the cheapest is refused for its license, Larkspur is picked, and Tamarack, later and cheaper, fits too", async () => {
  for (const apartment of ["11E", ""]) {
    const r = await board(apartment);
    if (apartment) {
      assert.deepEqual(r.alsoFits(), [], "nothing before a visit is picked");
      assert.equal((await askDoor(r)).agreed, true);
    }
    const { receipt, sha256 } = r.receipt;
    assert.equal(receipt.decision.party, "larkspur", apartment);
    assert.match(r.offerVerdicts().verdicts[2].verdict, /^not usable: .* has status "Expired"/);
    const [other, ...more] = r.alsoFits();
    assert.deepEqual([more, other.party, other.contractor, other.hours], [[], "tamarack", "Sample Tamarack Repairs", 1]);
    const usd = Object.fromEntries([...r.offers.values()].map((o) => [o.partner, o.usd]));
    assert.ok(usd.thriftwell < usd.tamarack && usd.tamarack < usd.larkspur);
    assert.deepEqual([other.usd, other.lessUsd, other.limitBelow], [usd.tamarack, usd.larkspur - usd.tamarack, usd.larkspur]);
    assert.ok(other.laterDays > 0);
    assert.equal(addDays(receipt.decision.window.slice(0, 10), other.laterDays), other.window.slice(0, 10));
    assert.ok(["Mon", "Wed", "Thu", "Fri", "Sat"].includes(dayName(other.window.slice(0, 10))));
    // A limit below the picked price makes the code pick it at once, on the answers the board has.
    await r.setOwnerLimit(other.limitBelow - 1);
    assert.equal(r.step, 3);
    const { decision } = r.receipt.receipt;
    assert.deepEqual([decision.party, decision.window, decision.usd], ["tamarack", other.window, other.usd]);
    assert.deepEqual(r.alsoFits(), [], "Larkspur is over this limit, and Thriftwell's license has expired");
    const check = await verifyReceipt(r.receipt.text, r.receipt.sha256);
    assert.deepEqual([check.hashMatches, check.choiceFollows], [true, true]);
    // Back at the first limit: the first visit, and on the same answers the same receipt.
    await r.setOwnerLimit(400);
    assert.equal(r.receipt.sha256, sha256);
  }
});

// The tenant's page's signed answers with these days shut, and for visits of up to so many hours.
const answerBut = async (r, shut, longest = 4) => {
  const windows = r.doorWindows;
  const hours = {};
  for (const window of windows) (hours[dayName(window.slice(0, 10))] ??= []).push(window.slice(11));
  const answer = await answerWithLine({ windows, offered: r.offeredTimes(windows) }, party["tenant-door"], { hours, away: shut, longestVisitHours: longest }, published, today, key["tenant-door"]);
  await r.takeAnswer("tenant-door", answer.line, { returned: [answer] });
  return windows;
};

test("what a tenant's note has changed: the visit of a yes to every time next to the picked one, and nothing when they are the same", async () => {
  const daysOf = (r, id) => r.offers.get(id).windows.map((window) => window.slice(0, 10));
  const pair = (moved) => moved && [moved.was.party, moved.was.window, moved.picked.party, moved.picked.window, moved.no, moved.first];
  const open = await board("11E");
  assert.equal(open.movedBy(open.doorWindows), null, "nothing before a visit is picked");
  const windows = await answerBut(open, []);
  assert.equal(open.movedBy(windows), null, "a yes to every time");
  const { decision } = open.receipt.receipt;
  assert.equal(decision.party, "larkspur");

  const moved = await board("11E");
  assert.deepEqual(await answerBut(moved, daysOf(moved, "larkspur")), windows);
  const { decision: now } = moved.receipt.receipt;
  assert.equal(now.party, "tamarack");
  assert.deepEqual(pair(moved.movedBy(windows)), ["larkspur", decision.window, "tamarack", now.window, true, false], "Thriftwell, whose license has expired, offers an earlier time");
  assert.deepEqual([moved.movedBy(windows).was, moved.movedBy(windows).picked].map(({ contractor, usd }) => [contractor, usd]), [["Sample Larkspur Repairs", moved.offers.get("larkspur").usd], ["Sample Tamarack Repairs", now.usd]]);
  moved.offers.delete("thriftwell");
  assert.equal(moved.movedBy(windows).first, true, "with no such offer it is the earliest of all");
  // The answers to these times were the page's sample hours, and a note has answered others.
  assert.equal(moved.movedBy([]), null);
  assert.equal(moved.movedBy(windows.filter((window) => window !== decision.window && !daysOf(moved, "larkspur").includes(window.slice(0, 10)))), null);
  // The picture is the same with the receipt of this board on another day.
  moved.today = () => addDays(today, 1);
  assert.equal(moved.movedBy(windows).was.window, decision.window);

  const short = await board("11E");
  await answerBut(short, [], 1);
  assert.equal(short.receipt.receipt.decision.party, "tamarack", "Larkspur's visit takes two hours");
  assert.deepEqual(pair(short.movedBy(windows)).slice(0, 5), ["larkspur", decision.window, "tamarack", short.receipt.receipt.decision.window, false], "yes to that time, but not for that long");

  const own = await board("11E");
  const [first] = own.offers.get("larkspur").windows;
  await answerBut(own, [first.slice(0, 10)]);
  assert.deepEqual([own.receipt.receipt.decision.party, own.movedBy(windows).was.window], ["larkspur", first], "another time of the same contractor");
  await own.take(own.alsoFits()[0].offer);
  assert.equal(own.movedBy(windows), null, "the owner's choice, and not the note's");
  await own.backToEarliest();
  assert.equal(own.movedBy(windows).was.window, first);
  await own.setOwnerLimit(own.offers.get("tamarack").usd);
  assert.deepEqual([own.receipt.receipt.decision.party, own.movedBy(windows)], ["tamarack", null], "by the new limit it would have been this one in any case");

  const never = await board("11E");
  await answerBut(never, windows.map((window) => window.slice(0, 10)));
  assert.equal(never.movedBy(windows), null, "no visit is picked");
});

test("the other offers are those of the receipt's own day, also when the board stays open past it", async () => {
  const r = await board("");
  const [other] = r.alsoFits();
  r.today = () => addDays(today, 4); // the picked day itself, and past the last day of the offers
  assert.deepEqual(r.alsoFits(), [other]);
});

test("whether the limit it names picks it at once, or only after the tenant's page is asked again, is what then happens", async () => {
  // With every license valid, and Thriftwell free only from the ninth day on, more times are offered than the six
  // earliest that the tenant is asked about: a limit that takes an offer off lets a time in that nobody asked about.
  const more = { licenses: register.map((l) => ({ ...l, license_status: "Active", lic_expir_dd: "2028-01-01" })),
    own: { ...terms, thriftwell: { ...terms.thriftwell, calendar: { ...terms.thriftwell.calendar, leadDays: 8 } } } };
  const seen = new Set();
  const lower = async (make, wanted) => {
    for (const { party: id, usd, limitBelow } of (await make()).alsoFits()) {
      const r = await make();
      const other = r.alsoFits().find((o) => o.party === id);
      if (limitBelow === null) {
        assert.equal(other.atOnce, false, "no limit, nothing at once");
        continue;
      }
      await r.setOwnerLimit(Math.max(usd, limitBelow - 1));
      seen.add(other.atOnce);
      assert.equal(other.atOnce, r.step === 3 && r.receipt.receipt.decision.party === id, `${wanted}: ${id}, step ${r.step}`);
      if (other.atOnce) continue;
      assert.equal(r.step, 2, wanted);
      if (r.today() !== today) continue; // the tenant's page answers for offers of today only
      assert.equal((await askDoor(r)).agreed, true);
      assert.equal(r.receipt.receipt.decision.party, id, `${wanted}: ${id} after step 2`);
    }
  };
  const asked = (options, day = today) => async () => {
    const r = await board("11E", options);
    assert.equal((await askDoor(r)).agreed, true);
    r.today = () => day;
    return r;
  };
  await lower(asked({}), "the samples");
  await lower(() => board(""), "the whole building");
  await lower(() => board("", more), "the whole building, more times");
  await lower(asked(more), "more times than one request asks about");
  assert.deepEqual([...seen].sort(), [false, true]);
  seen.clear();
  // Past midnight the tenant's signed answer of yesterday no longer goes onto a new receipt.
  await lower(asked({}, addDays(today, 1)), "the day after");
  assert.deepEqual([...seen], [false]);
});

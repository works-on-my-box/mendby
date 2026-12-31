// The solver, the receipt and the signatures at thirteen edges, by the numbers of the points in issue 1 of the
// open repository. A test passes when the code does what its title says; the line under it has the values. What
// the pages show of them is in site/test/edges.test.js. Point 6, the private limit, is in receipt.test.js.
import assert from "node:assert/strict";
import { test } from "node:test";
import { newKey, publicKey, signStatement } from "../../parties/lib/sign.js";
import { checkSignatures, issueReceipt, solve, verifyReceipt } from "../index.js";
import { LICENCE } from "./deals.js";

const ASOF = "2026-12-08"; // a Tuesday
const credential = (over = {}) => ({ number: "SAMPLE-1001", status: "Active", expires: "2027-03-31", ...over });
const offer = (id, usd, windows, over = {}) => ({ kind: "offer", id, usd, windows, credential: credential(), ...over });
const owner = (...terms) => ({ id: "owner", role: "owner", terms: [{ kind: "credential", label: LICENCE, statuses: ["Active"] }, ...terms] });
const provider = (id, ...terms) => ({ id, role: "contractor", terms });
const door = (answers, over = {}) => ({ id: "tenant", role: "tenant", terms: [{ kind: "access", answers, ...over }] });
const deal = (...parties) => ({ asOf: ASOF, subject: { order: "A" }, parties });
const picked = ({ decision }) => decision && `${decision.offer} ${decision.window} $${decision.usd}`;

test("1 holds: an offer signed for order A, on a receipt whose subject has order B, is \"bad\", \"about\"", async (t) => {
  const key = await newKey();
  const terms = [{ kind: "offer", id: "a-1", usd: 260, windows: ["2026-12-10T09:00"], hours: 2 }];
  const statement = { format: "accord-signed/1", party: "contractor-a", day: ASOF, validUntil: "2026-12-10", terms, licence: "SAMPLE-1001", about: { order: "A" } };
  const signed = await signStatement(statement, key);
  const at = async (order) => {
    const { receipt } = await issueReceipt({ asOf: ASOF, subject: { order }, parties: [owner(),
      { ...provider("contractor-a", { ...terms[0], credential: credential() }), signed }] });
    return (await checkSignatures(receipt, async () => [publicKey(key)])).find((s) => s.party === "contractor-a");
  };
  const [own, other] = [await at("A"), await at("B")];
  t.diagnostic(`order A: ${own.state}; order B: ${other.state}, ${other.why}`);
  assert.equal(own.state, "signed");
  assert.deepEqual([other.state, other.why], ["bad", "about"]);
});

test("2 holds: a credential that expires after the slot and before the finish day is refused", (t) => {
  const at = (expires, finishDays) => solve(deal(owner(), provider("a", offer("a-1", 260, ["2026-12-10T09:00"], { finishDays, credential: credential({ expires }) }))));
  const refused = at("2026-12-11", 2); // slot on the 10th, finished on the 12th
  t.diagnostic(`expires 12-11, slot 12-10, finished 12-12: agreed ${refused.agreed}; ${refused.facts[0].text}`);
  assert.equal(refused.agreed, false);
  assert.equal(refused.facts[0].reason, "expires");
  assert.equal(at("2026-12-12", 2).agreed, true, "to the finish day itself");
  assert.equal(at("2026-12-11", 0).agreed, true, "finished in the slot");
  assert.equal(at("2026-12-09", 0).agreed, false, "before the slot day");
});

test("3 holds: a party id used twice and an offer id used twice both throw", (t) => {
  const messages = [
    [provider("a", offer("a-1", 260, [])), provider("a", offer("a-2", 260, []))],
    [provider("a", offer("a-1", 260, [])), provider("b", offer("a-1", 210, []))],
    [provider("a", offer("a-1", 260, []), offer("a-1", 210, []))],
  ].map((parties) => {
    try { solve(deal(...parties)); } catch (error) { return `${error.name}: ${error.message}`; }
    return "no error";
  });
  for (const message of messages) t.diagnostic(message);
  assert.match(messages[0], /^TypeError: deal\.parties\[1\]\.id: "a" is used twice$/);
  assert.match(messages[1], /^TypeError: deal\.parties\[1\]\.terms\[0\]\.id: offer "a-1" is used twice$/);
  assert.match(messages[2], /^TypeError: deal\.parties\[0\]\.terms\[1\]\.id: offer "a-1" is used twice$/);
});

test("4 holds: with maxHours on the access answer, an offer that does not say its hours has no yes", (t) => {
  const at = (hours, limits) => solve(deal(owner(), provider("a", offer("a-1", 260, ["2026-12-10T09:00"], hours === undefined ? {} : { hours })),
    door({ "2026-12-10T09:00": "yes" }, limits)));
  const unknown = at(undefined, { maxHours: 4 });
  t.diagnostic(`hours not said, maxHours 4: agreed ${unknown.agreed}; ${unknown.facts[0].text}`);
  assert.equal(unknown.agreed, false);
  assert.equal(unknown.facts[0].reason, "too-long");
  assert.deepEqual([at(4, { maxHours: 4 }).agreed, at(5, { maxHours: 4 }).agreed], [true, false]);
  assert.equal(at(undefined, {}).agreed, true, "with no maxHours the yes is for a visit of any length");
});

const orders = (list) => (list.length < 2 ? [list] : list.flatMap((x, i) => orders(list.toSpliced(i, 1)).map((rest) => [x, ...rest])));

test("5 holds for the visit: past slots are no candidates, slots count once, and no order of the input gives another visit", async (t) => {
  assert.equal(solve(deal(owner(), provider("a", offer("a-1", 260, ["2026-12-07T09:00"])))).facts.at(-1).reason, "no-slots");
  const slots = ["2026-12-07T09:00", "2026-12-10T13:00", "2026-12-10T09:00", "2026-12-10T09:00"];
  const parties = (windows, terms) => [{ ...owner(), terms }, provider("a", offer("a-2", 260, windows), offer("a-1", 260, windows)), provider("b", offer("b-1", 260, windows)),
    door(Object.fromEntries(windows.map((w) => [w, "yes"])))];
  const own = [...owner({ kind: "maxPrice", usd: 300 }, { kind: "deadline", date: "2026-12-12" }).terms];
  const seen = new Set();
  const hashes = new Set();
  let runs = 0;
  for (const windows of orders(slots)) {
    for (const terms of orders(own)) {
      for (const list of orders(parties(windows, terms))) {
        runs += 1;
        seen.add(picked(solve(deal(...list))));
        if (runs % 100 === 1) hashes.add((await issueReceipt(deal(...list))).sha256);
      }
    }
  }
  t.diagnostic(`${runs} orders of slots, terms and parties: ${[...seen].join(" | ")}; receipts with ${hashes.size} hash`);
  assert.deepEqual([...seen], ["a-1 2026-12-10T09:00 $260"]);
  assert.equal(hashes.size, 1);
});

test("5, what is not said there: with two deadlines the list of them in solve() follows the input; on a receipt it does not", async (t) => {
  const two = [{ id: "p", terms: [{ kind: "deadline", date: "2026-12-12" }] }, { id: "q", terms: [{ kind: "deadline", date: "2026-12-11" }] }];
  const at = (list) => deal(provider("a", offer("a-1", 260, ["2026-12-10T09:00"])), ...list);
  const [one, other] = [two, two.toReversed()].map((list) => solve(at(list)).decision.deadlines.map((d) => d.party).join());
  t.diagnostic(`solve(): ${one} | ${other}`);
  assert.deepEqual([one, other], ["p,q", "q,p"]);
  assert.equal((await issueReceipt(at(two))).sha256, (await issueReceipt(at(two.toReversed()))).sha256);
});

test("7 holds, as documented: a statement signed today with an earlier day in it verifies as \"signed\"", async (t) => {
  const key = await newKey(); // made now: nothing was signed with it on the day in the statement
  const terms = [{ kind: "access", answers: { "2026-12-10T09:00": "yes" } }];
  const signed = await signStatement({ format: "accord-signed/1", party: "tenant", day: ASOF, terms }, key);
  const { receipt } = await issueReceipt(deal(owner(), provider("a", offer("a-1", 260, ["2026-12-10T09:00"])), { id: "tenant", role: "tenant", terms, signed }));
  const said = (await checkSignatures(receipt, async (id) => (id === "tenant" ? [publicKey(key)] : null))).find((s) => s.party === "tenant");
  t.diagnostic(`the key is of ${new Date().toISOString().slice(0, 10)}, the statement says ${said.day}: ${said.state}`);
  assert.equal(said.state, "signed");
});

test("8 holds, as documented: a dearer offer whose work is finished a day earlier is picked", (t) => {
  const result = solve(deal(owner(), provider("cheap", offer("c-1", 100, ["2026-12-11T09:00"])), provider("dear", offer("d-1", 900, ["2026-12-10T13:00"]))));
  t.diagnostic(`$100 on 12-11 against $900 on 12-10: ${picked(result)}`);
  assert.equal(result.decision.offer, "d-1");
});

const SECOND = deal(owner({ kind: "deadline", date: "2026-12-14" }), provider("a", offer("a-1", 260, ["2026-12-10T09:00"], { hours: 3, finishDays: 2 })),
  door({ "2026-12-10T09:00": "yes" }, { maxHours: 4 }));

test("9 holds: with finishDays the tenant's yes to the first slot is enough, and the receipt has no word on the finish day", async (t) => {
  const { receipt, text } = await issueReceipt(SECOND);
  t.diagnostic(`decision: ${JSON.stringify(receipt.decision)}`);
  assert.equal(receipt.decision.window, "2026-12-10T09:00");
  assert.deepEqual(Object.keys(receipt.decision).sort(), ["deadlines", "offer", "party", "usd", "window"], "no finish day and nothing on who agreed to it");
  assert.equal(text.includes("2026-12-12"), false, "the finish day is nowhere on the receipt");
  assert.equal(receipt.parties.find((p) => p.id === "a").terms[0].finishDays, 2, "it can be worked out from the offer");
});

test("9 goes further: a tenant's \"no\" to every slot of the finish day changes nothing, and a whole day is no answer", (t) => {
  const shut = structuredClone(SECOND);
  for (const hour of ["09:00", "13:00"]) shut.parties.at(-1).terms[0].answers[`2026-12-12T${hour}`] = "no";
  const result = solve(shut);
  t.diagnostic(`"no" to 12-12T09:00 and 12-12T13:00, finished on 12-12: agreed ${result.agreed}, ${picked(result)}`);
  assert.equal(result.agreed, true);
  shut.parties.at(-1).terms[0].answers["2026-12-12"] = "no";
  assert.throws(() => solve(shut), /"2026-12-12" is not YYYY-MM-DDTHH:MM/);
});

test("10 holds: a slot earlier on the day of the request is still a candidate and wins; the deal has no place for the hour", (t) => {
  const today = (asOf) => ({ ...deal(owner(), provider("a", offer("a-1", 260, [`${ASOF}T09:00`, "2026-12-09T09:00"]))), asOf });
  const result = solve(today(ASOF)); // whoever asks at 15:00 can only write the day
  t.diagnostic(`asOf ${ASOF}: ${picked(result)}`);
  assert.equal(result.decision.window, `${ASOF}T09:00`);
  assert.throws(() => solve(today(`${ASOF}T15:00`)), /deal\.asOf: expected a date YYYY-MM-DD/);
});

test("11, first half, holds: verifyReceipt gives choiceFollows true next to hashMatches false", async (t) => {
  const { receipt } = await issueReceipt(deal(owner(), provider("a", offer("a-1", 260, ["2026-12-10T09:00"]))));
  const r = await verifyReceipt(receipt, "0".repeat(64));
  t.diagnostic(`another hash: hashMatches ${r.hashMatches}, choiceFollows ${r.choiceFollows}`);
  assert.deepEqual([r.hashMatches, r.choiceFollows], [false, true]);
});

test("12: a price of $10.001 is taken, and the raise that is named is in whole cents and enough, at a gap below a cent too", (t) => {
  const at = (limit, usd) => solve(deal(owner({ kind: "maxPrice", usd: limit }), provider("a", offer("a-1", usd, ["2026-12-10T09:00"]))));
  assert.equal(at(10.001, 10.001).decision.usd, 10.001);
  const rows = [[10, 10.001], [10, 10.004], [10, 10.014], [10, 10.016], [10.007, 10.01]].map(([limit, usd]) => {
    const [gap] = at(limit, usd).gaps;
    return { limit, usd, text: gap.text, then: at(limit + gap.raiseUsd, usd).agreed };
  });
  for (const { limit, usd, text, then } of rows) t.diagnostic(`limit $${limit}, offer $${usd}: "${text}" Agreed after it: ${then}`);
  assert.deepEqual(rows.map(({ text, then }) => [text, then]), [["Raise the limit by $0.01.", true], ["Raise the limit by $0.01.", true], ["Raise the limit by $0.02.", true], ["Raise the limit by $0.02.", true], ["Raise the limit by $0.01.", true]]);
});

test("12, in whole cents it does not happen: the raise is enough at every pair of prices of a sample", (t) => {
  let pairs = 0;
  let wrong = 0;
  for (let limit = 1; limit < 40_000; limit += 397) {
    for (let more = 1; more < 40_000; more += 211) {
      const usd = (limit + more) / 100;
      const at = (max) => solve(deal(owner({ kind: "maxPrice", usd: max }), provider("a", offer("a-1", usd, ["2026-12-10T09:00"]))));
      const [gap] = at(limit / 100).gaps;
      pairs += 1;
      if (gap.raiseUsd !== more / 100 || !at(Math.round(limit + gap.raiseUsd * 100) / 100).agreed) wrong += 1;
    }
  }
  t.diagnostic(`${pairs} pairs, wrong ${wrong}`);
  assert.equal(wrong, 0);
});

test("13 holds, as documented: a deadline that has passed cuts nothing off, the earliest finish wins, and the decision has overdueDays", async (t) => {
  const at = (date) => solve(deal(owner({ kind: "deadline", date }), provider("a", offer("a-1", 260, ["2027-03-02T09:00"]))));
  const [past, sameDay] = [at("2026-12-07"), at(ASOF)];
  t.diagnostic(`deadline a day before asOf, the only slot 84 days after it: ${picked(past)}, ${JSON.stringify(past.decision.deadlines)}`);
  t.diagnostic(`deadline on asOf, the same slot: agreed ${sameDay.agreed}, ${sameDay.gaps[0].text}`);
  assert.deepEqual(past.decision.deadlines, [{ party: "owner", date: "2026-12-07", overdueDays: 1 }]);
  assert.equal(sameDay.agreed, false);
});

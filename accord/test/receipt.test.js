import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalJson, sha256Hex } from "../canonical.js";
import { issueReceipt, verifyReceipt } from "../receipt.js";
import { repairDeal, term } from "./deals.js";

// The hash of the sample receipt. The browser check must print the same value.
const SAMPLE_RECEIPT_SHA256 = "24d480f8e2e295895d47098b087d0bb43d2e185b9bbf17106527bf8d80b7dee2";

test("canonical JSON: sorted keys, no whitespace, arrays in order", () => {
  assert.equal(canonicalJson({ b: [3, 1, { d: 1, c: "é" }], a: null, "": true }), '{"":true,"a":null,"b":[3,1,{"c":"é","d":1}]}');
  assert.equal(canonicalJson(260.5), "260.5");
});

test("canonical JSON refuses values JSON cannot carry", () => {
  assert.throws(() => canonicalJson({ a: undefined }), /\$\.a: a undefined has no JSON form/);
  assert.throws(() => canonicalJson([1, NaN]), /\$\[1\]: NaN has no JSON form/);
});

test("SHA-256 of a known text", async () => {
  assert.equal(await sha256Hex("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("receipt of the sample deal: stable hash, decision, sources and subject on it", async () => {
  const { receipt, text, sha256 } = await issueReceipt(repairDeal());
  assert.equal(sha256, SAMPLE_RECEIPT_SHA256);
  assert.equal(text, canonicalJson(receipt));
  assert.equal(receipt.format, "accord-receipt/1");
  assert.equal(receipt.solver, "accord-solver/1.1.0");
  assert.equal(receipt.asOf, "2026-12-01");
  assert.equal(receipt.subject.certifyBy, "2026-12-23");
  assert.equal(receipt.sources[0].copyTaken, "2026-11-30");
  assert.equal(receipt.decision.window, "2026-12-08T13:00");
});

test("the owner's private limit is not on the receipt", async () => {
  const { receipt, text } = await issueReceipt(repairDeal());
  const owner = receipt.parties.find((p) => p.id === "owner");
  assert.deepEqual(owner.terms.find((t) => t.kind === "maxPrice"), { kind: "maxPrice", visibility: "private" });
  assert.doesNotMatch(text, /300/);
});

test("the same deal in another order gives the same receipt", async () => {
  const shuffled = repairDeal();
  shuffled.parties.reverse();
  for (const p of shuffled.parties) p.terms.reverse();
  shuffled.parties.find((p) => p.id === "contractor-a").terms[0].windows.reverse();
  assert.equal((await issueReceipt(shuffled)).sha256, (await issueReceipt(repairDeal())).sha256);
});

test("deadlines of more than one party, and two of one party: in any order of the deal the receipt is the same, and its choice follows", async () => {
  const orders = (list) => (list.length < 2 ? [list] : list.flatMap((x, i) => orders([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [x, ...rest])));
  const deal = repairDeal();
  // The city's date has passed already, so it sets no cut-off; the tenant has a date too.
  deal.parties = deal.parties.filter((p) => p.id !== "contractor-b");
  deal.parties.push({ id: "city", role: "city", terms: [{ kind: "deadline", date: "2026-11-20" }] });
  term(deal, "owner", "deadline").date = "2026-12-20";
  deal.parties.find((p) => p.id === "owner").terms.push({ kind: "deadline", date: "2026-12-09" });
  deal.parties.find((p) => p.id === "tenant-2b").terms.push({ kind: "deadline", date: "2026-12-10" });
  const seen = new Set();
  for (const parties of orders(deal.parties)) {
    for (const turned of [false, true]) {
      const { receipt, text, sha256 } = await issueReceipt({ ...deal, parties: parties.map((p) => ({ ...p, terms: turned ? [...p.terms].reverse() : p.terms })) });
      seen.add(text);
      const check = await verifyReceipt(text, sha256);
      assert.deepEqual([check.hashMatches, check.choiceFollows, check.reason], [true, true, undefined], parties.map((p) => p.id).join(", "));
      assert.deepEqual(receipt.decision.deadlines, [{ party: "city", date: "2026-11-20", overdueDays: 11 }, { party: "owner", date: "2026-12-09", spareDays: 1 },
        { party: "owner", date: "2026-12-20", spareDays: 12 }, { party: "tenant-2b", date: "2026-12-10", spareDays: 2 }]);
    }
  }
  assert.equal(seen.size, 1);
});

test("a deal that is not well formed is refused in the words of the deal as it was given", async () => {
  const deal = repairDeal();
  deal.parties[2].terms = "none";
  await assert.rejects(issueReceipt(deal), /^TypeError: deal\.parties\[2\]\.terms: expected a list$/);
});

test("check: hash recomputed, choice follows from the receipt's own data", async () => {
  const { receipt, text, sha256 } = await issueReceipt(repairDeal());
  for (const input of [receipt, text]) {
    const check = await verifyReceipt(input, sha256);
    assert.equal(check.hashMatches, true);
    assert.equal(check.sameSolver, true);
    assert.equal(check.choiceFollows, true);
    assert.deepEqual(check.assumed, [{ party: "owner", kind: "maxPrice", usd: 260 }]);
  }
});

test("check: the private limit can decide between an earlier and a cheaper offer", async () => {
  const deal = repairDeal();
  term(deal, "contractor-b", "offer").credential = { number: "SAMPLE-2002", status: "Active", expires: "2027-06-30" };
  term(deal, "tenant-2b", "access").answers["2026-12-03T09:00"] = "no";
  term(deal, "tenant-2b", "access").answers["2026-12-04T09:00"] = "yes";
  // Limit 300: contractor A on Dec 4 at $260 comes before contractor B on Dec 5 at $210.
  const high = await issueReceipt(deal);
  assert.equal(high.receipt.decision.offer, "a-1");
  assert.equal((await verifyReceipt(high.receipt, high.sha256)).choiceFollows, true);
  // Limit 250: A is out, B is picked; the check holds without knowing the limit.
  term(deal, "owner", "maxPrice").usd = 250;
  const low = await issueReceipt(deal);
  assert.equal(low.receipt.decision.offer, "b-1");
  assert.equal((await verifyReceipt(low.receipt, low.sha256)).choiceFollows, true);
});

test("check: a changed receipt fails — hash and choice", async () => {
  const { receipt, sha256 } = await issueReceipt(repairDeal());

  const otherSlot = structuredClone(receipt);
  otherSlot.decision.window = "2026-12-04T09:00";
  const a = await verifyReceipt(otherSlot, sha256);
  assert.equal(a.hashMatches, false);
  assert.equal(a.choiceFollows, false);
  assert.equal(a.recomputed.window, "2026-12-08T13:00");

  const cheaper = structuredClone(receipt);
  cheaper.parties.find((p) => p.id === "contractor-a").terms[0].usd = 199;
  const b = await verifyReceipt(cheaper, sha256);
  assert.equal(b.hashMatches, false);
  assert.equal(b.choiceFollows, false);

  const tenantSaidNo = structuredClone(receipt);
  tenantSaidNo.parties.find((p) => p.id === "tenant-2b").terms[0].answers["2026-12-08T13:00"] = "no";
  const c = await verifyReceipt(tenantSaidNo, sha256);
  assert.equal(c.choiceFollows, false);
  assert.match(c.reason, /no agreement/);

  const noDecision = structuredClone(receipt);
  delete noDecision.decision;
  const e = await verifyReceipt(noDecision, sha256);
  assert.equal(e.choiceFollows, false);
  assert.ok(e.reason);

  const newer = { ...structuredClone(receipt), solver: "accord-solver/9.0.0" };
  const d = await verifyReceipt(newer, sha256);
  assert.equal(d.sameSolver, false);
  assert.equal(d.choiceFollows, false);
});

test("how long a slot takes, when its work is finished and the longest slot a yes is for: on the receipt as given, and the check works with them", async () => {
  const deal = repairDeal();
  Object.assign(term(deal, "contractor-a", "offer"), { hours: 2, finishDays: 1 });
  Object.assign(term(deal, "contractor-b", "offer"), { hours: 5 });
  term(deal, "tenant-2b", "access").maxHours = 3;
  const { receipt, sha256 } = await issueReceipt(deal);
  assert.deepEqual(receipt.decision, { party: "contractor-a", offer: "a-1", window: "2026-12-08T13:00", usd: 260, deadlines: [{ party: "owner", date: "2026-12-09", spareDays: 0 }] });
  const of = (r, id) => r.parties.find((p) => p.id === id).terms[0];
  assert.deepEqual([of(receipt, "contractor-a").hours, of(receipt, "contractor-a").finishDays, of(receipt, "contractor-b").finishDays, of(receipt, "tenant-2b").maxHours], [2, 1, undefined, 3]);
  assert.equal((await verifyReceipt(receipt, sha256)).choiceFollows, true);
  // Any of the three changed so that the visit would not work: the visit does not follow any more.
  for (const change of [(r) => { of(r, "contractor-a").hours = 4; }, (r) => { of(r, "contractor-a").finishDays = 2; }, (r) => { of(r, "tenant-2b").maxHours = 1; }, (r) => { delete of(r, "contractor-a").hours; }]) {
    const changed = structuredClone(receipt);
    change(changed);
    const check = await verifyReceipt(changed, sha256);
    assert.deepEqual([check.hashMatches, check.choiceFollows], [false, false], String(change));
    assert.match(check.reason, /no agreement/);
  }
});

test("a receipt made by the solver before this one is not worked out again: the check says whose it is", async () => {
  const { receipt, sha256 } = await issueReceipt(repairDeal());
  const check = await verifyReceipt({ ...receipt, solver: "accord-solver/1.0.0" }, sha256);
  assert.deepEqual([check.sameSolver, check.choiceFollows], [false, false]);
  assert.equal(check.reason, "Made by accord-solver/1.0.0; this check runs accord-solver/1.1.0.");
});

test("no agreement, no receipt", async () => {
  const deal = repairDeal();
  term(deal, "owner", "maxPrice").usd = 100;
  await assert.rejects(issueReceipt(deal), /No agreement/);
});

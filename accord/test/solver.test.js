import { test } from "node:test";
import assert from "node:assert/strict";
import { solve } from "../solver.js";
import { LICENCE, repairDeal, party, term } from "./deals.js";

const tenant = (deal) => term(deal, "tenant-2b", "access").answers;
const offer = (deal, id) => term(deal, id, "offer");

test("deadline ahead: the earliest slot everyone accepts, on or before the deadline", () => {
  const result = solve(repairDeal());
  assert.equal(result.agreed, true);
  assert.deepEqual(result.decision, {
    party: "contractor-a", offer: "a-1", window: "2026-12-08T13:00", usd: 260,
    deadlines: [{ party: "owner", date: "2026-12-09", spareDays: 1 }],
  });
  // The cheaper, earlier contractor is set aside by its licence, and the page can say why.
  const fact = result.facts.find((f) => f.offer === "b-1");
  assert.equal(fact.reason, "status");
  assert.match(fact.text, /SAMPLE-2002 has status "Expired" \(expires 2026-11-15\)/);
});

test("deadline on the request day itself is still in time", () => {
  const deal = repairDeal();
  deal.asOf = "2026-12-08";
  term(deal, "owner", "deadline").date = "2026-12-08";
  const result = solve(deal);
  assert.equal(result.decision.window, "2026-12-08T13:00");
  assert.deepEqual(result.decision.deadlines, [{ party: "owner", date: "2026-12-08", spareDays: 0 }]);
});

test("overdue: no cut-off, the earliest accepted slot, overdue N days", () => {
  const deal = repairDeal();
  term(deal, "owner", "deadline").date = "2026-11-11";
  offer(deal, "contractor-a").windows.push("2026-12-15T10:00");
  tenant(deal)["2026-12-15T10:00"] = "yes";
  const result = solve(deal);
  assert.equal(result.agreed, true);
  assert.equal(result.decision.window, "2026-12-08T13:00");
  assert.deepEqual(result.decision.deadlines, [{ party: "owner", date: "2026-11-11", overdueDays: 20 }]);
});

test("overdue and nothing works: the deadline is never named as the gap", () => {
  const deal = repairDeal();
  term(deal, "owner", "deadline").date = "2026-11-11";
  term(deal, "owner", "maxPrice").usd = 200;
  const result = solve(deal);
  assert.equal(result.agreed, false);
  assert.deepEqual(result.gaps.map((g) => [g.kind, g.raiseUsd]), [["maxPrice", 60]]);
});

test("licence expires between the request day and the visit: earlier slot still works", () => {
  const deal = repairDeal();
  offer(deal, "contractor-a").credential.expires = "2026-12-06";
  tenant(deal)["2026-12-04T09:00"] = "yes";
  const result = solve(deal);
  assert.equal(result.decision.window, "2026-12-04T09:00");
  const fact = result.facts.find((f) => f.offer === "a-1");
  assert.equal(fact.reason, "expires");
  assert.deepEqual(fact.windows, ["2026-12-08T13:00"]);
});

test("licence expires between the request day and the visit: refusal is a dated fact, not a concession", () => {
  const deal = repairDeal();
  offer(deal, "contractor-a").credential.expires = "2026-12-06";
  const result = solve(deal);
  assert.equal(result.agreed, false);
  assert.deepEqual(result.gaps, []);
  const fact = result.facts.find((f) => f.offer === "a-1");
  assert.equal(fact.text, `${term(deal, "owner", "credential").label} SAMPLE-1001 expires 2026-12-06, before 2026-12-08T13:00.`);
});

test("status Suspended with a future expiry date: not valid on any day", () => {
  const deal = repairDeal();
  Object.assign(offer(deal, "contractor-a").credential, { status: "Suspended", expires: "2027-02-28" });
  const result = solve(deal);
  assert.equal(result.agreed, false);
  assert.deepEqual(result.gaps, []);
  const fact = result.facts.find((f) => f.offer === "a-1");
  assert.equal(fact.reason, "status");
  assert.match(fact.text, /status "Suspended" \(expires 2027-02-28\): not valid on any day/);

  // The same licence with status Ready for Renewal and the same date holds.
  offer(deal, "contractor-a").credential.status = "Ready for Renewal";
  assert.equal(solve(deal).decision.offer, "a-1");
});

test("register without expiry dates: only the status counts", () => {
  const deal = repairDeal();
  term(deal, "owner", "credential").label = "Master plumber licence";
  offer(deal, "contractor-a").credential = { number: "SAMPLE-3003", status: "ACTIVE", expires: null };
  term(deal, "owner", "credential").statuses = ["ACTIVE"];
  assert.equal(solve(deal).decision.offer, "a-1");
  offer(deal, "contractor-a").credential.status = "SUSPENDED";
  const fact = solve(deal).facts.find((f) => f.offer === "a-1");
  assert.equal(fact.text, 'Master plumber licence SAMPLE-3003 has status "SUSPENDED": not valid on any day.');
});

test("licence number not in the register", () => {
  const deal = repairDeal();
  offer(deal, "contractor-a").credential = { number: "SAMPLE-9999", status: null };
  const result = solve(deal);
  assert.equal(result.agreed, false);
  assert.match(result.facts.find((f) => f.offer === "a-1").text, /SAMPLE-9999 is not in the register/);
});

test("no agreement on price: raise the limit by the smallest amount", () => {
  const deal = repairDeal();
  term(deal, "owner", "maxPrice").usd = 250;
  const result = solve(deal);
  assert.equal(result.agreed, false);
  assert.deepEqual(result.gaps, [{ party: "owner", kind: "maxPrice", raiseUsd: 10, text: "Raise the limit by $10." }]);
});

test("no agreement on time: how many days after the deadline", () => {
  const deal = repairDeal();
  term(deal, "owner", "deadline").date = "2026-12-06";
  const result = solve(deal);
  assert.equal(result.agreed, false);
  assert.deepEqual(result.gaps, [{
    party: "owner", kind: "deadline", laterDays: 2,
    text: "The earliest workable slot is 2 days after 2026-12-06.",
  }]);
});

test("no agreement: each change named on its own — $40 more, or two days later", () => {
  const deal = repairDeal();
  term(deal, "owner", "maxPrice").usd = 220;
  tenant(deal)["2026-12-04T09:00"] = "yes";
  Object.assign(offer(deal, "contractor-b"), {
    windows: ["2026-12-11T10:00"],
    credential: { number: "SAMPLE-2002", status: "Active", expires: "2027-06-30" },
  });
  tenant(deal)["2026-12-11T10:00"] = "yes";
  const result = solve(deal);
  assert.equal(result.agreed, false);
  assert.deepEqual(result.gaps.map((g) => [g.kind, g.raiseUsd ?? g.laterDays]), [["maxPrice", 40], ["deadline", 2]]);
});

test("tenant said no to every slot: a fact, and no price or date change would help", () => {
  const deal = repairDeal();
  const answers = tenant(deal);
  for (const w of Object.keys(answers)) answers[w] = "no";
  const result = solve(deal);
  assert.equal(result.agreed, false);
  assert.deepEqual(result.gaps, []);
  const fact = result.facts.find((f) => f.kind === "access");
  assert.equal(fact.text, "tenant-2b said yes to none of the 4 offered slots.");
});

test("equal slots: the lower price wins, then the offer id", () => {
  const deal = repairDeal();
  Object.assign(offer(deal, "contractor-b"), {
    windows: ["2026-12-08T13:00"],
    credential: { number: "SAMPLE-2002", status: "Active", expires: "2027-06-30" },
  });
  assert.deepEqual(
    [solve(deal).decision.offer, solve(deal).decision.usd],
    ["b-1", 210],
  );
  offer(deal, "contractor-b").usd = 260;
  assert.equal(solve(deal).decision.offer, "a-1");
  deal.parties.reverse();
  assert.equal(solve(deal).decision.offer, "a-1");
});

test("slots before the request day are not candidates", () => {
  const deal = repairDeal();
  deal.asOf = "2026-12-05";
  const result = solve(deal);
  assert.equal(result.decision.window, "2026-12-08T13:00");
  deal.asOf = "2026-12-10";
  term(deal, "owner", "deadline").date = "2026-12-20";
  assert.match(solve(deal).facts.at(-1).text, /No offered slot falls on or after 2026-12-10/);
});

test("a deadline is compared with the day the work is finished, not with the day of the slot", () => {
  const deal = repairDeal();
  offer(deal, "contractor-a").finishDays = 2; // the slot of Dec 8 finishes the work on Dec 10
  const late = solve(deal);
  assert.equal(late.agreed, false);
  assert.deepEqual(late.gaps, [{ party: "owner", kind: "deadline", laterDays: 1, text: "The earliest finish is 1 day after 2026-12-09." }]);
  term(deal, "owner", "deadline").date = "2026-12-10";
  assert.deepEqual(solve(deal).decision, {
    party: "contractor-a", offer: "a-1", window: "2026-12-08T13:00", usd: 260,
    deadlines: [{ party: "owner", date: "2026-12-10", spareDays: 0 }],
  });
  // A date that has passed sets no cut-off, whenever the work is finished.
  term(deal, "owner", "deadline").date = "2026-11-11";
  assert.deepEqual(solve(deal).decision.deadlines, [{ party: "owner", date: "2026-11-11", overdueDays: 20 }]);
  // finishDays 0 is the same as none: the text of the gap is the one of a slot.
  offer(deal, "contractor-a").finishDays = 0;
  term(deal, "owner", "deadline").date = "2026-12-06";
  assert.equal(solve(deal).gaps[0].text, "The earliest workable slot is 2 days after 2026-12-06.");
});

test("the earliest finish wins over the earlier slot; on the same day of finish the earlier slot, the lower price, the offer id", () => {
  const deal = repairDeal();
  const [a, b] = [offer(deal, "contractor-a"), offer(deal, "contractor-b")];
  Object.assign(a, { windows: ["2026-12-04T09:00"], finishDays: 2 });
  Object.assign(b, { windows: ["2026-12-05T15:00"], finishDays: 0, credential: { number: "SAMPLE-2002", status: "Active", expires: "2027-06-30" } });
  tenant(deal)["2026-12-04T09:00"] = "yes";
  assert.equal(solve(deal).decision.offer, "b-1", "finished on Dec 5, before Dec 6");
  a.finishDays = 1;
  assert.equal(solve(deal).decision.offer, "a-1", "both on Dec 5: the earlier slot");
  Object.assign(b, { windows: a.windows, finishDays: 1 });
  assert.equal(solve(deal).decision.offer, "b-1", "the same slot: the lower price");
  b.usd = a.usd;
  assert.equal(solve(deal).decision.offer, "a-1");
});

test("a licence has to hold to the day the work is finished", () => {
  const deal = repairDeal();
  const [a, b] = [offer(deal, "contractor-a"), offer(deal, "contractor-b")];
  tenant(deal)["2026-12-04T09:00"] = "yes";
  Object.assign(a, { windows: ["2026-12-04T09:00"], finishDays: 2 });
  a.credential.expires = "2026-12-05";
  Object.assign(b, { windows: ["2026-12-04T09:00"], usd: 290, credential: { number: "SAMPLE-2002", status: "Active", expires: "2026-12-05" } });
  const result = solve(deal);
  assert.equal(result.decision.offer, "b-1", "dearer, and finished in the visit");
  assert.deepEqual(result.facts, [{ party: "owner", kind: "credential", offer: "a-1", reason: "expires", number: "SAMPLE-1001", expires: "2026-12-05", windows: ["2026-12-04T09:00"],
    text: `${LICENCE} SAMPLE-1001 expires 2026-12-05, before the work of 2026-12-04T09:00 is finished.` }]);
});

test("a yes for slots of up to N hours: a longer slot and one of an unknown length do not work, and the fact says so", () => {
  const deal = repairDeal();
  const access = term(deal, "tenant-2b", "access");
  access.maxHours = 2;
  offer(deal, "contractor-a").hours = 3;
  const long = solve(deal);
  assert.equal(long.agreed, false);
  assert.deepEqual(long.gaps, []);
  const fact = (result) => result.facts.find((f) => f.kind === "access");
  assert.equal(offer(deal, "contractor-b").hours, undefined);
  assert.deepEqual(fact(long), { party: "tenant-2b", kind: "access", reason: "too-long", maxHours: 2, windows: ["2026-12-03T09:00", "2026-12-05T15:00", "2026-12-08T13:00"],
    text: "tenant-2b said yes only for slots of up to 2 hours; every offer at those slots takes longer or does not say how long it takes." });
  offer(deal, "contractor-b").hours = 4;
  assert.equal(fact(solve(deal)).text, "tenant-2b said yes only for slots of up to 2 hours; every offer at those slots takes longer.");
  access.maxHours = 1;
  assert.equal(fact(solve(deal)).text, "tenant-2b said yes only for slots of up to 1 hour; every offer at those slots takes longer.");
  // Short enough at one slot with a yes: the visit is there, and there is no such fact.
  access.maxHours = 3;
  assert.equal(solve(deal).decision.window, "2026-12-08T13:00");
  assert.equal(fact(solve(deal)), undefined);
  // Every slot a no: the answers are the reason, not the length.
  access.maxHours = 1;
  for (const w of Object.keys(access.answers)) access.answers[w] = "no";
  assert.equal(fact(solve(deal)).reason, "none-accepted");
  // No limit on the hours: any length works, as without the field.
  delete access.maxHours;
  access.answers["2026-12-08T13:00"] = "yes";
  assert.equal(solve(deal).decision.offer, "a-1");
});

test("roles are labels: the same terms under other role names give the same choice", () => {
  const deal = repairDeal();
  const renamed = repairDeal();
  for (const p of renamed.parties) p.role = `role-${p.id.length}`;
  assert.deepEqual(solve(renamed).decision, solve(deal).decision);
});

test("bad input is refused with the path to the field", () => {
  const deal = repairDeal();
  offer(deal, "contractor-a").windows[0] = "2026-12-4T9:00";
  assert.throws(() => solve(deal), { name: "TypeError", message: /deal\.parties\[1\]\.terms\[0\]\.windows\[0\]/ });

  const priv = repairDeal();
  term(priv, "owner", "deadline").visibility = "private";
  assert.throws(() => solve(priv), /a deadline term cannot be private/);

  const day = repairDeal();
  day.asOf = "2026-02-30";
  assert.throws(() => solve(day), /deal\.asOf/);

  const twice = repairDeal();
  offer(twice, "contractor-b").id = "a-1";
  assert.throws(() => solve(twice), /offer "a-1" is used twice/);

  const unknown = repairDeal();
  party(unknown, "owner").terms.push({ kind: "discount" });
  assert.throws(() => solve(unknown), /unknown kind "discount"/);
});

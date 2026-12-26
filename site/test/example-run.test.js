// The example run (data/example-run.json): a real run of the three steps, recorded by
// scenario/run.mjs --record, that the board plays without a model. Here the recorded answers go
// through the site's own code in Node, as the board feeds them: the same receipt hash and the
// same booking as recorded, and a lower limit gives no agreement in words. The build serves
// the record and the receipt check page.
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkSignatures } from "../../accord/index.js";
import { answerStatement, readAnswerLine } from "../../parties/lib/answer-line.js";
import { bookingReference, offerStatement, readOfferLine } from "../../parties/lib/offer-line.js";
import { newKey, publicKey, signStatement } from "../../parties/lib/sign.js";
import { buildSite } from "../build.mjs";

const OUT = fileURLToPath(new URL("../../dist/test-site-example/", import.meta.url));
const record = JSON.parse(await readFile(new URL("../../data/example-run.json", import.meta.url), "utf8"));
let Repair, partners, outcomeWords, checkReceipt, signedRecord;

before(async () => {
  ({ partners } = await buildSite({ out: OUT }));
  ({ Repair } = await import(pathToFileURL(path.join(OUT, "public/js/repair.js")).href));
  ({ outcomeWords } = await import(pathToFileURL(path.join(OUT, "public/js/board-words.js")).href));
  ({ checkReceipt } = await import(pathToFileURL(path.join(OUT, "public/verify/check.js")).href));
  signedRecord = await withSignatures(record);
});

// The board's repair on the recorded day, copy and licenses, with the recorded violation planned
// and, when the sites signed their answers, the keys they published.
function replay(run = record) {
  const r = new Repair({ partners, today: () => run.asOf, sources: run.sources, ownerLimit: run.ownerLimitUsd, keys: async (partner) => run.keys[partner.id],
    licence: async (number) => run.licences[number] ?? { number, status: null, expires: null, register: "sample register" } });
  r.listsNeeded = false;
  r.start(run.building, run.building.violations.find((v) => v.id === run.violationId));
  return r;
}
async function step(r, n, run = record) {
  const recorded = run.steps.find((s) => s.step === n);
  for (const q of r.requests(n).requests) {
    const partner = r.partnerByTool(q.tool);
    // A run recorded while step 2 still named the apartment differs in that alone; its card shows what the code writes now.
    const text = recorded.requests.find((x) => x.partner === partner.id)?.text.replace(/^Is the door of apt \S+ open at /, "Is the apartment door open at ");
    assert.equal(text, q.request, `step ${n}: the recorded card for ${partner.id} is the code's request`);
    for (const a of recorded.answers.filter((x) => x.partner === partner.id)) await r.takeAnswer(partner.id, a.text, { returned: a.returned ?? null });
  }
}
// The signatures on a receipt, checked with the keys of the record.
const states = async ({ receipt }, run) => Object.fromEntries((await checkSignatures(receipt, async (id) => run.keys?.[id] ?? null))
  .filter((s) => s.answers).map((s) => [s.party, s.state]));
const ALL = (state) => ({ larkspur: state, tamarack: state, thriftwell: state, "tenant-door": state });

// The same run as if the sites had signed their answers with keys made here, each next to its
// line, as the scenario records them now. The signatures are inside what the receipt's hash
// covers, so the hash and the booking reference are worked out again.
async function withSignatures(run) {
  const out = structuredClone(run);
  const { order } = replay(run); // which each contractor signs with its offer
  const keys =Object.fromEntries(await Promise.all(partners.map(async (p) => [p.id, await newKey()])));
  out.keys = Object.fromEntries(Object.entries(keys).map(([id, key]) => [id, [publicKey(key)]]));
  for (const answer of out.steps.filter((s) => s.step < 3).flatMap((s) => s.answers)) {
    const party = partners.find((p) => p.id === answer.partner);
    const read = await (party.role === "tenant" ? readAnswerLine : readOfferLine)(answer.text);
    const statement = read.offer ? offerStatement(party, { ...read.offer, order }, run.asOf) : answerStatement(party, read, run.asOf);
    answer.returned = [{ line: read.line, signed: await signStatement(statement, keys[party.id]) }];
  }
  const r = replay(out);
  await step(r, 1, out);
  await step(r, 2, out);
  const { party, offer, window } = r.receipt.receipt.decision;
  const reference = await bookingReference(partners.find((p) => p.id === party).offerPrefix, { offerId: offer, window, receiptSha256: r.receipt.sha256 });
  return JSON.parse(JSON.stringify(out).replaceAll(run.window.receiptSha256, r.receipt.sha256).replaceAll(run.window.reference, reference));
}

test("the record: a real run on the trial model, with the day, the copy's date, the building, the cards, the answers and the window", () => {
  assert.equal(record.format, "example-run/1");
  assert.deepEqual(record.model, { id: "qwen/qwen3.8-flash", label: "Qwen3.8 Flash", answered: ["qwen/qwen3.8-flash"] });
  assert.match(record.asOf, /^\d{4}-\d{2}-\d{2}$/);
  assert.match(record.sources[0].copiedAtNewYork, /^\d{4}-\d{2}-\d{2}T/);
  assert.ok(record.building.violations.some((v) => v.id === record.violationId && v.plan.offered));
  assert.deepEqual(record.steps.map((s) => [s.step, s.modelCalls]), [[1, 4], [2, 2], [3, 2]]);
  assert.match(record.window.reference, /^[A-Z]{2,4}B-[0-9A-F]{6}$/);
});

test("the recorded answers through the site's code: the receipt hash and the booking as recorded, and the check page agrees", async () => {
  const r = replay();
  await step(r, 1);
  assert.equal(r.step, 2);
  await step(r, 2);
  assert.equal(r.receipt?.sha256, record.window.receiptSha256);
  // The run has a choice in it: the cheapest is refused for its license, and a later and cheaper offer fits too.
  assert.deepEqual([r.receipt.receipt.decision.party, r.problems("thriftwell")[0]?.kind, r.alsoFits().map((o) => [o.party, o.laterDays > 0, o.lessUsd > 0])], ["larkspur", "license", [["tamarack", true, true]]]);
  await step(r, 3);
  assert.equal(r.booking?.reference, record.window.reference);
  // A record made since the sites sign names the keys its answers were signed with.
  const check = await checkReceipt(r.receipt.text, r.receipt.sha256, undefined, record.keys ? { keysFor: async (id) => record.keys[id] ?? null } : {});
  assert.equal(check.ok, true);
  assert.match(check.verdict, /^The receipt checks out\./);
  // A record with keys has the sites' signatures: all three are on the receipt and fit those keys.
  assert.deepEqual(await states(r.receipt, record), ALL(record.keys ? "signed" : "unsigned"));
});

test("a record with the sites' signatures: they are checked with its keys and go onto the receipt; with another site's key the answer is refused", async () => {
  const r = replay(signedRecord);
  for (const n of [1, 2, 3]) await step(r, n, signedRecord);
  assert.deepEqual(await states(r.receipt, signedRecord), ALL("signed"));
  assert.deepEqual([r.receipt.sha256, r.booking?.reference], [signedRecord.window.receiptSha256, signedRecord.window.reference]);
  assert.notEqual(r.receipt.sha256, (await withSignatures(record)).window.receiptSha256, "the signatures are inside the hash");
  const { keys } = signedRecord;
  const mixed = replay({ ...signedRecord, keys: { ...keys, larkspur: keys.thriftwell } });
  await step(mixed, 1, signedRecord);
  assert.deepEqual([mixed.offers.has("larkspur"), mixed.problems("larkspur")[0]?.kind], [false, "signature"]);
});

test("a browser that cannot check signatures plays a record that has them, to the recorded receipt and booking; without the example's word the answers are refused", async () => {
  const unable = () => Object.assign(replay({ ...signedRecord, keys: null }), { canCheck: async () => false });
  const r = Object.assign(unable(), { signaturesUnchecked: true });
  for (const n of [1, 2, 3]) await step(r, n, signedRecord);
  assert.deepEqual([r.receipt?.sha256, r.booking?.reference], [signedRecord.window.receiptSha256, signedRecord.window.reference]);
  assert.deepEqual(await states(r.receipt, signedRecord), ALL("signed"), "the signatures are the recorded ones");
  const live = unable();
  await step(live, 1, signedRecord);
  assert.deepEqual([live.offers.size, live.problems("larkspur")[0]?.kind, live.problems("thriftwell")[0]?.kind], [0, "browser", "browser"]);
});

test("a lower limit: no agreement, in words, and the same visit again at the recorded limit", async () => {
  for (const run of [record, signedRecord]) {
    const r = replay(run);
    await step(r, 1, run);
    await step(r, 2, run);
    // Below the picked price, and not below the other's: the later and cheaper offer, on the recorded answers.
    await r.setOwnerLimit(r.alsoFits()[0].limitBelow - 1);
    assert.deepEqual([r.step, r.receipt?.receipt.decision.party], [3, "tamarack"]);
    await r.setOwnerLimit(100);
    assert.equal(r.receipt, null);
    assert.match(outcomeWords(r.outcome, r), /^No visit fits yet\. Raise your limit by \$\d+ and an offer fits\./);
    await r.setOwnerLimit(run.ownerLimitUsd);
    await step(r, 2, run);
    assert.equal(r.receipt?.sha256, run.window.receiptSha256);
  }
});

test("the limit below every price, then up by what the board says: the recorded answer has the times left, the other offer's visit is picked, and at the recorded limit the visit is booked", async () => {
  for (const run of [record, signedRecord]) {
    const r = replay(run);
    await step(r, 1, run);
    await step(r, 2, run);
    const [other] = r.alsoFits();
    await r.setOwnerLimit(other.usd - 45);
    assert.match(outcomeWords(r.outcome, r), /^No visit fits yet\. Raise your limit by \$45 and an offer fits\./);
    for (const limit of [other.usd, r.offers.get("larkspur").usd - 10]) {
      await r.setOwnerLimit(5);
      await r.setOwnerLimit(limit);
      assert.equal(r.step, 2);
      // As the example gives the recorded answer again once the visitor has allowed asking (Example.applyLimit).
      for (const a of run.steps.find((s) => s.step === 2).answers) await r.takeAnswer(a.partner, a.text, { returned: a.returned ?? null });
      assert.deepEqual([r.rejected.size, r.step, r.receipt?.receipt.decision.party, r.receipt?.receipt.decision.window], [0, 3, "tamarack", other.window], `at $${limit}`);
      assert.deepEqual(await states(r.receipt, run), { tamarack: "signed", thriftwell: "signed", "tenant-door": "signed" });
    }
    await r.setOwnerLimit(run.ownerLimitUsd);
    assert.equal(r.receipt?.sha256, run.window.receiptSha256);
    await step(r, 3, run);
    assert.equal(r.booking?.reference, run.window.reference);
  }
});

test("the build serves the record and the receipt check page, which takes a receipt from the address's fragment", async () => {
  assert.deepEqual(JSON.parse(await readFile(path.join(OUT, "public/data/example-run.json"), "utf8")), record);
  assert.deepEqual((await readdir(path.join(OUT, "public/verify"))).sort(), ["accord", "check.js", "index.html", "place.js", "records.js", "sample-keys.json", "sample-receipt.json", "sample-receipt.sha256", "verify.js", "words.js"]);
  assert.deepEqual((await readdir(path.join(OUT, "public/verify/accord"))).sort(), (await readdir(path.join(OUT, "public/accord"))).sort());
  const page = await readFile(path.join(OUT, "public/verify/index.html"), "utf8");
  // The page's script is a file of its own (the page's Content-Security-Policy runs no inline script).
  assert.match(page, /<script type="module" src="verify\.js"><\/script>/);
  assert.match(await readFile(path.join(OUT, "public/verify/verify.js"), "utf8"), /new URLSearchParams\(location\.hash\.slice\(1\)\)/);
  // The site's own page, with its header, foot and styles, around the kit's check, which is the same file.
  assert.match(page, /<a class="brand" href="\.\.\/">Mendby<\/a>/);
  assert.match(page, /<h1>Check a Mendby receipt<\/h1>\s*<p class="lead">Mendby receipts use the open Accord format, so anyone can check one\.<\/p>/);
  assert.match(page, /<link rel="stylesheet" href="\.\.\/styles\.css">/);
  assert.doesNotMatch(page, /%[A-Z_]+%/);
  assert.equal(await readFile(path.join(OUT, "public/verify/check.js"), "utf8"),
    await readFile(new URL("../../kit/verify/check.js", import.meta.url), "utf8"));
  const index = await readFile(path.join(OUT, "public/index.html"), "utf8");
  assert.match(index, /<div id="recorded-run" class="example-band"/);
  assert.doesNotMatch(index + await readFile(path.join(OUT, "public/js/example.js"), "utf8"), /\bdemo\b/i);
});

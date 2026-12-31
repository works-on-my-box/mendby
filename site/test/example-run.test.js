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
let Repair, partners, helpfulLimits, outcomeWords, checkReceipt, signedRecord;

before(async () => {
  ({ partners } = await buildSite({ out: OUT }));
  ({ Repair } = await import(pathToFileURL(path.join(OUT, "public/js/repair.js")).href));
  ({ helpfulLimits, outcomeWords } = await import(pathToFileURL(path.join(OUT, "public/js/board-words.js")).href));
  ({ checkReceipt } = await import(pathToFileURL(path.join(OUT, "public/verify/check.js")).href));
  signedRecord = await withSignatures(record);
});

// The board's repair on the recorded day, copy and licenses, with the recorded violation planned
// and, when the sites signed their answers, the keys they published.
// The hour is the visitor's own, as on the page: at the latest one the recorded visit is still ahead.
function replay(run = record) {
  const r = new Repair({ partners, today: () => run.asOf, clock: () => "23:59", sources: run.sources, ownerLimit: run.ownerLimitUsd, keys: async (partner) => run.keys[partner.id],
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
// Of everybody who is on it: the contractors whose offers are within the owner's limit, and the tenant.
const all = (r, state) => Object.fromEntries([...[...r.offers.values()].filter((o) => o.usd <= r.ownerLimit).map((o) => o.partner), "tenant-door"].map((id) => [id, state]));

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
    if (!read.ok) continue; // a no to the order has no line and no signature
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

test("no apartment of the recorded building has its number in the record: neither in the city's field nor in the city's text", () => {
  const places = new Set(record.building.violations.map((v) => v.apartment));
  assert.deepEqual([...places].filter((apartment) => !["HIDDEN", "", null, "BLDG", "ENTIRE"].includes(apartment)), []);
  for (const { text } of record.building.violations) assert.doesNotMatch(text, /\b(?:APARTMENT|APT|UNIT)S?\b[ .#(]*(?:NO\b[ .]*)?(?:[A-Z]{0,2}\d|[A-Z]\b)/i);
  const { apartment, text } = record.building.violations.find((v) => v.id === record.violationId);
  assert.equal(apartment, "HIDDEN");
  assert.match(text, / LOCATED AT APT \(number hidden\)$/);
});

test("the recorded answers through the site's code: the receipt hash and the booking as recorded, and the check page agrees", async () => {
  const r = replay();
  await step(r, 1);
  assert.equal(r.step, 2);
  await step(r, 2);
  assert.equal(r.receipt?.sha256, record.window.receiptSha256);
  // The run has a choice in it: Thriftwell's no, or its license, and another price, for a later visit or over the owner's limit.
  const { party, usd } = r.receipt.receipt.decision;
  assert.equal(party, record.window.partner);
  assert.ok(["declined", "license"].includes(r.problems("thriftwell")[0]?.kind));
  assert.ok(["larkspur", "tamarack"].every((id) => r.offers.has(id)) && [...r.offers.values()].some((o) => o.partner !== party && o.usd !== usd));
  for (const o of r.alsoFits()) assert.ok(o.laterDays > 0 && o.lessUsd > 0);
  await step(r, 3);
  assert.equal(r.booking?.reference, record.window.reference);
  // A record made since the sites sign names the keys its answers were signed with.
  const check = await checkReceipt(r.receipt.text, r.receipt.sha256, undefined, record.keys ? { keysFor: async (id) => record.keys[id] ?? null } : {});
  assert.equal(check.ok, true);
  assert.match(check.verdict, /^The receipt checks out\./);
  // A record with keys has the sites' signatures: all of them are on the receipt and fit those keys.
  assert.deepEqual(await states(r.receipt, record), all(r, record.keys ? "signed" : "unsigned"));
});

test("a run that began with a lower limit begins with it on the board, too: no visit fits yet, and the limit that the board names is the one it was booked at", { skip: !record.startLimitUsd }, async () => {
  const r = replay({ ...record, ownerLimitUsd: record.startLimitUsd });
  await step(r, 1);
  assert.deepEqual([r.step, r.receipt], [1, null]);
  assert.match(outcomeWords(r.outcome, r), /^No visit fits yet\. /);
  // The lowest price, or the limit that the board of the example has its button for where two offers fit it (Board.limitForTwo).
  const [low, next] = [...r.offers.values()].map((o) => o.usd).sort((a, b) => a - b);
  assert.ok(helpfulLimits(r.outcome, r).includes(low));
  assert.ok([low, Math.ceil(next / 10) * 10].includes(record.ownerLimitUsd), `$${record.ownerLimitUsd}`);
  await r.setOwnerLimit(record.ownerLimitUsd);
  await step(r, 2);
  assert.equal(r.receipt?.sha256, record.window.receiptSha256);
});

test("a record with the sites' signatures: they are checked with its keys and go onto the receipt; with another site's key the answer is refused", async () => {
  const r = replay(signedRecord);
  for (const n of [1, 2, 3]) await step(r, n, signedRecord);
  assert.deepEqual(await states(r.receipt, signedRecord), all(r, "signed"));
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
  assert.deepEqual(await states(r.receipt, signedRecord), all(r, "signed"), "the signatures are the recorded ones");
  const live = unable();
  await step(live, 1, signedRecord);
  assert.deepEqual([live.offers.size, live.problems("larkspur")[0]?.kind, live.problems("tamarack")[0]?.kind], [0, "browser", "browser"]);
});

test("a lower limit: no agreement, in words, and the same visit again at the recorded limit", async () => {
  for (const run of [record, signedRecord]) {
    const r = replay(run);
    await step(r, 1, run);
    await step(r, 2, run);
    // Below the picked price, and not below the other's, when there is one: the later and cheaper offer, on the recorded answers.
    for (const other of r.alsoFits()) {
      await r.setOwnerLimit(other.limitBelow - 1);
      assert.deepEqual([r.step, r.receipt?.receipt.decision.party], [3, other.party]);
    }
    await r.setOwnerLimit(100);
    assert.equal(r.receipt, null);
    assert.match(outcomeWords(r.outcome, r), /^No visit fits yet\. Raise your limit by \$\d+ and an offer fits\./);
    await r.setOwnerLimit(run.ownerLimitUsd);
    await step(r, 2, run);
    assert.equal(r.receipt?.sha256, run.window.receiptSha256);
  }
});

test("the limit below every price, then up by what the board says: the recorded answer has the times left, the cheapest offer's visit is picked, and at the recorded limit the visit is booked", async () => {
  for (const run of [record, signedRecord]) {
    const r = replay(run);
    await step(r, 1, run);
    await step(r, 2, run);
    // The cheapest offer that fits: another one than the booked, or that one.
    const { party, window, usd } = r.alsoFits()[0] ?? r.receipt.receipt.decision;
    await r.setOwnerLimit(usd - 45);
    assert.match(outcomeWords(r.outcome, r), /^No visit fits yet\. Raise your limit by \$45 and an offer fits\./);
    for (const limit of [usd, Math.min(...[...r.offers.values()].map((o) => o.usd).filter((other) => other > usd)) - 1]) {
      await r.setOwnerLimit(5);
      await r.setOwnerLimit(limit);
      assert.equal(r.step, 2);
      // As the example gives the recorded answer again once the visitor has allowed asking (Example.applyLimit).
      for (const a of run.steps.find((s) => s.step === 2).answers) await r.takeAnswer(a.partner, a.text, { returned: a.returned ?? null });
      assert.deepEqual([r.rejected.has("tenant-door"), r.step, r.receipt?.receipt.decision.party, r.receipt?.receipt.decision.window], [false, 3, party, window], `at $${limit}`);
      assert.deepEqual(await states(r.receipt, run), all(r, "signed"));
    }
    await r.setOwnerLimit(run.ownerLimitUsd);
    assert.equal(r.receipt?.sha256, run.window.receiptSha256);
    await step(r, 3, run);
    assert.equal(r.booking?.reference, run.window.reference);
  }
});

test("the build serves the record and the receipt check page, which takes a receipt from the address's fragment", async () => {
  assert.deepEqual(JSON.parse(await readFile(path.join(OUT, "public/data/example-run.json"), "utf8")), record);
  assert.deepEqual((await readdir(path.join(OUT, "public/verify"))).sort(), ["accord", "check.js", "index.html", "place.js", "priced.js", "records.js", "sample-keys.json", "sample-receipt.json", "sample-receipt.sha256", "verify.js", "words.js"]);
  assert.deepEqual((await readdir(path.join(OUT, "public/verify/accord"))).sort(), (await readdir(path.join(OUT, "public/accord"))).sort());
  const page = await readFile(path.join(OUT, "public/verify/index.html"), "utf8");
  // The page's script is a file of its own (the page's Content-Security-Policy runs no inline script).
  assert.match(page, /<script type="module" src="verify\.js"><\/script>/);
  assert.match(await readFile(path.join(OUT, "public/verify/verify.js"), "utf8"), /new URLSearchParams\(location\.hash\.slice\(1\)\)/);
  // The site's own page, with its header, foot and styles, around the kit's check, which is the same file.
  assert.match(page, /<a class="brand" href="\.\.\/"><svg [^]*?<\/svg>Mendby<\/a>/);
  assert.match(page, /<h1>Check a Mendby receipt<\/h1>\s*<p class="lead">Mendby receipts use the open Accord format, so anyone can check one\.<\/p>/);
  assert.match(page, /<link rel="stylesheet" href="\.\.\/styles\.css">/);
  assert.doesNotMatch(page, /%[A-Z_]+%/);
  assert.equal(await readFile(path.join(OUT, "public/verify/check.js"), "utf8"),
    await readFile(new URL("../../kit/verify/check.js", import.meta.url), "utf8"));
  const index = await readFile(path.join(OUT, "public/index.html"), "utf8");
  assert.match(index, /<div id="recorded-run" class="example-band"/);
  assert.doesNotMatch(index + await readFile(path.join(OUT, "public/js/example.js"), "utf8"), /\bdemo\b/i);
});

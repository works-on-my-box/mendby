// The Accord kit: the party format and its schema, the party template, the coordinator
// command, the receipt check, the sample receipt and the other trade's example.
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { canonicalJson, issueReceipt, sha256Hex, solve } from "../../accord/index.js";
import { buildParties } from "../../parties/build.mjs";
import { book } from "../../parties/lib/contractor.js";
import { addDays, todayIn } from "../../parties/lib/dates.js";
import { newKey, signStatement } from "../../parties/lib/sign.js";
import { buildVerifyPage } from "../build.mjs";
import { contractorParty, sampleDeal, tenantParty } from "../examples/sample-deal.mjs";
import { validate } from "../schema.js";

const KIT = fileURLToPath(new URL("../", import.meta.url));
const ROOT = path.join(KIT, "..");
const OUT = path.join(ROOT, "dist", "test-kit");
const run = promisify(execFile);
const readJson = async (rel) => JSON.parse(await readFile(path.join(KIT, rel), "utf8"));
const partySchema = await readJson("party.schema.json");
const fileSchema = await readJson("accord-party.schema.json");
let checkReceipt;

before(async () => {
  await buildVerifyPage({ out: OUT });
  ({ checkReceipt } = await import(pathToFileURL(path.join(OUT, "public", "check.js")).href));
});

// Runs `node <args>` from the repository root; resolves with { code, stdout, stderr }.
async function node(...args) {
  try {
    const { stdout, stderr } = await run(process.execPath, args, { cwd: ROOT });
    return { code: 0, stdout, stderr };
  } catch (error) {
    return { code: error.code, stdout: error.stdout, stderr: error.stderr };
  }
}

async function dockDeal() {
  const log = console.log;
  console.log = () => {};
  try {
    return (await import("../examples/dock-window.mjs")).deal;
  } finally {
    console.log = log;
  }
}

test("the party schema accepts what the two sample contractors' sites and the tenant's page answer", async () => {
  const today = todayIn();
  const job = { borough: "QUEENS", correctBy: addDays(today, 25), order: "REFIT CLOSET DOOR" };
  const live = [await contractorParty("larkspur", today, { ...job, trade: "doors_locks" }), await contractorParty("thriftwell", today, { ...job, trade: "door_repair" })];
  const deal = await sampleDeal();
  const parties = [...deal.parties, ...live, await tenantParty(live[0].terms[0].windows, today)];
  assert.deepEqual(parties.filter((p) => p.role === "contractor").map((p) => p.id), ["larkspur", "thriftwell", "larkspur", "thriftwell"]);
  for (const party of parties) assert.deepEqual(validate(partySchema, party), [], party.id);
  assert.deepEqual(parties.filter((p) => !p.signed).map((p) => p.id), ["owner"], "each of their answers comes signed");
});

test("the two contractors sign for the same order of the city, each with the work by its own name", async () => {
  const deal = await sampleDeal();
  const said = Object.fromEntries(deal.parties.filter((p) => p.role === "contractor").map((p) => [p.id, JSON.parse(p.signed.statement)]));
  assert.deepEqual([said.larkspur.terms[0].work, said.thriftwell.terms[0].work], ["plaster_paint", "paint_and_patch"]);
  const { sample, ...job } = deal.subject;
  assert.deepEqual([said.larkspur.about, said.thriftwell.about], [job, job]);
  assert.deepEqual(Object.keys(job), ["borough", "correctBy", "order"], "the receipt's subject has the order and no kind of work");
});

test("a receipt from before the orders, with the kind of work in its subject, checks out as it did", async () => {
  const text = await readFile(path.join(KIT, "test", "receipt-before-orders.json"), "utf8");
  const receipt = JSON.parse(text);
  assert.deepEqual([receipt.subject.work, receipt.subject.order, receipt.parties[0].terms[0].work], ["plaster_paint", undefined, undefined]);
  const { code, stdout } = await node("kit/check.mjs", "kit/test/receipt-before-orders.json", "4f4bdd0b25add143371e9bbf8b18908746fd1b53c5c777c449f161083e1cbd21", "--keys", "kit/examples/sample-keys.json");
  assert.equal(code, 0, stdout);
  assert.match(stdout, /^The receipt checks out\.\n {2}This receipt is of an earlier form: its contractors signed a kind of work, not the city's order\.\n/);
});

test("the terminal says of a repair receipt what the site's check page does: a signed offer that names no order of the city's does not check out, with keys and without; another trade's receipt has no such rule", async () => {
  await mkdir(OUT, { recursive: true });
  const keyOf = async (id) => JSON.parse(await readFile(path.join(ROOT, `parties/sites/${id}/private/key.json`), "utf8"));
  const deal = await sampleDeal();
  // The contractors' statements signed anew, with something else about the job in them.
  const issue = async (change, { ids = ["larkspur", "thriftwell"], subject = (s) => s } = {}) => {
    const d = structuredClone(deal);
    d.subject = subject({ ...d.subject, violation: { id: "17000001", apartment: "11E", correctBy: d.subject.correctBy } });
    for (const p of d.parties.filter((x) => ids.includes(x.id))) {
      const statement = JSON.parse(p.signed.statement);
      statement.about = change(statement.about);
      p.signed = await signStatement(statement, await keyOf(p.id));
    }
    const { text, sha256 } = await issueReceipt(d);
    const file = path.join(OUT, "priced.json");
    await writeFile(file, text);
    const said = async (...args) => {
      const { code, stdout } = await node("kit/check.mjs", file, ...args);
      const [verdict, ...lines] = stdout.trimEnd().split("\n");
      return { code, verdict, lines };
    };
    return { keys: await said(sha256, "--keys", "kit/examples/sample-keys.json"), bare: await said(sha256), noHash: await said("--keys", "kit/examples/sample-keys.json"), otherHash: await said("0".repeat(64)) };
  };
  const NONE = (id) => `This receipt does not show what was priced: the signed offer of ${id} names no city order.`;
  const EARLIER = "  This receipt is of an earlier form: its contractors signed a kind of work, not the city's order.";
  const without = ({ order, ...about }) => about;
  // The city's order on the receipt, and not in what the contractors signed; the picked one is named first.
  for (const [ids, id] of [[["larkspur", "thriftwell"], "larkspur"], [["larkspur"], "larkspur"], [["thriftwell"], "thriftwell"]]) {
    const r = await issue(without, { ids });
    for (const how of ["keys", "bare", "noHash"]) assert.deepEqual([r[how].code, r[how].verdict], [1, NONE(id)], `${ids}, ${how}`);
    assert.ok(r.keys.lines.some((l) => /^ {2}The choice follows from the receipt's own data: yes$/.test(l)), "the check's own lines stay");
    // One that does not check out anyway keeps its verdict, and a line says it.
    assert.deepEqual([r.otherHash.code, r.otherHash.verdict, r.otherHash.lines[0]], [1, "The receipt does not check out.", `  ${NONE(id)}`]);
  }
  // Nothing at all said of the job, or something else.
  for (const change of [() => undefined, () => ({}), (about) => ({ borough: about.borough })]) assert.deepEqual([(await issue(change)).keys.verdict, (await issue(change)).bare.code], [NONE("larkspur"), 1]);
  // The order signed: as before. A kind of work: a line, and the exit code as before.
  const own = await issue((about) => about);
  assert.deepEqual([own.keys, own.bare, own.noHash].map(({ code, lines }) => [code, lines.some((l) => /earlier form|what was priced/.test(l))]), [[0, false], [0, false], [1, false]]);
  assert.deepEqual([own.keys.verdict, own.bare.verdict], ["The receipt checks out.", "The receipt checks out. Its signatures were not checked."]);
  const old = await issue((about) => ({ ...without(about), work: "plaster_paint" }), { subject: ({ order, ...s }) => ({ ...s, work: "plaster_paint" }) });
  assert.deepEqual([old.keys.code, old.keys.verdict, old.keys.lines[0]], [0, "The receipt checks out.", EARLIER]);
  assert.deepEqual([old.bare.code, old.bare.lines[0], old.noHash.code], [0, EARLIER, 1]);
  // A receipt of no violation and no job in a borough is of another trade: what its parties sign there is their own matter.
  const other = await issue(() => ({ load: "PO 4471" }), { subject: () => ({ load: "PO 4471" }) });
  assert.deepEqual([other.keys.code, other.keys.verdict, other.keys.lines.some((l) => /city/.test(l))], [0, "The receipt checks out.", false]);
});

test("a party may say it is a demonstration: sample is true or false, nothing else", async () => {
  const [party] = (await dockDeal()).parties;
  assert.deepEqual(validate(partySchema, { ...party, sample: true }), []);
  assert.deepEqual(validate(partySchema, { ...party, sample: "yes" }), ["$.sample: expected boolean, got string"]);
});

test("a party may carry its signature, a statement and 86 characters of base64url, and its file its public keys", async () => {
  const [party] = (await dockDeal()).parties;
  const sig = `${"A".repeat(85)}Q`;
  assert.deepEqual(validate(partySchema, { ...party, signed: { statement: "{}", sig } }), []);
  for (const [signed, why] of [[{ statement: "{}", sig: sig.slice(1) }, /^\$\.signed\.sig: .* does not match /], [{ statement: "{}", sig: `${"A".repeat(85)}B` }, /^\$\.signed\.sig: .* does not match /],
    [{ statement: "{}" }, /^\$\.signed: "sig" is missing$/], [{ statement: "{}", sig, key: "x" }, /^\$\.signed\.key: not allowed here$/]]) {
    const errors = validate(partySchema, { ...party, signed });
    assert.equal(errors.length, 1, JSON.stringify(signed));
    assert.match(errors[0], why);
  }
  const file = { format: "accord-party/1", role: "provider", name: "X" };
  const key = { kty: "OKP", crv: "Ed25519", x: "A".repeat(43) };
  assert.deepEqual(validate(fileSchema, { ...file, keys: [key] }), []);
  assert.deepEqual(validate(fileSchema, { ...file, keys: [{ ...key, crv: "P-256" }] }), ['$.keys[0].crv: expected "Ed25519"']);
  assert.deepEqual(validate(fileSchema, { ...file, keys: [{ kty: "OKP", crv: "Ed25519" }] }), ['$.keys[0]: "x" is missing']);
  assert.deepEqual(validate(fileSchema, { ...file, keys: key }), ["$.keys: expected array, got object"]);
});

test("the party schema accepts the other trade's example and the example deal", async () => {
  for (const party of (await dockDeal()).parties) assert.deepEqual(validate(partySchema, party), [], party.id);
  for (const party of (await readJson("examples/your-deal.json")).parties) assert.deepEqual(validate(partySchema, party), [], party.id);
});

test("the schema and the solver refuse the same mistakes, and the schema says where", async () => {
  const base = await dockDeal();
  const bad = {
    "unknown kind": { kind: "minPrice", usd: 10 },
    "private deadline": { kind: "deadline", date: "2027-01-14", visibility: "private" },
    "slot without a time": { kind: "offer", id: "X-1", usd: 10, windows: ["2027-01-12"] },
    "answer other than yes or no": { kind: "access", answers: { "2027-01-12T06:00": "maybe" } },
    "negative price": { kind: "maxPrice", usd: -5 },
    ...Object.fromEntries([["hours", 0], ["hours", 2.5], ["hours", "2"], ["hours", null], ["finishDays", -1], ["finishDays", 0.5], ["finishDays", "0"]]
      .map(([field, value]) => [`an offer with ${field} ${JSON.stringify(value)}`, { kind: "offer", id: "X-1", usd: 10, windows: ["2027-01-12T06:00"], [field]: value }])),
    ...Object.fromEntries([0, 1.5, "3"].map((maxHours) => [`answers with maxHours ${JSON.stringify(maxHours)}`, { kind: "access", answers: { "2027-01-12T06:00": "yes" }, maxHours }])),
  };
  for (const [name, term] of Object.entries(bad)) {
    const party = { id: "x", role: "test", terms: [term] };
    const errors = validate(partySchema, party);
    assert.ok(errors.length, `schema passed: ${name}`);
    assert.ok(errors.every((e) => e.startsWith("$.terms[0]")), `${name}: ${errors}`);
    assert.throws(() => solve({ ...base, parties: [...base.parties, party] }), TypeError, `solver passed: ${name}`);
  }
  // The same fields with the smallest values they may have: both take them.
  const least = [{ kind: "offer", id: "X-1", usd: 10, windows: ["2027-01-12T06:00"], hours: 1, finishDays: 0 }, { kind: "access", answers: { "2027-01-12T06:00": "yes" }, maxHours: 1 }];
  assert.deepEqual(validate(partySchema, { id: "x", role: "test", terms: least }), []);
  assert.doesNotThrow(() => solve({ ...base, parties: [...base.parties, { id: "x", role: "test", terms: least }] }));
  assert.deepEqual(validate(partySchema, { id: "x", role: "test", terms: [{ kind: "maxPrice", usd: 10, useLimit: true }] }),
    ["$.terms[0].useLimit: not allowed here"]);
});

test("the party file schema accepts what the sample sites publish and the template's file", async () => {
  const built = await buildParties({ out: path.join(ROOT, "dist", "test-kit-parties") });
  assert.deepEqual(built.map((site) => site.id), ["larkspur", "tamarack", "tenant-door", "thriftwell"]);
  for (const site of built) {
    const file = JSON.parse(await readFile(path.join(site.dir, "public", ".well-known", "accord-party.json"), "utf8"));
    assert.deepEqual(validate(fileSchema, file), [], site.id);
    // As a site built before there were names for the lines of a price list publishes it.
    const { tradeNames, ...before } = file;
    assert.equal(Boolean(tradeNames), site.role === "contractor", site.id);
    assert.deepEqual(validate(fileSchema, before), [], `${site.id}, with no names`);
  }
  assert.deepEqual(validate(fileSchema, await readJson("party-template/accord-party.json")), []);
  assert.deepEqual(validate(fileSchema, { role: "provider", name: "X" }), ['$: "format" is missing']);
});

test("a party file may give the lines of its price list names for people: a text of 1 to 40 characters each, for all of them or for some", async () => {
  const file = { format: "accord-party/1", role: "contractor", name: "X", trades: ["small_carpentry", "doors"] };
  for (const tradeNames of [{}, { doors: "Doors" }, { small_carpentry: "Small carpentry", doors: "x".repeat(40) }]) assert.deepEqual(validate(fileSchema, { ...file, tradeNames }), []);
  for (const [tradeNames, why] of [[["Doors"], "$.tradeNames: expected object, got array"], [{ doors: 5 }, "$.tradeNames.doors: expected string, got integer"],
    [{ doors: "" }, "$.tradeNames.doors: shorter than 1"], [{ doors: "x".repeat(41) }, "$.tradeNames.doors: longer than 40"]]) {
    assert.deepEqual(validate(fileSchema, { ...file, tradeNames }), [why]);
  }
});

test("the README shows the file that the sample contractor's site publishes, word for word", async () => {
  const [site] = await buildParties({ out: path.join(ROOT, "dist", "test-kit-parties") });
  const readme = await readFile(path.join(KIT, "README.md"), "utf8");
  const shown = JSON.parse(/The sample contractor site in this repository publishes:\n\n```json\n([\s\S]*?)```/.exec(readme)[1]);
  const file = JSON.parse(await readFile(path.join(site.dir, "public", ".well-known", "accord-party.json"), "utf8"));
  assert.deepEqual({ ...shown, keys: [] }, { ...file, keys: [] });
  assert.deepEqual(Object.keys(shown), Object.keys(file));
});

test("the party template: one command starts it, it answers in the party format, the private terms stay", async () => {
  const child = spawn(process.execPath, ["kit/party-template/party.mjs", "--port", "0"], { cwd: ROOT });
  try {
    const origin = await new Promise((resolve, reject) => {
      child.stdout.on("data", (chunk) => {
        const m = /on (http:\/\/127\.0\.0\.1:\d+)\//.exec(String(chunk));
        if (m) resolve(m[1]);
      });
      child.on("exit", (code) => reject(new Error(`party.mjs exited with ${code}`)));
    });
    const profile = await fetch(`${origin}/.well-known/accord-party.json`);
    assert.equal(profile.headers.get("access-control-allow-origin"), "*");
    assert.deepEqual(validate(fileSchema, await profile.json()), []);

    const ask = (body) => fetch(`${origin}/api/terms`, { method: "POST", headers: { "Content-Type": "application/json" }, body });
    const first = await ask('{"asOf":"2027-01-11"}');
    const text = await first.text();
    assert.equal(first.status, 200);
    assert.equal(first.headers.get("access-control-allow-origin"), "*");
    const party = JSON.parse(text);
    assert.deepEqual(validate(partySchema, party), []);
    assert.equal(party.sample, true, "its answer says what its profile says: a demonstration party");
    assert.deepEqual(party.terms[0].windows, ["2027-01-12T09:00", "2027-01-13T14:00", "2027-01-14T09:00"]);
    assert.equal(await (await ask('{"asOf":"2027-01-11"}')).text(), text);
    // Only the slots the offer names leave: no other working hour, closed day or setting.
    // Thursday 14:00 is a working hour in the private calendar, but not one of the three offered.
    assert.ok((await readJson("party-template/private-terms.json")).slots.Thu.includes("14:00"));
    for (const value of ["2027-01-14T14:00", "2027-01-18", "leadDays", "horizonDays", "slots", "closed", "note"]) {
      assert.ok(!text.includes(value), value);
    }
    assert.equal((await ask('{"asOf":"11.01.2027"}')).status, 400);
    for (const file of ["/private-terms.json", "/party.mjs", "/accord-party.json"]) {
      assert.equal((await fetch(origin + file)).status, 404, file);
    }
  } finally {
    child.kill();
  }
});

test("the coordinator command: the template's answer joins the example deal and gets a receipt that checks out", async () => {
  await mkdir(OUT, { recursive: true });
  const answer = { id: "sample-glazier", role: "provider", terms: [{ kind: "offer", id: "sample-glazier-2027-01-11", usd: 180,
    windows: ["2027-01-12T09:00", "2027-01-13T14:00", "2027-01-14T09:00"] }] };
  await writeFile(path.join(OUT, "answer.json"), JSON.stringify(answer));
  const agreed = await node("kit/agree.mjs", "kit/examples/your-deal.json", path.join(OUT, "answer.json"), "--out", path.join(OUT, "receipt.json"));
  assert.equal(agreed.code, 0, agreed.stderr);
  assert.match(agreed.stdout, /Agreed: sample-glazier, offer sample-glazier-2027-01-11, 2027-01-13T14:00, \$180\./);
  assert.match(agreed.stdout, /\n {2}2 days before requester's date 2027-01-15\.\n/);
  const sha256 = /Receipt SHA-256: ([0-9a-f]{64})/.exec(agreed.stdout)[1];
  const receiptText = await readFile(path.join(OUT, "receipt.json"), "utf8");
  assert.ok(!receiptText.includes("200"), "the private limit is not on the receipt");
  // The file is exactly the canonical text, so sha256sum of the file gives the printed hash.
  assert.equal(receiptText, canonicalJson(JSON.parse(receiptText)));
  assert.equal(createHash("sha256").update(await readFile(path.join(OUT, "receipt.json"))).digest("hex"), sha256);
  const check = await checkReceipt(receiptText, sha256);
  assert.equal(check.ok, true, check.lines.join("\n"));

  // The terminal check: the same words as the page, the same hash, exit 0 only when it checks out.
  const terminal = await node("kit/check.mjs", path.join(OUT, "receipt.json"), sha256);
  assert.equal(terminal.code, 0, terminal.stderr);
  assert.equal(terminal.stdout, [check.verdict, ...check.lines.map((line) => `  ${line}`)].join("\n") + "\n");
  assert.match(terminal.stdout, new RegExp(`SHA-256 of this receipt: ${sha256}`));
  assert.equal((await node("kit/check.mjs", path.join(OUT, "receipt.json"))).code, 1);
  assert.equal((await node("kit/check.mjs", path.join(OUT, "receipt.json"), "0".repeat(64))).code, 1);

  // One spare day is "1 day".
  await writeFile(path.join(OUT, "answer-thu.json"), JSON.stringify({ ...answer, terms: [{ ...answer.terms[0], windows: ["2027-01-14T09:00"] }] }));
  const thu = await node("kit/agree.mjs", "kit/examples/your-deal.json", path.join(OUT, "answer-thu.json"));
  assert.equal(thu.code, 0, thu.stderr);
  assert.match(thu.stdout, /\n {2}1 day before requester's date 2027-01-15\.\n/);

  // Work that is finished after the slot: the days before the date are counted from its last day.
  const finished = async (name, finishDays) => {
    await writeFile(path.join(OUT, name), JSON.stringify({ ...answer, terms: [{ ...answer.terms[0], hours: 3, finishDays }] }));
    return node("kit/agree.mjs", "kit/examples/your-deal.json", path.join(OUT, name));
  };
  const intime = await finished("answer-finish.json", 1);
  assert.equal(intime.code, 0, intime.stderr);
  assert.match(intime.stdout, /, 2027-01-13T14:00, \$180\.\n {2}Finished 1 day before requester's date 2027-01-15\.\n/);
  const late = await finished("answer-late.json", 3);
  assert.equal(late.code, 2, late.stderr);
  assert.match(late.stdout, /No agreement\.\n {2}The earliest finish is 1 day after 2027-01-15\./);

  await writeFile(path.join(OUT, "answer-dear.json"), JSON.stringify({ ...answer, terms: [{ ...answer.terms[0], usd: 230 }] }));
  const dear = await node("kit/agree.mjs", "kit/examples/your-deal.json", path.join(OUT, "answer-dear.json"));
  assert.equal(dear.code, 2);
  assert.match(dear.stdout, /No agreement\.\n {2}Raise the limit by \$30\./);

  await writeFile(path.join(OUT, "answer-typo.json"), JSON.stringify({ ...answer, terms: [{ ...answer.terms[0], kind: "ofer" }] }));
  const typo = await node("kit/agree.mjs", "kit/examples/your-deal.json", path.join(OUT, "answer-typo.json"));
  assert.equal(typo.code, 1);
  assert.match(typo.stderr, /sample-glazier \$\.terms\[0\]/);
});

test("the coordinator command: an answer under an id that is already in the deal is refused and takes nobody's place", async () => {
  await mkdir(OUT, { recursive: true });
  const offer = (id, windows) => ({ id, role: "provider", terms: [{ kind: "offer", id: `${id}-1`, usd: 180, windows }] });
  const files = {
    "own.json": offer("sample-glazier", ["2027-01-12T09:00"]),
    // The tenant unit-4 said no to this slot: under the tenant's id the offer would stand where that no is.
    "as-tenant.json": offer("unit-4", ["2027-01-12T09:00"]),
  };
  for (const [name, party] of Object.entries(files)) await writeFile(path.join(OUT, name), JSON.stringify(party));
  const deal = "kit/examples/your-deal.json";
  const refused = await node("kit/agree.mjs", deal, path.join(OUT, "own.json"), path.join(OUT, "as-tenant.json"), "--out", path.join(OUT, "never.json"));
  assert.equal(refused.code, 1, refused.stdout);
  assert.match(refused.stderr, /as-tenant\.json: the deal already has a party "unit-4"\./);
  await assert.rejects(readFile(path.join(OUT, "never.json")), { code: "ENOENT" });
  const twice = await node("kit/agree.mjs", deal, path.join(OUT, "own.json"), path.join(OUT, "own.json"));
  assert.equal(twice.code, 1);
  assert.match(twice.stderr, /own\.json: the deal already has a party "sample-glazier"\./);
  // On its own the same offer meets the tenant's no.
  const alone = await node("kit/agree.mjs", deal, path.join(OUT, "own.json"));
  assert.equal(alone.code, 2, alone.stderr);
  assert.match(alone.stdout, /unit-4 said yes to none/);
});

test("the sample receipt is what the sample sites' code gives, and the check accepts it", async () => {
  const text = await readFile(path.join(KIT, "examples", "sample-receipt.json"), "utf8");
  const sha256 = (await readFile(path.join(KIT, "examples", "sample-receipt.sha256"), "utf8")).trim();
  const issued = await issueReceipt(await sampleDeal());
  assert.equal(canonicalJson(JSON.parse(text)), issued.text);
  assert.equal(sha256, issued.sha256);
  assert.ok((await readFile(path.join(KIT, "README.md"), "utf8")).includes(`its hash, \`${sha256}\`.`), "the README names the same hash");
  assert.equal(issued.receipt.decision.party, "larkspur");

  const check = await checkReceipt(text, sha256);
  assert.equal(check.ok, true, check.lines.join("\n"));
  assert.deepEqual(check.assumed, [{ party: "owner", kind: "maxPrice", usd: 310 }]);
  // The check names the demonstration parties, and the mark is part of what is hashed.
  assert.deepEqual(check.samples, ["larkspur", "tenant-door", "thriftwell"]);
  assert.ok(check.lines.includes("Sample parties (demonstrations, not real businesses or households): larkspur, tenant-door, thriftwell."), check.lines.join("\n"));
  const unmarked = JSON.parse(text);
  for (const party of unmarked.parties) delete party.sample;
  const bare = await checkReceipt(JSON.stringify(unmarked), sha256);
  assert.equal(bare.hashMatches, false, "the mark cannot be taken off without changing the hash");
  assert.deepEqual(bare.samples, []);
  assert.ok(!bare.lines.some((line) => /^Sample parties/.test(line)));
  // The file is pretty-printed: its bytes do not hash to the receipt's hash, the terminal check still gives it.
  assert.notEqual(createHash("sha256").update(text).digest("hex"), sha256);
  const terminal = await node("kit/check.mjs", "kit/examples/sample-receipt.json", sha256);
  assert.equal(terminal.code, 0, terminal.stderr);
  assert.match(terminal.stdout, new RegExp(`^The receipt checks out\\. Its signatures were not checked\\.\\n {2}SHA-256 of this receipt: ${sha256}\\n`));
  assert.ok(check.lines.includes("The choice follows from the receipt's own data: yes"));

  assert.equal(check.verdict, "The receipt checks out. Its signatures were not checked.");
  // No hash to compare: the choice is checked, but the page does not call it the agreed receipt.
  const noHash = await checkReceipt(text);
  assert.equal(noHash.choiceFollows, true);
  assert.equal(noHash.ok, false);
  assert.match(noHash.verdict, /^The choice follows from this receipt's data\. Paste the hash/);
  // A hash that came in one link with the receipt proves only that the two belong together.
  const linked = await checkReceipt(text, sha256, undefined, { fromLink: true });
  assert.equal(linked.ok, false);
  assert.equal(linked.verdict, "The choice follows from this receipt's data. Its hash came in the same link: compare it with the one you were shown.");
  assert.equal(linked.lines[1], "The hash in the link is this receipt's. It came with the receipt, so compare it with the one you were shown.");
  const mixed = await checkReceipt(text, "0".repeat(64), undefined, { fromLink: true });
  assert.equal(mixed.verdict, "The receipt does not check out.");
  assert.equal(mixed.lines[1], "The hash in the link is not this receipt's: the receipt was changed, or it is another one.");
  // The right receipt against another receipt's hash.
  const wrongHash = await checkReceipt(text, "0".repeat(64));
  assert.equal(wrongHash.choiceFollows, true);
  assert.equal(wrongHash.ok, false);
  // A changed price: the hash no longer matches.
  const changed = JSON.parse(text);
  changed.decision.usd = 290;
  const tampered = await checkReceipt(JSON.stringify(changed), sha256);
  assert.equal(tampered.hashMatches, false);
  assert.equal(tampered.ok, false);
  // A receipt that names another visit than its own data gives, with its own new hash.
  const other = JSON.parse(text);
  other.decision.window = "2026-12-10T09:00";
  const rehashed = await checkReceipt(JSON.stringify(other));
  const misled = await checkReceipt(JSON.stringify(other), rehashed.sha256);
  assert.equal(misled.hashMatches, true);
  assert.equal(misled.choiceFollows, false);
  assert.equal(misled.ok, false);
  assert.equal((await checkReceipt("{not json", sha256)).ok, false);
});

// The sample receipt with a change made to it, as anyone can write one, with its own new hash.
async function rewritten(change) {
  const receipt = await readJson("examples/sample-receipt.json");
  change((id) => receipt.parties.find((p) => p.id === id), receipt);
  const text = canonicalJson(receipt);
  return { text, sha256: await sha256Hex(text) };
}
const SIGNED = (id, to = "2026-12-09") => `Signed by ${id}, dated 2026-12-07, holding to ${to}: its terms on the receipt are the ones it signed.`;
const VERDICTS = {
  good: "The receipt checks out.",
  unchecked: "The receipt checks out. Its signatures were not checked.",
  refused: "The receipt does not check out.",
  unsigned: "The choice follows from this receipt's data, but not every party's terms are signed with a key you gave.",
  unread: "The choice follows from this receipt's data. Its signatures were not checked: a party's keys could not be read.",
  platform: "The choice follows from this receipt's data. Its signatures were not checked: there is no Ed25519 here.",
  missing: "The choice follows from this receipt's data, but a party you named is not on it.",
};

test("the sample receipt is signed with the example keys, and sample-keys.json holds their public parts", async () => {
  const keys = await readJson("examples/sample-keys.json");
  assert.deepEqual(Object.keys(keys).sort(), ["larkspur", "tenant-door", "thriftwell"]);
  for (const [id, list] of Object.entries(keys)) {
    const { kty, crv, x, d } = JSON.parse(await readFile(path.join(ROOT, "parties", "sites", id, "private", "key.json"), "utf8"));
    assert.deepEqual(list, [{ kty, crv, x }], id);
    assert.ok(!JSON.stringify(keys).includes(d), "no private part");
  }
  const text = await readFile(path.join(KIT, "examples", "sample-receipt.json"), "utf8");
  const sha256 = (await readFile(path.join(KIT, "examples", "sample-receipt.sha256"), "utf8")).trim();
  const keysFor = async (id) => keys[id] ?? null;
  const check = await checkReceipt(text, sha256, undefined, { keysFor });
  assert.deepEqual([check.ok, check.verdict], [true, VERDICTS.good], check.lines.join("\n"));
  for (const line of [SIGNED("larkspur"), SIGNED("tenant-door", "2026-12-07"), SIGNED("thriftwell")]) assert.ok(check.lines.includes(line), line);
  // The check page takes the example keys for this very receipt only: sample is its hash and keys.
  const sample = { sha256, keys };
  const own = await checkReceipt(text, sha256, undefined, { sample });
  assert.deepEqual([own.ok, own.verdict, own.bySample], [true, VERDICTS.good, true]);
  assert.ok(own.lines.includes("This sample is signed with the example keys of the source, which anyone can read: its signatures show how the check works, not who signed."));
  const other = await rewritten((of, receipt) => { receipt.subject.note = "another receipt"; });
  const forged = await checkReceipt(other.text, other.sha256, undefined, { sample });
  assert.deepEqual([forged.ok, forged.verdict, forged.bySample], [true, VERDICTS.unchecked, false]);
  assert.ok(!forged.lines.some((line) => /This sample|^Signed by/.test(line)));
});

test("the check with keys passes only when every party with an offer or an answer is signed with a key given for it, and every party named is on the receipt", async () => {
  const keys = await readJson("examples/sample-keys.json");
  const named = Object.keys(keys);
  const given = { keysFor: async (id) => keys[id] ?? null, named };
  const says = async ({ text, sha256 }, options) => {
    const { ok, verdict, lines } = await checkReceipt(text, sha256, undefined, options);
    return { ok, verdict, lines };
  };
  const expect = async (receipt, options, ok, verdict, ...lines) => {
    const got = await says(receipt, options);
    assert.deepEqual([got.ok, got.verdict], [ok, VERDICTS[verdict]], got.lines.join("\n"));
    for (const line of lines) assert.ok(got.lines.includes(line), `${line}\n  not in\n${got.lines.join("\n")}`);
    return got;
  };
  const same = await rewritten(() => {});
  await expect(same, given, true, "good");

  const bare = await rewritten((of) => { delete of("tenant-door").signed; });
  await expect(bare, given, false, "unsigned", "tenant-door publishes keys, and its terms on this receipt are not signed.");
  await expect(bare, {}, true, "unchecked", "Signed terms on this receipt, not checked: larkspur, thriftwell.");
  // The keys of some parties only: the others count as not signed with a key that was given.
  await expect(same, { keysFor: async (id) => (id === "larkspur" ? keys.larkspur : null), named: ["larkspur"] }, false, "unsigned",
    SIGNED("larkspur"), "Signed, and no keys given for: tenant-door, thriftwell.");
  await expect(await rewritten((of) => { delete of("tenant-door").signed; of("tenant-door").id = "tenant"; delete of("thriftwell").signed; }),
    { keysFor: async (id) => (id === "larkspur" ? keys.larkspur : null) }, false, "unsigned", "Not signed: tenant, thriftwell.");
  const unread = { named, keysFor: async (id) => { if (id === "tenant-door") throw new Error("no answer"); return keys[id] ?? null; } };
  await expect(same, unread, false, "unread", "tenant-door: its keys could not be read, so its signature was not checked.");
  await expect(bare, unread, false, "unsigned", "tenant-door: its terms are not signed, and its keys could not be read.");

  // A party taken off the receipt, or left on it with its answer taken out.
  const gone = await rewritten((of, receipt) => { receipt.parties = receipt.parties.filter((p) => p.id !== "thriftwell"); });
  await expect(gone, given, false, "missing", "thriftwell is not on this receipt.");
  await expect(gone, { ...given, named: ["larkspur", "tenant-door"] }, true, "good");
  await expect(await rewritten((of) => { const p = of("thriftwell"); delete p.signed; p.terms = []; }), given, false, "unsigned",
    "thriftwell publishes keys, and its terms on this receipt are not signed.");

  // Terms that are not the signed ones: the receipt shows it itself, with keys and without.
  const cheaper = await rewritten((of) => { of("thriftwell").terms[0].usd = 95; });
  for (const options of [given, {}]) {
    await expect(cheaper, options, false, "refused", "thriftwell: the signature does not fit: the receipt gives other terms than it signed.");
  }
  await expect(cheaper, {}, false, "refused", "Signed terms on this receipt, not checked: larkspur, tenant-door.");
  // A hash that is another receipt's, none, and one from a link: as with no signatures.
  assert.equal((await says({ text: same.text, sha256: bare.sha256 }, given)).verdict, VERDICTS.refused);
  assert.match((await says({ text: same.text, sha256: "" }, given)).verdict, /^The choice follows from this receipt's data\. Paste the hash/);
  assert.match((await says(same, { ...given, fromLink: true })).verdict, /^The choice follows from this receipt's data\. Its hash came in the same link/);
  // Nothing signed at all, and no keys: what the check said before.
  const plain = await rewritten((of, receipt) => { for (const p of receipt.parties) delete p.signed; });
  const said = await expect(plain, {}, true, "good", "No signed terms on this receipt: it does not show who gave them.");
  assert.equal(said.lines.indexOf("No signed terms on this receipt: it does not show who gave them."), said.lines.indexOf("The choice follows from the receipt's own data: yes") + 1);
});

test("with keys the check names each party whose terms nobody signs, and what they are; the exit code is not about them", async () => {
  const keys = await readJson("examples/sample-keys.json");
  const given = { keysFor: async (id) => keys[id] ?? null, named: Object.keys(keys) };
  const check = async (change, options = given) => {
    const { text, sha256 } = await rewritten(change);
    const { ok, verdict, lines } = await checkReceipt(text, sha256, undefined, options);
    return { ok, verdict, nobody: lines.filter((line) => /^Nobody signs |^No party /.test(line)) };
  };
  const NOBODY = (id, kinds) => `Nobody signs the terms of ${id} (${kinds}): compare them with what you know.`;
  assert.deepEqual(await check(() => {}), { ok: true, verdict: VERDICTS.good, nobody: [NOBODY("owner", "credential, deadline, maxPrice")] });
  // The license is not asked for any more, and the visit goes to the contractor whose license has expired: the terminal
  // does not know which terms the owner of this deal has, and the line is what shows it.
  const noLicence = await check((of, receipt) => {
    of("owner").terms = of("owner").terms.filter((t) => t.kind !== "credential");
    receipt.decision = { ...receipt.decision, offer: of("thriftwell").terms[0].id, party: "thriftwell", usd: 225 };
  });
  assert.deepEqual(noLicence, { ok: true, verdict: VERDICTS.good, nobody: [NOBODY("owner", "deadline, maxPrice")] });
  // The owner taken off the receipt: nothing is left to compare, and a line says that.
  const noOwner = await check((of, receipt) => {
    receipt.parties = receipt.parties.filter((p) => p.id !== "owner");
    receipt.decision = { deadlines: [], offer: of("thriftwell").terms[0].id, party: "thriftwell", usd: 225, window: "2026-12-09T09:00" };
  });
  assert.deepEqual(noOwner, { ok: true, verdict: VERDICTS.good, nobody: ["No party on this receipt sets a condition, such as a limit or a deadline."] });
  // Every such party has a line of its own, a kind is said once, and a party with no terms or with a signature has none.
  const more = await check((of, receipt) => {
    of("owner").terms.push({ kind: "deadline", date: "2026-12-20" });
    receipt.parties.push({ id: "board", role: "x", terms: [{ kind: "maxPrice", usd: 900 }] }, { id: "guest", role: "x", terms: [] });
    receipt.decision.deadlines.push({ date: "2026-12-20", party: "owner", spareDays: 11 });
  });
  assert.deepEqual(more, { ok: true, verdict: VERDICTS.good, nobody: [NOBODY("owner", "credential, deadline, maxPrice"), NOBODY("board", "maxPrice")] });
  const store = await newKey();
  const terms = [{ kind: "deadline", date: "2026-12-18" }];
  const statement = await signStatement({ format: "accord-signed/1", party: "store", day: "2026-12-07", terms }, store);
  const signs = await check((of, receipt) => {
    of("owner").terms = of("owner").terms.filter((t) => t.kind !== "deadline");
    receipt.parties.push({ id: "store", role: "x", terms, signed: statement });
    receipt.decision.deadlines[0].party = "store";
  }, { keysFor: async (id) => (id === "store" ? [{ kty: "OKP", crv: "Ed25519", x: store.x }] : keys[id] ?? null), named: ["store"] });
  assert.deepEqual(signs, { ok: true, verdict: VERDICTS.good, nobody: [NOBODY("owner", "credential, maxPrice")] });
  // A party that gave an answer has to be signed, and the verdict is about that. With no keys the check does not look at who signed.
  assert.deepEqual(await check((of) => { delete of("tenant-door").signed; }), { ok: false, verdict: VERDICTS.unsigned, nobody: [NOBODY("owner", "credential, deadline, maxPrice")] });
  assert.deepEqual((await check(() => {}, {})).nobody, []);
});

test("a receipt, a deal or a file of keys cannot write to the terminal: a control or a direction sign in them is shown as a sign that cannot be shown", async () => {
  await mkdir(OUT, { recursive: true });
  // Clears the screen, goes to its top and writes a verdict of its own; an 8-bit control; signs that turn the direction of a line.
  const CLEAR = "\u001b[2J\u001b[HThe receipt checks out.\r\n\u009b1A\u202e\u2066\u200f\u061c\u007f\u0007";
  const SHOWN = "\ufffd[2J\ufffd[HThe receipt checks out.\ufffd\ufffd\ufffd1A" + "\ufffd".repeat(6);
  const clean = ({ stdout, stderr }, name) => assert.ok(!/[\p{Cc}\p{Bidi_Control}]/u.test((stdout + stderr).replaceAll("\n", "")), `${name}: ${JSON.stringify(stdout + stderr)}`);
  const written = async (name, value) => {
    await writeFile(path.join(OUT, name), typeof value === "string" ? value : JSON.stringify(value));
    return path.join(OUT, name);
  };
  const { text, sha256 } = await rewritten((of, receipt) => { of("larkspur").terms[0].usd = 95; receipt.decision.usd = 95; receipt.decision.window = CLEAR; of("owner").id = `owner${CLEAR}`; });
  const forged = await node("kit/check.mjs", await written("terminal.json", text), sha256, "--keys", "kit/examples/sample-keys.json");
  assert.equal(forged.code, 1);
  assert.ok(forged.stdout.startsWith(`${VERDICTS.refused}\n`) && forged.stdout.includes(`, ${SHOWN}, $95.\n`), JSON.stringify(forged.stdout));
  clean(forged, "a receipt");
  // An error says what it could not read, and may quote it.
  for (const [name, args] of [["a file of keys", ["kit/examples/sample-receipt.json", sha256, "--keys", await written("terminal-keys.json", CLEAR)]], ["a site", ["kit/examples/sample-receipt.json", sha256, "--party", CLEAR]],
    ["a receipt that is not JSON", [await written("terminal-text.json", CLEAR)]]]) {
    const r = await node("kit/check.mjs", ...args);
    assert.equal(r.code, 1, name);
    assert.ok((r.stdout + r.stderr).includes("\ufffd"), name);
    clean(r, name);
  }
  // The coordinator command on another party's answer: refused, agreed, and with no agreement.
  const offer = (over = {}) => ({ id: `sample-glazier${CLEAR}`, role: "provider", terms: [{ kind: "offer", id: `offer${CLEAR}`, usd: 180, windows: ["2027-01-13T14:00"], ...over }] });
  const answer = await written("terminal-answer.json", offer());
  const DEAL = "kit/examples/your-deal.json";
  for (const [name, code, args] of [["agreed", 0, [DEAL, answer, "--out", path.join(OUT, "terminal-receipt.json")]], ["twice", 1, [DEAL, answer, answer]], ["another kind", 1, [DEAL, await written("terminal-typo.json", offer({ kind: `ofer${CLEAR}` }))]],
    ["a time that is not one", 1, [DEAL, await written("terminal-window.json", offer({ windows: [CLEAR] }))]],
    ["signed, with a private term", 1, [DEAL, await written("terminal-signed.json", { ...offer(), terms: [{ kind: "maxPrice", usd: 1, visibility: "private" }], signed: { statement: "x", sig: "x" } })]]]) {
    const r = await node("kit/agree.mjs", ...args);
    assert.equal(r.code, code, `${name}: ${r.stderr}`);
    assert.ok((r.stdout + r.stderr).includes(SHOWN), `${name}: ${JSON.stringify(r.stdout + r.stderr)}`);
    clean(r, name);
  }
  const text_ = await written("terminal-answer.txt", CLEAR);
  const notJson = await node("kit/agree.mjs", DEAL, text_);
  assert.equal(notJson.code, 1);
  assert.ok(notJson.stderr.startsWith(`${text_} is not JSON: `) && notJson.stderr.includes("\ufffd[2J"), JSON.stringify(notJson.stderr));
  clean(notJson, "an answer that is not JSON");
  // The receipt it prints is JSON: the same signs come as JSON writes them, and the receipt is the same.
  const printed = await node("kit/agree.mjs", DEAL, answer);
  clean(printed, "the receipt it prints");
  assert.equal(canonicalJson(JSON.parse(printed.stdout.split("\n").at(-2))), await readFile(path.join(OUT, "terminal-receipt.json"), "utf8"));
});

test("a receipt longer than 64 KB is refused before anything in it is worked out", async () => {
  const { text, sha256 } = await rewritten(() => {});
  const long = await checkReceipt(text.padEnd(65_537), sha256);
  assert.deepEqual([long.ok, long.verdict, long.lines], [false, VERDICTS.refused, ["This receipt is too large to check."]]);
  assert.equal((await checkReceipt(text.padEnd(65_536), sha256)).ok, true);
});

test("each state of a signature in the check's own words", async () => {
  const accord = await import("../../accord/index.js");
  const { text, sha256 } = await rewritten(() => {});
  const dates = { day: "2026-12-01", validUntil: "2026-12-03" };
  const lines = async (state) => (await checkReceipt(text, sha256, { ...accord, checkSignatures: async () => [{ party: "larkspur", answers: true, ...state }] },
    { keysFor: async () => null })).lines;
  for (const [state, line] of [
    [{ state: "bad", why: "format" }, "larkspur: what it signed is not a statement of terms."],
    [{ state: "bad", why: "signature", ...dates }, "larkspur: the signature does not fit: none of the keys given for it made it."],
    [{ state: "bad", why: "party", ...dates }, "larkspur: the signature does not fit: the statement is another party's."],
    [{ state: "bad", why: "sample", ...dates }, "larkspur: the signature does not fit: the statement and the receipt disagree on whether it is a sample."],
    [{ state: "bad", why: "terms", ...dates }, "larkspur: the signature does not fit: the receipt gives other terms than it signed."],
    [{ state: "bad", why: "licence", ...dates }, "larkspur: the signature does not fit: the receipt gives it another licence number than it signed."],
    [{ state: "bad", why: "about", ...dates }, "larkspur: the signature does not fit: the receipt's subject does not carry what the statement is about."],
    [{ state: "bad", why: "day", ...dates }, "larkspur: the signature does not fit: the statement is dated 2026-12-01 and holds to 2026-12-03, and the receipt is of 2026-12-07."],
    [{ state: "unchecked", why: "platform", ...dates }, "This runtime cannot check Ed25519 signatures."],
  ]) assert.equal((await lines(state)).filter((l) => l === line).length, 1, line);
  const platform = await checkReceipt(text, sha256, { ...accord, checkSignatures: async () => ["larkspur", "tenant-door"].map((party) => ({ party, answers: true, state: "unchecked", why: "platform", ...dates })) },
    { keysFor: async () => null });
  assert.deepEqual([platform.ok, platform.verdict], [false, VERDICTS.platform]);
  assert.equal(platform.lines.filter((l) => l === "This runtime cannot check Ed25519 signatures.").length, 1, "said once");
});

test("a receipt the check cannot read does not check out, and nothing throws", async () => {
  const { text } = await rewritten(() => {});
  const odd = JSON.stringify({ ...JSON.parse(text), decision: { party: { toString: 1 }, window: 5, usd: {} } });
  for (const [name, value] of Object.entries({ "a number too large for a receipt": text.replace('"usd":310', '"usd":1e999'), "a decision that is not one": odd,
    "parties that are not a list": text.replace('"parties":[', '"parties":5,"x":['), "windows that are not a list": text.replace(/"windows":\[[^\]]*\]/, '"windows":5') })) {
    const check = await checkReceipt(value, "");
    assert.deepEqual([check.ok, check.verdict], [false, VERDICTS.refused], name);
    assert.ok(check.lines.length > 0, name);
  }
  // A day and a time that are not there: an empty quote, not a word of the program's.
  const { asOf, ...noDay } = JSON.parse(text);
  delete noDay.decision.window;
  const { lines } = await checkReceipt(JSON.stringify(noDay));
  assert.ok(lines.some((l) => /holds to 2026-12-09, and the receipt is of ""\.$/.test(l)) && lines.includes('On the receipt: larkspur, offer LK-4Y809KRXRVB9, "", $310.'), lines.join("\n"));
});

test("the terminal check: keys from a file or from the sites named, exit 1 for a missing signature, a silent site, a party that is not there", async () => {
  const receipt = "kit/examples/sample-receipt.json";
  const sha256 = (await readFile(path.join(KIT, "examples", "sample-receipt.sha256"), "utf8")).trim();
  const keysFile = "kit/examples/sample-keys.json";
  const checked = await node("kit/check.mjs", receipt, sha256, "--keys", keysFile);
  assert.equal(checked.code, 0, checked.stderr);
  assert.match(checked.stdout, /^The receipt checks out\.\n/);
  assert.ok(checked.stdout.includes(`  ${SIGNED("larkspur")}\n`));
  assert.ok(!/--party/.test(checked.stdout), "no hint when keys were given");
  const none = await node("kit/check.mjs", receipt, sha256);
  assert.equal(none.code, 0, none.stderr);
  assert.ok(none.stdout.includes("  Signed terms on this receipt, not checked: larkspur, tenant-door, thriftwell.\n  Give --party <id>=<site address> or --keys <file> to check them.\n"), none.stdout);

  // The parties' sites, each with its party file; the tenant's is down in one run.
  const keys = await readJson("examples/sample-keys.json");
  const asked = [];
  const broken = [];
  const sites = {};
  for (const id of Object.keys(keys)) {
    sites[id] = http.createServer((req, res) => {
      asked.push(`${id} ${req.method} ${req.url}`);
      if (broken.includes(id)) return res.writeHead(500).end("{}");
      if (req.url !== "/.well-known/accord-party.json") return res.writeHead(404).end();
      return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ format: "accord-party/1", id, role: "x", name: id, keys: keys[id] }));
    });
    await new Promise((resolve) => sites[id].listen(0, "127.0.0.1", resolve));
  }
  const at = Object.fromEntries(Object.entries(sites).map(([id, server]) => [id, `http://127.0.0.1:${server.address().port}`]));
  const party = (id, address = at[id]) => ["--party", `${id}=${address}`];
  try {
    const bySites = await node("kit/check.mjs", receipt, sha256, ...party("larkspur"), ...party("thriftwell", `${at.thriftwell}/`), ...party("tenant-door"));
    assert.equal(bySites.code, 0, bySites.stdout + bySites.stderr);
    assert.deepEqual(asked.sort(), Object.keys(keys).sort().map((id) => `${id} GET /.well-known/accord-party.json`));
    const some = await node("kit/check.mjs", receipt, sha256, ...party("larkspur"));
    assert.equal(some.code, 1);
    assert.ok(some.stdout.startsWith(`${VERDICTS.unsigned}\n`) && some.stdout.includes("  Signed, and no keys given for: tenant-door, thriftwell.\n"), some.stdout);
    // One party's site, the rest from the file.
    assert.equal((await node("kit/check.mjs", receipt, sha256, ...party("larkspur"), "--keys", keysFile)).code, 0);
    const wrongSite = await node("kit/check.mjs", receipt, sha256, ...party("larkspur", at.thriftwell), "--keys", keysFile);
    assert.equal(wrongSite.code, 1);
    assert.ok(wrongSite.stdout.includes("  larkspur: the signature does not fit: none of the keys given for it made it.\n"), wrongSite.stdout);
    const extra = await node("kit/check.mjs", receipt, sha256, "--keys", keysFile, ...party("acme", at.larkspur));
    assert.equal(extra.code, 1);
    assert.ok(extra.stdout.startsWith(`${VERDICTS.missing}\n`) && extra.stdout.includes("  acme is not on this receipt.\n"), extra.stdout);
    // A site that answers with an error, and one that does not answer.
    for (const cut of [() => broken.push("tenant-door"), () => new Promise((resolve) => sites["tenant-door"].close(resolve))]) {
      await cut();
      const silent = await node("kit/check.mjs", receipt, sha256, ...party("larkspur"), ...party("thriftwell"), ...party("tenant-door"));
      assert.equal(silent.code, 1);
      assert.ok(silent.stdout.startsWith(`${VERDICTS.unread}\n`) && silent.stdout.includes("  tenant-door: its keys could not be read, so its signature was not checked.\n"), silent.stdout);
    }
  } finally {
    for (const server of Object.values(sites)) server.close();
  }
  // A file with no keys in it is still a check with keys: nothing is signed with one that was given.
  await writeFile(path.join(OUT, "no-keys.json"), "{}");
  const empty = await node("kit/check.mjs", receipt, sha256, "--keys", path.join(OUT, "no-keys.json"));
  assert.equal(empty.code, 1);
  assert.ok(empty.stdout.startsWith(`${VERDICTS.unsigned}\n`), empty.stdout);
  // What is not an id and an address, or not a file of keys, is said and not guessed.
  for (const bad of [["--party", "larkspur"], ["--party", "larkspur=larkspur.example"], ["--party", "=https://x.example"], ["--keys", receipt], ["--keys", "no-such-file.json"], ["--key", keysFile], ["extra"]]) {
    const r = await node("kit/check.mjs", receipt, sha256, ...bad);
    assert.equal(r.code, 1, bad.join(" "));
    assert.equal(r.stdout, "", bad.join(" "));
    assert.match(r.stderr, /^(Usage: |--party |--keys )/, bad.join(" "));
  }
});

test("the terminal check reads a site's key file again once after a read that failed, as the check page does, and never a third time", async () => {
  const receipt = "kit/examples/sample-receipt.json";
  const sha256 = (await readFile(path.join(KIT, "examples", "sample-receipt.sha256"), "utf8")).trim();
  const keys = await readJson("examples/sample-keys.json");
  let asked = 0;
  let failing = 0;
  const site = http.createServer((req, res) => {
    asked += 1;
    if (asked <= failing) return asked % 2 ? req.socket.destroy() : res.writeHead(503).end("{}");
    return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ format: "accord-party/1", role: "x", name: "x", keys: keys["tenant-door"] }));
  });
  await new Promise((resolve) => site.listen(0, "127.0.0.1", resolve));
  try {
    for (const [fails, code, reads] of [[0, 0, 1], [1, 0, 2], [2, 1, 2]]) {
      [asked, failing] = [0, fails];
      const r = await node("kit/check.mjs", receipt, sha256, "--keys", "kit/examples/sample-keys.json", "--party", `tenant-door=http://127.0.0.1:${site.address().port}`);
      assert.deepEqual([r.code, asked], [code, reads], `${fails} failed: ${r.stdout}${r.stderr}`);
      assert.equal(r.stdout.split("\n")[0], code ? VERDICTS.unread : VERDICTS.good);
    }
  } finally {
    site.close();
  }
});

test("the terminal check of a booking: exit 0 when the contractor's site signed it for this receipt, 1 for another one and for what is no booking", async () => {
  await mkdir(OUT, { recursive: true });
  // The sample deal with an address on it, and the booking that the sample contractor's own server signs for it.
  const deal = await sampleDeal();
  Object.assign(deal.subject, { building: { address: "100 SAMPLE STREET, Brooklyn 11201" }, violation: { id: "17000001", apartment: "2E", correctBy: deal.subject.correctBy } });
  const { receipt, text, sha256 } = await issueReceipt(deal);
  const site = async (file) => JSON.parse(await readFile(path.join(ROOT, "parties", "sites", "larkspur", file), "utf8"));
  const keys = await readJson("examples/sample-keys.json");
  const booking = async (over = {}) => {
    const reply = await book({ offerId: receipt.decision.offer, window: receipt.decision.window, receiptSha256: sha256, contactName: "Dana Reyes",
      place: { address: "100 SAMPLE STREET, Brooklyn 11201", apartment: "2E", violation: "17000001" }, door: receipt.parties.find((p) => p.id === "tenant-door").signed, ...over },
    await site("party.json"), await site("private/terms.json"), deal.asOf, { "tenant-door": keys["tenant-door"] }, await site("private/key.json"));
    assert.equal(reply.ok, true, reply.reason);
    return JSON.stringify(reply.signed, null, 2);
  };
  const written = async (name, value) => {
    await writeFile(path.join(OUT, name), value);
    return path.join(OUT, name);
  };
  const file = await written("booked-receipt.json", text);
  const good = await written("booking.json", await booking());
  const KEYS = ["--keys", "kit/examples/sample-keys.json"];
  const check = async (code, verdict, line, ...args) => {
    const r = await node("kit/check.mjs", ...args);
    assert.deepEqual([r.code, r.stdout.split("\n")[0]], [code, verdict], r.stdout + r.stderr);
    assert.ok(r.stdout.includes(`\n  ${line}\n`), `${line}\n  not in\n${r.stdout}`);
    return r;
  };
  const NOBODY = "Nobody signed the address and the violation on this receipt: 100 SAMPLE STREET, Brooklyn 11201, apartment 2E, violation 17000001. A booking signed by the contractor's site covers them.";
  await check(0, VERDICTS.good, NOBODY, file, sha256, ...KEYS);
  const SIGNS = "Booked: larkspur signed on 2026-12-07 the booking of offer LK-4Y809KRXRVB9 for this receipt, 2026-12-09T09:00, $310, at 100 SAMPLE STREET, Brooklyn 11201, apartment 2E, violation 17000001, on the signed answer of tenant-door, dated 2026-12-07.";
  const BOOKED = "The receipt checks out, and the contractor's site signed the booking for it.";
  const signed = await check(0, BOOKED, SIGNS, file, sha256, ...KEYS, "--booking", good);
  assert.ok(!signed.stdout.includes("Nobody signed the address"));
  await check(0, BOOKED, "No hash given to compare with.", file, ...KEYS, "--booking", good);
  await check(1, VERDICTS.refused, "Same as the hash you have: no, the receipt was changed or it is another receipt", file, "0".repeat(64), ...KEYS, "--booking", good);
  // The address changed on the receipt, and its hash worked out again.
  const moved = JSON.parse(text);
  moved.subject.building.address = "1 WALL STREET, Manhattan 10005";
  const OTHER = "The booking next to this receipt is for another receipt, visit or address.";
  const other = (fields) => `The booking is for another receipt, visit or address. Not this receipt's: ${fields}.`;
  await check(1, OTHER, other("place, receiptSha256"), await written("moved-receipt.json", canonicalJson(moved)), await sha256Hex(canonicalJson(moved)), ...KEYS, "--booking", good);
  await check(1, OTHER, other("receiptSha256"), file, sha256, ...KEYS, "--booking", await written("booking-other.json", await booking({ receiptSha256: "0".repeat(64) })));
  // Without keys the signature is not checked, and the check says so: the booking then stands for no hash.
  await check(0, VERDICTS.unchecked, "The booking is for this receipt, and its signature was not checked.", file, sha256, "--booking", good);
  assert.equal((await node("kit/check.mjs", file, "--booking", good)).code, 1);
  // Another site's keys for the contractor: its offer does not fit them either. On the booking alone, with a signature that is not its own:
  const forged = JSON.stringify({ ...JSON.parse(await booking()), sig: receipt.parties.find((p) => p.id === "larkspur").signed.sig });
  await check(1, "The booking next to this receipt is not signed by its contractor's site.", "The booking: none of the keys given for larkspur made its signature.", file, sha256, ...KEYS, "--booking", await written("booking-forged.json", forged));
  await check(1, "What came next to this receipt is not a signed booking.", "The booking is not { statement, sig } with a statement of the format accord-booked/1.", file, sha256, ...KEYS, "--booking", file);
  const none = await node("kit/check.mjs", file, sha256, "--booking", "no-such-file.json");
  assert.deepEqual([none.code, none.stdout], [1, ""]);
  assert.match(none.stderr, /^--booking no-such-file\.json: /);
});

test("the check says in words where the work is when the city's apartment field names no apartment, in the terminal and on a page", async () => {
  await mkdir(OUT, { recursive: true });
  const site = async (file) => JSON.parse(await readFile(path.join(ROOT, "parties", "sites", "larkspur", file), "utf8"));
  const keys = await readJson("examples/sample-keys.json");
  const AT = "100 SAMPLE STREET, Brooklyn 11201";
  for (const [apartment, words, booked] of [["PVT", "private house"], ["BASEME", "basement"], ["2NDFLO", "2nd floor"], ["2E", "apartment 2E"], ["BLDG", "common parts of the building", "not in an apartment"],
    [null, "common parts of the building", "not in an apartment"]]) {
    const deal = await sampleDeal();
    Object.assign(deal.subject, { building: { address: AT }, violation: { id: "17000001", apartment, correctBy: deal.subject.correctBy } });
    const { receipt, text, sha256 } = await issueReceipt(deal);
    const { signed } = await book({ offerId: receipt.decision.offer, window: receipt.decision.window, receiptSha256: sha256, contactName: "Dana Reyes",
      place: { address: AT, apartment: booked ? null : apartment, violation: "17000001" }, door: receipt.parties.find((p) => p.id === "tenant-door").signed },
    await site("party.json"), await site("private/terms.json"), deal.asOf, { "tenant-door": keys["tenant-door"] }, await site("private/key.json"));
    const [file, booking] = [path.join(OUT, "place-receipt.json"), path.join(OUT, "place-booking.json")];
    await writeFile(file, text);
    await writeFile(booking, JSON.stringify(signed));
    const NOBODY = `Nobody signed the address and the violation on this receipt: ${AT}, ${words}, violation 17000001. A booking signed by the contractor's site covers them.`;
    const terminal = await node("kit/check.mjs", file, sha256, "--keys", "kit/examples/sample-keys.json");
    assert.ok(terminal.stdout.includes(`\n  ${NOBODY}\n`), terminal.stdout + terminal.stderr);
    assert.ok((await checkReceipt(text, sha256)).lines.includes(NOBODY), "the page's own copy of the check");
    const after = await node("kit/check.mjs", file, sha256, "--keys", "kit/examples/sample-keys.json", "--booking", booking);
    assert.equal(after.code, 0, after.stdout + after.stderr);
    assert.ok(after.stdout.includes(`, $310, at ${AT}, ${booked ?? words}, violation 17000001`), after.stdout);
  }
  // A place that is no text is quoted, as before, and with no violation nothing is said to be the common parts.
  const lineFor = async (violation) => {
    const deal = await sampleDeal();
    Object.assign(deal.subject, { building: { address: AT }, ...(violation ? { violation } : {}) });
    const { text, sha256 } = await issueReceipt(deal);
    return (await checkReceipt(text, sha256)).lines.find((l) => l.startsWith("Nobody signed the address"));
  };
  assert.ok((await lineFor({ id: "17000001", apartment: 5 })).includes(`${AT}, apartment "5", violation 17000001.`));
  assert.ok(!(await lineFor(null)).includes("common parts"));
});

test("the coordinator command refuses a signed party with a private term: the statement goes onto the receipt as it is", async () => {
  await mkdir(OUT, { recursive: true });
  const key = await newKey();
  const day = "2027-01-11";
  const offer = { kind: "offer", id: "sample-glazier-1", usd: 180, windows: ["2027-01-13T14:00"] };
  const limit = { kind: "maxPrice", usd: 400, visibility: "private" };
  const party = async (terms, stated = terms) => ({ id: "sample-glazier", role: "provider", terms,
    signed: await signStatement({ format: "accord-signed/1", party: "sample-glazier", day, terms: stated }, key) });
  const agree = async (name, value, out = "never-signed.json") => {
    const file = path.join(OUT, name);
    await writeFile(file, JSON.stringify(value));
    return { file, ...await node("kit/agree.mjs", "kit/examples/your-deal.json", file, "--out", path.join(OUT, out)) };
  };
  for (const [name, value] of [["private-both.json", await party([offer, limit])], ["private-terms.json", await party([offer, limit], [offer])], ["private-statement.json", await party([offer], [offer, limit])]]) {
    const refused = await agree(name, value);
    assert.equal(refused.code, 1, name);
    assert.equal(refused.stderr, `${refused.file}: "sample-glazier" is signed and has a private term. A statement goes onto the receipt as it is: sign public terms only.\n`);
  }
  await assert.rejects(readFile(path.join(OUT, "never-signed.json")), { code: "ENOENT" });
  // The deal's own file may bring such a party too.
  const deal = await readJson("examples/your-deal.json");
  deal.parties.push(await party([offer, limit]));
  await writeFile(path.join(OUT, "private-deal.json"), JSON.stringify(deal));
  const inDeal = await node("kit/agree.mjs", path.join(OUT, "private-deal.json"));
  assert.equal(inDeal.code, 1);
  assert.equal(inDeal.stderr, `${path.join(OUT, "private-deal.json")}: "sample-glazier" is signed and has a private term. A statement goes onto the receipt as it is: sign public terms only.\n`);
  // Public terms only: agreed, and the receipt carries the signature.
  const agreed = await agree("public.json", await party([offer]), "signed-receipt.json");
  assert.equal(agreed.code, 0, agreed.stderr);
  const text = await readFile(path.join(OUT, "signed-receipt.json"), "utf8");
  const { x } = key;
  const check = await checkReceipt(text, /Receipt SHA-256: ([0-9a-f]{64})/.exec(agreed.stdout)[1], undefined,
    { keysFor: async (id) => (id === "sample-glazier" ? [{ kty: "OKP", crv: "Ed25519", x }] : null), named: ["sample-glazier"] });
  assert.ok(check.lines.includes("Signed by sample-glazier, dated 2027-01-11, holding to 2027-01-11: its terms on the receipt are the ones it signed."), check.lines.join("\n"));
  assert.ok(check.lines.includes("Not signed: unit-4."));
});

test("the outputs in the README are what its commands print", async () => {
  const readme = await readFile(path.join(KIT, "README.md"), "utf8");
  const blocks = [...readme.matchAll(/```text\n([\s\S]*?)```/g)].map((m) => m[1]);
  assert.equal(blocks.length, 2);
  await mkdir(OUT, { recursive: true });
  const { handle } = await import("../party-template/party.mjs");
  const answer = await handle(new Request("http://localhost/api/terms", { method: "POST", body: '{"asOf":"2027-01-11"}' }));
  const terms = path.join(OUT, "my-terms.json"), receipt = path.join(OUT, "my-receipt.json");
  await writeFile(terms, await answer.text());
  const agreed = await node("kit/agree.mjs", "kit/examples/your-deal.json", terms, "--out", receipt);
  assert.equal(agreed.stdout.replace(receipt, "my-receipt.json"), blocks[0]);
  const [, hash] = /node kit\/check\.mjs my-receipt\.json ([0-9a-f]{64})/.exec(readme);
  const checked = await node("kit/check.mjs", receipt, hash);
  assert.equal(checked.code, 0, checked.stderr);
  assert.equal(checked.stdout, blocks[1]);
  // The commands of "Signed terms" on the sample receipt: from the root, as the README writes them.
  assert.ok(readme.includes("node kit/check.mjs kit/examples/sample-receipt.json $(cat kit/examples/sample-receipt.sha256) --keys kit/examples/sample-keys.json\n"));
});

test("the README's two lines for Cloudflare Workers and Deno answer as the template does", async () => {
  const readme = await readFile(path.join(KIT, "README.md"), "utf8");
  const [, lines] = /```js\n(import \{ handle \} from "\.\/party\.mjs";\n[^\n]+\n)```/.exec(readme);
  await writeFile(path.join(OUT, "worker.mjs"), lines.replace("./party.mjs", pathToFileURL(path.join(KIT, "party-template", "party.mjs")).href));
  const worker = (await import(pathToFileURL(path.join(OUT, "worker.mjs")).href)).default;
  const answer = await worker.fetch(new Request("http://localhost/api/terms", { method: "POST", body: '{"asOf":"2027-01-11"}' }));
  assert.equal((await answer.json()).id, "sample-glazier");
});

test("the check page is built with the Accord code unchanged", async () => {
  for (const file of ["canonical.js", "solver.js", "receipt.js", "signed.js", "index.js"]) {
    assert.equal(await readFile(path.join(OUT, "public", "accord", file), "utf8"), await readFile(path.join(ROOT, "accord", file), "utf8"));
  }
  const html = await readFile(path.join(OUT, "public", "index.html"), "utf8");
  assert.match(html, /import \{ checkReceipt, readSample \} from "\.\/check\.js";/);
  assert.equal((await readFile(path.join(OUT, "public", "sample-receipt.sha256"), "utf8")).trim().length, 64);
  assert.equal(await readFile(path.join(OUT, "public", "sample-keys.json"), "utf8"), await readFile(path.join(KIT, "examples", "sample-keys.json"), "utf8"));
});

test("the README's other-trade example is the example file, at most 20 lines, and it runs", async () => {
  const readme = await readFile(path.join(KIT, "README.md"), "utf8");
  const file = await readFile(path.join(KIT, "examples", "dock-window.mjs"), "utf8");
  assert.ok(readme.includes(`\`\`\`js\n${file}\`\`\``), "README block differs from kit/examples/dock-window.mjs");
  assert.ok(file.trimEnd().split("\n").length <= 20);
  const out = await node("kit/examples/dock-window.mjs");
  assert.equal(out.code, 0, out.stderr);
  assert.match(out.stdout, /party: 'north-haul'/);
  assert.match(out.stdout, /window: '2027-01-13T06:00'/);
});

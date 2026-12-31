// How a reading of the price lists is counted (scenario/readings.mjs), on orders made up here and a scripted provider: nothing
// runs before there is a key, a call that broke off is asked again and never counted as a wrong line, and an answer that is on
// no price list counts as the contractor's site counts it.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { drawn, joinMarkings, matchWords } from "../../scenario/readings.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const party = (id) => JSON.parse(readFileSync(path.join(ROOT, "parties/sites", id, "party.json"), "utf8"));
const temps = [];
const tmp = async () => temps[temps.push(await mkdtemp(path.join(os.tmpdir(), "readings-"))) - 1];
after(() => Promise.all(temps.map((dir) => rm(dir, { recursive: true, force: true }))));

// The key of the model goes in by the environment, as on the command line.
const run = (args, env = {}) => new Promise((done) => {
  const { OPENROUTER_API_KEY, ...rest } = process.env;
  const child = spawn(process.execPath, [path.join(ROOT, "scenario/readings.mjs"), ...args], { env: { ...rest, ...env } });
  let out = "";
  let err = "";
  child.stdout.on("data", (chunk) => { out += chunk; });
  child.stderr.on("data", (chunk) => { err += chunk; });
  child.on("close", (code) => done({ code, out, err }));
});

// A provider of the test's own: its address.
async function provided(t, answer) {
  const server = http.createServer(answer);
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return ["--model-upstream", `http://127.0.0.1:${server.address().port}`];
}

const ORDERS = [
  { id: "101", borough: "BRONX", correctBy: "2027-02-05", order: "REPAIR THE BROKEN PLASTER AT WALL IN THE FOYER" },
  { id: "102", borough: "QUEENS", correctBy: "2027-02-06", order: "REPLACE THE BROKEN TILES AT FLOOR IN THE BATHROOM" },
];
const PLASTER = { id: "101", larkspur: ["plaster_paint"], tamarack: ["walls_ceilings"], thriftwell: ["paint_and_patch"] };
const TILES = { id: "102", larkspur: ["floors_tiles"], tamarack: ["flooring"], thriftwell: ["decline"] };

async function sampleWithKey() {
  const dir = await tmp();
  const sample = JSON.stringify({ orders: ORDERS });
  const files = { sample: path.join(dir, "sample.json"), key: path.join(dir, "key.json"), out: path.join(dir, "out") };
  await writeFile(files.sample, sample);
  await writeFile(files.key, joinMarkings(sample, { orders: [PLASTER, TILES] }, { orders: [PLASTER, TILES] }, "sample.json"));
  return { ...files, args: ["--sample", files.sample, "--key", files.key, "--out", files.out] };
}

test("word matching: the most words shared, whatever their endings; the first of two alike; none shared is a no", () => {
  assert.equal(matchWords(party("larkspur"), "REPLACE THE CRACKED TILE AT FLOOR"), "floors_tiles");
  assert.equal(matchWords(party("tamarack"), "REFIT THE CEILING"), "walls_ceilings");
  assert.equal(matchWords(party("thriftwell"), "REFIT THE HINGE"), "door_repair");
  assert.equal(matchWords({ trades: ["one", "two"], tradeNotes: { one: "doors", two: "door frames" } }, "ADJUST THE DOOR"), "one");
  assert.equal(matchWords(party("larkspur"), "REMOVE THE RUBBISH"), "decline");
});

test("what the rules do not say: the orders that name a property and not the material, how the key reads them, and what the softer reading would count, as rules.md and the README tell it", () => {
  const data = (name) => readFileSync(path.join(ROOT, "data/readings", name), "utf8");
  const [{ orders }, { orders: key }, { assistants }] = ["sample-300.json", "key-300.json", "result.json"].map((name) => JSON.parse(data(name)));
  const property = orders.filter(({ order }) => /\bFIRE RETAR[A-Z]+ MATERIALS?\b/.test(order)).map(({ id }) => id);
  assert.equal(property.length, 12);
  for (const { order } of orders.filter(({ id }) => property.includes(id))) assert.doesNotMatch(order, /PLASTER|DRYWALL|SHEETROCK/);
  for (const { larkspur, tamarack, thriftwell } of key.filter(({ id }) => property.includes(id))) assert.deepEqual([larkspur, tamarack, thriftwell], [["plaster_paint"], ["walls_ceilings"], ["paint_and_patch"]]);
  // decline right as well for the two whose note names the material.
  const material = { larkspur: "plaster_paint", tamarack: "walls_ceilings" };
  for (const [id, line] of Object.entries(material)) assert.match(party(id).tradeNotes[line], /plaster.+drywall/);
  assert.equal(party("thriftwell").tradeNotes.paint_and_patch, "patching walls and ceilings, and painting of any surface");
  const softly = assistants.wrong.filter(({ id, side, line }) => !(line === "decline" && property.includes(id) && side in material));
  const right = assistants.of - new Set(softly.map(({ id }) => id)).size;
  assert.deepEqual([assistants.right, right], [278, 282]);
  assert.ok(data("rules.md").includes(`Counted so, the assistants would be right for ${right} of the ${assistants.of} orders, and not for ${assistants.right}. The count that is given out is the strict one.`));
  assert.ok(data("README.md").includes(`it would be ${right} of ${assistants.of} ([what the rules do not say](rules.md#two-things-these-rules-do-not-say)).`));
  // The knob and the pane of a door: on the line for doors, and in no note.
  const lineOf = (words) => key.find(({ id }) => id === orders.find(({ order }) => order.includes(words)).id);
  for (const words of ["DOOR KNOB", "PLEXIGLASS INSTALLED AT VESTIBULE DOOR"]) assert.deepEqual([lineOf(words).larkspur, lineOf(words).tamarack, lineOf(words).thriftwell], [["doors_locks"], ["doors"], ["door_repair"]], words);
  for (const id of ["larkspur", "tamarack", "thriftwell"]) assert.doesNotMatch(JSON.stringify(party(id).tradeNotes), /knob|plexiglass/);
});

test("the draw: the same for the same seed, each item once", () => {
  const items = Array.from({ length: 1000 }, (_, i) => i);
  const some = drawn(items, 300, 7);
  assert.deepEqual(some, drawn(items, 300, 7));
  assert.notDeepEqual(some, drawn(items, 300, 8));
  assert.equal(new Set(some).size, 300);
  assert.deepEqual(items.slice(0, 3), [0, 1, 2]);
});

test("two markings: the answers of both are right where they differ; one that does not fit the sample is refused", () => {
  const sample = JSON.stringify({ orders: ORDERS });
  const other = { ...TILES, tamarack: ["flooring", "walls_ceilings"], why: "“tiles” is in both notes" };
  const key = JSON.parse(joinMarkings(sample, { orders: [PLASTER, TILES] }, { orders: [other, PLASTER] }, "sample.json"));
  assert.deepEqual([key.pairs, key.differ], [6, 1]);
  assert.deepEqual(key.orders[1], { ...TILES, tamarack: ["flooring", "walls_ceilings"], differ: ["tamarack"], why: ["“tiles” is in both notes"] });
  for (const [marking, why] of [[[PLASTER], /102 is missing/], [[PLASTER, { ...TILES, larkspur: ["flooring"] }], /102: larkspur has flooring/],
    [[PLASTER, { ...TILES, larkspur: [] }], /102: larkspur has no line/], [[PLASTER, { ...other, why: "" }], /102: tamarack has 2 right answers and no reason/]]) {
    assert.throws(() => joinMarkings(sample, { orders: [PLASTER, TILES] }, { orders: marking }, "sample.json"), why);
  }
});

test("nothing runs without a key, nor with the key of another sample: no count, no call, no folder", async (t) => {
  const { sample, key, out, args } = await sampleWithKey();
  let calls = 0;
  const model = await provided(t, (req, res) => { calls += 1; res.writeHead(500).end(); });
  const none = await run(["--sample", sample, "--key", `${key}.none`, "--out", out, ...model], { OPENROUTER_API_KEY: "k" });
  assert.deepEqual([none.code, none.out], [2, ""]);
  assert.match(none.err, /^There is no key at .+ It is written before any run/);
  await writeFile(sample, JSON.stringify({ orders: ORDERS.toReversed() }));
  const other = await run([...args, ...model], { OPENROUTER_API_KEY: "k" });
  assert.deepEqual([other.code, other.out], [2, ""]);
  assert.match(other.err, /is of another sample/);
  assert.equal(calls, 0);
  assert.ok(!existsSync(out));
});

const event = (value) => `data: ${JSON.stringify(value)}\n\n`;
const says = (delta, finish) => event({ choices: [{ index: 0, delta, finish_reason: null }] }) + event({ choices: [{ index: 0, delta: {}, finish_reason: finish }], usage: { cost: 0.0001 } }) + "data: [DONE]\n\n";

test("a run: a refusal and an answer that broke off are asked again, a line that is on no list and another date are no offer, and a second run asks for nothing", async (t) => {
  const { out, args } = await sampleWithKey();
  const seen = new Map();
  const model = await provided(t, async (req, res) => {
    let text = "";
    for await (const chunk of req) text += chunk;
    const { messages, tools } = JSON.parse(text);
    const side = ["Larkspur", "Tamarack", "Thriftwell"].find((name) => messages[0].content.includes(`Sample ${name} Repairs website`)).toLowerCase();
    const o = ORDERS.find(({ order }) => messages[1].content.endsWith(order));
    const nth = (seen.get(`${o.id} ${side}`) ?? 0) + 1;
    seen.set(`${o.id} ${side}`, nth);
    const { name, parameters } = tools.map((t) => t.function).find((f) => !f.name.includes("book"));
    const [trade, borough, correctBy] = Object.keys(parameters.properties);
    const call = (line, date = o.correctBy) => says({ tool_calls: [{ index: 0, id: `c${nth}`, type: "function", function: { name, arguments: JSON.stringify({ [trade]: line, [borough]: o.borough, [correctBy]: date }) } }] }, "tool_calls");
    const right = { 101: { larkspur: "plaster_paint", tamarack: "walls_ceilings", thriftwell: "paint_and_patch" }, 102: { larkspur: "floors_tiles", tamarack: "flooring", thriftwell: "no_quote" } }[o.id][side];
    const send = (body, status = 200) => res.writeHead(status, { "Content-Type": "text/event-stream" }).end(body);
    if (o.id === "101" && side === "larkspur" && nth === 1) return send('{"error":{"message":"busy","code":503}}', 503);
    if (o.id === "101" && side === "tamarack" && nth === 1) return send(call(right).slice(0, 120));
    if (o.id === "102" && side === "larkspur") return send(nth === 1 ? call("tiling") : says({ content: "We cannot price this." }, "stop"));
    if (o.id === "102" && side === "tamarack") return send(call(right, "2027-02-16"));
    return send(call(right));
  });
  const again = () => run([...args, ...model], { OPENROUTER_API_KEY: "not-to-be-kept" });
  const first = await again();
  assert.equal(first.code, 0, first.err);
  assert.match(first.out, /The assistants, on .+: the right line of all three price lists for 1 of 2 orders \(larkspur 1, tamarack 1, thriftwell 2\)\./);
  const { assistants } = JSON.parse(readFileSync(path.join(out, "result.json"), "utf8"));
  assert.deepEqual(assistants.wrong.map(({ id, side, line }) => [id, side, line]), [["102", "larkspur", null], ["102", "tamarack", null]]);
  const raw = (name) => JSON.parse(readFileSync(path.join(out, "raw", name), "utf8"));
  assert.match(raw("102-tamarack.json").why, /was worked out for a deadline of 2027-02-16/);
  assert.match(raw("102-larkspur.json").why, /We cannot price this/);
  assert.equal(raw("102-thriftwell.json").line, "decline");
  assert.deepEqual(Object.fromEntries(seen), { "101 larkspur": 2, "101 tamarack": 2, "101 thriftwell": 1, "102 larkspur": 2, "102 tamarack": 1, "102 thriftwell": 1 });
  assert.equal(readdirSync(path.join(out, "raw")).length, 6);
  for (const name of readdirSync(path.join(out, "raw"))) assert.ok(!readFileSync(path.join(out, "raw", name), "utf8").includes("not-to-be-kept"), name);

  const asked = [...seen.values()].join();
  const second = await again();
  assert.equal(second.code, 0, second.err);
  assert.match(second.out, /for 1 of 2 orders \(larkspur 1, tamarack 1, thriftwell 2\)/);
  assert.equal([...seen.values()].join(), asked);
});

test("a provider that refuses the key: the run stops with its answers open and no count of them", async (t) => {
  const { out, args } = await sampleWithKey();
  let calls = 0;
  const model = await provided(t, (req, res) => { req.resume(); calls += 1; res.writeHead(402).end("{}"); });
  const { code, out: printed } = await run([...args, "--parallel", "1", ...model], { OPENROUTER_API_KEY: "k" });
  assert.equal(code, 3);
  assert.match(printed, /6 of 6 answers are still open: the provider refuses the key \(402\)/);
  assert.doesNotMatch(printed, /The assistants, on/);
  assert.equal(calls, 1);
  assert.ok(!existsSync(path.join(out, "result.json")));
});

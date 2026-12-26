// A partner's party file (public/js/party-file.js): one more try for a read that failed on the way, and
// none for a file that came, whatever is in it. The same in three browsers: scenario/run.mjs (keys-…).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { lineOf, partyFile, partyKeys } from "../public/js/party-file.js";

const KEYS = [{ kty: "OKP", crv: "Ed25519", x: "A".repeat(43) }];
const file = (body, status = 200) => () => new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
const lost = () => { throw new TypeError("Failed to fetch"); };
const brokenOff = () => new Response(new ReadableStream({ start(stream) { stream.error(new TypeError("network error")); } }));
// The page gives up on an answer that does not come in time: the test ends the wait at once.
const silent = (signal) => new Promise((_, reject) => { signal.addEventListener("abort", () => reject(signal.reason)); signal.giveUp(); });

// What partyKeys gives when the site answers so, one answer for each read, and the time each read had.
async function read(t, ...answers) {
  const reads = [];
  t.mock.method(AbortSignal, "timeout", (ms) => {
    const wait = new AbortController();
    return Object.assign(wait.signal, { ms, giveUp: () => wait.abort(new DOMException("timed out", "TimeoutError")) });
  });
  t.mock.method(globalThis, "fetch", async (url, { cache, signal }) => {
    reads.push(`${url} ${cache} ${signal.ms}`);
    return answers[reads.length - 1](signal);
  });
  const outcome = await partyKeys("https://larkspur.example/").catch((error) => error);
  return { outcome, reads };
}
const first = "https://larkspur.example/.well-known/accord-party.json no-store 4000";
const second = first.replace("4000", "10000");

test("a read that failed on the way is tried once more, with the longer time", async (t) => {
  for (const [how, fails] of Object.entries({ lost, brokenOff, silent, "404": file("not here", 404), "503": file("busy", 503) })) {
    assert.deepEqual(await read(t, fails, file({ keys: KEYS })), { outcome: KEYS, reads: [first, second] }, how);
  }
});

test("two reads that failed are the end of it", async (t) => {
  for (const [how, fails, message] of [["lost", lost, /Failed to fetch/], ["503", file("busy", 503), /HTTP 503/], ["silent", silent, /timed out/]]) {
    const { outcome, reads } = await read(t, fails, fails, () => assert.fail("a third read"));
    assert.match(String(outcome.message), message, how);
    assert.deepEqual(reads, [first, second], how);
  }
});

test("next to the keys the names and the notes of a contractor's price list, as texts and nothing else; a line with no name goes by its code", async (t) => {
  const given = async (body) => {
    t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(body)));
    return partyFile("https://larkspur.example/");
  };
  const tradeNames = { roof_leaks: "Roof leaks", detectors: "Smoke and CO detectors" };
  const tradeNotes = { roof_leaks: "repairing a roof that leaks" };
  assert.deepEqual(await given({ keys: KEYS, trades: ["roof_leaks", "detectors", "doors_locks"], tradeNames, tradeNotes }), { keys: KEYS, tradeNames, tradeNotes });
  for (const none of [undefined, null, "Roof leaks", [], 7]) assert.deepEqual(await given({ keys: KEYS, tradeNames: none, tradeNotes: none }), { keys: KEYS, tradeNames: {}, tradeNotes: {} }, String(none));
  assert.deepEqual(await given({ tradeNames: { a: "A".repeat(40), b: "B".repeat(41), c: " ", d: 5, e: { f: "F" } }, tradeNotes: { a: "a".repeat(200), b: "b".repeat(201) } }),
    { keys: [], tradeNames: { a: "A".repeat(40) }, tradeNotes: { a: "a".repeat(200) } });
  // Every note of this site's own contractors is there, whole.
  for (const id of ["larkspur", "tamarack", "thriftwell"]) {
    const party = JSON.parse(readFileSync(new URL(`../../parties/sites/${id}/party.json`, import.meta.url), "utf8"));
    assert.deepEqual([(await given(party)).tradeNotes, (await given(party)).tradeNames], [party.tradeNotes, party.tradeNames ?? {}], id);
  }
  assert.deepEqual([lineOf("detectors", tradeNames), lineOf("doors_locks", tradeNames), lineOf("roof_leaks"), lineOf("constructor", {}), lineOf("")],
    ["Smoke and CO detectors", "Doors locks", "Roof leaks", "Constructor", ""]);
});

test("a file that came is read once, with keys in it or not", async (t) => {
  assert.deepEqual(await read(t, file({ keys: KEYS })), { outcome: KEYS, reads: [first] });
  for (const body of [{}, { keys: "none" }, { keys: [] }]) assert.deepEqual(await read(t, file(body)), { outcome: [], reads: [first] });
  const { outcome, reads } = await read(t, file("<!doctype html>"));
  assert.ok(outcome instanceof SyntaxError);
  assert.deepEqual(reads, [first]);
});

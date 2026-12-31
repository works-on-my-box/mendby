// The one who leads through the example order (site/public/js/guide.js): what it presses, what it waits for from the visitor, when it lets
// go, and what it never does. And the list of what has left the page (js/journal.js), in its words. What the board says of where the run
// stands is in scenes.test.js.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { before, describe, test } from "node:test";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildSite } from "../build.mjs";

const OUT = fileURLToPath(new URL("../../dist/test-site-guide/", import.meta.url));
let leadsOn, pressOf, waitsFor, backWords, countWords, footWords, Journal, sceneOf;
before(async () => {
  await buildSite({ out: OUT });
  const load = (file) => import(pathToFileURL(path.join(OUT, "public/js", file)).href);
  ({ sceneOf } = await load("board-words.js"));
  ({ leadsOn, pressOf, waitsFor } = await load("guide.js"));
  ({ backWords, countWords, footWords, Journal } = await load("journal.js"));
});

const SITES = ["larkspur", "tamarack", "thriftwell"];
// Board.state() of an order that nobody has been asked for yet, but for what is given.
const state = (more = {}) => ({ planned: true, live: true, running: false, quiet: true, led: true, slowSites: [], ready: true, fresh: true, first: true, names: { larkspur: "Larkspur Repairs", tamarack: "Tamarack Repairs", thriftwell: "Thriftwell Repairs" },
  limits: [], step: 1, asking: null, waitingCard: null, offers: [], declined: [], refused: [], silent: [], door: true, answers: null, limit: 150, fits: 0, times: 0, raiseTo: null, picked: null, booked: null, trouble: "",
  model: { state: "trial", why: "", limit: null, label: "Qwen3.8 Flash" }, message: "", ...more });
const asking = (step, left, sent = []) => ({ running: true, fresh: false, step, asking: { step, of: step === 1 ? 3 : 1, left, sent } });
const over = [{ party: "larkspur", usd: 204, fits: false, over: true }, { party: "tamarack", usd: 185, fits: false, over: true }];
const nofit = { fresh: false, offers: over, declined: ["thriftwell"], limits: [185], raiseTo: 185 };
const fits = { fresh: false, step: 2, limit: 185, fits: 1, offers: [over[0], { ...over[1], fits: true, over: false }], declined: ["thriftwell"], answered: "3 answered" };
const visit = { ...fits, step: 3, answers: ["no", "no", "yes"], picked: { party: "tamarack", usd: 185, window: "2027-01-02T09:00", hours: 2, taken: false, name: "Tamarack Repairs", when: "Sat, Jan 2, 9 to 11 AM", spareDays: 24, read: "" } };
const booked = { ...visit, step: "done", booked: { party: "tamarack", code: "X" } };
const late = { ...visit, picked: { ...visit.picked, late: true } };

describe("what it waits for", () => {
  test("names what waits for the visitor, and only that", () => {
    const card = (step) => ({ waitingCard: { kind: "allow", party: "x", step, all: false } });
    assert.deepEqual([{ ...asking(1, SITES), ...card(1) }, { ...asking(2, ["x"]), ...card(2) }, { ...asking(3, ["x"]), ...card(3) }, card(null)].map((s) => waitsFor(state(s))), ["card", "card", "card", "card"]);
    assert.equal(waitsFor(state({ ...asking(3, ["tamarack"]), waitingCard: { kind: "window", party: "tamarack", step: 3, all: false } })), "window");
    assert.deepEqual([nofit, visit, late].map((s) => waitsFor(state(s))), ["limit", "confirm", "confirm"]);
    assert.equal(waitsFor(state({ ...late, live: false }), { open: [1] }), "", "the recorded run did not book this one");
    for (const s of [{}, { planned: false }, asking(1, SITES), asking(1, [], SITES), { ...visit, ...asking(3, ["tamarack"], ["tamarack"]) }, fits, booked, { declined: SITES, fresh: false }]) assert.equal(waitsFor(state(s)), "", JSON.stringify(s));
  });

  test("it leads until a visit is picked, and lets go when the run goes another way", () => {
    for (const s of [{ planned: false }, {}, { ready: false }, asking(1, SITES), asking(1, SITES, SITES), nofit, fits, { ...fits, ...asking(2, ["tenant-door"]) }]) assert.equal(leadsOn(state(s)), true, JSON.stringify(s));
    for (const [what, s] of [
      ["a visit is picked, or booked", visit], ["booked", booked], ["the card of the booking", { ...visit, ...asking(3, ["x"]), waitingCard: { kind: "allow", step: 3 } }], ["a card of the chat", { waitingCard: { kind: "allow", step: null } }],
      ["every site declined", { fresh: false, declined: SITES }], ["one that does not answer, or a card that the visitor declined", { ...fits, quiet: false }],
      ["the model busy, before an answer", { trouble: "busy" }], ["the model out", { model: { state: "needed" } }], ["the tenant's page said no", { ...nofit, answers: ["no"] }],
      ["the recorded run did not ask for this limit", { ...fits, live: false, blocked: true }],
    ]) assert.equal(leadsOn(state(s)), false, what);
    // Step 2 is pressed by the page once in a run. The contractors asked again after it: the button of step 2 is the visitor's then.
    assert.equal(leadsOn(state(fits), { pressed: new Set([1]) }), true);
    assert.equal(leadsOn(state(fits), { pressed: new Set([1, 2]) }), false);
    assert.equal(leadsOn(state({ ...fits, ...asking(2, ["tenant-door"]) }), { pressed: new Set([1, 2]) }), true, "while it is asked");
  });
});

describe("what it presses", () => {
  test("step 1, once the assistant is there and a limit is typed, and step 2 for a visit that fits: each once", () => {
    const live = { mode: "live" };
    assert.equal(pressOf(state(), live), 1);
    assert.equal(pressOf(state(), { ...live, ready: false }), null);
    assert.equal(pressOf(state({ limit: null }), live), null);
    assert.equal(pressOf(state(), { ...live, pressed: new Set([1]) }), null);
    assert.equal(pressOf(state(fits), { ...live, pressed: new Set([1]) }), 2);
    assert.equal(pressOf(state(fits), { ...live, pressed: new Set([1, 2]) }), null, "the visitor has pressed it, or has declined its card");
    for (const wait of [{ running: true }, asking(1, SITES), { waitingCard: { kind: "allow", step: null } }, { trouble: "busy" }, { model: { state: "needed" } }, { planned: false }]) {
      assert.equal(pressOf(state({ ...fits, ...wait }), live), null, JSON.stringify(wait));
    }
    // The assistant has forgotten one of the sites that the visitor let it ask: step 1 once more, before anything else.
    for (const s of [nofit, fits]) {
      assert.equal(pressOf(state(s), { ...live, pressed: new Set([1]), owed: ["thriftwell"] }), 1);
      assert.notEqual(pressOf(state(s), { ...live, pressed: new Set([1, "1 again"]), owed: ["thriftwell"] }), 1);
    }
    assert.equal(pressOf(state({ ...nofit, trouble: "used-up" }), { ...live, pressed: new Set([1]), owed: ["thriftwell"] }), null);
    // The recording runs on no model.
    assert.equal(pressOf(state({ live: false, model: { state: "needed" } }), { mode: "recording", ready: false }), 1);
  });

  test("nothing in a browser that cannot check the signatures: the scene says so from the start, with the recording to press", () => {
    const stopped = { scene: "stopped", title: "This browser cannot check the partner sites' signatures, so the three steps cannot run in it.", line: "Update the browser, or see the example run.", act: "recording" };
    // Led through the example, on a repair of the visitor's own, before the assistant is there, with no limit typed, and with no model.
    for (const more of [{}, { led: false }, { ready: false }, { limit: null, led: false }, { model: { state: "needed" } }]) {
      const s = state({ unsigned: true, ...more });
      assert.deepEqual(sceneOf(s), stopped, JSON.stringify(more));
      for (const pressed of [new Set(), new Set([1])]) assert.equal(pressOf(s, { mode: "live", pressed }), null);
      assert.equal(waitsFor(s), "");
    }
    // The recording plays in such a browser too: its answers are of the day it was made.
    assert.equal(sceneOf(state({ live: false, unsigned: false })).scene, "prep");
  });

  test("in a live run nothing else, in any state of the board; nor in a recording that the visitor goes through", () => {
    const some = (list) => [undefined, ...list];
    let seen = 0;
    for (const base of [state(), state(nofit), state(fits), state(visit), state(booked)]) {
      for (const card of some([{ kind: "allow", step: 1, all: true }, { kind: "allow", step: 2 }, { kind: "allow", step: 3 }, { kind: "window", step: 3 }])) {
        for (const pressed of [new Set(), new Set([1]), new Set([1, 2]), new Set([1, 2, 3])]) {
          for (const [mode, auto] of [["live", false], ["live", true], ["recording", false]]) {
            const what = pressOf({ ...base, waitingCard: card ?? null }, { mode, auto, pressed });
            assert.ok([null, 1, 2].includes(what), `${mode}: ${what}`);
            seen += 1;
          }
        }
      }
    }
    assert.equal(seen, 300);
  });

  test("in the recording that plays by itself also the limit and step 3, each once", () => {
    const auto = { mode: "recording", auto: true };
    assert.equal(pressOf(state(nofit), { ...auto, pressed: new Set([1]) }), "limit");
    assert.equal(pressOf(state(visit), { ...auto, pressed: new Set([1, 2]) }), "confirm");
    assert.equal(pressOf(state(visit), { ...auto, pressed: new Set([1, 2, 3]) }), null);
    assert.equal(pressOf(state(booked), auto), null);
  });

  // The buttons that it presses are named in one place: neither the one of a card nor that of a contractor's window is among them.
  test("its code has no way to a card's button or to the contractor's window", async () => {
    const code = await readFile(new URL("../public/js/guide.js", import.meta.url), "utf8");
    assert.equal(code.match(/\.click\(\)/g).length, 1);
    assert.match(code, /const buttonOf = \(what\) => \(what === "limit" \? \$\('#board \[data-choice="limit"\]'\) : stepButton\(what === "confirm" \? 3 : what\)\);/);
    assert.doesNotMatch(code, /data-open-window|dispatchEvent\(new (?:Mouse|Pointer)/);
    assert.doesNotMatch(code, /data-d="decline"|data-main/);
  });
});

describe("what has left this page", () => {
  test("what came back, in a few words", () => {
    const words = (detail) => backWords({ usd: null, answers: null, code: null, signed: true, why: "", ...detail });
    assert.equal(words({ kind: "offer", usd: 204 }), "signed offer, $204");
    assert.equal(words({ kind: "offer", usd: 204, signed: false }), "offer, $204");
    assert.equal(words({ kind: "declined", signed: false }), "declined");
    assert.equal(words({ kind: "answers", answers: ["no", "no", "yes"] }), "no, no, yes, signed");
    assert.equal(words({ kind: "booked", code: "TMB-9E1F2E" }), "booked, TMB-9E1F2E");
    assert.equal(words({ kind: "chat" }), "an answer, in the chat");
    assert.equal(words({ kind: "failed", signed: false }), "no answer");
    assert.equal(words({ kind: "failed", why: "The price is another one.", signed: false }), "nothing the board could take");
  });

  test("how many, and what has not been sent, as long as that is so", () => {
    assert.deepEqual([countWords(0), countWords(1), countWords(3)], ["nothing yet", "1 request", "3 requests"]);
    const request = (step, more = {}) => ({ step, ...more });
    const NOT_YET = "Not sent so far: your address, your apartment, your name. Not sent to any site: your limit.";
    assert.equal(footWords([request(1), request(1), request(2)]), NOT_YET);
    assert.equal(footWords([request(1)], { whole: true }), "Not sent so far: your address, your name. Not sent to any site: your limit.");
    // The address goes once the contractor's window opens: until it is known that it did not, nothing is said of it.
    assert.equal(footWords([request(1), request(3)]), "Not sent to any site: your limit.");
    assert.equal(footWords([request(1), request(3, { opened: true })]), "Not sent to any site: your limit.");
    assert.equal(footWords([request(1), request(3, { opened: false })]), NOT_YET);
    // A text of the open chat may tell anything in words of its own.
    assert.equal(footWords([request(1), request(null)]), "");
  });

  test("each request with its own answer, a recorded one in a list of its own; the limit's changes between them, those with no request in between as one", () => {
    Journal.sent({ id: "r1", party: "larkspur", host: "sample-larkspur.pages.dev", step: 1, says: "the order, Bronx, the deadline", live: true }, { plan: 1 });
    Journal.sent({ id: "r2", party: "larkspur", host: "sample-larkspur.pages.dev", step: 1, says: "the order, Bronx, the deadline", live: false }, { plan: 2 });
    Journal.back({ id: "r1", kind: "offer", usd: 204, signed: true });
    Journal.back({ id: "r9", kind: "declined" });
    assert.deepEqual([Journal.entries.length, Journal.recorded.length], [1, 1]);
    assert.deepEqual([Journal.entries[0].back, Journal.recorded[0].back], ["signed offer, $204", ""]);
    const limit = (from, to, live = true) => Journal.limit({ from, to, at: new Date(), live }, { plan: live ? 1 : 2 });
    limit(150, 160);
    limit(160, 185);
    limit(150, 185, false);
    // The contractor's window was never opened: what the card said would go did not.
    Journal.sent({ id: "r3", party: "tamarack", host: "sample-tamarack.pages.dev", step: 3, says: "your address, the apartment (number hidden)", live: true }, { plan: 1 });
    Journal.back({ id: "r3", kind: "failed", why: "Not booked", opened: false, says: "the visit time, the offer's number, the receipt's hash" });
    limit(185, 200);
    limit(200, 185);
    assert.deepEqual([Journal.entries[0].says, Journal.entries[1].says], ["the order, Bronx, the deadline", "the visit time, the offer's number, the receipt's hash"]);
    assert.match(footWords(Journal.entries), /^Not sent so far: your address/);
    const lines = (plan, live) => Journal.lines(plan, live).map((entry) => entry.id ?? `${entry.from} to ${entry.to}`);
    assert.deepEqual([lines(1, true), lines(2, false), lines(3, true)], [["r1", "150 to 185", "r3"], ["r2", "150 to 185"], []]);
  });
});

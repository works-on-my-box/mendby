// The tenant's own window in step 2: the words of the card that opens it, of the scenes while it is open and once it has answered, of the
// list of what has left the page and of the chat, by who said when the door is open; and the window in the example run. That a browser
// opens it, and that the note is in no request of this page, is in scenario/tenant-note.mjs.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { before, describe, test } from "node:test";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildSite } from "../build.mjs";

const OUT = fileURLToPath(new URL("../../dist/test-site-tenant-note/", import.meta.url));
let words, guide, journal, board;
before(async () => {
  await buildSite({ out: OUT });
  const load = (file) => import(pathToFileURL(path.join(OUT, "public/js", file)).href);
  words = await load("board-words.js");
  guide = await load("guide.js");
  journal = await load("journal.js");
  board = await readFile(path.join(OUT, "public/js/board.js"), "utf8");
});

// Board.state() in step 2 of the example: one offer fits, and the tenant's page has the times.
const state = (more = {}) => ({ planned: true, live: true, running: true, quiet: true, led: true, run: true, slow: false, slowSites: [], next: "", ready: true, unopened: false, fresh: false, first: false, doorAsked: true, times: 3,
  names: { larkspur: "Larkspur Repairs", tamarack: "Tamarack Repairs", thriftwell: "Thriftwell Repairs" }, answered: "", blocked: false, limits: [], recordedWindow: false, recordedDoor: false, opened: false, told: "", step: 2,
  asking: { step: 2, of: 1, left: ["tenant-door"], sent: ["tenant-door"] }, waitingCard: null, offers: [{ party: "tamarack", usd: 185, fits: true, over: false }], declined: ["thriftwell"], refused: [], silent: [], door: true, answers: null,
  limit: 185, fits: 1, raiseTo: null, picked: null, booked: null, trouble: "", model: { state: "trial", why: "", limit: null, label: "Qwen3.8 Flash" }, message: "", ...more });
const tamarack = { party: "tamarack", usd: 185, window: "2027-01-02T09:00", hours: 2, taken: false, name: "Tamarack Repairs", when: "Sat, Jan 2, 9 to 11 AM", late: false, second: false, tooLate: false, others: 0, spareDays: 24, overdue: false, read: "" };
const card = { waitingCard: { kind: "window", party: "tenant-door", step: 2, all: false } };
const answered = { answers: ["no", "yes", "yes"], step: 3, picked: tamarack, asking: { step: 2, of: 1, left: [], sent: ["tenant-door"] } };
const said = (s) => { const scene = words.sceneOf(state(s)); return scene && [scene.scene, scene.title, scene.line]; };

describe("the card of the tenant's window", () => {
  test("says whose side comes now and that the visitor answers for the tenant, where the words stay, and has the way without a window", () => {
    assert.deepEqual(words.TENANT_CARD, {
      next: "Next, you answer for the tenant.",
      title: "Now the tenant's side.", who: "In this run you answer for the tenant.",
      lines: ["The repair needs the door open. Say when, on the tenant's own page: an example note is there, or write yours.", "Your words stay there. The owner gets yes or no, and how long a visit may take."],
      open: "Open the tenant's page", show: "Show the tenant's window", sample: "Answer by the sample hours",
      blocked: "Your browser blocked the window. Allow pop-ups for this page and press again, or answer by the sample hours.",
    });
  });

  test("is the tenant's scene, and what waits for the visitor; the page never presses it", () => {
    assert.deepEqual(words.sceneOf(state(card)), { scene: "card", card: 2 });
    assert.deepEqual(words.sceneOf(state({ recordedDoor: true, live: false })), { scene: "card", card: 2 });
    assert.equal(guide.waitsFor(state(card)), "window");
    assert.equal(guide.leadsOn(state(card)), true);
    for (const mode of ["live", "recording"]) assert.equal(guide.pressOf(state(card), { mode, auto: true }), null);
  });
});

describe("the scenes after it", () => {
  test("while the window is open it is there that the visitor goes on, and the way without it stands here", () => {
    assert.deepEqual(said({ opened: true }), ["door", "Now the tenant's side.", "In this run you answer for the tenant. Go on in the window that has opened: press “Read my note” there, choose how long a visit may take, then press “That's right”."]);
    assert.equal(words.sceneOf(state({ opened: true })).act, "sample");
    assert.equal(guide.waitsFor(state({ opened: true })), "");
    assert.deepEqual(said({}), ["door", "The tenant's page is answering.", "It got three visit times. No address, no price."]);
  });

  test("what the tenant said stands for a moment before the visit that comes of it", () => {
    const NOTE = "The tenant's words stayed on its site. This page got yes or no, and how long a visit may take, signed.";
    assert.deepEqual(said({ ...answered, told: "note" }), ["door", "The tenant said yes to 2 of 3 visit times.", NOTE]);
    assert.deepEqual(said({ ...answered, asking: null, running: false, told: "note" }), ["door", "The tenant said yes to 2 of 3 visit times.", NOTE]);
    assert.deepEqual(said({ ...answered, told: "closed" }), ["door", "The tenant's page said yes to 2 of 3 visit times.", "Nobody answered in its window, so it went by its sample hours."]);
    assert.equal(said({ ...answered, answers: ["no", "no", "no"], picked: null, told: "note" })[1], "The tenant said no to all 3 visit times.");
    assert.equal(said({ ...answered, answers: ["no"], picked: null, told: "note" })[1], "The tenant said no to the one visit time.");
    // Then the visit, with no moment in between when there was no window.
    for (const told of ["", "sample"]) assert.equal(said({ ...answered, told })[0], "picked");
    // Its button is not there yet: nothing waits for the visitor.
    assert.equal(words.sceneOf(state({ ...answered, asking: null, running: false, told: "note" })).act ?? null, null);
    assert.equal(guide.waitsFor(state({ ...answered, asking: null, running: false, told: "note" })), "");
    assert.equal(guide.waitsFor(state({ ...answered, asking: null, running: false })), "confirm");
  });
});

describe("what the note has changed", () => {
  const [larkspur, picked] = [{ contractor: "Sample Larkspur Repairs", window: "2026-12-29T13:00", usd: 265 }, { contractor: "Sample Tamarack Repairs", window: "2027-01-02T09:00", usd: 198 }];
  const lines = (more = {}, longest = 4) => words.movedWords({ was: larkspur, picked, no: true, first: true, ...more }, longest).map((line) => line.replaceAll("\u00a0", " "));

  test("in three lines: that it has, the visit it said no to and the one that is picked", () => {
    assert.deepEqual(lines(), ["The tenant's note changed the visit.", "Earliest offered: Tue Dec 29, 1 PM, Larkspur Repairs, $265. The note said no.", "Picked: Sat Jan 2, 9 AM, Tamarack Repairs, $198."]);
    assert.equal(words.NOTE_MOVED, lines()[0]);
  });

  test("says neither earliest of a time that is not, nor no of a yes for shorter visits", () => {
    assert.equal(lines({ first: false })[1], "Without the note: Tue Dec 29, 1 PM, Larkspur Repairs, $265. The note said no.");
    assert.equal(lines({ no: false }, 1)[1], "Earliest offered: Tue Dec 29, 1 PM, Larkspur Repairs, $265. The note said yes only to visits of up to 1 hour: the length chosen there, or less where the door shuts sooner.");
  });

  test("stands at the door, then with the picked visit, and in no other scene", () => {
    const moved = lines();
    assert.deepEqual(words.sceneOf(state({ ...answered, told: "note", moved })).moved, moved);
    assert.deepEqual(words.sceneOf(state({ ...answered, moved })).moved, moved);
    assert.equal(words.sceneOf(state({ ...answered, moved: null })).moved, null);
    for (const s of [{ opened: true }, {}, { ...answered, asking: null, running: false, step: "done", booked: { party: "tamarack", code: "TMB-1", signed: true } }]) assert.equal(words.sceneOf(state({ ...s, moved })).moved, undefined);
  });
});

describe("what is told of it afterwards", () => {
  test("in the list of what has left the page, under the tenant's line, by who has answered", () => {
    assert.deepEqual(["note", "sample", "closed", ""].map(words.doorBy), ["The tenant's words stayed on its site.", "Answered by the page's sample hours.", "Nobody answered in its window: it went by its sample hours.", ""]);
    const { Journal } = journal;
    Journal.sent({ id: "r1", party: "tenant-door", host: "sample-tenant-door.pages.dev", step: 2, says: "3 visit times, the contractors' signed lists", live: true }, { plan: 7 });
    Journal.back({ id: "r1", kind: "answers", answers: ["no", "yes", "yes"], signed: true, by: "note" });
    assert.deepEqual([Journal.entries[0].back, Journal.entries[0].by], ["no, yes, yes, signed", "note"]);
    Journal.sent({ id: "r2", party: "tenant-door", host: "sample-tenant-door.pages.dev", step: 2, says: "", live: true }, { plan: 7 });
    Journal.back({ id: "r2", kind: "answers", answers: ["no"], signed: true });
    assert.equal(Journal.entries[1].by, "", "an answer from before there was a window");
    // And that the note has changed the visit, with the answer that did it.
    Journal.back({ id: "r2", kind: "answers", answers: ["no"], signed: true, by: "note", moved: true });
    assert.deepEqual(Journal.entries.map((entry) => entry.moved), [false, true]);
  });

  test("on the tag of the tenant's line: the visitor's note, or the sample answers of the page", () => {
    assert.deepEqual(["note", "sample", "closed", ""].map(words.doorTag), ["your note", "sample answers", "sample answers", "sample answers"]);
  });

  test("and to the assistant of the chat, only of a note", () => {
    const repair = { violation: {}, apartment: "4D", plans: 1, doorNeeded: true, partners: [{ id: "tenant-door", role: "tenant", name: "Sample tenant page" }], asked: new Map(), offers: new Map(), rejected: new Map() };
    const line = (by) => words.gotLines(repair, [{ party: "tenant-door", step: 2, plan: 1, text: "Is it?", back: "answers", answers: { "2027-01-02T09:00": "yes" }, by }])[0].replaceAll("\u00a0", " ");
    assert.ok(line("note").endsWith("It answered yes to Sat, Jan 2, 9 AM. The tenant's words stayed on its site: this page got yes or no, and how long a visit may take."));
    for (const by of ["sample", "closed", undefined]) assert.ok(line(by).endsWith("It answered yes to Sat, Jan 2, 9 AM."));
  });
});

// data/example-run.json has the window's part (door) once it is recorded through the window; a record from before it plays as it did.
test("what the recorded run keeps of the window: the note, and the rows as they were confirmed, each with its place in the note", async () => {
  const { door, steps } = JSON.parse(await readFile(new URL("../../data/example-run.json", import.meta.url), "utf8"));
  if (!door) return;
  assert.ok(door.note && door.lang && door.rows.length);
  for (const { days, when, open, at: [from, to] } of door.rows) assert.ok(days && when && typeof open === "boolean" && from >= 0 && from < to && to <= door.note.length);
  assert.doesNotMatch(JSON.stringify(steps), new RegExp(door.note.slice(0, 12)), "the page that asked got no word of it");
});

test("the page asks for the window only by the action that no assistant is told of, and knows no more of a note than who answered", () => {
  assert.equal(board.match(/answer_by_note/g).length, 2, "once in a comment, once in the request");
  assert.doesNotMatch(board, /door-note|\/api\/note|reading:/);
});

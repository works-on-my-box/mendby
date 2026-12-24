// A press on the board (public/js/press.js): what is drawn waits for its end, once for each part, and
// always comes. A page of its own here: an event target, and elements that only know whether they are
// on the board. A press that ends in a click needs a browser: scenario/run.mjs (press-…).
import assert from "node:assert/strict";
import { test } from "node:test";
import { Press } from "../public/js/press.js";

const board = { closest: (what) => (what === "input" ? null : board) };
const field = { closest: () => field };
const elsewhere = { closest: () => null };

function page() {
  const target = new EventTarget();
  const press = Object.assign(Object.create(Press), { pointer: null, lifted: false, waiting: new Map() });
  press.watch(target);
  const send = (type, values = {}) => {
    const ev = new Event(type);
    for (const [name, value] of Object.entries({ pointerId: 0, isPrimary: true, button: 0, relatedTarget: null, ...values })) Object.defineProperty(ev, name, { value });
    target.dispatchEvent(ev);
  };
  return { press, send };
}

test("during a press each part of the board is drawn once, after its end, and with no press at once", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { press, send } = page();
  const drawn = [];
  press.after("rows", () => drawn.push("rows, no press"));
  assert.deepEqual(drawn.splice(0), ["rows, no press"]);

  send("pointerdown", { target: board });
  press.after("rows", () => drawn.push("rows 1"));
  press.after("message", () => drawn.push("message"));
  press.after("rows", () => drawn.push("rows 2"));
  send("pointerup");
  assert.deepEqual(drawn, [], "up, and the click has not come yet");
  t.mock.timers.tick(500);
  assert.deepEqual(drawn, ["rows 2", "message"], "no click in half a second");
  t.mock.timers.tick(20_000);
  assert.equal(drawn.length, 2);
});

test("a press ends when the pointer leaves the board or the browser takes it over, and in ten seconds in any case", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const [how, values] of [["pointerout", { relatedTarget: elsewhere }], ["pointerout", {}], ["pointercancel", {}], ["dragstart", {}], ["contextmenu", {}], ["blur", {}]]) {
    const { press, send } = page();
    let drawn = 0;
    send("pointerdown", { target: board });
    press.after("rows", () => { drawn += 1; });
    send("pointerout", { relatedTarget: board });
    assert.equal(drawn, 0, "still on the board");
    send(how, values);
    assert.equal(drawn, 1, how);
  }
  const { press, send } = page();
  let over = false;
  send("pointerdown", { target: board });
  const waits = press.over().then(() => { over = true; });
  t.mock.timers.tick(9_999);
  await Promise.resolve();
  assert.equal(over, false);
  t.mock.timers.tick(1);
  await waits;
  assert.equal(over, true);
});

test("a finger that is lifted leaves the page before its click: the board waits for the click", (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { press, send } = page();
  let drawn = 0;
  send("pointerdown", { target: board, pointerId: 7 });
  press.after("rows", () => { drawn += 1; });
  send("pointerup", { pointerId: 7 });
  send("pointerout", { pointerId: 7 });
  assert.equal(drawn, 0);
  t.mock.timers.tick(500);
  assert.equal(drawn, 1);
});

test("a press outside the board, on a form field, with another button or another finger holds nothing", () => {
  for (const values of [{ target: elsewhere }, { target: field }, { target: board, button: 2 }, { target: board, isPrimary: false }]) {
    const { press, send } = page();
    let drawn = 0;
    send("pointerdown", values);
    press.after("rows", () => { drawn += 1; });
    assert.equal(drawn, 1);
  }
});

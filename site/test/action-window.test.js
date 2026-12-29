// A partner's own window, closed right after it has answered: the runtime's client (runtime/action-transport.js) takes the answer whichever comes
// first, the message or its own look at the window, and refuses as before when there was none. On a phone this page sleeps while the visitor is in the
// window; the window's own way back is in parties/test/visit-window.mjs and note-window.mjs, and the whole way in scenario/one-press.mjs.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";

const PARTNER = "https://sample-tamarack.pages.dev";
const URL_OF_BRIDGE = `${PARTNER}/bridge/action-bridge.html`;
let client, saved;
before(async () => {
  saved = globalThis.window;
  globalThis.window = new EventTarget();
  client = await import("../../runtime/action-transport.js");
});
after(() => { globalThis.window = saved; });

// A window that is open and has said that it is ready. -> { call: the answer of the action asked in it, reply(value), close() }.
async function asked(t) {
  const popup = { closed: false, port: null, postMessage(_, origin, [port]) { assert.equal(origin, PARTNER); popup.port = port; }, close() { popup.closed = true; } };
  client.setActionWindowPrompt(async () => popup);
  const own = new client.ActionBridgeClient(URL_OF_BRIDGE, "Tamarack");
  const connected = own.connect(true);
  await new Promise((done) => setImmediate(done));
  const ready = Object.assign(new Event("message"), { data: { protocol: "nsdeploy-actions-v1", type: "ready" }, origin: PARTNER, source: popup });
  window.dispatchEvent(ready);
  t.mock.timers.tick(0);
  await connected;
  const requests = [];
  popup.port.onmessage = ({ data }) => requests.push(data);
  const call = own.request("execute", { name: "book_visit", args: {}, requestId: "one", slyData: {} }).then((value) => ({ value }), (error) => ({ error: error.message }));
  while (!requests.length) await new Promise((done) => setImmediate(done));
  let settled = null;
  call.then((result) => { settled = result; });
  const seen = async () => { for (let i = 0; i < 20; i++) await new Promise((done) => setImmediate(done)); return settled; };
  // As the message comes from the window that has sent it: straight to the client, for a port of a page that is gone brings no more.
  const reply = (value) => own.port?.onmessage({ data: { id: requests[0].id, ok: true, value } });
  t.after(() => { popup.port.close(); own.dispose(); });
  return { popup, own, reply, seen };
}
const BOOKED = { ok: true, reference: "TMB-6E0049" };

test("the answer comes first, then the window is seen to be closed", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const { popup, own, reply, seen } = await asked(t);
  popup.closed = true;
  reply(BOOKED);
  assert.deepEqual(await seen(), { value: BOOKED });
  own.dispose(); // as the registry does with every action that is over
  t.mock.timers.tick(5000);
  assert.deepEqual(await seen(), { value: BOOKED });
});

test("the window is seen to be closed first, and the answer that it had sent is taken all the same", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const { popup, reply, seen } = await asked(t);
  popup.closed = true;
  t.mock.timers.tick(500); // the clock of the page that has just woken
  assert.equal(await seen(), null, "not lost at once");
  t.mock.timers.tick(1000);
  reply(BOOKED);
  assert.deepEqual(await seen(), { value: BOOKED });
});

test("closed with no answer it is refused in the words it had, a second and a half later than the window is seen to be closed", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const { popup, reply, seen } = await asked(t);
  t.mock.timers.tick(60_000);
  assert.equal(await seen(), null, "an open window is waited for");
  popup.closed = true;
  t.mock.timers.tick(500);
  t.mock.timers.tick(1499);
  assert.equal(await seen(), null);
  t.mock.timers.tick(1);
  assert.deepEqual(await seen(), { error: "Action bridge closed; outcome unknown." });
  reply(BOOKED);
  assert.deepEqual(await seen(), { error: "Action bridge closed; outcome unknown." }, "nothing comes after that");
});

// A partner's page in a hidden frame that has not come yet. frameWaitMs: as js/board.js gives it to the runtime's registry, or none.
// -> { over: how it has ended, windows: how many were asked for, frames }.
async function inFrame(t, frameWaitMs) {
  const saved = globalThis.document;
  const seen = { over: null, windows: 0, frames: 0 };
  globalThis.document = { createElement: () => ({ contentWindow: {}, remove() {} }), body: { append() { seen.frames += 1; } } };
  t.after(() => { globalThis.document = saved; });
  client.setActionWindowPrompt(() => { seen.windows += 1; return new Promise(() => {}); });
  const registry = { ...(frameWaitMs ? { frameWaitMs } : {}), entries: new Map(), discoveryIssues: [], register() {} };
  const ask = () => client.registerRemoteActions(registry, { base: PARTNER, network: "tamarack_repairs" }, { brand: "Tamarack", actions: { version: 1, bridge: "./bridge/action-bridge.html" } })
    .then(() => { seen.over = "read"; }, (error) => { seen.over = error.message; });
  const after = async (ms) => { t.mock.timers.tick(ms); for (let i = 0; i < 20; i++) await new Promise((done) => setImmediate(done)); return { ...seen }; };
  ask();
  return { ask, after };
}

test("a hidden frame has ten seconds, and then a window is asked for: as the runtime has it, where the page says nothing", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const { after: later } = await inFrame(t);
  assert.deepEqual(await later(9999), { over: null, windows: 0, frames: 1 });
  assert.deepEqual(await later(1), { over: null, windows: 1, frames: 1 });
});

test("where the page says how long, the frame has that time, no window is asked for, and the next request tries a frame again", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const { ask, after: later } = await inFrame(t, () => 30_000);
  assert.deepEqual(await later(29_999), { over: null, windows: 0, frames: 1 });
  const ended = await later(1);
  assert.match(ended.over, /^Action bridge unavailable\. .* no action was sent\.$/);
  assert.deepEqual([ended.windows, ended.frames], [0, 1]);
  ask();
  assert.deepEqual([(await later(0)).windows, (await later(0)).frames], [0, 2]);
});

// What the board lets through to a partner's own page: the action bridge as the runtime registers it,
// with the page's code around it (Board.watchBridges). And the message of a step that asked no site:
// what the page sends then, and what the assistant reads before it. No browser: the board's drawing is
// not here, scenario/run.mjs plays it.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Engine } from "../../runtime/engine.js";
import { DeadlineClock } from "../../runtime/runner.js";
import { buildSite } from "../build.mjs";

const out = fileURLToPath(new URL("../../dist/test-site-board/", import.meta.url));
const { partners } = await buildSite({ out });
async function page(t) {
  // The page starts to read its copy of the city's data as it loads; nothing here needs it.
  t.mock.method(globalThis, "fetch", () => new Promise(() => {}));
  const load = (file) => import(pathToFileURL(`${out}public/js/${file}`).href);
  return { Board: (await load("board.js")).Board, repair: (await load("page.js")).repair };
}

test("the tenant's page gets the contractors' lists with step 2 only, for the times of the call, and never what the model wrote in their place", async (t) => {
  const { Board, repair } = await page(t);

  // Two offers on the board, with their lists; the limit has left only Larkspur's times to ask about.
  const list = (id) => ({ statement: `${id}'s list`, sig: "s" });
  const offer = (id, windows) => ({ partner: id, windows, times: list(id) });
  repair.offers = new Map([["larkspur", offer("larkspur", ["2026-12-09T09:00", "2026-12-09T13:00"])], ["thriftwell", offer("thriftwell", ["2026-12-08T09:00"])]]);
  repair.askedWindows = ["2026-12-09T09:00", "2026-12-09T13:00"];

  const registered = new Map();
  const actions = { register: (scope, definition, execute) => registered.set(`${scope.network} ${definition.name}`, execute) };
  Board.watchBridges(actions);
  const got = [];
  const share = (id, name, effect = "read") => {
    const { page, network } = partners.find((p) => p.id === id);
    actions.register({ base: page.replace(/\/$/, ""), network }, { name, effect }, async (args) => { got.push(args); return { ok: true }; });
    return registered.get(`${network} ${name}`);
  };
  const ask = share("tenant-door", "answer_windows");
  const sent = async (step, args) => {
    Board.turnStep = step;
    const given = Object.freeze({ ...args });
    await ask(given);
    assert.deepEqual(given, args, "the call itself is not changed");
    return got.pop();
  };
  const windows = ["2026-12-09T09:00"];
  const written = [{ statement: "a list of the model's own", sig: "x" }];
  assert.deepEqual(await sent(2, { windows }), { windows, offered: [list("larkspur")] });
  assert.deepEqual(await sent(2, { windows, offered: written }), { windows, offered: [list("larkspur")] });
  assert.deepEqual(await sent(2, { windows, offered: [] }), { windows, offered: [list("larkspur")] });
  // The times the call names, not the ones the board would ask about by now.
  const both = ["2026-12-08T09:00", ...windows];
  assert.deepEqual(await sent(2, { windows: both }), { windows: both, offered: [list("larkspur"), list("thriftwell")] });
  // Nothing to put in: the model's own list goes all the same.
  const none = ["2026-12-10T09:00"];
  assert.deepEqual(await sent(2, { windows: none, offered: written }), { windows: none });
  // In the open chat, and in another step, no list goes.
  for (const step of [null, 1, 3]) assert.deepEqual(await sent(step, { windows, offered: written }), { windows }, `step ${step}`);

  // Another partner's action gets its arguments as they are.
  Board.turnStep = 2;
  const job = { trade: "carpentry", offered: written };
  await share("larkspur", "get_offer")(job);
  assert.equal(got.pop(), job);
});

test("a contractor's window stops the message's clock while it is open, and lets the next card through however it ends", async (t) => {
  const { Board } = await page(t);
  Board.engine = new Engine({ originUrl: "https://example.com" });
  const composition = { deadline: Date.now() + 90_000 };
  composition.clock = new DeadlineClock(composition);
  Board.composition = composition;
  const card = () => Board.engine.askVisitor(async () => "allow", composition);

  // A window that is never done or closed: over when the action's own time is up.
  const action = new AbortController();
  const open = Board.inWindow(() => new Promise(() => {}), action.signal);
  const next = card();
  await new Promise((done) => setTimeout(done, 20));
  assert.notEqual(composition.clock.pausedAt, null, "the clock stands still");
  action.abort();
  await assert.rejects(open, /stopped/);
  assert.equal(await next, "allow");
  assert.equal(composition.clock.pausedAt, null, "the clock goes on");

  // One whose time was up before its turn came is not opened.
  await assert.rejects(Board.inWindow(() => assert.fail("opened"), AbortSignal.abort()), /stopped/);
  // One the contractor's site refuses.
  await assert.rejects(Board.inWindow(async () => { throw new Error("Action bridge closed; outcome unknown."); }, new AbortController().signal), /bridge closed/);
  assert.equal(await card(), "allow");
  composition.clock.end();

  // With no message known it runs as it is, past the runtime's row of cards.
  Board.composition = null;
  Board.engine.askVisitor = () => assert.fail("asked");
  assert.equal(await Board.inWindow(async () => "done", undefined), "done");
});

// A step's message from its press to its end, as the board sees it: a page with nothing on it but the chat's
// field and its Send button, whose press begins a message as on the real page (site.js), and the runtime's
// events given by hand. Whether the page draws it right is for scenario/run.mjs.
const REPLY_IN = "The answers are in. The board above shows the result.";
const REPLY_MISSING = "One site did not answer. The board shows which.";
const NOT_ASKED = "Not asked. Press step 1 again to ask it.";
const u = (content) => ({ role: "user", content });
const a = (content) => ({ role: "assistant", content });
const building = { id: "300001", label: "100 SAMPLE STREET, Brooklyn 11201", address: { boroid: "3" }, officialUrl: "https://hpdonline.nyc.gov/hpdonline/building/300001" };
const violation = (id = "17000001") => ({ id, class: "B", classWord: "hazardous", apartment: "11E", status: "NOV SENT OUT",
  text: "PAINT WITH LIGHT COLORED PAINT THE PLASTERED SURFACES", correctBy: "2027-01-10", certifyBy: "2027-01-15", when: "correct by 2027-01-10",
  work: { type: "general_repair", label: "General repair" }, plan: { offered: true, reason: null } });

async function chatPage(t) {
  const { Board, repair } = await page(t);
  const { Access } = await import(pathToFileURL(`${out}public/js/access.js`).href);
  const sent = [];
  const input = { value: "", disabled: false, dispatchEvent() {} };
  const send = { click() {
    if (Board.chatStarting) return;
    sent.push(input.value);
    Board.holdStart("chatStarting");
  } };
  const parts = { "#ns-input": input, "#ns-send": send, "#owner-limit": { value: String(repair.ownerLimit), readOnly: false }, "#owner-limit-range": { disabled: false },
    "#owner-limit-why": { childNodes: [], replaceChildren() {} } };
  globalThis.document = { body: {}, activeElement: {}, querySelector: (selector) => parts[selector] ?? null, querySelectorAll: () => [], dispatchEvent() {} };
  const today = repair.today;
  repair.today = () => "2026-12-24";
  const fresh = () => {
    clearTimeout(Board.startTimer);
    Object.assign(Board, { engine: { history: [] }, example: null, notes: new Map(), stepTexts: new Set(), chatStarting: false, turnActive: false, turnStep: null, named: null,
      sent: null, again: false, holdUntil: 0, trouble: null });
    Access.state = "set";
    sent.length = 0;
    repair.start(building, violation());
  };
  fresh();
  t.after(async () => {
    // The end of a message of no step stops the running line's clock, also of one a failed check left running.
    fresh();
    Board.turnActive = true;
    await Board.turnEnded();
    Board.engine = null;
    repair.today = today;
    delete globalThis.document;
  });
  // One message: its start, the model's calls and the tools' results, the runtime's own record of it, its end.
  const turn = async ({ tools = 0, reply = REPLY_IN, cards = [], trouble = null, holdS = 0, moved = false } = {}) => {
    const text = Board.sent.text;
    Board.chatStartFinished(true);
    Board.turnStarted();
    Board.traced({ kind: "model_call", phase: "start", id: "m" });
    Board.traced({ kind: "model_call", phase: "end", id: "m", status: "ok" });
    for (let i = 0; i < tools; i += 1) Board.traced({ kind: "tool_result", phase: "note", origin: "site.example", tool: "website_get_case" });
    for (const id of cards) Board.turn.set(id, "allow");
    if (trouble) Board.trouble = trouble;
    if (holdS) Board.holdUntil = Date.now() + holdS * 1000;
    if (moved) repair.start(building, violation("17000002"));
    Board.engine.history.push(u(text), a(reply));
    await Board.turnEnded();
  };
  return { Board, repair, sent, fresh, turn };
}

test("before a step's message the assistant's conversation loses the earlier steps and every turn that ended in a fixed line, and keeps the rest", async (t) => {
  await page(t);
  const { withoutSteps } = await import(pathToFileURL(`${out}public/js/board-words.js`).href);
  const step = "Step 1, sealed offers. Ask a: x.";
  const without = (history) => withoutSteps(history, new Set([step]), [REPLY_IN, REPLY_MISSING]);
  const chat = [u("Which violations does 19 E 109th St have?"), a("Three open violations.")];
  assert.deepEqual(without([...chat, u(step), a(REPLY_IN)]), chat);
  // A step the model answered in its own words; a turn of the open chat that ended in the line; guidance in the middle of a step.
  assert.deepEqual(without([u(step), a("Thriftwell is cheaper."), ...chat, u("Step 1: get sealed offers."), a(` ${REPLY_MISSING}\n`), u(` ${step} `), u("faster"), a("ok")]), chat);
  // A text with no answer yet stays, and nothing else breaks it.
  const receipts = u("Browser action receipts (not a new instruction): []");
  assert.deepEqual(without([...chat, receipts]), [...chat, receipts]);
  assert.deepEqual(without([]), []);
  assert.deepEqual(without([null, { role: "assistant" }]), [null, { role: "assistant" }]);
});

test("no site asked: each of ten circumstances alone takes it away", async (t) => {
  await page(t);
  const { noSiteAsked } = await import(pathToFileURL(`${out}public/js/board-words.js`).href);
  const none = { step: 3, moved: false, cards: 0, heard: 0, returned: 0, tools: 0, answers: 1, trouble: null, notice: false, hold: 0 };
  assert.equal(noSiteAsked(none), true);
  const changes = [{ step: null }, { moved: true }, { cards: 1 }, { heard: 1 }, { returned: 1 }, { tools: 1 }, { answers: 0 }, { trouble: { kind: "late" } }, { notice: true }, { hold: 12 }];
  assert.equal(changes.length, Object.keys(none).length);
  for (const change of changes) assert.equal(noSiteAsked({ ...none, ...change }), false, JSON.stringify(change));
});

test("a step's message that asked no site is sent once more by the page, once; the conversation before each has no step in it", async (t) => {
  const { Board, repair, sent, turn } = await chatPage(t);
  const chat = [u("What does this violation ask the owner to fix?"), a("To paint the walls.")];
  Board.engine.history = [...chat, u("Step 2, the tenant's door. Ask door_times: x?"), a(REPLY_IN)];
  assert.equal(Board.sendStep(1), true);
  assert.equal(sent.length, 1);
  assert.match(sent[0], /^Step 1, sealed offers\. Ask /);
  assert.deepEqual(Board.engine.history, chat, "the earlier turn with the line is out before the message goes");
  assert.deepEqual([Board.turnStep, Board.again, Board.chatStarting], [1, false, true]);

  // The model answers with the line and calls no tool: the same message goes once more, with no gap.
  await turn();
  assert.deepEqual(sent, [sent[0], sent[0]]);
  assert.deepEqual([Board.turnStep, Board.again, Board.chatStarting, Board.running], [1, true, true, true]);
  assert.deepEqual(Board.engine.history, chat, "and so is the message that asked no one");
  assert.equal(Board.notes.size, 0, "the partners' rows say nothing of it");

  // The same again: there is no third message, and the rows say what to do.
  await turn();
  assert.equal(sent.length, 2);
  assert.deepEqual([Board.turnStep, Board.again, Board.turnActive], [null, false, false]);
  assert.deepEqual([...Board.notes], repair.contractors.map((p) => [p.id, NOT_ASKED]));

  // A press of the visitor after that may have its own second message, here one that asks a partner.
  Board.notes.clear();
  assert.equal(Board.sendStep(1), true);
  await turn();
  assert.equal(sent.length, 4);
  await turn({ cards: ["larkspur"] });
  assert.equal(sent.length, 4);
});

test("no second message after a card, a tool call, a provider's refusal, another violation or a provider's wait", async (t) => {
  const { Board, sent, fresh, turn } = await chatPage(t);
  Board.sendStep(1);
  await turn();
  assert.equal(sent.length, 2, "with none of them there is one");
  for (const how of [{ cards: ["larkspur"] }, { tools: 1 }, { trouble: { kind: "busy", step: 1 } }, { moved: true }, { holdS: 30 }]) {
    fresh();
    Board.sendStep(1);
    await turn(how);
    assert.equal(sent.length, 1, JSON.stringify(how));
    assert.deepEqual([Board.turnStep, Board.again], [null, false], JSON.stringify(how));
    if (how.moved) assert.equal(Board.notes.size, 0, "nothing is said of the violation before");
  }
});

test("a second message that does not start ends the step as one that asked no site", async (t) => {
  const { Board, repair, sent, turn } = await chatPage(t);
  Board.sendStep(1);
  await turn();
  assert.deepEqual([sent.length, Board.again], [2, true]);
  Board.chatStartFinished(false);
  assert.deepEqual([Board.turnStep, Board.again, Board.chatStarting, Board.running], [null, false, false, false]);
  assert.deepEqual([...Board.notes], repair.contractors.map((p) => [p.id, NOT_ASKED]));
});

test("while a message runs a step button sends nothing", async (t) => {
  const { Board, sent, turn } = await chatPage(t);
  Board.sendStep(1);
  Board.chatStartFinished(true);
  Board.turnStarted();
  await Board.press(1);
  await Board.press(2);
  assert.equal(sent.length, 1);
  assert.equal(Board.turnStep, 1);
  await turn({ cards: ["larkspur", "thriftwell"] });
});

// The rule of the earlier steps works on the runtime's own record of the conversation: another way of keeping
// it would switch the rule off without a word.
test("the runtime keeps the conversation where the board reads it", async () => {
  assert.deepEqual(new Engine({ originUrl: "https://example.com" }).history, []);
  const runtime = await readFile(new URL("../../runtime/engine.js", import.meta.url), "utf8");
  for (const line of ['this.history.push({ role: "user", content: message })', 'this.history.push({ role: "assistant"']) assert.ok(runtime.includes(line), line);
});

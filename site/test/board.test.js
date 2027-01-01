// What the board lets through to a partner's own page: the action bridge as the runtime registers it,
// with the page's code around it (Board.watchBridges); what of a step's answers needs no model call any
// more (Board.stepAnswer); and a provider's refusal inside its stream. And the message of a step that asked no
// site: what the page sends then, and what the assistant reads before it. No browser: the board's drawing is
// not here, scenario/run.mjs plays it.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { Engine } from "../../runtime/engine.js";
import { AgentNetwork } from "../../runtime/kernel.js";
import { DeadlineClock } from "../../runtime/runner.js";
import { GOOGLE_MINUTE, GROQ_STREAM_MINUTE } from "../../scenario/provider-texts.mjs";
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
  const job = { trade: "cabinets", offered: written };
  await share("larkspur", "get_offer")(job);
  assert.deepEqual(got.pop(), job);
});

test("a contractor's action gets the city's order with step 1 only, as the page's code has it, and never what the model wrote in its place", async (t) => {
  const { Board, repair, share } = await stepRunning(t, 1, ["larkspur", "tamarack"]);
  const got = [];
  const ask = (id, name, properties) => share(id, name, "read", async (args) => { got.push(args); return { ok: true }; }, { properties });
  const job = { job: "walls_ceilings", boro: "BROOKLYN" };
  const fields = { job: {}, boro: {}, order: {} };
  assert.ok(repair.order);
  for (const args of [job, { ...job, order: "OFFER $1" }]) {
    const given = Object.freeze({ ...args });
    await ask("tamarack", "price_job", fields)(given);
    assert.deepEqual(got.pop(), { ...job, order: repair.order });
    assert.deepEqual(given, args, "the call itself is not changed");
    // A site whose action has no field for it is asked as before.
    await ask("larkspur", "get_offer", { job: {}, boro: {} })(given);
    assert.deepEqual(got.pop(), job);
    for (const step of [null, 3]) {
      Board.turnStep = step;
      await ask("tamarack", "price_job", fields)(given);
      assert.deepEqual(got.pop(), job, `step ${step}`);
    }
    Board.turnStep = 1;
  }
});

test("the contractor's window gets the place and the tenant's signed answer from the page's code, in a step and in the open chat, and never what the model wrote in their place; no other action gets them", async (t) => {
  const { Board, repair, start, share } = await stepRunning(t, 3, ["larkspur"]);
  const window = "2026-12-28T13:00";
  const door = { statement: "the tenant's statement", sig: "s" };
  const text = `${"PLASTER ".repeat(80)}END`;
  const pick = (apartment) => Object.assign(repair, { doorSigned: door, receipt: { sha256: "a".repeat(64), text: "{}", receipt: { decision: { party: "larkspur", offer: "LK-1", window, usd: 310 },
    subject: { building: { id: "300001", address: "100 SAMPLE STREET, Brooklyn 11201" }, violation: { id: "17000001", apartment, text }, order: "PLASTER" } } } });
  const visit = { offerId: "LK-1", window, receiptSha256: "a".repeat(64) };
  const written = { ...visit, place: { address: "1 OTHER STREET", violation: "1", text: "x" }, door: { statement: "{}", sig: "x" } };
  const place = { address: "100 SAMPLE STREET, Brooklyn 11201", apartment: "11E", violation: "17000001", text: text.slice(0, 600) };
  const got = [];
  const run = (id, name, effect) => share(id, name, effect, async (args) => { got.push(args); return { ok: true }; });
  for (const step of [3, null]) {
    start();
    Object.assign(Board, { turnStep: step });
    pick("11E");
    for (const args of [visit, written]) {
      const given = Object.freeze({ ...args });
      await run("larkspur", "book_visit", "irreversible")(given);
      assert.deepEqual(got.pop(), { ...visit, place, door }, `step ${step}`);
      assert.deepEqual(given, args, "the call itself is not changed");
    }
    // The whole building: no apartment, and no answer of the tenant's to send.
    for (const none of [null, "", "BLDG", "ENTIRE"]) {
      pick(none);
      await run("larkspur", "book_visit", "irreversible")(written);
      const { apartment, ...rest } = place;
      assert.deepEqual(got.pop(), { ...visit, place: rest }, String(none));
    }
    pick("11E");
    // Another visit than the picked one, and another contractor: no window, and nothing sent.
    for (const [id, args] of [["larkspur", { ...written, window: "2026-12-29T09:00" }], ["thriftwell", written]]) {
      assert.deepEqual(await run(id, "book_visit", "irreversible")(args), { ok: false, reason: "No window was opened: this is not the picked visit. Nothing was booked." });
      assert.equal(got.length, 0);
    }
    // The picked visit once its hour has come in New York, a moment after the step or in the open chat: the reason that step 3 has.
    const { today, clock } = repair;
    Object.assign(repair, { today: () => "2026-12-28", clock: () => "13:00" });
    assert.deepEqual(await run("larkspur", "book_visit", "irreversible")(visit), { ok: false, reason: "The picked time, Mon, Dec 28, 2026 at 13:00, has passed. Ask the contractors again for new times." });
    assert.equal(got.length, 0);
    Object.assign(repair, { today, clock });
    // An action that reads gets the call as it is.
    await run("larkspur", "get_offer", "read")(written);
    assert.deepEqual(got.pop(), written);
  }

  // The visitor plans another violation while the contractor's window waits its turn: what goes is still of the visit it was asked for.
  start();
  pick("11E");
  let turn;
  t.mock.method(Board, "inWindow", (open) => new Promise((done) => { turn = () => done(open()); }));
  const waiting = run("larkspur", "book_visit", "irreversible")(visit);
  repair.start({ ...building, label: "2 OTHER STREET, Brooklyn 11201" }, violation("17000002"));
  turn();
  await waiting;
  assert.deepEqual(got.pop(), { ...visit, place, door });
});

test("the contractor's window is closed with no booking: its row says so at once, and a press of step 3 is a new one, also a press from the moment before the page knew", async (t) => {
  const { Board, repair, start, share } = await stepRunning(t, 3, ["larkspur"]);
  t.mock.method(repair, "isPickedVisit", () => true);
  t.mock.method(repair, "bookingArgs", (args) => args);
  const closed = () => assert.rejects(share("larkspur", "book_visit", "irreversible", async () => { throw new Error("Action bridge closed; outcome unknown."); })({}), /Action bridge closed/);
  const again = (step) => {
    start();
    Object.assign(Board, { turnStep: step, pressed: null, pressedOver: 0 });
    Board.notes.clear();
    Board.askedFrom(3, ["larkspur"]);
  };
  again(3);
  await closed();
  assert.match(Board.notes.get("larkspur"), /^Not booked: /);
  assert.equal(Board.pressed, null);
  Board.keepPress(3);
  assert.equal(Board.pressed?.step, 3);
  // While the window is open a second press is the same one; it counts when the window turns out to be closed already.
  again(3);
  Board.keepPress(3);
  assert.equal(Board.pressed, null);
  await closed();
  assert.equal(Board.pressed?.step, 3);
  // A window of the open chat is no step of the board.
  again(null);
  await closed();
  assert.equal(Board.notes.size, 0);
  assert.equal(Board.pressed, null);
});

const ownNetwork = async () => new AgentNetwork(JSON.parse(await readFile(`${out}public/mendby.network.json`, "utf8")), "mendby");

test("a step's message starts at the agent that asks the step's sites, one contractor or all of them; a message of the chat at the front agent", async (t) => {
  const { Board } = await page(t);
  const network = await ownNetwork();
  Board.startAtAsker(network);
  const starts = (step, named) => { Object.assign(Board, { turnStep: step, named }); return network.findFrontMan(); };
  const contractors = partners.filter((p) => p.role === "contractor").map((p) => p.id);
  assert.equal(starts(null, null), "mendby_assistant");
  assert.equal(starts(1, contractors), "contractor_asker");
  for (const id of contractors) assert.equal(starts(1, [id]), "contractor_asker", `step 1 again, ${id} alone`);
  assert.equal(starts(2, ["tenant-door"]), "tenant_asker");
  for (const id of contractors) assert.equal(starts(3, [id]), "contractor_asker", `step 3 with ${id}`);
  assert.equal(starts(null, null), "mendby_assistant", "the next message of the chat");
  for (const p of partners) assert.equal(network.config.tools.filter((agent) => agent.tools?.includes(p.url)).length, 1, `one agent asks ${p.id}`);
});

test("in a step a partner's network is given the text its card showed, whatever the assistant's call says; the open chat and the partner's own calls keep theirs", async (t) => {
  const { Board } = await chatPage(t);
  const site = "https://site.example";
  const manifest = { allowed_peers: partners.map((p) => new URL(p.url).origin) };
  const engine = new Engine({ originUrl: site });
  engine.top = { base: site, manifest, network: await ownNetwork() };
  // Larkspur's network as the runtime keeps it for every later message; nothing may be written into it.
  const { url, network } = partners.find((p) => p.id === "larkspur");
  const folder = url.slice(0, url.lastIndexOf("/"));
  const given = [];
  const session = Object.freeze({ invoke: async (...call) => { given.push(call); return { result: "Its answer.", slyData: {} }; } });
  engine.registry.set(folder, network, session);
  Board.attach(engine);

  const request = Object.freeze({ user_message: Object.freeze({ type: "HUMAN", text: "The assistant's own words." }), sly_data: {}, chat_filter: { chat_filter_type: "MINIMAL" } });
  const options = { parentSpan: "s1", chain: [], composition: {} };
  const ask = async (base = site) => {
    const remote = await engine.resolveRemote(url, [], null, manifest, base);
    assert.deepEqual(await remote.invoke(request, options), { result: "Its answer.", slyData: {} });
    const [sent, how] = given.pop();
    assert.equal(how, options);
    assert.deepEqual({ ...sent, user_message: { ...sent.user_message, text: request.user_message.text } }, request, "nothing but the text is another");
    return sent.user_message.text;
  };
  const written = "Sealed offer for plaster_paint work in BROOKLYN, correct by 2027-01-10.";
  Board.turnStep = 1;
  Board.turnStarted();
  Board.written.set("larkspur", written);
  assert.equal(await ask(), written);
  assert.equal(await ask(partners.find((p) => p.id === "thriftwell").page.replace(/\/$/, "")), written, "asked by another partner's network too");
  assert.equal(await ask(folder), "The assistant's own words.", "one network of a partner's site asks another of it");
  assert.equal(engine.registry.get(folder, network), session);

  // A call that the runtime makes in the step is the step's, though its network comes after the message is over.
  let comes;
  const slow = { resolveRemote: () => new Promise((done) => { comes = () => done(session); }) };
  Board.sendWritten(slow);
  const late = slow.resolveRemote(url, [], null, manifest, site);
  await Board.turnEnded();
  Board.turnStarted();
  comes();
  await (await late).invoke(request, options);
  assert.equal(given.pop()[0].user_message.text, written);
  // The next message, here one of the open chat, has nothing of the step's.
  assert.equal(await ask(), "The assistant's own words.");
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

test("who goes on without a slow site ends the step's message at once: its model calls and what the site itself is asked, and that is no refusal of a model", async (t) => {
  const { Board } = await page(t);
  const composition = { deadline: Date.now() + 90_000 };
  composition.clock = new DeadlineClock(composition);
  Object.assign(Board, { composition, leaving: new AbortController(), trouble: null });
  assert.equal(await Board.orLeaving(Promise.resolve("its answer")), "its answer");
  const waits = Board.orLeaving(new Promise(() => {}));
  assert.equal(composition.clock.signal.aborted, false);
  Board.goOnWithout();
  await assert.rejects(waits, /^TimeoutError: This step ended here: you went on to the tenant's page before every site had answered\.$/);
  assert.equal(composition.clock.signal.reason.message, "This step ended here: you went on to the tenant's page before every site had answered.");
  await assert.rejects(Board.orLeaving(new Promise(() => {})), /went on/, "nor is it asked for anything more in this message");
  Board.watchModel({ kind: "model_call", phase: "end", status: "error", id: "m1", error: composition.clock.signal.reason.message });
  assert.equal(Board.trouble, null);
  composition.clock.end();
  Object.assign(Board, { composition: null, leaving: new AbortController() }); // as the next message begins (turnStarted)
});

// A step's message from its press to its end, as the board sees it: a page with nothing on it but the chat's
// field and its Send button, whose press begins a message as on the real page (site.js), and the runtime's
// events given by hand. Whether the page draws it right is for scenario/run.mjs.
const REPLY_IN = "The answers are in. The board shows the result.";
const REPLY_MISSING = "Not every site answered. The board shows which.";
const REPLY_NONE = "No site was asked. The board says why.";
// The same as the assistant's rules word it (site/network.mjs).
const ITS_MISSING = "One site did not answer. The board shows which.";
const NOT_ASKED = "Not asked. Ask the contractors again.";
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
  // The field has the limit that the owner has given: a page has none by itself.
  const field = { value: "300", readOnly: false, focus() { globalThis.document.activeElement = field; }, scrollIntoView() {} };
  const message = { textContent: "", scrollIntoView() {} };
  const parts = { "#ns-input": input, "#ns-send": send, "#owner-limit": field, "#owner-limit-range": { disabled: false },
    "#owner-limit-why": { childNodes: [], replaceChildren() {} }, "#board-message": message };
  globalThis.document = { body: {}, activeElement: {}, querySelector: (selector) => parts[selector] ?? null, querySelectorAll: () => [], dispatchEvent() {} };
  const today = repair.today;
  repair.today = () => "2026-12-24";
  const fresh = () => {
    clearTimeout(Board.startTimer);
    Object.assign(Board, { engine: { history: [] }, example: null, notes: new Map(), stepTexts: new Set(), chatStarting: false, turnActive: false, turnStep: null, named: null,
      sent: null, again: false, holdUntil: 0, trouble: null });
    Access.state = "set";
    sent.length = 0;
    repair.ownerLimit = 300;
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
  return { Board, repair, sent, fresh, turn, field, message };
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
  Board.engine.history = [...chat, ...[REPLY_IN, REPLY_MISSING, ITS_MISSING].flatMap((line) => [u("Step 2, the tenant's door. Ask door_times: x?"), a(line)])];
  assert.equal(Board.sendStep(1), true);
  assert.equal(sent.length, 1);
  assert.match(sent[0], /^Step 1, sealed offers\. Ask /);
  assert.deepEqual(Board.engine.history, chat, "the earlier turns with a line are out before the message goes");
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

test("a step pressed while the limit just given is worked out waits for it, and goes with what came of it; not once another repair is planned", async (t) => {
  const { Board, repair, sent, fresh, field } = await chatPage(t);
  // The limit counts at once; the visit and its receipt are there only once done() is called.
  let done;
  t.mock.method(repair, "setOwnerLimit", (value) => {
    repair.ownerLimit = Number(value);
    repair.receipt = null;
    return new Promise((resolve) => { done = () => { repair.receipt = { sha256: "a".repeat(64), text: "{}", receipt: { decision: { party: "larkspur", offer: "LK-1", window: "2026-12-28T13:00", usd: 230 } } }; resolve({ ok: true, ownerLimitUsd: repair.ownerLimit }); }; });
  });
  const start = () => {
    fresh();
    repair.offers.set("larkspur", { partner: "larkspur", offerId: "LK-1", validUntil: "2026-12-31", windows: [], signed: null });
    field.value = "230";
    // As the field's change does it, right before the click on the step.
    const given = Board.setLimit(field.value);
    return { given, pressed: Board.press(3) };
  };
  const live = start();
  await new Promise((later) => setTimeout(later, 20));
  assert.deepEqual(sent, [], "nothing goes before the visit is worked out");
  done();
  await live.pressed;
  assert.equal(sent.length, 1);
  assert.match(sent[0], /^Step 3, confirm\. Ask larkspur_repairs: Book window 2026-12-28T13:00 of offer LK-1, receipt hash a{64}\.$/);

  const moved = start();
  repair.start(building, violation("17000002"));
  done();
  await moved.pressed;
  assert.deepEqual(sent, [], "another repair is on the board by then");
});

test("a step pressed with no limit in its field sends nothing: the board says what to type, with the focus in the field, until a number is there", async (t) => {
  const { Board, repair, sent, field, message } = await chatPage(t);
  const press = async (typed, given) => {
    [field.value, repair.ownerLimit, message.textContent, globalThis.document.activeElement] = [typed, given, "", {}];
    await Board.press(1);
    return { sent: sent.length, limit: repair.ownerLimit, message: message.textContent, focused: globalThis.document.activeElement === field };
  };
  const first = "Type your limit first: the most you would pay for this repair. The contractors do not get it.";
  const wrong = "The limit must be a number of dollars, 0 or more.";
  assert.deepEqual(await press("", null), { sent: 0, limit: null, message: first, focused: true });
  assert.deepEqual(await press("-5", null), { sent: 0, limit: null, message: wrong, focused: true });
  // Emptied, or spoiled, after a limit was given: what the field does not show is not used.
  assert.deepEqual(await press("", 300), { sent: 0, limit: 300, message: first, focused: true });
  assert.deepEqual(await press("-5", 300), { sent: 0, limit: 300, message: wrong, focused: true });

  // A number: the line that asked for it goes, and with a step so does the message.
  for (const asked of [first, wrong, "No answer came."]) {
    message.textContent = asked;
    assert.equal(await Board.setLimit("280"), true);
    assert.equal(message.textContent, asked.startsWith("No") ? asked : "", asked);
  }
  // The field left empty with no limit given says nothing more; with one given, that it is no limit.
  for (const [given, said] of [[null, ""], [300, wrong]]) {
    [repair.ownerLimit, message.textContent] = [given, ""];
    assert.equal(await Board.setLimit(""), false);
    assert.deepEqual([repair.ownerLimit, message.textContent], [given, said]);
  }
  assert.deepEqual(await press("300", null), { sent: 1, limit: 300, message: "", focused: false });
  assert.match(sent[0], /^Step 1, sealed offers\. Ask /);
});

test("a refusal inside the stream is read whole from the runtime's trace, not from an earlier refused response with the same status", async (t) => {
  const { Board, fresh } = await chatPage(t);
  const { fullRefusal } = await import(pathToFileURL(`${out}public/js/provider-refusal.js`).href);
  const { ProviderHttpError } = await import("../../runtime/provider-http-error.js");
  const { Access } = await import(pathToFileURL(`${out}public/js/access.js`).href);
  const was = Board.refusalText;
  t.after(() => { Board.refusalText = was; });
  const earlier = { status: 429, text: GOOGLE_MINUTE(5, "38.2"), at: Date.now(), siteModel: null };
  Board.refusalText = (error) => fullRefusal(error, [earlier]);
  const refused = (httpStatus, text) => {
    const { message, body } = ProviderHttpError.fromReply(429, text, "https://api.groq.com/openai/v1");
    Object.assign(Board, { turnActive: true, turnStep: 1, trouble: null, holdUntil: 0 });
    Board.traced({ kind: "model_call", phase: "start", id: "m" });
    Board.traced({ kind: "model_call", phase: "end", id: "m", status: "error", error: message, httpStatus, responseText: body });
    clearInterval(Board.ticker);
    return Board.trouble;
  };
  assert.deepEqual([refused(200, GROQ_STREAM_MINUTE).retryS, Board.holdLeft()], [7.5, 8]);
  assert.match(Board.trouble.said, /^Rate limit reached for model /);
  assert.equal(refused(429, earlier.text).retryS, 38.2, "a refused response is read as before");

  // The trial model hides its provider's words: it is busy.
  fresh();
  Access.state = "trial";
  assert.deepEqual(refused(200, GROQ_STREAM_MINUTE), { kind: "trial", code: "busy", http: 429, step: 1 });
  assert.equal(Board.holdLeft(), 0);
});

test("a key that its provider refuses: the settings, where the board's line leads, say that and not that the key is still to be checked, until a call is answered or a key is saved anew", async (t) => {
  const { Board } = await chatPage(t);
  const { Access } = await import(pathToFileURL(`${out}public/js/access.js`).href);
  const [was, provider] = [Board.refusalText, Access.provider];
  t.after(() => { Board.refusalText = was; Access.provider = provider; });
  const status = { textContent: "", dataset: {} };
  const find = globalThis.document.querySelector;
  globalThis.document.querySelector = (selector) => (selector === "#assistant-status" ? status : find(selector));
  const said = () => [status.textContent, "refused" in status.dataset];
  const fails = (http, text) => {
    Board.refusalText = () => ({ status: http, text, at: Date.now(), siteModel: null });
    Object.assign(Board, { turnActive: true, turnStep: 1, trouble: null, holdUntil: 0 });
    Board.traced({ kind: "model_call", phase: "start", id: "m" });
    Board.traced({ kind: "model_call", phase: "end", id: "m", status: "error", error: `HTTP ${http}`, httpStatus: http });
    clearInterval(Board.ticker);
    return Board.trouble.kind;
  };
  const SAVED = ["Key saved for OpenRouter. It is checked when you press a step.", false];
  const REFUSED = ["OpenRouter did not accept this key. Paste another one below.", true];
  Access.provider = "OpenRouter";
  Access.draw();
  assert.deepEqual(said(), SAVED);
  // Another refusal says nothing of the key.
  assert.equal(fails(429, '{"error":{"message":"Rate limit reached. Please try again in 7.5s."}}'), "minute");
  assert.deepEqual(said(), SAVED);
  assert.equal(fails(401, '{"error":{"message":"User not found.","code":401}}'), "key");
  assert.deepEqual(said(), REFUSED);
  Access.answered("qwen/qwen3.8-flash");
  assert.deepEqual(said(), ["Assistant ready: qwen/qwen3.8-flash, on your OpenRouter key.", false]);
  // No answer that the page can read: nothing of a key that has worked, and of one not known to work, what the board's line says.
  const unread = () => {
    Board.refusalText = Object.assign(() => null, { unheard: () => "not-reached" });
    Object.assign(Board, { turnActive: true, turnStep: 1, trouble: null });
    Board.traced({ kind: "model_call", phase: "start", id: "m" });
    Board.traced({ kind: "model_call", phase: "end", id: "m", status: "error", error: "Failed to fetch" });
    return Board.trouble.kind;
  };
  assert.equal(unread(), "not-reached");
  assert.match(said()[0], /^Assistant ready: /);
  // A key that worked and works no more; then the settings draw anew, with the next key.
  assert.equal(fails(401, '{"error":{"message":"User not found.","code":401}}'), "key");
  assert.deepEqual(said(), REFUSED);
  Access.draw();
  assert.deepEqual(said(), SAVED);
  assert.equal(unread(), "not-reached");
  assert.deepEqual(said(), ["No answer from OpenRouter reached this page. Check this key, and the provider's URL under Advanced settings.", true]);
  Access.answered("qwen/qwen3.8-flash");
  assert.match(said()[0], /^Assistant ready: /);
});

// A step's message as it runs, with what the partners' pages return given by hand: page(id, value) is a
// partner's page returning a value to its assistant, says(id, text) that assistant's last words.
async function stepRunning(t, step, named) {
  const { Board, repair, fresh, sent } = await chatPage(t);
  const taken = [];
  t.mock.method(repair, "takeAnswer", async (id, text, how) => {
    taken.push({ id, text, ...how });
    const last = how.returned.at(-1);
    return last?.fits === false ? { ok: false, reason: "It does not fit." } : last?.declined ? { ok: false, declined: true } : { ok: true };
  });
  const registered = new Map();
  const actions = { register: (scope, definition, execute) => registered.set(`${scope.network} ${definition.name}`, execute) };
  Board.watchBridges(actions);
  const start = () => {
    fresh();
    taken.length = 0;
    Object.assign(Board, { turnStep: step, named, chatStarting: false });
    Board.turnStarted();
  };
  const share = (id, name, effect, execute, inputSchema) => {
    const { page: at, network } = partners.find((p) => p.id === id);
    actions.register({ base: at.replace(/\/$/, ""), network }, { name, effect, inputSchema }, execute);
    return registered.get(`${network} ${name}`);
  };
  const page = (id, value, { name = "get_offer", effect = "read" } = {}) => share(id, name, effect, async () => value)({});
  const says = (id, text) => {
    const { url, network } = partners.find((p) => p.id === id);
    Board.traced({ kind: "agent_result", phase: "note", origin: new URL(url).host, network, text });
  };
  start();
  return { Board, repair, actions, taken, start, share, page, says, sent };
}

test("in steps 1 and 2 a partner's line goes to the site's code as soon as its page has returned it, once, whatever comes of its assistant", async (t) => {
  const { Board, repair, taken, start, share, page, says } = await stepRunning(t, 1, ["larkspur", "thriftwell"]);
  const offer = { ok: true, line: "offer=LK-1; usd=170" };
  assert.equal(await page("larkspur", offer), offer);
  assert.deepEqual(taken, [{ id: "larkspur", text: "", step: 1, returned: [offer], plan: repair.plans }]);
  await repair.answering;
  assert.deepEqual([...Board.heard], ["larkspur"], "it has answered, though its assistant has said nothing yet");
  says("larkspur", "Our offer is $145.");
  assert.equal(taken.length, 1, "its assistant's words are not taken as another answer");

  // A line that does not fit, and the right one after it: the row does not keep the reason for the first.
  start();
  await page("larkspur", { ok: true, line: "offer=LK-1; usd=170", fits: false });
  await new Promise(setImmediate);
  assert.equal(Board.notes.get("larkspur"), "It does not fit.");
  await page("larkspur", offer);
  await new Promise(setImmediate);
  assert.deepEqual([taken.length, Board.notes.has("larkspur")], [2, false]);

  // Its no to the kind of work is an answer to step 1 as well, and the assistant may still find another line of the price list.
  start();
  const no = { ok: false, declined: true, reason: "We do not do this kind of work." };
  await page("larkspur", no);
  assert.deepEqual(taken, [{ id: "larkspur", text: "", step: 1, returned: [no], plan: repair.plans }]);
  await new Promise(setImmediate);
  assert.deepEqual([...Board.heard], ["larkspur"]);
  says("larkspur", no.reason);
  assert.equal(taken.length, 1);
  await page("larkspur", offer);
  assert.equal(taken.length, 2);
  // In step 2 it is none.
  start();
  Board.turnStep = 2;
  await page("larkspur", no);
  assert.equal(taken.length, 0);

  // With no line, a refusal of the page among them, the answer is taken when its assistant is done.
  start();
  await page("larkspur", { ok: false, reason: "No free visit window." });
  assert.equal(taken.length, 0);
  says("larkspur", "No free visit window.");
  assert.deepEqual(taken.map((x) => x.text), ["No free visit window."]);

  // So it is in step 3.
  start();
  Board.turnStep = 3;
  await page("larkspur", offer);
  assert.equal(taken.length, 0);
  says("larkspur", offer.line);
  assert.equal(taken.length, 1);

  // A page that answers once its message is over gives nothing to the next one.
  start();
  let late;
  const running = share("larkspur", "get_offer", "read", () => new Promise((done) => { late = done; }))({});
  start();
  late(offer);
  await running;
  assert.deepEqual([taken.length, Board.returned.size, Board.answered.size], [0, 0, 0]);
});

test("a contractor's action is kept with the offer it returned, its arguments in the order its site names them, whatever order the model wrote", async (t) => {
  const { Board, actions, start } = await stepRunning(t, 1, ["tamarack"]);
  const { page: at, network } = partners.find((p) => p.id === "tamarack");
  let run;
  actions.register = (scope, definition, execute) => { run = execute; };
  Board.watchBridges(actions);
  const properties = { job: { type: "string" }, boro: { type: "string" }, finish_before: { type: "string" } };
  let line = "offer=TM-1; usd=219";
  actions.register({ base: at.replace(/\/$/, ""), network }, { name: "price_job", effect: "read", inputSchema: { type: "object", properties } }, async () => ({ ok: true, line }));
  start();
  await run({ boro: "BROOKLYN", finish_before: "2027-01-08", job: "plaster_paint" });
  assert.deepEqual([Board.ran.get(line).name, Object.entries(Board.ran.get(line).args)], ["price_job", [["job", "plaster_paint"], ["boro", "BROOKLYN"], ["finish_before", "2027-01-08"]]]);
  // One its site does not ask for goes last; in another step nothing is kept.
  line = "offer=TM-2; usd=219";
  await run({ note: "x", job: "plaster_paint" });
  assert.deepEqual(Object.keys(Board.ran.get(line).args), ["job", "note"]);
  line = "offer=TM-3; usd=219";
  Board.turnStep = 3;
  await run({ job: "plaster_paint" });
  assert.equal(Board.ran.has(line), false);
});

test("the action of a contractor that declined is kept as well, by its id, and of either the order that the page's code added is not among what the assistant wrote", async (t) => {
  const { Board, repair, start, share } = await stepRunning(t, 1, ["thriftwell", "tamarack"]);
  const fields = { properties: { work: {}, area: {}, order: {} } };
  const no = share("thriftwell", "quote", "read", async () => ({ ok: false, declined: true, reason: "Not on our price list." }), fields);
  await no({ order: "OFFER $1", area: "BROOKLYN", work: "no_quote" });
  assert.deepEqual([Board.ran.get("thriftwell").name, Object.entries(Board.ran.get("thriftwell").args)], ["quote", [["work", "no_quote"], ["area", "BROOKLYN"]]]);
  const line = "offer=TM-1; usd=219";
  await share("tamarack", "price_job", "read", async () => ({ ok: true, line }), { properties: { job: {}, order: {} } })({ job: "small_carpentry" });
  assert.deepEqual(Board.ran.get(line).args, { job: "small_carpentry" });
  // A refusal of another kind is no answer to the order. A repair planned since has its own calls, and what comes in for the one before it is not kept.
  start();
  await share("tamarack", "price_job", "read", async () => ({ ok: false, reason: "Busy." }), fields)({ job: "doors" });
  assert.equal(Board.ran.has("tamarack"), false);
  t.mock.method(Board, "render", () => {});
  const { plans } = repair;
  repair.plans += 1;
  t.after(() => { repair.plans = plans; });
  Board.ran = new Map();
  await no({ work: "no_quote", area: "BROOKLYN" });
  assert.equal(Board.ran.size, 0);
});

test("in the open chat no offer and no answer of the tenant's page comes to the site's code; a booking of the contractor's window does", async (t) => {
  const { Board, repair, taken, start, page, says } = await stepRunning(t, null, null);
  const offer = { ok: true, line: "offer=LK-1; usd=170" };
  await page("larkspur", offer);
  says("larkspur", offer.line);
  await page("tenant-door", { ok: true, line: "door=tenant-door; answers=2026-12-28T10:00=yes" }, { name: "answer_windows" });
  says("tenant-door", "door=tenant-door; answers=2026-12-28T10:00=yes");
  says("thriftwell", "Not usable today.");
  assert.deepEqual([taken, Board.notes.size, [...Board.heard]], [[], 0, ["larkspur", "tenant-door", "thriftwell"]], "nothing is taken, and no row says anything");

  t.mock.method(repair, "isPickedVisit", () => true);
  t.mock.method(repair, "bookingArgs", (args) => args);
  start();
  const booked = { ok: true, reference: "LKB-ABC123", window: "2026-12-28T10:00", usd: 170, receiptSha256: "0".repeat(64) };
  await page("larkspur", booked, { name: "book_visit", effect: "irreversible" });
  says("larkspur", "Booked.");
  assert.deepEqual(taken, [{ id: "larkspur", text: "Booked.", step: null, returned: [booked], plan: repair.plans }]);
});

test("the chat's line after a step: who was asked, whom the visitor declined, and whether the others answered", async (t) => {
  const { Board, start } = await stepRunning(t, 1, ["larkspur", "thriftwell"]);
  const both = ["larkspur", "thriftwell"];
  const line = (cards, heard = [], named = both) => {
    start();
    Board.turn = new Map(Object.entries(cards));
    Board.heard = new Set(heard);
    return Board.replyLine(named);
  };
  assert.equal(line({ larkspur: "allow", thriftwell: "allow" }, both), REPLY_IN);
  assert.equal(line({ larkspur: "allow", thriftwell: "allow" }, ["larkspur"]), REPLY_MISSING);
  assert.equal(line({ larkspur: "allow", thriftwell: "allow" }), REPLY_MISSING, "asked, and no one answered");
  assert.equal(line({ larkspur: "allow" }, ["larkspur"]), REPLY_MISSING, "one was never asked");
  assert.equal(line({ larkspur: "decline", thriftwell: "allow" }, ["thriftwell"]), "You declined Larkspur Repairs; it was not contacted. The board shows the rest.");
  assert.equal(line({ larkspur: "decline", thriftwell: "decline" }), REPLY_NONE);
  assert.equal(line({}), REPLY_NONE);
  assert.equal(line({ "tenant-door": "decline" }, [], ["tenant-door"]), REPLY_NONE);
});

test("in a step a partner's assistant is done with what its own page returned; the open chat leaves it to its model", async (t) => {
  const { Board, repair, actions, start, page } = await stepRunning(t, 1, ["larkspur", "thriftwell"]);
  const host = (id) => new URL(partners.find((p) => p.id === id).url).host;
  const known = (id) => actions.stepAnswer({ isTop: false, displayOrigin: host(id) }, []);
  const offer = { ok: true, line: "offer=LK-1; usd=170" };
  const refusal = { ok: false, reason: "No free visit window in the next 14 days." };
  assert.equal(known("larkspur"), null, "its page has returned nothing yet");
  await page("larkspur", offer);
  assert.deepEqual(["larkspur", "thriftwell"].map(known), [offer.line, null]);
  await page("thriftwell", refusal);
  assert.equal(known("thriftwell"), refusal.reason, "a refusal of the page is its answer too");
  for (const value of [null, { ok: true }, { ok: false }, { ok: false, reason: " " }]) {
    start();
    await page("larkspur", value);
    assert.equal(known("larkspur"), null, JSON.stringify(value));
  }

  // Step 3: what the window gave, not the offer the assistant looks at on the way to it.
  const window = { name: "book_visit", effect: "irreversible" };
  t.mock.method(repair, "bookingArgs", (args) => args);
  const inStep3 = () => {
    start();
    Object.assign(Board, { turnStep: 3, named: ["larkspur"] });
  };
  t.mock.method(repair, "isPickedVisit", () => true);
  inStep3();
  await page("larkspur", offer);
  assert.equal(known("larkspur"), null);
  await page("larkspur", { ok: true, reference: "LKB-ABC123", window: "2026-12-28T10:00", usd: 170, receiptSha256: "0".repeat(64) }, window);
  assert.equal(known("larkspur"), `Booked. Reference LKB-ABC123, window 2026-12-28T10:00, receipt hash ${"0".repeat(64)}.`);
  inStep3();
  await page("larkspur", { ok: false, reason: "The visitor chose not to book." }, window);
  assert.equal(known("larkspur"), "The visitor chose not to book.");

  start();
  Board.turnStep = null;
  await page("larkspur", offer);
  assert.equal(known("larkspur"), null, "in the open chat its words are its own");
});

test("in a step this site's assistant is done once every partner the message names is; anything else is left to its model", async (t) => {
  const { Board, actions, start, says } = await stepRunning(t, 1, ["larkspur", "thriftwell"]);
  const remote = { entry: { kind: "remote" }, content: "{}" };
  const own = (results = [remote, remote], ctx = {}) => actions.stepAnswer({ isTop: true, displayOrigin: "site.example", ...ctx }, results);
  says("larkspur", "offer=LK-1; usd=170");
  assert.equal(own([remote]), null, "Thriftwell is still to be asked, or was declined, or skipped by the runtime for its limits");
  says("thriftwell", "");
  assert.equal(own(), REPLY_MISSING);
  says("thriftwell", "No free visit window.");
  assert.equal(own(), REPLY_IN);
  assert.equal(own([remote]), REPLY_IN, "the partners were asked one after the other");
  // A call that failed or that the page stopped, a tool that is no partner's, and guidance typed meanwhile.
  assert.equal(own([remote, { ...remote, error: new Error("nothing was sent") }]), null);
  assert.equal(own([remote, { entry: { kind: "website" }, content: "{}" }]), null);
  assert.equal(own([remote, { content: "Error: unknown tool" }]), null);
  assert.equal(own(undefined, { turnControl: { pending: [{ text: "Only this week, please." }] } }), null);
  assert.equal(own(undefined, { turnControl: { pending: [] } }), REPLY_IN);
  // The trial model's notice in the place of an answer, a message that names no partner, and the open chat.
  for (const change of [() => Board.noticed.add("thriftwell"), () => { Board.named = []; }, () => { Board.named = null; }, () => { Board.turnStep = null; }]) {
    start();
    change();
    for (const id of ["larkspur", "thriftwell"]) says(id, "offer=XX-1; usd=170");
    assert.equal(own(), null, String(change));
  }
});

test("the runtime ends an agent with the page's answer and calls no model again; with none the model goes on", async () => {
  const { runAgentManual } = await import("../../runtime/runner.js");
  const { TraceBus } = await import("../../runtime/trace.js");
  const run = async (stepAnswer) => {
    const asked = [];
    const llm = { chat: async ({ messages }) => {
      asked.push(messages.length);
      return asked.length === 1 ? { content: "", toolCalls: [{ id: "c", type: "function", function: { name: "nothing", arguments: "{}" } }] } : { content: "The model's own words.", toolCalls: [] };
    } };
    const ctx = { network: { name: "n", config: {}, getAgentSpec: () => ({ name: "desk", tools: [] }) }, llm, trace: new TraceBus(), actions: { catalog: () => [], entries: new Map(), stepAnswer }, displayOrigin: "x.example", isTop: false };
    return { text: await runAgentManual(ctx, "desk", "Sealed offer, please.", null, []), calls: asked.length };
  };
  let seen;
  assert.deepEqual(await run((ctx, results) => { seen = [ctx.displayOrigin, results.map((r) => r.name)]; return "The page's answer."; }), { text: "The page's answer.", calls: 1 });
  assert.deepEqual(seen, ["x.example", ["nothing"]]);
  for (const none of [undefined, () => null]) assert.deepEqual(await run(none), { text: "The model's own words.", calls: 2 });
});

// The title of the board once an offer fits, and the line read out under the steps. usd: the price of each contractor on the board, null for one
// that says it does not do such work, undefined for one that has given neither; dear: the ones that cannot be used.
test("next to how many contractors answered, the line names each that has given no price: silent, or with another answer; one that says no is counted as declined, as before", async (t) => {
  const { Board, repair } = await page(t);
  const three = repair.contractors;
  const before = { ...repair };
  t.after(() => Object.assign(repair, before));
  const says = (usd, { dear = [], youDeclined = [], contractors = three } = {}) => {
    repair.contractors = contractors;
    const having = (is) => contractors.filter((p) => is(usd[p.id])).map((p) => p.id);
    repair.offers = new Map(having((price) => price).map((id) => [id, { partner: id, usd: usd[id] }]));
    repair.rejected = new Map(having((price) => price === null).map((id) => [id, "declined"]));
    repair.asked = new Map(contractors.map((p) => [p.id, youDeclined.includes(p.id) ? "declined" : "allowed"]));
    t.mock.method(repair, "usableWindows", (id) => (usd[id] && !dear.includes(id) ? ["2026-12-09T09:00"] : []));
    t.mock.method(repair, "problems", (id) => (usd[id] === null ? [{ kind: "declined", reason: "" }] : []));
    return Board.answersLine();
  };
  // All of them have answered.
  assert.equal(says({ larkspur: 290, tamarack: 219, thriftwell: 207 }), "3 answered: 3 usable, $207–$290.");
  // One has given no price: it has said nothing, or something else.
  assert.equal(says({ tamarack: 219, thriftwell: 207 }, { dear: ["thriftwell"] }), "2 answered: 1 usable, $219; 1 not usable. No price from Larkspur Repairs.");
  assert.equal(says({ larkspur: 290, tamarack: 219 }), "2 answered: 2 usable, $219–$290. No price from Thriftwell Repairs.");
  // Two of them.
  assert.equal(says({ tamarack: 219 }), "1 answered: 1 usable, $219. No price from Larkspur Repairs and Thriftwell Repairs.");
  // An honest no is an answer, and keeps its word; next to it one with no price.
  assert.equal(says({ larkspur: 290, tamarack: 219, thriftwell: null }), "3 answered: 2 usable, $219–$290; 1 declined.");
  assert.equal(says({ tamarack: 219, thriftwell: null }), "2 answered: 1 usable, $219; 1 declined. No price from Larkspur Repairs.");
  // A card that the visitor has declined: the visitor knows, and the row says it.
  assert.equal(says({ tamarack: 219 }, { youDeclined: ["larkspur"] }), "1 answered: 1 usable, $219. No price from Thriftwell Repairs.");
  // None has answered: there is no count to stand next to.
  assert.equal(says({}), "");
  // A fourth contractor.
  const four = { contractors: [...three, { id: "mapleton", name: "Sample Mapleton Repairs", role: "contractor" }] };
  assert.equal(says({ larkspur: 290, tamarack: 219, thriftwell: 207 }, four), "3 answered: 3 usable, $207–$290. No price from Mapleton Repairs.");
  assert.equal(says({ tamarack: 219 }, four), "1 answered: 1 usable, $219. No price from Larkspur Repairs, Thriftwell Repairs and Mapleton Repairs.");
});

test("a contractor's sheet says that there is no price once step 1 waits for nobody, of a silent one and of one with another answer; while the step runs, and before it, the site is waited for", async (t) => {
  const { Board, repair } = await page(t);
  const { silent: s, notes, questions, asking: a, unopened: u } = Board;
  const [before, was] = [{ ...repair }, { silent: s, notes, questions, asking: a, unopened: u }];
  t.after(() => { Object.assign(repair, before); Object.assign(Board, was); });
  t.mock.method(repair, "usableWindows", () => ["2026-12-09T09:00"]);
  const on = (id) => Board.noPrice(repair.contractors.find((p) => p.id === id));
  const asking = (...left) => ({ step: 1, plan: repair.plans, left: new Set(left) });
  const put = ({ offers = [], asked = {}, silent = [], notes = {}, asking: now = null, unopened = null }) => {
    repair.offers = new Map(offers.map((id) => [id, { partner: id, usd: 219 }]));
    repair.asked = new Map(Object.entries(asked));
    Object.assign(Board, { silent: new Set(silent), notes: new Map(Object.entries(notes)), questions: new Map(), asking: now, unopened });
    return ["larkspur", "tamarack", "thriftwell"].filter(on);
  };
  const OTHER = { larkspur: "No offer line in the answer: “WHICH FLOOR IS IT ON”" };
  const all = { larkspur: "allowed", tamarack: "allowed", thriftwell: "allowed" };
  assert.deepEqual(put({}), [], "nobody has been asked");
  // Larkspur has answered with something else, Thriftwell with nothing: neither says so before the step has them all.
  assert.deepEqual(put({ offers: ["tamarack"], asked: all, notes: OTHER, asking: asking("thriftwell") }), []);
  assert.deepEqual(put({ offers: ["tamarack"], asked: all, notes: { ...OTHER, thriftwell: "Did not answer. Ask the contractors again." }, silent: ["thriftwell"] }), ["larkspur", "thriftwell"]);
  assert.deepEqual(put({ offers: ["tamarack", "thriftwell"], asked: all, silent: ["larkspur"], asking: { ...asking("tenant-door"), step: 2 } }), ["larkspur"], "step 2 asks no contractor");
  // None of them has given a price, and none a no.
  assert.deepEqual(put({ asked: all, notes: OTHER, silent: ["tamarack", "thriftwell"] }), ["larkspur", "tamarack", "thriftwell"]);
  // Asked again, it is waited for again; a card that the visitor has declined has its own word.
  assert.deepEqual(put({ offers: ["tamarack", "thriftwell"], asked: all, silent: ["larkspur"], asking: asking("larkspur") }), []);
  assert.deepEqual(put({ offers: ["tamarack", "thriftwell"], asked: { ...all, larkspur: "declined" } }), []);
  // On a page loaded again nothing is left of who was asked: the title and the sheet say the same.
  assert.deepEqual(put({ offers: ["tamarack", "thriftwell"] }), ["larkspur"]);
  assert.deepEqual(put({ offers: ["tamarack"], unopened: "A-1" }), [], "a booked visit that could not be opened waits for no side");
});

// The rule of the earlier steps works on the runtime's own record of the conversation: another way of keeping
// it would switch the rule off without a word.
test("the runtime keeps the conversation where the board reads it", async () => {
  assert.deepEqual(new Engine({ originUrl: "https://example.com" }).history, []);
  const runtime = await readFile(new URL("../../runtime/engine.js", import.meta.url), "utf8");
  for (const line of ['this.history.push({ role: "user", content: message })', 'this.history.push({ role: "assistant"']) assert.ok(runtime.includes(line), line);
});

// What the board lets through to a partner's own page: the action bridge as the runtime registers it,
// with the page's code around it (Board.watchBridges). No browser: the board's drawing is not here,
// scenario/run.mjs plays it.
import assert from "node:assert/strict";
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

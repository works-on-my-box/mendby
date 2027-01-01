// The board's count of the page's model calls (callsWords in js/board-words.js, Board.calls): whose they are, what
// the provider itself said of tokens and money, and nothing worked out in its place.
import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath, pathToFileURL } from "node:url";
import { SITE_NOTICE_MODEL } from "../public/js/provider-refusal.js";
import { buildSite } from "../build.mjs";

const out = fileURLToPath(new URL("../../dist/test-site-calls/", import.meta.url));
const { partners } = await buildSite({ out });
const load = (file) => import(pathToFileURL(`${out}public/js/${file}`).href);
const words = await load("board-words.js");
const { callsWords } = words;

const OTARI = { site: "Mendby", on: "alibaba/qwen3.8-flash, your Otari key" };
const call = (by, usage = {}, answered = true) => ({ by, answered, tokens: null, usd: null, ...usage });
const times = (n, ...args) => Array.from({ length: n }, () => call(...args));

test("whose calls they are, the provider's tokens and price added up, and the model", () => {
  const run = [...times(3, "send", { tokens: 2000, usd: 0.0004 }), ...times(2, "read", { tokens: 1475, usd: 0.000225 }), ...times(2, "read", { tokens: 1476, usd: 0.000225 })];
  assert.equal(callsWords(run, OTARI), "Model calls for this repair: 7 — 3 by Mendby's assistant to send the requests, 4 by the other sites' assistants to read them. "
    + "11,902 tokens, $0.0021, on alibaba/qwen3.8-flash, your Otari key.");
  assert.equal(callsWords(times(1, "send", { tokens: 900, usd: 0.0002 }), OTARI), "Model calls for this repair: 1 — 1 by Mendby's assistant to send the requests. 900 tokens, $0.0002, on alibaba/qwen3.8-flash, your Otari key.");
  assert.equal(callsWords([...times(1, "send", { tokens: 10, usd: 0.0001 }), ...times(2, "chat", { tokens: 5, usd: 0.0001 })], OTARI),
    "Model calls for this repair: 3 — 1 by Mendby's assistant to send the requests, 2 for the open chat. 20 tokens, $0.0003, on alibaba/qwen3.8-flash, your Otari key.");
  // The page loaded again has no calls of before.
  assert.match(callsWords(run, { ...OTARI, again: true }), /^Model calls since the page was loaded again: 7 — 3 by /);
});

test("no tokens and no price that the provider did not send: the line says that it sent none, and with a part of them, of how many calls", () => {
  // As with a key of OpenAI's or Anthropic's own: nine calls, and not a word of what they cost.
  assert.equal(callsWords(times(2, "send"), { ...OTARI, on: "gpt-6-luna, your OpenAI key" }), "Model calls for this repair: 2 — 2 by Mendby's assistant to send the requests. On gpt-6-luna, your OpenAI key. The provider sent no count of tokens and no price.");
  assert.match(callsWords(times(2, "send", { tokens: 900 }), OTARI), / requests\. 1,800 tokens, on alibaba\/qwen3\.8-flash, your Otari key\. The provider sent no price\.$/);
  assert.equal(callsWords([...times(3, "send", { tokens: 1000, usd: 0.0002 }), call("read", {}, false)], OTARI),
    "Model calls for this repair: 4 — 3 by Mendby's assistant to send the requests, 1 by the other sites' assistants to read them. 1 brought no answer. "
    + "3,000 tokens, $0.0006 for the 3 calls the provider counted, on alibaba/qwen3.8-flash, your Otari key.");
  // A price for a part of the counted calls only would read as the price of them all.
  assert.match(callsWords([call("send", { tokens: 1000, usd: 0.0002 }), call("read", { tokens: 1000 })], OTARI), / them\. 2,000 tokens, on alibaba\/qwen3\.8-flash, your Otari key\. The provider sent no price for 1 of these calls\.$/);
  // No answer at all is not an answer with no price.
  assert.match(callsWords([call("send", {}, false)], OTARI), / requests\. 1 brought no answer\. On alibaba\/qwen3\.8-flash, your Otari key\.$/);
});

test("the price is never rounded to nothing", () => {
  const price = (usd) => /100 tokens, (.+), on alibaba/.exec(callsWords([call("send", { tokens: 100, usd })], OTARI))[1];
  assert.deepEqual([0, 0.00001, 0.0001, 0.00214, 0.12345, 1.234].map(price), ["$0", "less than $0.0001", "$0.0001", "$0.0021", "$0.1235", "$1.23"]);
});

test("the same calls one by one: whose assistant, for what, the provider's tokens and price; no column of prices when it sent none", () => {
  const { callsTable } = words;
  const one = (by, step, whose, more = {}) => ({ ...call(by, more, more.answered ?? true), step, whose });
  const run = [one("send", 1, "Mendby", { tokens: 1520, usd: 0.00021 }), one("read", 1, "Larkspur Repairs", { tokens: 990, usd: 0.000099 }), one("read", 1, "Tamarack Repairs", { answered: false }),
    one("read", 2, "The tenant's page"), one("chat", null, "Mendby", { tokens: 40, usd: 0.00001 })];
  assert.deepEqual(callsTable(run), [["Whose assistant", "What for", "Tokens", "Price"], ["Mendby", "offers: send the requests", "1,520", "$0.0002"],
    ["Larkspur Repairs", "offers: read the request", "990", "less than $0.0001"], ["Tamarack Repairs", "offers: read the request", "no answer", "—"],
    ["The tenant's page", "the door: read the request", "not said", "—"], ["Mendby", "open chat", "40", "less than $0.0001"]]);
  assert.deepEqual(callsTable([one("send", 1, "Mendby", { tokens: 5 })]), [["Whose assistant", "What for", "Tokens"], ["Mendby", "offers: send the requests", "5"]]);
});

test("the board counts every call of the page once it has ended: by who made it and in what, with what the provider sent", async (t) => {
  t.mock.method(globalThis, "fetch", () => new Promise(() => {}));
  const { Board } = await load("board.js");
  let id = 0;
  const ends = (fields) => {
    id += 1;
    Board.traced({ kind: "model_call", phase: "start", id, ...fields });
    const before = Board.calls.length;
    Board.traced({ kind: "model_call", phase: "end", id, status: "ok", ...fields });
    assert.equal(Board.calls.length, before + 1);
    // With the repair it was made for: the board counts those of its own.
    const { plan, ...counted } = Board.calls.at(-1);
    assert.equal(plan, 7);
    return counted;
  };
  Board.turnPlan = 7;
  const lark = new URL(partners.find((p) => p.id === "larkspur").url).host;
  Board.turnActive = true;
  Board.turnStep = 1;
  assert.deepEqual(ends({ origin: "site.example", usage: { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10, cost: 0.0002 } }), { by: "send", step: 1, whose: "Mendby", answered: true, tokens: 10, usd: 0.0002 });
  const read = { by: "read", step: 1, whose: "Larkspur Repairs" };
  assert.deepEqual(ends({ origin: lark, usage: { total_tokens: 12 } }), { ...read, answered: true, tokens: 12, usd: null });
  // Otari sends the price as text, in a field of its own.
  for (const [cost_usd, usd] of [["0.000189", 0.000189], ["0", 0], [0.5, 0.5], ["", null], ["n/a", null], ["-1", null], [null, null]]) {
    assert.equal(ends({ origin: lark, usage: { total_tokens: 5, cost_usd } }).usd, usd, JSON.stringify(cost_usd));
  }
  // What is no count and no price: none at all, a zero of a call that was answered, another shape, and the price of a
  // provider that charges an account of the visitor's elsewhere.
  for (const usage of [null, undefined, {}, { total_tokens: 0 }, { total_tokens: "12" }, { prompt_tokens: 5, completion_tokens: 5 }]) assert.deepEqual(ends({ origin: lark, usage }), { ...read, answered: true, tokens: null, usd: null });
  for (const cost of [undefined, null, "0.1", { total_cost: 0.1 }, NaN, -1]) assert.equal(ends({ origin: lark, usage: { total_tokens: 5, cost } }).usd, null);
  assert.equal(ends({ origin: lark, usage: { total_tokens: 5, cost: 0, is_byok: true } }).usd, null);
  assert.equal(ends({ origin: lark, usage: { total_tokens: 5, cost: 0 } }).usd, 0);
  // A refusal, an answer cut off with its tokens spent, a call the visitor's guidance stopped, and the trial model's notice.
  assert.deepEqual(ends({ origin: lark, status: "error", error: "HTTP 500" }), { ...read, answered: false, tokens: null, usd: null });
  assert.deepEqual(ends({ origin: lark, status: "error", error: "cut off", usage: { total_tokens: 900 } }), { ...read, answered: false, tokens: 900, usd: null });
  assert.equal(ends({ origin: "site.example", status: "steered" }).answered, false);
  assert.equal(ends({ origin: "site.example", respModel: SITE_NOTICE_MODEL }).answered, false);
  Board.turnStep = null;
  for (const origin of ["site.example", lark]) assert.equal(ends({ origin, usage: { total_tokens: 5 } }).by, "chat");
  // While the example run plays, nothing live is counted.
  const before = Board.calls.length;
  Board.example = { on: true };
  Board.traced({ kind: "model_call", phase: "end", id: "x", status: "ok", origin: lark });
  assert.equal(Board.calls.length, before);
});

test("the name of a side's conversation at Otari: one for each side, new with every repair planned", async (t) => {
  t.mock.method(globalThis, "fetch", () => new Promise(() => {}));
  const { Board } = await load("board.js");
  const { repair } = await load("page.js");
  const sides = () => ["site.example", ...partners.map((p) => new URL(p.url).host)].map((origin) => Board.conversationOf(origin));
  const first = sides();
  const run = /^mendby-([0-9a-z]+-\d+)-front$/.exec(first[0])?.[1];
  assert.ok(run, first[0]);
  assert.deepEqual(first.slice(1), partners.map((p) => `mendby-${run}-${p.id}`));
  assert.deepEqual(sides(), first, "the same in every step");
  repair.plans += 1;
  assert.equal(new Set([...first, ...sides()]).size, 2 * (partners.length + 1));
});

// A model that reasons before it answers unless the call says not to, and takes no tools with that (OpenAI's gpt-6-luna): the
// provider refuses the call, naming the parameter, and the runtime sends it once more with reasoning off. By the provider's
// answer, and not by a list of models or addresses.
import assert from "node:assert/strict";
import { test } from "node:test";
import { keepRefusals } from "../public/js/provider-refusal.js";
import { noAnswer } from "../public/js/price-list-words.js";
import { LlmClient } from "../../runtime/llm.js";
import { TraceBus } from "../../runtime/trace.js";
import { GOOGLE_BAD_KEY, GROQ_STREAM_ERROR, GROQ_TOKENS, OPENAI_REASONS, OPENROUTER_NO_MESSAGES } from "../../scenario/provider-texts.mjs";

const KEY = "sk-visitor-0123456789";
const MESSAGES = [{ role: "system", content: "You help." }, { role: "user", content: "Ask them." }];
const TOOLS = [{ type: "function", function: { name: "larkspur_repairs", description: "Asks.", parameters: { type: "object", properties: {} } } }];
const refused = (body, status = 400) => new Response(body, { status, headers: { "Content-Type": "application/json" } });
const streamed = (body) => new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
const YES = `data: ${JSON.stringify({ model: "m-1", choices: [{ index: 0, delta: { content: "Yes." }, finish_reason: "stop" }], usage: { total_tokens: 7 } })}\n\ndata: [DONE]\n\n`;

// The provider: it refuses each call that does not turn reasoning off, and gives the others answers[n], the last one again
// and again. sent: what came to it. Each test has a provider of its own: what the runtime has learned of one stays.
let hosts = 0;
function provider(t, answers = [() => streamed(YES)], { refusal = OPENAI_REASONS, send = (f) => f } = {}) {
  const sent = [];
  let n = 0;
  t.mock.method(globalThis, "fetch", send(async (url, init) => {
    init.signal?.throwIfAborted();
    const body = JSON.parse(init.body);
    sent.push({ url, headers: init.headers, body });
    return body.reasoning_effort === "none" ? answers[Math.min(n++, answers.length - 1)](init) : refused(refusal);
  }));
  const baseUrl = `https://reasons-${hosts += 1}.example/v1`;
  const trace = new TraceBus();
  const ask = (call = {}, client = {}) => new LlmClient({ baseUrl, apiKey: KEY, trace, ...client })
    .chat({ model: "m-1", messages: MESSAGES, tools: TOOLS, origin: "site.example", ...call }).catch((error) => error);
  return { baseUrl, sent, ask, trace, spans: () => [...trace.spans.values()], retries: () => trace.events.filter((e) => e.kind === "model_retry") };
}
const efforts = (sent) => sent.map(({ body }) => body.reasoning_effort ?? null);

test("the refused call goes once more with reasoning off, the same in all else, and is one call of the trace with a note of it", async (t) => {
  const p = provider(t, undefined, { refusal: OPENAI_REASONS.replace("To disable", `Your key ${KEY}. To disable`) });
  const result = await p.ask();
  assert.deepEqual([result.content, result.usage.total_tokens], ["Yes.", 7]);
  assert.deepEqual(efforts(p.sent), [null, "none"]);
  const [first, second] = p.sent;
  assert.deepEqual(second, { ...first, body: { ...first.body, reasoning_effort: "none" } });
  const [span, ...more] = p.spans();
  assert.deepEqual([more.length, span.kind, span.status, span.httpStatus], [0, "model_call", "ok", undefined]);
  const [note, ...others] = p.retries();
  assert.equal(others.length, 0);
  assert.deepEqual([note.phase, note.parent, note.origin, note.model, note.httpStatus, note.requestPayload], ["note", span.id, "site.example", "m-1", 400, { reasoning_effort: "none" }]);
  assert.match(note.responseText, /function tools conflict with the default 'reasoning_effort'/);
  assert.ok(!note.responseText.includes(KEY), "the visitor's key in the refusal is cut out");
});

test("the next calls go with reasoning off at once, whoever makes them; another model and another address start as every call does", async (t) => {
  const p = provider(t);
  await p.ask();
  await p.ask({ origin: "contractor.example" });
  await p.ask({ tools: [] });
  assert.deepEqual(efforts(p.sent), [null, "none", "none", "none"]);
  await p.ask({ model: "m-2" });
  await p.ask({}, { baseUrl: `${p.baseUrl}/other` });
  assert.deepEqual(efforts(p.sent).slice(4), [null, "none", null, "none"]);
  assert.equal(p.retries().length, 3);
});

test("two calls at once are each refused and repeated once", async (t) => {
  const p = provider(t);
  assert.deepEqual((await Promise.all([p.ask(), p.ask()])).map((r) => r.content), ["Yes.", "Yes."]);
  assert.deepEqual(efforts(p.sent).sort(), ["none", "none", null, null]);
});

test("any other refusal is the visitor's at once: another HTTP 400, another parameter, another status, no JSON", async (t) => {
  const about = (param) => OPENAI_REASONS.replace('"param": "reasoning_effort"', `"param": ${JSON.stringify(param)}`);
  for (const [body, status] of [[OPENROUTER_NO_MESSAGES, 400], [GOOGLE_BAD_KEY, 400], [about("tools"), 400], [about(null), 400], [OPENAI_REASONS, 422], [OPENAI_REASONS, 429],
    ["The parameter reasoning_effort is wrong.", 400], ['"reasoning_effort"', 400], ["null", 400], ["", 400]]) {
    const { sent, ask, retries } = provider(t);
    fetch.mock.mockImplementation(async (url, init) => { sent.push({ body: JSON.parse(init.body) }); return refused(body, status); });
    const error = await ask();
    assert.deepEqual([error.name, error.status, sent.length, retries().length], ["ProviderHttpError", status, 1, 0], `${status} ${body}`);
    await ask();
    assert.deepEqual(efforts(sent), [null, null], "and nothing is learned from it");
  }
});

test("a second refusal is the visitor's, in its own words, and there is no third call", async (t) => {
  const p = provider(t, [() => refused(OPENAI_REASONS.replace("On this model, function tools conflict with", "No model here takes")), () => refused(OPENROUTER_NO_MESSAGES)]);
  const error = await p.ask();
  assert.deepEqual([error.status, efforts(p.sent)], [400, [null, "none"]]);
  assert.match(error.message, / It said: "No model here takes /);
  assert.deepEqual([p.spans()[0].status, p.spans()[0].httpStatus], ["error", 400]);
  assert.match(p.spans()[0].responseText, /No model here takes/);
  assert.match((await p.ask()).message, /Input required/);
  assert.deepEqual(efforts(p.sent), [null, "none", "none"]);
});

test("a call that is stopped as the refusal comes is stopped, and not sent again", async (t) => {
  for (const [reason, status] of [[new DOMException("Steered.", "AbortError"), "steered"], [new DOMException("Out of time.", "TimeoutError"), "error"]]) {
    const p = provider(t);
    const control = new AbortController();
    const { sent } = p;
    fetch.mock.mockImplementation(async (url, init) => {
      init.signal.throwIfAborted();
      sent.push({ body: JSON.parse(init.body) });
      control.abort(reason);
      return refused(OPENAI_REASONS);
    });
    assert.equal(await p.ask({ signal: control.signal }), reason);
    assert.deepEqual([sent.length, p.spans()[0].status], [1, status]);
  }
});

test("the page keeps no healed refusal for the reason of what fails after it", async (t) => {
  let refusals;
  const p = (answer) => provider(t, [answer], { send: (fetch) => { const win = { fetch }; refusals = keepRefusals(win); return win.fetch; } });
  const words = (error) => noAnswer({ error, refusals, trial: false, key: KEY, model: "m-1" }).words;
  // Another refusal by status, of the same number and of another one.
  assert.match(refusals_(await p(() => refused(OPENROUTER_NO_MESSAGES)).ask()), /Input required/);
  assert.match(refusals_(await p(() => refused(GROQ_TOKENS(8000, "8.5s"), 429)).ask()), /tokens per minute/);
  // One inside the stream of an HTTP 200, whose status is that of the healed one.
  const inside = await p(() => streamed(GROQ_STREAM_ERROR)).ask();
  assert.match(words(inside), /Tool call validation failed/);
  assert.doesNotMatch(words(inside), /reasoning_effort/);
  // An answer that breaks off, and the runtime's own words.
  assert.equal(refusals("network error"), null);
  function refusals_(error) { return refusals(error.message).text; }
});

test("it is known until the browser tab is closed, also on a page loaded again; a browser that keeps nothing learns it once a page", async (t) => {
  const kept = new Map();
  const store = { getItem: (name) => kept.get(name) ?? null, setItem: (name, value) => kept.set(name, String(value)) };
  const was = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  t.after(() => (was ? Object.defineProperty(globalThis, "sessionStorage", was) : delete globalThis.sessionStorage));
  const loaded = (() => { let n = 0; return async () => (await import(`../../runtime/llm.js?page=${n += 1}`)).LlmClient; })();
  const run = async (storage) => {
    Object.defineProperty(globalThis, "sessionStorage", { configurable: true, get: storage });
    const p = provider(t);
    for (let page = 0; page < 2; page += 1) {
      const Client = await loaded();
      for (let call = 0; call < 2; call += 1) await new Client({ baseUrl: p.baseUrl, apiKey: KEY }).chat({ model: "m-1", messages: MESSAGES, tools: TOOLS });
    }
    return efforts(p.sent);
  };
  assert.deepEqual(await run(() => store), [null, "none", "none", "none", "none"]);
  assert.ok(![...kept.values()].join().includes(KEY));
  assert.deepEqual(await run(() => { throw new DOMException("The operation is insecure.", "SecurityError"); }), [null, "none", "none", null, "none", "none"]);
  kept.set([...kept.keys()][0], "not JSON");
  assert.deepEqual(await run(() => store), [null, "none", "none", "none", "none"]);
});

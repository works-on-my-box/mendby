// What the runtime makes of a model's answer that came with HTTP 200 and is not one: an error the provider sent
// inside the stream, and an answer cut off at its length limit. And the name of the conversation that a call to
// Otari has with it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { LlmClient } from "../../runtime/llm.js";
import { TraceBus } from "../../runtime/trace.js";
import { CUT_SHORT, GROQ_STREAM_ERROR } from "../../scenario/provider-texts.mjs";

const KEY = "sk-visitor-0123456789";
const event = (value) => `data: ${JSON.stringify(value)}\n\n`;
const words = (content, finish = null) => event({ model: "m-1", choices: [{ index: 0, delta: { content }, finish_reason: finish }] });

// One call answered with this stream, in pieces of a few bytes as a network may cut it: what came of it, and
// the call's span in the runtime's trace.
async function call(t, stream, client = {}) {
  const bytes = new TextEncoder().encode(stream);
  t.mock.method(globalThis, "fetch", async () => new Response(new ReadableStream({ start(c) {
    for (let i = 0; i < bytes.length; i += 7) c.enqueue(bytes.slice(i, i + 7));
    c.close();
  } }), { status: 200, headers: { "Content-Type": "text/event-stream" } }));
  const trace = new TraceBus();
  const llm = new LlmClient({ baseUrl: "https://api.provider.example/v1", apiKey: KEY, trace, ...client });
  const result = await llm.chat({ model: "m-1", messages: [], origin: "site.example" }).catch((error) => error);
  return { result, span: [...trace.spans.values()][0] };
}

test("an error inside the stream is the provider's refusal, with the error's own status and the provider's words", async (t) => {
  const { result, span } = await call(t, GROQ_STREAM_ERROR);
  assert.equal(result.name, "ProviderHttpError");
  assert.equal(result.status, 400);
  assert.match(result.message, /^The AI provider at api\.provider\.example refused the request \(HTTP 400\)\. It said: "Tool call validation failed: /);
  assert.deepEqual([span.status, span.httpStatus, span.error], ["error", 200, result.message]);
  assert.equal(JSON.parse(span.responseText).error.code, "tool_use_failed");
});

test("its status is the error's, wherever the provider puts it, and 502 when it names none", async (t) => {
  for (const [error, status] of [[{ message: "Slow down.", code: 429 }, 429], [{ message: "Slow down.", code: "429" }, 429], [{ message: "No.", code: "tool_use_failed", status_code: 400 }, 400],
    [{ message: "Upstream error.", code: "server_error" }, 502], [{ message: "Done.", code: 200 }, 502], ["Upstream error.", 502]]) {
    const { result } = await call(t, words("Half an ans") + event({ error, choices: [{ delta: { content: "" }, finish_reason: "error" }] }));
    assert.equal(result.status, status, JSON.stringify(error));
    assert.match(result.message, / It said: "(Slow down|No|Upstream error|Done)\."$/);
  }
  // The first error counts, and the visitor's key in it is cut out.
  const { result, span } = await call(t, event({ error: { message: `The key ${KEY} is blocked.`, code: 403 } }) + event({ error: { message: "Closed.", code: 500 } }));
  assert.equal(result.status, 403);
  assert.ok(!`${result.message}${span.responseText}`.includes(KEY));
});

test("an answer cut off at its length limit is no answer, and the message says whose it was", async (t) => {
  for (const stream of [CUT_SHORT, words("Half an ans", "length")]) {
    const { result, span } = await call(t, stream);
    assert.equal(result.message, "The answer from your AI provider was cut off at its length limit.");
    assert.deepEqual([span.status, span.finishReason], ["error", "length"]);
  }
  const trial = await call(t, CUT_SHORT, { publisherFunded: true });
  assert.equal(trial.result.message, "The answer from this site's AI model was cut off at its length limit.");
});

test("a whole answer comes through as before, an empty error field with it", async (t) => {
  const { result, span } = await call(t, `: ping\n\n${words("Two ")}${event({ error: null, choices: [{ delta: { content: "words." }, finish_reason: "stop" }], usage: { total_tokens: 5 } })}data: [DONE]\n\n`);
  assert.deepEqual([result.content, result.finishReason, result.usage.total_tokens, result.model], ["Two words.", "stop", 5, "m-1"]);
  assert.deepEqual([span.status, span.httpStatus, span.responseText], ["ok", undefined, undefined]);
});

test("a call to one of Otari's two addresses names its conversation, when the page gives one; no other provider gets the header", async (t) => {
  const answer = words("Yes.", "stop");
  const sent = async (client, conversationOf) => {
    t.mock.method(globalThis, "fetch", async () => new Response(answer, { status: 200, headers: { "Content-Type": "text/event-stream" } }));
    const trace = Object.assign(new TraceBus(), { conversationOf });
    await new LlmClient({ apiKey: KEY, trace, ...client }).chat({ model: "m-1", messages: [], origin: "site.example" });
    return { headers: fetch.mock.calls[0].arguments[1].headers, span: [...trace.spans.values()][0] };
  };
  const named = (origin) => `site-1-${origin}`;
  const plain = ["Authorization", "Content-Type"];
  for (const baseUrl of ["https://api.otari.ai/api/v1", "https://eu.api.otari.ai/api/v1/"]) {
    const { headers, span } = await sent({ baseUrl }, named);
    assert.equal(headers["Otari-Conversation-Id"], "site-1-site.example");
    assert.equal(span.conversation, "site-1-site.example", "and the trace says so");
    for (const none of [undefined, () => null]) assert.deepEqual(Object.keys((await sent({ baseUrl }, none)).headers).sort(), plain);
  }
  for (const baseUrl of ["https://openrouter.ai/api/v1", "https://generativelanguage.googleapis.com/v1beta/openai", "http://127.0.0.1:18091/v1", "https://api.otari.ai.example/v1", "https://otari.example/api.otari.ai"]) {
    const { headers, span } = await sent({ baseUrl }, named);
    assert.deepEqual([Object.keys(headers).sort(), span.conversation], [plain, undefined], baseUrl);
  }
  // The site's own trial model gets neither a key nor the name.
  assert.deepEqual(Object.keys((await sent({ baseUrl: "https://site.example/api/model", publisherFunded: true }, named)).headers), ["Content-Type"]);
});

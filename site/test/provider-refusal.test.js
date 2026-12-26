// How the page reads a refusal of the visitor's AI provider: the texts below are the bodies
// providers sent (a free Google AI Studio key over a minute and over a day, OpenRouter's
// shared queue of a free model, Google short of capacity, a wrong key, no money left), as the
// browser gets them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ProviderError } from "../../runtime/provider-error.js";
import { OUT_OF_TIME as RUNTIME_OUT_OF_TIME } from "../../runtime/runner.js";
import { CATALOG_MAX_MS, durationSeconds, fullRefusal, keepRefusals, OUT_OF_TIME, readRefusal, retrySeconds, SITE_NOTICE_MODEL } from "../public/js/provider-refusal.js";
import { ANTHROPIC_NO_CREDIT, GOOGLE_BAD_KEY, GOOGLE_DAY, GOOGLE_MINUTE, GOOGLE_BUSY_503, GOOGLE_NO_MODEL, GROQ_TOKENS, NO_ROUTE_500, OPENAI_BAD_KEY, OPENAI_NO_QUOTA, OPENROUTER_BAD_KEY, OPENROUTER_KEY_LIMIT, OPENROUTER_KEY_SPENT,
  OPENROUTER_NO_ENDPOINT, OPENROUTER_NO_MESSAGES, OPENROUTER_NO_MODEL, OPENROUTER_NO_TOOLS, OTARI_BAD_KEY, OTARI_BLOCKED, OTARI_BUDGET, OTARI_MODEL_CLOSED, OTARI_NO_FUNDS, OTARI_NO_PRICE,
  OTARI_OTHER_REGION, SHARED_QUEUE, QUOTA } from "../../scenario/provider-texts.mjs";

test("durations as providers write them", () => {
  assert.equal(durationSeconds("41.968080746s."), 41.968080746);
  assert.equal(durationSeconds("16h27m22.121918992s"), 16 * 3600 + 27 * 60 + 22.121918992);
  assert.equal(durationSeconds("1m30s"), 90);
  assert.equal(durationSeconds("820ms"), 0.82);
  assert.equal(durationSeconds("soon"), null);
  assert.equal(retrySeconds('"retryDelay": "59242s"'), 59242);
  assert.equal(retrySeconds("Please try again in 20s."), 20);
  assert.equal(retrySeconds("Please retry shortly"), null);
});

test("a free Google key over its limit for the minute: 5 a minute and the time to wait", () => {
  const r = readRefusal(429, GOOGLE_MINUTE(5, 41.968080746));
  assert.deepEqual(r, { kind: "minute", http: 429, said: "You exceeded your current quota, please check your plan and billing details.",
    retryS: 41.968080746, tokens: false, perMinute: 5, tokensPerMinute: null, perDay: null, holdS: 41.968080746 });
});

test("a free Groq key over its tokens for the minute: 8,000 tokens a minute, not 8,000 requests, and the time to wait", () => {
  const r = readRefusal(429, GROQ_TOKENS(8000, "6.015s"));
  assert.deepEqual([r.kind, r.tokens, r.tokensPerMinute, r.perMinute, r.perDay, r.holdS], ["minute", true, 8000, null, null, 6.015]);
  // OpenAI's shorter words, and a limit with no number; Google's name for its limit of tokens.
  for (const text of ["Rate limit reached on tokens per min (TPM): Limit 30000, Used 25000, Requested 8000. Please try again in 6s.", "Too many tokens per minute.",
    '{"quotaId": "GenerateContentInputTokensPerModelPerMinute-FreeTier", "quotaValue": "250000"}']) {
    const read = readRefusal(429, text);
    assert.deepEqual([read.kind, read.tokens, read.perMinute, read.tokensPerMinute], ["minute", true, null, /30000/.test(text) ? 30000 : null], text);
  }
  // Requests stay requests, with their number.
  const requests = readRefusal(429, "Rate limit reached on requests per min (RPM): Limit 3, Used 3, Requested 1. Please try again in 20s.");
  assert.deepEqual([requests.kind, requests.tokens, requests.perMinute, requests.tokensPerMinute], ["minute", false, 3, null]);
  // Over its tokens for the day: a limit of the day, whose number is not one of requests.
  const day = readRefusal(429, GROQ_TOKENS(200000, "14m20.5s", "day (TPD)"));
  assert.deepEqual([day.kind, day.tokens, day.perDay, day.perMinute, day.tokensPerMinute], ["day", true, null, null, null]);
});

test("a free Google key over its limit for the day: 20 a day and a wait of hours", () => {
  const r = readRefusal(429, GOOGLE_DAY);
  assert.equal(r.kind, "day");
  assert.equal(r.perDay, 20);
  assert.equal(r.perMinute, null);
  assert.equal(Math.round(r.holdS), 59242);
});

test("OpenRouter's shared queue of a free model and Google short of capacity: busy, no wait named", () => {
  assert.deepEqual(readRefusal(429, SHARED_QUEUE), { kind: "busy", http: 429, said: "Provider returned error", retryS: null, tokens: false, perMinute: null, tokensPerMinute: null, perDay: null, holdS: null });
  assert.equal(readRefusal(503, GOOGLE_BUSY_503).kind, "busy");
});

test("a provider's own fault: an error, in its own words; busy only when it says so or by HTTP 503 and 529", () => {
  assert.deepEqual(readRefusal(500, NO_ROUTE_500), { kind: "error", http: 500, said: "No route is configured for this model.", retryS: null, tokens: false, perMinute: null, tokensPerMinute: null, perDay: null, holdS: null });
  for (const status of [500, 502, 504, 520, 524]) assert.deepEqual([readRefusal(status, "Bad gateway").kind, readRefusal(status, "Bad gateway").said], ["error", "Bad gateway"], String(status));
  assert.deepEqual([readRefusal(502, "<html>502</html>").kind, readRefusal(502, "<html>502</html>").said], ["error", null]);
  for (const status of [503, 529]) assert.equal(readRefusal(status, "Bad gateway").kind, "busy", String(status));
  for (const words of ["Overloaded", "The model is temporarily unavailable"]) assert.equal(readRefusal(500, words).kind, "busy", words);
  // With a wait or a code in it, a 5xx is read by them, as any refusal.
  assert.equal(readRefusal(500, "Please try again in 20s.").kind, "minute");
  assert.equal(readRefusal(500, '{"error":{"code":"insufficient_quota"}}').kind, "credit");
});

test("a quota refusal with neither a limit nor a time in it: the general line of a limit", () => {
  assert.equal(readRefusal(429, QUOTA).kind, "limit");
  assert.equal(readRefusal(429, QUOTA).holdS, null);
});

// What is refused: by the provider's code, else by its words, else by the status, and no wait: a
// new press would be refused too.
for (const [what, status, body, kind, said] of [
  ["an invented key at OpenRouter", 401, OPENROUTER_BAD_KEY, "key", "User not found."],
  ["an invented key at Otari", 401, OTARI_BAD_KEY, "key", "Invalid API key"],
  ["an invented key at OpenAI", 401, OPENAI_BAD_KEY, "key", `Incorrect API key provided: sk-proj-${"*".repeat(44)}0000.`],
  ["an OpenRouter key over its own limit, HTTP 402", 402, OPENROUTER_KEY_SPENT, "credit", "Key limit exceeded."],
  ["an Otari account with no funds", 402, OTARI_NO_FUNDS, "credit", "Insufficient funds ($0.00) to serve this request."],
  ["an OpenRouter key over its own limit, HTTP 403", 403, OPENROUTER_KEY_LIMIT, "credit", "Key limit exceeded (total limit)."],
  ["an Otari key over its budget, HTTP 403", 403, OTARI_BUDGET, "credit", "This API key reached its $5.00 spending limit."],
  ["an OpenAI account with no money left, HTTP 429", 429, OPENAI_NO_QUOTA, "credit", "You exceeded your current quota, please check your plan and billing details."],
  ["an Anthropic account with no money left, HTTP 400", 400, ANTHROPIC_NO_CREDIT, "credit", "Your credit balance is too low to access the Anthropic API."],
  ["a model with no price at Otari, HTTP 402", 402, OTARI_NO_PRICE, "unserved", "No pricing is configured for model 'openai/gpt-5.5', and require_pricing is on, so it cannot be billed."],
  ["a model the Otari key may not use", 403, OTARI_MODEL_CLOSED, "unserved", "Model 'openai/gpt-5.5' is not permitted for this API key."],
  ["a model the OpenRouter account's settings exclude, HTTP 404", 404, OPENROUTER_NO_ENDPOINT, "unserved", "No eligible endpoint remains for this request outside provisional providers, which your account settings exclude."],
  ["a model with no tools at OpenRouter, HTTP 404", 404, OPENROUTER_NO_TOOLS, "unserved", "No endpoints found that support tool use."],
  ["a model name Google does not have", 404, GOOGLE_NO_MODEL, "model", "models/nosuch-1 is not found for API version v1main, or is not supported for generateContent."],
  ["a model name OpenRouter does not have, HTTP 400", 400, OPENROUTER_NO_MODEL, "model", "nosuch/model-1 is not a valid model ID"],
  ["an Otari key of a blocked user", 403, OTARI_BLOCKED, "denied", "The user this key belongs to is blocked"],
  ["an Otari key of the other region", 421, OTARI_OTHER_REGION, "region", "This API key belongs to eu.api.otari.ai."],
  ["an invented key at Google, HTTP 400", 400, GOOGLE_BAD_KEY, "key", "Please pass a valid API key"],
  ["a request with no messages", 400, OPENROUTER_NO_MESSAGES, "refused", 'Input required: specify "prompt" or "messages"'],
]) {
  test(`${what}: ${kind}, in the provider's own words`, () => {
    assert.deepEqual(readRefusal(status, body), { kind, http: status, said, retryS: null, tokens: false, perMinute: null, tokensPerMinute: null, perDay: null, holdS: null });
  });
}

test("the provider's code goes before its words about a wait, those before the status, and the words serve when the code is cut off", () => {
  const coded = (code, message) => JSON.stringify({ error: { message, code } });
  assert.equal(readRefusal(403, coded("budget_exceeded", "The budget of $1.00 per day is used up.")).kind, "credit");
  // OpenAI's own codes of December 2026 for an empty balance and for a key's or a project's limit.
  for (const code of ["credit_balance_exhausted", "api_key_spend_limit_exceeded", "project_spend_limit_exceeded"]) assert.equal(readRefusal(429, coded(code, "No more requests.")).kind, "credit", code);
  assert.equal(readRefusal(502, coded("model_not_found", "Bad gateway")).kind, "model");
  assert.equal(readRefusal(429, coded("rate_limited", "Over 5 requests per minute.")).kind, "minute");
  assert.equal(readRefusal(403, "Key limit exceeded (daily limit).").kind, "credit");
  assert.equal(readRefusal(404, "No endpoints found that support tool use.").kind, "unserved");
  assert.equal(readRefusal(402, "No pricing is configured for model 'openai/gpt-5.5', and require_pricing is on, so it cannot be billed.").kind, "unserved");
});

// A failed call as the runtime reports it: the browser's own words, or its message in their place.
const reported = (words, router = "https://api.openai.com/v1") => ProviderError.friendly(new TypeError(words), router, "https://example.com/").message;
const failing = (fail) => {
  const win = { fetch: async () => fail() };
  return { win, lookup: keepRefusals(win), call: () => win.fetch("https://api.openai.com/v1/chat/completions", { method: "POST" }) };
};

test("a call the browser gave the page no answer to: known by the page's own fetch, whatever the browser's words, until the next event", async () => {
  for (const words of ["Failed to fetch", "NetworkError when attempting to fetch resource.", "Load failed", "A server with the specified hostname could not be found."]) {
    for (const router of ["https://api.openai.com/v1", "http://localhost:11434/v1"]) {
      const { lookup, call } = failing(() => { throw new TypeError(words); });
      await assert.rejects(call());
      const message = reported(words, router);
      assert.equal(lookup(message), null, message);
      assert.equal(lookup.unheard(message), "not-reached", message);
      await new Promise((done) => setTimeout(done));
      assert.equal(lookup.unheard("network error"), "broke-off", "a later call that broke off is not taken for it");
    }
  }
});

test("an answer that broke off after it had begun: the words of Chromium, Firefox and WebKit, of which the last are those of a call with no answer", async () => {
  for (const words of ["network error", "Error in input stream", "Load failed", "The network connection was lost."]) {
    const { lookup, call } = failing(() => new Response("data: "));
    await call();
    assert.equal(lookup.unheard(reported(words)), "broke-off", words);
  }
});

test("a call the visitor stopped, a model list with no answer and any other error say neither", async () => {
  const stopped = failing(() => { throw new DOMException("This operation was aborted", "AbortError"); });
  await assert.rejects(stopped.call());
  assert.equal(stopped.lookup.unheard("network error"), "broke-off");
  const list = failing(() => { throw new TypeError("Failed to fetch"); });
  await assert.rejects(list.win.fetch("https://api.openai.com/v1/models"));
  for (const other of ["The AI provider at openrouter.ai did not accept the key (HTTP 401).", "LLM HTTP 503: network error", "A model is required for 127.0.0.1:18080.", "This operation was aborted", "", undefined]) {
    assert.equal(list.lookup.unheard(other), null, String(other));
  }
});

test("a call stopped because the message's 90 seconds ran out is not taken for one with no answer, whatever error the browser gives", async () => {
  const said = async (error, signal) => {
    const { win, lookup } = failing(() => { throw error; });
    await assert.rejects(win.fetch("https://api.openai.com/v1/chat/completions", { method: "POST", signal }));
    return lookup.unheard(error.message);
  };
  const deadline = new DOMException(OUT_OF_TIME, "TimeoutError");
  for (const error of [deadline, new TypeError("Failed to fetch"), new DOMException("The operation was aborted.", "AbortError")]) {
    assert.equal(await said(error, AbortSignal.abort(deadline)), null, error.message);
  }
  assert.equal(await said(new TypeError("Failed to fetch"), new AbortController().signal), "not-reached", "before that, it is one");
  // The page knows such a message by the runtime's words for it, which it keeps too.
  assert.equal(OUT_OF_TIME, RUNTIME_OUT_OF_TIME);
});

test("the visitor's key is cut out of the provider's sentence, before the sentence is cut to its length", () => {
  const KEY = "visitor-key.0123456789+/=";
  const said = (message, key = KEY) => readRefusal(401, JSON.stringify({ error: { message } }), key).said;
  assert.equal(said(`Incorrect API key provided: ${KEY}. Get one at https://example.com.`), "Incorrect API key provided: [key removed].");
  assert.equal(said(`Bearer ${KEY}: unknown, ${KEY}`), "Bearer [key removed]: unknown, [key removed]");
  assert.equal(readRefusal(401, `The AI provider at x did not accept the key (HTTP 401). It said: "No key ${KEY}"`, KEY).said, "No key [key removed]");
  const long = said(`${"word ".repeat(30)}${KEY} is unknown`);
  assert.ok(!long.includes("visitor") && long.length <= 160, long);
  // A local model's key is often a word of nothing: it is cut out where it stands alone.
  assert.equal(said("Key x is unknown to this box, x", "x"), "Key [key removed] is unknown to this box, [key removed]");
  assert.equal(said("No model box is loaded", "x"), "No model box is loaded");
  for (const none of ["", undefined, null]) assert.equal(said("User not found.", none), "User not found.");
});

test("a refusal that names a minute, a day or a wait is read by its words, whatever its status", () => {
  assert.equal(readRefusal(403, '{"error":{"message":"Over 5 requests per minute."}}').kind, "minute");
  assert.equal(readRefusal(402, '{"error":{"message":"Over the limit per day."}}').kind, "day");
  assert.equal(readRefusal(400, '{"error":{"message":"Please try again in 20s."}}').holdS, 20);
});

test("the provider's sentence: every shape of a reply, its first sentence, at most 160 characters, never a page's HTML", () => {
  const said = (body) => readRefusal(400, body).said;
  assert.equal(said('{"error":{"message":"No such\\n  model. See the docs."}}'), "No such model.");
  assert.equal(said('[{"error":{"message":"In a list."}}]'), "In a list.");
  assert.equal(said('{"error":"A plain error"}'), "A plain error");
  assert.equal(said('{"message":"A message"}'), "A message");
  assert.equal(said('{"error":{"message":""},"detail":"A detail"}'), "A detail");
  assert.equal(said('"A string"'), "A string");
  assert.equal(said("error code: 1010\n"), "error code: 1010");
  assert.equal(said("Version 2.5 is not served"), "Version 2.5 is not served");
  for (const none of ["", "<!DOCTYPE html><title>403</title>", '{"error":{"message":"<html>403</html>"}}', '{"detail":[{"msg":"Field required"}]}', "null", "42",
    '{"error":{"message":"cut off in the mid', undefined]) assert.equal(said(none), null, String(none));
  const long = said(JSON.stringify({ error: { message: "word ".repeat(60) } }));
  assert.ok(long.length <= 160 && long.endsWith("word…"), long);
  assert.equal(said("x".repeat(400)), `${"x".repeat(159)}…`);
});

test("with no reply kept, the provider's sentence is the one the runtime's short message quotes, not the runtime's own", () => {
  const short = 'The AI provider at openrouter.ai did not accept the key (HTTP 401). Check the key in ⚙ AI model settings.';
  const read = (error) => { const alone = fullRefusal(error); return readRefusal(alone.status, alone.text); };
  assert.deepEqual([read(`${short} It said: "User not found."`).kind, read(`${short} It said: "User not found."`).said], ["key", "User not found."]);
  assert.equal(read(short).said, null);
});

test("the page keeps a refusal's whole text and leaves the reply for the runtime to read; an error with no status in brackets is no refusal", async () => {
  const body = GOOGLE_MINUTE(5, 41.968080746);
  const win = { fetch: async () => new Response(body, { status: 429 }) };
  const lookup = keepRefusals(win);
  const response = await win.fetch("http://127.0.0.1:18090/v1/chat/completions", { method: "POST" });
  assert.equal(await response.text(), body);
  assert.equal(lookup("The AI provider at 127.0.0.1:18090 has reached its limit (HTTP 429).").text, body);
  assert.equal(lookup("Couldn't connect to the AI router"), null);
  assert.equal(fullRefusal("LLM HTTP 503: x"), null);
});

test("the site's trial model refuses in one plain sentence with its code in X-Site-Model: the page finds it by the sentence and keeps the code", async () => {
  const said = "Mendby's trial allowance for today is used up. Connect your own AI provider to go on.";
  const win = { fetch: async () => new Response(said, { status: 429, headers: { "Content-Type": "text/plain; charset=utf-8", "X-Site-Model": "used-up" } }) };
  const lookup = keepRefusals(win);
  await win.fetch("http://127.0.0.1:18080/api/model/chat/completions", { method: "POST" });
  const found = lookup(said);
  assert.equal(found.siteModel, "used-up");
  assert.equal(found.status, 429);
  // Any other error with no status in it is not a refusal the page reads.
  assert.equal(lookup("A model is required for 127.0.0.1:18080."), null);
  assert.equal(fullRefusal(said), null, "without the kept response there is nothing to go by");
});

test("the trial model's notice of a visitor's state comes with HTTP 200: the page keeps its code from X-Site-Model, and the runtime reads the answer as it came", async () => {
  const stream = 'data: {"id":"notice","object":"chat.completion.chunk","model":"site-notice","choices":[{"index":0,"delta":{"role":"assistant","content":"Used up."},"finish_reason":null}]}\n\ndata: [DONE]\n\n';
  const answers = [
    new Response(stream, { headers: { "Content-Type": "text/event-stream", "X-Site-Model": "used-up" } }),
    new Response('data: {"choices":[{"index":0,"delta":{"content":"Hi"}}]}\n\n', { headers: { "Content-Type": "text/event-stream" } }),
    new Response(stream, { headers: { "Content-Type": "text/event-stream", "X-Site-Model": "busy", "X-Site-Model-Limit": "visitor" } }),
  ];
  const win = { fetch: async () => answers.shift() };
  const lookup = keepRefusals(win);
  assert.equal(lookup.notice(), null);
  const first = await win.fetch("http://127.0.0.1:18080/api/model/chat/completions", { method: "POST" });
  assert.equal(await first.text(), stream);
  assert.deepEqual(lookup.notice(), { code: "used-up", limit: null });
  await win.fetch("http://127.0.0.1:18080/api/model/chat/completions", { method: "POST" });
  assert.equal(lookup.notice().code, "used-up", "an answer of the model is not a notice");
  await win.fetch("http://127.0.0.1:18080/api/model/chat/completions", { method: "POST" });
  assert.deepEqual(lookup.notice(), { code: "busy", limit: "visitor" }, "the latest notice, and that it is the visitor's own share");
  // A notice is no refusal the runtime reports.
  assert.equal(lookup("Used up."), null);
  assert.equal(SITE_NOTICE_MODEL, "site-notice");
});

// The runtime shows a short message: the status in "(HTTP 429)" and the first sentence of the
// provider's text, as its ProviderHttpError makes them from the bodies above.
const SHORT_429 = 'The AI provider at generativelanguage.googleapis.com has reached its limit (HTTP 429). Wait a minute and try again, or choose another provider in ⚙ AI model settings. It said: "You exceeded your current quota, please check your plan and billing details."';
const SHORT_503 = 'The AI provider at generativelanguage.googleapis.com is busy or unavailable (HTTP 503). Try again in a moment. It said: "This model is currently experiencing high demand."';

for (const [name, status, body, short, kind] of [
  ["over its limit for the minute", 429, GOOGLE_MINUTE(5, 41.968080746), SHORT_429, "minute"],
  ["over its limit for the day", 429, GOOGLE_DAY, SHORT_429, "day"],
  ["short of capacity", 503, GOOGLE_BUSY_503, SHORT_503, "busy"],
]) {
  test(`the runtime's short message, a free Google key ${name}: read by the provider's whole text`, async () => {
    const win = { fetch: async () => new Response(body, { status }) };
    const lookup = keepRefusals(win);
    await win.fetch("https://generativelanguage.googleapis.com/v1beta/openai/chat/completions", { method: "POST" });
    const whole = lookup(short);
    const read = readRefusal(whole.status, whole.text);
    assert.equal(read.kind, kind);
    assert.deepEqual(read, readRefusal(status, body));
    // Without the kept text only the status and the short message are left.
    const alone = fullRefusal(short);
    assert.equal(alone.status, status);
    assert.equal(readRefusal(alone.status, alone.text).kind, status === 429 ? "limit" : "busy");
  });
}

test("a model list request ends after CATALOG_MAX_MS, and no other request gets a time limit", async () => {
  const seen = [];
  const win = { fetch: async (input, init) => { seen.push({ url: String(input), init }); return new Response("{}"); } };
  keepRefusals(win);
  const timeout = AbortSignal.timeout;
  const limits = [];
  AbortSignal.timeout = (ms) => { limits.push(ms); return timeout.call(AbortSignal, ms); };
  const own = new AbortController().signal;
  try {
    await win.fetch("https://openrouter.ai/api/v1/models", { cache: "no-store", headers: { Authorization: "Bearer k" } });
    await win.fetch("http://127.0.0.1:18091/v1/models?output=all");
    await win.fetch("https://openrouter.ai/api/v1/chat/completions", { method: "POST", body: "{}" });
    await win.fetch("https://openrouter.ai/api/v1/models", { signal: own });
    await win.fetch("https://openrouter.ai/api/v1/models", { method: "POST" });
    await win.fetch("https://openrouter.ai/api/v1/key");
  } finally {
    AbortSignal.timeout = timeout;
  }
  assert.deepEqual(limits, [CATALOG_MAX_MS, CATALOG_MAX_MS]);
  assert.ok(seen[0].init.signal instanceof AbortSignal);
  assert.deepEqual([seen[0].init.cache, seen[0].init.headers], ["no-store", { Authorization: "Bearer k" }]);
  assert.ok(seen[1].init.signal instanceof AbortSignal);
  assert.equal(seen[2].init.signal, undefined);
  assert.equal(seen[3].init.signal, own);
  assert.equal(seen[4].init.signal, undefined);
  assert.equal(seen[5].init, undefined);
  assert.ok(CATALOG_MAX_MS < 30_000, "under the board's hold of a press");
});

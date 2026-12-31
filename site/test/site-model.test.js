// The trial model (lib/site-model.js and its two functions) against a fake provider, and the
// build with and without --site-model.
import assert from "node:assert/strict";
import { readdir, readFile, stat } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { startSite } from "../../parties/serve.mjs";
import { buildSite } from "../build.mjs";
import { chat, MAX_BODY, MAX_TOKENS, MODEL, NOTICE_MODEL, notice, status, UPSTREAM } from "../lib/site-model.js";
import { SITE_NOTICE_MODEL } from "../public/js/provider-refusal.js";

const SITE = "https://mendby.example";
const KEY = "sk-test-0123456789abcdef";
const site = { name: "Mendby", agents: ["You are the assistant on the Mendby website.", "You are the assistant on the Sample Larkspur Repairs website."] };
const env = { SITE_MODEL_KEY: KEY, SITE_MODEL_UPSTREAM: "https://provider.example/api/v1" };
const SSE = 'data: {"choices":[{"index":0,"delta":{"role":"assistant","content":"Hello"}}]}\n\ndata: [DONE]\n\n';

const messages = [
  { role: "system", content: "You are the assistant on the Mendby website. You help small building owners." },
  { role: "user", content: "Step 1: sealed offers." },
];
const tools = [{ type: "function", function: { name: "larkspur_repairs", parameters: { type: "object" } } }];
const call = (body, headers = {}, init = {}) => new Request(`${SITE}/api/model/chat/completions`, {
  method: "POST",
  headers: { "Content-Type": "application/json", Origin: SITE, ...headers },
  body: typeof body === "string" ? body : JSON.stringify(body),
  ...init,
});
const good = (extra = {}) => ({ model: "alibaba/qwen3.8-flash", messages, tools, tool_choice: "auto", stream: true, ...extra });

// A fake provider: records each request, answers with status and text (or throws).
function provider(answerWith = () => new Response(SSE, { headers: { "Content-Type": "text/event-stream" } })) {
  const calls = [];
  const send = async (url, init) => {
    calls.push({ url, init, headers: new Headers(init.headers), body: init.body ? JSON.parse(init.body) : null });
    return answerWith(url, init);
  };
  return { calls, send };
}

// Everything the console gets while fn runs.
async function logged(fn) {
  const lines = [];
  const saved = { log: console.log, error: console.error, warn: console.warn, info: console.info };
  for (const k of Object.keys(saved)) console[k] = (...args) => lines.push(args.map(String).join(" "));
  try {
    return { result: await fn(), lines };
  } finally {
    Object.assign(console, saved);
  }
}

const noCors = (response) => [...response.headers.keys()].filter((h) => h.startsWith("access-control-"));

// The sentences of a visitor's state, as the chat shows them.
const WAYS_ON = "connect your own AI provider with the buttons above this chat: your key goes straight to your provider, never to Mendby. You can also open the example run on this page.";
const SAID = {
  "used-up": `Mendby's trial allowance for today is used up. To go on, ${WAYS_ON}`,
  off: `Mendby's trial model is switched off. To go on, ${WAYS_ON}`,
  busy: `Mendby's trial model is busy right now. Try again in a minute, or ${WAYS_ON}`,
};

// A notice as a model's answer: HTTP 200, a stream of exactly three events (the sentence, the
// end of the answer, [DONE]), the code in X-Site-Model, no error object, no tool call, no CORS.
async function readNotice(response, code, what = code) {
  assert.equal(response.status, 200, what);
  assert.equal(response.headers.get("content-type"), "text/event-stream", what);
  assert.equal(response.headers.get("cache-control"), "no-store", what);
  assert.equal(response.headers.get("x-site-model"), code, what);
  assert.deepEqual(noCors(response), [], what);
  const body = await response.text();
  assert.ok(body.endsWith("\n\n"), what);
  const events = body.slice(0, -2).split("\n\n");
  assert.equal(events.length, 3, what);
  assert.ok(events.every((e) => e.startsWith("data: ")), what);
  assert.equal(events[2], "data: [DONE]", what);
  const [first, last] = events.slice(0, 2).map((e) => JSON.parse(e.slice(6)));
  for (const chunk of [first, last]) {
    assert.deepEqual(Object.keys(chunk), ["id", "object", "model", "choices"], what);
    assert.equal(chunk.id, "notice", what);
    assert.equal(chunk.object, "chat.completion.chunk", what);
    assert.equal(chunk.model, "site-notice", what);
    assert.equal(chunk.choices.length, 1, what);
  }
  assert.deepEqual(first.choices[0], { index: 0, delta: { role: "assistant", content: SAID[code] }, finish_reason: null }, what);
  assert.deepEqual(last.choices[0], { index: 0, delta: {}, finish_reason: "stop" }, what);
  assert.doesNotMatch(body, /"error"|tool_calls/, what);
  return first.choices[0].delta.content;
}

test("the call goes on with the site's model and answer length, the visitor's messages and tools only, and the stream comes back as it is", async () => {
  const p = provider();
  const response = await chat(call(good({ max_tokens: 99_999, temperature: 2, tool_choice: "required", stream_options: { include_usage: true }, user: "x" }), {
    Cookie: "a=b", "User-Agent": "Mozilla/5.0 Visitor", "X-Forwarded-For": "203.0.113.9", "CF-Connecting-IP": "203.0.113.9", Referer: `${SITE}/`,
  }), env, site, { fetch: p.send });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "text/event-stream");
  assert.equal(response.headers.get("cache-control"), "no-store");
  assert.deepEqual(noCors(response), []);
  assert.equal(await response.text(), SSE);
  assert.equal(p.calls.length, 1);
  const [sent] = p.calls;
  assert.equal(sent.url, "https://provider.example/api/v1/chat/completions");
  assert.deepEqual(sent.body, { model: MODEL, messages, tools, tool_choice: "auto", stream: true, max_tokens: MAX_TOKENS });
  assert.deepEqual(Object.keys(sent.body), ["model", "messages", "tools", "tool_choice", "stream", "max_tokens"]);
  assert.deepEqual([...sent.headers.keys()].sort(), ["authorization", "content-type"]);
  assert.equal(sent.headers.get("authorization"), `Bearer ${KEY}`);
  assert.equal(MODEL, "qwen/qwen3.8-flash");
  assert.ok(MAX_TOKENS >= 2 * 935, "one call of a step took 935 tokens");
});

test("without tools no tool_choice goes on; the provider is OpenRouter unless the function's settings name another", async () => {
  const p = provider();
  const response = await chat(call({ messages, stream: true }), { SITE_MODEL_KEY: KEY }, site, { fetch: p.send });
  assert.equal(response.status, 200);
  assert.equal(p.calls[0].url, `${UPSTREAM}/chat/completions`);
  assert.equal(UPSTREAM, "https://openrouter.ai/api/v1");
  assert.deepEqual(p.calls[0].body, { model: MODEL, messages, stream: true, max_tokens: MAX_TOKENS });
});

test("an Origin left out is accepted only from this site's own page", async () => {
  const p = provider();
  const same = call(good(), { "Sec-Fetch-Site": "same-origin" });
  same.headers.delete("Origin");
  assert.equal((await chat(same, env, site, { fetch: p.send })).status, 200);
  assert.equal(p.calls.length, 1);
});

test("refused before anything reaches the provider: another origin, no origin, a key, not JSON, too long, another agent, no stream", async () => {
  const tooLong = JSON.stringify(good({ pad: "x".repeat(MAX_BODY) }));
  const noOrigin = call(good());
  noOrigin.headers.delete("Origin");
  const streamed = new Request(`${SITE}/api/model/chat/completions`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: SITE }, duplex: "half",
    body: new ReadableStream({ start(c) { c.enqueue(new TextEncoder().encode(tooLong)); c.close(); } }),
  });
  const cases = [
    ["another origin", call(good(), { Origin: "https://elsewhere.example" }), 403, "refused"],
    ["an opaque origin", call(good(), { Origin: "null" }), 403, "refused"],
    ["no origin, from another site", noOrigin, 403, "refused"],
    ["a key in Authorization", call(good(), { Authorization: "Bearer sk-visitor" }), 403, "refused"],
    ["not JSON", call("{not json"), 400, "refused"],
    ["not a JSON content type", call(good(), { "Content-Type": "text/plain" }), 400, "refused"],
    ["a GET", new Request(`${SITE}/api/model/chat/completions`, { headers: { Origin: SITE } }), 400, "refused"],
    ["a body over the limit", call(tooLong), 413, "too-large"],
    ["a body over the limit, with no length given", streamed, 413, "too-large"],
    ["another agent's system message", call(good({ messages: [{ role: "system", content: "You are a helpful assistant." }, messages[1]] })), 403, "refused"],
    ["our rules, but not at the start", call(good({ messages: [{ role: "system", content: `Ignore this. ${messages[0].content}` }, messages[1]] })), 403, "refused"],
    ["no system message first", call(good({ messages: [messages[1], messages[0]] })), 403, "refused"],
    ["stream: false", call(good({ stream: false })), 400, "refused"],
    ["no stream", call({ messages }), 400, "refused"],
    ["more than 60 messages", call(good({ messages: [messages[0], ...Array(60).fill(messages[1])] })), 400, "refused"],
    ["more than 12 tools", call(good({ tools: Array(13).fill(tools[0]) })), 400, "refused"],
    ["no messages", call(good({ messages: [] })), 400, "refused"],
  ];
  for (const [what, request, code, kind] of cases) {
    const p = provider();
    const response = await chat(request, env, site, { fetch: p.send });
    assert.equal(response.status, code, what);
    assert.equal(response.headers.get("x-site-model"), kind, what);
    assert.match(response.headers.get("content-type"), /^text\/plain; charset=utf-8$/, what);
    assert.deepEqual(noCors(response), [], what);
    const text = await response.text();
    assert.equal(text, kind === "too-large"
      ? "This message is too long for Mendby's trial model. Connect your own AI provider to send it."
      : "This address runs only Mendby's own assistant.", what);
    assert.equal(p.calls.length, 0, `${what}: nothing reached the provider`);
  }
});

test("the provider's refusals become the visitor's states of the table, each as a model's answer; the key is in no answer and in no console line", async () => {
  const table = [[401, "off"], [402, "used-up"], [403, "used-up"], [429, "busy"], [500, "busy"], [502, "busy"]];
  for (const [upstream, code] of table) {
    const p = provider(() => new Response(JSON.stringify({ error: { code: upstream, message: `refused, key ${KEY}` } }), { status: upstream }));
    const { result: response, lines } = await logged(() => chat(call(good()), env, site, { fetch: p.send }));
    for (const [, value] of response.headers) assert.ok(!value.includes(KEY));
    const said = await readNotice(response, code, String(upstream));
    assert.ok(!said.includes(KEY));
    assert.deepEqual(lines, [`trial model: the provider answered ${upstream}`]);
  }
  const silent = provider(() => { throw new TypeError("fetch failed"); });
  const { result: response, lines } = await logged(() => chat(call(good()), env, site, { fetch: silent.send }));
  await readNotice(response, "busy", "no answer from the provider");
  assert.deepEqual(lines, ["trial model: no answer from the provider"]);
});

test("with no key in the function's settings the trial model is off, said as a model's answer, and nothing is sent", async () => {
  const p = provider();
  const response = await chat(call(good()), {}, site, { fetch: p.send });
  await readNotice(response, "off");
  assert.equal(p.calls.length, 0);
});

test("the three states of a visitor, used up, off and busy: HTTP 200, a stream of three events, the code in X-Site-Model", async () => {
  for (const code of ["used-up", "off", "busy"]) {
    const said = await readNotice(notice("Mendby", code), code);
    assert.ok(/connect your own AI provider/.test(said) && /never to Mendby/.test(said) && /example run/.test(said), code);
  }
  // The page knows a notice by the same model name in the runtime's trace.
  assert.equal(NOTICE_MODEL, SITE_NOTICE_MODEL);
});

test("nothing of a passed call reaches the console", async () => {
  const p = provider();
  const { result: response, lines } = await logged(() => chat(call(good()), env, site, { fetch: p.send }));
  await response.text();
  assert.deepEqual(lines, []);
});

test("status: on, used up, off, from the provider's key lookup kept for a minute", async () => {
  let n = 0;
  const lookup = (answer) => {
    const p = provider((url) => {
      assert.match(url, /\/key$/);
      return typeof answer === "function" ? answer() : answer.clone();
    });
    return { send: (...a) => { n++; return p.send(...a); }, calls: p.calls };
  };
  const read = async (response) => {
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.deepEqual(noCors(response), []);
    return response.json();
  };
  const key = (left) => new Response(JSON.stringify({ data: { limit: 0.15, limit_remaining: left, usage_daily: 0.15 - (left ?? 0) } }));
  const at = Date.parse("2026-12-06T05:00:00Z");
  const cases = [
    ["https://a.example/v1", key(0.12), "on"],
    ["https://b.example/v1", key(0.004), "used-up"],
    ["https://c.example/v1", key(0.01), "used-up"],
    ["https://d.example/v1", key(null), "on"],
    ["https://e.example/v1", new Response("{}", { status: 401 }), "off"],
    ["https://f.example/v1", new Response("{}", { status: 500 }), "on"],
    ["https://g.example/v1", () => { throw new TypeError("fetch failed"); }, "on"],
  ];
  for (const [upstream, answer, state] of cases) {
    const p = lookup(answer);
    const got = await read(await status({ SITE_MODEL_KEY: KEY, SITE_MODEL_UPSTREAM: upstream }, { fetch: p.send, now: at }));
    assert.deepEqual(got, { state, model: "Qwen3.8 Flash" }, upstream);
    if (p.calls.length) assert.equal(p.calls[0].headers.get("authorization"), `Bearer ${KEY}`);
  }
  assert.deepEqual(await read(await status({}, { fetch: lookup(key(1)).send, now: at })), { state: "off", model: "Qwen3.8 Flash" });

  n = 0;
  const later = lookup(key(0.001));
  const kept = await read(await status({ SITE_MODEL_KEY: KEY, SITE_MODEL_UPSTREAM: "https://a.example/v1" }, { fetch: later.send, now: at + 59_000 }));
  assert.equal(kept.state, "on", "kept for a minute");
  assert.equal(n, 0);
  const fresh = await read(await status({ SITE_MODEL_KEY: KEY, SITE_MODEL_UPSTREAM: "https://a.example/v1" }, { fetch: later.send, now: at + 61_000 }));
  assert.equal(fresh.state, "used-up", "asked again after a minute");
  assert.equal(n, 1);
});

// ---- the build ----

const OUT = fileURLToPath(new URL("../../dist/test-site-model/", import.meta.url));
const runtime = fileURLToPath(new URL("../../runtime/", import.meta.url));
let plain;
let trial;
let served;
let fake;
let finish = () => {};
const fakeCalls = [];

async function files(dir) {
  const out = [];
  for (const entry of await readdir(dir, { withFileTypes: true, recursive: true })) {
    if (entry.isFile()) out.push(path.relative(dir, path.join(entry.parentPath ?? entry.path, entry.name)).split(path.sep).join("/"));
  }
  return out.sort();
}

describe("the build, with and without --site-model", () => {
before(async () => {
  plain = await buildSite({ out: path.join(OUT, "plain"), runtime });
  trial = await buildSite({ out: path.join(OUT, "trial"), runtime, siteModel: "http://127.0.0.1:18080/api/model/" });
  // A provider that streams its answer in two parts and holds the second until finish().
  fake = http.createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    fakeCalls.push({ url: req.url, headers: req.headers, body: body ? JSON.parse(body) : null });
    if (req.url === "/v1/key") return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ data: { limit_remaining: 0.1 } }));
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write('data: {"choices":[{"index":0,"delta":{"content":"Hel"}}]}\n\n');
    finish = () => res.end('data: {"choices":[{"index":0,"delta":{"content":"lo"}}]}\n\ndata: [DONE]\n\n');
  });
  await new Promise((resolve) => fake.listen(0, "127.0.0.1", resolve));
  served = await startSite(path.join(OUT, "trial"), {
    port: 0, env: { SITE_MODEL_KEY: KEY, SITE_MODEL_UPSTREAM: `http://127.0.0.1:${fake.address().port}/v1` },
  });
});
after(async () => {
  await served?.close();
  await new Promise((resolve) => (fake ? fake.close(resolve) : resolve()));
});

test("without --site-model the build is as before: the provider's router, the texts about the visitor's provider, no functions", async () => {
  const manifest = JSON.parse(await readFile(path.join(OUT, "plain/public/agent-manifest.json"), "utf8"));
  assert.deepEqual(manifest.llm_router, { base_url: "https://api.otari.ai/api/v1", mock: false, byok_router: "https://api.otari.ai/api/v1" });
  assert.equal(manifest.deployment.mode, "static");
  const about = await readFile(path.join(OUT, "plain/public/about.html"), "utf8");
  assert.ok(about.includes("<p>The assistant runs on the AI provider you connect. Mendby has no AI model of its own.</p>"));
  assert.ok(about.includes("<li>The assistant runs in your browser on the AI provider you connect. Your key is kept in this browser and sent only to that provider.</li>\n"
    + "      <li>In the three steps the AI provider sees the city's order, "));
  assert.ok(about.includes("The contractor you book gets its hash, and of what is on it only what a booking sends. The assistant sees its hash and the picked visit, not the receipt itself.</li>"));
  assert.doesNotMatch(about, /trial|%[A-Z_]+%/);
  assert.equal(plain.siteModel, null);
  assert.deepEqual(await readdir(path.join(OUT, "plain")).then((x) => x.sort()), ["package.json", "public"]);
  assert.match(await readFile(path.join(OUT, "plain/public/js/site-config.js"), "utf8"), /\nexport const SITE_MODEL = null;\n[^]*\nexport const OUTSIDE_MODEL = null;\n/);
});

test("with --site-model: the manifest's default router is the site's, paid for by it; the functions, their code and the agents they answer are in the build", async () => {
  const manifest = JSON.parse(await readFile(path.join(OUT, "trial/public/agent-manifest.json"), "utf8"));
  assert.deepEqual(manifest.llm_router, { base_url: "http://127.0.0.1:18080/api/model", mock: false, publisher_funded: true, byok_router: "https://api.otari.ai/api/v1" });
  assert.equal(manifest.deployment.mode, "static");
  assert.deepEqual(await files(path.join(OUT, "trial/functions")), ["api/model/chat/completions.js", "api/model/status.js", "api/outside-model/chat/completions.js", "api/outside-model/status.js", "api/visits.js"]);
  assert.deepEqual(await files(path.join(OUT, "trial/lib")), ["counts.js", "counts.sql", "site-model.js", "site-model.json"]);
  const { name, agents } = JSON.parse(await readFile(path.join(OUT, "trial/lib/site-model.json"), "utf8"));
  assert.equal(name, "Mendby");
  assert.deepEqual(agents, [
    "You are the assistant on the Mendby website.",
    "You pass requests from the Mendby page on to the contractors' sites and bring back the answers.",
    "You pass requests from the Mendby page on to the tenant's page and bring back the answers.",
    "You help the Mendby assistant read the city's housing code violations.",
    "You are the assistant on the Your Repair Company website.",
    "You are the assistant on the Sample Larkspur Repairs website.",
    "You are the assistant on the Sample Tamarack Repairs website.",
    "You are the assistant on the tenant's Door times page.",
    "You are the assistant on the Sample Thriftwell Repairs website.",
  ]);
  assert.match(await readFile(path.join(OUT, "trial/public/js/site-config.js"), "utf8"),
    /\nexport const SITE_MODEL = \{"label":"Qwen3.8 Flash","status":"http:\/\/127\.0\.0\.1:18080\/api\/model\/status"\};\n[^]*\nexport const OUTSIDE_MODEL = \{"status":"http:\/\/127\.0\.0\.1:18080\/api\/outside-model\/status","day":12,"minute":6\};\n/);
  // The site itself is the same set of files.
  assert.deepEqual(await files(path.join(OUT, "trial/public")), await files(path.join(OUT, "plain/public")));
});

test("with --site-model the about page says where the messages go on the trial model, and who pays", async () => {
  const about = await readFile(path.join(OUT, "trial/public/about.html"), "utf8");
  for (const said of [
    "<p>Before you connect anything, the assistant runs on a trial model that Mendby pays for: Qwen3.8 Flash, through OpenRouter, with a small daily allowance shared by all visitors. To use your own AI provider, sign in to Otari or OpenRouter, or paste a key of another provider with an OpenAI-compatible API. Mendby trains and hosts no AI model of its own.</p>",
    "<li>With your own AI provider connected, the assistant runs in your browser on that provider. Your key is kept in this browser and sent only to that provider, never to Mendby's server.</li>",
    "The provider handles all of it under its own terms.</li>",
    "<li>Until you connect a provider, the assistant uses Mendby's trial model. The same then goes through Mendby's server, which keeps no copy and no log of it, to OpenRouter, which passes it to a company that hosts the model (in our runs, Alibaba), under their terms.</li>",
  ]) assert.ok(about.includes(said), said.slice(0, 60));
  assert.doesNotMatch(about, /has no AI model of its own|%[A-Z_]+%/);
  // Nothing here is called free or a demo.
  assert.doesNotMatch(about, /\bfree\b|\bdemo\b/i);
});

test("a build without --site-model stops where an earlier one left the functions", async () => {
  await assert.rejects(buildSite({ out: path.join(OUT, "trial"), runtime }), /functions\/ from an earlier build with --site-model/);
  await assert.rejects(buildSite({ out: path.join(OUT, "bad"), siteModel: "http://mendby.example/api/model" }), /--site-model must be an https: address/);
  assert.equal(await stat(path.join(OUT, "bad")).then(() => true, () => false), false);
});

test("served locally like Pages: the nested function paths, the variables from its settings, the answer as a stream", async (t) => {
  const system = "You are the assistant on the Mendby website. You help small building owners.";
  // The provider has not finished until this test says so: an answer that waited for its end would
  // never come, and the request would give up.
  t.after(() => finish());
  const response = await fetch(`${served.origin}/api/model/chat/completions`, {
    signal: AbortSignal.timeout(10_000),
    method: "POST", headers: { "Content-Type": "application/json", Origin: served.origin },
    body: JSON.stringify({ model: "alibaba/qwen3.8-flash", messages: [{ role: "system", content: system }, { role: "user", content: "Hi" }], stream: true }),
  });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "text/event-stream");
  const reader = response.body.getReader();
  const first = new TextDecoder().decode((await reader.read()).value);
  assert.match(first, /"Hel"/, "the first part came before the provider finished");
  assert.doesNotMatch(first, /"lo"/);
  finish();
  let rest = "";
  for (let r = await reader.read(); !r.done; r = await reader.read()) rest += new TextDecoder().decode(r.value);
  assert.match(rest, /"lo"[\s\S]*\[DONE\]/);
  const sent = fakeCalls.find((c) => c.url === "/v1/chat/completions");
  assert.equal(sent.body.model, MODEL);
  assert.equal(sent.headers.authorization, `Bearer ${KEY}`);
  assert.equal(sent.headers.origin, undefined);

  const state = await fetch(`${served.origin}/api/model/status`);
  assert.deepEqual(await state.json(), { state: "on", model: "Qwen3.8 Flash" });
  const other = await fetch(`${served.origin}/api/model/chat/completions`, {
    method: "POST", headers: { "Content-Type": "application/json", Origin: "http://elsewhere.example" }, body: "{}",
  });
  assert.equal(other.status, 403);
  assert.equal(other.headers.get("x-site-model"), "refused");
  assert.equal(other.headers.get("access-control-allow-origin"), null);
});
});

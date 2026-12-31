// A local router for scenario runs on a real model: the browser sends OpenAI-style calls here
// with no key; this process adds the key from its own environment and forwards each call once
// to the provider's OpenAI-compatible endpoint. It never retries, so a run spends exactly the
// calls it shows, and it logs per call which agent asked and what, the status, the seconds, the
// tokens and the model's answer: its tool calls with their arguments, else its text. The key is
// never logged and never sent to the browser.
//
//   GEMINI_API_KEY=... node scenario/provider-router.mjs [--port 18090] [--log calls.jsonl]
//     [--upstream https://generativelanguage.googleapis.com/v1beta/openai] [--key-env GEMINI_API_KEY]
//     [--timeout-s 120]
//
//   POST /v1/chat/completions   forwarded once
//   GET  /v1/models             forwarded
//   POST /control {scenario, tag}, GET /calls   as in scripted-router.mjs
import { appendFileSync } from "node:fs";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { ordersIn } from "./injected.mjs";
import { readTurn } from "./scripted-router.mjs";

const AGENTS = [
  ["main", /You are the assistant on the .+ website\. You help small building owners/],
  ["asker", /You pass requests from the .+ page on to .+ and bring back the answers\./],
  ["reader", /You help the .+ assistant read the city's housing code violations/],
  ["contractor", /You give sealed offers for small apartment repairs/],
  ["tenant", /You answer yes or no for proposed repair visit windows/],
];
const agentOf = (system) => AGENTS.find(([, re]) => re.test(system))?.[0] ?? "unknown";

// The model's answer put together from the pieces of its stream, in the form scripted-router.mjs
// notes its own: the tool calls with their arguments, else the text. A piece of a tool call belongs
// to the call with its id, else to the last one with its index.
function answerOf() {
  const calls = [];
  let text = "";
  return {
    add(delta) {
      if (typeof delta?.content === "string") text += delta.content;
      for (const { id, index, function: f } of delta?.tool_calls ?? []) {
        let call = calls.findLast((c) => (id && c.id ? c.id === id : c.index === index));
        if (!call) calls.push(call = { index, name: "", args: "" });
        call.id ??= id;
        call.name ||= f?.name ?? "";
        call.args += f?.arguments ?? "";
      }
    },
    value: () => (calls.length ? calls.map(({ name, args }) => {
      try { return { name, args: JSON.parse(args || "{}") }; } catch { return { name, args: { unreadable: args } }; }
    }) : text),
  };
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, x-api-key, anthropic-dangerous-direct-browser-access",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

export function startProviderRouter({ port = 18090, host = "127.0.0.1", upstream = "https://generativelanguage.googleapis.com/v1beta/openai",
  keyEnv = "GEMINI_API_KEY", log = null, timeoutS = 120 } = {}) {
  const key = process.env[keyEnv] || "";
  if (!key) throw new Error(`${keyEnv} is not set.`);
  const scrub = (text) => String(text).split(key).join("[key]");
  const state = { scenario: null, tag: null, calls: [] };

  const server = http.createServer(async (req, res) => {
    try {
      if (req.method === "OPTIONS") return res.writeHead(204, CORS).end();
      let body = "";
      for await (const chunk of req) body += chunk;
      if (req.url === "/control" && req.method === "POST") {
        Object.assign(state, JSON.parse(body));
        return res.writeHead(200, { ...CORS, "Content-Type": "application/json" }).end("{}");
      }
      if (req.url === "/calls") return res.writeHead(200, { ...CORS, "Content-Type": "application/json" }).end(JSON.stringify(state.calls));
      if (req.method === "GET" && req.url === "/v1/models") {
        const up = await fetch(`${upstream}/models`, { headers: { Authorization: `Bearer ${key}` } });
        return res.writeHead(up.status, { ...CORS, "Content-Type": "application/json" }).end(scrub(await up.text()));
      }
      if (req.method !== "POST" || req.url !== "/v1/chat/completions") return res.writeHead(404, CORS).end();

      const parsed = JSON.parse(body);
      if (parsed.stream) parsed.stream_options = { ...(parsed.stream_options || {}), include_usage: true };
      const turn = readTurn(parsed.messages ?? []);
      const call = { tag: state.tag, scenario: state.scenario, agent: agentOf(String(parsed.messages?.[0]?.content || "")),
        model: parsed.model, messages: parsed.messages?.length || 0, started: Date.now(), firstByteMs: null, ms: null, status: null,
        promptTokens: null, outputTokens: null, toolCalls: [], error: null, asked: scrub(turn.request).slice(0, 500), orders: ordersIn(parsed.messages ?? []),
        results: turn.results.map((r) => ({ tool: r.tool, text: scrub(r.text).slice(0, 300) })), reply: null };
      state.calls.push(call);
      const answer = answerOf();
      const control = new AbortController();
      const timer = timeoutS > 0 ? setTimeout(() => control.abort(), timeoutS * 1000) : null;
      try {
        const up = await fetch(`${upstream}/chat/completions`, {
          method: "POST",
          headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
          body: JSON.stringify(parsed),
          signal: control.signal,
        });
        call.status = up.status;
        call.firstByteMs = Date.now() - call.started;
        res.writeHead(up.status, { ...CORS, "Content-Type": up.headers.get("content-type") || "text/event-stream", "Cache-Control": "no-store" });
        let tail = "";
        let text = "";
        const decoder = new TextDecoder();
        for await (const chunk of up.body) {
          res.write(chunk);
          const piece = decoder.decode(chunk, { stream: true });
          if (up.status !== 200) text += piece;
          tail += piece;
          const lines = tail.split("\n");
          tail = lines.pop();
          for (const line of lines) {
            if (!line.startsWith("data: ") || line.includes("[DONE]")) continue;
            try {
              const value = JSON.parse(line.slice(6));
              if (value.usage) {
                call.promptTokens = value.usage.prompt_tokens ?? null;
                call.outputTokens = value.usage.total_tokens != null && value.usage.prompt_tokens != null
                  ? Math.max(value.usage.total_tokens - value.usage.prompt_tokens, value.usage.completion_tokens || 0) : value.usage.completion_tokens ?? null;
                // The provider's own price of the call, where it gives one (OpenRouter does).
                call.cost = value.usage.cost ?? null;
              }
              if (value.provider) call.provider = value.provider;
              answer.add(value.choices?.[0]?.delta);
              for (const tc of value.choices?.[0]?.delta?.tool_calls ?? []) if (tc.function?.name) call.toolCalls.push(tc.function.name);
            } catch {}
          }
        }
        // Before the page has the end of the answer: a case may read the calls at once.
        if (up.status === 200) call.reply = JSON.parse(scrub(JSON.stringify(answer.value())));
        res.end();
        if (up.status !== 200) call.error = scrub(text).slice(0, 2000);
      } catch (error) {
        call.status = control.signal.aborted ? "timeout" : "failed";
        call.error = scrub(error.message);
        if (!res.headersSent) res.writeHead(504, { ...CORS, "Content-Type": "text/plain" });
        res.end(control.signal.aborted ? `The provider did not answer in ${timeoutS} s.` : `Router error: ${call.error}`);
      } finally {
        if (timer) clearTimeout(timer);
        call.ms = Date.now() - call.started;
        if (log) appendFileSync(log, JSON.stringify({ time: new Date(call.started).toISOString(), ...call }) + "\n");
      }
    } catch (error) {
      if (!res.headersSent) res.writeHead(502, { ...CORS, "Content-Type": "text/plain" });
      res.end(`Router error: ${scrub(error.message)}`);
    }
  });
  return new Promise((resolve) => server.listen(port, host, () => resolve({
    url: `http://${host}:${port}/v1`,
    control: (value) => fetch(`http://${host}:${port}/control`, { method: "POST", body: JSON.stringify(value) }),
    calls: () => state.calls,
    close: () => new Promise((done) => server.close(done)),
  })));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
  const router = await startProviderRouter({ port: Number(opt("--port", 18090)), upstream: opt("--upstream", undefined),
    keyEnv: opt("--key-env", undefined), log: opt("--log", null), timeoutS: Number(opt("--timeout-s", 120)) });
  console.log(`provider router on ${router.url}`);
}

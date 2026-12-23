// A router that fails the way AI providers do, for the scenario's provider cases: every chat
// call gets the same HTTP status with the body a provider sends with it (REFUSED in
// provider-texts.mjs: a wrong key, no money left, a model it does not know, a quota with no
// limit and no time in its text), a refusal the page may not read, an answer that breaks off, or
// no answer at all.
//
//   POST /control {mode: a key of REFUSED | "no-cors" | "key-echo" | "cut-call" | "cut-words" | "silent"}
//                               then POST /v1/chat/completions fails that way; "no-cors": a wrong
//                               key as OpenAI answers it, without a CORS header; "key-echo": a
//                               refusal that repeats the key it got; "cut-…": the connection is
//                               closed after the first piece of the answer
import http from "node:http";
import { BEGUN, OPENAI_BAD_KEY, REFUSED } from "./provider-texts.mjs";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, x-api-key, anthropic-dangerous-direct-browser-access",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

export function startFaultRouter({ port = 18092, host = "127.0.0.1" } = {}) {
  const state = { mode: "429", held: [] };
  const server = http.createServer(async (req, res) => {
    if (req.method === "OPTIONS") return res.writeHead(204, CORS).end();
    let body = "";
    for await (const chunk of req) body += chunk;
    if (req.url === "/control" && req.method === "POST") {
      state.mode = JSON.parse(body).mode;
      return res.writeHead(200, { ...CORS, "Content-Type": "application/json" }).end("{}");
    }
    if (req.method === "GET" && req.url === "/v1/models") {
      return res.writeHead(200, { ...CORS, "Content-Type": "application/json" }).end(JSON.stringify({ object: "list", data: [{ id: "faulty-1", object: "model" }] }));
    }
    if (req.method !== "POST" || req.url !== "/v1/chat/completions") return res.writeHead(404, CORS).end();
    if (state.mode === "silent") {
      state.held.push(res); // keep the connection open and send nothing
      return;
    }
    if (state.mode === "no-cors") return res.writeHead(401, { "Content-Type": "application/json" }).end(OPENAI_BAD_KEY);
    if (state.mode === "key-echo") {
      const message = `Unknown API key ${String(req.headers.authorization).replace("Bearer ", "")}, check it.`;
      return res.writeHead(401, { ...CORS, "Content-Type": "application/json" }).end(JSON.stringify({ error: { message } }));
    }
    if (state.mode.startsWith("cut-")) {
      res.writeHead(200, { ...CORS, "Content-Type": "text/event-stream" }).write(BEGUN[state.mode.slice(4)]);
      setTimeout(() => res.destroy(), 100);
      return;
    }
    res.writeHead(Number(state.mode.split("-")[0]), { ...CORS, "Content-Type": "application/json" }).end(REFUSED[state.mode]);
  });
  return new Promise((resolve) => server.listen(port, host, () => resolve({
    url: `http://${host}:${port}/v1`,
    model: "faulty-1",
    mode: (mode) => fetch(`http://${host}:${port}/control`, { method: "POST", body: JSON.stringify({ mode }) }),
    close: () => {
      for (const res of state.held.splice(0)) res.destroy();
      return new Promise((done) => server.close(done));
    },
  })));
}

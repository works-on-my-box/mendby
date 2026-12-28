// A local server for one built party site (or the main site) that behaves like Cloudflare Pages
// in what these sites use: static files from public/ with the headers listed in public/_headers,
// 404.html for a missing file, and /api/<path> answered by the same function files Pages runs,
// functions/api/<path>.js (onRequestPost, onRequestGet, ... or onRequest), with the answer passed
// on as it comes (a model's stream as a stream). The functions get the variables named by --env
// from this process's environment, as Pages gives a project's variables and secrets.
//
//   node parties/serve.mjs <built site folder> [--host 127.0.0.1] [--port 18081] [--env NAME,NAME]

import http from "node:http";
import { readFile, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".txt": "text/plain; charset=utf-8",
  ".hocon": "text/plain; charset=utf-8",
};
const NOT_SERVED = new Set(["/_headers", "/_redirects", "/_routes.json"]);

// env: the functions' variables, { NAME: value }.
export async function startSite(folder, { host = "127.0.0.1", port = 0, env = {} } = {}) {
  const root = path.resolve(folder);
  const publicDir = path.join(root, "public");
  const rules = parseHeaders(await readFile(path.join(publicDir, "_headers"), "utf8").catch(() => ""));
  const handlers = new Map();

  const server = http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://local");
      const fn = await functionFor(url.pathname, req.method);
      if (fn) return await answer(res, await fn(await contextFor(req, url)));
      await serveStatic(req, res, url.pathname);
    } catch (error) {
      console.error(error);
      if (res.headersSent) res.destroy();
      else res.writeHead(500, { "Content-Type": "text/plain; charset=utf-8" }).end("Server error");
    }
  });

  async function functionFor(pathname, method) {
    const match = /^\/api\/([a-z0-9-]+(?:\/[a-z0-9-]+)*)$/.exec(pathname);
    if (!match) return null;
    if (!handlers.has(match[1])) {
      const file = path.join(root, "functions", "api", ...match[1].split("/")) + ".js";
      handlers.set(match[1], await stat(file).then(() => import(pathToFileURL(file)), () => null));
    }
    const mod = handlers.get(match[1]);
    const verb = method.charAt(0) + method.slice(1).toLowerCase();
    return mod?.[`onRequest${verb}`] ?? mod?.onRequest ?? null;
  }

  async function contextFor(req, url) {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const headers = new Headers();
    for (const [name, value] of Object.entries(req.headers)) headers.set(name, Array.isArray(value) ? value.join(", ") : value);
    const body = req.method === "GET" || req.method === "HEAD" ? undefined : Buffer.concat(chunks);
    const request = new Request(new URL(url.pathname + url.search, origin), { method: req.method, headers, body });
    return { request, env: { ...env }, params: {}, data: {}, waitUntil() {}, next: () => new Response("Not found", { status: 404 }) };
  }

  async function serveStatic(req, res, pathname) {
    if (req.method !== "GET" && req.method !== "HEAD") return res.writeHead(405).end();
    let rel = decodeURIComponent(pathname);
    if (rel.endsWith("/")) rel += "index.html";
    const file = path.resolve(publicDir, `.${rel}`);
    const found = !NOT_SERVED.has(rel) && file.startsWith(publicDir + path.sep)
      && await stat(file).then((s) => s.isFile(), () => false);
    const status = found ? 200 : 404;
    const shown = found ? file : path.join(publicDir, "404.html");
    const body = await readFile(shown).catch(() => Buffer.from("Not found"));
    const headers = { "Content-Type": TYPES[path.extname(shown)] || "application/octet-stream" };
    if (found) for (const rule of rules) if (rule.pattern.test(rel)) Object.assign(headers, rule.headers);
    res.writeHead(status, headers).end(req.method === "HEAD" ? undefined : body);
  }

  await new Promise((resolve) => server.listen(port, host, resolve));
  const shownHost = host.includes(":") ? `[${host}]` : host;
  const origin = `http://${shownHost}:${server.address().port}`;
  // A browser opens connections ahead, and server.close() waits for one with no request on it for ever: what is still open after a second goes.
  const close = () => new Promise((resolve) => {
    const last = setTimeout(() => server.closeAllConnections(), 1000);
    server.close(() => { clearTimeout(last); resolve(); });
  });
  return { origin, close };
}

async function answer(res, response) {
  const headers = {};
  response.headers.forEach((value, name) => { headers[name] = value; });
  res.writeHead(response.status, headers);
  if (!response.body) return res.end();
  const reader = response.body.getReader();
  // A visitor who goes away stops the stream, as on Pages.
  res.on("close", () => reader.cancel().catch(() => {}));
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    res.write(value);
  }
  res.end();
}

// The _headers format of Pages: a path pattern on its own line, then indented "Name: value"
// lines. "*" matches anything, ":name" one path segment; "#" starts a comment.
function parseHeaders(text) {
  const rules = [];
  for (const line of text.split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) {
      const source = line.trim().replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*").replace(/:\w+/g, "[^/]+");
      rules.push({ pattern: new RegExp(`^${source}$`), headers: {} });
    } else if (rules.length) {
      const at = line.indexOf(":");
      rules.at(-1).headers[line.slice(0, at).trim()] = line.slice(at + 1).trim();
    }
  }
  return rules;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const option = (name, fallback) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : fallback;
  };
  const folder = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
  if (!folder) throw new Error("Usage: node parties/serve.mjs <built site folder> [--host H] [--port P] [--env NAME,NAME]");
  const names = option("--env", "").split(",").map((s) => s.trim()).filter(Boolean);
  const env = Object.fromEntries(names.filter((n) => process.env[n] !== undefined).map((n) => [n, process.env[n]]));
  const site = await startSite(folder, { host: option("--host", "127.0.0.1"), port: Number(option("--port", 18081)), env });
  console.log(`${path.basename(path.resolve(folder))} on ${site.origin}/`);
}

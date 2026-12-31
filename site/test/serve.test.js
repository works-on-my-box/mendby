// The built main site as Pages serves it (here through the local server, which reads the same
// _headers and 404.html): a missing path is a 404 with the site's page, and the headers are
// the ones serve_site.mjs of the agentic-web repository sends.
import assert from "node:assert/strict";
import { once } from "node:events";
import { readdir, readFile } from "node:fs/promises";
import { connect } from "node:net";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { startSite } from "../../parties/serve.mjs";
import { buildSite, pagePolicy } from "../build.mjs";

const out = fileURLToPath(new URL("../../dist/test-site-serve/", import.meta.url));
const runtime = fileURLToPath(new URL("../../runtime/", import.meta.url));
let site;
let built;

before(async () => {
  built = await buildSite({ out, runtime });
  site = await startSite(out, { port: 0 });
});
after(() => site?.close());

test("a missing path answers 404 with the site's own page, never the first screen", async () => {
  const index = await readFile(`${out}public/index.html`, "utf8");
  for (const pathname of ["/no-such-file.json", "/.well-known/accord-party.json", "/_headers", "/js/none.js"]) {
    const response = await fetch(site.origin + pathname);
    const text = await response.text();
    assert.equal(response.status, 404, pathname);
    assert.notEqual(text, index, pathname);
    assert.match(text, /<h1>Not found<\/h1>/, pathname);
    assert.ok(text.includes(`>${built.name}</a>`) && !text.includes("%NAME%"), pathname);
  }
});

// Pages follows a redirect also where the site has a file of that path. The local server follows none: that the redirect works is for the
// address online.
test("the address that other sites know this one by leads a person to the first screen, and no redirect touches a file of the site", async () => {
  const rules = (await readFile(`${out}public/_redirects`, "utf8")).split("\n").filter((line) => line && !line.startsWith("#")).map((line) => line.split(" "));
  assert.deepEqual(rules, [[`/${built.network}`, "/", "302"], [`/${built.network}/`, "/", "302"]]);
  const files = (await readdir(`${out}public`, { recursive: true })).map((file) => `/${file}`);
  for (const file of [`/${built.network}.network.json`, "/agent-manifest.json", "/bridge/action-bridge.html", "/bridge/bridge-actions.js", "/js/open-violations.js"]) assert.ok(files.includes(file), file);
  // A page is asked for without its ending, too, and a folder by its name.
  const paths = new Set(files.flatMap((file) => [file, `${file}/`, file.replace(/(?:\/index)?\.html$/, "")]));
  for (const [from] of rules) assert.ok(!paths.has(from) && !/[*:]/.test(from), from);
  // What a caller reads by this address: the manifest and the network's file next to it, as before.
  const net = await fetch(`${site.origin}/${built.network}.network.json`);
  assert.deepEqual([net.status, net.headers.get("access-control-allow-origin"), (await net.json()).tools.length > 0], [200, "*", true]);
  const manifest = await (await fetch(`${site.origin}/agent-manifest.json`)).json();
  assert.deepEqual([manifest.networks[0].name, manifest.networks[0].hocon, manifest.actions.bridge], [built.network, `./${built.network}.network.json`, "./bridge/action-bridge.html"]);
  assert.equal((await fetch(`${site.origin}/_redirects`)).status, 404);
});

test("the local server closes with a connection on it that a browser has opened ahead and sent nothing on", async () => {
  const one = await startSite(out, { port: 0 });
  const ahead = connect(Number(new URL(one.origin).port), "127.0.0.1").on("error", () => {});
  await once(ahead, "connect");
  assert.equal((await fetch(one.origin)).status, 200);
  const late = AbortSignal.timeout(5000);
  assert.equal(await Promise.race([one.close().then(() => "closed"), once(late, "abort").then(() => "still open")]), "closed");
});

test("headers: nothing is cached, the public agent files are open to other sites, the sandbox worker is locked down", async () => {
  const get = async (pathname) => {
    const response = await fetch(site.origin + pathname);
    assert.equal(response.status, 200, pathname);
    return response.headers;
  };
  for (const pathname of ["/agent-manifest.json", "/links.json", "/agent-mcp.json", `/${built.network}.network.json`,
    "/.well-known/nsdeploy.json", "/.well-known/nsdeploy-agent.json"]) {
    const headers = await get(pathname);
    assert.equal(headers.get("access-control-allow-origin"), "*", pathname);
    assert.equal(headers.get("cache-control"), "no-store", pathname);
  }
  for (const pathname of ["/", "/js/board.js", "/data/status-map.json"]) {
    const headers = await get(pathname);
    assert.equal(headers.get("access-control-allow-origin"), null, pathname);
    assert.equal(headers.get("cache-control"), "no-store", pathname);
    assert.equal(headers.get("x-frame-options"), null, pathname);
  }
  const worker = await get("/runtime/sandbox-worker.js");
  assert.equal(worker.get("content-security-policy"), "default-src 'none'; script-src blob:; connect-src 'none'; worker-src 'none'");
});

test("the site's own pages: scripts from its files only, Trusted Types, any https: provider, frames of its partners only, framed by no one", async () => {
  const policy = pagePolicy(built.partners);
  const peers = [...new Set(built.partners.map((p) => new URL(p.url).origin))];
  // Here the partners are on this computer: three by name, and the tenant's door on [::1], which a
  // policy cannot name, by its scheme.
  assert.deepEqual(peers, ["http://localhost:18081", "http://localhost:18084", "http://[::1]:18083", "http://localhost:18082"]);
  assert.equal(policy, "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; "
    + "connect-src 'self' https: http://localhost:* http://127.0.0.1:* http://localhost:18081 http://localhost:18084 http: http://localhost:18082; img-src 'self' data:; "
    + "frame-src 'self' http://localhost:18081 http://localhost:18084 http: http://localhost:18082; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; "
    + "require-trusted-types-for 'script'; trusted-types agentify-website site-page");
  for (const pathname of ["/", "/index.html", "/about.html", "/verify/", "/verify/index.html"]) {
    const response = await fetch(site.origin + pathname);
    assert.equal(response.status, 200, pathname);
    assert.equal(response.headers.get("content-security-policy"), policy, pathname);
    assert.equal(response.headers.get("cache-control"), "no-store", pathname);
    // No inline script: each page runs its own script file.
    assert.doesNotMatch(await response.text(), /<script(?![^>]*\bsrc=)[^>]*>/, pathname);
  }
  // Other sites frame the bridge and read the agent files: no page policy there.
  for (const pathname of ["/bridge/action-bridge.html", "/agent-manifest.json", "/js/board.js"]) {
    assert.equal((await fetch(site.origin + pathname)).headers.get("content-security-policy"), null, pathname);
  }
  // Published, with the partners on their https: sites: they are named, and no http: is left
  // but a model server on the visitor's own computer.
  const live = pagePolicy([{ url: "https://larkspur.example/larkspur_repairs" }, { url: "https://door.example/door_times" }]);
  assert.match(live, /; connect-src 'self' https: http:\/\/localhost:\* http:\/\/127\.0\.0\.1:\* https:\/\/larkspur\.example https:\/\/door\.example; /);
  assert.match(live, /; frame-src 'self' https:\/\/larkspur\.example https:\/\/door\.example; /);
  assert.doesNotMatch(live, /\bhttp: /);
  // The Pages paths of the same pages carry the same policy.
  const headers = await readFile(`${out}public/_headers`, "utf8");
  for (const pathname of ["/", "/index.html", "/about", "/about.html", "/verify/", "/verify/index.html"]) {
    assert.ok(headers.includes(`\n${pathname}\n  Content-Security-Policy: ${policy}\n`), pathname);
  }
  assert.doesNotMatch(headers, /%[A-Z_]+%/);
});

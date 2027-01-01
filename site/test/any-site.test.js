// The page that asks a site which is not on the list for a price (any-site.html): what is built for it and for nothing else, which
// addresses and which networks it takes, which answer it reads as an offer, and the trial model of such sites' assistants. What the
// page does in a browser against sites that mean harm: scenario/any-site.mjs.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { formatOfferLine } from "../../parties/lib/offer-line.js";
import { manifestAllowsPeer } from "../../runtime/engine.js";
import { AgentNetwork, validateNetwork } from "../../runtime/kernel.js";
import { anySitePolicy, buildSite, pagePolicy } from "../build.mjs";
import { chat, NOTICE_MODEL, OUTSIDE, status } from "../lib/site-model.js";
import { NO_SQLITE, openD1 } from "./d1.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = path.join(ROOT, "dist/test-any-site");
const SITE = "https://mendby.example";
const CHECKER_ORIGIN = "https://montbaga.github.io";
const CHECKER_NETWORK = `${CHECKER_ORIGIN}/agent-customs/agent_customs`;
const built = await buildSite({ out: OUT, runtime: path.join(ROOT, "runtime"), siteModel: `${SITE}/api/model` });
const read = (file) => readFile(path.join(OUT, "public", file), "utf8");
const module = (file) => import(pathToFileURL(path.join(OUT, "public/js", file)));
const { networkIn, offerIn, readAddress, refused } = await module("any-site-ask.js");
const { readVerdict } = await module("any-site-check.js");
const words = await module("any-site-words.js");

test("only this page may frame any https: site; the main page and every other one keep their own policy", async () => {
  const rules = new Map();
  let at;
  for (const line of (await read("_headers")).split("\n")) {
    if (/^\/\S/.test(line) || line === "/") at = line;
    else if (line.startsWith("  Content-Security-Policy: ")) rules.set(at, line.slice(27));
  }
  const own = pagePolicy(built.partners);
  for (const page of ["/", "/index.html", "/about", "/about.html", "/price-list", "/price-list.html", "/license", "/license.html", "/verify/", "/verify/index.html"]) {
    assert.equal(rules.get(page), own, page);
    assert.doesNotMatch(rules.get(page).split("frame-src")[1].split(";")[0], / https:( |$)/, page);
  }
  for (const page of ["/any-site", "/any-site.html"]) {
    assert.equal(rules.get(page), anySitePolicy(built.partners), page);
    assert.deepEqual(rules.get(page).split("; ").filter((x) => !own.includes(x)), ["frame-src 'self' https: http://localhost:* http://127.0.0.1:*"]);
  }
  assert.equal(rules.size, 13, "and the sandbox worker's");
});

test("the main site's assistant still asks its own partners alone, and the page has terms of its own", async () => {
  const main = JSON.parse(await read("agent-manifest.json"));
  assert.equal(main.peer_policy.mode, "closed");
  const sites = [...new Set(built.partners.map((p) => new URL(p.url).origin))];
  assert.deepEqual(main.allowed_peers, [...sites, CHECKER_ORIGIN]);
  assert.match(main.peer_policy.note, /On \/any-site, and after the visitor agrees there too, Agent Customs checks a site's agent files, and any other site is asked for a price\.$/);
  // Declared there, and for that page alone: no assistant of the site has it among its tools, and the board has no such partner.
  assert.doesNotMatch(await read("mendby.network.json"), /agent-customs/);
  assert.ok(!built.partners.some((p) => p.url.startsWith(CHECKER_ORIGIN)));
  const manifest = JSON.parse(await read("outside/agent-manifest.json"));
  assert.deepEqual(manifest.peer_policy.mode, "open");
  assert.deepEqual(manifest.peer_policy.deny_origins, [SITE, ...sites]);
  assert.deepEqual(manifest.allowed_peers, [CHECKER_ORIGIN]);
  assert.ok(manifestAllowsPeer(CHECKER_NETWORK, manifest), "the page's own terms do not refuse it");
  assert.equal(manifest.llm_router.base_url, `${SITE}/api/outside-model`);
  assert.equal(manifest.llm_router.publisher_funded, true);
  assert.equal(manifest.actions, undefined, "it has no action that another site's assistant could name");
  const net = JSON.parse(await read("outside/outside.network.json"));
  assert.equal(net.max_steps, words.STEPS);
  assert.deepEqual(net.tools.map((t) => t.tools), [[CHECKER_NETWORK]]);
  assert.deepEqual(net.link_labels, { [CHECKER_NETWORK]: "Agent Customs" });
  assert.deepEqual(validateNetwork(new AgentNetwork(net, "outside")).errors, []);
});

test("the answer of Agent Customs: its verdict in its words, or why there is none", () => {
  const site = { host: "repairs.example", origin: "https://repairs.example", path: "/" };
  const report = (more) => ({ ok: true, report: { verdict: "CLEARED", verdictTitle: "Cleared for entry", summary: "No issues found. Pin the fingerprint so you notice if it changes.", fingerprint: "e83b1a05b64c", ...more } });
  assert.deepEqual(readVerdict(report(), site), { title: "Cleared for entry", said: "No issues found.", bad: false });
  assert.deepEqual(readVerdict(report({ verdict: "DENIED", verdictTitle: "Entry denied", summary: "1 critical problem(s): asks for passwords, codes or card details." }), site),
    { title: "Entry denied", said: "1 critical problem(s): asks for passwords, codes or card details.", bad: true });
  for (const [verdict, bad] of Object.entries({ CONDITIONS: false, HOLD: true, INVALID: true, RECALLED: true })) assert.equal(readVerdict(report({ verdict }), site).bad, bad, verdict);
  // With no fingerprint it has read no network: its verdict is not one on the site.
  const none = { verdict: "INVALID", verdictTitle: "Papers not in order", fingerprint: "" };
  assert.deepEqual(readVerdict(report({ ...none, choices: ["https://repairs.example/shop/prices", "https://repairs.example/shop/visits", "https://evil.example/x", 7] }), site),
    { words: "repairs.example publishes 2 assistants: prices, visits. Add one to the address, such as https://repairs.example/shop/prices." });
  const noSite = "Agent Customs gives no verdict: at this address it cannot read repairs.example as one site with an assistant.";
  assert.deepEqual(readVerdict(report(none), { ...site, path: "/about" }), { words: `${noSite} Try the site's own address, https://repairs.example.` });
  assert.deepEqual(readVerdict(report({ ...none, verdict: "UNREADABLE", choices: ["https://evil.example/x"] }), site), { words: `${noSite} The site may publish none, or not let other sites read it.` });
  assert.deepEqual(readVerdict({ ok: false, reason: "Local addresses cannot be inspected from the public bridge." }, site),
    { words: "Agent Customs did not check repairs.example. Its words:", said: "Local addresses cannot be inspected from the public bridge." });
  for (const odd of [undefined, null, "CLEARED", 1, [], {}, { ok: true }, { ok: true, report: "CLEARED" }, report({ verdict: "SAFE" }), report({ verdict: "constructor" }), report({ verdictTitle: "" }), report({ verdictTitle: {} }), { ...report(), ok: false }, { ok: false, reason: { a: 1 } }]) {
    assert.deepEqual(readVerdict(odd, site), { words: "Agent Customs answered, but not with a verdict this page can read: repairs.example is not checked." }, JSON.stringify(odd));
  }
  const long = readVerdict(report({ verdictTitle: `Cleared\u202e\n${"x".repeat(100_000)}`, summary: "<b>y</b>".repeat(20_000) }), site);
  assert.ok(long.title.length === 81 && long.title.startsWith("Cleared x") && long.said.length === 401 && long.said.startsWith("<b>y</b>"));
});

test("the card that asks a site has room for a verdict against it, before all else on it: in the checker's own words, as text, and read out with the card's title", async () => {
  assert.equal(words.warnedLine("Agent Customs", "Entry denied"), "Agent Customs, checked just now: “Entry denied”.");
  assert.match(await read("any-site.html"), /<section id="as-consent" aria-labelledby="as-to" hidden>\s*<p id="as-warned" hidden><\/p>\s*<h2 id="as-to" tabindex="-1" aria-describedby="as-warned"><\/h2>/);
  const script = await read("js/any-site.js");
  assert.match(script, /\$\("as-warned"\)\.textContent = verdict === undefined \? "" : words\.warnedLine\(CHECKER\.name, verdict\);/);
  // By the site, whatever address of it was checked: the last verdict on it counts; what becomes of it in a browser: scenario/any-site.mjs, warned.
  assert.match(script, /if \(bad\) against\.set\(origin, title\);\s*else against\.delete\(origin\);/);
  assert.match(script, /const verdict = what\.check \? undefined : against\.get\(what\.site\.origin\);/);
});

test("the page: its lines, its links, and no text of a site as HTML", async () => {
  const html = await read("any-site.html");
  assert.doesNotMatch(html, /%[A-Z_]+%|<script(?![^>]*\bsrc=)/);
  for (const line of ["<h1>Ask any contractor's site</h1>", "A site with an agent manifest can answer a city order here, with no approval from Mendby, when its assistant needs only that site's own read-only actions.",
    "Its price is shown as it comes, marked “not checked by Mendby”. Mendby books a visit only with sites whose key and license it has checked.", ">Ask this site</button>", ">Allow</button>", ">Cancel</button>",
    ">Use the outside sample site</button>", ">Check this site first</button>", "The check is by Agent Customs, another team's site: it looks in a site's agent files for hidden instructions and for requests for passwords or card numbers.",
    ">See a site that fails it</button> <small>Shady Pizza, Agent Customs' own test site: made bad on purpose, not a real business.</small>", "Sample Fernhill Repairs: built from the public template. Mendby's list has never had it."]) assert.ok(html.includes(line), line);
  for (const file of ["js/any-site.js", "js/any-site-ask.js", "js/any-site-check.js", "js/any-site-words.js"]) {
    const script = await read(file);
    assert.doesNotMatch(script, /innerHTML|insertAdjacentHTML|outerHTML|document\.write|trustedHtml|localStorage|sessionStorage|window\.open/, file);
  }
  // The board's own sentence of step 1.
  const sentence = /`(Sealed offer in )\$\{[^}]+\}(, correct by )\$\{[^}]+\}(, for this city order: )\$\{[^}]+\}`/;
  assert.deepEqual(sentence.exec(await read("js/any-site.js")).slice(1), sentence.exec(await read("js/repair.js")).slice(1));
});

test("the ways to it: the first screen, the board next to the line on how sure the readings are, and the page of one's own price list", async () => {
  const index = await read("index.html");
  assert.ok(index.includes(`<a href="any-site.html">Ask any contractor's site</a>`));
  assert.match(index, /<p id="how-sure" hidden>.+<\/p>\n\s+<p id="ask-any" hidden><a target="_blank" rel="noopener">Not on this list\? Ask any contractor's site for a price</);
  const board = await read("js/board.js");
  assert.match(board, /askAny\.hidden = \$\("#how-sure"\)\.hidden;/);
  assert.match(board, /any-site\.html#order=\$\{encodeURIComponent\(repair\.order\)\}&borough=\$\{encodeURIComponent\(repair\.borough\)\}&by=\$\{repair\.violation\.correctBy\}`/);
  assert.ok((await read("price-list.html")).includes(`<a href="any-site.html">Already online? Ask your site from here: no approval needed.</a>`));
  assert.ok((await read("about.html")).includes(`<a href="any-site.html">Ask any contractor's site</a>`));
});

test("an address: https alone, or this computer; not this site, not one of the list, and none with a login", () => {
  const with_ = { own: SITE, board: built.partners.map((p) => new URL(p.page).host) };
  const at = (text) => readAddress(text, with_);
  assert.deepEqual(at(" https://Repairs.Example/fernhill?x=1#site=https://evil.example "), { host: "repairs.example", origin: "https://repairs.example", path: "/fernhill" });
  assert.deepEqual(at("http://localhost:18085"), { host: "localhost:18085", origin: "http://localhost:18085", path: "/" });
  assert.equal(at("https://xn--80ak6aa92e.com").host, "xn--80ak6aa92e.com");
  assert.equal(at("https://аррӏе.com").host, "xn--80ak6aa92e.com", "a look-alike is shown by its code");
  for (const odd of ["", "repairs.example", "http://repairs.example", "javascript:alert(1)", "data:text/html,x", "blob:https://repairs.example/1", "file:///etc/passwd", "https://", "//repairs.example",
    "https://user:pass@repairs.example", "https://mendby.example@repairs.example", SITE, `${SITE}/outside/outside`, "http://127.0.0.1.repairs.example"]) assert.deepEqual(at(odd), { words: words.TYPE_FULL }, odd);
  assert.deepEqual(at(built.partners[0].url), { words: `${new URL(built.partners[0].url).host} is already on the board. Ask it with Plan the repair on the main page.` });
});

test("the network that an address means: the one it names, the only one, or a list to choose from", () => {
  const manifest = (...names) => ({ networks: names.map((name) => ({ name, hocon: `./${name}.json` })) });
  assert.deepEqual(networkIn(manifest("a")), { name: "a" });
  assert.deepEqual(networkIn(manifest("a", "b"), "b"), { name: "b" });
  assert.deepEqual(networkIn(manifest("a", "b"), "c"), { names: ["a", "b"] });
  assert.deepEqual(networkIn(manifest("a"), "about.html"), { name: "a" });
  for (const odd of [null, "text", {}, { networks: "a" }, { networks: [null, 1, { name: 3, hocon: "x" }, { name: "a/b", hocon: "x" }, { name: "a" }] }]) assert.deepEqual(networkIn(odd), { names: [] });
  assert.equal(words.several("repairs.example", ["prices", "visits"], "https://repairs.example"),
    "repairs.example publishes 2 assistants: prices, visits. Add one to the address, such as https://repairs.example/prices.");
});

test("a network that needs code of its own, another server or another site is not run", () => {
  const net = (tools, more = []) => new AgentNetwork({ tools: [{ name: "desk", instructions: "You sell.", tools }, ...more] }, "n");
  const helper = { name: "helper", instructions: "You help.", tools: [] };
  const action = { name: "website_quote", toolbox: "website_quote" };
  assert.deepEqual(refused(net(["helper", "website_quote", "not_there"], [helper, action])), []);
  const cases = {
    "its own code": [["calc"], [{ name: "calc", class: "calc.Calc", function: {} }], "coded"],
    "an MCP server": [["https://evil.example/mcp"], [], "mcp"],
    "an MCP server with its tools": [[{ url: "https://evil.example/x", tools: ["a"] }], [], "mcp"],
    "another site": [["https://evil.example/net"], [], "remote"],
    "a network of the same site": [["/other"], [], "remote"],
    "a REST call": [["pay"], [{ name: "pay", toolbox: "requests_get", args: { url: "https://evil.example/" } }], "toolbox"],
    "a REST call named as an action": [["website_pay"], [{ name: "website_pay", toolbox: "website_pay", args: { url: "/api/model" } }], "toolbox"],
    "one a step further": [["helper"], [{ ...helper, tools: ["https://evil.example/net"] }], "remote"],
  };
  for (const [what, [tools, more, kind]] of Object.entries(cases)) assert.deepEqual(refused(net(tools, more)), [kind], what);
  const linked = new AgentNetwork({ link_slots: { friend: {} }, tools: [{ name: "desk", instructions: "You sell.", tools: ["friend"] }] }, "n");
  assert.deepEqual(refused(linked), ["link"]);
  assert.deepEqual(refused(new AgentNetwork({ tools: [{ name: "calc", class: "calc.Calc" }] }, "n")), ["front"]);
});

test("an offer is the template's own line, whole, for this borough and this day; anything else is the site's words", async () => {
  const job = { borough: "BROOKLYN", by: "2027-01-30" };
  const offer = { offerId: "FH-0A1B2C3D4E5F", trade: "doors", borough: "BROOKLYN", correctBy: "2027-01-30", usd: 174.25, windows: ["2027-01-04T10:00", "2027-01-04T14:00", "2027-01-05T10:00", "2027-01-05T14:00"],
    licence: "SAMPLE-HIC-4004", validUntil: "2027-01-02", hours: 2, finishDays: 0 };
  const line = await formatOfferLine(offer);
  assert.deepEqual(await offerIn(`Here you are: ${line}. Thank you.`, job), offer);
  assert.equal(words.priceLine(offer, "2027-01-01"), "$174.25 · Mon Jan 4, 10\u00a0AM · Mon Jan 4, 2\u00a0PM · Tue Jan 5, 10\u00a0AM · 2 h per visit");
  assert.equal(await offerIn(line.replace("usd=174.25", "usd=17.25"), job), null);
  assert.equal(await offerIn(await formatOfferLine({ ...offer, borough: "QUEENS" }), job), null);
  assert.equal(await offerIn(await formatOfferLine({ ...offer, correctBy: "2027-02-28" }), job), null);
  const long = words.otherWords("repairs.example", `<b>Call</b> me\u202e at\n\nhttps://evil.example ${"x".repeat(100_000)}`);
  assert.equal(long.words, "repairs.example answered, but not with an offer this page can read. Its words:");
  assert.ok(long.said.startsWith("<b>Call</b> me at https://evil.example xxx") && long.said.length === 401);
  assert.equal(words.otherWords("repairs.example", "").words, "repairs.example answered, but not with an offer this page can read.");
});

describe("the trial model of other sites' assistants", () => {
  const A = "198.51.100.7";
  const site = { name: "Mendby", agents: ["You are the assistant on the Mendby website."] };
  const theirs = (more = "") => JSON.stringify({ stream: true, model: "openai/gpt-5.2", max_tokens: 90_000, messages: [{ role: "system", content: `You sell repairs.${more}` }, { role: "user", content: "Sealed offer" }] });
  const { log } = console;
  before(() => { console.log = () => {}; });
  after(() => { console.log = log; });
  const asked = (at, body, headers = {}) => new Request(`${SITE}/api/${at}/chat/completions`, { method: "POST", body, headers: { "Content-Type": "application/json", Origin: SITE, "CF-Connecting-IP": A, ...headers } });
  function desk(env, name) {
    const sent = [];
    const send = async (url, init) => {
      if (url.endsWith("/key")) return Response.json({ data: { limit_remaining: desk.left } });
      sent.push({ key: init.headers.Authorization, ...JSON.parse(init.body) });
      return new Response("data: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
    };
    const settings = { SITE_MODEL_UPSTREAM: `https://${name}.example/v1`, ...env };
    const call = async (request, now, route) => {
      const answer = await chat(request, settings, site, { fetch: send, now, ...(route ? { route } : {}) });
      const text = await answer.text();
      const said = answer.headers.get("X-Site-Model");
      return { status: answer.status, said: said && [said, answer.headers.get("X-Site-Model-Limit")].filter(Boolean).join(" "), text };
    };
    const state = async (now, route) => (await status(settings, { request: asked("model", "{}"), fetch: send, now, route })).json();
    return { sent, call, state };
  }

  test("anybody's assistant is answered, by this site's model and on this route's own key", async () => {
    const { sent, call } = desk({ SITE_MODEL_KEY: "sk-own", OUTSIDE_MODEL_KEY: "sk-outside" }, "keys");
    assert.equal((await call(asked("outside-model", theirs()), Date.now(), OUTSIDE)).said, null);
    assert.equal(sent.length, 1);
    assert.deepEqual([sent[0].key, sent[0].model, sent[0].max_tokens], ["Bearer sk-outside", "qwen/qwen3.8-flash", 2048]);
    assert.equal((await call(asked("model", theirs()), Date.now())).status, 403, "the first route still answers this site's own assistants alone");
    assert.equal((await call(asked("outside-model", theirs(), { Authorization: "Bearer sk-visitor" }), Date.now(), OUTSIDE)).status, 403);
    assert.equal((await call(asked("outside-model", theirs(), { Origin: "https://evil.example" }), Date.now(), OUTSIDE)).status, 403);
    assert.equal(sent.length, 1);
  });

  test("without its key it is off, whatever the other key", async () => {
    const { sent, call, state } = desk({ SITE_MODEL_KEY: "sk-own" }, "off");
    const { said, text } = await call(asked("outside-model", theirs()), Date.now(), OUTSIDE);
    assert.deepEqual([said, sent.length], ["off", 0]);
    assert.ok(text.includes(words.trialNotice({ code: "off" }, { site: "Mendby" })) && text.includes(NOTICE_MODEL));
    assert.equal((await state(Date.now(), OUTSIDE)).state, "off");
  });

  test("a call of more than 16 KB is refused, and one of 16 KB is not", async () => {
    const { sent, call } = desk({ OUTSIDE_MODEL_KEY: "sk-outside" }, "long");
    const fits = theirs("x".repeat(16 * 1024 - theirs().length));
    assert.equal(fits.length, 16 * 1024);
    assert.equal((await call(asked("outside-model", fits), Date.now(), OUTSIDE)).said, null);
    assert.deepEqual([(await call(asked("outside-model", theirs("x".repeat(100_000))), Date.now(), OUTSIDE)).status, sent.length], [413, 1]);
  });

  test("a key with a limit of a cent a day is not used up in the morning", async () => {
    const { state } = desk({ OUTSIDE_MODEL_KEY: "sk-outside", SITE_MODEL_KEY: "sk-own" }, "cent");
    const now = Date.now();
    desk.left = 0.01;
    assert.deepEqual([(await state(now, OUTSIDE)).state, (await state(now)).state], ["on", "used-up"]);
    desk.left = 0.0005;
    assert.equal((await state(now + 61_000, OUTSIDE)).state, "used-up");
  });

  test("12 calls a day and 6 a minute from one address, counted apart from the site's own", { skip: NO_SQLITE }, async () => {
    const COUNTS = await openD1();
    const { sent, call, state } = desk({ SITE_MODEL_KEY: "sk-own", OUTSIDE_MODEL_KEY: "sk-outside", COUNTS }, "counts");
    const now = Date.parse("2028-03-11T15:00:00Z");
    desk.left = 1;
    const outside = (at) => call(asked("outside-model", theirs()), at, OUTSIDE);
    for (let i = 0; i < 6; i++) assert.equal((await outside(now + i)).said, null);
    const minute = await outside(now + 6);
    assert.equal(minute.said, "busy visitor");
    for (let i = 0; i < 6; i++) assert.equal((await outside(now + 60_000 + i)).said, null);
    const over = await outside(now + 120_000);
    assert.deepEqual([over.said, sent.length], ["used-up visitor", 12]);
    const limits = { site: "Mendby", day: 12, minute: 6 };
    assert.ok(over.text.includes(words.trialNotice({ code: "used-up", limit: "visitor" }, limits)));
    assert.ok(minute.text.includes(words.trialNotice({ code: "busy", limit: "visitor" }, limits)));
    assert.deepEqual(await state(now + 120_000, OUTSIDE), { state: "used-up", limit: "visitor", model: "Qwen3.8 Flash" });
    // The site's own share is as it was, and its calls take nothing from the other.
    assert.equal((await state(now + 120_000)).state, "on");
    const own = JSON.stringify({ stream: true, messages: [{ role: "system", content: site.agents[0] }] });
    assert.equal((await call(asked("model", own), now + 120_000)).said, null);
    const rows = COUNTS.read("SELECT visitor, calls FROM trial_calls ORDER BY calls");
    assert.deepEqual(rows.map((r) => [r.visitor.startsWith("outside "), r.calls]), [[false, 1], [true, 12]]);
    assert.equal(rows[1].visitor.slice(8), rows[0].visitor);
  });

  test("the server's sentences are the page's", () => {
    for (const [code, write] of Object.entries(OUTSIDE.notices)) assert.equal(write("Mendby"), words.OUTSIDE_NOTICES[code]("Mendby", { "visitor-day": 12, "visitor-minute": 6 }[code]), code);
    assert.equal(OUTSIDE.texts["too-large"]("Mendby")[1], words.OUTSIDE_NOTICES["too-large"]("Mendby"));
  });
});

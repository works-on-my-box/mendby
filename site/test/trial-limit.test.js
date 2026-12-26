// The trial model's limit for one visitor (lib/counts.js, asked by lib/site-model.js): so many calls a
// day and a minute from one internet address, counted without keeping the address, and a counter that
// fails never closes the model.
import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { chat, notice, status } from "../lib/site-model.js";
import { NO_SQLITE, openD1 } from "./d1.js";

const SITE = "https://mendby.example";
const KEY = "sk-test-0123456789abcdef";
const site = { name: "Mendby", agents: ["You are the assistant on the Mendby website."] };
const body = JSON.stringify({ stream: true, messages: [{ role: "system", content: site.agents[0] }, { role: "user", content: "Step 1" }] });
const A = "198.51.100.7";
const B = "203.0.113.20";
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
// Each test has a day of its own: the function keeps the day's random number while it runs.
let days = 0;
const newDay = () => Date.parse("2027-01-11T15:00:00Z") + DAY * 10 * days++;

const asked = (address, headers = {}) => new Request(`${SITE}/api/model/chat/completions`, {
  method: "POST", body, headers: { "Content-Type": "application/json", Origin: SITE, ...(address ? { "CF-Connecting-IP": address } : {}), ...headers },
});

// The function on a database, with a provider that counts what reaches it.
async function trial(d1) {
  const env = { SITE_MODEL_KEY: KEY, SITE_MODEL_UPSTREAM: `https://provider-${days}.example/v1`, ...(d1 ? { COUNTS: d1 } : {}) };
  const it = { d1, reached: 0 };
  lines.length = 0;
  const send = async (url) => {
    if (url.endsWith("/key")) return Response.json({ data: { limit_remaining: 0.1 } });
    it.reached += 1;
    return new Response("data: [DONE]\n\n", { headers: { "Content-Type": "text/event-stream" } });
  };
  // What a call came to: "answered", or the state and whose limit it is.
  it.call = async (address, now, headers) => {
    const response = await chat(asked(address, headers), env, site, { fetch: send, now });
    it.text = await response.text();
    it.response = response;
    const code = response.headers.get("X-Site-Model");
    return code ? [code, response.headers.get("X-Site-Model-Limit")].join(" ").trim() : "answered";
  };
  it.calls = async (n, address, now, every = 0) => {
    const got = {};
    for (let i = 0; i < n; i++) {
      const said = await it.call(address, now + i * every);
      got[said] = (got[said] ?? 0) + 1;
    }
    return got;
  };
  it.status = async (address, now) => (await status(env, { request: asked(address), fetch: send, now })).json();
  return it;
}
// What the function wrote to its console since the last trial() began.
const lines = [];
const { log } = console;
before(() => { console.log = (line) => lines.push(line); });
after(() => { console.log = log; });
const sentence = (text) => JSON.parse(text.split("\n\n")[0].slice(6)).choices[0].delta.content;

describe("the trial model's limit for one visitor", { skip: NO_SQLITE }, () => {
  test("150 calls a day from one address, then the visitor's own limit is said, and another address goes on", async () => {
    const t = await trial(await openD1());
    const now = newDay();
    assert.deepEqual(await t.calls(150, A, now, 2000), { answered: 150 });
    assert.equal(await t.call(A, now + 301_000), "used-up visitor");
    assert.equal(sentence(t.text), "Mendby's trial model answers up to 150 calls a day from one internet address, and yours has reached that. "
      + "It comes back at 7 PM New York time. To go on now, connect your own AI provider with the buttons above this chat: your key goes straight to your provider, never to Mendby. "
      + "You can also open the example run on this page.");
    assert.equal(t.response.status, 200);
    assert.equal(t.response.headers.get("Cache-Control"), "no-store");
    assert.equal(await t.call(B, now + 301_000), "answered");
    assert.equal(t.reached, 151);
    assert.match(await notice("Mendby", "visitor-day", Date.parse("2027-03-20T12:00:00Z")).text(), /It comes back at 8 PM New York time\./, "in daylight saving time");
    // The refused call wrote nothing.
    assert.deepEqual(t.d1.read("SELECT calls FROM trial_calls ORDER BY calls"), [{ calls: 1 }, { calls: 150 }]);
  });

  test("60 calls a minute from one address, then a minute's wait is said, and the next minute goes on", async () => {
    const t = await trial(await openD1());
    const now = newDay();
    assert.deepEqual(await t.calls(60, A, now, 100), { answered: 60 });
    assert.equal(await t.call(A, now + 30_000), "busy visitor");
    assert.equal(sentence(t.text), "Mendby's trial model answers up to 60 calls a minute from one internet address, and yours has reached that. "
      + "Try again in a minute, or connect your own AI provider with the buttons above this chat: your key goes straight to your provider, never to Mendby. You can also open the example run on this page.");
    assert.equal(await t.call(B, now + 30_000), "answered");
    assert.equal(await t.call(A, now + MINUTE), "answered");
  });

  test("a new day starts from nothing, and nothing of the day before stays", async () => {
    const t = await trial(await openD1());
    const now = newDay();
    const midnight = Math.ceil(now / DAY) * DAY;
    assert.deepEqual(await t.calls(150, A, now, 2000), { answered: 150 });
    assert.equal(await t.call(A, midnight - 1), "used-up visitor");
    const [before] = t.d1.read("SELECT visitor FROM trial_calls");
    assert.equal(await t.call(A, midnight), "answered");
    const rows = t.d1.read("SELECT day, visitor, calls FROM trial_calls");
    assert.equal(rows.length, 1);
    assert.equal(rows[0].calls, 1);
    assert.equal(rows[0].day, new Date(midnight).toISOString().slice(0, 10));
    assert.notEqual(rows[0].visitor, before.visitor, "the same address has another code on another day");
    assert.deepEqual(t.d1.read("SELECT day FROM salts"), [{ day: rows[0].day }]);
  });

  test("the address is not in the database, nor a code that the address gives by itself", async () => {
    const t = await trial(await openD1());
    await t.call(A, newDay());
    const all = JSON.stringify([t.d1.read("SELECT * FROM trial_calls"), t.d1.read("SELECT * FROM salts"), t.d1.read("SELECT * FROM visits")]);
    assert.ok(!all.includes(A) && !all.includes(KEY));
    const [{ visitor }] = t.d1.read("SELECT visitor FROM trial_calls");
    const [{ salt }] = t.d1.read("SELECT salt FROM salts");
    assert.match(visitor, /^[0-9a-f]{64}$/);
    assert.match(salt, /^[0-9a-f]{64}$/);
    for (const text of [A, salt + A, `${salt} ${A}`]) {
      const plain = Buffer.from(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text))).toString("hex");
      assert.notEqual(visitor, plain, "the database alone does not give the address back");
    }
    assert.deepEqual(lines, []);
  });

  test("five full runs of ten calls one after another, twice over, and three people at one office address: no limit", async () => {
    const t = await trial(await openD1());
    const now = newDay();
    // At once, without a pause: closer together than any person's runs.
    for (let run = 0; run < 5; run++) assert.deepEqual(await t.calls(10, A, now + run), { answered: 10 }, `run ${run + 1}`);
    assert.deepEqual(await t.calls(50, A, now + 60 * MINUTE, 3000), { answered: 50 }, "back in an hour");
    assert.deepEqual(await t.calls(50, A, now + 120 * MINUTE, 3000), { answered: 50 }, "a third one there");
  });

  test("calls at the same moment are each counted: no more than the limit get through", async () => {
    const t = await trial(await openD1());
    const now = newDay();
    const said = await Promise.all(Array.from({ length: 100 }, () => t.call(A, now)));
    assert.equal(said.filter((s) => s === "answered").length, 60);
    assert.equal(t.reached, 60);
    assert.deepEqual(t.d1.read("SELECT calls, in_minute FROM trial_calls"), [{ calls: 60, in_minute: 60 }]);
    assert.equal(t.d1.read("SELECT count(*) AS n FROM salts")[0].n, 1);
  });

  test("an address written into another header is not the visitor's: the count stays one", async () => {
    const t = await trial(await openD1());
    const now = newDay();
    for (let i = 0; i < 60; i++) {
      const forged = `192.0.2.${i}`;
      assert.equal(await t.call(A, now, { "X-Forwarded-For": forged, "X-Real-IP": forged, "True-Client-IP": forged, Forwarded: `for=${forged}`, "CF-Connecting-IPv6": `2001:db8::${i}` }), "answered");
    }
    assert.equal(await t.call(A, now, { "X-Forwarded-For": "192.0.2.200" }), "busy visitor");
    assert.equal(t.d1.read("SELECT count(*) AS n FROM trial_calls")[0].n, 1);
  });

  test("one IPv6 connection has many addresses and one count: they are told apart by the first 64 bits", async () => {
    const t = await trial(await openD1());
    const now = newDay();
    for (const address of ["2001:db8:1:2::1", "2001:db8:1:2:aaaa:bbbb:cccc:dddd", "2001:0DB8:0001:0002::9"]) assert.equal(await t.call(address, now), "answered");
    assert.deepEqual(t.d1.read("SELECT calls FROM trial_calls"), [{ calls: 3 }]);
    for (const address of ["2001:db8:1:3::1", "2001:db8::1", "2001:db8:0:0:1::1"]) await t.call(address, now);
    assert.deepEqual(t.d1.read("SELECT calls FROM trial_calls ORDER BY calls"), [{ calls: 1 }, { calls: 2 }, { calls: 3 }]);
  });

  test("a counter that fails, has no tables or does not answer, no database, no address: the model answers all the same", async () => {
    const failing = await openD1();
    failing.trouble = () => { throw new Error("D1_ERROR: the daily limit is reached"); };
    const t = await trial(failing);
    const now = newDay();
    assert.deepEqual(await t.calls(200, A, now), { answered: 200 });
    assert.equal(lines[0], "counts: D1_ERROR: the daily limit is reached");
    assert.deepEqual(await t.status(A, now), { state: "on", model: "Qwen3.8 Flash" });

    const hanging = await openD1();
    hanging.trouble = () => new Promise(() => {});
    const h = await trial(hanging);
    const start = performance.now();
    assert.equal(await h.call(A, now), "answered");
    const waited = performance.now() - start;
    assert.ok(waited > 1000 && waited < 3000, `${Math.round(waited)} ms`);
    assert.deepEqual(lines, ["counts: no answer in 1500 ms"]);

    const bare = await trial(await openD1({ tables: false }));
    assert.deepEqual(await bare.calls(200, A, now), { answered: 200 });
    assert.match(lines[0], /^counts: no such table: /);

    assert.deepEqual(await (await trial(null)).calls(200, A, now), { answered: 200 });
    assert.deepEqual(await (await trial(await openD1())).calls(200, null, now), { answered: 200 });
  });

  test("a call the function refuses anyway is not counted", async () => {
    const t = await trial(await openD1());
    assert.equal(await t.call(A, newDay(), { Origin: "https://elsewhere.example" }), "refused");
    assert.equal(t.d1.asked, 0);
  });

  test("the state of the trial model, for a visitor who has reached the day's limit: used up, and whose limit", async () => {
    const t = await trial(await openD1());
    const now = newDay();
    assert.deepEqual(await t.status(A, now), { state: "on", model: "Qwen3.8 Flash" });
    await t.calls(150, A, now, 2000);
    assert.deepEqual(await t.status(A, now + 301_000), { state: "used-up", limit: "visitor", model: "Qwen3.8 Flash" });
    assert.deepEqual(await t.status(B, now + 301_000), { state: "on", model: "Qwen3.8 Flash" });
    assert.equal(t.d1.read("SELECT count(*) AS n FROM trial_calls")[0].n, 1, "asking for the state counts nothing");
  });
});

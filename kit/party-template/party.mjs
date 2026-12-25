// A party to an Accord deal in one file, with no dependencies. Next to it:
//   accord-party.json   the open profile, served at /.well-known/accord-party.json to any site
//   private-terms.json  the private terms: price and calendar; never served
//
//   node party.mjs [--port 18201] [--host 127.0.0.1]        (Node 20 or later)
//
//   GET  /.well-known/accord-party.json         the profile
//   POST /api/terms  { "asOf": "YYYY-MM-DD" }   this party's terms for a deal on that day: one
//        offer with the price and the next free slots, in the Accord party format
//
// The same request gives the same answer, so asking again never gets a better price. One answer
// carries only the slots the offer names. The day comes from the caller (asOf), so that the
// guide's example is the same on any day: a caller that asks for many days can collect the
// calendar, and a real party would take the day from its own clock. handle() is a plain Fetch API
// handler: on Cloudflare Workers or Deno a file next to this one exports it (kit/README.md).

import profile from "./accord-party.json" with { type: "json" };
import terms from "./private-terms.json" with { type: "json" };

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const OPEN = { "Access-Control-Allow-Origin": "*" };

export async function handle(request) {
  const { pathname } = new URL(request.url);
  if (pathname === "/.well-known/accord-party.json" && request.method === "GET") return json(profile);
  if (pathname === "/api/terms" && request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: { ...OPEN, "Access-Control-Allow-Methods": "POST", "Access-Control-Allow-Headers": "Content-Type" } });
  }
  if (pathname === "/api/terms" && request.method === "POST") {
    const text = await request.text();
    if (text.length > 4096) return json({ error: "The request is too large." }, 413);
    let input;
    try { input = JSON.parse(text || "{}"); } catch { return json({ error: "The body is not JSON." }, 400); }
    // Today in UTC when the caller gives no day; a real party would use its own time zone.
    const asOf = input.asOf ?? new Date().toISOString().slice(0, 10);
    if (!isDate(asOf)) return json({ error: "asOf must be a date, YYYY-MM-DD." }, 400);
    const windows = freeSlots(asOf);
    if (!windows.length) return json({ error: `No free slot in the next ${terms.horizonDays} days.` }, 409);
    return json({ id: profile.id, role: profile.role, ...(profile.sample ? { sample: true } : {}), terms: [{ kind: "offer", id: `${profile.id}-${asOf}`, usd: terms.usd, windows }] });
  }
  return json({ error: "Not found." }, 404);
}

// The first free slots after the lead days: working hours by weekday, less closed days.
function freeSlots(asOf) {
  const slots = [];
  for (let d = terms.leadDays; d <= terms.horizonDays && slots.length < terms.show; d += 1) {
    const day = new Date(Date.parse(`${asOf}T00:00:00Z`) + d * 86_400_000).toISOString().slice(0, 10);
    if (terms.closed.includes(day)) continue;
    for (const time of terms.slots[DAY_NAMES[new Date(`${day}T00:00:00Z`).getUTCDay()]] ?? []) {
      if (slots.length < terms.show) slots.push(`${day}T${time}`);
    }
  }
  return slots;
}

function isDate(s) {
  return typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s) && new Date(`${s}T00:00:00Z`).toISOString().startsWith(s);
}

function json(value, status = 200) {
  return new Response(`${JSON.stringify(value, null, 2)}\n`, {
    status, headers: { ...OPEN, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

// Node: serve handle() over HTTP.
export async function serve({ host = "127.0.0.1", port = 18201 } = {}) {
  const http = await import("node:http");
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = ["GET", "HEAD"].includes(req.method) ? undefined : Buffer.concat(chunks);
    const response = await handle(new Request(new URL(req.url, "http://localhost"), { method: req.method, headers: req.headers, body }));
    res.writeHead(response.status, Object.fromEntries(response.headers)).end(Buffer.from(await response.arrayBuffer()));
  });
  await new Promise((resolve) => server.listen(port, host, resolve));
  return { origin: `http://${host}:${server.address().port}`, close: () => new Promise((resolve) => server.close(resolve)) };
}

const main = globalThis.process?.argv?.[1];
if (main && (await import("node:url")).pathToFileURL(main).href === import.meta.url) {
  const option = (name, fallback) => {
    const i = process.argv.indexOf(name);
    return i > 0 ? process.argv[i + 1] : fallback;
  };
  const { origin } = await serve({ host: option("--host", "127.0.0.1"), port: Number(option("--port", 18201)) });
  console.log(`${profile.name} on ${origin}/ (profile: ${origin}/.well-known/accord-party.json, terms: POST ${origin}/api/terms)`);
}

// What the site counts, in a small D1 database: the functions' binding COUNTS, whose tables are in counts.sql.
// - How often one visitor calls the trial model (site-model.js), so that one visitor does not use up the
//   allowance of the day.
// - How many times a day the site was opened and used (VISITS below), with nothing about who.
//
// The visitor's address is not stored. A visitor is a code: a hash of the address, of a random number that
// changes every day, and of the function's secret, so that the database alone does not give the address
// back. The first question of a new day deletes the codes and the random numbers of the days before.
//
// The counter never closes the model: with no database, with one that fails or answers late, and for a
// request with no address, the model answers and the call is not counted.

// A full run is 8 to 10 calls. A day has room for five runs in a row by three people behind one
// address, which is about half of what the smallest daily limit of the site's key pays for.
export const DAY_CALLS = 150;
// Five full runs within one minute, and some more: closer together than people press.
export const MINUTE_CALLS = 60;
// The calls of assistants of sites that are not on the list (OUTSIDE in site-model.js) are counted apart, in rows of their own: neither
// share takes from the other. One request to such a site is one to three calls.
export const OUTSIDE_LIMITS = { prefix: "outside ", day: 12, minute: 6 };
const OWN_LIMITS = { prefix: "", day: DAY_CALLS, minute: MINUTE_CALLS };
const WAIT_MS = 1500;

// The main page opened, Plan the repair pressed, a visit booked, the receipt check opened: told by the
// pages' own script (public/js/visits.js). Each number stops at VISITS_A_DAY, so that nobody writes the
// day's free writes of the database full.
const VISITS = ["opened", "planned", "booked", "checked"];
const VISITS_A_DAY = 5000;
const COUNT_VISIT = `INSERT INTO visits (day, what, times) VALUES (?, ?, 1)
  ON CONFLICT (day, what) DO UPDATE SET times = times + 1 WHERE times < ?`;

// Adds a call and gives a row back; at a limit it writes nothing and gives none. One statement, so that
// calls at the same moment are each counted.
const COUNT_CALL = `INSERT INTO trial_calls (day, visitor, calls, minute, in_minute) VALUES (?, ?, 1, ?, 1)
  ON CONFLICT (day, visitor) DO UPDATE SET calls = calls + 1, minute = excluded.minute,
    in_minute = CASE WHEN minute = excluded.minute THEN in_minute + 1 ELSE 1 END
  WHERE calls < ? AND (minute <> excluded.minute OR in_minute < ?)
  RETURNING calls`;

// Counts one call of the trial model: null when it may go on, or the visitor's limit it is over.
export const overLimit = (request, env, now, limits = OWN_LIMITS) => ask(env, async (db) => {
  const day = dayOf(now);
  const code = await visitorCode(request, env, db, day);
  if (!code) return null;
  const visitor = limits.prefix + code;
  const counted = await db.prepare(COUNT_CALL).bind(day, visitor, Math.floor(now / 60_000), limits.day, limits.minute).first();
  if (counted) return null;
  return await callsOf(db, day, visitor) >= limits.day ? "visitor-day" : "visitor-minute";
});

// Whether the visitor has reached the limit of the day. Counts nothing.
export const dayUsedUp = (request, env, now, limits = OWN_LIMITS) => ask(env, async (db) => {
  const day = dayOf(now);
  const code = await visitorCode(request, env, db, day);
  return Boolean(code) && await callsOf(db, day, limits.prefix + code) >= limits.day;
});

// POST /api/visits?what=opened: one more of the day's number.
export async function visit(request, env, { now = Date.now() } = {}) {
  const what = new URL(request.url).searchParams.get("what");
  const status = !ownPage(request) ? 403 : !VISITS.includes(what) ? 400 : 204;
  if (status === 204) await ask(env, (db) => db.prepare(COUNT_VISIT).bind(dayOf(now), what, VISITS_A_DAY).run());
  return new Response(null, { status, headers: { "Cache-Control": "no-store" } });
}

// Whether a request comes from this site's own page: a fetch from another page carries its own Origin, and
// the answer has no CORS header, so another page could not read it anyway.
export function ownPage(request) {
  const origin = request.headers.get("Origin");
  return origin ? origin === new URL(request.url).origin : request.headers.get("Sec-Fetch-Site") === "same-origin";
}

const dayOf = (now) => new Date(now).toISOString().slice(0, 10);
const hex = (bytes) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const callsOf = async (db, day, visitor) => (await db.prepare("SELECT calls FROM trial_calls WHERE day = ? AND visitor = ?").bind(day, visitor).first())?.calls ?? 0;

// What work(database) gives, or null without a database, when it fails and when it takes longer than WAIT_MS.
async function ask(env, work) {
  if (!env?.COUNTS) return null;
  let timer;
  const late = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`no answer in ${WAIT_MS} ms`)), WAIT_MS); });
  try {
    return await Promise.race([work(env.COUNTS), late]);
  } catch (error) {
    console.log(`counts: ${error.message}`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

// Cloudflare writes CF-Connecting-IP itself, whatever the visitor's browser sends; the other headers
// with an address come as the visitor wrote them, and are not read.
async function visitorCode(request, env, db, day) {
  const address = request.headers.get("CF-Connecting-IP");
  if (!address) return null;
  const text = `${await saltOf(db, day)} ${env.SITE_MODEL_KEY ?? ""} ${connectionOf(address)}`;
  return hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}

// One IPv6 connection has 2^64 addresses or more and changes them: it is known by the first 64 bits.
function connectionOf(address) {
  if (!address.includes(":")) return address;
  const [start, end] = address.split("::").map((part) => part.split(":").filter(Boolean));
  const groups = end ? [...start, ...Array(8 - start.length - end.length).fill("0"), ...end] : start;
  return groups.slice(0, 4).map((group) => parseInt(group, 16).toString(16)).join(":");
}

// The day's random number, made by the first question of the day and then the same for all.
let salt = { day: "", value: "" };
async function saltOf(db, day) {
  if (salt.day !== day) {
    const results = await db.batch([
      db.prepare("DELETE FROM trial_calls WHERE day < ?").bind(day),
      db.prepare("DELETE FROM salts WHERE day < ?").bind(day),
      db.prepare("INSERT INTO salts (day, salt) VALUES (?, ?) ON CONFLICT DO NOTHING").bind(day, hex(crypto.getRandomValues(new Uint8Array(32)))),
      db.prepare("SELECT salt FROM salts WHERE day = ?").bind(day),
    ]);
    salt = { day, value: results[3].results[0].salt };
  }
  return salt.value;
}

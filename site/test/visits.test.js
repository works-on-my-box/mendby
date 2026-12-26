// The site's own count of visits: four numbers a day with nothing about who (functions/api/visits.js,
// lib/counts.js), told by a script on the main page and on the receipt check page (public/js/visits.js),
// only in a build with the functions.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { before, describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { buildSite } from "../build.mjs";
import { NO_SQLITE, openD1 } from "./d1.js";

const SITE = "https://mendby.example";
const OUT = fileURLToPath(new URL("../../dist/test-site-visits/", import.meta.url));
const NOW = Date.parse("2027-01-12T15:00:00Z");
const told = (what, headers = { Origin: SITE }, method = "POST") => new Request(`${SITE}/api/visits?what=${what}`, { method, headers: { "CF-Connecting-IP": "198.51.100.7", ...headers } });

describe("the function", { skip: NO_SQLITE }, () => {
  let visit;
  before(async () => { ({ visit } = await import("../lib/counts.js")); });
  const rows = (d1) => d1.read("SELECT day, what, times FROM visits ORDER BY day, what");

  test("adds one to the day's number, by the day of UTC, and stores nothing else", async () => {
    const COUNTS = await openD1();
    for (const what of ["opened", "opened", "planned", "booked", "checked", "opened"]) {
      const response = await visit(told(what), { COUNTS }, { now: NOW });
      assert.equal(response.status, 204);
      assert.equal(response.headers.get("Set-Cookie"), null);
    }
    await visit(told("opened"), { COUNTS }, { now: Date.parse("2027-01-13T00:00:00Z") });
    assert.deepEqual(rows(COUNTS), [{ day: "2027-01-12", what: "booked", times: 1 }, { day: "2027-01-12", what: "checked", times: 1 },
      { day: "2027-01-12", what: "opened", times: 3 }, { day: "2027-01-12", what: "planned", times: 1 }, { day: "2027-01-13", what: "opened", times: 1 }]);
    assert.deepEqual([COUNTS.read("SELECT * FROM trial_calls"), COUNTS.read("SELECT * FROM salts")], [[], []]);
  });

  test("only the site's own page, and only the four", async () => {
    const COUNTS = await openD1();
    for (const [request, status] of [[told("opened", { Origin: "https://elsewhere.example" }), 403], [told("opened", {}), 403], [told("Larkspur"), 400], [told(""), 400]]) {
      assert.equal((await visit(request, { COUNTS }, { now: NOW })).status, status);
    }
    assert.equal(COUNTS.asked, 0);
  });

  test("a number stops at 5000 a day, so that nobody writes the database full", async () => {
    const COUNTS = await openD1();
    COUNTS.read("INSERT INTO visits VALUES ('2027-01-12', 'opened', 4999)");
    for (let i = 0; i < 3; i++) await visit(told("opened"), { COUNTS }, { now: NOW });
    assert.deepEqual(rows(COUNTS), [{ day: "2027-01-12", what: "opened", times: 5000 }]);
  });

  test("a new day of the trial model keeps the numbers of visits", async () => {
    const { overLimit } = await import("../lib/counts.js");
    const COUNTS = await openD1();
    await visit(told("opened"), { COUNTS }, { now: NOW });
    await overLimit(told("opened"), { COUNTS }, Date.parse("2027-02-20T15:00:00Z"));
    assert.equal(rows(COUNTS).length, 1);
  });

  test("with no database, or with one that fails, the page gets the same answer", async (t) => {
    t.mock.method(console, "log", () => {});
    assert.equal((await visit(told("opened"), {}, { now: NOW })).status, 204);
    const COUNTS = await openD1({ tables: false });
    assert.equal((await visit(told("opened"), { COUNTS }, { now: NOW })).status, 204);
  });
});

// The page's script in a page of its own: what it tells the server.
let loads = 0;
async function page({ pathname = "/", webdriver = false, storage = new Map() } = {}) {
  const sent = [];
  const board = { dataset: {} };
  const document = Object.assign(new EventTarget(), { querySelector: (s) => (s === "#board" ? board : null) });
  const given = {
    document, location: { pathname }, navigator: { webdriver },
    sessionStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, v) },
    fetch: async (url, init) => { sent.push([new URL(url).href.replace(/^.*(?=\/api\/)/, ""), init.method]); throw new TypeError("offline"); },
  };
  const own = Object.fromEntries(Object.keys(given).map((k) => [k, Object.getOwnPropertyDescriptor(globalThis, k)]));
  for (const [k, value] of Object.entries(given)) Object.defineProperty(globalThis, k, { value, configurable: true, writable: true });
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5));
  await import(`../public/js/visits.js?${loads++}`);
  await settle();
  return {
    board,
    // A press as the browser reports it: by a person, or by a script of the page (isTrusted false).
    press: (matches, isTrusted = true) => {
      const event = new Event("click");
      Object.defineProperty(event, "target", { value: { closest: (s) => (s === matches ? {} : null) } });
      Object.defineProperty(event, "isTrusted", { value: isTrusted });
      document.dispatchEvent(event);
    },
    booked: async (reference) => {
      document.dispatchEvent(new Event("visit-booked"));
      board.dataset.booked = reference; // the board writes it after it has told of it
      await settle();
    },
    end: () => {
      for (const [k, descriptor] of Object.entries(own)) descriptor ? Object.defineProperty(globalThis, k, descriptor) : delete globalThis[k];
      return sent.map(([url, method]) => `${method} ${url}`);
    },
  };
}

test("the main page tells that it was opened, that a person pressed Plan the repair, and one visit booked", async () => {
  const storage = new Map();
  const p = await page({ storage });
  p.press("button[data-plan]");
  p.press("button[data-plan]", false);
  p.press("button[data-example]");
  await p.booked("LKB-0A1B2C");
  await p.booked("LKB-0A1B2C");
  await p.booked(""); // a lower limit took the booking off the board
  assert.deepEqual(p.end(), ["POST /api/visits?what=opened", "POST /api/visits?what=planned", "POST /api/visits?what=booked"]);
  // Loaded again, with the same booking back on the board.
  const again = await page({ storage });
  await again.booked("LKB-0A1B2C");
  assert.deepEqual(again.end(), ["POST /api/visits?what=opened"]);
});

test("the receipt check page tells only that it was opened", async () => {
  assert.deepEqual((await page({ pathname: "/verify/" })).end(), ["POST /api/visits?what=checked"]);
});

test("a browser that a program drives is not counted", async () => {
  const p = await page({ webdriver: true });
  p.press("button[data-plan]");
  assert.deepEqual(p.end(), []);
});

test("the build puts the script on the two pages only together with the function; the about page says what is counted", async () => {
  await buildSite({ out: path.join(OUT, "trial"), siteModel: `${SITE}/api/model` });
  await buildSite({ out: path.join(OUT, "plain") });
  const read = (...file) => readFile(path.join(OUT, ...file), "utf8");
  assert.match(await read("trial/public/index.html"), /<script type="module" src="js\/visits\.js"><\/script>\n<\/body>/);
  assert.match(await read("trial/public/verify/index.html"), /<script type="module" src="\.\.\/js\/visits\.js"><\/script>\n<\/body>/);
  assert.match(await read("trial/functions/api/visits.js"), /onRequestPost/);
  for (const file of ["trial/public/about.html", "plain/public/index.html", "plain/public/verify/index.html"]) assert.doesNotMatch(await read(file), /visits\.js/, file);
  const counted = "<li>The server also counts, with nothing about who, how many times a day the main page is opened, Plan the repair is pressed, a visit is booked and the receipt check is opened.</li>";
  assert.ok((await read("trial/public/about.html")).includes(counted));
  assert.ok(!(await read("plain/public/about.html")).includes("also counts"));
  for (const build of ["trial", "plain"]) assert.match(await read(build, "public/about.html"), /<li>No accounts, no cookies, no analytics service\. /);
});

// The cases kept-…: the page loaded again in the middle of the path, by a new connection to an AI provider or
// by hand, and what the board has then (site/public/js/kept-board.js). What the tab keeps is also changed by
// hand here, to see that nothing of it comes onto the board unless the partners' signatures still fit it.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { newKey, publicKey, signStatement } from "../parties/lib/sign.js";
import { oneByOne } from "./by-hand.mjs";
import { pressPlan } from "./press-plan.mjs";
import { withSum } from "./scripted-router.mjs";

const ITEM = "mendby.board/2";
const BOOKED = "mendby.booked/1";
const BACK = "The page was loaded again. The board is as you left it: each site's signed answer was checked again.";
const GONE = "The page was loaded again, and the answers on the board could not be checked again. Run the steps again.";
const CHECKING = "The page was loaded again. Checking the answers that were on the board.";
const REFERENCE = /^LKB-[0-9A-F]{6}$/;
const HASH = /^[0-9a-f]{64}$/;

// The board as the visitor sees it, and the list next to it.
const look = (page) => page.evaluate(() => {
  const text = (selector, root = document) => root.querySelector(selector)?.textContent ?? "";
  const board = document.querySelector("#board");
  const limit = document.querySelector("#owner-limit");
  return { key: document.body.dataset.key, shown: !board.hidden, message: text("#board-message"), next: board.dataset.next ?? "", receipt: board.dataset.receipt ?? "", booked: board.dataset.booked ?? "",
    address: text("#board-violation .bv-address"), city: text("#board-violation .bv-city, #board-violation .bv-text"), owner: text("#owner-status"),
    // The line about the trial model is of the connection, not of the visit.
    result: window.boardSays().replace(/This run used .+? in your browser\. ?/, ""), limit: limit.value, locked: limit.readOnly, count: document.querySelector("#board-calls").hidden ? "" : text("#board-calls"),
    steps: [...board.querySelectorAll("[data-step]")].map((b) => !b.disabled),
    rows: Object.fromEntries([...board.querySelectorAll("[data-party]")].map((row) => [row.dataset.party, [".party-status", ".party-offer"].map((part) => text(part, row)).join(": ")])),
    notes: [...board.querySelectorAll(".party-note")].map((note) => note.textContent).join(""),
    check: document.querySelector("#board .check-receipt")?.href ?? "", inList: text("[data-violation][data-selected] .v-action").trim(), focus: document.activeElement.id };
});
const kept = (page) => page.evaluate((item) => sessionStorage.getItem(item), ITEM);
// The rows, the visit, its receipt and its booking, for comparing two looks at the board.
const deal = ({ address, city, limit, next, receipt, booked, rows, result, check }) => JSON.stringify({ address, city, limit, next, receipt, booked, rows, result, check });
// The page says the year of a day that is not of this one: a board of December 31 is the same on January 1, with the year said.
const yearless = (text) => text.replace(/(?<=\b[A-Z][a-z]{2} \d{1,2}), \d{4}\b/g, "");
const same = (a, b) => Boolean(a && b) && yearless(deal(a)) === yearless(deal(b));
// A board as it is right after Plan the repair.
// A row's status and price: the rest of a sheet is longer where the board has no scene, as with one contractor still to be asked.
const priced = (row) => /^[^:]+: (?:\$\d+)?/.exec(row)?.[0];
// A board on which nobody has been asked says what to do first, and nothing else.
const START = "Three sides have to agree. Type your limit, then ask the contractors.";
const clean = (s) => s.shown && s.limit === "" && !s.locked && s.next === "1" && s.receipt === "" && s.booked === "" && s.result === START && s.steps.join() === "true,false,false"
  && s.notes === "" && Object.values(s.rows).every((row) => row === "Waiting: ") && s.inList === "Plan the repair";

// A booked visit whose answers could not be checked again: it stays booked in the list, its board says so and shows nothing of
// it, and there is no step to press and no limit to give, which would lead to a second booking.
const UNCHECKED = /^Visit booked · (LKB-[0-9A-F]{6})\. Its answers could not be checked again just now: load the page again to see the board\.$/;
const unopened = (s) => {
  const [, reference] = UNCHECKED.exec(s.message) ?? [];
  return Boolean(reference) && s.shown && s.limit === "" && s.locked && s.receipt === "" && s.booked === "" && s.result === "" && s.steps.join() === "false,false,false"
    && s.owner === `Visit booked · ${reference}` && s.notes === "" && Object.values(s.rows).every((row) => row === ": ") && s.inList === `Visit booked (sample) · ${reference} · Open`;
};

const press = (page, step) => page.click(`[data-step="${step}"]`);
const answer = async (page, id, d = "allow") => {
  await oneByOne(page);
  await page.click(`.consent[data-asks="${id}"] [data-d="${d}"]`, { timeout: 20_000 });
};
const status = (page, id, text) => page.waitForFunction(([row, words]) => document.querySelector(`[data-party="${row}"] .party-status`).textContent === words, [id, text], { timeout: 20_000 });
// A step is over once what it brought is on the board.
async function ended(page) {
  const until = Date.now() + 30_000;
  while (Date.now() < until && await page.evaluate(async () => (await import("/js/board.js")).Board.liveBusy)) await page.waitForTimeout(50);
}
const settings = (page) => page.evaluate(() => { for (const el of document.querySelectorAll("#settings-panel, #settings-panel details")) el.open = true; });

// h: what run.mjs has: the addresses, the building and violation, its play and its changes of the sites.
export function keptCases(h) {
  const { MAIN, ORIGINS, MODEL, router, target, wholeBuilding } = h;

  // The page loaded again, by act: what the board has once the assistant is there and what the tab keeps has been
  // checked, the partners' files read meanwhile and the model calls made.
  async function loaded(page, act = () => page.reload()) {
    const asked = [];
    const note = (q) => asked.push(q.url());
    page.on("request", note);
    await page.evaluate(() => { window.before = true; });
    await act();
    await page.waitForFunction(() => {
      const board = document.querySelector("#board");
      return !window.before && document.body?.dataset.key && board && !board.hidden && (board.dataset.booked || [...board.querySelectorAll("[data-step]")].some((b) => !b.disabled) || /^Visit booked · /.test(document.querySelector("#board-message").textContent));
    }, null, { timeout: 40_000 });
    await page.waitForTimeout(150);
    page.off("request", note);
    const at = (url) => Object.keys(ORIGINS).find((id) => url.startsWith(`${ORIGINS[id]}/`));
    return { ...await look(page), calls: asked.filter((url) => /\/chat\/completions$/.test(url)).length,
      partners: asked.filter(at).map((url) => `${at(url)}${new URL(url).pathname}`).sort() };
  }
  // Loading the page again calls no model and asks the partners that had answered for their key files, once each.
  const onlyKeys = (s, ids) => s.calls === 0 && s.partners.join() === [...ids].sort().map((id) => `${id}/.well-known/accord-party.json`).join();
  const ALL = Object.keys(ORIGINS);
  const CONTRACTORS = ALL.filter((id) => id !== "tenant-door");
  const OTHERS = CONTRACTORS.filter((id) => id !== "larkspur");

  // ---- the ways to a new connection ----

  // The visitor's own provider. With a real model behind the trial model (--site-model-upstream) it is played below, and
  // its answers and Otari's are that model's; else they are the scripted model's.
  const own = h.upstream ? { address: "https://own-provider.example/v1", model: h.trialModel } : { address: router.url, model: MODEL };
  const saveAndStart = async (page) => {
    await settings(page);
    await page.fill("#ns-key", "a-key-of-the-visitor");
    await page.fill("#ns-model", own.model);
    await page.fill("#ns-router", own.address);
    await page.click("#ns-apply");
  };
  // Otari's sign-in page, its token and its models are played here.
  const playProviders = (context) => context.route(/^https:\/\/(api\.otari\.ai|own-provider\.example)\//, async (route) => {
    const q = route.request();
    const url = new URL(q.url());
    // Only Otari lets a page send the name of a conversation.
    const headers = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": `authorization, content-type${url.host === "api.otari.ai" ? ", otari-conversation-id" : ""}`, "Access-Control-Allow-Methods": "GET, POST" };
    const json = (body) => route.fulfill({ status: 200, contentType: "application/json", headers, body: JSON.stringify(body) });
    if (q.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    if (url.pathname.endsWith("/authorize")) {
      const back = new URL(url.searchParams.get("redirect_uri"));
      for (const [name, value] of Object.entries({ code: "c", state: url.searchParams.get("state"), iss: "https://api.otari.ai" })) back.searchParams.set(name, value);
      return route.fulfill({ status: 200, contentType: "text/html", body: `<!doctype html><title>Otari</title><script>location.replace(${JSON.stringify(back.href)})</script>` });
    }
    if (url.pathname.endsWith("/token")) return json({ access_token: "otk_test-signed-in", token_type: "Bearer" });
    if (url.pathname.endsWith("/models")) return json({ data: [{ id: "alibaba/qwen3.8-flash" }, { id: own.model }] });
    if (url.pathname.endsWith("/chat/completions")) {
      const response = await route.fetch({ url: `${h.upstream ?? router.url}/chat/completions`, ...(h.upstream ? { postData: JSON.stringify({ ...JSON.parse(q.postData()), model: h.trialModel }) } : {}) });
      return route.fulfill({ response, headers: { ...response.headers(), ...headers } });
    }
    return route.fulfill({ status: 404, headers });
  });
  const signIn = async (page) => {
    await settings(page);
    await page.click("#ns-connect-otari");
  };
  const deleteSetup = async (page) => {
    await settings(page);
    await page.click("#ns-delete-profile");
  };

  const connection = () => {
    const seen = {};
    const change = (name, act) => async (page) => {
      seen[`before ${name}`] = await look(page);
      seen[name] = await loaded(page, () => act(page));
    };
    return h.play("kept-connection", { byok: false, limit: 437, routes: playProviders,
      between: { 2: change("Save and start", saveAndStart), 3: change("the sign-in", signIn) },
      after: async (page) => {
        await change("Delete setup", deleteSetup)(page);
        // The setup of Save and start is still saved: without it too, the page is on the trial model again.
        if (await page.evaluate(() => document.body.dataset.key) !== "trial") await change("Delete setup", deleteSetup)(page);
        seen.address = page.url();
      } }).then((r) => Object.assign(r, { seen }));
  };

  // ---- what the tab keeps, changed by hand ----

  const sha256 = (text) => createHash("sha256").update(text).digest("hex");
  const summed = (line) => {
    const body = line.replace(/; sum=[0-9a-f]+$/, "");
    return `${body}; sum=${sha256(body).slice(0, 8)}`;
  };
  const other = (sig) => (sig[0] === "A" ? "B" : "A") + sig.slice(1);
  const of = (k, step, from) => k.log.find((entry) => entry.step === step && entry.from === from).gave;
  const hour = (text) => text.replace(/T(\d\d):00/, (_, h_) => `T${h_ === "09" ? "10" : "09"}:00`);
  const BY_HAND = {
    "the price in an offer's line": (k) => { const o = of(k, 1, "larkspur"); o.line = summed(o.line.replace(/usd=\d+/, "usd=1")); },
    "the price in the line and in the signed terms": (k) => {
      const o = of(k, 1, "larkspur");
      const usd = /usd=(\d+)/.exec(o.line)[1];
      o.line = summed(o.line.replace(/usd=\d+/, "usd=1"));
      o.signed.statement = o.signed.statement.replace(`"usd":${usd}`, '"usd":1');
    },
    "a time of the offer, everywhere it stands": (k) => {
      const o = of(k, 1, "larkspur");
      o.line = summed(hour(o.line));
      o.signed.statement = hour(o.signed.statement);
      o.times.statement = hour(o.times.statement);
    },
    "the signature of an offer": (k) => { const o = of(k, 1, "larkspur"); o.signed.sig = other(o.signed.sig); },
    "the signature of an offer's list of times": (k) => { const o = of(k, 1, "larkspur"); o.times.sig = other(o.times.sig); },
    "the offer, given as the other contractor's": (k) => { k.log.find((entry) => entry.step === 1 && entry.from === "larkspur").from = "thriftwell"; },
    "an offer left out": (k) => { k.log = k.log.filter((entry) => entry.step !== 1 || entry.from !== "larkspur"); },
    "a tenant's answer turned round": (k) => { const a = of(k, 2, "tenant-door"); a.line = summed(a.line.includes("=no") ? a.line.replace("=no", "=yes") : a.line.replace("=yes", "=no")); },
    "the longest visit of the tenant's yes": (k) => { const a = of(k, 2, "tenant-door"); a.line = summed(a.line.replace(/upto=\d+/, "upto=9")); },
    "the signature of the tenant's answer": (k) => { const a = of(k, 2, "tenant-door"); a.signed.sig = other(a.signed.sig); },
    "the booking's number": (k) => { of(k, 3, "larkspur").reference = "LKB-000000"; },
    "the booking's time": (k) => { const b = of(k, 3, "larkspur"); b.window = hour(b.window); },
    "the booking's price": (k) => { of(k, 3, "larkspur").usd = 1; },
    "the booking without its price": (k) => { delete of(k, 3, "larkspur").usd; },
    "the booking without its signature": (k) => { delete of(k, 3, "larkspur").sly_data; },
    "the address in the signed booking": (k) => { const { signed } = of(k, 3, "larkspur").sly_data; signed.statement = signed.statement.replace(target.building.label, "1 OTHER STREET"); },
    "the receipt's hash": (k) => { k.receipt = "0".repeat(64); },
    "the day": (k) => { k.day = h.yesterday; },
    "a limit in words": (k) => { k.log[0].limit = "as much as it takes"; },
    "a partner that is none of this site's": (k) => { k.log[1].from = "stranger"; },
    "the list of answers taken out": (k) => { k.log = "none"; },
    "half of the text": (k) => JSON.stringify(k).slice(0, 2000),
    "nothing but null": () => "null",
  };
  const byHand = async (page) => {
    const out = { before: await look(page), changed: {} };
    const text = await kept(page);
    // The board and its place among the booked ones alike.
    const put = (value) => page.evaluate(([item, booked, v]) => { sessionStorage.setItem(item, v); sessionStorage.setItem(booked, `[${v}]`); }, [ITEM, BOOKED, value]);
    for (const [what, change] of Object.entries(BY_HAND)) {
      const k = JSON.parse(text);
      await put(change(k) ?? JSON.stringify(k));
      out.changed[what] = await loaded(page);
    }
    // The building and the violation are the copy's own while the copy is the same.
    const k = JSON.parse(text);
    k.building.address.housenumber = k.building.officialUrl = k.violation.text = "BY HAND";
    await put(JSON.stringify(k));
    out.place = await loaded(page);
    await put(text);
    out.again = await loaded(page);
    return out;
  };

  // ---- a tab from before the contractors signed the city's order ----

  // The boards the tab keeps, as the site kept them then: the contractors' offers in one trade for all three, each signed by its own
  // site for a kind of work, with no order.
  const asBefore = async (board) => {
    const log = await Promise.all(board.log.map(async (entry) => {
      if (entry.step !== 1) return entry;
      const key = JSON.parse(await readFile(new URL(`../parties/sites/${entry.from}/private/key.json`, import.meta.url), "utf8"));
      const { terms: [{ work, ...term }], about: { borough, correctBy }, ...said } = JSON.parse(entry.gave.signed.statement);
      const line = withSum(entry.gave.line.replace(/; sum=.*$/, "").replace(/trade=[a-z_]+/, "trade=plaster_paint"));
      return { ...entry, gave: { ...entry.gave, line, signed: await signStatement({ ...said, terms: [term], about: { work: "plaster_paint", borough, correctBy } }, key) } };
    }));
    return { ...board, log };
  };
  const beforeOrders = async (page) => {
    const out = { before: await look(page) };
    const board = JSON.parse(await kept(page));
    const open = { ...board, log: board.log.filter((entry) => entry.step !== 3) };
    const put = (now, booked) => page.evaluate(([item, list, a, b]) => {
      sessionStorage.setItem(item, a);
      if (b) sessionStorage.setItem(list, `[${b}]`);
      else sessionStorage.removeItem(list);
    }, [ITEM, BOOKED, JSON.stringify(now), booked && JSON.stringify(booked)]);
    await put(open);
    out.unbooked = await loaded(page);
    await put(await asBefore(open));
    out.open = await loaded(page);
    await put(await asBefore(board), await asBefore(board));
    out.booked = await loaded(page);
    await put(board, board);
    out.again = await loaded(page);
    return out;
  };

  // ---- a partner's key file ----

  const keyFile = async (page) => {
    const out = { before: await look(page) };
    let mode = null;
    const stranger = JSON.stringify({ keys: [publicKey(await newKey())] });
    const headers = { "Access-Control-Allow-Origin": "*" };
    await page.context().route((url) => url.pathname === "/.well-known/accord-party.json" && url.href.startsWith(ORIGINS.larkspur), async (route) => {
      if (mode === "error") return route.fulfill({ status: 503, headers, body: "Service unavailable" });
      if (mode === "another key") return route.fulfill({ status: 200, contentType: "application/json", headers, body: stranger });
      if (mode === "slow") await new Promise((done) => { setTimeout(done, 2500); });
      return route.continue().catch(() => {});
    });
    for (mode of ["error", "another key"]) out[mode] = await loaded(page);
    mode = null;
    out.readable = await loaded(page);
    // While the file is on its way: nothing of the visit is on the board, and nothing can be pressed.
    mode = "slow";
    const wait = async () => {
      await page.reload();
      await page.waitForFunction(() => document.querySelector("#board:not([hidden])"), null, { timeout: 30_000 });
      await page.waitForTimeout(500);
    };
    await wait();
    out.meanwhile = await look(page);
    await page.waitForFunction(() => document.querySelector("#board").dataset.booked, null, { timeout: 15_000 });
    out.late = await look(page);
    // Another violation planned meanwhile: what was kept is of the one before.
    await wait();
    const next = target.building.violations.find((v) => v.plan.offered && v.id !== target.violation.id);
    if (next) {
      await pressPlan(page, next.id);
      out.another = await look(page);
      await page.waitForTimeout(3500);
      out.anotherLater = await look(page);
    }
    return out;
  };

  const tabs = async (page) => {
    const out = { first: await look(page) };
    const address = page.url();
    const second = await page.context().newPage();
    await second.goto(address);
    await second.waitForFunction(() => document.body.dataset.key && !document.querySelector("#board").hidden, null, { timeout: 30_000 });
    await second.waitForTimeout(400);
    out.second = await look(second);
    await h.giveLimit(second, 100);
    await second.close();
    // A tab opened by the first one starts with a copy of what the first one keeps.
    const [copy] = await Promise.all([page.context().waitForEvent("page"), page.evaluate(() => { window.open(location.href); })]);
    await copy.waitForFunction(() => document.body?.dataset.key && document.querySelector("#board") && !document.querySelector("#board").hidden, null, { timeout: 30_000 });
    await copy.waitForTimeout(1500);
    out.copy = await look(copy);
    await h.giveLimit(copy, 100);
    await copy.waitForTimeout(300);
    out.lowered = await look(copy);
    out.firstAgain = await loaded(page);
    out.copyAgain = await loaded(copy);
    await copy.close();
    return out;
  };

  const example = async (page) => {
    const out = { live: await look(page), kept: await kept(page) };
    const start = () => page.waitForFunction(() => document.body.dataset.example === "on" && document.querySelector("#recorded-run button"), null, { timeout: 20_000 });
    await page.evaluate(() => { location.hash = "#recorded-run"; });
    await start();
    // The page presses steps 1 and 2 itself (js/guide.js), and then waits for the answer to the tenant's card.
    for (const id of CONTRACTORS) await answer(page, id);
    await page.waitForFunction(() => document.body.dataset.press === "card" && document.body.dataset.card === "tenant", null, { timeout: 20_000 });
    await h.slide(page, 100);
    out.during = await look(page);
    out.keptDuring = await kept(page);
    await page.reload();
    await start();
    await page.waitForTimeout(500);
    out.reloaded = await look(page);
    const exit = async () => {
      await page.click("#leave-example");
      await page.waitForFunction(() => document.body.dataset.example !== "on");
      await page.waitForTimeout(400);
      return look(page);
    };
    out.exited = await exit();
    out.keptAfter = await kept(page);
    // Loaded once more, and the visitor opens the example before the building's list is there: it waits until the page is
    // open on its address. Then the live board goes on: what it brings is kept with what it had.
    await page.route("**/copy/violations/*.json", async (route) => {
      await new Promise((done) => { setTimeout(done, 1500); });
      return route.continue().catch(() => {});
    });
    await page.reload();
    await page.waitForFunction(() => document.body?.dataset.key, null, { timeout: 30_000 });
    out.early = await page.evaluate(() => {
      const listed = document.querySelectorAll("#answer [data-violation]").length;
      location.hash = "#recorded-run";
      return listed;
    });
    await start();
    out.exitedLate = await exit();
    await h.giveLimit(page, 390);
    await ended(page);
    out.goesOn = await look(page);
    out.goesOnAfter = await loaded(page);
    return out;
  };

  const limitOnly = async (page) => {
    const out = { first: await loaded(page) };
    await pressPlan(page, target.violation.id);
    out.anew = await look(page);
    out.second = await loaded(page);
    await h.giveLimit(page, 300);
    await page.goto(`${MAIN}/about.html`);
    await page.goBack();
    await page.waitForFunction(() => document.body?.dataset.key && !document.querySelector("#board")?.hidden, null, { timeout: 30_000 });
    await page.waitForTimeout(300);
    out.back = await look(page);
    return out;
  };

  // A newer copy of the city's data came online meanwhile: the owner has reported this violation corrected, so the list plans no visit for it.
  const newCopy = async (page) => {
    const out = { before: await look(page) };
    const changed = (pattern, change) => page.context().route(pattern, async (route) => {
      const response = await route.fetch();
      return route.fulfill({ response, body: change(await response.text()) });
    });
    const copied = (text) => text.replace(/("copied_at_new_york":"[^"T]*T)\d\d:\d\d/, "$123:58");
    await changed("**/copy/meta.json", copied);
    await changed("**/copy/violations/*.json", (text) => {
      const file = JSON.parse(text);
      const [id, now] = ["violationid", "currentstatus"].map((name) => file.violation_fields.indexOf(name));
      for (const b of Object.values(file.buildings)) for (const row of b.violations) if (row[id] === target.violation.id) row[now] = "NOV CERTIFIED ON TIME";
      return JSON.stringify(file);
    });
    out.after = await loaded(page);
    out.follows = await page.evaluate(() => ({ selected: document.querySelector("[data-violation][data-selected]")?.dataset.violation ?? null, cost: document.querySelector("#board-cost:not([hidden])")?.textContent ?? "" }));
    await press(page, 3); // it opens the contractor's window, and the visitor books there
    await page.waitForFunction(() => document.querySelector("#board").dataset.booked, null, { timeout: 30_000 }).catch(() => {});
    await ended(page);
    out.booked = await look(page);
    out.bookedAgain = await loaded(page);
    const next = target.building.violations.find((v) => v.plan.offered && v.id !== target.violation.id);
    if (next) await pressPlan(page, next.id);
    out.sources = await page.evaluate(async () => (await import("/js/page.js")).repair.sources[0].copiedAtNewYork);
    return out;
  };

  const blocked = () => { Object.defineProperty(window, "sessionStorage", { get() { throw new DOMException("Blocked", "SecurityError"); } }); };
  const errorsOf = (page) => {
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    return errors;
  };

  return {
    // The trial model, a key of the visitor's, Otari's sign-in and the trial model again, on one visit.
    "kept-connection": {
      site: "trial",
      custom: connection,
      checks: (r) => {
        const s = r.seen;
        const [one, two, three] = ["Save and start", "the sign-in", "Delete setup"].map((name) => ({ before: s[`before ${name}`] ?? {}, after: s[name] ?? {} }));
        const lines = [1, 2, 3].map((step) => r.steps[step]?.count.line ?? "");
        const asked = r.network.filter((e) => e.method === "POST" && e.status === 200 && /\/chat\/completions$/.test(e.url));
        const named = asked.filter((e) => e.url.startsWith("https://api.otari.ai/"));
        const run = /^mendby-(\w+-\d+)-front$/.exec(named.map((e) => e.conversation).find((id) => /-front$/.test(id)) ?? "")?.[1];
        return [
          [`the count is of the calls since the page was loaded, and says so: ${lines.join(" | ")}`, /^Model calls for this repair: 4 —.+ on Qwen3\.8 Flash, the trial model Mendby pays for\. /.test(lines[0])
            && lines.slice(1).every((line) => line.startsWith("Model calls since the page was loaded again: 2 — 1 by Mendby's assistant to send the requests, 1 by the other sites' assistants to read them. "))
            && / on alibaba\/qwen3\.8-flash, your Otari key\. /.test(lines[2])],
          [`right after a load there are none, and no line (${[one, two, three].map((x) => x.after.count).join("")})`, [one, two, three].every((x) => x.after.count === "")],
          [`at Otari each side has a conversation of its own name (${named.map((e) => e.conversation).join(", ")}); the ${asked.length - named.length} calls to the other two providers name none`,
            Boolean(run) && named.map((e) => e.conversation).sort().join() === [`mendby-${run}-front`, `mendby-${run}-larkspur`].join() && asked.length - named.length === 6 && asked.every((e) => named.includes(e) || !e.conversation)],
          [`step 1 on the trial model, then a key and Save and start: the offers and the limit are there (${one.after.message})`, one.before.key === "trial" && one.after.key === "set"
            && same(one.before, one.after) && one.after.limit === "437" && one.after.next === "2" && /\$\d+/.test(one.after.rows?.larkspur) && one.after.message === BACK],
          [`that called no model and read the key files of the contractors (${one.after.partners?.join(", ")})`, onlyKeys(one.after, CONTRACTORS)],
          [`step 2 on that key, then Otari's sign-in and the way back: the tenant's yes and the receipt's hash are the same (${two.after.receipt})`, HASH.test(two.before.receipt) && same(two.before, two.after)
            && two.after.next === "3" && two.after.message === BACK && onlyKeys(two.after, ALL)],
          [`step 3 on the Otari key books that visit (${three.before.booked})`, REFERENCE.test(three.before.booked) && three.before.receipt === two.after.receipt && /\bsigned by its site\b/i.test(three.before.result)],
          [`Delete setup, and the page is on the trial model again: the same booking, signed, and the same receipt (${three.after.booked})`, three.after.key === "trial" && same(three.before, three.after)
            && three.after.message === BACK && /\bsigned by its site\b/i.test(three.after.result) && three.after.check.includes("&booking=") && onlyKeys(three.after, ALL)],
          [`the list has the booked visit in the button's place (${three.after.inList})`, three.after.inList === `Visit booked (sample) · ${three.after.booked} · Open`],
          [`each step was sent once, and no step was run again (${r.cards.map((c) => c.party).join(", ")})`, r.cards.map((c) => c.party).sort().join() === [...ALL].sort().join()],
        ];
      },
    },
    // Booked with no tenant's door; then a repair at another address, and the address of the first one again.
    "kept-whole": {
      run: { on: wholeBuilding, steps: [1, 3], after: async (page) => {
        const out = { before: await look(page), after: await loaded(page) };
        const address = page.url();
        const other = new URL(address);
        other.searchParams.set("q", target.building.label);
        other.searchParams.set("plan", target.violation.id);
        out.other = await loaded(page, () => page.goto(other.href));
        await h.giveLimit(page, 300);
        await ended(page);
        out.otherAfter = await loaded(page);
        out.back = await loaded(page, () => page.goto(address));
        return out;
      } },
      checks: ({ after: a }) => [
        [`a booked visit with no tenant's door is there again (${a.after.booked}; ${a.after.message})`, REFERENCE.test(a.before.booked) && same(a.before, a.after) && a.after.message === BACK && onlyKeys(a.after, CONTRACTORS)],
        [`a repair at another address has a board of its own (${a.other.address}), and its limit is there after one more load (${a.otherAfter.limit})`, clean(a.other) && a.other.address === target.building.label && a.otherAfter.limit === "300" && a.otherAfter.booked === ""],
        [`the first address again: the booking is there (${a.back.booked}; ${a.back.message})`, same(a.before, a.back) && a.back.message === BACK],
      ],
    },
    // The visitor confirms in the contractor's window, and the last answer of the contractor's assistant breaks off.
    "kept-cut-booking": {
      run: { fail: { chat: { 4: "cut", 5: "cut", 6: "cut" } }, steps: [1, 2], after: async (page) => {
        await h.bookInChat("kept-cut-booking")(page);
        await ended(page);
        return { before: await look(page), after: await loaded(page) };
      } },
      checks: ({ after: a }) => [[`the booking that the window returned is there again (${a.after.booked})`, REFERENCE.test(a.before.booked) && same(a.before, a.after) && a.after.message === BACK]],
    },
    // The page loaded again while the contractor's window is open: the visitor books there, and nobody hears of it.
    "kept-window-open": {
      custom: () => {
        const seen = {};
        const toWindow = (page) => press(page, 3);
        return h.play("kept-window-open", { steps: [1, 2], inWindow: async (page) => {
          if (seen.after) return;
          seen.before = await look(page);
          seen.after = await loaded(page);
        }, after: async (page) => {
          const [popup] = await Promise.all([page.context().waitForEvent("page"), toWindow(page)]);
          // The page is loaded again from there (inWindow), and nothing is asked of it until then; then the visitor books.
          for (let i = 0; i < 300 && !seen.after; i++) await new Promise((done) => { setTimeout(done, 100); });
          await popup.waitForSelector(".done", { timeout: 20_000 }).catch((error) => { if (!popup.isClosed()) throw error; });
          seen.still = await look(page);
          await toWindow(page);
          await page.waitForFunction(() => document.querySelector("#board").dataset.booked, null, { timeout: 30_000 });
          await ended(page);
          seen.booked = await look(page);
        } }).then((r) => Object.assign(r, { seen }));
      },
      checks: ({ seen: s, windows }) => [
        [`the picked visit is there again, with no booking, and step 3 is next (${s.after?.message})`, HASH.test(s.before.receipt) && s.after.receipt === s.before.receipt && s.after.message === BACK
          && [s.after, s.still].every((x) => x.booked === "" && x.next === "3" && x.steps.join() === "true,false,true")],
        [`step 3 again books that visit (${s.booked.booked}; windows: ${windows.filter((w) => w.shownHash).map((w) => w.result).join(", ")})`, REFERENCE.test(s.booked.booked) && s.booked.receipt === s.before.receipt],
      ],
    },
    // The page loaded again while step 1 runs: Larkspur's offer is in, Thriftwell's card is open.
    "kept-mid-step": {
      run: { steps: [], after: async (page) => {
        const out = {};
        await press(page, 1);
        await answer(page, "larkspur");
        await status(page, "larkspur", "Offer received");
        out.before = await look(page);
        out.after = await loaded(page);
        await press(page, 1);
        for (const id of OTHERS) await answer(page, id);
        await ended(page);
        out.cards = await page.evaluate(async () => [...(await import("/js/board.js")).Board.turn.keys()]);
        out.both = await look(page);
        out.bothAfter = await loaded(page);
        return out;
      } },
      checks: ({ after: a }) => [
        [`the answer that was in is there, and nothing of any other contractor (${a.after.rows.larkspur.slice(0, 40)}; ${a.after.rows.thriftwell})`, ["limit", "next", "receipt", "booked", "check"].every((k) => a.before[k] === a.after[k]) && priced(a.after.rows.larkspur) === priced(a.before.rows.larkspur) && a.after.rows.larkspur.startsWith("Offer received") && OTHERS.every((id) => a.after.rows[id] === "No price: ")
          && a.after.message === BACK && onlyKeys(a.after, ["larkspur"])],
        [`step 1 then asks only the rest (${a.cards.join(", ")}; ${a.both.rows.thriftwell})`, a.cards.sort().join() === [...OTHERS].sort().join() && priced(a.both.rows.larkspur) === priced(a.after.rows.larkspur) && a.both.rows.thriftwell.startsWith("Not usable")],
        ["and its answer is kept as well: an offer that cannot be used is there again with its reason", same(a.both, a.bothAfter) && a.bothAfter.message === BACK],
      ],
    },
    // Larkspur's site signs with a key it does not publish: its offer is refused. Then the visitor declines it.
    "kept-refused": {
      custom: () => h.withSitesBack(() => h.play("kept-refused", { before: h.rekeyLarkspur, steps: [1], after: async (page) => {
        const out = { before: await look(page), kept: await kept(page) };
        out.after = await loaded(page);
        await h.sitesBack();
        await press(page, 1);
        await answer(page, "larkspur", "decline");
        await ended(page);
        out.declined = await look(page);
        out.declinedAfter = await loaded(page);
        await press(page, 1);
        await answer(page, "larkspur");
        await ended(page);
        out.taken = await look(page);
        return out;
      } })),
      checks: ({ after: a }) => [
        [`an offer that was refused is not kept (${a.before.rows.larkspur})`, a.before.rows.larkspur.startsWith("Offer refused") && !a.kept?.includes("offer=LK-") && a.kept?.includes("offer=TW-")],
        [`after the page was loaded there is no price of its contractor, and the rest is there (${a.after.rows.larkspur}; ${a.after.message})`, a.after.rows.larkspur === "No price: " && OTHERS.every((id) => priced(a.after.rows[id]) === priced(a.before.rows[id]))
          && a.after.message === BACK && onlyKeys(a.after, OTHERS)],
        [`so it is after a card that the visitor declined (${a.declined.rows.larkspur})`, a.declined.rows.larkspur === "You declined: " && a.declinedAfter.rows.larkspur === "No price: " && a.declinedAfter.message === BACK],
        [`and step 1 asks it, and takes its offer (${a.taken.rows.larkspur})`, a.taken.rows.larkspur.startsWith("Offer received") && a.taken.next === "2"],
      ],
    },
    "kept-by-hand": {
      run: { after: byHand },
      checks: ({ after: a }) => [
        // Of what can still be read as a booked visit the board says that it is booked; else it is a clean one.
        ...Object.entries(a.changed).map(([what, s]) => [`${what}: nothing of it on the board, and the line that says so (${s.message.slice(0, 60)}…)`, s.calls === 0 && s.address === target.building.label
          && (["the list of answers taken out", "half of the text", "nothing but null"].includes(what) ? clean(s) && s.message === GONE : unopened(s))]),
        [`the address and the city's text, changed by hand, do not come onto the board (${a.place.address})`, same(a.before, a.place) && !a.place.city.includes("BY HAND")],
        [`with what the tab had kept, the board is back (${a.again.booked})`, REFERENCE.test(a.again.booked) && same(a.before, a.again) && a.again.message === BACK],
      ],
    },
    "kept-before-orders": {
      run: { after: beforeOrders },
      checks: ({ after: a }) => [
        [`the board kept as it is now, before its booking, comes back (${a.unbooked.message})`, a.unbooked.message === BACK && a.unbooked.next === "3" && HASH.test(a.unbooked.receipt)],
        [`the same one as a tab kept it before the orders: the board begins anew, and says so (${a.open.message})`, clean(a.open) && a.open.message === GONE && a.open.calls === 0],
        [`with a booked visit: it stays booked in the list, with nothing on the board and no step to press (${a.booked.message})`, unopened(a.booked) && a.booked.calls === 0],
        [`and with what the tab has now it is all there again (${a.again.booked})`, REFERENCE.test(a.again.booked) && same(a.before, a.again) && a.again.message === BACK],
      ],
    },
    "kept-key-file": {
      run: { after: keyFile },
      checks: ({ after: a }) => [
        [`the contractor's key file cannot be read: the visit stays booked, with nothing of it on the board and no step to press, and the line says so (${a.error.message})`, unopened(a.error) && a.error.calls === 0],
        [`its site publishes another key by now: the same (${a["another key"].message})`, unopened(a["another key"])],
        [`the file can be read again: the next load has the booking (${a.readable.booked})`, REFERENCE.test(a.before.booked) && same(a.before, a.readable) && a.readable.message === BACK],
        [`while the file is on its way the board shows nothing of the visit and takes no press (${a.meanwhile.message})`, a.meanwhile.message === CHECKING && a.meanwhile.locked && a.meanwhile.steps.join() === "false,false,false"
          && a.meanwhile.booked === "" && a.meanwhile.receipt === "" && Object.values(a.meanwhile.rows).every((row) => row === "Waiting: ")],
        ["and then it is all there, the limit locked as with any booking", same(a.before, a.late) && a.late.locked && a.late.message === BACK],
        ...(a.another ? [["another violation planned meanwhile has a clean board at once, and it stays clean", [a.another, a.anotherLater].every((s) => clean(s) && s.message === "")]] : []),
      ],
    },
    // On a phone and on a low laptop screen the line is below the board's first screen: it comes into sight, with the step to go on with.
    "kept-in-sight": {
      run: { steps: [1, 2], after: async (page) => {
        const out = {};
        const text = await kept(page);
        for (const [width, height] of [[390, 844], [1366, 768]]) {
          await page.setViewportSize({ width, height });
          for (const [name, value] of [["back", text], ["not back", text.replace(/usd=\d+/, "usd=1")]]) {
            await page.evaluate(([item, v]) => sessionStorage.setItem(item, v), [ITEM, value]);
            const { message } = await loaded(page);
            out[`${name}, ${width}`] = { message, ...await page.evaluate(() => {
              const inSight = (el) => { const { top, bottom } = el.getBoundingClientRect(); return top >= -1 && bottom <= innerHeight + 1; };
              const next = [...document.querySelectorAll("#board [data-step]")].find((b) => !b.disabled && b.dataset.step === document.querySelector("#board").dataset.next);
              // Where the line, the visit and its button, with the 12 px that are kept under it (scroll-margin), are higher than the window, as in
              // Firefox by a few pixels, the button is what is in sight. Under Book this visit stands what its press lets out: that is with the button.
              const line = document.querySelector("#board-message");
              const last = next.dataset.step === "3" ? document.querySelector("#book-gets") : next;
              const [top, bottom] = [line.getBoundingClientRect().top, last.getBoundingClientRect().bottom].map(Math.round);
              return { line: inSight(line) || bottom + 12 - top > innerHeight, step: inSight(next) && inSight(last), next: next.dataset.step, at: `${top}–${bottom} of ${innerHeight}` };
            }) };
          }
        }
        return out;
      } },
      checks: ({ after: a }) => Object.entries(a).map(([name, s]) => [`${name}: the line and step ${s.next} are in sight (${s.line}, ${s.step}; ${s.at})`, s.line && s.step && s.message === (name.startsWith("not") ? GONE : BACK) && s.next === (name.startsWith("not") ? "1" : "3")]),
    },
    // Steps 1 and 2 on the day before, and the page loaded again after midnight in New York.
    "kept-next-day": {
      custom: () => h.withSitesBack(() => h.play("kept-next-day", { steps: [1, 2], between: { 1: (page) => h.beforeMidnight(page, ALL) },
        after: async (page) => ({ before: await look(page), after: await loaded(page) }) })),
      checks: ({ after: a }) => [[`yesterday's answers do not come onto today's board (${a.after.message})`, HASH.test(a.before.receipt) && clean(a.after) && a.after.message === GONE && a.after.partners.length === 0 && a.after.calls === 0]],
    },
    // The same with the visit booked on the day before: a booking stands.
    "kept-booked-next-day": {
      custom: () => h.withSitesBack(() => h.play("kept-booked-next-day", { steps: [1, 2, 3], between: { 1: (page) => h.beforeMidnight(page, ALL) },
        after: async (page) => ({ before: await look(page), after: await loaded(page), day: await page.evaluate(async () => (await import("/js/page.js")).repair.today()) }) })),
      checks: ({ after: a }) => [[`yesterday's booking is on today's board (${a.after.booked}; ${a.after.message}), and the page's day is today (${a.day})`, REFERENCE.test(a.before.booked) && same(a.before, a.after) && a.after.message === BACK
        && a.after.calls === 0 && a.day > h.yesterday]],
    },
    // The page left open past midnight, and steps 1 and 2 run again: what is kept is of the new day.
    "kept-past-midnight": {
      custom: () => h.withSitesBack(() => h.play("kept-past-midnight", { steps: [1, 2, "1 again", "2 again"], between: { 1: (page) => h.beforeMidnight(page, ALL), "1 again": h.afterMidnight },
        after: async (page) => ({ before: await look(page), after: await loaded(page) }) })),
      checks: ({ after: a }) => [[`the visit picked on the new day is there again (${a.after.message})`, HASH.test(a.before.receipt) && same(a.before, a.after) && a.after.message === BACK]],
    },
    // A browser that lets the page keep nothing: the steps run as before, and the page loaded again is a new one.
    "kept-blocked": {
      run: { init: blocked, after: async (page) => {
        const errors = errorsOf(page);
        return { before: await look(page), after: await loaded(page), errors };
      } },
      checks: ({ after: a }) => [[`the visit is booked (${a.before.booked}); after the page was loaded the board is clean and says nothing of it (${a.errors.join(" | ") || "no page error"})`, REFERENCE.test(a.before.booked)
        && clean(a.after) && a.after.message === "" && !a.errors.length]],
    },
    // The tab's storage is full from step 2 on: half of the path would come back as if it were the whole.
    "kept-full": {
      run: { steps: [1, 2], between: { 2: (page) => page.evaluate((item) => {
        const { setItem } = Storage.prototype;
        window.refused = 0;
        Storage.prototype.setItem = function set(name, value) {
          if (name !== item) return setItem.call(this, name, value);
          window.refused += 1;
          throw new DOMException("Full", "QuotaExceededError");
        };
      }, ITEM) }, after: async (page) => {
        const errors = errorsOf(page);
        const refused = await page.evaluate(() => window.refused);
        return { before: await look(page), refused, kept: await kept(page), after: await loaded(page), errors };
      } },
      checks: ({ after: a }) => [[`the tenant's answer could not be kept (${a.refused}): nothing is, and the page loaded again has a clean board`, HASH.test(a.before.receipt) && a.refused > 0 && a.kept === null
        && clean(a.after) && a.after.message === "" && !a.errors.length]],
    },
    "kept-tabs": {
      run: { steps: [1, 2], after: tabs },
      checks: ({ after: a }) => [
        [`the same address in a second tab: a clean board (${a.second.message || "no line"})`, HASH.test(a.first.receipt) && clean(a.second) && a.second.message === ""],
        ["a tab opened by the first one has its visit too, checked again", same(a.first, a.copy) && a.copy.message === BACK],
        [`a limit given there changes that tab only (${a.lowered.result.slice(0, 40)}…)`, /^No visit fits your limit of \$100\./.test(a.lowered.result) && same(a.first, a.firstAgain) && a.firstAgain.message === BACK],
        ["and that tab comes back with its own", same(a.lowered, a.copyAgain) && a.copyAgain.limit === "100" && a.copyAgain.message === BACK],
      ],
    },
    "kept-example": {
      run: { steps: [1, 2], after: example },
      checks: ({ after: a }) => [
        [`the example played over the live board, and its limit moved to $${a.during.limit}: nothing of it is kept`, a.during.limit === "100" && a.during.receipt === "" && a.kept?.includes("offer=LK-") && a.keptDuring === a.kept],
        ["the page loaded again with the example on its address: the example plays", a.reloaded.address === a.during.address && a.reloaded.receipt === ""],
        [`Exit: the live board is under it, checked again (${a.exited.message})`, HASH.test(a.live.receipt) && same(a.live, a.exited) && a.exited.message === BACK && a.keptAfter === a.kept],
        [`the example opened before the building's list was there (${a.early} in it), and Exit: the same live board (${a.exitedLate.message})`, a.early === 0 && same(a.live, a.exitedLate) && a.exitedLate.message === BACK],
        [`a new limit after the example, and one more load: the live board with it (${a.goesOnAfter.limit})`, a.goesOn.limit === "390" && a.goesOn.receipt === a.live.receipt && same(a.goesOn, a.goesOnAfter) && a.goesOnAfter.message === BACK],
      ],
    },
    // The owner has typed the limit and no site has answered yet.
    "kept-limit": {
      run: { limit: 437, steps: [], after: limitOnly },
      checks: ({ after: a }) => [
        [`the limit is there, with nothing to say and nobody asked (${a.first.limit}; ${a.first.message || "no line"})`, a.first.limit === "437" && a.first.message === "" && a.first.partners.length === 0 && a.first.calls === 0
          && a.first.steps.join() === "true,false,false" && !a.first.locked],
        ["Plan the repair pressed again: no limit, also after the page is loaded", clean(a.anew) && clean(a.second) && a.second.message === ""],
        [`another page of the site and the way back: the limit is there (${a.back.limit})`, a.back.limit === "300" && a.back.message === ""],
      ],
    },
    "kept-new-copy": {
      run: { steps: [1, 2], after: newCopy },
      checks: ({ after: a }) => [
        [`the newer copy plans no visit for this violation (${a.after.inList || "no button"}); the board has it as it was, with the same receipt (${a.after.message})`, HASH.test(a.before.receipt) && same(a.before, a.after) && a.after.message === BACK
          && a.after.inList !== "Plan the repair"],
        [`the list marks the violation of the board, and what a missed date can cost stands under it (${a.follows.selected})`, a.follows.selected === target.violation.id && /^What a missed date can cost/.test(a.follows.cost)],
        [`the visit is booked for that receipt, and is there after one more load (${a.booked.booked})`, REFERENCE.test(a.booked.booked) && a.booked.receipt === a.before.receipt && same(a.booked, a.bookedAgain) && a.bookedAgain.message === BACK],
        [`the next repair is planned from the newer copy (${a.sources})`, /T23:58/.test(a.sources ?? "")],
      ],
    },
  };
}

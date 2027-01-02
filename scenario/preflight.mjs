// Exercise the real browser controls and the runtime with local fixtures and a scripted model.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { startSite } from "../parties/serve.mjs";
import { oneByOne, raiseLimit } from "./by-hand.mjs";
import { MODEL, startRouter } from "./scripted-router.mjs";

const playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || "playwright-core");
const build = process.argv[2];
const baseline = process.argv.includes("--baseline");
const browserName = process.argv[3] === "--browser" ? process.argv[4] : "chromium";
const router = await startRouter();
const site = await startSite(build, {
  host: "127.0.0.1", port: 18080,
  env: { SITE_MODEL_UPSTREAM: router.url, SITE_MODEL_KEY: "scripted-model-needs-no-key" },
});
const recording = JSON.parse(await readFile(new URL("../data/example-run.json", import.meta.url), "utf8"));
let browser;

try {
  const browserOptions = browserName === "chromium" ? { executablePath: process.env.CHROMIUM_PATH, chromiumSandbox: true } : {};
  browser = await playwright[browserName].launch(browserOptions);
  console.log(`${browserName} ${browser.version()}`);
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  // Any line the browser writes about the pages' Content-Security-Policy or Trusted Types.
  const policyLines = [];
  context.on("console", line => {
    if (/Content.Security.Policy|Trusted ?(HTML|Script|Type)|trusted-types|violates the following/i.test(line.text())) policyLines.push(line.text());
  });
  const denied = [];
  const pageErrors = [];
  const browserErrors = [];
  const requests = [];
  const origins = new Set([site.origin, new URL(router.url).origin]);
  await context.route(url => !origins.has(url.origin), async route => {
    denied.push(route.request().url());
    await route.abort();
  });
  context.on("request", request => requests.push(new URL(request.url()).pathname));
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  await page.addInitScript(() => {
    const original = console.error.bind(console);
    console.error = (...details) => original(...details.map(value => value instanceof Error ? value.stack : value));
  });
  page.on("pageerror", error => pageErrors.push(error.message));
  page.on("console", async line => {
    if (line.type() !== "error") return;
    const detail = await line.args()[1]?.evaluate(value => value?.message).catch(() => null);
    browserErrors.push(detail || line.text());
  });
  const active = () => page.locator("body").getAttribute("data-example");
  const entry = () => page.evaluate(() => { location.hash = "recorded-run"; });
  const shown = () => page.locator("#recorded-run").waitFor({ state: "visible" });
  const hidden = () => page.locator("#recorded-run").waitFor({ state: "hidden" });
  // A request of the assistant to a contractor: in step 1's message the one the code wrote for
  // it, else a text from the open chat.
  const ask = (peerOrigin, { newTurn = true, inStep = true } = {}) => page.evaluate(async ({ peerOrigin, newTurn, inStep }) => {
    const { Board } = await import("/js/board.js");
    const { repair } = await import("/js/page.js");
    if (inStep) {
      Board.turnStep = 1;
      Board.named = ["larkspur", "thriftwell"];
    }
    if (newTurn) Board.turnStarted();
    else Board.turnPlan = repair.plans;
    window.pending = Board.engine.requestConsent({ peerOrigin, requestText: inStep ? repair.requests(1).requests[0].request : "Check the consent card." })
      .catch(error => error.message)
      .finally(() => newTurn && Board.trackLive(Board.turnEnded()));
  }, { peerOrigin, newTurn, inStep });
  // Step 1 has no request until the owner has typed a limit, for each repair and each time the page is loaded.
  const giveLimit = async (usd = "300") => {
    await page.locator("#owner-limit").fill(usd);
    await page.locator("#owner-limit").dispatchEvent("change");
  };
  const decision = () => page.evaluate(() => window.pending);
  const approvals = () => page.evaluate(async () => {
    const { Board } = await import("/js/board.js");
    const { repair } = await import("/js/page.js");
    return { runtime: [...Board.engine.consent.keys()], page: Board.allowAll !== null && Board.allowAll.plan === repair.plans };
  });
  const testMode = async (timeout = 5_000) => {
    try {
      await page.waitForFunction(() => document.body.dataset.key === "trial", null, { timeout });
    } catch (error) {
      console.log({ status: await page.locator("#assistant-status").textContent(), browserErrors, pageErrors, denied });
      throw error;
    }
  };
  const chat = page.locator("#chat-panel");
  const draft = page.locator("#ns-input");
  const card = page.locator(".consent");
  const openChat = () => chat.evaluate(panel => { panel.open = true; });

  // The first page of a browser that has just started, perhaps next to four more: the site's own waits come after it.
  await page.goto(site.origin, { timeout: 30_000 });
  await testMode(30_000);
  await openChat();
  await draft.fill("Local preflight message");
  const snapshot = { models: router.calls().length, requests: requests.length };
  await entry();
  await shown();
  // The page leads through the recording and presses steps 1 and 2 itself (js/guide.js): the keyboard is on the first card.
  if (!baseline) await card.locator(".consent-title:focus").waitFor({ state: "visible" });
  if (baseline) {
    await draft.press("Enter");
    await page.waitForSelector(".ns-msg.user");
    await page.locator(".ns-inputbar[data-turn-active=false]").waitFor({ state: "attached" });
    assert.equal(router.calls().length, snapshot.models + 1);
    console.log("REPRODUCED: Enter sent one live model request during the example");
  } else {
    assert.equal(await page.locator("#agent-app").evaluate(panel => panel.inert), true);
    await draft.evaluate(input => input.focus());
    assert.notEqual(await page.evaluate(() => document.activeElement.id), "ns-input");
    await draft.dispatchEvent("keydown", { key: "Enter" });
    await page.locator("#ns-send").dispatchEvent("click");
    await page.locator("#ns-apply").dispatchEvent("click");
    for (const connect of await page.locator("#ns-connect-openrouter, #ns-connect-otari, #ns-connect-otari-eu").all()) {
      await connect.dispatchEvent("click");
    }
    await ask("localhost:18081", { inStep: false });
    assert.equal(await decision(), "decline");
    assert.equal(await card.getAttribute("data-asks"), "larkspur"); // the recording's own card, and still the only one
    await card.locator('[data-d="all"]').press("Enter");
    await page.locator('[data-party="tamarack"][data-asking]').waitFor({ state: "visible" });
    await page.locator("#leave-example").press("Enter");
    await hidden();
    assert.equal(await card.count(), 0);
    assert.deepEqual(await approvals(), { runtime: [], page: false });
    assert.equal(router.calls().length, snapshot.models);
    assert.ok(requests.slice(snapshot.requests).every(path => !/\/api\/model\/|\/api\/book|\/v1\//.test(path)));
    assert.equal(await draft.inputValue(), "Local preflight message");
    assert.equal(await page.locator("#agent-app").evaluate(panel => panel.inert), false);
    await draft.press("Enter");
    await page.locator(".ns-msg.user").waitFor();
    await page.locator(".ns-inputbar[data-turn-active=false]").waitFor({ state: "attached" });
    assert.equal(router.calls().length, snapshot.models + 1);
    console.log("PASS: recorded run blocks chat and provider setup, recorded consent stays local, and Exit restores live chat and the draft");

    await entry();
    await shown();
    await page.evaluate(async () => { window.playback = (await import("/js/example.js")).Example; });
    // The press of step 3 is the yes: no card, and the window that the recorded run had comes at once.
    for (const [step, partners] of [[1, ["larkspur", "tamarack", "thriftwell"]], [2, ["tenant-door"]], [3, []]]) {
      if (step === 2) await raiseLimit(page);
      // What the tenant's note has changed stands at the door for a moment before the visit and its button.
      if (step === 3) await page.locator(`[data-step="${step}"]`).click({ timeout: 12_000 });
      if (step === 1) await oneByOne(page);
      for (const partner of partners) {
        try {
          await page.locator(`.consent[data-asks="${partner}"] [data-d="allow"]`).click();
        } catch (error) {
          console.log(await page.evaluate(async () => {
            const { Example } = await import("/js/example.js");
            const { repair } = await import("/js/page.js");
            return { on: Example.on, busy: Example.busy, exiting: Boolean(Example.exiting), step: repair.step,
              requested: repair.requests(repair.step).ok, offers: repair.offers.size, windows: repair.askedWindows?.length,
              message: document.querySelector("#board-message").textContent,
              cards: [...document.querySelectorAll(".consent")].map(card => card.dataset.asks ?? null) };
          }));
          console.log({ browserErrors, pageErrors });
          throw error;
        }
      }
      if (step === 3) await page.locator("#dock .example-window").waitFor({ state: "visible" });
      // In a recording with the tenant's window that stands for five seconds.
      // After step 1 the run goes on by itself: a tenth of a second later the tenant's card is there, and a slow browser may draw nothing between.
      await page.waitForFunction((next) => (!window.playback.busy && !document.querySelector("#board .consent")) || Boolean(next && document.querySelector(`#board .consent[data-asks="${next}"]`)),
        step === 1 ? "tenant-door" : null, { timeout: 12_000 });
    }
    await page.locator("#now .now-ref", { hasText: " · example" }).waitFor({ state: "visible" });
    assert.match(await page.locator("#board").getAttribute("data-receipt"), /^[a-f0-9]{64}$/);
    await page.locator("#leave-example").press("Enter");
    await hidden();
    for (const name of ["booked", "receipt", "next"]) {
      assert.equal(await page.locator("#board").getAttribute(`data-${name}`), null);
    }
    assert.equal(await page.locator("#board-result").textContent(), "");
    assert.equal(await page.locator("#now").isVisible(), false);
    assert.equal(router.calls().length, snapshot.models + 1);
    console.log("PASS: a completed recording's reservation and receipt are cleared on return to the empty board");
  }

  // The recorded building and violation, opened from today's copy.
  const plan = new URL(site.origin);
  plan.searchParams.set("q", recording.building.label);
  plan.searchParams.set("plan", recording.violationId);
  await page.goto(plan.href);
  await testMode();
  await page.locator("#board:not([hidden])").waitFor();
  await giveLimit();
  await openChat();
  await ask("localhost:18081", { newTurn: false });
  await card.locator(".consent-title:focus").waitFor({ state: "visible" });
  await entry();
  if (baseline) {
    await shown();
    assert.equal(await card.count(), 0);
    const stillPending = await page.evaluate(() => Promise.race([
      window.pending, new Promise(resolve => setTimeout(() => resolve(true), 100)),
    ]));
    assert.equal(stillPending, true);
    console.log("REPRODUCED: the example removed an unanswered live consent card and left its request pending");
  } else {
    await page.waitForURL(/#recorded-run$/);
    assert.equal(await active(), null);
    await card.locator(".consent-title").waitFor({ state: "visible" });
    assert.deepEqual(denied, [], "no site is asked for anything before the first Allow");
    await card.locator('[data-d="all"]').press("Enter");
    assert.equal(await decision(), "allow");
    await shown();
    assert.equal((await approvals()).page, false, "not for the example's own plan");
    await page.locator("#leave-example").press("Enter");
    await hidden();
    assert.deepEqual(await approvals(), { runtime: [], page: true });
    for (const host of ["localhost:18081", "localhost:18082"]) {
      await ask(host);
      assert.equal(await decision(), "allow");
      assert.equal(await card.count(), 0);
    }
    // The repair planned anew: every contractor has its card again, and an Allow is for once.
    await page.evaluate(async () => {
      const { Board } = await import("/js/board.js");
      const { repair } = await import("/js/page.js");
      Board.plan(repair.building, repair.violation);
    });
    await giveLimit();
    assert.deepEqual(await approvals(), { runtime: [], page: false });
    await ask("localhost:18082");
    await card.locator('[data-d="each"]').press("Enter"); // an Allow for one of them
    await card.locator('[data-d="allow"]').press("Enter");
    assert.equal(await decision(), "allow");
    await ask("localhost:18082");
    await card.locator('[data-d="decline"]').press("Enter");
    assert.equal(await decision(), "decline");
    assert.deepEqual(await approvals(), { runtime: [], page: false });
    console.log("PASS: live card stays actionable until answered, Allow all 3 is for step 1 of its plan and not of the next one, and one-time Allow is not retained");

    // Complete the same flow with a real step, starting while its entry data is loading.
    let releaseRecording;
    let recordingRequested;
    const recordingGate = new Promise(resolve => { releaseRecording = resolve; });
    const requested = new Promise(resolve => { recordingRequested = resolve; });
    const recordingPath = "**/data/example-run.json";
    await page.route(recordingPath, async route => {
      recordingRequested();
      await recordingGate;
      await route.fallback();
    });
    await page.goto(plan.href);
    await testMode();
    await page.locator("#board:not([hidden])").waitFor();
    await giveLimit();
    const beforeStep = router.calls().length;
    await entry();
    await requested;
    await page.locator("[data-step='1']").press("Enter");
    await page.locator(".ns-inputbar[data-turn-active=true]").waitFor({ state: "attached" });
    const first = page.locator('.consent[data-asks="larkspur"]');
    await first.waitFor({ state: "visible" });
    const response = page.waitForResponse(recordingPath);
    releaseRecording();
    await (await response).finished();
    assert.equal(await active(), null);
    await first.locator('[data-d="decline"]').press("Enter"); // a no to all three
    await shown();
    assert.equal(await page.locator(".ns-inputbar").getAttribute("data-turn-active"), "false");
    assert.ok(router.calls().length > beforeStep);
    assert.equal(await page.locator("#board").getAttribute("data-booked"), "");
    assert.deepEqual(await approvals(), { runtime: [], page: false });
    await page.locator("#leave-example").press("Enter");
    await hidden();
    assert.match(await page.locator('[data-party="larkspur"] .party-note').innerText(), /Declined/);
    await page.unroute(recordingPath);
    console.log("PASS: a live step started during recording load finishes first, with both declines and no reservation");

    // A BYOK catalog refusal updates the settings hint, without adding a chat bubble.
    await page.evaluate(({ model, router }) => {
      localStorage.setItem("nsweb-byok-profiles-v1", JSON.stringify({ version: 1, selectedId: "local",
        profiles: [{ id: "local", name: "Local fixture", key: "local-fixture", model, router }] }));
    }, { model: MODEL, router: router.url });
    await page.reload();
    await page.waitForFunction(() => document.body.dataset.key === "set");
    await page.locator("#board:not([hidden])").waitFor();
    await giveLimit();
    const catalog = "**/v1/models";
    const beforeCatalog = router.calls().length;
    for (const [first, second] of [["[data-step='1']", "#ns-apply"], ["#ns-apply", "#ns-send"]]) {
      let releaseCatalog;
      const catalogGate = new Promise(resolve => { releaseCatalog = resolve; });
      let catalogCalls = 0;
      await page.route(catalog, async route => {
        if (route.request().method() !== "GET") return route.fallback();
        catalogCalls += 1;
        await catalogGate;
        await route.fulfill({ json: { data: [{ id: "only-other-model" }] }, headers: { "Access-Control-Allow-Origin": "*" } });
      });
      try {
        await openChat();
        await draft.fill("Wait for the active catalog lookup");
        const requested = page.waitForRequest(request => new URL(request.url()).pathname === "/v1/models" && request.method() === "GET");
        await page.locator(first).dispatchEvent("click");
        await requested;
        await page.locator(second).dispatchEvent("click");
        await entry();
        assert.equal(await active(), null);
        releaseCatalog();
        await shown();
        assert.equal(router.calls().length, beforeCatalog);
        assert.equal(catalogCalls, 1);
        await page.locator("#leave-example").press("Enter");
        await hidden();
        assert.match(await page.locator("#ns-profile-hint").textContent(), /is not published by this upstream/);
      } finally {
        releaseCatalog();
        await page.unroute(catalog);
      }
    }
    await openChat();
    await draft.fill("Live after the catalog responds");
    await draft.press("Enter");
    await page.locator(".ns-msg.user").waitFor();
    await page.locator(".ns-inputbar[data-turn-active=false]").waitFor({ state: "attached" });
    assert.equal(router.calls().length, beforeCatalog + 1);
    assert.deepEqual(await approvals(), { runtime: [], page: false });
    console.log("PASS: Send and Save do not overlap, a catalog refusal unblocks the example, and live chat can send again");

    // Keep the solver open across the hash change and check what Exit restores.
    const savedBooking = { reference: "LKB-000001", receiptSha256: "a".repeat(64),
      window: "2026-12-16T10:00", party: "larkspur" };
    await page.evaluate(async savedBooking => {
      const { Board } = await import("/js/board.js");
      const { repair } = await import("/js/page.js");
      Board.booked = savedBooking;
      const wait = new Promise(resolve => { window.finishLimit = resolve; });
      const original = repair.setOwnerLimit.bind(repair);
      repair.setOwnerLimit = async value => {
        await wait;
        return original(value);
      };
    }, savedBooking);
    await giveLimit("413");
    await entry();
    assert.equal(await active(), null);
    await page.evaluate(() => window.finishLimit());
    await shown();
    await page.locator("#leave-example").press("Enter");
    await hidden();
    assert.equal(await page.locator("#owner-limit").inputValue(), "413");
    const restored = await page.evaluate(async () => (await import("/js/board.js")).Board.booked);
    assert.deepEqual(restored, savedBooking);
    console.log("PASS: a pending live limit calculation completes before entry and its retained booking survives Exit");

    // Nothing the visitor does leaves Send, the step buttons or Save and start silent for more
    // than 30 seconds. Each case starts on a fresh page and reports on its own.
    const QUIET_MAX_MS = 30_000;
    const quiet = async (name, run) => {
      const errors = pageErrors.length;
      const deniedBefore = denied.length;
      try {
        await run();
        assert.equal(pageErrors.length, errors, "the page reported errors");
        assert.equal(denied.length, deniedBefore, "the page asked other origins");
        console.log(`PASS: ${name}`);
      } catch (error) {
        process.exitCode = 1;
        console.log(`FAIL: ${name}: ${String(error.message).split("\n")[0]}`);
      }
      if (pageErrors.length > errors) console.log(`INFO: page errors in the case: ${pageErrors.splice(errors).join(" | ")}`);
      if (denied.length > deniedBefore) console.log(`INFO: requests stopped in the case: ${denied.splice(deniedBefore).join(" | ")}`);
      // Leaving the page cancels what a case left waiting (a held model list, a step's turn at a
      // card): what the browser reports for that is not the page's.
      await page.goto("about:blank");
      await page.waitForTimeout(500);
      if (pageErrors.length > errors) console.log(`INFO: on leaving the page: ${pageErrors.splice(errors).join(" | ")}`);
    };
    // The settings are stored on a page that has finished loading, then the case's page opens.
    const settled = () => page.waitForFunction(() => document.body.dataset.ready === "1" && document.body.dataset.key);
    const withKey = async (href) => {
      await page.goto(site.origin);
      await settled();
      await page.evaluate(({ model, router }) => {
        localStorage.setItem("nsweb-byok-profiles-v1", JSON.stringify({ version: 1, selectedId: "local",
          profiles: [{ id: "local", name: "Local fixture", key: "local-fixture", model, router }] }));
      }, { model: MODEL, router: router.url });
      await page.goto(href);
      await page.waitForFunction(() => document.body.dataset.key === "set");
    };
    // A message the visitor sends shows in the chat within ms, and its turn ends.
    const sends = async (text, ms) => {
      await openChat();
      await draft.fill(text);
      await draft.press("Enter");
      await page.locator(".ns-msg.user", { hasText: text }).waitFor({ timeout: ms });
      await page.locator(".ns-inputbar[data-turn-active=false]").waitFor({ state: "attached", timeout: 30_000 });
    };
    const sse = (text) => [
      { id: "fixture", object: "chat.completion.chunk", model: MODEL, choices: [{ index: 0, delta: { role: "assistant", content: text }, finish_reason: "stop" }] },
      { id: "fixture", object: "chat.completion.chunk", model: MODEL, choices: [], usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 } },
    ].map(chunk => `data: ${JSON.stringify(chunk)}\n\n`).join("") + "data: [DONE]\n\n";
    const catalogGet = request => new URL(request.url()).pathname === "/v1/models" && request.method() === "GET";
    // The first model list request waits for gate(), then answers as the router does; any later one goes to the router.
    const holdCatalog = async (gate) => {
      let held = 0;
      await page.route(catalog, async route => {
        if (!catalogGet(route.request()) || held++) return route.fallback();
        await gate();
        await route.fulfill({ json: { data: [{ id: MODEL }] }, headers: { "Access-Control-Allow-Origin": "*" } }).catch(() => {});
      });
    };

    await quiet("a widget's Submit that the browser stops for an empty required field leaves Send working", async () => {
      await withKey(site.origin);
      const form = { version: 1, components: [{ kind: "form", id: "unit", title: "Your apartment",
        schema: { type: "object", properties: { unit: { type: "string", title: "Apartment" } }, required: ["unit"] } }] };
      await page.route("**/v1/chat/completions", route => route.fulfill({ status: 200,
        headers: { "Content-Type": "text/event-stream", "Access-Control-Allow-Origin": "*" },
        body: sse(`Which apartment?\n\n\`\`\`cruse-ui\n${JSON.stringify(form)}\n\`\`\``) }), { times: 1 });
      await sends("Show the apartment form", 5000);
      const submit = page.locator(".ns-widget .ns-w-form button[type=submit]");
      await submit.waitFor();
      const before = await page.locator(".ns-msg.user").count();
      await submit.click();
      assert.equal(await page.locator(".ns-msg.user").count(), before);
      await sends("Send after the stopped form", 5000);
    });

    // What the page did, with the time: each change of the turn and of the example run.
    const watchPage = () => page.evaluate(() => {
      window.seen = [];
      const bar = document.querySelector(".ns-inputbar");
      new MutationObserver(() => window.seen.push({ turn: bar.dataset.turnActive, t: Date.now() }))
        .observe(bar, { attributes: true, attributeFilter: ["data-turn-active"] });
      new MutationObserver(() => window.seen.push({ example: document.body.dataset.example ?? null, t: Date.now() }))
        .observe(document.body, { attributes: true, attributeFilter: ["data-example"] });
    });
    const spans = (list, key, on) => {
      const out = [];
      let from = null;
      for (const e of list.filter(e => key in e)) {
        if (e[key] === on && from == null) from = e.t;
        else if (e[key] !== on && from != null) {
          out.push([from, e.t]);
          from = null;
        }
      }
      if (from != null) out.push([from, Infinity]);
      return out;
    };
    const turnStarts = async () => (await page.evaluate(() => window.seen)).filter(e => e.turn === "true").length;
    // The model calls the router got while the example run played, and whether the run played
    // while a live turn was under way.
    const duringExample = async () => {
      const list = await page.evaluate(() => window.seen);
      const playing = spans(list, "example", "on");
      const turns = spans(list, "turn", "true");
      return {
        calls: router.calls().filter(c => playing.some(([a, b]) => c.t >= a && c.t <= b)).length,
        overTurn: playing.some(([a, b]) => turns.some(([c, d]) => a < d && c < b)),
        opened: playing[0]?.[0] ?? null,
      };
    };
    const messages = () => page.locator(".ns-msg.user").count();
    const warnings = () => page.evaluate(() => [...document.querySelectorAll(".ns-msg.bot")].filter(m => m.textContent.trim().startsWith("⚠")).length);
    const declineStep1 = async () => {
      await page.locator('.consent[data-asks="larkspur"] [data-d="decline"]').press("Enter");
      await page.locator(".ns-inputbar[data-turn-active=false]").waitFor({ state: "attached" });
    };
    const stepOnPlan = async () => {
      await withKey(plan.href);
      await page.locator("#board:not([hidden])").waitFor();
      await giveLimit();
      await watchPage();
    };
    // Step 1 pressed while its model list does not come for 60 seconds: the step's message is
    // in the chat at the latest 25 seconds after the press, it goes out once, and the late list
    // starts nothing.
    const lateList = async (hold) => {
      await stepOnPlan();
      const asked = page.waitForRequest(catalogGet);
      await hold();
      await page.locator("[data-step='1']").click();
      await asked;
      const pressed = Date.now();
      // The chat stays folded on a step: the message is in it, not in sight.
      await page.locator('.ns-msg.user[data-step-message="1"]').waitFor({ state: "attached", timeout: 25_000 - (Date.now() - pressed) });
      const out = Date.now() - pressed;
      await declineStep1();
      const calls = router.calls().length;
      await page.waitForTimeout(Math.max(0, pressed + 65_000 - Date.now()));
      assert.equal(await messages(), 1);
      assert.equal(await turnStarts(), 1);
      assert.equal(router.calls().length, calls);
      assert.equal(await warnings(), 0);
      console.log(`INFO: the step's message was in the chat ${(out / 1000).toFixed(1)} s after the press`);
    };

    await quiet("a model list that does not answer for 60 seconds: the step goes out within 25 seconds, once", async () => {
      try {
        await lateList(() => holdCatalog(() => new Promise(resolve => setTimeout(resolve, 60_000))));
      } finally {
        await page.unroute(catalog);
      }
    });

    await quiet("a model list whose headers come and body does not for 60 seconds: the step goes out within 25 seconds, once", async () => {
      try {
        await lateList(() => router.control({ catalogBodyMs: 60_000 }));
      } finally {
        await router.control({ catalogBodyMs: null });
      }
    });

    await quiet("Save and start with a settings line the page does not know leaves Send working", async () => {
      const known = "API key is required. Paste your key above to continue.";
      const unknown = "Paste a key from your provider to go on.";
      await page.route("**/runtime/ui.js", async route => {
        const response = await route.fetch();
        const body = await response.text();
        assert.ok(body.includes(known));
        await route.fulfill({ response, body: body.replaceAll(known, unknown) });
      });
      try {
        await page.goto(site.origin);
        await settled();
        await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
        await page.reload();
        await testMode();
        await page.locator("#settings-panel").evaluate(panel => { panel.open = true; });
        await page.locator("#ns-key").fill("");
        await page.locator("#ns-apply").click();
        await page.locator("#ns-profile-hint.warn", { hasText: unknown }).waitFor();
        await sends("Send after Save and start stopped", 5000);
      } finally {
        await page.unroute("**/runtime/ui.js");
      }
    });

    // Step 1 pressed while its model list is held until the case lets it go, and the example run
    // asked for enterAt after the press: the run does not play while the live step is under way
    // or reaches the model, the step goes out once, and the late list starts nothing.
    const exampleWhileListed = async (enterAt) => {
      await stepOnPlan();
      let release;
      const released = new Promise(resolve => { release = resolve; });
      await holdCatalog(() => released);
      try {
        const asked = page.waitForRequest(catalogGet);
        await page.locator("[data-step='1']").click();
        await asked;
        const pressed = Date.now();
        await page.waitForTimeout(enterAt);
        await entry();
        await page.waitForTimeout(1000);
        const playingAtEntry = await active() === "on";
        await page.locator('.ns-msg.user[data-step-message="1"]').waitFor({ state: "attached", timeout: Math.max(1000, pressed + 25_000 - Date.now()) });
        const started = (await page.evaluate(() => window.seen)).find(e => e.turn === "true")?.t ?? null;
        const before = { messages: await messages(), turns: await turnStarts() };
        release();
        await page.waitForTimeout(3000);
        assert.deepEqual({ messages: await messages(), turns: await turnStarts() }, before);
        await declineStep1();
        // With the live turn over the example run opens; it gets nothing from the model.
        await shown();
        await page.waitForTimeout(3000);
        const during = await duringExample();
        assert.equal(await messages(), 1);
        assert.equal(await turnStarts(), 1);
        assert.equal(during.calls, 0);
        assert.equal(during.overTurn, false);
        assert.equal(await warnings(), 0);
        console.log(`INFO: example run ${playingAtEntry ? "opened" : "waited"} when asked ${enterAt / 1000} s after the press; `
          + `the turn started ${started ? ((started - pressed) / 1000).toFixed(1) : "?"} s after the press; the run opened ${((during.opened - pressed) / 1000).toFixed(1)} s after it`);
      } finally {
        release();
        await page.unroute(catalog);
      }
    };

    await quiet("the example run asked 31 seconds after a step whose model list is held: no model call while it plays, one turn", async () => {
      await exampleWhileListed(QUIET_MAX_MS + 1000);
    });

    await quiet("the example run asked 10 seconds after a step whose model list is held: it waits for the live turn, no model call while it plays, one turn", async () => {
      await exampleWhileListed(10_000);
    });

    // The board's own hold: a press held with no turn is let go after 30 seconds. Firefox up to 158
    // may fire a timer late by up to an eighth of its delay, together with a later one of the same
    // process (ComputeAcceptableFiringDelay in its xpcom/threads/TimerThread.cpp): there by 33.75 s.
    const timerLateMs = browserName === "firefox" ? QUIET_MAX_MS / 8 : 0;
    await quiet("a hold with no turn lets go by itself after 30 seconds: Send works and the example run opens", async () => {
      for (const flag of ["chatStarting", "applyingProvider"]) {
        await page.goto(site.origin);
        await settled();
        await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
        await page.reload();
        await testMode();
        const held = (value) => page.evaluate(async ({ flag, value }) => {
          const { Board } = await import("/js/board.js");
          if (value) Board.holdStart(flag);
          return [Board[flag], Board.liveBusy];
        }, { flag, value });
        assert.deepEqual(await held(true), [true, true]);
        await page.waitForTimeout(QUIET_MAX_MS - 1000);
        assert.deepEqual(await held(false), [true, true]);
        await page.waitForTimeout(2000 + timerLateMs);
        assert.deepEqual(await held(false), [false, false]);
        await sends(`Send after the board let ${flag} go`, 5000);
        await entry();
        await shown();
        await page.locator("#leave-example").press("Enter");
        await hidden();
      }
    });
  }
  // With an Allow the board reads the file of that contractor's site, its price list and keys, and nothing else of it here.
  const files = ["localhost:18081", "localhost:18082"].map(host => `http://${host}/.well-known/accord-party.json`);
  assert.deepEqual(denied.filter(url => !files.includes(url)), []);
  assert.deepEqual(pageErrors, []);
  console.log(`INFO: lines about the pages' Content-Security-Policy or Trusted Types in the console: ${policyLines.length}`);
  assert.deepEqual(policyLines, []);
  await context.close();
} finally {
  await browser?.close();
  await site.close();
  await router.close();
}

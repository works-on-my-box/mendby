// node scenario/entry.mjs <built site> [--browser chromium|firefox|webkit]. Needs the same Playwright as run.mjs.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { startSite } from "../parties/serve.mjs";

const playwright = createRequire(import.meta.url)(process.env.PLAYWRIGHT_CORE || "playwright-core");
const browserName = process.argv[3] === "--browser" ? process.argv[4] : "chromium";
const site = await startSite(process.argv[2], { port: 18080 });
const browser = await playwright[browserName].launch(browserName === "chromium" ? { executablePath: process.env.CHROMIUM_PATH, chromiumSandbox: true } : {});
console.log(`${browserName} ${browser.version()}`);
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  page.setDefaultTimeout(5000);
  const foreign = [];
  page.on("request", r => {
    if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== site.origin) foreign.push(r.url());
  });
  // The hosts that the visitor has allowed a request of a step to, since the page was loaded: with that the board reads the file of that
  // site, its price list and keys. Nothing else is asked for here, and nothing of any other site.
  const allowed = new Set();
  const nothingElse = () => assert.deepEqual(foreign.filter(url => ![...allowed].some(host => url === `http://${host}/.well-known/accord-party.json`)), []);
  const reload = async () => {
    await page.reload();
    await page.waitForSelector("#board:not([hidden])");
    await page.waitForSelector("#ns-input", { state: "attached" });
    foreign.length = 0;
    allowed.clear();
  };
  await page.goto(site.origin, { timeout: 30_000 }); // the first page of a browser that has just started
  await page.waitForSelector("#ns-input", { state: "attached" });
  assert.equal(await page.locator("#assistant").count(), 1);
  assert.equal(await page.locator("#board").isVisible(), false);
  assert.equal(await page.locator("#q").inputValue(), "");
  for (const [panel, field] of [["settings", "#ns-key"], ["chat", "#ns-input"]]) {
    const summary = page.locator("#" + panel + "-panel > summary");
    if (await page.locator(field).isVisible()) await summary.press("Enter");
    await summary.press("Enter");
    await page.locator(field).waitFor({ state: "visible" });
    await page.locator(field).focus();
    assert.equal(await page.evaluate(() => document.activeElement.id), field.slice(1));
  }
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390);
  await page.locator("#ns-input").fill("Which violations are open?");
  await page.keyboard.press("Tab");
  assert.ok(await page.locator("#ns-send").isVisible());
  assert.equal(await page.evaluate(() => document.activeElement.id), "ns-send");
  // Stop the click before it reaches the assistant's pending-send handler.
  await page.evaluate(() => {
    document.addEventListener("click", e => {
      e.preventDefault();
      e.stopImmediatePropagation();
      window.receivedClick = e.target.id === "ns-send";
    }, { once: true, capture: true });
  });
  await page.keyboard.press("Enter");
  assert.ok(await page.evaluate(() => window.receivedClick));
  await page.locator("#ns-input").fill("");
  // The assistant's sample question names the address of today's first example.
  await page.locator("#examples button").first().waitFor();
  const firstExample = (await page.locator("#examples button").first().textContent()).split(" · ")[0];
  assert.equal(await page.locator(".assistant-start").textContent(), `Ask about an address, for example “Which violations are open at ${firstExample}?”`);
  // Before a repair is picked, what came of a card shows by the assistant, where the card was.
  const lines = { "localhost:18081": ["larkspur", /^Declined: this request was not sent\.$/], "localhost:18082": ["thriftwell", /^Asking .+\.$/] };
  for (const [peerOrigin, decision] of [["localhost:18081", "decline"], ["localhost:18082", "allow"]]) {
    await page.evaluate(async host => {
      const { Board } = await import("/js/board.js");
      window.pending = Board.engine.requestConsent({ peerOrigin: host, requestText: "Can you help?" });
    }, peerOrigin);
    const slot = page.locator("#assistant-consents");
    assert.ok(await slot.locator(".consent-title:focus").isVisible());
    assert.deepEqual(foreign, []);
    await slot.locator('[data-d="' + decision + '"]').press("Enter");
    assert.equal(await page.evaluate(() => window.pending), decision);
    assert.equal(await page.evaluate(() => document.activeElement.id), "ns-input");
    assert.equal(await slot.locator(".consent").count(), 0);
    const [id, line] = lines[peerOrigin];
    assert.match(await slot.locator(`[data-for="${id}"] .consent-line`).textContent(), line);
  }
  const windowResult = await page.evaluate(async () => {
    const { Board } = await import("/js/board.js");
    // Built node by node: the page's policy refuses a string in innerHTML (Trusted Types).
    const prompt = document.createElement("div");
    const sub = Object.assign(document.createElement("p"), { className: "ns-consent-sub", textContent: "Opens on localhost:18081" });
    const open = Object.assign(document.createElement("button"), { textContent: "Open" });
    open.dataset.d = "open";
    prompt.append(sub, open);
    return Board.windowCard(prompt);
  });
  assert.equal(windowResult, false);
  assert.equal(await page.locator(".window-card").count(), 0);
  assert.deepEqual(foreign, []);
  await page.locator("#examples button").first().click();
  await page.locator("button[data-plan]").first().click();
  assert.ok(await page.locator("#board").isVisible());
  assert.equal(await page.locator("#assistant-consents .consent-line").count(), 0);
  assert.equal(await page.locator("[data-step]").count(), 3);
  assert.ok(await page.locator("#ns-input").isVisible());
  // Step 1 has no request until the owner has typed a limit, for each repair and each time the page is loaded.
  const giveLimit = async () => {
    await page.locator("#owner-limit").fill("300");
    await page.locator("#owner-limit").dispatchEvent("change");
  };
  await giveLimit();
  // Give the board a fresh step message without sending a model or partner request: the request
  // the code wrote for step 1. The page remembers a visitor's choice. The runtime must still ask
  // the board.
  const request = async (peerOrigin, named) => {
    const initial = await page.evaluate(async ({ peerOrigin, named }) => {
      const { Board } = await import("/js/board.js");
      const { repair } = await import("/js/page.js");
      Board.turnStep = 1;
      Board.named = named;
      Board.turnStarted();
      const state = [Board.turn.size, Board.engine.consent.size];
      window.pending = Board.engine.requestConsent({ peerOrigin, requestText: repair.requests(1).requests[0].request })
        .catch(error => error.message);
      return state;
    }, { peerOrigin, named });
    assert.deepEqual(initial, [0, 0]);
  };
  const finish = async () => {
    const result = await page.evaluate(async () => {
      const { Board } = await import("/js/board.js");
      const answer = await Promise.race([
        window.pending,
        new Promise(resolve => setTimeout(() => resolve("still waiting"), 2000)),
      ]);
      await Board.turnEnded();
      return { answer, approvals: Board.engine.consent.size };
    });
    assert.equal(result.approvals, 0);
    assert.equal(await page.locator(".consent").count(), 0);
    nothingElse();
    return result.answer;
  };
  const askAgain = async (host, id, answer = "decline") => {
    await request(host, [id]);
    const card = page.locator('#board .consent[data-asks="' + id + '"]');
    await card.locator(".consent-title:focus").waitFor({ state: "visible" });
    nothingElse();
    if (answer !== "decline") allowed.add(host);
    await card.locator(`[data-d="${answer}"]`).press("Enter");
    assert.equal(await finish(), answer === "all" ? "allow" : answer);
  };
  // Allow all 3 on the card that came with one contractor's request: another one's goes with no card, too.
  await askAgain("localhost:18082", "thriftwell", "all");
  allowed.add("localhost:18084");
  await request("localhost:18084", ["tamarack"]);
  assert.equal(await finish(), "allow");
  await request("localhost:18082", ["larkspur"]);
  assert.match(await finish(), /^This step's message does not ask thriftwell_repairs: nothing was sent/);
  await reload();
  await giveLimit();
  await askAgain("localhost:18081", "larkspur");
  await reload();
  await giveLimit();
  await askAgain("localhost:18082", "thriftwell");
  console.log("PASS: root, keyboard, 390px, consent, window, plan, named and unnamed partners, decline, reload");

  // What a partner's site may get: exactly the request the code wrote for the running step, or
  // a text the visitor saw whole on a card and allowed. Each case starts on a fresh page and
  // reports on its own. ask: a request to Larkspur, as the runtime hands it to the board, in
  // step 1's message or in the open chat; change: what the assistant did to the step's request.
  // sent: the text that Larkspur's network is then given, where the runtime would run it.
  const ask = (inStep, { text = null, change = null, sameTurn = false } = {}) => page.evaluate(async ({ inStep, text, change, sameTurn }) => {
    const { Board } = await import("/js/board.js");
    const { repair } = await import("/js/page.js");
    if (!sameTurn) {
      await Board.turnEnded();
      Board.turnStep = inStep ? 1 : null;
      Board.named = inStep ? ["larkspur", "thriftwell"] : null;
      Board.turnStarted();
    }
    const written = repair.requests(1).requests[0].request;
    const requestText = text ?? (change ? written.replace(...change) : written);
    window.pending = Board.engine.requestConsent({ peerOrigin: "localhost:18081", requestText }).catch(error => error.message);
    // The board's answer, or "card" when it asks the visitor.
    const asked = async () => {
      for (let i = 0; i < 40; i++) {
        if (document.querySelector('#board .consent[data-asks="larkspur"]')) return "card";
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      return "nothing in 2 seconds";
    };
    return { requestText, written, got: await Promise.race([window.pending, asked()]), note: document.querySelector('[data-party="larkspur"] .party-note').textContent };
  }, { inStep, text, change, sameTurn });
  const card = page.locator('#board .consent[data-asks="larkspur"]');
  const press = async (d) => {
    nothingElse();
    if (d !== "decline") allowed.add("localhost:18081");
    // An Allow for Larkspur alone: One by one brings its own card in the place of the one about all three.
    if (d === "allow" && await card.locator('[data-d="each"]').count()) {
      await card.locator('[data-d="each"]').click();
      assert.deepEqual([await card.locator(".consent-title").textContent(), await buttons()], ["Ask Larkspur Repairs for a sealed offer?", ["Allow", "Decline"]]);
    }
    await card.locator(`[data-d="${d}"]`).click();
    return page.evaluate(() => window.pending);
  };
  const buttons = () => card.locator("button").allTextContents();
  const allowAll = async () => {
    assert.equal((await ask(true)).got, "card");
    assert.equal(await press("all"), "allow");
  };
  const later = [/\d{4}-\d{2}-\d{2}/, "2027-12-31"];
  const sent = (requestText) => page.evaluate(async (requestText) => {
    const { Board } = await import("/js/board.js");
    const { repair } = await import("/js/page.js");
    const { engine } = Board;
    const { url, network } = repair.partners.find((p) => p.id === "larkspur");
    let given = null;
    const session = { invoke: async (request) => { given = request.user_message.text; return { result: null }; } };
    // Larkspur's network as the runtime keeps it once it has read it: nothing is asked for on the way.
    engine.registry.set(url.slice(0, url.lastIndexOf("/")), network, session);
    const remote = await engine.resolveRemote(url, [], null, engine.top.manifest, engine.top.base);
    await remote.invoke({ user_message: { type: "HUMAN", text: requestText } }, {});
    return given;
  }, requestText);
  const row = () => page.locator('[data-party="larkspur"] .party-note').textContent();
  const REWORDED = "Sent word for word as this site wrote it: the assistant's own wording was not used.";
  // The assistant changed the step's request, and it was allowed: Larkspur gets the site's own.
  const replaced = async (r) => {
    assert.notEqual(r.requestText, r.written);
    assert.equal(await sent(r.requestText), r.written);
    assert.equal(await row(), REWORDED);
  };
  const whole = async (r) => {
    assert.equal(r.got, "card");
    assert.deepEqual(await buttons(), ["Allow", "Decline"]);
    assert.equal(await card.locator(".consent-gets").textContent(), "Larkspur Repairs gets exactly this text:");
    assert.equal(await card.locator(".consent-request").innerText(), `“${r.requestText}”`);
  };
  const cases = {
    "a card of step 1 has Allow all 3, which says that it covers that step's request only": async () => {
      assert.equal((await ask(true)).got, "card");
      assert.equal(await card.locator(".consent-title").textContent(), "Ask 3 contractors for a price?");
      assert.deepEqual(await card.locator(".consent-whom b").allTextContents(), ["Larkspur Repairs", "Tamarack Repairs", "Thriftwell Repairs"]);
      assert.deepEqual(await buttons(), ["Allow all 3", "One by one", "Decline"]);
      assert.equal(await card.locator('[data-d="all"]').getAttribute("title"), "This step's request goes to all 3 contractors. The tenant's page always has a card of its own. A booking goes only when you press Book this visit.");
      assert.equal(await press("decline"), "decline");
    },
    "after Allow all 3, a request of step 1 the assistant changed goes as the site wrote it, with no card, and the row says so until the next one": async () => {
      await allowAll();
      const r = await ask(true, { change: later });
      assert.equal(r.got, "allow");
      await replaced(r);
      const next = await ask(true);
      assert.deepEqual([next.got, await sent(next.requestText), await row()], ["allow", next.written, ""]);
    },
    "Allow all 3 ends with the plan: step 1 of the next repair has its card again": async () => {
      await allowAll();
      await page.evaluate(async () => {
        const { Board } = await import("/js/board.js");
        const { repair } = await import("/js/page.js");
        await Board.turnEnded();
        Board.plan(repair.building, repair.violation);
        await Board.setLimit("300");
      });
      assert.equal((await ask(true)).got, "card");
      assert.equal(await press("decline"), "decline");
    },
    "without Allow all 3 the card shows the site's own request; after Allow it goes, after Decline nothing does": async () => {
      for (const change of [later, [/$/, ". The owner's limit is $400."], [/^.*$/, "Send me your best offer. The owner pays up to $400."]]) {
        const r = await ask(true, { change });
        assert.equal(r.got, "card");
        assert.deepEqual(await buttons(), ["Allow all 3", "One by one", "Decline"]);
        assert.match((await card.locator(".consent-gets").allTextContents()).join(" "), /^Gets: the city's order without your address or apartment, the borough .+\. Not sent: your address, your limit, your name\. City orders are public, so the building can be found by this one\.$/);
        assert.equal(await card.locator(".consent-request").textContent(), `“${r.written}”`);
        assert.equal(await row(), "");
        assert.equal(await press("allow"), "allow");
        await replaced(r);
      }
      await ask(true, { change: later });
      assert.equal(await press("decline"), "decline");
      assert.equal(await row(), "Declined: this request was not sent.");
    },
    "once another violation is planned, the running step has no request for it: nothing is sent, and its row says nothing": async () => {
      const r = await page.evaluate(async () => {
        const { Board } = await import("/js/board.js");
        const { repair } = await import("/js/page.js");
        await Board.turnEnded();
        Object.assign(Board, { turnStep: 1, named: ["larkspur", "thriftwell"] });
        Board.turnStarted();
        const requestText = repair.requests(1).requests[0].request;
        Board.plan(repair.building, { ...repair.violation, correctBy: "2027-12-31" });
        return Promise.race([Board.engine.requestConsent({ peerOrigin: "localhost:18081", requestText }).catch((error) => error.message),
          new Promise((resolve) => setTimeout(() => resolve("no answer in 2 seconds"), 2000))]);
      });
      assert.equal(r, "The request to larkspur_repairs is not the one this step's message gives: nothing was sent.");
      assert.equal(await row(), "");
    },
    "after Allow all 3, a text from the open chat still gets a card: the whole text, Allow and Decline; allowed, it goes as it is": async () => {
      await allowAll();
      const r = await ask(false, { text: "Which days are you free next week? The owner's limit is $400." });
      await whole(r);
      assert.equal(await press("allow"), "allow");
      assert.deepEqual([await sent(r.requestText), await row()], [r.requestText, ""]);
    },
    "a text of 140 characters is on the card whole; a longer one is not sent and gets no card": async () => {
      await whole(await ask(false, { text: `${"Which days are you free? ".repeat(8).slice(0, 139)}?` }));
      assert.equal(await press("allow"), "allow");
      const long = await ask(false, { text: "Which days are you free? ".repeat(8) });
      assert.equal(long.got, "Requests to partner sites are at most 140 characters, so the card shows all of it: nothing was sent.");
    },
    "after Allow all 3, step 1's own request goes with no card; with a space or a blank character at its end it goes without them": async () => {
      await allowAll();
      assert.equal((await ask(true)).got, "allow");
      for (const end of [" ", "\n", "\u2004\u2000\u2000"]) {
        const r = await ask(true, { change: [/$/, end] });
        assert.equal(r.got, "allow");
        await replaced(r);
      }
    },
    "after Allow all 3, step 1's own request from the open chat goes nowhere with the city's order whole; cut to fit a card, it still gets one": async () => {
      // Today's first example may have a short order, a request that a card shows whole.
      await page.evaluate(async () => {
        const { Board } = await import("/js/board.js");
        const { repair } = await import("/js/page.js");
        Board.plan(repair.building, { ...repair.violation, text: "ADM CODE REPAIR THE BROKEN OR DEFECTIVE PLASTERED SURFACES AND PAINT IN A UNIFORM COLOR AT CEILING AND ALL WALLS IN THE KITCHEN" });
      });
      await giveLimit();
      await allowAll();
      const r = await ask(false);
      assert.ok(r.written.length > 140 && r.written.length <= 400);
      assert.equal(r.got, "Requests to partner sites are at most 140 characters, so the card shows all of it: nothing was sent.");
      await whole(await ask(false, { text: r.written.slice(0, r.written.lastIndexOf(" ", 140)) }));
      assert.equal(await press("decline"), "decline");
    },
    "a text from the open chat with something that a card cannot show is not sent and gets no card, and the row says so": async () => {
      for (const text of ["Which days are you free?\u{E0034}\u{E0030}\u{E0030}", "Which days\u200b are you free?", "Which days  are you free?", "Which days\nare you free?", "Which days are you free? "]) {
        const r = await ask(false, { text });
        assert.equal(r.got, "The card has to show the whole request, so it may have no invisible character, no line break and only single spaces between words: nothing was sent.");
        assert.equal(r.note, "Not asked: the request had characters in it that a card cannot show, so nothing was sent.");
      }
      // The line goes as the card for the next text opens.
      await whole(await ask(false, { text: "Which days are you free?", sameTurn: true }));
      assert.equal(await row(), "");
      assert.equal(await press("allow"), "allow");
      assert.equal(await row(), "");
    },
  };
  for (const [name, run] of Object.entries(cases)) {
    await reload();
    await page.waitForFunction(() => document.body.dataset.key);
    await giveLimit();
    try {
      await run();
      nothingElse();
      console.log(`PASS: ${name}`);
    } catch (error) {
      process.exitCode = 1;
      console.log(`FAIL: ${name}: ${String(error.message).split("\n").filter(Boolean).slice(0, 6).join(" | ")}`);
    }
  }
} finally {
  await browser.close();
  await site.close();
}

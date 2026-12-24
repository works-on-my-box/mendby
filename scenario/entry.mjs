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
    if (/^https?:/.test(r.url()) && new URL(r.url()).origin !== site.origin) foreign.push(new URL(r.url()).origin);
  });
  await page.goto(site.origin);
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
  // The assistant's sample question names today's first example building.
  await page.waitForFunction(() => document.body.dataset.ready === "1");
  const firstExample = (await page.locator("#examples button").first().textContent()).trim();
  assert.equal(await page.locator(".assistant-start").textContent(), `Ask about an address, for example “Which violations are open at ${firstExample}?”`);
  // Before a repair is picked, what came of a card shows by the assistant, where the card was.
  const lines = { "localhost:18081": ["larkspur", /^Declined: this site was not contacted\.$/], "localhost:18082": ["thriftwell", /^Asking .+\.$/] };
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
    assert.deepEqual(foreign, []);
    return result.answer;
  };
  const askAgain = async (host, id, answer = "decline") => {
    await request(host, [id]);
    const card = page.locator('#board [data-party="' + id + '"] .consent');
    await card.locator(".consent-title:focus").waitFor({ state: "visible" });
    assert.deepEqual(foreign, []);
    await card.locator(`[data-d="${answer}"]`).press("Enter");
    assert.equal(await finish(), answer === "always" ? "allow" : answer);
  };
  await askAgain("localhost:18082", "thriftwell", "always");
  await request("localhost:18082", ["thriftwell"]);
  assert.equal(await finish(), "allow");
  await request("localhost:18082", ["larkspur"]);
  assert.match(await finish(), /^This step's message does not ask thriftwell_repairs: nothing was sent/);
  await askAgain("localhost:18081", "larkspur");
  await page.reload();
  await page.waitForSelector("#board:not([hidden])");
  await page.waitForSelector("#ns-input", { state: "attached" });
  await askAgain("localhost:18082", "thriftwell");
  console.log("PASS: root, keyboard, 390px, consent, window, plan, named and unnamed partners, decline, reload");

  // What a partner's site may get: exactly the request the code wrote for the running step, or
  // a text the visitor saw whole on a card and allowed. Each case starts on a fresh page and
  // reports on its own. ask: a request to Larkspur, as the runtime hands it to the board, in
  // step 1's message or in the open chat; change: what the assistant did to the step's request.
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
        if (document.querySelector('[data-party="larkspur"] .consent')) return "card";
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      return "nothing in 2 seconds";
    };
    return { requestText, written, got: await Promise.race([window.pending, asked()]), note: document.querySelector('[data-party="larkspur"] .party-note').textContent };
  }, { inStep, text, change, sameTurn });
  const card = page.locator('[data-party="larkspur"] .consent');
  const press = async (d) => {
    await card.locator(`[data-d="${d}"]`).click();
    return page.evaluate(() => window.pending);
  };
  const buttons = () => card.locator("button").allTextContents();
  const always = async () => {
    assert.equal((await ask(true)).got, "card");
    assert.equal(await press("always"), "allow");
  };
  const later = [/\d{4}-\d{2}-\d{2}/, "2027-12-31"];
  const refused = (r) => {
    assert.notEqual(r.requestText, r.written);
    assert.equal(r.got, `The request to larkspur_repairs is not the one this step's message gives: nothing was sent. Send exactly: "${r.written}"`);
    assert.equal(r.note, "Not asked: the assistant changed the request, so nothing was sent. Press step 1 again.");
  };
  const whole = async (r) => {
    assert.equal(r.got, "card");
    assert.deepEqual(await buttons(), ["Allow", "Decline"]);
    assert.equal(await card.locator(".consent-gets").textContent(), "Larkspur Repairs gets exactly this text:");
    assert.equal(await card.locator(".consent-request").innerText(), `“${r.requestText}”`);
  };
  const cases = {
    "a step's card has Always allow, which says that it covers only the step requests": async () => {
      assert.equal((await ask(true)).got, "card");
      assert.deepEqual(await buttons(), ["Allow", "Always allow", "Decline"]);
      assert.equal(await card.locator('[data-d="always"]').getAttribute("title"),
        "Allow this site's own step requests to Larkspur Repairs from now on. Any other message will still ask.");
      assert.equal(await press("decline"), "decline");
    },
    "after Always allow, a step's request the assistant changed goes nowhere: no card, the model is told the exact one, and once it sends that the note is gone": async () => {
      await always();
      refused(await ask(true, { change: later }));
      const again = await ask(true, { sameTurn: true });
      assert.deepEqual([again.got, again.note], ["allow", ""]);
    },
    "without Always allow it goes nowhere either, with no card": async () => {
      refused(await ask(true, { change: [/\.$/, ". The owner's limit is $400."] }));
    },
    "after Always allow, a text from the open chat still gets a card: the whole text, Allow and Decline": async () => {
      await always();
      await whole(await ask(false, { text: "Which days are you free next week? The owner's limit is $400." }));
      assert.equal(await press("decline"), "decline");
    },
    "a text of 140 characters is on the card whole; a longer one is not sent and gets no card": async () => {
      await whole(await ask(false, { text: `${"Which days are you free? ".repeat(8).slice(0, 139)}?` }));
      assert.equal(await press("allow"), "allow");
      const long = await ask(false, { text: "Which days are you free? ".repeat(8) });
      assert.equal(long.got, "Requests to partner sites are at most 140 characters, so the card shows all of it: nothing was sent.");
    },
    "after Always allow, the step's own request goes with no card; with a space or a blank character at its end it goes nowhere": async () => {
      await always();
      assert.equal((await ask(true)).got, "allow");
      for (const end of [" ", "\n", "\u2004\u2000\u2000"]) refused(await ask(true, { change: [/$/, end] }));
    },
    "after Always allow, the step's own request from the open chat still gets a card": async () => {
      await always();
      await whole(await ask(false));
      assert.equal(await press("decline"), "decline");
    },
    "a text from the open chat with something that a card cannot show is not sent and gets no card, and the row says so": async () => {
      for (const text of ["Which days are you free?\u{E0034}\u{E0030}\u{E0030}", "Which days\u200b are you free?", "Which days  are you free?", "Which days\nare you free?", "Which days are you free? "]) {
        const r = await ask(false, { text });
        assert.equal(r.got, "The card has to show the whole request, so it may have no invisible character, no line break and only single spaces between words: nothing was sent.");
        assert.equal(r.note, "Not asked: the request had characters in it that a card cannot show, so nothing was sent.");
      }
    },
  };
  for (const [name, run] of Object.entries(cases)) {
    await page.reload();
    await page.waitForSelector("#board:not([hidden])");
    await page.waitForSelector("#ns-input", { state: "attached" });
    await page.waitForFunction(() => document.body.dataset.key);
    try {
      await run();
      assert.deepEqual(foreign, []);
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

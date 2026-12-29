// Boots the assistant in the page's assistant panel, and puts its consent cards in the
// board's row of the partner being asked. The page keeps working if the assistant fails to load.
// What the assistant runs on (js/access.js): the visitor's provider when a key is set; with no
// key, the site's trial model when the site has one and it can answer now, else nothing yet.
import { Access } from "./js/access.js";
import { Board } from "./js/board.js";
import { Press } from "./js/press.js";
import { SITE_MODEL } from "./js/site-config.js";
import { EnterKey } from "./runtime/enter-key.js";

const GREETING = "Pick a violation and press Plan the repair. Each step asks the partner sites after you allow it; the board shows the result.";

async function start() {
  const status = document.querySelector("#assistant-status");
  const siteBase = new URL("./", import.meta.url).href;
  try {
    const { boot } = await import("./runtime/index.js");
    const { KeyAddress } = await import("./js/key-address.js");
    KeyAddress.forget();
    const booted = await boot("#agent-app", {
      originUrl: siteBase,
      sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
    });
    const engine = booted.engine;
    Board.attach(engine);
    const app = document.querySelector("#agent-app");
    const input = app.querySelector("#ns-input");
    // Before the guard below, so that a press it stops is not taken for a setup being saved.
    KeyAddress.watch(app);
    // Inert handles user focus and input. Capture also stops a delegated click from opening
    // the runtime's provider controls while the example is on.
    const guard = (ev) => {
      const send = ev.type === "click" ? ev.target.closest?.("#ns-send")
        : ev.type === "keydown" && ev.target === input && EnterKey.sendsMessage(ev);
      const widget = ev.type === "submit" ? ev.target.matches(".ns-widget .ns-w-form")
        : ev.type === "click" && ev.target.closest?.(".ns-widget .ns-w-choice, .ns-widget button[data-act], .ns-widget > .ns-w-btn");
      const setup = ev.type === "click" && ev.target.closest?.("#ns-apply, #ns-connect-otari, #ns-connect-otari-eu, #ns-connect-openrouter");
      if (Board.example?.on || ((send || widget || setup) && (Board.chatStarting || Board.applyingProvider))) {
        ev.preventDefault();
        ev.stopImmediatePropagation();
      } else if (setup?.id === "ns-apply") {
        Board.holdStart("applyingProvider");
      } else if ((widget || (send && input.value.trim())) && !input.disabled && input.parentElement.dataset.turnActive !== "true") {
        Board.holdStart("chatStarting");
      }
    };
    for (const event of ["click", "keydown", "submit"]) app.addEventListener(event, guard, true);
    // The chat stays folded: the board says what each step got and what to do, and a step's
    // message shows in it by the step's name. A contractor's window is asked on the board, in
    // the contractor's row; the chat opens itself only when the assistant asks the visitor
    // something else there, or the window did not open.
    const panel = document.querySelector("#chat-panel");
    const msgs = document.querySelector("#ns-msgs");
    if (panel && msgs) {
      const asks = (node) => (node.matches("button[data-d]") ? node : node.querySelector("button[data-d]"));
      const modelHint = app.querySelector("#ns-profile-hint");
      const watcher = new MutationObserver((records) => {
        const added = records.filter(r => r.target !== modelHint)
          .flatMap(r => [...r.addedNodes]).filter(node => node.nodeType === 1);
        // A warning in settings says why a chat or setup request stopped (the catalog's refusal, a
        // missing key or model, or a line of a newer runtime): whatever its words, it ends the request.
        const warned = records.some(r => r.target === modelHint) && modelHint.classList.contains("warn");
        if (Board.chatStarting) {
          const sent = added.some(node => node.matches(".ns-msg.user"));
          const refused = added.some(node => node.matches(".ns-msg.bot") && node.textContent.startsWith("⚠"));
          // Of the catalog's refusal nothing but that warning says a word, in a folded panel: the board says it too.
          if (sent || refused || warned) Board.chatStartFinished(sent, warned && /is not published/.test(modelHint.textContent) ? { kind: "model", step: Board.turnStep } : null);
        }
        if (Board.applyingProvider && warned) {
          Board.applyingProvider = false;
          Board.onLiveIdle();
        }
        for (const node of added) if (node.matches(".ns-msg.user")) Board.stepBubble(node);
        const button = added.map(asks).find(Boolean);
        if (!button) return;
        const prompt = button.closest(".ns-action-window");
        if (prompt && Board.windowCard(prompt)) return;
        Press.after("chat", () => {
          panel.open = true;
          Board.askedInChat();
          // The visitor sees what the assistant asks for, and a keyboard visitor lands on it.
          button.focus();
        });
      });
      watcher.observe(msgs, { childList: true, subtree: true });
      watcher.observe(modelHint, { childList: true });
    }
    const hasKey = engine.mockLLM || Boolean(engine.byokKey && engine.byokKey !== "demo");
    if (hasKey) {
      const { API_KEY_PROVIDERS } = await import("./runtime/ui.js");
      const { InUseLine } = await import("./runtime/in-use-line.js");
      Access.provider = InUseLine.providerLabel(engine.top.llm.baseUrl, API_KEY_PROVIDERS);
      Access.set("set");
      engine.trace.addEventListener("event", ({ detail: ev }) => {
        if (ev.kind === "model_call" && ev.phase === "end" && ev.status === "ok") Access.answered(ev.model);
      });
    } else if (engine.publisherFundedLLM) {
      // The site's default router is its trial model: whether it can answer today.
      const on = { state: "on" };
      const { state, limit } = SITE_MODEL ? await fetch(SITE_MODEL.status, { cache: "no-store" }).then((r) => r.json()).catch(() => on) : on;
      if (state === "used-up" || state === "off") Access.set("needed", state, limit);
      else Access.set("trial");
    } else Access.set("needed");
    if (Access.state !== "needed") {
      const first = document.querySelector("#ns-msgs .ns-msg.bot");
      if (first) first.textContent = GREETING;
    }
    document.dispatchEvent(new Event("assistant-ready"));
  } catch (error) {
    document.body.dataset.unassisted = "1"; // the main button waits for it no longer (js/guide.js)
    status.textContent = "The assistant could not load. You can still use the page directly.";
    console.error("Assistant startup failed", error);
  }
}

await start();

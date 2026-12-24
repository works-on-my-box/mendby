// Boots the assistant below the page. The page keeps working if the assistant fails to load.
const GREETING = "A repair site asks here whether someone can open the apartment door at the times a contractor has offered. To other questions about the door this page gives no answer.";

async function start() {
  const status = document.querySelector("#assistant-status");
  const siteBase = new URL("./", import.meta.url).href;
  try {
    const { boot } = await import("./runtime/index.js");
    // Where a pasted key goes: the main site's own module (site/public/js/key-address.js).
    const { KeyAddress } = await import("./js/key-address.js");
    KeyAddress.forget();
    const booted = await boot("#agent-app", {
      originUrl: siteBase,
      sandboxWorkerUrl: new URL("runtime/sandbox-worker.js", siteBase).href,
    });
    const engine = booted.engine;
    KeyAddress.watch(document.querySelector("#agent-app"));
    const needsKey = !engine.mockLLM && (!engine.byokKey || engine.byokKey === "demo");
    status.textContent = needsKey
      ? "Connect your AI provider to ask this site's assistant."
      : "Assistant connected to this page.";
    if (!needsKey) {
      const first = document.querySelector("#ns-msgs .ns-msg.bot");
      if (first) first.textContent = GREETING;
    }
  } catch (error) {
    status.textContent = "The assistant could not load. You can still use the page directly.";
    console.error("Assistant startup failed", error);
  }
}

await start();

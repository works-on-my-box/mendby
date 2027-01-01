// What the assistant runs on: the visitor's own AI provider ("set"), the site's trial model
// while no provider is connected ("trial"), or nothing yet ("needed"; the reason: the trial
// allowance is used up for today, the trial model is off, or the site has none). The panel
// under the steps of the board says so and offers the ways on: connect a provider in one press (the
// runtime's own Connect buttons, pressed for the visitor), paste a key in the model settings,
// or see the example run. The trial band locks nothing; the panel for "needed" is where a step
// pressed without a provider leads.
import { Press } from "./press.js";
import { SITE_MODEL, SITE_NAME } from "./site-config.js";
import { trustedHtml } from "./trusted-html.js";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const NAME = esc(SITE_NAME);
const EXAMPLE = '<p class="kp-example">No AI account at hand? <a class="button-link" href="#recorded-run">See an example run</a></p>';
const CONNECTED = `Assistant connected on ${SITE_NAME}'s trial model.`;
// With no model to run on, why, and two ways on: nothing is wrong, and on the first screen nobody has pressed anything yet.
const NO_MODEL = { "used-up": "Today's trial allowance is used up.", visitor: "This internet address has used its share of the trial model for today.", off: "The trial model is switched off." };
const WAYS_ON = " Add your AI provider's key in AI model settings below, or ";
// Whose key it is: with one of several saved setups deleted, the page runs on the next.
const savedFor = (provider) => `Key saved for ${provider}. It is checked when you press a step.`;
const refusedBy = (provider) => `${provider} did not accept this key. Paste another one below.`;
const unheardOf = (provider) => `No answer from ${provider} reached this page. Check this key, and the provider's URL under Advanced settings.`;
const NOTE = {
  own: "Nothing goes to a partner site until you press Allow on its card, or Book this visit for a booking. The assistant runs on the AI provider you connect; your messages and this page's data go to that provider.",
  trial: `Nothing goes to a partner site until you press Allow on its card, or Book this visit for a booking. The assistant is running on ${SITE_NAME}'s trial model: your messages and this page's data go through ${SITE_NAME}'s server to that model. Connect your own AI provider and they go only to it.`,
};

// The panel's words for a state and reason.
function panel(state, reason, limit) {
  if (state === "trial") {
    // One line under the steps is enough: how much of the trial model there is, and the way to one's own
    // provider, are folded under "Use your own AI provider".
    return `<p class="kp-title"><b>Trial model on:</b> ${esc(SITE_MODEL?.label ?? "")}, paid for by ${NAME}</p>`
      + '<details class="kp-own"><summary>Use your own AI provider</summary>'
      + `<p class="kp-line">The trial model has a small daily allowance shared by all visitors. ${NAME} is made to run on your own AI provider: you pick the model, you see the cost, and ${NAME} never sees your key.</p>`
      + "%ACTIONS%</details>"
      + '<p class="kp-small"><a href="about.html#privacy">What the trial model gets</a> · <a href="#recorded-run">See an example run</a></p>';
  }
  if (reason === "used-up") {
    // The allowance comes back at midnight UTC, which is 7 PM in New York until daylight saving
    // time starts on Mar 14, 2027 (8 PM from then on).
    return `<p class="kp-title">${limit === "visitor" ? "This internet address has used its share of the trial model for today." : "Today's trial allowance is used up."} Connect your AI provider to run the three steps.</p>`
      + `<p class="kp-line">${NAME}'s assistant then runs on your own AI account: you pick the model and you see the cost. ${NAME} never sees your key. The trial allowance comes back at 7 PM New York time.</p>`
      + `%ACTIONS%${EXAMPLE}`;
  }
  return '<p class="kp-title">Connect your AI provider to run the three steps.</p>'
    + `<p class="kp-line">${NAME}'s assistant runs on your own AI account: you pick the model and you see the cost. ${NAME} never sees your key.</p>`
    + `%ACTIONS%${EXAMPLE}`;
}

// The ways to connect: a button for each Connect button the runtime drew (it draws them on an
// https page or this computer's own address, in a tab of its own), and the key field. An Otari
// account belongs to one region, and each region has its own sign-in.
function actions() {
  const connect = [["otari", "#ns-connect-otari", "Connect with Otari (US)"], ["otari-eu", "#ns-connect-otari-eu", "Connect with Otari (EU)"],
    ["openrouter", "#ns-connect-openrouter", "Connect with OpenRouter"]]
    .filter(([, runtime]) => document.querySelector(runtime))
    .map(([id, , label]) => `<button type="button" data-connect="${id}">${label}</button>`);
  return `<div class="key-actions">${connect.join("")}<button type="button" class="link" id="open-settings">Paste a key instead</button></div>`;
}

export const Access = {
  state: "set",
  reason: "",
  limit: null,
  provider: "",     // the name of the visitor's own provider, or its address

  get trial() {
    return this.state === "trial";
  },

  // state: "set" | "trial" | "needed"; reason, for "needed": "used-up", "off" or "" (no trial model); limit, for
  // "used-up": "visitor" when it is the share of the visitor's own address, else null.
  set(state, reason = "", limit = null) {
    this.state = state;
    this.reason = state === "needed" ? reason : "";
    this.limit = limit;
    if (typeof document === "undefined") return;
    document.body.dataset.key = state;
    document.body.dataset.trial = this.reason;
    Press.after("panel", () => this.draw());
  },

  // The panel, and the assistant's status and note under the board.
  draw() {
    const { state } = this;
    const box = document.querySelector("#key-panel");
    if (box) {
      box.hidden = state === "set";
      box.dataset.state = state;
      box.innerHTML = trustedHtml(state === "set" ? "" : panel(state, this.reason, this.limit).replace("%ACTIONS%", actions()));
    }
    const status = document.querySelector("#assistant-status");
    if (status) delete status.dataset.refused;
    if (status && state === "needed") {
      status.replaceChildren((NO_MODEL[this.limit] ?? NO_MODEL[this.reason] ?? "The assistant runs on your own AI model.") + WAYS_ON,
        Object.assign(document.createElement("a"), { href: "#recorded-run", textContent: "see an example run" }), ".");
    } else if (status) status.textContent = state === "trial" ? CONNECTED : savedFor(this.provider);
    const note = document.querySelector("#assistant-note-text");
    if (note) note.textContent = state === "trial" ? NOTE.trial : NOTE.own;
    // Used up or off, the trial model is not in use, though the runtime still says so in the settings.
    const inUse = document.querySelector("#ns-in-use");
    if (inUse) inUse.hidden = Boolean(this.reason);
  },

  // Whether the site has a trial model that can answer now, for a visitor whose own provider asks for
  // payment: false when that is not known.
  async trialOn() {
    if (!SITE_MODEL) return false;
    return fetch(SITE_MODEL.status, { cache: "no-store", signal: AbortSignal.timeout(3000) }).then((r) => r.json()).then((s) => s.state === "on").catch(() => false);
  },

  // The visitor's provider has answered a call, so its key works: till then the key is only saved.
  answered(model) {
    const status = document.querySelector("#assistant-status");
    if (![savedFor, refusedBy, unheardOf].some((words) => status.textContent === words(this.provider))) return;
    status.textContent = `Assistant ready: ${model}, on your ${this.provider} key.`;
    delete status.dataset.refused;
  },

  // It has refused the key: the settings, where the board's line leads, say so until a call is answered or another key is saved (draw). heard:
  // false when no answer came that the page could read, as the browser keeps OpenAI's refusal of a key from it: said of a key not known to work.
  refused({ heard = true } = {}) {
    const status = typeof document === "undefined" ? null : document.querySelector("#assistant-status");
    if (!status || this.state !== "set" || (!heard && status.textContent !== savedFor(this.provider))) return;
    status.textContent = (heard ? refusedBy : unheardOf)(this.provider);
    status.dataset.refused = "";
  },

  // A step pressed with no provider: the panel, with what to do first.
  lead() {
    const box = document.querySelector("#key-panel");
    if (!box) return;
    box.scrollIntoView({ block: "nearest" });
    box.focus();
  },
};

if (typeof document !== "undefined") {
  document.addEventListener("click", (ev) => {
    const id = ev.target.closest?.("[data-connect]")?.dataset.connect;
    if (id) document.querySelector(`#ns-connect-${id}`)?.click();
  });
}

// The repair board: one row for the owner's limit, one for the contractors and one for the
// tenant's door, each going from waiting to an answer to yes or no; the three step buttons;
// and the consent card for a partner, drawn in that partner's row. Once a visit is picked the
// partners' rows are folded to a line each, under the visit and step 3. Its lines are in the
// visitor's words (board-words.js); each row's state is set with its words, not read from them.
import { canCheckSignatures } from "../accord/index.js";
import { Access } from "./access.js";
import { aboutRunWords, alsoFitsWords, answeredWords, ASK_AGAIN, askedWords, callsTable, callsTitle, callsWords, CHECK_THE_LINE, compareWords, consentWords, COPY_JOB, doorTerms, doorWords, foldedWords, helpfulLimits, HOW_TO_CERTIFY, isSample, lengthWords, licenseLine, linkKept, listed, listLink, noSiteAsked, offerWhy, oneOrderWords, onTheWayWords, orderWords, outcomeWords, ownerYes, passedOverWords, ranWords, readAsWords, sandboxTail, secondVisitWords, sentWords, setLimitWords, shortHash, shownName, startsNext, takeLateWords, takenWords, tenantWords, textTells, throughWords, turnedWords, violationTitle, waitingWords, whose, whyThisOne, withoutSteps } from "./board-words.js";
import { bookedVisits, KeptBoard } from "./kept-board.js";
import { missedDateCost, placeOf } from "./nyc-copy.js";
import { priceLists, repair } from "./page.js";
import { Press } from "./press.js";
import { fullRefusal, keepRefusals, OUT_OF_TIME, readRefusal, SITE_NOTICE_MODEL } from "./provider-refusal.js";
import { BOOKED_STAYS, LIMIT_FIRST, MAX_REQUEST, NOT_A_LIMIT, NOT_CONFIRMED } from "./repair.js";
import { SITE_MODEL, SITE_NAME } from "./site-config.js";
import { trustedHtml } from "./trusted-html.js";
import { day, inWords, time, timeRange } from "./when.js";

const $ = (selector, root = document) => root.querySelector(selector);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const STEP_TITLES = { 1: "1 · Sealed offers", 2: "2 · Tenant's door", 3: "3 · Confirm" };
const PROVIDER_SILENT_MS = 60_000;
// How long a press of Send, a widget or Save and start may hold the controls without a turn.
const START_HOLD_MS = 30_000;
// What a card cannot show: an invisible character, or any blank but a single space between words.
const UNSEEN = /[\p{C}\p{Default_Ignorable_Code_Point}\p{Zl}\p{Zp}\u2800]|(?! )\p{Zs}|^ | $| {2}/u;
const UNSEEN_NOTE = "Not asked: the request had characters in it that a card cannot show, so nothing was sent.";
const NO_BUTTON = "Nothing was sent: a button in the chat cannot ask a partner's site. Use the steps, or ask in the chat.";
const DECLINED = "Declined: this request was not sent.";
// Its row's status: a contractor whose own site says no has "Declined" there.
const YOU_DECLINED = "You declined";
// A step's request that the assistant did not send as the step's message gives it (consent, sendWritten).
const REWORDED = "Sent word for word as this site wrote it: the assistant's own wording was not used.";
// The visitor has declined every card of step 1: nobody was asked, and that is no answer of the contractors'.
const NOBODY_ASKED = "You declined every request, so no contractor was asked. Press step 1 to ask them.";
// Step 3 asked the contractor and its window never opened: nothing there could confirm anything.
const NOT_OPENED = "Not booked: the contractor's window was not opened. Press step 3 again.";
const LIMIT_LOCKED = "Locked while a step runs.";
// Under the limit's field until a limit is given. The site's own assistant reads the limit, so this does not
// say that no AI model gets it.
const LIMIT_WANTED = "The most you would pay for this repair. No contractor's site and no tenant's page gets it.";
// What a contractor's assistant reads when it tries to open a window for anything but the picked visit.
const NO_WINDOW = "No window was opened: this is not the picked visit. Nothing was booked.";
// The page was loaded again, as a new connection does it: while the answers the tab has kept are checked, and
// what came of it.
const CHECKING = "The page was loaded again. Checking the answers that were on the board.";
const BACK = "The page was loaded again. The board is as you left it: each site's signed answer was checked again.";
const NOT_BACK = "The page was loaded again, and the answers on the board could not be checked again. Run the steps again.";
// The same when a booked visit is opened from the list; and when its answers could not be checked, here or as the page was
// loaded again: it is booked all the same, and no step is to be run again.
const OPENING = "Checking the answers of this booked visit.";
const notOpened = (reference) => `Visit booked · ${reference}. Its answers could not be checked again just now: load the page again to see the board.`;
const NO_SIGNATURES = "This browser cannot check the partner sites' signatures, so the three steps cannot run in it. Update the browser, or see the example run.";
const RECORDED_RUN = "see the example run";
// This page in the names of the conversations at Otari (conversationOf).
const PAGE_ID = crypto.getRandomValues(new Uint32Array(1))[0].toString(36);
const SWITCH = "switch the connection in AI model settings";
const SWITCH_ = "Switch the connection in AI model settings";
// The model's field, and the provider's address, are in a folded part of the settings: the lines name it.
const OTHER_MODEL = "choose another model under Advanced settings in AI model settings";
const OTHER_MODEL_ = "Choose another model under Advanced settings in AI model settings";
// The model whose price for the three steps is known, by any provider's name for it.
const PRICED = /(?:^|\/)qwen3\.8-flash$/;
// A step button counts down the provider's wait only when it is short; a longer one (a limit
// for the day) just keeps the buttons off.
const COUNT_MAX_S = 120;
// A new connection loads the page again (the runtime's Save and start, or a provider's sign-in and
// the way back), and the board comes back with it (putBack): only the step that stopped is to be pressed.
const AGAIN = "and press the step again";
// The site's trial model refused (its code in X-Site-Model), or no answer of it reached the page:
// what the board says. A line that ends in "or" goes on with the link to the example run.
const TRIAL_LINES = {
  "not-reached": `No answer from the trial model reached this page. Connect your AI provider ${AGAIN}, or `,
  "used-up": `The trial allowance for today ran out. Connect your AI provider ${AGAIN}, or `,
  busy: "The trial model is busy right now. Press the step again in a minute, or connect your own AI provider.",
  "too-large": "This message is too long for the trial model. Connect your own AI provider to send it.",
  off: "The trial model is switched off. Connect your AI provider to run the three steps.",
};
// The same when it is the share of the visitor's own address that is used up.
const VISITOR_LINES = {
  "used-up": `This internet address has used its share of the trial model for today. Connect your AI provider ${AGAIN}, or `,
  busy: "Too many calls to the trial model from this internet address in one minute. Press the step again in a minute, or connect your own AI provider.",
};
// The visitor's provider refused and named no wait, by the kind readRefusal gives it: what it
// means and what the visitor can do. The provider's own sentence goes between the two. The step
// stops there: a new press would be refused too, until something is changed.
const REFUSED_LINES = {
  key: ["did not accept the key.", `Check the key in AI model settings ${AGAIN}`],
  denied: ["refused this key for this request.", "Check the key in AI model settings and the model under Advanced settings there"],
  model: ["does not know this model or this address.", OTHER_MODEL_],
  unserved: ["cannot run this request on this model.", OTHER_MODEL_],
  region: ["says this key belongs to another region.", "Connect again in the key's own region in AI model settings (Otari has a US and an EU region)"],
  refused: ["refused the request.", SWITCH_],
};
// Of the refusals that name no wait, the ones after which a new press is refused too.
const STOPS = new Set([...Object.keys(REFUSED_LINES), "credit"]);
// A provider that asks for payment. model: the model it was asked for; back: whether the site's trial
// model can take over once the visitor deletes the setup.
const paymentLine = ({ said, model, back }) => [`asks for payment before it ${model ? `runs ${model}` : "answers"}.`,
  `Add credit with your provider${PRICED.test(model) ? " (all three steps cost less than half a cent on this model)" : ""}, or `
  + (back ? `under Advanced settings in AI model settings delete every saved setup to go back to ${SITE_NAME}'s trial model` : SWITCH)];
// The browser gave the page no answer from the visitor's provider, and does not say why.
const NOT_REACHED = "No answer from your AI provider reached this page. Check the key in AI model settings and the provider's URL under Advanced settings there.";
// The runtime's words for an answer that ran into its length limit (runtime/llm.js).
const CUT_SHORT = /^The answer from .+ was cut off at its length limit\.$/;
const itSaid = (said) => (said ? ` It said: “${said}”${/[.!?…]$/.test(said) ? "" : "."}` : "");

// 38 -> "38 s"; 59242 -> "16 h 28 min".
const clock = (s) => (s < 120 ? `${s} s` : `${Math.floor(s / 3600) ? `${Math.floor(s / 3600)} h ` : ""}${Math.ceil((s % 3600) / 60)} min`);
const names = (list) => listed(list.map((p) => shownName(p.name)));
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
// A partner as the board's running lines name it: a contractor by its name, the tenant by its page.
const called = (p) => (p.role === "tenant" ? "the tenant's page" : shownName(p.name));
const Called = (p) => called(p)[0].toUpperCase() + called(p).slice(1);
// The partner whose site is at this address; null for any other site and for what is not an address.
const partnerAt = (address) => {
  try {
    return repair.partnerByHost(new URL(address).host);
  } catch {
    return null;
  }
};
// The quiet tag next to a sample party's name; the board's sandbox band says the rest.
const sampleTag = (role) => Object.assign(node("span", "party-tag", "sample"), {
  title: role === "tenant" ? `A sample page in ${SITE_NAME}'s partner sandbox, not a real household`
    : `A sample site in ${SITE_NAME}'s partner sandbox, not a real company` });
// After a step the chat says one line of the page's, picked by who was asked and whose answers reached
// it (replyLine): the model's own words, when it was asked for them and they differ, stay folded in the
// same bubble.
const REPLY_IN = "The answers are in. The board shows the result.";
const REPLY_MISSING = "Not every site answered. The board shows which.";
const REPLY_NONE = "No site was asked. The board says why.";
// The lines a turn of a step ends in: the page's, and the second as the assistant's rules word it
// (site/network.mjs).
const STEP_LINES = [REPLY_IN, REPLY_MISSING, REPLY_NONE, "One site did not answer. The board shows which."];
// Under an answer of the open chat for which no partner was asked, and in the place of one that is empty.
const NO_OTHER_SITE = "No other site was asked for this answer.";
const NO_ANSWER = "The assistant gave no answer.";
const NOTHING_DONE = "Nothing was sent to any site and nothing was booked: only a step and your Allow can do that.";
// What a partner's page returned, as that partner's answer to a step: the line its server wrote, the
// booking made in its window, or why it refused. null for anything else.
const pageWords = (v) => (typeof v?.line === "string" ? v.line
  : v?.ok === true && v.reference ? `Booked. Reference ${v.reference}, window ${v.window}, receipt hash ${v.receiptSha256}.`
    : v?.ok === false && typeof v.reason === "string" ? v.reason.trim() : null) || null;
// A step's message that ended with no site asked is sent once more by the page: what the running
// step's line says then, and the chat's line in place of the first answer.
const ASKING_AGAIN = "No site was asked. Sending the step again.";
const REPLY_AGAIN = "No site was asked, so the step was sent again.";
const THREE_YESES = "Three yeses needed: your limit, a licensed contractor, the tenant's door.";
const TWO_YESES = "Two yeses needed: your limit and a licensed contractor.";
const node =(tag, className, text) => Object.assign(document.createElement(tag), { className, textContent: text });
// A paragraph: its text, and buttons after it; and a line of nyc-copy.js with one link in it, { text, links: { words: address } }.
const line = (className, ...parts) => {
  const p = node("p", className, "");
  p.append(...parts.flatMap((part, i) => (i ? [" ", part] : [part])));
  return p;
};
const linked = (className, { text, links }) => {
  const p = node("p", className, "");
  const [[words, href]] = Object.entries(links);
  const [before, after] = text.split(words);
  p.append(before, Object.assign(node("a", "", words), { href }), after);
  return p;
};
// The line of what a contractor's assistant ran (ranWords), after the contractor's name: each argument stays whole at the
// end of a line, its date too.
const ranLine = (name, text) => {
  const p = node("p", "ran", "");
  p.append(node("b", "", `${name}:`), ...text.split(/ (?=\w+: ")/).flatMap((part) => [" ", node("span", "", part)]));
  return p;
};
// Puts new content in an element only when it differs from what is there: the board redraws
// every second while a step button counts down, and a rebuilt row would drop the visitor's
// selection, such as the receipt hash being copied.
const drawn = new WeakMap();
function draw(el, ...parts) {
  parts = parts.filter((p) => p !== "" && p != null);
  const html = parts.map((p) => (typeof p === "string" ? `\u0000${p}` : p.outerHTML)).join("");
  if (drawn.get(el) === html && el.childNodes.length === parts.length) return;
  drawn.set(el, html);
  el.replaceChildren(...parts);
}
const NO_DOOR = "No apartment door in this violation: the owner or the super lets the contractor in.";
// The receipt check page with this receipt, its hash and the booking that the contractor's site signed,
// in the address's fragment: the fragment stays in the browser, so none of them goes to a server.
const base64url = (text) => btoa(String.fromCharCode(...new TextEncoder().encode(text))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const checkHref = (receipt, booking) => `verify/#receipt=${base64url(receipt.text)}&hash=${receipt.sha256}${booking?.signed ? `&booking=${base64url(JSON.stringify(booking.signed))}` : ""}`;
// A card to answer, whole in sight; of one that is higher than the window, its buttons.
function cardIntoSight(card) {
  for (const el of [card, ...card.querySelectorAll("button")]) el.scrollIntoView({ block: "nearest" });
}
// The card that a press of a step brings opens over the step's button, and its own buttons would stand right where the pointer
// or the finger is: a second press there would answer for the visitor, and Decline for the tenant. So they are moved off that
// place, at, with the line over them that unfolds the message: the page scrolls by as little as it takes; where it cannot, the
// card stands lower.
// A phone gives a touch beside a button to that button: up to 15 px away in Safari, 12 px in Chrome.
const CLEAR_PX = 24;
function moveOff(card, at) {
  const boxes = [...card.querySelectorAll("button, summary")].map((el) => el.getBoundingClientRect());
  if (!boxes.some((box) => at.x > box.left - CLEAR_PX && at.x < box.right + CLEAR_PX && at.y > box.top - CLEAR_PX && at.y < box.bottom + CLEAR_PX)) return;
  const [top, bottom] = [Math.min(...boxes.map((box) => box.top)), Math.max(...boxes.map((box) => box.bottom))];
  const [up, down] = [Math.ceil(bottom + CLEAR_PX - at.y), Math.ceil(at.y + CLEAR_PX - top)];
  const { scrollHeight, clientHeight } = document.documentElement;
  // Its buttons stay in the window; better, all of it does.
  const whole = card.getBoundingClientRect();
  const inWindow = (box, by) => box.top - by >= 0 && box.bottom - by <= clientHeight;
  const rank = (by) => (inWindow(whole, by) ? 0 : clientHeight) + Math.abs(by);
  const [by] = [up, -down].filter((px) => scrollY + px >= 0 && scrollY + px <= scrollHeight - clientHeight && inWindow({ top, bottom }, px)).sort((a, b) => rank(a) - rank(b));
  if (by) scrollBy({ top: by, behavior: "instant" });
  else card.style.marginTop = `${parseFloat(getComputedStyle(card).marginTop) + down}px`;
}
// A JSON file for the visitor to keep, saved by the browser.
function saveJson(name, text) {
  const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(new Blob([text], { type: "application/json" })), download: `${name}.json` });
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10_000);
}

// "A step is running": which step, the time since it was sent and what it waits for now, so
// a slow model (a step gets up to 90 seconds) never looks like a frozen page.
const SLOW_AFTER_S = 20;
const SHOW_TIME_AFTER_S = 10;
// How long the board waits for a contractor's window to open before the chat takes over.
const WINDOW_WAIT_MS = 2000;
// What repair.js says of a contractor's answer with no offer line in it: its assistant's words, quoted.
const NO_OFFER_LINE = /^No offer line in the answer: (“.*”)$/s;
// How long the building's list is no live region after the visitor has unfolded it (turnToList).
const LIST_QUIET_MS = 1000;
const Activity = {
  since: 0,
  start(step) {
    this.since = Date.now();
    this.title = step ? `Step ${STEP_TITLES[step]} is running` : "Your message is running";
    this.now = Access.trial ? "Sending it to the trial model." : "Sending it to your AI provider.";
    clearInterval(this.ticker);
    this.ticker = setInterval(() => this.draw(), 1000);
    this.draw();
  },
  // of: the partner whose assistant the line says is answering.
  say(text, of = null) {
    if (!this.since) return;
    Object.assign(this, { now: text, of });
    this.draw();
  },
  // What the trace says is happening: whose assistant is waiting for the visitor's provider, and
  // which partner has answered.
  saw(ev) {
    const partner = ev.origin ? repair.partnerByHost(ev.origin) : null;
    // The step's second message by the page: its line stays while the assistant is asked for the first time.
    if (ev.kind === "model_call" && ev.phase === "start" && (partner || !Board.again || Board.ownAnswers)) {
      if (Access.trial) this.say(partner ? `${whose(Called(partner))} assistant is answering, on the trial model.` : `${SITE_NAME}'s assistant is working, on the trial model.`, partner?.id);
      else this.say(partner ? `${whose(Called(partner))} assistant is answering, on your AI provider.` : "This site's assistant is working, on your AI provider.", partner?.id);
    }
    if (ev.kind === "agent_result" && ev.phase === "note" && partner) document.querySelector(`[data-party="${partner.id}"]`)?.removeAttribute("data-asking");
  },
  // A partner's answer is on the board: its assistant is not answering any more, the others that the step asks may be.
  answered(id, left) {
    if (this.of === id && left.size) this.say(`Asking ${names(repair.partners.filter((p) => left.has(p.id)))}.`);
  },
  stop() {
    clearInterval(this.ticker);
    this.since = 0;
    for (const card of document.querySelectorAll("[data-asking]")) card.removeAttribute("data-asking");
    const el = $("#board-activity");
    this.hadFocus = Boolean(el) && document.activeElement === el;
    this.draw();
  },
  draw() {
    const el = $("#board-activity");
    if (!el || Press.holds("activity", () => this.draw())) return;
    $("#board-now").toggleAttribute("data-running", Boolean(this.since));
    if (!this.since) {
      el.hidden = true;
      return;
    }
    if (!el.firstChild) {
      el.innerHTML = trustedHtml(`<span class="activity-bar" aria-hidden="true"></span><p class="activity-title"><b></b> <span class="elapsed" aria-live="off"></span></p>`
        + `<p class="activity-now"></p><p class="activity-next" hidden></p><p class="activity-slow" hidden></p>`);
    }
    draw($(".activity-slow", el), Access.trial ? "The trial model can take up to a minute for a step." : "Some AI providers are slow: a step gets 90 seconds, not counting your time on a card or in a window.");
    const s = Math.floor((Date.now() - this.since) / 1000);
    draw($(".activity-title b", el), this.title);
    // The time since the step was sent shows from 10 seconds on: before that the line of what it
    // waits for says enough, and a clock at 0:00 reads as stuck.
    $(".elapsed", el).textContent = s < SHOW_TIME_AFTER_S ? "" : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    draw($(".activity-now", el), this.now);
    const next = $(".activity-next", el);
    draw(next, Board.pressed ? startsNext(Board.pressed.step) : "");
    next.hidden = !Board.pressed;
    $(".activity-slow", el).hidden = s < SLOW_AFTER_S;
    el.hidden = false;
  },
};

export const Board = {
  engine: null,
  defaultConsent: null,
  turn: new Map(),          // partner id -> the card's answer in the current visitor message
  turnStep: null,           // the step the current message runs, when a step button sent it
  again: false,             // the current step's message is the page's own second one, after one that asked no site
  stepTexts: new Set(),     // the text of every step's message the board has sent
  ownTools: 0,              // the tool results this site's own assistant got in the current message
  ownAnswers: 0,            // its model calls that came back in the current message
  named: null,              // the partner ids the current step message asks
  asking: null,             // while a step runs, whose answers it still waits for (askedFrom)
  pressed: null,            // the step pressed while a message runs, { step, plans }: it goes out once that one has ended (sendPressed)
  pressedOver: 0,           // when a second press of the running step was taken for the same press (keepPress, windowEnded)
  written: new Map(),       // partner id -> the site's own request to it that was allowed in the current step message
  heard: new Set(),         // the partner ids whose answer reached the page in the current message
  returned: new Map(),      // partner id -> what its own page returned through its bridge in the current message
  answered: new Map(),      // partner id -> what its own page answered the running step with, in words (pageWords)
  finished: new Set(),      // the partner ids whose assistant is done, with an answer or an empty one, in the current message
  noticed: new Set(),       // the partner ids whose model gave the trial model's notice in the current message
  ownNotice: false,         // the latest model call of this site's own agents gave the trial model's notice
  pressedAt: null,          // where a step was pressed, { x, y } in the window, until its first card has come; null for a key
  calls: [],                // every model call of this page that has ended, as callsWords reads them, each with the plan (repair.plans) it was made in
  model: "",                // the model they asked for: a new setup loads the page again
  loadedAgain: false,       // the page was loaded again on a repair the tab has kept: calls holds none of the calls before that
  composition: null,        // the runtime's limits of the current message, its clock among them
  turnPlan: undefined,      // the plan (repair.plans) the current message began in: its answers are for that one
  allowed: false,           // the visitor has let a request out to a partner's site, on this page or before it was loaded again
  settling: null,           // the last limit given being worked out (setLimit)
  allowAll: null,           // the contractors that the visitor let step 1 ask with no more cards (Allow all 3 on a card), { plan, ids }, for that plan (repair.plans)
  notes: new Map(),         // partner id -> a line the board shows under the partner
  questions: new Map(),     // contractor's id -> what its assistant asked in place of an offer, quoted
  ran: new Map(),           // an offer line that a contractor's page returned, or the id of a contractor that declined -> the action its assistant ran, { name, args }
  reworded: new Map(),      // partner id -> the plan (repair.plans) in which it last got the site's text in place of the assistant's
  silent: new Set(),        // the contractors that step 1 asked and that gave no answer, until asked again
  rows: new Map(),          // partner id -> how its row stands on the folded board, { open, own, why } (rowOpen)
  bookings: new Map(),      // violation id -> the list's line for a visit booked for it in this tab
  unopened: null,           // the reference of a booked visit whose answers could not be checked again: its board has nothing to press
  trouble: null,            // the provider line: { kind: "silent" | "late" | "not-reached" | "broke-off" | "cut-short" }, or a refusal read by readRefusal
  fails: 0,                 // how many messages in a row ended in an error of the provider's, or in an answer that did not reach the page
  holdUntil: 0,             // until when the provider has said a new request would be refused
  canCheck: null,           // whether this browser can check the partners' signatures; null until it is known
  example: null,            // the example run (js/example.js); while it plays, the steps are its own
  chatStarting: false,      // the chat can check the provider's model before marking the turn active
  applyingProvider: false,  // Save and start also checks the catalog before reloading the page
  listNext: false,          // the visitor has searched: the list drawn next is not folded to the board's violation
  wholeNext: false,         // the link over the violation asked for that list: it is shown whole
  checking: null,           // while what the tab has kept of this board is checked again (putBack): the visitor can change nothing
  liveWork: new Set(),
  refusalText: (error) => fullRefusal(error),

  // The names and the notes of the contractors' price lists, by their ids: as their sites publish them, in the example run as recorded.
  get lists() {
    return this.example?.on ? this.example.lists : priceLists;
  },

  // Called once the runtime has booted.
  attach(engine) {
    this.engine = engine;
    canCheckSignatures().then((can) => { this.canCheck = can; });
    this.defaultConsent = engine.onConsent;
    engine.onConsent = (info) => this.trackLive(this.consent(info));
    // The limits of the message the runtime asks the visitor for, for a contractor's window later in
    // the same message (inWindow).
    const askVisitor = engine.askVisitor.bind(engine);
    engine.askVisitor = (ask, composition) => {
      this.composition = composition;
      return askVisitor(ask, composition);
    };
    if (typeof window !== "undefined" && window.fetch) this.refusalText = keepRefusals(window);
    engine.trace.addEventListener("event", (ev) => this.traced(ev.detail));
    engine.trace.conversationOf = (origin) => this.conversationOf(origin);
    this.watchBridges(engine.actions);
    this.sendWritten(engine);
    this.guardChat(engine);
    const bar = document.querySelector(".ns-inputbar");
    if (bar) {
      const watcher = new MutationObserver(() => {
        if (this.chatStarting && $("#ns-input").disabled) this.chatStartFinished(false);
        if (bar.dataset.turnActive === "true") this.turnStarted();
        else if (this.turnActive) {
          const next = () => this.sendPressed();
          this.trackLive(this.ending = this.turnEnded()).then(next, next);
        } else this.onLiveIdle();
      });
      watcher.observe(bar, { attributes: true, attributeFilter: ["data-turn-active"] });
      watcher.observe($("#ns-input"), { attributes: true, attributeFilter: ["disabled"] });
    }
    this.render();
  },

  // In a step a partner's network is given the request that the site's code wrote and its card showed (written),
  // whatever text the assistant put into its call: the runtime would pass that text on as it is. It keeps a
  // partner's network once it has read it, for later messages too, so the network itself is not touched. With
  // nothing written, as in the open chat, the call goes as it is; and so does one that a partner's network makes
  // to another network of its own site, for which no card is asked.
  sendWritten(engine) {
    const resolve = engine.resolveRemote.bind(engine);
    engine.resolveRemote = async (address, chain, span, manifest, base) => {
      const partner = partnerAt(address);
      const text = partner && partnerAt(base) !== partner ? this.written.get(partner.id) : null;
      const network = await resolve(address, chain, span, manifest, base);
      return text ? { invoke: (request, options) => network.invoke({ ...request, user_message: { ...request.user_message, text } }, options) } : network;
    };
  },

  // What a partner's own page returns through its bridge. The runtime registers a partner's shared
  // actions when it first asks that partner, always through this registry, and runs each on that
  // partner's own address, so what comes back is what its site gave and no assistant wrote it, with
  // its server's signature next to its answer line. The page keeps it for the current message: a
  // partner's answer counts only when it is there and its signature is good (repair.takeAnswer).
  // An action that changes something at a partner runs only when it books the visit the site's
  // code picked; any other gets a refusal to read, and no window opens. In step 2 the tenant's page
  // gets the contractors' signed lists of offered times with the times, as its card says; whatever
  // its assistant's model wrote in their place is taken out, in a step and in the open chat. In step 1 a
  // contractor's own action gets the city's order in the same way (repair.offerArgs). So does the
  // contractor's window with the picked visit, in a step and in the open chat, get the address and the
  // tenant's signed answer (repair.bookingArgs), worked out here, before the window waits its turn: the
  // visitor may plan another violation meanwhile.
  watchBridges(actions) {
    const register = actions.register.bind(actions);
    actions.register = (scope, definition, execute = definition.execute) => {
      const partner = partnerAt(scope.base);
      if (!partner) return register(scope, definition, execute);
      return register(scope, definition, async (args, context) => {
        const picked = definition.name === "book_visit" && repair.isPickedVisit(partner.id, args);
        if (definition.effect !== "read" && !picked) return { ok: false, reason: NO_WINDOW };
        const returned = this.returned;
        const own = picked ? repair.bookingArgs(args)
          : partner.id !== repair.tenant.id ? repair.offerArgs(args, { step: this.turnStep, takesOrder: Object.hasOwn(definition.inputSchema?.properties ?? {}, "order") })
            : definition.name === "answer_windows" ? this.withOffered(args) : args;
        const run = () => execute(own, context);
        const value = definition.effect === "read" ? await run() : await this.inWindow(run, context?.signal).catch((error) => {
          this.windowEnded(partner, returned);
          throw error;
        });
        returned.set(partner.id, [...(returned.get(partner.id) ?? []), value]);
        // The message it was asked in is over: the next one has its own answers.
        if (returned !== this.returned) return value;
        // In step 3 the answer is what the window gave: the assistant may read the offer once more before it.
        const answer = this.turnStep && (this.turnStep !== 3 || definition.effect !== "read") ? pageWords(value) : null;
        if (answer) this.answered.set(partner.id, answer);
        // An offer or the tenant's answer counts from here on: whatever fails after it, the model or
        // the time, takes nothing away.
        const ran = typeof value?.line === "string" ? value.line : value?.declined === true ? partner.id : null;
        if (this.turnStep === 1 && ran && this.turnPlan === repair.plans) {
          // Its arguments in the order the site's own action names them, and not in the one its model wrote them in; without
          // the city's order, which is the page's and not its.
          const { order, ...wrote } = args;
          const fields = Object.keys(definition.inputSchema?.properties ?? {}).filter((field) => Object.hasOwn(wrote, field));
          this.ran.set(ran, { name: definition.name, args: { ...Object.fromEntries(fields.map((field) => [field, wrote[field]])), ...wrote } });
        }
        if (this.lineIn(partner)) this.take(partner, "");
        return value;
      });
    };
    actions.stepAnswer = (ctx, results) => this.stepAnswer(ctx, results);
  },

  // The contractor's window in step 3 has ended with no booking and no answer: the visitor has closed it, or its time is over.
  // The step has nothing more to wait for, while the assistants still have their words to say: its row says so at once, and a
  // press of step 3 from now on is a new one. So is one from the moment before: the runtime looks every half a second whether
  // the window is still open. returned: what the pages have returned in the message the window belongs to.
  windowEnded(partner, returned) {
    if (returned !== this.returned || this.turnStep !== 3 || this.turnPlan !== repair.plans) return;
    this.asking?.left.delete(partner.id);
    this.notes.set(partner.id, NOT_CONFIRMED);
    if (Date.now() - this.pressedOver < 1000) this.keepPress(3);
    this.render();
  },

  // In a step an agent is done once its tools have brought what the step asked for, and the runtime calls
  // no model to say it again (runtime/runner.js). A partner's assistant: once its own page has answered the
  // step; its answer is then what the page gave. This site's: once the assistant of every partner the step's
  // message names is done; its answer is the chat's line for that. null leaves the agent to its model, as in
  // the open chat: a call that failed, that the visitor declined, that the page stopped or the runtime skipped, a
  // partner still to be asked, the trial model's notice in a partner's place, a tool that is not a partner's, or
  // the visitor's guidance not read yet.
  stepAnswer(ctx, results) {
    if (!this.turnStep) return null;
    if (!ctx.isTop) return this.answered.get(repair.partnerByHost(ctx.displayOrigin)?.id) ?? null;
    const named = this.named ?? [];
    const done = named.length > 0 && named.every((id) => this.finished.has(id))
      && results.every((r) => r.entry?.kind === "remote" && !r.error) && !ctx.turnControl?.pending.length;
    return done ? this.replyLine(named) : null;
  },

  // The chat's line after a step: whether the partners the step's message names were asked, which of them the
  // visitor declined, and whether the others have answered.
  replyLine(named) {
    if (named.length && named.every((id) => this.heard.has(id))) return REPLY_IN;
    if (!named.some((id) => this.turn.get(id) === "allow" || this.heard.has(id) || this.finished.has(id))) return REPLY_NONE;
    const declined = named.filter((id) => this.turn.get(id) === "decline");
    if (!declined.length) return REPLY_MISSING;
    return `You declined ${names(repair.partners.filter((p) => declined.includes(p.id)))}; ${declined.length > 1 ? "they were" : "it was"} not contacted. The board shows the rest.`;
  },

  // Whether a partner's page has returned the line that step 1 or step 2 asks it for, or in step 1 its no to the kind of work.
  lineIn(partner) {
    return (this.turnStep === 1 || this.turnStep === 2) && Boolean(this.returned.get(partner.id)?.some((v) => typeof v?.line === "string" || (this.turnStep === 1 && v?.declined === true)));
  },

  // A partner's action that opens the partner's own window: the time in it is the visitor's, as on a
  // consent card, so the message's 90 seconds stand still until the window is done or closed. The
  // runtime counts so for its own cards and dialogs (engine.askVisitor) and not for this window, so
  // the page runs it as one of them; a card or another window of the message then waits for it.
  // Whatever runs there holds back every later card, so it ends with the action's own time limit
  // (signal) in any case. To be taken out once the runtime itself opens the window through
  // askVisitor: the two would wait for each other.
  inWindow(run, signal) {
    if (!this.composition) return run();
    return this.engine.askVisitor(() => new Promise((resolve, reject) => {
      const stop = () => reject(new Error("The action was stopped; outcome unknown."));
      if (signal?.aborted) return stop();
      signal?.addEventListener("abort", stop, { once: true });
      run().then(resolve, reject);
    }), this.composition);
  },

  // The tenant's page's action as the site's code sends it: offered is the code's own, or not there.
  withOffered({ offered, ...args }) {
    const lists = this.turnStep === 2 ? repair.offeredTimes(args.windows) : [];
    return lists.length ? { ...args, offered: lists } : args;
  },

  // The assistant's answers in the chat. Somebody else's text can tell it what to write there, so
  // nothing it writes may ask another site past a card. A link to an address this site does not
  // link itself becomes plain text with the whole address (linkKept); the chat is watched, so a
  // bubble that the runtime draws again is looked at again before the browser shows it. And a button
  // or a form the assistant draws runs no action: the runtime would send it to a partner's site after
  // a dialog of its own, which cannot show everything in it.
  guardChat(engine) {
    const chat = $("#ns-msgs");
    engine.onActionConfirm = async () => {
      chat?.append(node("div", "ns-msg bot", NO_BUTTON));
      return false;
    };
    if (!chat) return;
    const known = { site: location.origin, pages: repair.partners.map((p) => p.page) };
    const look = () => {
      for (const link of chat.querySelectorAll("a[href]")) {
        if (linkKept(link.href, known)) continue;
        const words = link.textContent;
        link.replaceWith(words === link.href ? words : `${words} (${link.href})`);
      }
    };
    look();
    new MutationObserver(look).observe(chat, { childList: true, subtree: true, attributes: true, attributeFilter: ["href"] });
  },

  get liveBusy() {
    return this.chatStarting || this.applyingProvider || this.turnActive || this.liveWork.size > 0
      || Boolean($(".ns-inputbar[data-turn-active=true], #ns-input:disabled"));
  },

  // A step or a message of the open chat runs: from its press until what it brought is on the board.
  get running() {
    return this.chatStarting || this.turnActive || this.liveWork.has(this.ending);
  },

  // The owner's limit stays the same while one runs: what it sends, and the booking it brings back from
  // the contractor's window, were worked out with that limit. And so it does once the visit is booked. Read only, not
  // disabled: the field keeps the focus, and what is in it can still be read. A step of the example run does not lock it.
  lockLimit() {
    const limit = $("#owner-limit");
    if (!limit) return;
    const booked = Boolean(repair.booking || this.unopened);
    limit.readOnly = this.running || Boolean(this.checking) || booked;
    $("#owner-limit-range").disabled = this.running || booked;
    Press.after("limit", () => this.drawLimitWhy());
  },

  // The line by the limit's field: next to it, that a step has locked it; under it, that the booking has, or with no limit
  // yet what to type. The booking's line takes a row of its own as soon as there is one, before step 3 has ended: the board
  // scrolls to the booking then, and a row that came later would push it down, out of sight in a browser that does not
  // keep what is scrolled to in its place (Safari).
  drawLimitWhy({ over = false } = {}) {
    const why = $("#owner-limit-why");
    const locked = this.running && !over && !repair.booking;
    draw(why, locked ? LIMIT_LOCKED : repair.booking ? BOOKED_STAYS : repair.ownerLimit === null && !this.unopened ? LIMIT_WANTED : "");
    why.className = locked ? "" : "under";
  },

  trackLive(work) {
    this.liveWork.add(work);
    const finished = () => {
      this.liveWork.delete(work);
      this.onLiveIdle();
    };
    work.then(finished, finished);
    return work;
  },

  // Idle, the example run may take the board over (example.js): not from under a press.
  onLiveIdle() {
    this.lockLimit();
    if (Press.holds("idle", () => this.onLiveIdle())) return;
    if (!this.liveBusy) document.dispatchEvent(new Event("board-live-idle"));
  },

  // A press of Send, a widget or Save and start (site.js) holds the controls until the runtime
  // starts the turn or says why not. One that has not become a turn in START_HOLD_MS (a model
  // list that never answers, a runtime line the page does not know) lets them go by itself.
  holdStart(flag) {
    this[flag] = true;
    this.lockLimit();
    clearTimeout(this.startTimer);
    this.startTimer = setTimeout(() => {
      if (!this[flag]) return;
      if (flag === "chatStarting") return this.chatStartFinished(this.turnActive);
      this.applyingProvider = false;
      this.onLiveIdle();
    }, START_HOLD_MS);
  },

  chatStartFinished(sent) {
    this.chatStarting = false;
    if (!sent) {
      // The page's own second message of a step did not start: the step ends as one that asked no site.
      if (this.again) {
        Activity.stop();
        this.notAsked(this.turnStep, this.named ?? []);
      }
      this.turnStep = null;
      this.named = null;
      this.asking = null;
      this.sent = null;
      this.again = false;
      this.pressed = null;
      this.render();
    }
    this.onLiveIdle();
  },

  // The rows of the partners a step's message names, when none of them was asked.
  notAsked(step, named, why = `Not asked. Press step ${step} again to ask it.`) {
    for (const id of named) if (!this.notes.has(id)) this.notes.set(id, why);
  },

  // "Plan the repair" next to a violation, or "Open" next to one with a booked visit. The limit is for one repair, so each
  // begins without one.
  plan(building, violation) {
    repair.ownerLimit = null;
    repair.start(building, violation);
    $("#owner-limit").value = "";
    this.limitAsked();
    this.unopened = null;
    this.checking = null;
    this.forgetPressed();
    this.lockLimit();
    this.notes.clear();
    this.questions.clear();
    this.silent = new Set();
    this.rows = new Map();
    this.ran = new Map();
    // The example run is not the visitor's: the tab keeps the board under it.
    if (!this.example?.on) KeptBoard.begin(repair);
    for (const line of document.querySelectorAll("#assistant-consents .consent-line")) line.remove();
    document.body.dataset.plan = "on";
    this.render();
    $("#plan-bar").scrollIntoView({ block: "start" });
    // A visit is booked for it in this tab: its board opens, as it was at the booking, and not an empty one that leads to a
    // second booking.
    const kept = !this.example?.on && bookedVisits().some((b) => b.violation === violation.id) && KeptBoard.read(building.label, violation.id);
    if (kept) this.trackLive(this.putBack(kept, { building, violation, sources: repair.sources }, { opened: true }));
  },

  // Where the board stands. With a repair planned body[data-plan] is "on": the board has the main column, and the list
  // over it is folded to the violation it is for, marked data-on-board (styles.css). At "list" the whole list is open, and
  // the board is in the side column with all that is on it. The board is moved, not only shown elsewhere, so the
  // keyboard goes through the page as the eye does. main.js writes the violation's number to data-plan when it picks
  // one: then the board has the main column if the list has that violation.
  place() {
    const board = $("#board");
    const { dataset } = document.body;
    const planned = !board.hidden;
    const row = planned ? $(`#answer [data-violation="${CSS.escape(repair.violation.id)}"]`) : null;
    for (const el of document.querySelectorAll("#answer [data-on-board]")) if (el !== row) el.removeAttribute("data-on-board");
    if (row && !("onBoard" in row.dataset)) row.dataset.onBoard = "";
    board.toggleAttribute("data-listed", Boolean(row));
    if (!planned) delete dataset.plan;
    else if (dataset.plan !== "on" && dataset.plan !== "list") dataset.plan = row ? "on" : "list";
    const main = dataset.plan === "on";
    if (main !== Boolean(board.closest(".col-main"))) (main ? $("#answer") : $("#sides")).after(board);
    $(".board-empty").hidden = planned;
    $("#plan-bar").hidden = !planned;
    draw($("#plan-list"), planned ? listLink(repair.building.violations?.length, !main) : "");
  },

  // The link over the violation: the whole list, or the board again.
  turnToList() {
    const { dataset } = document.body;
    const answer = $("#answer");
    const open = dataset.plan === "on";
    dataset.plan = open ? "list" : "on";
    this.place();
    if (!open) return;
    // All of the list comes into sight at once: a screen reader is not to read out every violation of it.
    answer.setAttribute("aria-live", "off");
    setTimeout(() => answer.setAttribute("aria-live", "polite"), LIST_QUIET_MS);
    if ($("[data-building]", answer)?.dataset.building === repair.building.id) return this.wholeList();
    // The list is another building's by now: this one's is asked for as by a search.
    this.wholeNext = true;
    $("#q").value = repair.building.label;
    $("#search button").click();
  },

  // All of the violations, as the link says, and not the first ten that main.js shows of a long list. The keyboard stays
  // on the link.
  wholeList() {
    if (!$("#show-all")) return;
    $("#show-all").click();
    $("#plan-list").focus({ preventScroll: true });
  },

  // A search, or an example of the day: what it finds is shown whole, also for the building of the board. The example
  // run is left first, and puts the page back as it was.
  searched() {
    Promise.resolve(this.example?.exit()).then(() => { this.listNext = true; });
  },

  // main.js has drawn the list anew.
  listDrawn() {
    const { dataset } = document.body;
    const other = $("#answer [data-building]")?.dataset.building !== repair.building?.id;
    const unfolds = dataset.plan === "on" && (this.listNext || other);
    if (unfolds) dataset.plan = "list";
    this.place();
    // The violation of an example of the day could not come into sight in a folded list.
    if (unfolds && this.listNext) $("#answer [data-selected]")?.scrollIntoView({ block: "nearest" });
    const whole = this.wholeNext && !other;
    this.listNext = this.wholeNext = false;
    if (whole) this.wholeList();
  },

  // The page was loaded again on a repair the tab has kept, and it is planned, if the copy still has it. copy: the building,
  // the violation and the sources as the page has them now. The board stays as Plan the repair leaves it until everything
  // kept has been checked again, and then shows all of it, or none: nothing is on it that the signatures do not say now.
  // Another repair planned meanwhile ends this one. opened: not the page was loaded again, but a booked visit is opened from
  // the list (plan). One that could not be checked stays booked: its board says so, and has nothing to press.
  async putBack(kept, copy, { opened = false } = {}) {
    if (!opened) this.loadedAgain = true;
    const mine = this.checking = {};
    const answers = KeptBoard.hasAnswers(kept);
    if (answers) {
      this.allowed = true;
      this.say(opened ? OPENING : CHECKING);
    }
    this.lockLimit();
    this.render();
    const back = await KeptBoard.workedOutAgain(kept, repair, copy);
    if (this.checking !== mine) return;
    this.checking = null;
    if (back) {
      Object.assign(repair, back.repair, { plans: repair.plans });
      this.ran = back.ran;
      KeptBoard.now = kept;
    }
    const booked = back ? null : bookedVisits().find((b) => b.violation === repair.violation?.id);
    if (booked) this.unopened = booked.reference;
    if (answers) this.say(booked ? notOpened(booked.reference) : !back ? NOT_BACK : opened ? "" : BACK);
    this.render();
    // The line is under the steps, below the edge of a low screen: it comes into sight, with what the steps ended with where it fits.
    if (answers) Press.after("back", () => { for (const el of [$("#board-result"), $("#board-message")]) el.scrollIntoView({ block: "nearest" }); });
  },

  // The board's line that asked for a limit, or said that the page was loaded again or a booked visit opened, is over: a
  // limit is given, or another repair is planned.
  limitAsked() {
    if ([LIMIT_FIRST, NOT_A_LIMIT, CHECKING, BACK, NOT_BACK, OPENING, notOpened(this.unopened)].includes($("#board-message")?.textContent)) this.say("");
  },

  // The limit counts for the site's code as soon as it is given, and the visit and its receipt only once it has been worked
  // out: a step or a choice pressed in between, as by a finger that goes from the field straight to the button, waits for
  // that (settled). Resolves to whether the limit was taken.
  setLimit(value) {
    return this.settling = this.takeLimit(value);
  },

  // Once the last limit given has been worked out, here or in the example run.
  settled() {
    return Promise.resolve(this.example?.on ? this.example.limiting : this.settling);
  },

  async takeLimit(value) {
    if (this.running) return this.render();
    const { plans } = repair;
    const result = await repair.setOwnerLimit(value);
    if (result.ok) this.limitAsked();
    // A field left empty while there is no limit yet has its own line under it.
    else if (value !== "" || repair.ownerLimit !== null) this.say(result.reason);
    if (result.ok && plans === repair.plans) KeptBoard.limit(repair);
    this.render();
    return result.ok;
  },

  // The owner's choice under the result (its buttons): the earliest visit after the deadline, another offer that fits, back
  // to the visit the code picks, or the limit that a line there tells of. With a visit booked there is none.
  // of: the offer's id, or the limit.
  async choose(what, of) {
    await this.settled();
    const example = this.example?.on ? this.example : null;
    if (this.running || example?.busy) return this.render();
    const { plans } = repair;
    if (what === "limit") await (example ?? this).setLimit(of);
    else {
      const result = await (what === "late" ? repair.takeLate() : what === "take" ? repair.take(of) : repair.backToEarliest());
      if (result.ok && plans === repair.plans && !example) KeptBoard[what === "late" ? "late" : "take"](repair);
    }
    this.render();
    // Once that is drawn, the button is gone: the keyboard goes on from what came of it, or with no visit yet from the
    // step to press.
    Press.after("choice", () => {
      const next = repair.visit() ? $("#board-result") : document.querySelector(`#board [data-step="${repair.step}"]:enabled`) ?? $("#board-result");
      if (next.id) next.tabIndex = -1;
      next.focus({ preventScroll: true });
      this.goOn(repair.step, { focus: false, asked: [] });
    });
  },

  // While the example run plays, the assistant's own messages do not touch its board.
  turnStarted() {
    if (this.turnActive || this.example?.on) return;
    this.turnActive = true;
    this.lockLimit();
    this.turn = new Map();
    this.written = new Map();
    this.heard = new Set();
    this.returned = new Map();
    this.answered = new Map();
    this.finished = new Set();
    this.noticed = new Set();
    this.ownNotice = false;
    this.ownTools = 0;
    this.ownAnswers = 0;
    this.turnPlan = repair.plans;
    if (!this.holdLeft()) this.setTrouble(null);
    Activity.start(this.turnStep);
    if (this.again) Activity.say(ASKING_AGAIN);
    this.render();
    if (!this.turnStep) this.chatInSight();
  },

  // A partner's network has finished in this browser: the runtime notes its answer in the
  // trace, and the page hands it to the site's code, with what that partner's own page returned
  // in this message. This site's model does not carry it.
  traced(ev) {
    if (this.example?.on) return;
    Activity.saw(ev);
    if (ev.kind === "model_call") return this.watchModel(ev);
    // The time can also run out between two model calls: only the message itself then ends with it.
    if (ev.kind === "run" && ev.phase === "end" && ev.error === OUT_OF_TIME) return this.outOfTime();
    if (ev.phase === "note" && ev.kind === "tool_result" && !repair.partnerByHost(ev.origin)) this.ownTools += 1;
    if (ev.phase !== "note" || ev.kind !== "agent_result") return;
    const partner = repair.partnerByHost(ev.origin);
    if (!partner || partner.network !== ev.network) return;
    // The trial model's notice is not the partner's answer: the partner's row stays as it was.
    if (this.noticed.has(partner.id)) return;
    this.finished.add(partner.id);
    if (String(ev.text ?? "").trim()) this.heard.add(partner.id);
    // Only a step changes what the board has of the offers and the tenant's door: what a partner says in the
    // open chat stays there. A visit the visitor booked in the contractor's window is booked, whoever asked.
    if (!this.turnStep && !this.bookedIn(partner.id)) return;
    // The line its page returned is with the site's code already (watchBridges).
    if (!this.lineIn(partner)) this.take(partner, ev.text);
  },

  // Whether a contractor's window has returned a booking in the current message.
  bookedIn(id) {
    return Boolean(this.returned.get(id)?.some((v) => v?.ok === true && v.reference));
  },

  // A step begins to ask these partners: until each has answered or been declined, the board says how many answers are
  // still to come, and not that nothing fits.
  askedFrom(step, ids) {
    this.asking = { step, plan: repair.plans, ids, all: ids.length, left: new Set(ids) };
  },

  // A step pressed while a message runs: an answer is on the board, and the next step can be pressed, before the message has
  // ended, by the seconds that another contractor or the assistant's own words after a Decline take. The press is kept, and
  // the board says so at once. A second press of the step that runs is the same press, unless one of its partners has
  // been declined or has brought nothing the board can use: then it asks again.
  keepPress(step) {
    const { asking } = this;
    const failed = (id) => !asking.left.has(id) && (this.turn.get(id) === "decline" || repair.rejected.has(id) || (step === 3 && !repair.booking));
    if (step === this.turnStep && !asking?.ids.some(failed)) {
      this.pressedOver = Date.now();
      return;
    }
    this.pressed = { step, plans: repair.plans };
    // The running step's line has it; in the example run there is no such line.
    if (this.example?.on) this.say(startsNext(step));
    Activity.draw();
    this.render();
  },

  forgetPressed() {
    if (!this.pressed) return;
    if ($("#board-message").textContent === startsNext(this.pressed.step)) this.say("");
    this.pressed = null;
    Activity.draw();
    this.render();
  },

  // The message has ended: the step that was pressed meanwhile goes out as if it were pressed now, when the board is still that of
  // the same repair and has it as a step to send. Not under a step's message that the page has sent once more by itself.
  sendPressed() {
    const { pressed } = this;
    if (!pressed || this.running) return;
    this.forgetPressed();
    if (pressed.plans === repair.plans && (pressed.step === repair.step || (pressed.step === 1 && !repair.booking)) && !this.unopened) this.press(pressed.step);
  },

  // A partner's answer to the site's code: what its page returned in this message, and its assistant's words.
  take(partner, words) {
    const { asking } = this;
    const returned = this.returned.get(partner.id) ?? [];
    repair.takeAnswer(partner.id, words, { step: this.turnStep, returned, plan: this.turnPlan }).then((r) => {
      if (asking?.left.delete(partner.id)) Activity.answered(partner.id, asking.left);
      if (r.ok || r.declined) {
        this.heard.add(partner.id);
        this.notes.delete(partner.id); // of a line before this one in the same message
        this.questions.delete(partner.id);
        KeptBoard.answer(repair, partner, r.booking, returned, this.ran);
      }
      // Step 1 brought no offer line but a question: that is no refusal, and the row quotes it.
      const question = !r.ok && asking?.step === 1 && /\?/.test(words) && NO_OFFER_LINE.exec(r.reason)?.[1];
      if (question) this.questions.set(partner.id, question);
      else if (!r.ok && r.reason) this.notes.set(partner.id, r.reason === NOT_CONFIRMED && !this.windowOpened() ? NOT_OPENED : r.reason);
      // A new offer on the board: what the tenant's page said of the ones before it is over.
      if (r.ok && r.results) this.notes.delete(repair.tenant.id);
      this.render();
    });
  },

  // The visitor's AI provider: a call it refused, one whose answer the browser did not give to
  // the page, one whose answer broke off, or one that has not answered for a minute (the runtime
  // waits for it until the message's 90 seconds run out: outOfTime). A refusal is read from the
  // provider's own text; the line saying what the visitor can do comes once the message has ended,
  // when the board knows what the step got, and the step buttons wait as long as the provider said.
  watchModel(ev) {
    this.waiting ??= new Map();
    if (ev.phase === "start") {
      this.waiting.set(ev.id, setTimeout(() => this.setTrouble({ kind: "silent" }), PROVIDER_SILENT_MS));
      return;
    }
    if (ev.phase !== "end") return;
    clearTimeout(this.waiting.get(ev.id));
    this.waiting.delete(ev.id);
    // The trial model's notice of a visitor's state (its allowance used up, off or busy): an answer
    // of HTTP 200 whose sentence the chat shows as it is, with its code in X-Site-Model. The step
    // stops there, as on a refusal; used up or off, the panel for that takes the trial band's place.
    const notice = ev.status === "ok" && ev.respModel === SITE_NOTICE_MODEL;
    const partner = ev.origin ? repair.partnerByHost(ev.origin) : null;
    this.count(ev, partner, ev.status === "ok" && !notice);
    if (partner && notice) this.noticed.add(partner.id);
    if (!partner) this.ownNotice = notice;
    if (notice) {
      const { code, limit = null } = this.refusalText.notice?.() ?? { code: "busy" };
      this.trouble = { kind: "trial", code, limit, http: 200, step: this.turnStep };
      if (code === "used-up" || code === "off") Access.set("needed", code, limit);
      if (!this.turnActive) this.setTrouble(this.trouble);
      return;
    }
    if (ev.status !== "error") {
      if (ev.status === "ok" && !partner) this.ownAnswers += 1;
      if (ev.status === "ok" && !this.waiting.size && this.trouble?.kind === "silent") this.setTrouble(null);
      return;
    }
    if (ev.error === OUT_OF_TIME) return this.outOfTime();
    // A refusal inside the stream of an answer with HTTP 200: the provider's reply is in the runtime's
    // trace, not among the refused responses the page keeps.
    const inStream = ev.httpStatus < 400 && ev.responseText;
    const refused = inStream ? { status: Number(/\(HTTP (\d{3})\)/.exec(ev.error)?.[1]), text: ev.responseText, at: Date.now() } : this.refusalText(ev.error);
    if (!refused) {
      const kind = CUT_SHORT.test(ev.error) ? "cut-short" : this.refusalText.unheard?.(ev.error);
      if (!kind) return;
      this.trouble = kind === "not-reached" && Access.trial ? { kind: "trial", code: kind, step: this.turnStep } : { kind, step: this.turnStep };
      if (!this.turnActive) this.setTrouble(this.trouble);
      return;
    }
    // The trial model's own refusal: its code says which, and one with no code, inside its stream, is
    // the trial model busy. Used up or off, the page has no model until the visitor connects one, so
    // the panel for that takes the trial band's place.
    const code = refused.siteModel ?? (Access.trial ? "busy" : null);
    if (code) {
      this.trouble = { kind: "trial", code, http: refused.status, step: this.turnStep };
      if (code === "used-up" || code === "off") Access.set("needed", code);
      if (!this.turnActive) this.setTrouble(this.trouble);
      return;
    }
    const read = readRefusal(refused.status, refused.text, this.engine?.byokKey);
    if (read.holdS) this.hold(refused.at + read.holdS * 1000);
    const trouble = this.trouble = { ...read, model: ev.model || this.engine?.modelOverride || "", step: this.turnStep };
    // The line of a payment says whether there is a way back to the trial model: it waits for that.
    if (read.kind === "credit") trouble.ready = Access.trialOn().then((on) => { trouble.back = on; });
    if (!this.turnActive) Promise.resolve(trouble.ready).then(() => { if (this.trouble === trouble) this.showLine(); });
  },

  // A model call that has ended, for the line under the step buttons (callsWords): in a step this site's assistant
  // sends the requests and a partner's reads them; the rest is the open chat's. tokens and usd are what the
  // provider sent with its answer: the tokens as every provider with an OpenAI-compatible API counts them, the
  // price in dollars as OpenRouter gives it, or Otari, as text ("cost_usd":"0.000189"). Null when it sent none, and when
  // the call was made on an account of the visitor's elsewhere (is_byok), whose price is not in it.
  count({ usage, model }, partner, answered) {
    const sent = (value) => typeof value === "number" && value >= 0;
    const otari = usage?.cost_usd;
    const usd = usage?.cost ?? (typeof otari === "string" && /\d/.test(otari) ? Number(otari) : otari);
    this.model = model;
    this.calls.push({ plan: this.turnPlan, by: !this.turnStep ? "chat" : partner ? "read" : "send", step: this.turnStep, whose: partner ? Called(partner) : SITE_NAME, answered,
      tokens: sent(usage?.total_tokens) && usage.total_tokens > 0 ? usage.total_tokens : null, usd: sent(usd) && !usage.is_byok ? usd : null });
  },

  // The folded lines at the foot of the board: what the run is made of, in their summary, and the line of the model calls
  // once a step has made one: those of this repair, and not of one planned before it on the same page. They are drawn between
  // the messages: the count of a running one is not over. The example run calls no model. With no model to run a step on, the
  // panel that leads on to one stands over them, in sight.
  drawAbout() {
    const about = $("#about-run");
    const panel = $("#key-panel");
    const needed = Access.state === "needed";
    if (needed === about.contains(panel)) (needed ? about : $("#board-calls")).before(panel);
    if (this.turnActive) return;
    const example = Boolean(this.example?.on);
    const own = this.calls.filter((call) => call.plan === repair.plans);
    const made = !example && own.some((call) => call.by !== "chat");
    draw($("summary", about), aboutRunWords({ samples: repair.partners.some((p) => isSample(p.name)), calls: made ? own.length : 0,
      on: example ? "recorded answers" : Access.trial ? "trial model" : document.body.dataset.key === "set" ? "your AI provider" : "" }));
    const line = $("#board-calls");
    line.hidden = !made;
    if (line.hidden) return;
    const on = this.engine.publisherFundedLLM ? `${SITE_MODEL.label}, the trial model ${SITE_NAME} pays for` : `${this.model}, your ${Access.provider} key`;
    draw(line, `${callsWords(own, { site: SITE_NAME, on, again: this.loadedAgain })} `, Object.assign(node("button", "link", "See every call"), { type: "button", id: "see-calls" }));
    // The same calls one by one, over the runtime's own list of all that its agents did.
    const rows = $("#ns-log #ns-rows");
    if (!rows) return;
    if (!$("#calls-table")) rows.before(Object.assign(node("table", "", ""), { id: "calls-table" }));
    const row = (tag, cells) => {
      const tr = node("tr", "", "");
      tr.append(...cells.map((text) => node(tag, "", text)));
      return tr;
    };
    const [head, ...calls] = callsTable(own);
    draw($("#calls-table"), row("th", head), ...calls.map((cells) => row("td", cells)));
  },

  // The table of the page's model calls, and the list of all else its agents did: the chat's Developer view. Beside the board it is in
  // the side column, which scrolls by itself, and the board stays where it is; with one column the page goes to the list.
  seeCalls() {
    const panel = $("#chat-panel");
    const log = $("#ns-log");
    if (!panel || !log) return;
    panel.open = true;
    if ($("#agent-app").dataset.dev !== "true") $("#ns-devtoggle").click();
    log.tabIndex = -1;
    log.focus({ preventScroll: true });
    const side = $(".col-side");
    if (getComputedStyle(side).position === "sticky") side.scrollTop += log.getBoundingClientRect().top - Math.max(0, side.getBoundingClientRect().top) - 8;
    else log.scrollIntoView({ block: "start" });
  },

  // The name of the conversation that a site's agents have at Otari (runtime/llm.js), which shows every one as a
  // session of the visitor's traces: one for this site's assistant and one for each partner's, new with every
  // repair planned. It says nothing of the repair.
  conversationOf(origin) {
    return `${SITE_NAME.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-${PAGE_ID}-${repair.plans}-${repair.partnerByHost(origin)?.id ?? "front"}`;
  },

  // The message's 90 seconds of its agents' time ran out: the runtime stops the model calls that still
  // run, here and at the partners, and starts no other, so the message ends. It is known by the
  // runtime's words: the error's name is not the same in every browser.
  outOfTime() {
    this.trouble = { kind: "late", step: this.turnStep };
  },

  setTrouble(trouble) {
    this.trouble = trouble;
    this.showLine();
  },

  // Seconds left until the provider takes a new request, by its last refusal; 0 when none, and
  // in the example run, which asks no provider.
  holdLeft() {
    if (this.example?.on) return 0;
    return Math.max(0, Math.ceil((this.holdUntil - Date.now()) / 1000));
  },

  hold(until) {
    this.holdUntil = until;
    clearInterval(this.ticker);
    const tick = () => {
      if (Press.holds("count", tick)) return;
      const left = this.holdLeft();
      this.render();
      for (const count of document.querySelectorAll("[data-count]")) count.textContent = clock(left);
      if (!left) {
        clearInterval(this.ticker);
        this.showLine();
      }
    };
    this.ticker = setInterval(tick, 1000);
    this.render();
  },

  // What the step of the refused message got, and whether that is all it asked for.
  progress(step) {
    if (step === 1) {
      const answered = repair.contractors.filter((p) => repair.offers.has(p.id) || repair.rejected.has(p.id));
      const missing = repair.contractors.filter((p) => !answered.includes(p) && this.turn.get(p.id) !== "decline");
      if (!answered.length) return { got: "", done: false, missing };
      // One whose card was allowed did not answer; one that the step had not come to was not asked.
      const unasked = missing.filter((p) => this.turn.get(p.id) !== "allow");
      const silent = missing.filter((p) => !unasked.includes(p));
      const got = missing.length ? `${[`${names(answered)} answered`, silent.length ? `${names(silent)} did not` : "", unasked.length ? `${names(unasked)} ${unasked.length > 1 ? "were" : "was"} not asked` : ""].filter(Boolean).join("; ")}. `
        : `${answered.length === 2 && repair.contractors.length === 2 ? "Both contractors" : names(answered)} answered. `;
      return { got, done: !missing.length, missing };
    }
    if (step === 2 && repair.answers) return { got: "The tenant's page answered. ", done: true };
    if (step === 3 && repair.booking) return { got: `Booked: reference ${repair.booking.reference}. `, done: true };
    return { got: "", done: false };
  },

  // The provider line, next to the model settings and on the board. Every variant links the
  // example run but the one of a call still waited for, the trial model's busy, too-large and off
  // lines and those of a provider's answer that did not reach the page, broke off or was cut short.
  // The countdown sits in a part of its own, which screen readers do not read out each second.
  showLine() {
    const line = $("#provider-line");
    if (!line || Press.holds("message", () => this.showLine())) return;
    const t = this.trouble;
    const next = repair.step;
    const { got, done, missing } = t?.step ? this.progress(t.step) : { got: "", done: false };
    const left = this.holdLeft();
    const run = { link: RECORDED_RUN };
    const count = { count: clock(left) };
    // What the visitor sends next: the same step again when it did not get all it asked for
    // (step 1 only for the contractors that did not answer), else the next step, or any
    // message when no step was running.
    const again = t?.step && next && next !== "done" && !done ? " again" : "";
    const label = !t?.step || !next || next === "done" ? "a new message" : !again ? `step ${next}`
      : t.step === 1 && missing?.length && missing.length < repair.contractors.length ? `step 1 for ${names(missing)}` : `step ${t.step}`;
    const Label = label[0].toUpperCase() + label.slice(1);
    // An error of the provider's or of its model's, or an answer lost on the way of a provider that has answered this page
    // before: nothing is to be changed, only the step pressed again, unless that has just failed too.
    const once = this.fails < 2 && (t?.kind === "error" || this.calls.some((call) => call.answered));
    const press = `${t?.step ? "Press" : "Send"} ${label}${again}`;
    // The provider's HTTP status is not in the words: it is in the line's title and data-http.
    let parts = null;
    if (!t || (done && next === "done")) parts = null;
    else if (once && (t.kind === "not-reached" || t.code === "not-reached")) {
      parts = [`${got}No answer from ${Access.trial ? "the trial model" : "your AI provider"} reached this page this time. ${press}.`];
    } else if (once && t.kind === "error") {
      parts = [`${got}Your AI provider had an error this time.${itSaid(t.said)} ${press}, or `, run, "."];
    } else if (t.kind === "trial") {
      const words = got + ((t.limit === "visitor" && VISITOR_LINES[t.code]) || (TRIAL_LINES[t.code] ?? TRIAL_LINES.busy));
      parts = words.endsWith(" or ") ? [words, run, "."] : [words];
    } else if (t.kind === "silent") {
      parts = [`Still waiting: ${Access.trial ? "the trial model" : "your AI provider"} has not answered for ${PROVIDER_SILENT_MS / 1000} seconds. ${this.turnStep ? "The step" : "The message"} stops by itself at 90 seconds.`];
    } else if (t.kind === "late") {
      parts = [`${got}${Access.trial ? "The trial model" : "Your AI provider"} did not finish within the 90 seconds each message gets. `
        + `Try ${label}${again}, ${Access.trial ? "connect your own AI provider" : SWITCH}, or `, run, "."];
    } else if (t.kind === "not-reached") {
      parts = [got + NOT_REACHED];
    } else if (t.kind === "broke-off" || t.kind === "cut-short") {
      // Which step to press again, unless the step has all it asked for or a partner's row says it.
      const anew = `Press step ${t.step} again`;
      const told = !t.step || done || [...this.notes.values()].some((note) => note.includes(anew));
      parts = [`${got}The answer from ${Access.trial ? "the trial model" : "your AI provider"} ${t.kind === "cut-short" ? "was cut off at its length limit" : "broke off before it was complete"}.${told ? "" : ` ${anew}.`}`];
    } else if (t.kind === "minute") {
      const rate = t.tokensPerMinute ? `takes ${t.tokensPerMinute.toLocaleString("en-US")} tokens a minute` : t.tokens ? "limits tokens per minute"
        : t.perMinute ? `takes ${t.perMinute} requests a minute` : "limits requests per minute";
      parts = left ? [`${got}Your AI provider ${rate}, so ${label} can be sent${again} in `, count, ", or ", run, "."]
        : [`${got}Your AI provider ${rate}. ${Label} can be sent${again} now, or `, run, "."];
    } else if (t.kind === "day") {
      parts = [`${got}Your AI provider's daily limit is used up${t.perDay ? ` (${t.perDay} requests a day)` : ""}. Connect another provider ${AGAIN}, or `, run, "."];
    } else if (t.kind === "busy") {
      const busy = `${got}Your AI provider is busy right now${t.model ? ` (${t.model})` : ""}. Try ${label}${again}`;
      parts = left ? [`${busy} in `, count, `, ${OTHER_MODEL}, or `, run, "."] : [`${busy}, ${OTHER_MODEL}, or `, run, "."];
    } else if (t.kind === "limit") {
      parts = [`${got}Your AI provider's limit is used up for now. ${SWITCH_}, or `, run, "."];
    } else if (t.kind === "error") {
      parts = [`${got}Your AI provider had an error.${itSaid(t.said)} Try ${label}${again}, ${SWITCH}, or `, run, "."];
    } else {
      const [what, todo] = t.kind === "credit" ? paymentLine(t) : REFUSED_LINES[t.kind];
      parts = [`${got}Your AI provider ${what}${itSaid(t.said)} ${todo}, or `, run, "."];
    }
    // A step that got all it asked for is not a refusal: the board shows its result. Nor is a call still waited for.
    const tone = !parts ? "" : done || t.kind === "silent" ? "wait" : "refusal";
    for (const el of [line, $("#board")?.hidden ? null : $("#board-message")]) {
      if (!el) continue;
      el.dataset.tone = tone;
      if (parts && t.http) {
        el.dataset.http = String(t.http);
        el.title = `The ${t.kind === "trial" ? "trial model" : "AI provider"} answered HTTP ${t.http}.`;
      } else {
        delete el.dataset.http;
        el.removeAttribute("title");
      }
      if (t?.kind === "trial" && parts) el.dataset.trial = t.code;
      else delete el.dataset.trial;
      el.replaceChildren(...(parts ?? []).map((p) => {
        if (typeof p === "string") return document.createTextNode(p);
        if (p.link) return Object.assign(document.createElement("a"), { href: "#recorded-run", textContent: p.link });
        const span = Object.assign(document.createElement("span"), { textContent: p.count });
        span.dataset.count = "";
        span.setAttribute("aria-live", "off");
        return span;
      }));
    }
    line.hidden = !parts;
    line.setAttribute("role", tone === "refusal" ? "alert" : "status");
  },

  // After a message: a partner that was allowed but whose answer never reached the site's
  // code did not answer. The board says so in its row, with the step to retry.
  async turnEnded() {
    if (!this.turnActive) return;
    this.turnActive = false;
    this.composition = null;
    Press.after("asked", () => { for (const el of document.querySelectorAll('#assistant-consents [data-line="asking"], .window-card')) el.remove(); });
    const step = this.turnStep;
    const named = this.named ?? [];
    const noSite = !this.example?.on && noSiteAsked({ step, moved: this.turnPlan !== repair.plans, cards: this.turn.size, heard: this.heard.size,
      returned: this.returned.size, tools: this.ownTools, answers: this.ownAnswers, trouble: this.trouble, notice: this.ownNotice, hold: this.holdLeft() });
    const second = this.again;
    this.turnStep = null;
    this.named = null;
    this.asking = null;
    this.sent = null;
    this.again = false;
    // The assistant answered a step's message and asked no site: the page sends the step once more by
    // itself, and says nothing of the first message but that. The running step's line stays.
    if (noSite && !second && this.sendStep(step, { again: true }) === true) {
      Activity.say(ASKING_AGAIN);
      const first = this.replyBubble(step);
      if (first) this.stepReply(first, step, REPLY_AGAIN);
      return;
    }
    Activity.stop();
    this.fails = this.trouble && [this.trouble.kind, this.trouble.code].some((kind) => ["error", "not-reached"].includes(kind)) ? this.fails + 1 : 0;
    if (this.example?.on) return;
    if (!step) this.chatEnded();
    await Promise.all([repair.answering, this.trouble?.ready]);
    // The contractor's window returned a booking, and its assistant's last answer never came (the
    // provider refused it, or it broke off): the booking counts all the same, in a step or in the
    // open chat, and that contractor did answer.
    for (const [id, returned] of repair.booking ? [] : this.returned) {
      if (this.notes.has(id) || !this.bookedIn(id)) continue;
      const taken = await repair.takeAnswer(id, "", { returned, step: 3 });
      if (taken.ok) {
        this.heard.add(id);
        KeptBoard.answer(repair, repair.partners.find((p) => p.id === id), taken.booking, returned, this.ran);
      } else this.notes.set(id, taken.reason);
    }
    // Whether pressing the step again can ask a partner: not while the provider (or the trial
    // model) refuses for longer than a short wait, or until the visitor changes something.
    const stopped = this.holdLeft() > COUNT_MAX_S || (this.trouble?.kind === "trial" && Access.state === "needed")
      || STOPS.has(this.trouble?.kind);
    const who = Access.trial || this.trouble?.kind === "trial" ? "the trial model" : "your AI provider";
    // A step pressed meanwhile would be refused as well: the line that says why stands, and the visitor presses again.
    if (stopped || this.holdLeft()) this.pressed = null;
    // Another violation planned while the message ran: what its partners did says nothing about this one.
    const moved = this.turnPlan !== repair.plans;
    for (const [id, decision] of moved ? [] : this.turn) {
      if (decision !== "allow") continue;
      const got = step === 1 ? repair.offers.has(id) || repair.rejected.has(id)
        : step === 2 ? Boolean(repair.answers) || repair.outcome?.agreed === false
          : step === 3 ? Boolean(repair.booking) : true;
      if (!got && !this.notes.has(id) && !this.questions.has(id)) {
        if (step === 1) this.silent.add(id);
        this.notes.set(id, step === 3 ? (this.windowOpened() ? NOT_CONFIRMED : NOT_OPENED)
          : stopped ? `Asked; no answer came back before ${who} stopped the step. Press step ${step} again.` : `Did not answer. Press step ${step} again to ask it.`);
      }
    }
    // A step message the assistant answered: a partner it names that got no card and sent no
    // answer was not asked (the model asked no one, or the runtime skipped the call for its
    // limits before the card), and the chat's line is the site's. With no answer (a provider's
    // refusal ended the message), the provider's line says what happened, and the row of a partner that the
    // step had not come to says so once another was asked. An answer that is the
    // trial model's notice stays in the chat as it is: it says what to do, and so does the line.
    const reply = step ? this.replyBubble(step) ?? this.emptyAnswer() : null;
    if (step && !moved && (reply || noSite || this.turn.size)) {
      this.notAsked(step, named.filter((id) => !this.turn.has(id) && !this.heard.has(id)), stopped ? `Not asked: ${who} stopped the step.` : undefined);
    }
    if (reply && !this.ownNotice) this.stepReply(reply, step, this.replyLine(named));
    this.render();
    if (this.trouble && this.trouble.kind !== "silent") this.showLine();
    // The word by the limit that a step has locked it goes before the board scrolls to what the step ended with: on a phone it has a
    // row of its own over that.
    Press.after("limit", () => this.drawLimitWhy({ over: true }));
    // A keyboard visitor waited on the running step's line, which is gone now, or lost the focus
    // with a closed card or window.
    Press.after("focus", () => {
      const waited = Activity.hadFocus || document.activeElement === document.body;
      Activity.hadFocus = false;
      this.goOn(step, { focus: waited, asked: named });
    });
    // All that ends with a message of the open chat is drawn: its answer once more, for Safari does not keep in its place what is
    // scrolled to, when something over it grows after that.
    if (!step) this.chatInSight();
  },

  // A step has ended, or a message of the open chat (step null). focus: the keyboard goes to the next step that can be
  // sent, else to what the step ended with. And what a step ended with comes into sight, with the step buttons where they
  // fit: the lines under them, or what the row of a partner it asked says of a step 2 or 3 that brought nothing, and of a
  // step 1 with no line there.
  goOn(step, { focus, asked }) {
    const next = document.querySelector(`#board [data-step="${repair.step}"]:enabled`);
    const ended = [...document.querySelectorAll("#board-message, #board-result")].find((el) => el.textContent);
    if (focus && next) next.focus({ preventScroll: Boolean(step) });
    else if (focus && ended) {
      ended.tabIndex = -1;
      ended.focus({ preventScroll: Boolean(step) });
    }
    if (!step) return;
    const lines = [...document.querySelectorAll("#board-answers, #board-message, #board-result")].filter((el) => el.textContent);
    const rows = step === 1 && lines.length ? [] : asked.filter((id) => this.notes.has(id)).map((id) => $(`[data-party="${id}"] .party-note`));
    // Of one higher than the window its beginning: the visit, or the booking's reference.
    for (const el of [...document.querySelectorAll("#board .steps"), ...lines, ...rows]) el?.scrollIntoView({ block: el.offsetHeight > innerHeight - 24 ? "start" : "nearest" });
  },

  // The assistant asks the visitor something in the chat (such as to open a contractor's window).
  askedInChat() {
    Activity.say("Waiting for your answer in the chat.");
  },

  // A step's message, as the chat shows it: the step's name, with the exact text the assistant
  // got under "Exact message". The runtime draws the bubble; the page only rewrites its content.
  stepBubble(bubble) {
    const sent = this.sent;
    if (!sent || bubble.textContent.trim() !== sent.text) return;
    this.sent = null;
    const exact = Object.assign(document.createElement("details"), { className: "step-exact" });
    exact.append(node("summary", "", "Exact message"), node("p", "", sent.text));
    bubble.replaceChildren(node("b", "", `Step ${STEP_TITLES[sent.step]}`), exact);
    // Not data-step: the board's step buttons are found by that, and the chat is on the board.
    bubble.dataset.stepMessage = String(sent.step);
  },

  // The assistant's final answer to a step's message: after the step's bubble and before the
  // visitor's next one, the last bubble of the assistant that is not a card, a prompt, the
  // running line or an error (the runtime writes an error as "⚠️ …").
  replyBubble(step) {
    const all = [...document.querySelectorAll("#ns-msgs .ns-msg")];
    const from = all.findLastIndex((m) => m.matches(`.ns-msg.user[data-step-message="${step}"]`));
    if (from < 0) return null;
    const after = all.slice(from + 1);
    const next = after.findIndex((m) => m.matches(".ns-msg.user"));
    return (next < 0 ? after : after.slice(0, next))
      .filter((m) => m.matches(".ns-msg.bot:not(.ns-consent, .ns-linker, .ns-turn-status)") && !m.textContent.trim().startsWith("⚠"))
      .at(-1) ?? null;
  },

  // What the chat has got since the visitor's last message; guidance typed while it ran is a part of it.
  sinceAsked() {
    const all = [...document.querySelectorAll("#ns-msgs > *")];
    return all.slice(all.findLastIndex((m) => m.matches(".ns-msg.user:not(.ns-steering-message)")) + 1);
  },

  // Whether a contractor's window has opened in the current message: the runtime's prompt for it says so.
  windowOpened() {
    return this.sinceAsked().some((m) => m.matches(".ns-action-window") && m.querySelector(".ns-consent-done")?.textContent.startsWith("✓"));
  },

  // An answer of the model with no words and nothing to press: the runtime takes its bubble away, so the
  // chat would show nothing at all. A bubble for the page's line in its place; null when there is an answer,
  // or an error in place of one.
  emptyAnswer() {
    const chat = $("#ns-msgs");
    if (!chat || this.sinceAsked().some((m) => m.matches(".ns-msg.bot:not(.ns-consent, .ns-linker, .ns-turn-status), .ns-presentation"))) return null;
    return chat.appendChild(node("div", "ns-msg bot", ""));
  },

  // The end of a message of the open chat: what its answer does not say itself, that no partner was asked
  // for it, or that there is none.
  chatEnded() {
    const asked = [...this.turn.values()].includes("allow");
    const empty = this.emptyAnswer();
    if (empty) empty.textContent = asked ? NO_ANSWER : `${NO_ANSWER} ${NOTHING_DONE}`;
    else if (!asked && !this.ownNotice && !this.sinceAsked().some((m) => m.textContent.trim().startsWith("⚠"))) $("#ns-msgs")?.append(node("p", "chat-note", NO_OTHER_SITE));
    this.chatInSight();
  },

  // The runtime brings the end of the conversation into sight within the chat, which here is as long as what is said in it:
  // it is the column with the chat, or the page, that scrolls. So the board brings into sight the question as it is sent, and
  // the answer once it is there, of one longer than the window its beginning.
  chatInSight() {
    Press.after("chat-sight", () => {
      const [answer] = this.sinceAsked();
      const last = $("#ns-msgs")?.lastElementChild;
      if (!last || !$("#chat-panel")?.open) return;
      const long = answer && last.getBoundingClientRect().bottom - answer.getBoundingClientRect().top > innerHeight - 40;
      (long ? answer : last).scrollIntoView({ block: long ? "start" : "nearest" });
    });
  },

  // The step's answer, as the chat shows it: the site's line, and the model's words, when they
  // differ, folded under it in the same bubble. The runtime draws the bubble; the page only
  // rewrites its content, as for the step's message.
  stepReply(bubble, step, line) {
    bubble.dataset.stepReply = String(step);
    if (!bubble.textContent.trim()) bubble.textContent = line;
    if (bubble.textContent.trim() === line) return;
    const own = Object.assign(document.createElement("details"), { className: "step-own" });
    // The model's words as the runtime rendered them: a paragraph each, a list or a table as is.
    const words = bubble.children.length ? [...bubble.childNodes] : [node("p", "", bubble.textContent.trim())];
    own.append(node("summary", "", "The assistant's own words"), ...words);
    bubble.replaceChildren(node("p", "step-line", line), own);
  },

  // Step 3: the contractor's site opens its own window. The runtime asks for that in the chat;
  // the board asks the same on a card in the contractor's row, and its button presses the
  // runtime's own in the same click, so the browser lets the window open as from the visitor.
  // When the window has not opened 2 seconds later (a pop-up blocker), the chat opens on the
  // runtime's prompt, which says what to do. Returns false when the prompt is not for a
  // partner on the board: the chat then asks, as before.
  windowCard(prompt) {
    if ($("#board").hidden) return false;
    const host = /Opens on (\S+)/.exec(prompt.querySelector(".ns-consent-sub")?.textContent ?? "")?.[1];
    const partner = host ? repair.partnerByHost(host) : null;
    const slot = partner && document.querySelector(`[data-party="${partner.id}"] .consent-slot`);
    const open = prompt.querySelector('button[data-d="open"]');
    if (!slot || !open) return false;
    const name = shownName(partner.name);
    const title = `${name} opens its own window to confirm the visit.`;
    const opened = () => Boolean(prompt.querySelector(".ns-consent-done"));
    Press.after("window", () => {
      if (opened()) return;
      slot.innerHTML = trustedHtml(`<div class="window-card" role="group" aria-label="${esc(title)}">`
        + `<p class="consent-title" tabindex="-1"><b>${esc(name)}</b> opens its own window to confirm the visit.</p>`
        + '<button type="button" data-open-window>Open the window</button></div>');
      const card = $(".window-card", slot);
      // The prompt is done once the window opened or the step stopped: the card goes with it.
      new MutationObserver((records, watch) => {
        if (!opened()) return;
        watch.disconnect();
        Press.after(card, () => card.remove());
      }).observe(prompt, { childList: true, subtree: true });
      $("[data-open-window]", card).addEventListener("click", () => {
        open.click();
        if (opened()) return Activity.say(`Waiting for ${whose(name)} window.`);
        setTimeout(() => Press.after("chat", () => {
          if (opened() || !prompt.isConnected) return;
          const panel = document.querySelector("#chat-panel");
          if (panel) panel.open = true;
          this.askedInChat();
          open.focus();
        }), WINDOW_WAIT_MS);
      });
      this.render();
      Activity.say(`Waiting for you to open ${whose(name)} window, on the card in its row.`);
      $("[data-open-window]", card).focus({ preventScroll: true });
      cardIntoSight(card);
    });
    return true;
  },

  // The consent card, in the row of the partner being asked. The rule: a partner's site gets
  // either exactly the request the code wrote for the running step, or a text the visitor saw
  // whole on the card and allowed. In step 2 the contractors' signed lists of offered times go to the
  // tenant's page with the request, and its card says so; with a text of the open chat none goes (withOffered).
  // In step 3 the address and the tenant's signed answer go to the picked contractor once the visitor opens its
  // window, and its card says so; and with a text of the open chat too, when it books the picked visit.
  // A step's message asks only the partners it names, each with the request the code wrote. A
  // call to any other partner gets no card and never reaches that partner's site, and the model gets
  // the reason as the tool's error, with whom to ask. A call to a named partner with another text
  // than the code's gets the card of the code's request, and once it is allowed that request goes in its
  // place (sendWritten); the partner's row says so. With no request of the code's to put in its place, such as
  // after another violation has been planned, nothing is sent. A second request to the same partner in
  // one step's message would be skipped by the runtime after the card: the board answers it without
  // asking the visitor again (the same answer as the first card).
  // As a card opens, its row loses what it said of an earlier request to that partner: that nothing was sent, or to
  // press the step again.
  // Outside a step, in the open chat, every request gets a card with its whole text, Allow and
  // Decline; one too long for the card, or with something in it that the card cannot show, is not sent.
  // Allow all 3, on a card of step 1, is for that step's own request in the running plan, to the contractors that the visitor has
  // not answered for in it yet (Allow both, once there are two of three) and to nobody else: steps 2 and 3 ask every time, and so
  // does step 1 of the next plan. The page keeps it, and the
  // runtime only ever gets allow or decline: once the runtime has "always" for a host it no longer asks
  // the page, and a later message could then reach a partner with no check at all.
  // Its card also says when the text tells the owner's limit, the address or the apartment, or can book the picked
  // visit, with which more goes than the text (textTells).
  // Allow lets a request out; it does not make what comes back count. An answer counts only in a step, when
  // the partner's own page returned it in the same message, a booking is the one the contractor's
  // window returned, and no window opens for a visit the site's code did not pick (watchBridges).
  async consent(info, exampleSignal) {
    // The caller identifies the recording. A live request never uses its cards or approvals.
    const live = !exampleSignal;
    // A card in one row moves the ones below it: it waits for the press on them to end.
    if (Press.pointer !== null) await Press.over();
    if (exampleSignal?.aborted || (live && this.example?.on)) return "decline";
    const partner = repair.partnerByHost(info.peerOrigin);
    const beforePlan = $("#board").hidden;
    const slot = partner && (beforePlan
      ? document.querySelector(`#assistant-consents [data-for="${partner.id}"]`)
      : document.querySelector(`[data-party="${partner.id}"] .consent-slot`));
    if (!slot) return live ? this.defaultConsent(info) : "decline";
    if (live && this.turnStep && !(this.named ?? []).includes(partner.id)) {
      const named = (this.named ?? []).map((id) => repair.partners.find((p) => p.id === id)?.tool).filter(Boolean).join(", ");
      throw new Error(`This step's message does not ask ${partner.tool}: nothing was sent to it. Send each request only to the partner the message names (${named}), exactly as given.`);
    }
    const asked = String(info.requestText ?? "");
    const step = this.turnStep;
    // The running step's request to this partner, as the code wrote it, in the place of the assistant's text.
    const text = (live && step && this.turnPlan === repair.plans && repair.requestTo(partner.id, step)) || asked;
    // What the partner gets, in words, when the text is exactly the running step's request to it.
    const words = consentWords(repair, step, partner.id, text);
    const earlier = step ? this.turn.get(partner.id) : null;
    if (live && step && !words && earlier !== "decline") {
      throw new Error(`The request to ${partner.tool} is not the one this step's message gives: nothing was sent.`);
    }
    if (live && !step && text.length > MAX_REQUEST) {
      throw new Error(`Requests to partner sites are at most ${MAX_REQUEST} characters, so the card shows all of it: nothing was sent.`);
    }
    if (live && !step && UNSEEN.test(text)) {
      this.notes.set(partner.id, UNSEEN_NOTE);
      this.render();
      throw new Error("The card has to show the whole request, so it may have no invisible character, no line break and only single spaces between words: nothing was sent.");
    }
    if (earlier) {
      this.notes.set(partner.id, "A second request in the same message was skipped; it asks each partner once per step.");
      this.render();
      return earlier === "decline" ? "decline" : "allow";
    }
    const name = shownName(partner.name);
    // The request itself goes in as text, after the markup: it may have the city's words in it, or a model's.
    const whole = '<p class="consent-request"></p>';
    const host = `<p class="consent-host">${esc(info.peerOrigin)}</p>`;
    const title = words ? words.title : `Contact ${name} on your behalf?`;
    // After Allow all 3 the step's own request to a contractor goes with no card: the same as Allow, and the focus
    // stays where it is.
    const plan = this.turnPlan;
    const offers = step === 1 && Boolean(words) && partner.role === "contractor";
    const remembered = live && offers && this.allowAll?.plan === repair.plans && this.allowAll.ids.includes(partner.id);
    // The contractors of this step that have no answer of the visitor's yet: with one left there is no "all".
    const rest = offers ? (this.asking?.ids ?? repair.contractors.map((p) => p.id)).filter((id) => !this.turn.has(id)) : [];
    const every = rest.length === repair.contractors.length;
    const at = step ? this.pressedAt : null;
    if (step) this.pressedAt = null;
    // What the row says of an earlier request does not stand over the card for this one.
    if (!remembered) {
      this.notes.delete(partner.id);
      if (live) this.reworded.delete(partner.id);
      repair.asked.delete(partner.id);
      this.render();
    }
    const decision = remembered ? "allow" : await new Promise((resolve) => {
      slot.innerHTML = trustedHtml(`
        <div class="consent" role="group" aria-label="${esc(title)}" data-words="${words ? "summary" : "exact"}">
          <p class="consent-title" tabindex="-1">${esc(title).replace(esc(name), `<b>${esc(name)}</b>`)}</p>
          ${words ? `${words.gets.map((line) => `<p class="consent-gets">${esc(line).replace(/^(?:Gets|Does not get):/, "<b>$&</b>")}</p>`).join("")}${host}<details class="consent-exact"><summary>Exact message</summary>${whole}</details>`
            : `<p class="consent-gets">${esc(Called(partner))} gets exactly this text:</p>${whole}${host}${textTells(text, repair, partner.id).map((line) => `<p class="consent-tells">${esc(line)}</p>`).join("")}`}
          <button type="button" data-d="allow">Allow</button>
          ${rest.length > 1 ? `<button type="button" data-d="all" title="This step's request goes to ${every ? `all ${rest.length} contractors` : `the ${rest.length} contractors you have not answered for`}. Steps 2 and 3 always ask.">Allow ${every || rest.length > 2 ? `all ${rest.length}` : "both"}</button>` : ""}
          <button type="button" data-d="decline">Decline</button>
        </div>`);
      $(".consent-request", slot).textContent = `“${text}”`;
      const cancel = () => resolve("decline");
      exampleSignal?.addEventListener("abort", cancel, { once: true });
      slot.querySelectorAll("button").forEach((b) => b.addEventListener("click", () => {
        exampleSignal?.removeEventListener("abort", cancel);
        resolve(b.dataset.d);
      }, { once: true }));
      // Its row opens, on a folded board.
      this.render();
      $(".consent-title", slot).focus({ preventScroll: true });
      cardIntoSight($(".consent", slot));
      if (at) moveOff($(".consent", slot), at);
      if (!beforePlan) Activity.say(`Waiting for your answer on the card in ${partner.role === "tenant" ? "the tenant's" : whose(shownName(partner.name))} row.`);
    });
    if (exampleSignal?.aborted) return "decline";
    if (!remembered) slot.innerHTML = trustedHtml("");
    if (decision === "all" && live) this.allowAll = { plan, ids: rest };
    if (decision !== "decline" && live) this.allowed = true;
    this.turn.set(partner.id, decision === "decline" ? "decline" : "allow");
    repair.noteAsked(partner.id, decision === "decline" ? "declined" : "allowed");
    this.notes.delete(partner.id);
    if (step === 1) this.questions.delete(partner.id);
    this.silent.delete(partner.id);
    if (decision === "decline") {
      this.notes.set(partner.id, DECLINED);
      this.asking?.left.delete(partner.id);
    } else {
      if (live && step) {
        this.written.set(partner.id, text);
        if (text === asked) this.reworded.delete(partner.id);
        else this.reworded.set(partner.id, this.turnPlan);
      }
      document.querySelector(`[data-party="${partner.id}"]`)?.setAttribute("data-asking", "");
      Activity.say(`Asking ${called(partner)}.`);
    }
    // Before a repair is picked the board is hidden: the same line shows in the partner's slot
    // by the assistant, where the card was.
    if (beforePlan) {
      const line = node("p", decision === "decline" ? "party-note consent-line" : "consent-line", decision === "decline" ? DECLINED : `Asking ${called(partner)}.`);
      line.dataset.line = decision === "decline" ? "declined" : "asking";
      slot.replaceChildren(line);
    }
    this.render();
    if (!live || remembered) return decision;
    // In a step the focus waits on the board, on the running step's line, for the next card, and the page stays where it
    // is. A card of the open chat gives it back to the chat's input, when the chat is open.
    const input = step ? null : document.querySelector("#ns-input");
    if (input?.checkVisibility?.() ?? input?.offsetParent) input.focus();
    else document.querySelector("#board-activity:not([hidden])")?.focus({ preventScroll: true });
    return decision === "all" ? "allow" : decision;
  },

  // A step button. A limit that was typed and not given yet, the focus still in its field (a click of a
  // screen reader takes no focus), goes with the step, as it does once the field is left. With no number in
  // the field, or with one that is no limit, nothing goes out: the board says what to type, and the focus is there.
  // The line is under the steps, below the edge of a low screen: both come into sight where they fit.
  async press(step) {
    if (!this.running && !this.example?.on) {
      const field = $("#owner-limit");
      const given = field.value === "" ? this.say(LIMIT_FIRST) : Number(field.value) === repair.ownerLimit || await this.trackLive(this.setLimit(field.value));
      if (!given) {
        field.focus();
        return Press.after("limit-line", () => { for (const el of [$("#board-message"), field]) el.scrollIntoView({ block: "nearest" }); });
      }
    }
    const { plans } = repair;
    await this.settled();
    // Not for another repair, such as the visitor's own once the example run is left.
    if (plans === repair.plans) this.sendStep(step);
  },

  // again: the page's own second message of a step. Returns whether the message went out.
  sendStep(step, { again = false } = {}) {
    const message = repair.stepMessage(step);
    const input = document.querySelector("#ns-input");
    const send = document.querySelector("#ns-send");
    // A page that stayed open: an offer may be past its last day since the board was drawn.
    if (!message.ok) {
      this.render();
      return this.say(message.reason);
    }
    // The example run answers the step from its recording, with no model.
    if (this.example?.on) return this.example.step(step);
    // No answer could be taken in this browser: nothing is sent.
    if (this.canCheck === false) return this.say(NO_SIGNATURES);
    // No model to run it on: nothing is sent, and the panel at the top of the board shows the ways on.
    if (Access.state === "needed") {
      this.say("Connect your AI provider first, or see the example run.");
      return Access.lead();
    }
    if (!this.engine || !input || !send) return this.say("The assistant is not connected: add your AI provider key in the settings of the assistant panel.");
    // While a message runs, a step button sends nothing: the runtime would add its text to the running
    // message as the visitor's guidance, under the new step's name. The press waits for the end of that message.
    if (this.running && !again) return this.keepPress(step);
    if (this.chatStarting || this.turnActive || this.applyingProvider || this.holdLeft()) return;
    this.turnStep = step;
    this.again = again;
    this.named = repair.requests(step).requests.map((q) => repair.partnerByTool(q.tool)?.id).filter(Boolean);
    this.askedFrom(step, this.named);
    this.render();
    this.sent = { step, text: message.text.trim() };
    // The assistant reads this message with no step before it (withoutSteps in board-words.js).
    this.stepTexts.add(this.sent.text);
    if (Array.isArray(this.engine.history)) this.engine.history = withoutSteps(this.engine.history, this.stepTexts, STEP_LINES);
    input.value = message.text;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    send.click();
    return this.chatStarting;
  },

  say(text) {
    const line = $("#board-message");
    if (line && !Press.holds("message", () => this.say(text))) line.textContent = text;
  },

  // One card per partner, in its row, from the build's list of partners.
  layout() {
    $("#assistant-consents").innerHTML = trustedHtml(repair.partners.map(p => `<div class="consent-slot" data-for="${esc(p.id)}"></div>`).join(""));
    const card = (p) => `<div class="party" data-party="${esc(p.id)}"><button type="button" class="party-line" data-turn="${esc(p.id)}" aria-expanded="true" aria-controls="party-${esc(p.id)}" hidden></button>
      <div class="party-body" id="party-${esc(p.id)}"><div class="party-head"><b class="party-name">${esc(shownName(p.name))}</b>
      <a href="${esc(p.page)}#from-main" target="_blank" rel="noopener" aria-label="its site (opens in a new tab)">its site<span class="new-tab" aria-hidden="true">↗</span></a> <span class="party-status"></span></div><div class="party-offer"></div><div class="party-note"></div><div class="consent-slot"></div></div></div>`;
    $("#contractor-cards").innerHTML = trustedHtml(repair.contractors.map(card).join(""));
    $("#tenant-card").innerHTML = trustedHtml(card(repair.tenant));
    for (const p of repair.contractors) if (isSample(p.name)) $(`[data-party="${p.id}"] .party-name`).append(sampleTag(p.role));
    this.laidOut = true;
  },

  // The building's list (main.js) shows a booked visit in the place of the violation's button: every one booked in this tab,
  // also before the page was loaded again. The board's own is among them, or alone in a browser that keeps nothing.
  noteBookings() {
    const { booking, violation } = repair;
    const visits = [...bookedVisits(), ...(booking ? [{ violation: violation.id, reference: booking.reference, party: booking.party }] : [])];
    const fresh = visits.map(({ violation: id, reference, party }) => [id, `Visit booked${isSample(repair.partners.find((p) => p.id === party)?.name) ? " (sample)" : ""} · ${reference}`])
      .filter(([id, text]) => this.bookings.get(id) !== text);
    for (const [id, text] of fresh) this.bookings.set(id, text);
    if (fresh.length) document.dispatchEvent(new Event("visit-booked"));
  },

  // The line under a partner: what came of asking it (note), and that its last request went in the site's words and not
  // in the assistant's. The second is no refusal, so it is not in red, and an answer does not take it away.
  drawNote(row, id, note = this.notes.get(id) ?? "") {
    const own = this.reworded.get(id) === repair.plans;
    draw($(".party-note", row), note, note && own ? " " : "", own ? node("span", "detail", REWORDED) : "");
  },

  // The board with a visit picked is folded: under the owner's row stands what was picked, with step 3, and under that the
  // contractors and the tenant are a line each, which a press opens (turnRow). It stays so while the owner tries a limit that
  // nothing fits: what comes of a limit is next to it. While step 1 asks the contractors, or step 2 is to be pressed, the rows
  // are whole and in their place. The parts are moved, not only shown elsewhere: the keyboard goes through the board as the
  // eye does.
  foldBoard(v, asksOffers) {
    const board = $("#board");
    const was = board.hasAttribute("data-folded");
    const folded = !asksOffers && Boolean(v.visit || (was && v.outcome && v.step !== 2));
    if (folded === was) return folded;
    board.toggleAttribute("data-folded", folded);
    const focus = document.activeElement;
    const [owner, contractors, tenant] = ["owner", "contractors", "tenant"].map((row) => $(`[data-row="${row}"]`));
    owner.after(...(folded ? [$("#board-result")] : [contractors, tenant]));
    $("#board-message").after(...(folded ? [contractors, tenant] : [$("#board-result")]));
    if (focus !== document.activeElement && focus?.isConnected) focus.focus({ preventScroll: true });
    return folded;
  },

  // Why a row of the folded board opens by itself, "" for no reason: a card in it, its partner is being asked, the line of what
  // came of that, an answer refused or a question in its place, a picked visit after the deadline.
  whyOpen(id, visit) {
    const row = $(`[data-party="${id}"]`);
    if ($(".consent-slot", row).firstElementChild) return "card";
    if (row.hasAttribute("data-asking") || (this.asking?.plan === repair.plans && this.asking.left.has(id))) return "asked";
    const refused = repair.rejected.has(id) || this.questions.has(id) || (!repair.offers.has(id) && repair.problems(id).length > 0);
    return this.notes.get(id) || (refused ? "refused" : visit?.late && visit.offerId === repair.offers.get(id)?.offerId ? "late" : "");
  },

  // Whether a row of the folded board is open. One that the visitor has opened stays open, whatever is drawn; one that has
  // opened by itself closes when the reason is gone; and one that the visitor has closed opens for a new reason only.
  rowOpen(id, why) {
    const row = this.rows.get(id) ?? { open: false, own: false, why: "" };
    this.rows.set(id, row);
    if (why !== row.why) {
      if (why && !row.open) Object.assign(row, { open: true, own: false });
      else if (!why && !row.own) row.open = false;
      row.why = why;
    }
    return row.open;
  },

  // A partner's line, the button that opens its row, on the folded board: folded is what foldedWords needs, null when the
  // board is whole. Returns whether what is under the line shows.
  drawLine(p, folded) {
    const row = $(`[data-party="${p.id}"]`);
    const button = $(".party-line", row);
    const open = !folded || this.rowOpen(p.id, this.whyOpen(p.id, folded.visit));
    const door = p.role === "tenant";
    if (folded) {
      // Of a violation of the whole building the tenant's page is not asked: there are no answers to call samples.
      draw(button, node("b", "", door ? "Tenant's door" : shownName(p.name)), ...(isSample(p.name) && !(door && !repair.doorNeeded) ? [" ", Object.assign(sampleTag(p.role), { textContent: door ? "sample answers" : "sample" })] : []),
        "\u00a0· ", node("span", "party-words", foldedWords(repair, p.id, folded)));
    }
    button.hidden = !folded;
    button.setAttribute("aria-expanded", String(open));
    $(".party-body", row).hidden = !open;
    return open;
  },

  // A press of a partner's line. A card that waits for an answer is not to be folded away: it comes into sight.
  turnRow(id) {
    const card = $(`[data-party="${id}"] :is(.consent, .window-card)`);
    if (card) {
      cardIntoSight(card);
      return $(".consent-title", card).focus({ preventScroll: true });
    }
    const row = this.rows.get(id);
    Object.assign(row, { open: !row.open, own: true });
    this.render();
    if (row.open) $(`[data-party="${id}"]`).scrollIntoView({ block: "nearest" });
  },

  render() {
    const board = $("#board");
    if (!board || Press.holds("board", () => this.render())) return;
    if (!this.laidOut) this.layout();
    const v = repair.view();
    board.hidden = !v.violation;
    this.place();
    if (!v.violation) {
      delete board.dataset.next;
      delete board.dataset.booked;
      delete board.dataset.receipt;
      const result = $("#board-result");
      draw(result);
      delete result.dataset.state;
      return;
    }
    // A card that waits for the visitor stays where it is on the screen while an answer is drawn in the rows over it.
    const card = $(".consent, .window-card", board);
    const cardTop = card?.offsetParent ? card.getBoundingClientRect().top : null;
    // A violation of the whole building needs two yeses: the owner's limit and a contractor.
    draw($("#board-heading"), "Repair visit");
    // Nothing is needed any more once a visit is picked. The way to the example run stands there until step 1 is on its way;
    // with no model the panel for that has its own.
    const fresh = v.step === 1 && !repair.offers.size && !repair.rejected.size && !this.running && !this.unopened && !this.example?.on && Access.state !== "needed";
    draw($("#board-sub"), v.visit || this.unopened ? "" : repair.doorNeeded ? THREE_YESES : TWO_YESES, ...(fresh ? [" ", Object.assign(node("a", "", "See an example run"), { href: "#recorded-run" })] : []));
    const today = v.todayNewYork;
    const place = placeOf(repair.apartment);
    const [, letter, word] = /^(\S+) \((.*)\)$/.exec(v.violation.class) ?? [null, v.violation.class, ""];
    // The violation in plain words, with the city's text and status under "As the city wrote it";
    // a violation of a kind the page does not know keeps the city's text in sight.
    const title = violationTitle(repair.violation);
    const city = node("details", "bv-city", "");
    city.append(node("summary", "", "As the city wrote it"), node("p", "bv-text", v.violation.text), node("p", "bv-status", `Status: ${v.violation.status}`));
    draw($("#board-violation"),
      node("p", "bv-address", v.building.address),
      ...(title ? [node("p", "bv-title", title)] : []),
      Object.assign(node("p", "bv-line", ""), { innerHTML: trustedHtml(`<span class="cls" data-class="${esc(letter)}"><b>${esc(letter)}</b> ${esc(word)}</span>`
        + `${title ? "" : `<span class="apt">${esc(place.label)}</span>`}<span class="due">${esc(v.violation.when)}</span>`) }),
      title ? city : node("p", "bv-text", v.violation.text));
    const limit = $("#owner-limit");
    if (document.activeElement !== limit) limit.value = v.ownerLimitUsd ?? "";
    const range = $("#owner-limit-range");
    if (range && document.activeElement !== range) range.value = v.ownerLimitUsd ?? "";
    // A booking locks the field for good; a step has locked it before this is drawn, and keeps it between its two messages.
    if (repair.booking || this.unopened) this.lockLimit();
    else this.drawLimitWhy();
    // The picked visit from its start to its end.
    const when = v.visit && timeRange(v.visit.window, v.visit.hours, { today });
    // The answers a running step still waits for: nothing is said not to fit before they are in.
    const { asking } = this;
    const left = asking?.plan === repair.plans ? asking.left.size : 0;
    const folded = this.foldBoard(v, left > 0 && asking.step === 1) && { visit: v.visit, fits: repair.alsoFits().map((o) => o.party), over: repair.passedOver()?.party, silent: this.silent, questions: this.questions, lists: this.lists };
    const waitsFor = v.ownerLimitUsd === null ? "your limit" : repair.offers.size && repair.doorNeeded && !(left && asking.step === 1) ? "the tenant's door" : "offers";
    const owner = v.visit ? { state: "yes", text: ownerYes(v.visit, v.ownerLimitUsd, { signed: !repair.signaturesUnchecked }) }
      : this.unopened ? { state: "waiting", text: `Visit booked · ${this.unopened}` }
      : v.outcome && !left ? { state: "no", text: "No: nothing fits yet. The reason is below." }
      : { state: "waiting", text: `Waiting for ${waitsFor} · deadline ${day(v.violation.correctBy, { today })}` };
    draw($("#owner-status"), owner.text);
    $('[data-row="owner"]').dataset.state = owner.state;
    // Of a booked visit whose answers could not be checked again no side is waited for.
    const waiting = this.unopened ? "" : "Waiting";

    // The city's order in sight over the rows, from the first step on: with a visit picked it stands under that one (compared).
    const order = $("#city-order");
    draw(order, repair.order ? orderWords(repair.order) : "");
    order.hidden = Boolean(v.visit) || !repair.order;
    for (const p of repair.contractors) {
      const card = document.querySelector(`[data-party="${p.id}"]`);
      const o = repair.offers.get(p.id);
      const problems = repair.problems(p.id);
      const usable = repair.usableWindows(p.id);
      const status = o ? (v.visit?.offerId === o.offerId && !repair.past(o) ? { state: "yes", text: "Picked" } : usable.length ? { state: "answer", text: "Offer received" } : { state: "no", text: "Not usable" })
        : problems.length ? { state: "no", text: problems[0].kind === "declined" ? "Declined" : "Offer refused" } : this.questions.has(p.id) ? { state: "waiting", text: "Asked a question" }
          : repair.asked.get(p.id) === "declined" ? { state: "no", text: YOU_DECLINED } : { state: "waiting", text: waiting };
      draw($(".party-status", card), status.text);
      card.dataset.state = status.state;
      // The offer: its price first, the line of the contractor's price list that its assistant read the city's order as, how long
      // the visit takes and whether another follows, the windows (a window the owner's terms rule out is struck through), the
      // license, and that the contractor's site signed the offer. Of one with no usable window only the price, the line, and why. Once
      // the tenant's page has answered for every window of the offer, they stand in its row, each with its answer, and not here again.
      const offer = $(".party-offer", card);
      const readAs = o && readAsWords(o, this.lists.get(p.id));
      if (o && !usable.length) draw(offer, node("span", "price", `$${o.usd}`), node("span", "detail read-as", readAs), node("span", "verdict", offerWhy(problems, { today })));
      else if (o) {
        const windows = node("span", "windows", "");
        for (const w of o.windows) {
          const chip = node(usable.includes(w) ? "span" : "s", "chip", time(w, { today }));
          if (!usable.includes(w)) chip.title = "Not usable";
          windows.append(chip, " ");
        }
        draw(offer, node("span", "price", `$${o.usd}`), node("span", "detail read-as", `${readAs} · ${lengthWords(o)}`),
          o.windows.every((w) => v.tenantAnswers && w in v.tenantAnswers) ? null : windows, node("span", "licence", licenseLine(o.credential, { today, signed: Boolean(o.signed) && !repair.signaturesUnchecked })));
      } else {
        draw(offer, ...(problems.length ? [node("span", "verdict", offerWhy(problems, { today }))]
          : this.questions.has(p.id) ? [node("span", "detail", askedWords(this.questions.get(p.id)))] : []));
      }
      this.drawNote(card, p.id);
    }
    // Under the contractors, once step 1 waits for none of them: what their assistants made of the one city order, and through
    // which actions; and, folded, the request each was sent and the action its assistant ran for it, also the one that says no.
    // No signature vouches for an action: a board of a tab from before the actions were kept has the line's first sentence alone.
    // On the folded board the calls are there when the visitor has opened them, or a contractor's row, and the line is not: what was
    // made of the order stands under the visit, and in the partners' lines.
    const declined = repair.contractors.filter((p) => !repair.offers.has(p.id) && repair.problems(p.id)[0]?.kind === "declined");
    const oneOrder = left && asking.step === 1 ? "" : oneOrderWords(repair.offers.size, declined.length);
    const ran = repair.contractors.flatMap((p) => {
      const call = this.ran.get(repair.offers.get(p.id)?.line ?? (declined.includes(p) ? p.id : null));
      return call ? [[shownName(p.name), call]] : [];
    });
    const open = repair.partners.filter((p) => this.drawLine(p, folded));
    const calls = $("#systems");
    const shows = Boolean(oneOrder) && (!folded || calls.open || open.some((p) => p.role === "contractor" && this.rows.get(p.id).own));
    const all = Boolean(oneOrder) && ran.length === repair.offers.size + declined.length;
    $("#one-order").hidden = !shows || Boolean(folded);
    draw($("#one-order"), all ? `${oneOrder} ${throughWords(ran.map(([, { name }]) => name))}` : oneOrder);
    calls.hidden = !shows || !all;
    // The one sentence of step 1: to those that it would ask now, when some have not answered.
    const sent = repair.contractors.map((p) => repair.requestTo(p.id, 1)).find(Boolean);
    draw(calls, ...(all ? [node("summary", "", callsTitle(ran.length)), node("p", "", sentWords(sent, SITE_NAME)),
      node("p", "", turnedWords(SITE_NAME)), ...ran.map(([name, call]) => ranLine(name, ranWords(call)))] : []));

    // The tenant's row asks about the door of the violation's apartment; a violation of the
    // whole building has no such door, and step 2 is not needed.
    const t = repair.tenant;
    const door = document.querySelector(`[data-party="${t.id}"]`);
    draw($('[data-row="tenant"] h3'), place.whole ? "Tenant's door" : `Tenant's door · ${place.label}`);
    const words = tenantWords(t, repair.apartment);
    draw($(".party-name", door), words.name, ...(isSample(t.name) ? [sampleTag("tenant")] : []));
    const answers = v.tenantAnswers;
    const doorStatus = !repair.doorNeeded ? { state: "skip", text: "Not needed" }
      : answers ? { state: v.visit ? "yes" : "no", text: doorWords(repair) }
        : repair.rejected.has(t.id) ? { state: "no", text: "Answer refused" } : repair.asked.get(t.id) === "declined" ? { state: "no", text: YOU_DECLINED } : { state: "waiting", text: waiting };
    draw($(".party-status", door), doorStatus.text);
    door.dataset.state = doorStatus.state;
    const doorOffer = $(".party-offer", door);
    if (!repair.doorNeeded) {
      draw(doorOffer, node("span", "detail", NO_DOOR));
    } else if (answers) {
      const chips = node("span", "windows", "");
      for (const [w, a] of Object.entries(answers)) {
        const chip = node("span", `chip answer-${a === "yes" ? "yes" : "no"}`, `${time(w, { today })} — ${a}`);
        if (v.visit?.window === w) chip.classList.add("picked");
        chips.append(chip, " ");
      }
      const terms = doorTerms(answers, v.tenantMaxHours, Boolean(repair.doorSigned) && !repair.signaturesUnchecked);
      draw(doorOffer, chips, ...[terms, words.said].filter(Boolean).map((text) => node("span", "detail", text)));
    } else {
      draw(doorOffer, ...(v.tenantWindows?.length ? [node("span", "detail", `Will be asked about ${plural(v.tenantWindows.length, "visit time")}.`)] : []));
    }
    // The note may quote the tenant's page, which writes its times as the sites do.
    this.drawNote(door, t.id, inWords(this.notes.get(t.id), { today }));

    // A button's text is written only when it changes: a change of the limit field renders
    // between the mousedown and the mouseup of a click on a step, and WebKit sends no click
    // when the text node under the pointer has been replaced in between. While the provider
    // has said it would refuse a new request, a step that could be sent waits and shows the
    // time left; it is never sent into that refusal.
    const wait = this.holdLeft();
    const example = Boolean(this.example?.on);
    // The example run has one booking to show, of the contractor that was booked in the recorded run.
    const notRecorded = example && v.visit && !v.booking ? this.example.notRecorded() : "";
    // And the tenant's answers to the times that the recorded run asked about only.
    const notAsked = example && v.step === 2 ? this.example.notAsked() : "";
    for (const button of board.querySelectorAll("[data-step]")) {
      const step = Number(button.dataset.step);
      const skip = step === 2 && !repair.doorNeeded;
      const open = !skip && !(v.step === "done" || (step === 1 ? false : step !== v.step));
      const title = skip ? `${STEP_TITLES[step]} (not needed)` : open && wait && wait <= COUNT_MAX_S ? `${STEP_TITLES[step]} (in ${clock(wait)})` : STEP_TITLES[step];
      if (button.textContent !== title) button.textContent = title;
      button.disabled = !open || wait > 0 || Boolean(this.checking || this.unopened) || Boolean((step === 3 && notRecorded) || (step === 2 && notAsked));
      button.toggleAttribute("data-skip", skip);
      // The tenant's line says what step 2 has brought.
      button.hidden = Boolean(folded) && step === 2;
      if (this.pressed?.step === step) button.setAttribute("aria-pressed", "true");
      else button.removeAttribute("aria-pressed");
    }
    // Where a step's request goes before the visitor's Allow is told until the first one: from then on the cards have shown it.
    $(".steps-note").hidden = this.allowed;
    this.drawAbout();
    const answered = repair.contractors.filter((p) => repair.offers.has(p.id) || repair.rejected.has(p.id));
    // With a visit picked its own lines say what the answers came to.
    draw($("#board-answers"), v.visit ? "" : left && asking.step === 1 ? (left < asking.all ? waitingWords(left) : "")
      : answeredWords(answered.length, answered.filter((p) => repair.usableWindows(p.id).length).map((p) => repair.offers.get(p.id).usd), declined.length));
    const result = $("#board-result");
    // Why the next step cannot start. A limit still to be typed is not said here: the owner's row says it, and
    // a press of step 1 does.
    const cannotStart = v.cannotStart === LIMIT_FIRST ? "" : v.cannotStart ?? "";
    // The receipt: its hash short, Copy, Check this receipt (the check page, with this receipt),
    // and under Details the whole hash and the receipt itself.
    const receipt = () => Object.assign(node("div", "receipt", ""), { innerHTML: trustedHtml(`<span>Receipt <code>${esc(shortHash(v.receiptSha256))}</code></span>`
      + ' <button type="button" class="copy" data-copy-receipt>Copy</button>'
      + ` <a class="check-receipt" href="${esc(checkHref(repair.receipt, repair.booking))}" target="_blank" rel="noopener">Check this receipt</a>`
      + `<details class="receipt-details"><summary>Details</summary><p>The receipt's whole hash (SHA-256): <code class="hash">${esc(v.receiptSha256)}</code></p>`
      + '<p><button type="button" class="link" data-download-receipt>Download receipt (JSON)</button></p></details>') });
    // The owner's own choice, a button each (choose): not while a message runs, or a step of the example.
    const held = Boolean(this.turnActive || this.chatStarting || this.checking || this.example?.busy);
    const choice = (what, text, { offer = "", of = "" } = {}) => {
      const button = Object.assign(node("button", "choice", text), { type: "button", disabled: held });
      Object.assign(button.dataset, { choice: what, offer });
      if (of) button.setAttribute("aria-label", `${text}: ${of}`);
      return button;
    };
    const back = () => choice("back", "Back to the earliest visit");
    const nobody = !left && repair.contractors.every((p) => repair.asked.get(p.id) === "declined" && !repair.offers.has(p.id) && !repair.rejected.has(p.id));
    const askAgain = notAsked || (repair.taken && !v.visit && repair.step === 2 ? ASK_AGAIN : "") || (nobody ? NOBODY_ASKED : "");
    const second = v.visit?.finishDays ? [node("p", "second-visit", secondVisitWords(v.visit, repair.doorNeeded))] : [];
    // The city's words next to the line that the contractor's assistant read them as, for the owner to compare before step 3; once the
    // visit is booked, folded under that line, and without what to do before that.
    const compared = [];
    if (v.visit) {
      const { decision: { party }, subject } = repair.receipt.receipt;
      const { trade } = repair.offers.get(party);
      const list = this.lists.get(party);
      const words = compareWords(subject.order, { name: v.visit.contractor, trade }, list).map((text) => node("p", "", text));
      compared.push(node(v.booking ? "details" : "div", "compare", ""));
      compared[0].append(...(v.booking ? [node("summary", "", readAsWords({ trade }, list)), ...words] : [...words, node("p", "", CHECK_THE_LINE)]));
    }
    // What the code went around to come to this visit: under Why this one until it is booked, for the partners' lines right below say
    // it too. And what is left to do after the work: once it is booked, with how; before that there as well, but for a visit
    // whose work ends after the city's last day for the owner's report.
    const way = v.visit ? onTheWayWords(repair, this.silent) : "";
    const around = way ? [node("p", "on-the-way", way)] : [];
    const report = v.reportLine;
    const { words: certify, href: howTo } = HOW_TO_CERTIFY;
    const after = !report ? [] : [v.booking ? linked("report", { text: `${report} ${certify}`, links: { [certify]: howTo } }) : node("p", "report", report)];
    const tooLate = Boolean(report) && v.visit.finishedOn > v.visit.certifyBy;
    if (v.booking) {
      const tail = sandboxTail(repair, v.visit);
      // Only a booking of the contractor's window has its signature: the recorded one of the example
      // run has none, and its reference is marked so.
      const { signed } = repair.booking;
      draw(result, node("b", "", `Booked · ${v.booking.reference}`), ...(example ? [" ", node("span", "example-tag", "example")] : []), ...(signed ? [" ", node("span", "signed", "Signed by its site")] : []),
        node("p", "visit", `${when} with ${shownName(v.visit.contractor)}, $${v.visit.priceUsd}.`), ...compared, ...second, ...around, ...after, receipt(),
        ...(signed ? [Object.assign(node("p", "receipt", ""), { innerHTML: trustedHtml('<button type="button" class="link" data-download-booking>Download booking (JSON)</button>') })] : []),
        ...(tail ? [node("p", "sandbox-tail", tail)] : []),
        ...(Access.trial && !example ? [node("p", "trial-tail", `This run used ${SITE_NAME}'s trial model. For your own repairs, connect your AI provider: your model, your cost, your key in your browser.`)] : []));
    } else if (v.visit) {
      const { taken } = v.visit;
      draw(result, node("b", "", taken ? "Visit picked by you:" : "Visit picked:"), " ", node("span", "", taken ? takenWords(v.visit) : `${shownName(v.visit.contractor)}, ${when}, $${v.visit.priceUsd}.`),
        ...(notRecorded ? [node("p", "not-recorded", notRecorded)] : []), ...compared, ...(taken ? [line("passed-over", passedOverWords(repair.passedOver()), back())] : []), ...second,
        ...repair.alsoFits().map((other) => line("also-fits", alsoFitsWords(other, v.visit.window), ...(other.limitBelow === null ? []
          : [choice("take", "Take this one", { offer: other.offer, of: `${shownName(other.contractor)}, $${other.usd}` })]))), ...(tooLate ? after : []),
        Object.assign(node("details", "why", ""), { innerHTML: trustedHtml(`<summary>Why this one</summary><p>${esc(whyThisOne(repair, v.visit, SITE_NAME, this.lists.get(repair.receipt.receipt.decision.party)))}</p>${
          [...around, ...(tooLate ? [] : after)].map((p) => p.outerHTML).join("")}`) }), receipt());
    } else if (left) draw(result);
    else {
      const silent = repair.contractors.filter((p) => this.silent.has(p.id) && !repair.offers.has(p.id) && !repair.rejected.has(p.id)).map((p) => shownName(p.name));
      const late = v.outcome && repair.outcome.late;
      const limits = (v.outcome ? helpfulLimits(repair.outcome, repair) : notAsked ? [this.example.record.ownerLimitUsd] : []).map((usd) => choice("limit", setLimitWords(usd), { offer: String(usd) }));
      // All of them declined. The button is main.js's, which takes the job from the building's list: with another one's on the page
      // it does not show (styles.css).
      const copyJob = v.outcome && declined.length === repair.contractors.length ? Object.assign(node("button", "choice", COPY_JOB), { type: "button" }) : null;
      if (copyJob) copyJob.dataset.job = repair.violation.id;
      draw(result, v.outcome ? outcomeWords(repair.outcome, repair, silent) : askAgain || (this.unopened ? "" : inWords(cannotStart, { today })),
        ...(late || limits.length ? [line("choices", ...limits, ...(late ? [choice("late", takeLateWords(late))] : []))] : []),
        ...(copyJob ? [line("choices", copyJob)] : []),
        ...(late ? [linked("late-cost", missedDateCost(repair.violation.class))] : []),
        ...(repair.taken ? [line("choices", back())] : []));
    }
    if (!example) this.noteBookings();
    result.dataset.state = v.booking ? "booked" : v.visit ? "picked" : left ? "" : v.outcome ? "no" : askAgain || cannotStart ? "note" : "";
    board.dataset.next = String(v.step);
    board.dataset.booked = v.booking ? v.booking.reference : "";
    board.dataset.receipt = v.receiptSha256 ?? "";
    if (cardTop !== null) window.scrollBy(0, card.getBoundingClientRect().top - cardTop);
  },
};

if (typeof document !== "undefined") {
  document.addEventListener("click", (ev) => {
    const step = ev.target.closest?.("[data-step]");
    if (step) {
      // A press of a key, and of a screen reader, has no place.
      Board.pressedAt = ev.detail ? { x: ev.clientX, y: ev.clientY } : null;
      Board.press(Number(step.dataset.step));
    }
    if (ev.target.closest?.("#plan-list")) Board.turnToList();
    if (ev.target.closest?.("button[data-example]")) Board.searched();
    if (ev.target.closest?.("#see-calls")) Board.seeCalls();
    const line = ev.target.closest?.("[data-turn]");
    if (line) Board.turnRow(line.dataset.turn);
    const choice = ev.target.closest?.("[data-choice]");
    if (choice) Board.trackLive(Board.choose(choice.dataset.choice, choice.dataset.offer));
    const copy = ev.target.closest?.("[data-copy-receipt]");
    if (copy && repair.receipt) {
      const done = (text) => {
        copy.textContent = text;
        setTimeout(() => Press.after("copy", () => { copy.textContent = "Copy"; }), 2000);
      };
      navigator.clipboard?.writeText(repair.receipt.sha256).then(() => done("Copied"), () => done("Copy failed: open Details"));
    }
    // The receipt as the canonical JSON its hash is taken of, and the booking as the check page and kit/check.mjs take it.
    if (ev.target.closest?.("[data-download-receipt]") && repair.receipt) saveJson(`receipt-${repair.receipt.sha256.slice(0, 8)}`, repair.receipt.text);
    if (ev.target.closest?.("[data-download-booking]") && repair.booking?.signed) saveJson(`booking-${repair.booking.reference}`, JSON.stringify(repair.booking.signed));
  });
  document.addEventListener("change", (ev) => {
    if (ev.target.id === "owner-limit") Board.trackLive(Board.setLimit(ev.target.value));
  });
  // Before main.js has it: a building it has read already is drawn at once.
  document.addEventListener("submit", (ev) => { if (ev.target.id === "search") Board.searched(); }, true);
  document.addEventListener("submit", (ev) => {
    if (ev.target.id !== "limit-form") return;
    // Enter in the limit's field, once the browser has given the limit (change): step 1, while no offer is on the board.
    // With offers there the new limit is only worked out again: a key does not ask the contractors anew.
    ev.preventDefault();
    if (!repair.offers.size && !$('[data-step="1"]').disabled) Board.press(1);
  });
  // Before main.js draws a list: the visits booked in this tab have their line in it.
  Board.noteBookings();
  new MutationObserver(() => Board.listDrawn()).observe($("#answer"), { childList: true, subtree: true });
  new MutationObserver(() => Board.place()).observe(document.body, { attributes: true, attributeFilter: ["data-plan"] });
  // What the assistant runs on has changed (Access.set).
  new MutationObserver(() => Board.render()).observe(document.body, { attributes: true, attributeFilter: ["data-key"] });
}

// Leads the visitor through the example order on the working screen: the board itself (js/board.js), run live or out of the recording.
// It starts the run and presses what is no decision in it, step 1 and step 2; where the run stands, and what to press, the board says
// (its scene: sceneOf in board-words.js). It knows nothing of the deal but what the board says of itself (Board.state()), and does
// nothing but press the board's own buttons. What goes out of this page, or changes the visitor's terms, the visitor presses: Allow,
// Set limit, Book this visit and the contractor's window. Only in the recording that plays by itself (Example.auto), which sends
// nothing, are Set limit and Book this visit pressed here; its cards the board answers. The functions on what waits and what is
// pressed run in Node for the tests.
import { sceneOf } from "./board-words.js";
import { Journal } from "./journal.js";

const AGAIN = "1 again"; // among the steps that have been pressed

// Whether the page still leads: it presses steps 1 and 2, and their buttons are not to be seen. No more once a visit is picked, or when the
// run went another way than the example's: then the board says why, and has all of its buttons. pressed: as for pressOf; a step 2 that is
// next again, once the contractors have been asked again after it, the page does not press a second time.
export function leadsOn(s, { pressed = new Set() } = {}) {
  if (!s.planned) return true;
  if (s.booked || s.picked || (s.waitingCard && ![1, 2].includes(s.waitingCard.step))) return false;
  return sceneOf({ ...s, led: true }) !== null && !(pressed.has(2) && !s.running && !s.asking && sceneOf({ ...s, led: false })?.scene === "fits");
}

// What waits for the visitor now: "card", "window", "limit" or "confirm" (Book this visit); "" for nothing. open: the steps whose button
// can be pressed.
export function waitsFor(s, { open = [1, 2, 3] } = {}) {
  if (!s.planned || s.booked) return "";
  if (s.waitingCard) return s.waitingCard.kind === "window" ? "window" : "card";
  const { scene, act } = sceneOf(s) ?? {};
  if (act === "limit") return "limit";
  if (scene === "door") return ""; // what the tenant said stands for a moment before the visit
  return s.picked && open.includes(3) && (act === 3 || !s.asking) ? "confirm" : "";
}

// What is pressed for the visitor now: 1 or 2, a step, once in a run; in the recording that plays by itself also "limit" and
// "confirm"; else null. owed: sites that the visitor has let step 1 ask (Allow all 3) and that the assistant has not asked, as a model
// now and then forgets one: the step is pressed for them once more, and needs no new card.
export function pressOf(s, { mode, auto = false, pressed = new Set(), ready = true, owed = [] }) {
  if (!s.planned || s.running || s.waitingCard || s.asking || s.booked || s.limit === null) return null;
  if (mode === "live" && (!ready || s.trouble || s.unsigned || s.model.state === "needed")) return null;
  // Nobody has been asked for this repair: no answer is on the board, and none is missing there.
  const untouched = s.step === 1 && ![s.offers, s.declined, s.refused, s.silent].some((list) => list.length);
  if (untouched && !pressed.has(1)) return 1;
  if (owed.length && !s.answers && !pressed.has(2) && !pressed.has(AGAIN)) return 1;
  if (s.step === 2 && s.fits && !pressed.has(2)) return 2;
  if (mode !== "recording" || !auto) return null;
  if (s.picked) return pressed.has(3) ? null : "confirm";
  return s.raiseTo && !s.fits && !s.answers ? "limit" : null;
}

if (typeof document !== "undefined") {
  const { Board } = await import("./board.js");
  const { Example } = await import("./example.js");
  const { ready: copyOpen, repair } = await import("./page.js");
  const $ = (selector, from = document) => from.querySelector(selector);
  const root = document.documentElement;
  const HASH = "#recorded-run";
  const KEPT = "mendby.live-run"; // in this tab: the violation that the live run is about, for a page that is loaded again
  // A browser may keep the tab's storage closed: then the run is only not gone on with after a page is loaded again.
  const tab = {
    get: () => { try { return sessionStorage.getItem(KEPT); } catch { return null; } },
    set: (id) => { try { sessionStorage.setItem(KEPT, id); } catch {} },
    clear: () => { try { sessionStorage.removeItem(KEPT); } catch {} },
  };
  const TICK_MS = 200;
  const LOST_MS = 4000;           // how long a run may be without its order on the board, once the page has something in its place
  const LOAD_MS = 10_000;         // and the recording without having begun, once the city's copy is there
  const READY_MS = 60_000;        // and how long the recording waits for that copy, and the main button for what the assistant runs on
  // How long the recording that plays by itself (Example.auto) shows what has come before its next press, and that button as pressed.
  const PAUSE_MS = { 1: 5500, limit: 12_000, 2: 4500, confirm: 12_500 };
  const PRESSED_MS = 700;
  // In the place of the board until the order is on it.
  const OPENING = { live: "Opening the city's order from today's copy of its records…", recording: "Opening the recorded run…" };

  // The run on the working screen; null for none. allowed: the sites that the visitor has let step 1 ask with one press of a card.
  let run = null;    // { mode, after, kept, begun, plan, lost, pressed, allowed }
  let due = null;    // the press of the recording that is to come: { what, at }
  let ticker = 0;
  let copyComes = true; // the city's copy is on its way
  copyOpen.catch(() => {}).then(() => { copyComes = false; });

  const stepButton = (n) => $(`#board [data-step="${n}"]`);
  const buttonOf = (what) => (what === "limit" ? $('#board [data-choice="limit"]') : stepButton(what === "confirm" ? 3 : what));
  const ready = () => Boolean(Board.engine) && !Board.checking;
  const put = (name, value) => {
    if (value) document.body.dataset[name] = value;
    else delete document.body.dataset[name];
  };

  // after: the recording takes the place of a live run. kept: the violation of a live run that goes on from what the tab has kept.
  // auto: the recording plays by itself.
  function begin(mode, { after = false, kept = "", auto = false } = {}) {
    run = { mode, after, kept, begun: performance.now(), plan: null, lost: 0, pressed: new Set(), allowed: [] };
    due = null;
    Example.auto = auto;
    put("run", mode);
    root.dataset.q = "1"; // the first screen gives its place to the working one (face.css, desk.css)
    if (root.dataset.waits === "watch") delete root.dataset.waits; // the press that js/first.js has kept
    if (mode === "live" && !kept) put("answered", ""); // whatever the page has found before: main.js writes it anew for the run's order
    scrollTo(0, 0);
    lead(true);
    opening(OPENING[mode]);
    // Not at once: the board may still be that of the repair before.
    clearTimeout(ticker);
    ticker = setTimeout(tick);
  }

  function end() {
    run = null;
    due = null;
    for (const name of ["run", "press"]) put(name, "");
    lead(false);
    opening("");
    tab.clear();
    if (!new URLSearchParams(location.search).get("q")) delete root.dataset.q;
  }

  // The answers come now: main.js opens the order from today's copy, with the limit typed (runLive).
  function live() {
    begin("live");
    document.dispatchEvent(new CustomEvent("mendby:live"));
  }

  // The answers come out of the recording; auto: it plays by itself.
  function record({ auto = false } = {}) {
    begin("recording", { after: run ? run.mode === "live" || run.after : false, auto });
    if (location.hash === HASH) Example.start();
    else location.hash = HASH; // js/example.js starts it
  }

  // The main button: live, or the recording with no model to run on. What the assistant runs on is known a moment after the page is
  // there, on a slow network a long one: pressed before that, it waits, and says so (js/first.js). An assistant that does not load runs
  // nothing. A visitor who has gone another way meanwhile, to the recording or an address of their own, is left there.
  let starting = false;
  async function runOrder() {
    if (starting) return;
    starting = true;
    const { q } = root.dataset;
    const until = performance.now() + READY_MS;
    while (!document.body.dataset.key && !document.body.dataset.unassisted && performance.now() < until) await new Promise((done) => setTimeout(done, 50));
    starting = false;
    delete root.dataset.waits;
    if (run || root.dataset.q !== q) return;
    if (["trial", "set"].includes(document.body.dataset.key)) live();
    else record();
  }

  // Back to the first screen, or to the page that the recording was opened from. A live run ends with the page loaded anew: whatever of
  // it is still on its way ends there, too.
  function leave(to = "") {
    if (run?.mode === "recording" && !run.after) {
      return Promise.resolve(Example.exit()).then(() => { if (!document.body.dataset.plan && !to) scrollTo(0, 0); });
    }
    tab.clear();
    if (location.search) return location.assign(location.pathname + to);
    history.replaceState(history.state, "", location.pathname + to); // the order is not in the address yet
    location.reload();
  }

  // ---- what the page shows of it ----
  // The page presses steps 1 and 2: the board shows no button for them. In the recording that plays by itself they are seen as they are pressed.
  function lead(on) {
    const led = on && !Example.auto;
    put("guide", led ? "leads" : "");
    if (Board.led === led) return;
    Board.led = led;
    Board.render();
  }

  function opening(words) {
    const el = $("#opening");
    if (!el || el.textContent === words) return;
    el.textContent = words;
    el.hidden = !words;
  }

  // Whether the board is that of this run, and not of a repair that was planned before it. A live run is told of by the board
  // (Board.goLive); one whose visit this tab has booked opens as it was booked.
  function onBoard(s) {
    if (!s.planned || s.live !== (run.mode === "live")) return false;
    const { id } = repair.violation;
    return !s.live || Board.liveRun?.plans === repair.plans || id === run.kept || (Board.bookings.has(id) && Boolean(document.body.dataset.answered));
  }

  // Whether the run goes on. Another repair planned, nothing found to run or a recording that did not load ends it.
  function goesOn(s) {
    if (!onBoard(s)) {
      const gone = run.mode === "live" ? run.plan !== null || document.body.dataset.answered : !Example.on && !Board.liveBusy && performance.now() - run.begun > (copyComes ? READY_MS : LOAD_MS);
      run.lost = gone ? run.lost || performance.now() : 0;
      if (run.lost && performance.now() - run.lost > LOST_MS) end();
      return false;
    }
    run.lost = 0;
    if (run.plan === null) {
      run.plan = repair.plans;
      if (run.mode === "live") tab.set(repair.violation.id);
    }
    if (run.plan !== repair.plans) end();
    else if (s.asking) run.pressed.add(s.asking.step);
    return Boolean(run);
  }

  // The board as it stands for this run; null until its order is on it, and with no run.
  function draw() {
    if (!run) return null;
    const s = Board.state();
    const mine = goesOn(s);
    if (!run) return null;
    opening(mine ? "" : OPENING[run.mode]);
    lead(!mine || leadsOn(s, run));
    put("press", mine ? waitsFor(s, { open: [1, 2, 3].filter((n) => stepButton(n)?.disabled === false) }) : "");
    return mine ? s : null;
  }

  function press(s) {
    const asked = Journal.entries.filter((entry) => entry.plan === run.plan).map((entry) => entry.party);
    const what = pressOf(s, { mode: run.mode, auto: Example.auto, pressed: run.pressed, ready: ready(), owed: run.allowed.filter((id) => !asked.includes(id)) });
    const button = what && buttonOf(what);
    if (!button || button.disabled) return void (due = null);
    if (run.mode === "recording" && Example.auto) {
      if (due?.what !== what) due = { what, at: performance.now() + PAUSE_MS[what] };
      const left = due.at - performance.now();
      if (left < PRESSED_MS) button.dataset.pressed = "";
      if (left > 0) return;
      delete button.dataset.pressed;
    }
    due = null;
    run.pressed.add(what === "confirm" ? 3 : what === 1 && run.pressed.has(1) ? AGAIN : what);
    button.click();
  }

  // The clock of a run.
  function tick() {
    clearTimeout(ticker);
    const s = draw();
    if (s) press(s);
    if (run) ticker = setTimeout(tick, TICK_MS);
  }

  // Drawn at once, pressed by the clock: not in the middle of what the board is at.
  document.addEventListener("board-drawn", draw);
  // A live run that has stopped goes on out of the recording only when the visitor presses that (Switch to the recording, on the board).
  document.addEventListener("mendby:recording", () => record());
  // By a link to the recording, and not by a button here.
  document.addEventListener("example-start", () => { if (run?.mode !== "recording") begin("recording", { after: run?.mode === "live" }); });
  document.addEventListener("example-end", () => { if (run?.mode === "recording") end(); });
  document.addEventListener("click", (ev) => {
    const el = ev.target.closest?.("button, a");
    if (!el) return;
    if (el.matches("#run-order, #run-again")) runOrder();
    else if (el.matches("#watch-recording")) record({ auto: true });
    else if (el.matches("#run-live")) live();
    else if (el.matches("[data-example-live]")) begin("live"); // main.js runs it
    else if (el.matches("#leave-example, [data-leave-to]")) {
      ev.preventDefault();
      leave(el.dataset.leaveTo);
    }
    if (run?.mode === "live" && ev.isTrusted && el.matches('#board .consent [data-d="all"]')) run.allowed = Board.state().asking?.left ?? [];
    // Who presses something on the board while the recording plays by itself goes on alone.
    if (ev.isTrusted && el.closest("#board :is(.consent, .steps, .now-act, .choices, #limit-form)")) Example.auto = false;
  }, true);

  // The address with #watch plays the recording at once, by itself. As the page opens, main.js starts it, once it has the city's copy.
  function fromAddress() {
    if (location.hash !== "#watch") return;
    history.replaceState(history.state, "", HASH);
    if (document.body.dataset.ready) return record({ auto: true });
    begin("recording", { auto: true });
  }
  addEventListener("hashchange", fromAddress);
  if (root.dataset.waits === "watch") history.pushState(null, "", "#watch"); // pressed before this module was there
  fromAddress();
  if (!run && Example.on) begin("recording"); // the page was opened at the recording, and it has begun before this module was there
  // A live run that the visitor has left for another page, or whose page was loaded again, as a new connection does it, goes on from what
  // the tab has kept of its board.
  const planned = new URLSearchParams(location.search).get("plan");
  if (!run && planned && !location.hash && tab.get() === planned) begin("live", { kept: planned });
  if (root.dataset.waits === "run") runOrder(); // the same with the main button
}

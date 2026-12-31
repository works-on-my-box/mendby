// The example run, opened at #recorded-run: the partner sites' answers from a real run of the
// three steps on the trial model (data/example-run.json, written by scenario/run.mjs --record),
// played on the board with the same consent cards and rows as a live run. Only the partners'
// answers come from the recording, with their sites' signatures and public keys, and the day, the
// copy's date and the licenses they were given on: this page's code checks each line, signature
// and license, picks the visit with the Accord solver and writes the receipt and its hash in the
// visitor's browser now. No model and no partner site is asked. The owner's limit can be moved,
// and the code works the visit out again. Exit puts the page back as it was; Run it live opens
// the same violation from today's copy, on whatever the assistant runs on now (runLive in main.js).
import { Board } from "./board.js";
import { againWords, notAskedWords, notRecordedWords, otherLimitWords, shortAddress, shortHash } from "./board-words.js";
import { shortDate, sourceLine } from "./nyc-copy.js";
import { ready, repair } from "./page.js";
import { Press } from "./press.js";
import { trustedHtml } from "./trusted-html.js";
import { hoursLong } from "./when.js";

const $ = (selector, root = document) => root.querySelector(selector);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const HASH = "#recorded-run";
const QUIET_STATUS = "Example run: no AI model is used and nothing is sent to any site.";
// How long a partner's row shows that it is being asked before its recorded answer comes in.
const ASK_MS = 600;
// And how long the contractor's window, as the recorded run showed it, has the place of the decision before the visit is booked.
const WINDOW_MS = 2500;
// And the tenant's window with the note that was written there and how it was read, before the answers that came of it.
const DOOR_MS = 5000;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let loading = null;
const load = () => (loading ??= fetch(new URL("../data/example-run.json", import.meta.url)).then((r) => {
  if (!r.ok) throw new Error(`example run: ${r.status}`);
  return r.json();
}).catch((error) => {
  loading = null;
  throw error;
}));
// The names and the notes of the contractors' price lists on the recorded day, as Board.lists has them; a record from before it had
// them names a line by its code.
const listsOf = (record) => new Map(Object.entries(record.priceLists ?? {}));

export const Example = {
  on: false,
  record: null,
  lists: new Map(),
  saved: null,           // the page's repair and board as they were, put back on Exit
  run: 0,                // a step still waiting on a card stops once the example is left
  busy: false,
  allowed: [],           // the contractors that the visitor let step 1 of this example ask with no more cards (Allow all 3 on a card)
  tenantAsked: false,    // the visitor allowed asking the tenant's page in this example
  auto: false,           // it plays by itself (js/guide.js): a card is allowed after a while with no press (Board.consent), until Exit

  async start() {
    if (this.on) return this.focus();
    // It opens once the message that runs has ended; a step pressed meanwhile is not sent before it.
    if (Board.liveBusy) return Board.forgetPressed();
    let record, canCheck;
    try {
      [record, canCheck] = await Promise.all([load(), repair.canCheck(), ready, Press.over()]);
    } catch {
      Board.say("The example run could not be loaded. Reload the page to try again.");
      return;
    }
    if (this.on) return this.focus();
    // The visitor may have sent a message or left the hash while the recording loaded.
    if (location.hash !== HASH || Board.liveBusy) return;
    const violation = record.building.violations.find((v) => v.id === record.violationId);
    this.record = record;
    this.saved = { repair: { ...repair }, unopened: Board.unopened, notes: new Map(Board.notes), questions: new Map(Board.questions), silent: Board.silent, rows: Board.rows, ran: Board.ran, took: Board.took, doorBy: Board.doorBy, noteTimes: Board.noteTimes, limitTrace: Board.limitTrace, ownLimit: Board.ownLimit, trouble: Board.trouble,
      turn: Board.turn, holdUntil: Board.holdUntil, message: Board.message, source: $("#source").textContent, stale: $("#stale").hidden };
    this.on = true;
    this.run += 1;
    this.consentAbort = new AbortController();
    this.busy = false;
    this.allowed = [];
    this.lists = listsOf(record);
    this.tenantAsked = false;
    // The code works on what the recorded run had: its day, its copy and its licenses.
    repair.today = () => record.asOf;
    repair.sources = record.sources;
    repair.lookUpLicence = async (number) => record.licences[number]
      ?? { number, status: null, expires: null, register: "sample register, not the city register" };
    // The signatures are checked with the keys the sites published then; a browser that cannot
    // check them plays the run all the same (checkSigned in repair.js).
    repair.lookUpKeys = async (partner) => record.keys[partner.id];
    repair.signaturesUnchecked = !canCheck;
    repair.listsNeeded = false;
    Board.trouble = null;
    Board.turn = new Map();
    document.body.dataset.example = "on";
    this.quiet();
    this.clearSlots();
    this.band($("#answer [data-building]")?.dataset.building);
    // Its list is of the copy it was recorded on, and the line about the copy says that one's date.
    const { copiedAtNewYork: copied_at_new_york, datasetModified: dataset_modified } = record.sources[0];
    const copy = sourceLine({ copied_at_new_york, dataset_modified, scope_cutoff: record.asOf, rows: 0, buildings: 0 }, record.asOf);
    $("#source").textContent = `NYC Open Data, HPD housing maintenance code violations. The city updated the dataset on ${copy.portalUpdated}; the example run's copy was made on ${copy.copiedAt} New York time.`;
    $("#stale").hidden = true;
    document.dispatchEvent(new CustomEvent("example-start", { detail: { building: record.building, violation: record.violationId } }));
    Board.plan(record.building, violation);
    // A repair is planned without a limit; the recorded one began with this one, and may have been booked at a higher one.
    repair.ownerLimit = record.startLimitUsd ?? record.ownerLimitUsd;
    Board.render();
    Board.showLine();
    Board.say("");
    const range = $("#owner-limit-range");
    if (range) {
      range.max = String(Math.max(100, Math.round((record.ownerLimitUsd * 2) / 50) * 50));
      range.value = String(repair.ownerLimit);
      range.closest("label").hidden = false;
    }
    this.focus();
  },

  // The band at the top of the board while the example plays. shownBuilding: the building the list showed before it.
  band(shownBuilding) {
    const r = this.record;
    const el = $("#recorded-run");
    // Not the building that the visitor had on the page: the band says so.
    const other = shownBuilding && shownBuilding !== r.building.id ? " on another building" : "";
    el.innerHTML = trustedHtml(`<p class="eb-line"><b>Example run${other}: ${esc(shortAddress(r.building))}</b> · answers recorded on ${esc(shortDate(r.asOf))} with ${esc(r.model.label)}`
      + " · visit and receipt computed in your browser now</p>"
      + '<p class="eb-actions"><button type="button" data-example-exit>Exit</button><button type="button" data-example-live>Run it live</button></p>');
    el.hidden = false;
  },

  // The assistant's block while the example plays: a calm line in place of its status (no model
  // runs, so no call to connect one), and the model settings folded even where the assistant
  // opens them itself. What was there comes back on Exit. Called again when the assistant
  // finishes booting during the example, since that writes its status and opens its settings.
  quiet() {
    const panel = $("#settings-panel");
    const status = $("#assistant-status");
    if (status?.textContent !== QUIET_STATUS) this.assistantWas = { open: panel?.open ?? false, status: [...status?.childNodes ?? []] };
    if (panel) panel.open = false;
    $("#agent-app").inert = true;
    if (status) status.textContent = QUIET_STATUS;
  },

  loud() {
    $("#agent-app").inert = false;
    const was = this.assistantWas;
    if (!was) return;
    const panel = $("#settings-panel");
    const status = $("#assistant-status");
    if (panel) panel.open = was.open;
    if (status?.textContent === QUIET_STATUS) status.replaceChildren(...was.status);
    this.assistantWas = null;
  },

  focus() {
    const el = $("#recorded-run");
    // Its first step in sight under it, also on a phone.
    $('[data-step="1"]').scrollIntoView({ block: "nearest" });
    el.scrollIntoView({ block: "nearest" });
    el.focus({ preventScroll: true });
  },

  clearSlots() {
    for (const slot of document.querySelectorAll(".consent-slot, .dock-slot")) slot.innerHTML = trustedHtml("");
    for (const card of document.querySelectorAll("#board [data-asking]")) card.removeAttribute("data-asking");
  },

  // The recording itself, for a live run of its violation (runLive in main.js).
  recording: () => load(),

  // live: the visitor goes on to a live run (main.js), which brings its own board into sight.
  exit({ live = false } = {}) {
    if (!this.on) return;
    if (this.exiting) return this.exiting;
    this.run += 1;
    this.busy = false;
    this.wanted = null;
    Board.forgetPressed();
    this.consentAbort.abort();
    this.exiting = this.restore(live);
    return this.exiting;
  },

  async restore(live) {
    // A recorded answer or limit change already in the solver can still write to the repair, and
    // the board is drawn only once the press on Exit is over.
    await Promise.allSettled([repair.answering, this.limiting, Press.over()]);
    this.on = false;
    this.auto = false;
    this.exiting = null;
    const { saved } = this;
    delete document.body.dataset.example;
    this.loud();
    const el = $("#recorded-run");
    el.hidden = true;
    el.innerHTML = trustedHtml("");
    const range = $("#owner-limit-range");
    if (range) range.closest("label").hidden = true;
    this.clearSlots();
    Object.assign(repair, saved.repair);
    Board.unopened = saved.unopened;
    $("#source").textContent = saved.source;
    $("#stale").hidden = saved.stale;
    Board.notes = saved.notes;
    Board.questions = saved.questions;
    Board.silent = saved.silent;
    Board.rows = saved.rows;
    Board.ran = saved.ran;
    Board.took = saved.took;
    Board.doorBy = saved.doorBy;
    Board.noteTimes = saved.noteTimes;
    Board.limitTrace = saved.limitTrace;
    Board.ownLimit = saved.ownLimit;
    Board.trouble = saved.trouble;
    // The provider's line says who was asked and who was not in the message it is about.
    Board.turn = saved.turn;
    Board.turnStep = null;
    Board.asking = null;
    if (saved.holdUntil > Date.now()) Board.hold(saved.holdUntil);
    else Board.holdUntil = saved.holdUntil;
    // The example's booking has locked the field.
    Board.lockLimit();
    Board.render();
    if (Board.trouble) Board.showLine();
    else Board.say(saved.message);
    document.dispatchEvent(new Event("example-end"));
    // The list is the page's own again: the board goes back to where it stood before it comes into sight.
    Board.place();
    if (location.hash === HASH) history.replaceState(history.state, "", location.pathname + location.search);
    if (live) return;
    // The page's own list is back, and its length is not the example's: the board has moved under the visitor.
    const heading = $("#board-heading");
    if (heading && !$("#board").hidden) {
      $("#board").scrollIntoView({ block: "start" });
      heading.focus({ preventScroll: true });
    } else $("#q")?.focus();
  },

  // A step button: each partner the step asks gets the same consent card as in a live run, and
  // after Allow its recorded answer goes to the page's code, as a live answer does.
  async step(n) {
    if (this.exiting || (n === 3 && this.notRecorded())) return;
    if (this.busy) return Board.keepPress(n);
    const run = this.run;
    const written = repair.requests(n);
    if (!written.ok) return Board.say(written.reason);
    const recorded = this.record.steps.find((s) => s.step === n) ?? { requests: [], answers: [] };
    this.busy = true;
    Board.say("");
    Board.turn = new Map();
    Board.turnStep = n;
    const asked = written.requests.map((q) => repair.partnerByTool(q.tool).id);
    Board.askedFrom(n, asked);
    try {
      for (const q of written.requests) {
        const partner = repair.partnerByTool(q.tool);
        let decision = "allow";
        // The press of Book this visit is the visitor's yes to step 3, as in a live run (Board.allowBooking).
        if (n === 3 || (n === 1 && this.allowed.includes(partner.id))) {
          repair.noteAsked(partner.id, "allowed");
          Board.notes.delete(partner.id);
          Board.noteSent(partner, n, q.request, { live: false });
        } else {
          // The request a live run sends now: the recorded run's may be in the words of an earlier version of the site.
          decision = await Board.consent({ peerOrigin: new URL(partner.url).host, requestText: q.request }, this.consentAbort.signal);
          if (run !== this.run) return;
        }
        if (decision === "all") this.allowed = asked.slice(asked.indexOf(partner.id));
        if (decision === "decline") continue;
        if (n === 2) this.tenantAsked = true;
        if (n === 3) this.window(partner);
        const door = n === 2 ? this.door(partner) : null;
        const row = document.querySelector(`#board [data-party="${partner.id}"]`);
        row?.setAttribute("data-asking", "");
        await wait(n === 3 ? WINDOW_MS : door ? DOOR_MS : ASK_MS);
        if (run !== this.run) return;
        door?.remove();
        row?.removeAttribute("data-asking");
        const answers = recorded.answers.filter((a) => a.partner === partner.id);
        const request = Board.letOut.get(partner.id);
        if (door) request.by = "note";
        if (!answers.length) {
          Board.notes.set(partner.id, `Did not answer. ${againWords(n)}`);
          Board.cameBack(request, partner, { reason: Board.notes.get(partner.id) });
        }
        for (const answer of answers) {
          const r = await repair.takeAnswer(partner.id, answer.text, { returned: answer.returned ?? null });
          if (run !== this.run) return;
          // The action its assistant ran in the recorded run, for the offer or to decline, for the board's lines on the calls.
          if (answer.action) Board.ran.set(answer.returned?.[0]?.line ?? partner.id, answer.action);
          if (!r.ok && r.reason) Board.notes.set(partner.id, r.reason);
          Board.cameBack(request, partner, r);
        }
        Board.asking.left.delete(partner.id);
        Board.render();
      }
    } finally {
      if (run === this.run) {
        this.busy = false;
        Board.turnStep = null;
        Board.asking = null;
        Board.render();
      }
    }
    Press.after("focus", () => Board.goOn(n, { focus: true, asked }));
    Board.sendPressed();
  },

  // The recorded run booked one contractor, and step 3 has its window and booking only: with a visit of another one
  // picked, what the board says in their place; else "". And with the same visit on another receipt, by a limit that
  // leaves out an offer the recorded one has: its contractor has confirmed that receipt and no other.
  notRecorded() {
    const { partner, contractor, receiptSha256 } = this.record.window;
    const visit = repair.visit();
    const { ownerLimitUsd: limit } = this.record;
    if (!visit) return "";
    if (repair.receipt.receipt.decision.party !== partner) return notRecordedWords(visit.contractor, contractor, visit.taken ? null : limit);
    return repair.ownerLimit === limit || repair.receipt.sha256 === receiptSha256 ? "" : otherLimitWords(limit);
  },

  // The recorded run asked the tenant's page about the times within its own limit: with others to ask about at the limit there
  // is now, what the board says in place of step 2; else "".
  notAsked() {
    const { ownerLimitUsd: limit } = this.record;
    const answer = this.tenantAnswer();
    const line = answer?.returned?.[0]?.line ?? answer?.text ?? "";
    return repair.ownerLimit === limit || repair.doorWindows.every((window) => line.includes(`${window}=`)) ? "" : notAskedWords(limit);
  },

  tenantAnswer() {
    return this.record.steps.find((s) => s.step === 2)?.answers.find((a) => a.partner === repair.tenant.id);
  },

  // Step 3: where a live run opens the contractor's own window, a card with what that window
  // showed in the recorded run, and its booking reference, marked as an example.
  window(partner) {
    const w = this.record.window;
    if (!w) return;
    document.body.dataset.card = "booking";
    const slot = Board.cardSlot(partner.id);
    // A window recorded before said that this visit finishes the work, which nobody has judged: the owner compares the city's words with the line.
    const when = w.when.replace(/\. This one visit finishes the work\.$/, "");
    const rows = [["Contractor", w.contractor], ["Work", w.work], ["When", when], ["Price", w.price], ["License", w.license]]
      .map(([dt, dd]) => `<dt>${dt}</dt><dd>${esc(dd)}</dd>`).join("");
    slot.innerHTML = trustedHtml(`
      <div class="example-window" role="group" aria-labelledby="example-window-title" data-asks="${esc(partner.id)}">
        <p class="ew-title" id="example-window-title">In a live run the contractor's own window opens here</p>
        <div class="ew-frame">
          <p class="ew-host">${esc(new URL(partner.url).host)}</p>
          <p class="ew-heading">Confirm your visit</p>
          <dl>${rows}<dt>Receipt</dt><dd><code>${esc(shortHash(w.receiptSha256))}</code></dd></dl>
          <p class="ew-fields"><span>Contact name: Sample Owner</span><span>Phone</span></p>
          <p class="ew-done">Booked. Your reference is <b>${esc(w.reference)}</b> <span class="example-tag">example</span></p>
        </div>
      </div>`);
    Board.render();
    // The press on Book this visit may have moved the page (moveOff in board.js).
    slot.firstElementChild.scrollIntoView({ block: "nearest" });
  },

  // Step 2, of a run whose tenant's page answered by a note: where a live run opens the tenant's own window, a card with the note that was
  // in it, each part that a row was read from marked, the rows that were confirmed there, and the longest visit that was pressed. record.door:
  // { note, lang, hours, rows: [{ days, when, open, at: [from, to] }] }. null for a run recorded with no window.
  door(partner) {
    const { door } = this.record;
    if (!door) return null;
    document.body.dataset.card = "tenant";
    const slot = Board.cardSlot(partner.id);
    let from = 0;
    const note = [];
    for (const [start, end] of door.rows.map(({ at }) => at).sort((a, b) => a[0] - b[0])) {
      if (end <= from) continue;
      note.push(esc(door.note.slice(from, Math.max(start, from))), `<mark>${esc(door.note.slice(Math.max(start, from), end))}</mark>`);
      from = end;
    }
    slot.innerHTML = trustedHtml(`
      <div class="example-window" data-door role="group" aria-labelledby="example-door-title" data-asks="${esc(partner.id)}">
        <p class="ew-title" id="example-door-title">In a live run you answer for the tenant here, in the tenant's own window</p>
        <div class="ew-frame">
          <p class="ew-host">${esc(new URL(partner.url).host)}</p>
          <p class="ew-heading">When is your door open?</p>
          <p class="ew-note" lang="${esc(door.lang)}">${note.join("")}${esc(door.note.slice(from))}</p>
          <p class="ew-heading">Read as:</p>
          <ul class="ew-rows">${door.rows.map(({ days, when, at }) => `<li><b>${esc(days)}</b> · ${esc(when)} · <i>“${esc(door.note.slice(...at))}”</i></li>`).join("")}</ul>
          ${door.hours ? `<p><b>How long may a visit take?</b> Up to ${hoursLong(door.hours)}</p>` : ""}
          <p class="ew-done">“That's right” <span class="example-tag">example</span></p>
        </div>
      </div>`);
    Board.render();
    slot.firstElementChild.scrollIntoView({ block: "nearest" });
    return slot.firstElementChild;
  },

  // The owner's limit, moved in the example: the code works the visit out again. The tenant's
  // recorded answer is given again when the visitor has already allowed asking the tenant and it
  // covers the times asked now. Once the visit is booked the limit stays as it is, as in a live run. A slider
  // sends many values: they are taken one at a time, the latest last.
  setLimit(value) {
    if (this.exiting) return;
    this.wanted = value;
    this.limiting ??= (async () => {
      while (this.wanted != null) {
        const next = this.wanted;
        this.wanted = null;
        await this.applyLimit(next);
      }
      this.limiting = null;
    })();
    return this.limiting;
  },

  async applyLimit(value) {
    const run = this.run;
    // The step pressed meanwhile was for the visit at the limit before.
    Board.forgetPressed();
    const from = repair.ownerLimit;
    const r = await repair.setOwnerLimit(value);
    if (run !== this.run) return;
    if (!r.ok) Board.say(r.reason);
    else {
      if (repair.ownerLimit !== from) Board.ownLimit = true;
      Board.noteLimit(from);
      Board.say("");
      if (this.tenantAsked && repair.step === 2 && !this.notAsked()) {
        const answer = this.tenantAnswer();
        if (answer) await repair.takeAnswer(repair.tenant.id, answer.text, { returned: answer.returned ?? null });
        if (run !== this.run) return;
      }
    }
    Board.render();
  },
};

if (typeof document !== "undefined") {
  Board.example = Example;
  // Read at once, not at the press: the example and a live run begin with no wait. Without it they say so then.
  load().catch(() => {});
  document.addEventListener("assistant-ready", () => { if (Example.on) Example.quiet(); });
  document.addEventListener("board-live-idle", () => {
    if (location.hash === HASH && !Example.on) Example.start();
  });
  window.addEventListener("hashchange", () => {
    if (location.hash === HASH) Example.start();
    else if (Example.on) Example.exit();
  });
  document.addEventListener("click", (ev) => {
    // A link to the example when the address already ends with it changes nothing: open it here.
    if (ev.target.closest?.(`a[href="${HASH}"]`) && location.hash === HASH && !Example.on) Example.start();
    if (ev.target.closest?.("[data-example-exit]")) Example.exit();
  });
  // The limit in the example: the slider as it moves, the field once it is changed; the board's
  // own handler of the field is for a live run.
  document.addEventListener("input", (ev) => {
    if (ev.target.id === "owner-limit-range" && Example.on) Example.setLimit(ev.target.value);
  });
  document.addEventListener("change", (ev) => {
    if (ev.target.id !== "owner-limit" || !Example.on) return;
    ev.stopPropagation();
    Example.setLimit(ev.target.value);
  }, true);
}

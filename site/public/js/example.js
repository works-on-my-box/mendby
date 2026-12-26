// The example run, opened at #recorded-run: the partner sites' answers from a real run of the
// three steps on the trial model (data/example-run.json, written by scenario/run.mjs --record),
// played on the board with the same consent cards and rows as a live run. Only the partners'
// answers come from the recording, with their sites' signatures and public keys, and the day, the
// copy's date and the licenses they were given on: this page's code checks each line, signature
// and license, picks the visit with the Accord solver and writes the receipt and its hash in the
// visitor's browser now. No model and no partner site is asked. The owner's limit can be moved,
// and the code works the visit out again. Exit puts the page back as it was; Run it live opens
// the same violation from today's copy, on whatever the assistant runs on now.
//
// The recording is on the first screen, too, before anything is pressed (#first-run): its one city order and what each
// contractor's assistant found for it on its own price list.
import { Board } from "./board.js";
import { firstReadWords, firstRunTitle, notAskedWords, notRecordedWords, orderedWords, shortAddress, shortHash, shownName } from "./board-words.js";
import { shortDate, sourceLine } from "./nyc-copy.js";
import { readOfferLine } from "./offer-line.js";
import { ready, repair } from "./page.js";
import { Press } from "./press.js";
import { orderOf } from "./repair.js";
import { trustedHtml } from "./trusted-html.js";

const $ = (selector, root = document) => root.querySelector(selector);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const HASH = "#recorded-run";
const QUIET_STATUS = "Example run: no AI model is used and nothing is sent to any site.";
// How long a partner's row shows that it is being asked before its recorded answer comes in.
const ASK_MS = 600;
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
    this.saved = { repair: { ...repair }, unopened: Board.unopened, notes: new Map(Board.notes), questions: new Map(Board.questions), silent: Board.silent, rows: Board.rows, ran: Board.ran, trouble: Board.trouble,
      turn: Board.turn, holdUntil: Board.holdUntil, message: $("#board-message")?.textContent ?? "", source: $("#source").textContent, stale: $("#stale").hidden };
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
    for (const slot of document.querySelectorAll(".consent-slot")) slot.innerHTML = trustedHtml("");
    for (const card of document.querySelectorAll("[data-asking]")) card.removeAttribute("data-asking");
  },

  // live: a violation of the recorded building to open from today's copy once the page is back.
  exit({ live = null } = {}) {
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
    this.exiting = null;
    const { saved, record } = this;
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
    if (live) {
      document.dispatchEvent(new CustomEvent("example-live", { detail: { q: record.building.label, plan: live } }));
      return;
    }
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
        if (n === 1 && this.allowed.includes(partner.id)) {
          repair.noteAsked(partner.id, "allowed");
          Board.notes.delete(partner.id);
        } else {
          // The request a live run sends now: the recorded run's may be in the words of an earlier version of the site.
          decision = await Board.consent({ peerOrigin: new URL(partner.url).host, requestText: q.request }, this.consentAbort.signal);
          if (run !== this.run) return;
        }
        if (decision === "all") this.allowed = asked.slice(asked.indexOf(partner.id));
        if (decision === "decline") continue;
        if (n === 2) this.tenantAsked = true;
        if (n === 3) this.window(partner);
        const row = document.querySelector(`[data-party="${partner.id}"]`);
        row?.setAttribute("data-asking", "");
        await wait(ASK_MS);
        if (run !== this.run) return;
        row?.removeAttribute("data-asking");
        const answers = recorded.answers.filter((a) => a.partner === partner.id);
        if (!answers.length) Board.notes.set(partner.id, `Did not answer. Press step ${n} again to ask it.`);
        for (const answer of answers) {
          const r = await repair.takeAnswer(partner.id, answer.text, { returned: answer.returned ?? null });
          if (run !== this.run) return;
          // The action its assistant ran in the recorded run, for the offer or to decline, for the board's lines on the calls.
          if (answer.action) Board.ran.set(answer.returned?.[0]?.line ?? partner.id, answer.action);
          if (!r.ok && r.reason) Board.notes.set(partner.id, r.reason);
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
  // picked, what the board says in their place; else "".
  notRecorded() {
    const { partner, contractor } = this.record.window;
    const visit = repair.visit();
    if (!visit || repair.receipt.receipt.decision.party === partner) return "";
    return notRecordedWords(visit.contractor, contractor, visit.taken ? null : this.record.ownerLimitUsd);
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

  // The panel of the first screen, out of the recording and whatever is in it: an offer, a no or no answer. It stands under
  // the examples, and once an address has its answer on the page, under that; with a repair planned it is gone (styles.css).
  async showFirst() {
    const panel = $("#first-run");
    const [record] = await Promise.all([load(), ready]);
    const { answers, requests } = record.steps.find((s) => s.step === 1);
    const lists = listsOf(record);
    const rows = await Promise.all(repair.contractors.filter((p) => requests.some((q) => q.partner === p.id)).map(async (p) => {
      const answer = answers.findLast((a) => a.partner === p.id);
      const { line, declined } = answer?.returned?.at(-1) ?? {};
      const { offer } = await readOfferLine(line ?? answer?.text);
      const row = document.createElement("li");
      const read = offer ?? (declined ? null : undefined);
      row.append(Object.assign(document.createElement("b"), { textContent: shownName(p.name) }), ` · ${firstReadWords(read, lists.get(p.id))}`);
      row.dataset.read = offer ? "offer" : declined ? "declined" : "none";
      return row;
    }));
    const violation = record.building.violations.find((v) => v.id === record.violationId);
    $("h2", panel).textContent = firstRunTitle(rows.length);
    $(".fr-order", panel).textContent = orderedWords(orderOf(violation, record.building.label));
    $("ul", panel).replaceChildren(...rows);
    $(".fr-small", panel).textContent = `Recorded ${shortDate(record.asOf)} · sample contractors · a real city order`;
    const place = () => { if (document.body.dataset.answered && panel.previousElementSibling?.id !== "answer") $("#answer").after(panel); };
    place();
    new MutationObserver(place).observe(document.body, { attributes: true, attributeFilter: ["data-answered"] });
    panel.hidden = false;
  },

  // Step 3: where a live run opens the contractor's own window, a card with what that window
  // showed in the recorded run, and its booking reference, marked as an example.
  window(partner) {
    const w = this.record.window;
    const slot = document.querySelector(`[data-party="${partner.id}"] .consent-slot`);
    if (!slot || !w) return;
    const rows = [["Contractor", w.contractor], ["Work", w.work], ["When", w.when], ["Price", w.price], ["License", w.license]]
      .map(([dt, dd]) => `<dt>${dt}</dt><dd>${esc(dd)}</dd>`).join("");
    slot.innerHTML = trustedHtml(`
      <div class="example-window" role="group" aria-labelledby="example-window-title">
        <p class="ew-title" id="example-window-title">In a live run the contractor's own window opens here</p>
        <div class="ew-frame">
          <p class="ew-host">${esc(new URL(partner.url).host)}</p>
          <p class="ew-heading">Confirm your visit</p>
          <dl>${rows}<dt>Receipt</dt><dd><code>${esc(shortHash(w.receiptSha256))}</code></dd></dl>
          <p class="ew-fields"><span>Contact name</span><span>Phone</span></p>
          <p class="ew-done">Booked. Your reference is <b>${esc(w.reference)}</b> <span class="example-tag">example</span></p>
        </div>
      </div>`);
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
    const r = await repair.setOwnerLimit(value);
    if (run !== this.run) return;
    if (!r.ok) Board.say(r.reason);
    else {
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
  // Without the recording, or the copy, there is no panel.
  Example.showFirst().catch((error) => console.warn("The first screen's example was not shown", error));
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
    if (ev.target.closest?.("[data-example-live]")) Example.exit({ live: Example.record.violationId });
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

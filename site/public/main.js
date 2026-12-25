// The first screen (index.html): the address search, a building's open violations, the
// examples of the day and the license check. A script file of its own, not inline: the page's
// Content-Security-Policy runs scripts from this site's files only (_headers).
import { addDays, CITY_SEARCH_URL, listOrder, missedDateCost, placeOf, shortDate } from "./js/nyc-copy.js";
import { copy, ready, repair, sources } from "./js/page.js";
import { Board } from "./js/board.js";
import { KeptBoard } from "./js/kept-board.js";
import { violationTitle } from "./js/board-words.js";
import { Example } from "./js/example.js";
import { trustedHtml } from "./js/trusted-html.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const citySearch = `<a href="${CITY_SEARCH_URL}">Search the city's site (HPD Online)</a>`;
let current = [];
let shown = null;
let opened = ""; // the building and violation of the page's address that the page is open on
let examples = []; // the examples of the day, in the order of their buttons

function exampleButtons() {
  return examples.map((e, i) =>
    `<button type="button" class="chip" data-example="${i}">${esc(e.label)}</button>`).join(" ");
}

// The next step the city offers for a violation that needs another kind of specialist.
const REPORT_311 = 'If it is not fixed, report it to <a href="https://portal.311.nyc.gov/">311</a>.';
const HOW_TO_CONNECT = '<a href="about.html#for-contractors">How a contractor connects</a>';

// A line of nyc-copy.js, { text, links: { words: address } }, as HTML.
function linked({ text, links }) {
  const words = Object.keys(links);
  return words.length ? esc(text).replace(new RegExp(words.map(esc).join("|"), "g"), (w) => `<a href="${esc(links[w])}">${w}</a>`) : esc(text);
}

// Under a violation a visit can be planned for: the button, or the visit booked for it on this page. In the
// example run the list is the recorded building's, and none of its visits was booked by the visitor.
function planOrBooked(v) {
  const booked = Example.on ? null : Board.bookings.get(v.id);
  return booked ? `<p class="v-booked">${esc(booked)}</p>` : `<button type="button" data-plan="${esc(v.id)}">Plan the repair</button>`;
}
document.addEventListener("visit-booked", () => {
  for (const v of shown?.violations ?? []) {
    const action = v.plan.offered && document.querySelector(`[data-violation="${CSS.escape(v.id)}"] .v-action`);
    if (action) action.innerHTML = trustedHtml(planOrBooked(v));
  }
});

// The list of a building, in the order of listOrder in nyc-copy.js: the violations a visit can be
// planned for first, the rest below. A violation of a known kind of work is said in plain words, with
// the city's text and status under "As the city wrote it"; any other keeps the city's text in sight.
// Under each, its number and dates and what the city's record says of the owner's report.
// today, since: the day it is shown for and the copy's first correct-by date, when the building
// is a recorded one.
function showBuilding(b, { today = copy.today(), since = copy.meta.scope_cutoff } = {}) {
  shown = b;
  const rows = listOrder(b.violations).map((v) => {
    const title = violationTitle(v);
    const words = copy.words(v, b, today);
    const status = [words.means, words.noReport].filter(Boolean).map(linked);
    // Why no visit is planned, unless the lines above say it already.
    const reason = v.plan.offered || words.lines.some((line) => line.text === v.plan.reason) ? null : v.plan.reason;
    return `
    <li class="violation" data-violation="${esc(v.id)}" data-class="${esc(v.class)}"${v.overdue ? " data-overdue" : ""}>
      <div class="v-head">
        <span class="cls"><b>${esc(v.class)}</b> ${esc(v.classWord)}</span>
        ${title ? "" : `<span class="apt">${esc(placeOf(v.apartment).label)}</span>`}
        <span class="due">${esc(v.when)}</span>
      </div>
      ${title ? `<p class="v-title">${esc(title)}</p>` : ""}
      <p class="v-record moved">${esc(words.record)}</p>
      ${v.movedNote ? `<p class="moved">${esc(v.movedNote)}</p>` : ""}
      ${words.lines.length ? `<div class="v-said bv-city">${words.lines.map((line) => `<p>${linked(line)}</p>`).join("")}</div>` : ""}
      ${title ? `<details class="v-city"><summary>As the city wrote it</summary><p class="v-text">${esc(v.text)}</p><p class="v-status">Status: ${esc(v.status)}</p>
        ${status.map((line) => `<p class="v-status">${line}</p>`).join("")}</details>
      ${words.reading ? `<p class="v-licence">${esc(words.reading)}</p>` : ""}`
      : `<p class="v-text">${esc(v.text)}</p>
      <dl class="v-meta">
        <div><dt>Status, as the city writes it</dt><dd class="status">${[esc(v.status), ...status.map((line) => `<small>${line}</small>`)].join("<br>")}</dd></div>
        <div><dt>Kind of work</dt><dd>${esc(v.work.label)}</dd></div>
      </dl>`}
      ${v.plan.offered ? `<div class="v-action">${planOrBooked(v)}</div>` : ""}
      ${reason ? `<div class="v-action"><p class="reason">${linked({ text: reason, links: { "on the city's page": b.officialUrl } })}${reason === v.work.reason ? ` ${HOW_TO_CONNECT}` : ""}</p>
        ${/needs a different kind of specialist/.test(reason) ? `<p class="next-step">${REPORT_311}</p>` : ""}</div>` : ""}
    </li>`;
  }).join("");
  $("answer").innerHTML = trustedHtml(`
    <div class="building">
      <h2 data-building="${esc(b.id)}">${esc(b.label)}</h2>
      <p class="official"><a href="${esc(b.officialUrl)}">Official building page (HPD Online)</a></p>
      <p class="official"><a href="about.html#your-home">Is this your home?</a></p>
      <ul class="counts" aria-label="In this copy">
        <li><b>${b.counts.total}</b> open violations due since ${esc(shortDate(since, today))}</li>
        <li><b>${b.counts.planable}</b> a visit can be planned for here</li>
        <li><b>${b.counts.overdue}</b> overdue</li>
        <li><b>${b.counts.ownerReported}</b> the owner has told the city are corrected</li>
      </ul>
      <p class="official">Older open violations are not in this copy: the city's page for this building lists them all.</p>
    </div>
    <ol class="violations">${rows}</ol>`);
}

// On the board, folded under the violation: what a missed date can cost, by its class. The
// board's own script draws the violation; this stands right after it.
function showCost(violation) {
  let cost = $("board-cost");
  if (!cost) {
    cost = Object.assign(document.createElement("details"), { id: "board-cost", className: "bv-city" });
    $("board-violation").after(cost);
  }
  cost.hidden = !violation;
  if (violation) cost.innerHTML = trustedHtml(`<summary>What a missed date can cost</summary><p>${linked(missedDateCost(violation.class))}</p>`);
}

const NOT_FOUND = {
  outside: (r) => `This address is outside New York City (${esc(r.why)}). The copy covers the five boroughs.`,
  none: () => `No building at this address has open violations with a correct-by date in this copy
    (from ${esc(copy.meta.scope_cutoff)} on). It may have none, or only older ones.`,
  unparsed: () => `Type a house number and a street, for example 19 E 109th St or 125-34 Sutphin Blvd, Queens.`,
};

async function answer(text) {
  // A search leaves the example run.
  await Example.exit();
  const t0 = performance.now(), r0 = copy.requests, b0 = copy.bytes;
  $("q").value = text;
  const r = await copy.find(text);
  if (r.kind === "found") {
    current = r.hits;
    showBuilding(r.building);
    if (r.hits.length > 1) {
      $("answer").insertAdjacentHTML("afterbegin", trustedHtml(`<p class="also">Also matching: ${r.hits.slice(1).map((h, i) =>
        `<a href="#" data-hit="${i + 1}">${esc(h.label)}</a>`).join(" · ")}</p>`));
    }
  } else {
    $("answer").innerHTML = trustedHtml(`<div class="not-found" data-kind="${r.kind}"><p data-not-found="${r.kind}">${NOT_FOUND[r.kind](r)}</p>
      <p>Try one of these: ${exampleButtons()}</p><p>${citySearch}</p></div>`);
  }
  stats(t0, r0, copy.bytes - b0);
  document.body.dataset.answered = r.kind;
}

// An example: its building, with its violation marked and in sight.
async function openExample(i) {
  await Example.exit();
  const e = examples[i];
  const t0 = performance.now(), r0 = copy.requests;
  $("q").value = e.address;
  const b = await copy.building(e);
  // A new copy may have come online since this page was opened, without this building.
  if (!b) return answer(e.address);
  showBuilding(b);
  const row = document.querySelector(`[data-violation="${CSS.escape(e.violation)}"]`);
  row?.setAttribute("data-selected", "1");
  row?.scrollIntoView({ block: "nearest" });
  stats(t0, r0, null);
  document.body.dataset.answered = "found";
}

// How long an answer took and what it fetched, kept out of sight for the tests and the curious.
function stats(t0, r0, bytes) {
  Object.assign($("stats").dataset, { ms: String(Math.round(performance.now() - t0)), requests: String(copy.requests - r0),
    ...(bytes == null ? {} : { bytes: String(bytes) }) });
}

// A violation of the building in the list, planned on the board: by its button, or as the page's address names it.
function planRepair(id) {
  const violation = shown.violations.find((v) => v.id === id);
  select(id);
  repair.sources = sources();
  Board.plan(shown, violation);
  showCost(violation);
  // The address keeps the building and the violation: the page opens on them again when a
  // provider's sign-in brings the visitor back, or from a link.
  const url = new URL(location.href);
  url.searchParams.set("q", shown.label);
  url.searchParams.set("plan", id);
  history.replaceState(history.state, "", url);
  opened = `${shown.label}|${id}`;
  // The keyboard goes on from the board, not from the rest of the list.
  $("board-heading").focus({ preventScroll: true });
}

// The violation on the board, marked in the list.
function select(id) {
  document.querySelectorAll("[data-violation]").forEach((row) => row.removeAttribute("data-selected"));
  document.querySelector(`[data-violation="${CSS.escape(id)}"]`)?.setAttribute("data-selected", "1");
  document.body.dataset.plan = id;
}

document.addEventListener("click", (ev) => {
  const el = ev.target;
  // The buttons only: the page's body has data-example while the example run plays, and data-plan
  // once a violation is planned.
  if (el.matches("button[data-example]")) openExample(Number(el.dataset.example));
  if (el.dataset.hit !== undefined) {
    ev.preventDefault();
    copy.building(current[Number(el.dataset.hit)]).then(showBuilding);
  }
  if (el.matches("button[data-plan]")) {
    // In the example run the list is the recorded building's: a violation planned there is
    // planned live, from today's copy.
    if (Example.on) return Example.exit({ live: el.dataset.plan });
    KeptBoard.forget();
    planRepair(el.dataset.plan);
  }
  if (el.id === "open-settings") {
    $("settings-panel").open = true;
    $("settings-panel").scrollIntoView({ block: "nearest" });
    document.querySelector("#ns-key")?.focus();
  }
});

$("q").addEventListener("input", async () => {
  await copy.loadBuildings();
  $("suggestions").innerHTML = trustedHtml(copy.suggest($("q").value).map((x) => `<option value="${esc(x.label)}">`).join(""));
});
$("search").addEventListener("submit", (ev) => { ev.preventDefault(); answer($("q").value); });
$("license-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const r = await copy.license($("license-number").value, $("license-day").value || copy.today());
  $("license").textContent = r.text;
});

await ready;
const source = copy.source();
$("source").textContent = source.text;
if (source.stale) { $("stale").hidden = false; $("stale").textContent = source.warning; }
// Not waited for: a copy whose meta.json names no examples has them read from its files.
copy.examples().then((found) => {
  examples = found;
  $("examples").innerHTML = trustedHtml(`<span class="label">Examples:</span> ${exampleButtons()}`);
  // The assistant's sample question asks about the first one's address.
  if (found.length) document.querySelector(".assistant-start").textContent = `Ask about an address, for example “Which violations are open at ${found[0].address}?”`;
});
$("license-day").value = copy.today();
document.body.dataset.ready = "1";

// The address names a building (q) and a violation to plan (plan): open them. After a provider's
// sign-in the assistant puts the page's address back only once it has booted, so this runs
// again then; a repair planned by the visitor in the meantime is on the board already. What this tab has
// kept of that repair (kept-board.js) comes back onto the board once it has been checked again, which the page does
// not wait for; also when the copy that is online by now plans no visit for the violation, or does not have it.
async function fromAddress() {
  const p = new URLSearchParams(location.search);
  const q = p.get("q");
  const plan = p.get("plan");
  if (!q || `${q}|${plan}` === opened || Example.on) return;
  opened = `${q}|${plan}`;
  // The example run, opened meanwhile, waits for the list, too (Board.liveBusy).
  await Board.trackLive(answer(q));
  const kept = plan && KeptBoard.read(shown?.label ?? q, plan);
  const button = [...document.querySelectorAll("button[data-plan]")].find((b) => b.dataset.plan === plan);
  if (button) planRepair(plan);
  if (!kept) return;
  Board.trackLive(Board.putBack(kept, { building: shown, violation: shown?.violations.find((v) => v.id === plan), sources: sources() }).then(() => {
    // Only what was kept has the violation: the rest of the page follows the board.
    if (button || repair.violation?.id !== plan) return;
    select(plan);
    showCost(repair.violation);
  }));
}
document.addEventListener("assistant-ready", () => fromAddress());
await fromAddress();

// The example run (js/example.js) shows its recorded building in the list; leaving it puts the
// list back, or opens a violation of that building live from today's copy.
let beforeExample = null;
document.addEventListener("example-start", (ev) => {
  beforeExample ??= { html: $("answer").innerHTML, shown, current, q: $("q").value,
    answered: document.body.dataset.answered, plan: document.body.dataset.plan };
  const { building, violation } = ev.detail;
  const { asOf, sources } = Example.record;
  current = [];
  // Its list is told by the same rules as a live one, for the day and the copy it was recorded on.
  showBuilding(copy.describedAgain(building, asOf), { today: asOf, since: addDays(sources[0].copiedAtNewYork.slice(0, 10), -30) });
  showCost(building.violations.find((v) => v.id === violation));
  $("q").value = building.label;
  document.querySelector(`[data-violation="${CSS.escape(violation)}"]`)?.setAttribute("data-selected", "1");
  document.body.dataset.answered = "found";
  document.body.dataset.plan = violation;
});
document.addEventListener("example-end", () => {
  if (!beforeExample) return;
  ({ shown, current } = beforeExample);
  showCost(repair.violation);
  $("answer").innerHTML = trustedHtml(beforeExample.html);
  $("q").value = beforeExample.q;
  for (const key of ["answered", "plan"]) {
    if (beforeExample[key] === undefined) delete document.body.dataset[key];
    else document.body.dataset[key] = beforeExample[key];
  }
  beforeExample = null;
});
document.addEventListener("example-live", async (ev) => {
  // Run it live plans this violation anew, also one the visitor has booked a visit for already.
  Board.bookings.delete(ev.detail.plan);
  await answer(ev.detail.q);
  [...document.querySelectorAll("button[data-plan]")].find((b) => b.dataset.plan === ev.detail.plan)?.click();
});
if (location.hash === "#recorded-run") Example.start();

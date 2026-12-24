// The first screen (index.html): the address search, a building's open violations, the
// examples of the day and the license check. A script file of its own, not inline: the page's
// Content-Security-Policy runs scripts from this site's files only (_headers).
import { CITY_SEARCH_URL, placeOf } from "./js/nyc-copy.js";
import { copy, ready } from "./js/page.js";
import { Board } from "./js/board.js";
import { violationTitle } from "./js/board-words.js";
import { Example } from "./js/example.js";
import { trustedHtml } from "./js/trusted-html.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const citySearch = `<a href="${CITY_SEARCH_URL}">Search the city's site (HPD Online)</a>`;
let current = [];
let shown = null;
let opened = ""; // the building and violation of the page's address that the page is open on

function exampleButtons() {
  return copy.examples().map((e, i) =>
    `<button type="button" class="chip" data-example="${i}">${esc(e.label)}</button>`).join(" ");
}

// The next step the city offers for a violation that needs another kind of specialist.
const REPORT_311 = 'If it is not fixed, report it to <a href="https://portal.311.nyc.gov/">311</a>.';

// The list of a building: the violations a visit can be planned for first, the rest below, each
// group in the copy's order. A violation of a known kind of work is said in plain words, with
// the city's text and status under "As the city wrote it"; any other keeps the city's text in sight.
function showBuilding(b) {
  shown = b;
  const ordered = [...b.violations.filter((v) => v.plan.offered), ...b.violations.filter((v) => !v.plan.offered)];
  const rows = ordered.map((v) => {
    const title = violationTitle(v);
    const status = `${esc(v.status)}${v.doubtfulStatus ? `<br><small>${esc(v.doubtfulStatus)}</small>` : ""}`;
    const specialist = !v.plan.offered && !v.claimedFixed && v.work.verdict === "specialist";
    return `
    <li class="violation" data-violation="${esc(v.id)}" data-class="${esc(v.class)}"${v.overdue ? " data-overdue" : ""}>
      <div class="v-head">
        <span class="cls"><b>${esc(v.class)}</b> ${esc(v.classWord)}</span>
        ${title ? "" : `<span class="apt">${esc(placeOf(v.apartment).label)}</span>`}
        <span class="due">${esc(v.when)}</span>
      </div>
      ${title ? `<p class="v-title">${esc(title)}</p>` : ""}
      ${v.movedNote ? `<p class="moved">${esc(v.movedNote)}</p>` : ""}
      ${title ? `<details class="v-city"><summary>As the city wrote it</summary><p class="v-text">${esc(v.text)}</p><p class="v-status">Status: ${status}</p></details>
      ${v.work.licence_register ? `<p class="v-licence">Contractor needs a ${esc(v.work.licence_register)}</p>` : ""}`
      : `<p class="v-text">${esc(v.text)}</p>
      <dl class="v-meta">
        <div><dt>Status, as the city writes it</dt><dd class="status">${status}</dd></div>
        <div><dt>Kind of work</dt><dd>${esc(v.work.label)}${v.work.licence_register ? `<br><small>Contractor needs a ${esc(v.work.licence_register)}</small>` : ""}</dd></div>
      </dl>`}
      <div class="v-action">${v.plan.offered ? `<button type="button" data-plan="${esc(v.id)}">Plan the repair</button>` : `<p class="reason">${esc(v.plan.reason)}</p>`}
        ${specialist ? `<p class="next-step">${REPORT_311}</p>` : ""}</div>
    </li>`;
  }).join("");
  $("answer").innerHTML = trustedHtml(`
    <div class="building">
      <h2 data-building="${esc(b.id)}">${esc(b.label)}</h2>
      <p class="official"><a href="${esc(b.officialUrl)}">Official building page (HPD Online)</a></p>
      <ul class="counts" aria-label="In this copy">
        <li><b>${b.counts.total}</b> open violations with a correct-by date</li>
        <li><b>${b.counts.planable}</b> a visit can be planned for</li>
        <li><b>${b.counts.overdue}</b> overdue</li>
        <li><b>${b.counts.claimedFixed}</b> reported by the owner as corrected</li>
      </ul>
    </div>
    <ol class="violations">${rows}</ol>`);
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

async function openExample(i) {
  await Example.exit();
  const e = copy.examples()[i];
  const t0 = performance.now(), r0 = copy.requests;
  $("q").value = e.label;
  showBuilding(await copy.building(e));
  stats(t0, r0, null);
  document.body.dataset.answered = "found";
}

// How long an answer took and what it fetched, kept out of sight for the tests and the curious.
function stats(t0, r0, bytes) {
  Object.assign($("stats").dataset, { ms: String(Math.round(performance.now() - t0)), requests: String(copy.requests - r0),
    ...(bytes == null ? {} : { bytes: String(bytes) }) });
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
    document.querySelectorAll("[data-violation]").forEach((row) => row.removeAttribute("data-selected"));
    el.closest("[data-violation]").setAttribute("data-selected", "1");
    document.body.dataset.plan = el.dataset.plan;
    Board.plan(shown, shown.violations.find((v) => v.id === el.dataset.plan));
    // The address keeps the building and the violation: the page opens on them again when a
    // provider's sign-in brings the visitor back, or from a link.
    const url = new URL(location.href);
    url.searchParams.set("q", shown.label);
    url.searchParams.set("plan", el.dataset.plan);
    history.replaceState(history.state, "", url);
    opened = `${shown.label}|${el.dataset.plan}`;
    // The keyboard goes on from the board, not from the rest of the list.
    $("board-heading").focus({ preventScroll: true });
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
$("examples").innerHTML = trustedHtml(`<span class="label">Examples:</span> ${exampleButtons()}`);
// The assistant's sample question asks about today's first example building.
const firstExample = copy.examples()[0];
if (firstExample) document.querySelector(".assistant-start").textContent = `Ask about an address, for example “Which violations are open at ${firstExample.label}?”`;
$("license-day").value = copy.today();
document.body.dataset.ready = "1";

// The address names a building (q) and a violation to plan (plan): open them. After a provider's
// sign-in the assistant puts the page's address back only once it has booted, so this runs
// again then; a repair planned by the visitor in the meantime is on the board already.
async function fromAddress() {
  const p = new URLSearchParams(location.search);
  const q = p.get("q");
  const plan = p.get("plan");
  if (!q || `${q}|${plan}` === opened || Example.on) return;
  opened = `${q}|${plan}`;
  await answer(q);
  [...document.querySelectorAll("button[data-plan]")].find((b) => b.dataset.plan === plan)?.click();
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
  current = [];
  showBuilding(building);
  $("q").value = building.label;
  document.querySelector(`[data-violation="${CSS.escape(violation)}"]`)?.setAttribute("data-selected", "1");
  document.body.dataset.answered = "found";
  document.body.dataset.plan = violation;
});
document.addEventListener("example-end", () => {
  if (!beforeExample) return;
  ({ shown, current } = beforeExample);
  $("answer").innerHTML = trustedHtml(beforeExample.html);
  $("q").value = beforeExample.q;
  for (const key of ["answered", "plan"]) {
    if (beforeExample[key] === undefined) delete document.body.dataset[key];
    else document.body.dataset[key] = beforeExample[key];
  }
  beforeExample = null;
});
document.addEventListener("example-live", async (ev) => {
  await answer(ev.detail.q);
  [...document.querySelectorAll("button[data-plan]")].find((b) => b.dataset.plan === ev.detail.plan)?.click();
});
if (location.hash === "#recorded-run") Example.start();

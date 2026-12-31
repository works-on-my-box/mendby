// The first screen (index.html): the address search, a building's open violations, the
// examples of the day and the license check. A script file of its own, not inline: the page's
// Content-Security-Policy runs scripts from this site's files only (_headers).
import { addDays, apartmentsOf, CITY_PAGES, CITY_SEARCH_URL, copyLead, countsWords, inApartment, jobForContractor, listOrder, messageToLandlord, missedDateCost, NEAREST_ORDER, NO_STREET, normStreet, notListed, noVisitHere, NUMBER_HIDDEN, placeLabel, shortDate, unnamedPlace, withoutNumbers } from "./js/nyc-copy.js";
import { askCity, CITY_BUTTON, CITY_NOTE, cityWords } from "./js/city-address.js";
import { copy, ready, repair, sources } from "./js/page.js";
import { Access } from "./js/access.js";
import { Board } from "./js/board.js";
import { KeptBoard } from "./js/kept-board.js";
import { liveInstead, violationTitle } from "./js/board-words.js";
import { Example } from "./js/example.js";
import { trustedHtml } from "./js/trusted-html.js";

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const citySearch = `<a href="${CITY_SEARCH_URL}">Search the city's site (HPD Online)</a>`;
let current = [];
let shown = null;
let opened = ""; // the building and violation of the page's address that the page is open on
let examples = []; // the examples of the day, in the order of their buttons
// Not waited for: a copy whose meta.json names no examples has them read from its files.
const examplesOfDay = ready.then(() => copy.examples());
examplesOfDay.catch(() => {}); // a copy that did not load is told below, where the page waits for it
const FIRST_SHOWN = 10; // how many violations of a longer list are in sight until Show all
const LIVE_LIMIT_USD = 270; // typed for the visitor at the beginning of a live run (runLive): two of the sample contractors price the example's order within it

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

// The visit booked for a violation in this tab, in the board's words. In the example run the list is the recorded
// building's, and none of its visits was booked by the visitor.
const bookedFor = (v) => (Example.on ? undefined : Board.bookings.get(v.id));

// Under a violation a visit can be planned for: the button. Under one with a visit booked, also when the city's record has
// changed since and no visit would be planned now: that visit, with the way to its board.
function planOrBooked(v) {
  const booked = bookedFor(v);
  return booked ? `<p class="v-booked">${esc(booked)} · <button type="button" class="link" data-plan="${esc(v.id)}">Open</button></p>` : `<button type="button" data-plan="${esc(v.id)}">Plan the repair</button>`;
}
document.addEventListener("visit-booked", () => {
  for (const v of shown?.violations ?? []) {
    const action = v.plan.offered && document.querySelector(`[data-violation="${CSS.escape(v.id)}"] .v-action`);
    if (action) action.innerHTML = trustedHtml(planOrBooked(v));
  }
});

// Whether the phone's own Share takes a message; a computer copies it.
const shares = () => Boolean(navigator.share) && matchMedia("(pointer: coarse)").matches;

// Under each violation, for the tenant: a message to the landlord, and where to turn. said311: the card has 311 already.
// For the owner, where a visit can be planned: the same job for a contractor of their own. Neither in the example run,
// whose recorded violation may have left the copy since.
function forTenant(v, said311) {
  return Example.on ? "" : `<p class="v-tenant moved">Tenant? <button type="button" class="link" data-send="${esc(v.id)}">${shares() ? "Send this record" : "Copy a message"} to your landlord</button>${
    said311 ? "" : ` · <a href="${CITY_PAGES.complaint}">Complain to 311</a>`} · <a href="${CITY_PAGES.offices}">HPD offices</a></p>${
    v.plan.offered ? `<p class="v-tenant moved">Owner? <button type="button" class="link" data-job="${esc(v.id)}">Copy this job for your contractor</button></p>` : ""}`;
}

// The tenant's message (data-send) or the owner's job for a contractor (data-job), with a link that opens this page on the
// violation: the message by the phone's own Share, else copied. A Share closed with no choice says nothing; where neither
// works, the link stands there to be copied by hand.
async function sendRecord(button) {
  const { send, job } = button.dataset;
  const v = shown.violations.find(({ id }) => id === (send ?? job));
  const url = new URL(`./?${new URLSearchParams({ q: shown.label, plan: v.id })}`, location.href).href;
  const text = (send ? messageToLandlord : jobForContractor)(v, { address: shown.label, today: copy.today(), dicts: copy.dicts });
  if (send && shares()) {
    try {
      return await navigator.share({ text, url });
    } catch (error) {
      if (error.name === "AbortError") return;
    }
  }
  const said = await navigator.clipboard.writeText(`${text}\n${url}`).then(() => [`Copied. Paste it into a message to your ${send ? "landlord" : "contractor"}.`],
    () => ["Copy this link: ", Object.assign(document.createElement("a"), { href: url, textContent: "this record" })]);
  const line = button.parentElement;
  line.querySelector(".v-sent")?.remove();
  line.append(Object.assign(document.createElement("span"), { className: "v-sent" }));
  line.lastChild.append(" · ", ...said);
}

// The list of a building, in the order of listOrder in nyc-copy.js: the violations a visit can be
// planned for first, the rest below. A violation of a known kind of work is said in plain words, with
// the city's text and status under "As the city wrote it"; any other keeps the city's text in sight.
// Under each, its number and dates, what a missed date can cost and what the city's record says of the owner's report.
// today, since: the day it is shown for and the copy's first correct-by date, when the building
// is a recorded one. apartment: the one typed with the address, whose violations stand first.
function showBuilding(b, { today = copy.today(), since = copy.meta.scope_cutoff, apartment = "" } = {}) {
  shown = b;
  const from = shortDate(since, today);
  const apartments = apartmentsOf(b.violations);
  const own = apartments.find(({ key }) => inApartment(apartment)({ apartment: key }));
  const unnamed = unnamedPlace(b.violations, apartment);
  const rows = listOrder(b.violations, apartment).map((v) => {
    const title = violationTitle(v);
    const place = placeLabel(v);
    const words = copy.words(v, b, today);
    const status = [words.means, words.noReport].filter(Boolean).map(linked);
    // Why no visit is planned, unless the lines above say it already.
    const reason = v.plan.offered || words.lines.some((line) => line.text === v.plan.reason) ? null : v.plan.reason;
    const specialist = /needs a different kind of specialist/.test(reason);
    return `
    <li class="violation" data-violation="${esc(v.id)}" data-class="${esc(v.class)}"${v.overdue ? " data-overdue" : ""}>
      <div class="v-head">
        <span class="cls"><b>${esc(v.class)}</b> ${esc(v.classWord)}</span>
        ${title || !place ? "" : `<span class="apt">${esc(place)}</span>`}
        <span class="due${v.reportedInTime ? " label" : ""}">${esc(v.when)}</span>
      </div>
      ${title ? `<p class="v-title">${esc(title)}</p>` : ""}
      <p class="moved"><span class="v-record">${esc(words.record)}</span>${words.penalty ? `<span class="v-dot"> · </span><span class="v-penalty">${linked(words.penalty).replace(/\$.+$/, '<span class="v-sum">$&</span>')}</span>` : ""}</p>
      ${v.movedNote ? `<p class="moved">${esc(v.movedNote)}</p>` : ""}
      ${words.lines.length ? `<div class="v-said bv-city">${words.lines.map((line) => `<p>${linked(line)}</p>`).join("")}</div>` : ""}
      ${title ? `<details class="v-city"><summary>As the city wrote it</summary><p class="v-text">${esc(v.text)}</p><p class="v-status">Status: ${esc(v.status)}</p>
        ${status.map((line) => `<p class="v-status">${line}</p>`).join("")}${words.reading ? `<p class="v-licence">${esc(words.reading)}</p>` : ""}</details>`
      : `<p class="v-text">${esc(v.text)}</p>
      <dl class="v-meta">
        <div><dt>Status, as the city writes it</dt><dd class="status">${[esc(v.status), ...status.map((line) => `<small>${line}</small>`)].join("<br>")}</dd></div>
        <div><dt>Kind of work</dt><dd>${esc(v.work.label)}</dd></div>
      </dl>`}
      ${v.plan.offered || bookedFor(v) ? `<div class="v-action">${planOrBooked(v)}</div>` : ""}
      ${reason ? `<div class="v-action"><p class="reason">${linked({ text: reason, links: { "on the city's page": b.officialUrl } })}${reason === v.work.reason ? ` ${HOW_TO_CONNECT}` : ""}</p>
        ${specialist ? `<p class="next-step">${REPORT_311}</p>` : ""}</div>` : ""}
      ${forTenant(v, specialist || words.lines.some((line) => 311 in line.links))}
    </li>`;
  }).join("");
  $("answer").innerHTML = trustedHtml(`
    <div class="building">
      <h2 data-building="${esc(b.id)}">${esc(b.label)}</h2>
      <p class="official"><a href="about.html#your-home">Is this your home?</a></p>
      <p id="counts-heading" class="official">In this copy: violations with a date to correct from ${esc(from)} on</p>
      <ul class="counts" aria-labelledby="counts-heading">${countsWords(b.counts).map(([n, words]) => `<li><b>${n}</b> ${esc(words)}</li>`).join("")}</ul>
      <p class="official">Older open violations are not here. The city lists every one: <a href="${esc(b.officialUrl)}">Official building page (HPD Online)</a>.</p>
    </div>
    ${b.counts.planable || Example.on ? "" : `<div class="no-visit"><p>${esc(noVisitHere(b.violations.length))}</p>${NEARBY}</div>`}
    ${apartments.length && b.violations.length > 1 ? `<p class="your-apartment"><label>Your apartment <select id="your-apartment"><option value="">All apartments</option>${apartments.map((a) =>
      `<option value="${esc(a.key)}"${a === own ? " selected" : ""}>${esc(a.label)}</option>`).join("")}</select></label></p>` : ""}
    ${unnamed ? `<p id="no-apartment" class="official">No violation in this list names ${esc(unnamed)}. Violations due before ${esc(from)} are only on <a href="${esc(b.officialUrl)}">the city's page</a>.</p>` : ""}
    <ol class="violations">${rows}</ol>
    ${b.violations.length > FIRST_SHOWN ? `<p class="show-all"><button type="button" id="show-all" class="button-link">Show all ${b.violations.length}</button></p>` : ""}`);
  mark(repair.violation?.id);
  if (!b.counts.planable && !Example.on) showNearby({ number: b.address.housenumber, street: normStreet(b.address.streetname), boro: b.address.boroid }, { except: b.id, examples: true });
}

// The way on from an address at which no visit can be planned: a button to the nearest one on its street that has an order for it (nearby in
// nyc-copy.js), and with none there the examples of the day, where the answer has none of its own (examples). It comes into its place in the answer
// once it is found; not once the visitor has gone on.
const NEARBY = '<p class="nearby"></p>';
let nearest = null; // { building, violation }, of the button that is there
async function showNearby(a, { except = null, examples: instead = false } = {}) {
  const place = document.querySelector("#answer .nearby");
  const found = await copy.loadBuildings().then(() => copy.nearby(a, except)).catch(() => null);
  if (!place?.isConnected) return;
  nearest = found;
  if (found) place.innerHTML = trustedHtml(`${NEAREST_ORDER} <button type="button" class="button-link" data-nearest>${esc(found.building.label)}</button>`);
  else if (instead) place.innerHTML = trustedHtml(`Try one of these: ${exampleButtons()}`);
}
async function openNearest() {
  const { building, violation } = nearest;
  await Example.exit();
  Board.searched();
  showBuilding(building);
  $("q").value = building.label;
  keepAddress(building.label);
  mark(violation.id);
  document.querySelector(`[data-violation="${CSS.escape(violation.id)}"]`)?.scrollIntoView({ block: "nearest" });
  document.body.dataset.answered = "found";
  // The button has gone with the answer it stood in: the keyboard goes on from the address; not on a phone (see "submit").
  if (!matchMedia("(pointer: coarse)").matches) $("q").focus({ preventScroll: true });
}

// The violation of the board, or of an example of the day, marked in the list.
function mark(id) {
  for (const row of document.querySelectorAll("#answer [data-violation]")) row.toggleAttribute("data-selected", row.dataset.violation === id);
  fold();
}

// A long list shows its first violations, and the marked one and those with a visit booked wherever they stand, until
// Show all is pressed: the button is gone then. The others stay in the page, out of sight.
function fold() {
  const short = Boolean($("show-all"));
  document.querySelectorAll("#answer [data-violation]").forEach((row, i) => { row.hidden = short && i >= FIRST_SHOWN && !row.hasAttribute("data-selected") && !row.querySelector(".v-booked"); });
}

// The visitor turns the list: a screen reader is not to read all of it out for that.
function turnList(turn) {
  $("answer").setAttribute("aria-live", "off");
  turn();
  fold();
  setTimeout(() => $("answer").setAttribute("aria-live", "polite"), 1000);
}

// Show all, and the keyboard goes on from the first violation that was out of sight.
function showAll(button) {
  const next = document.querySelector("#answer [data-violation][hidden]");
  turnList(() => button.parentElement.remove());
  if (!next) return;
  next.tabIndex = -1;
  next.focus({ preventScroll: true });
}

// Another apartment chosen over the list: its violations first. The choice is kept in the markup, too, as the
// example run puts the list back from it.
function chooseApartment(choice) {
  const rows = new Map([...document.querySelectorAll("#answer [data-violation]")].map((row) => [row.dataset.violation, row]));
  for (const option of choice.options) option.toggleAttribute("selected", option.value === choice.value);
  $("no-apartment")?.remove();
  turnList(() => document.querySelector("#answer .violations").append(...listOrder(shown.violations, choice.value).map((v) => rows.get(v.id))));
}

// On the board, folded under the violation: what a missed date can cost, the card's line in full. The
// board's own script draws the violation; this stands right after it.
function showCost(violation) {
  let cost = $("board-cost");
  if (!cost) {
    cost = Object.assign(document.createElement("details"), { id: "board-cost", className: "bv-city" });
    $("board-violation").after(cost);
  }
  cost.hidden = !violation;
  if (violation) cost.innerHTML = trustedHtml(`<summary>What a missed date can cost</summary><p>${linked(missedDateCost(violation))}</p>`);
}

// The copy, or a file of it, did not come: nothing is known of the address then, and the page says so. Loaded again it reads all
// of it anew, and opens the address it has (keepAddress).
const TRY_AGAIN = '<button type="button" class="link" data-reload>Try again</button>';
const UNREAD = `The city's records did not load: this page could not read its copy of them. ${TRY_AGAIN}`;
const SLOW_COPY_MS = 15_000;

const NOT_FOUND = {
  outside: (r) => `This address is outside New York City (${esc(r.why)}). The copy covers the five boroughs.`,
  none: () => esc(notListed(copy.meta, copy.today())),
  "no-street": () => NO_STREET,
  unparsed: () => `Type a house number and a street, for example 19 E 109th St or 125-34 Sutphin Blvd, Queens.`,
};

// Under an address that is not in the copy: the way on. The button asks the city's address service which building the address
// is (askCity); no address goes there before it is pressed.
const onCitySite = (words) => `<a href="${CITY_SEARCH_URL}">${words}</a>`;
const cityLookUp = (typed) => `<p class="city-lookup" data-typed="${esc(typed)}"><button type="button" class="button-link" data-look-up>${CITY_BUTTON}</button> ${onCitySite("Search HPD Online")}</p>
  <p class="city-note moved">${CITY_NOTE}</p>`;

// What the service said takes the place of the button; a building of the copy is opened in place of the whole answer. Not
// once the visitor has gone on to another address.
async function lookUp(button) {
  const place = button.closest(".city-lookup"), { typed } = place.dataset;
  const said = (kind, text) => {
    place.innerHTML = trustedHtml(`<span data-city-says="${kind}" tabindex="-1">${esc(text).replace("Try again", '<button type="button" class="link" data-look-up>Try again</button>')
      .replace(/search HPD Online|HPD Online(?= lists)/, (words) => onCitySite(words))}</span>`);
    // The button is gone, and the line about it: the keyboard goes on from here.
    document.querySelector("#answer .city-note")?.remove();
    place.firstElementChild.focus({ preventScroll: true });
  };
  said("waiting", "Asking New York City's address service…");
  const answers = await askCity(typed).catch((error) => {
    console.error("New York City's address service did not answer", error);
    return null;
  });
  if (!place.isConnected) return;
  if (!answers) return said("silent", cityWords.silent);
  const found = await copy.atCity(typed, answers).then(async (r) => r && { ...r, building: r.hits.length ? await copy.building(r.hits[0]) : null }).catch((error) => {
    console.error("The copy of the city's records was not read", error);
    return { unread: true };
  });
  if (!place.isConnected) return;
  if (!found) return said("unknown", cityWords.unknown);
  if (found.unread) return void (place.innerHTML = trustedHtml(UNREAD));
  if (!found.building) return said("known", cityWords.known(found.at, shortDate(copy.meta.scope_cutoff, copy.today())));
  const { building, hits } = found, { apartment } = copy.read(typed);
  Board.searched();
  showFound({ building, hits, apartment, note: cityWords.found(typed, building.label.replace(/ \([^)]*\)/, "")) });
  document.body.dataset.answered = "found";
  // The page loaded again opens the building itself, and asks nobody.
  keepAddress(building.label);
  // The button has gone with the answer it stood in: the keyboard goes on from the address; not on a phone (see "submit").
  if (!matchMedia("(pointer: coarse)").matches) $("q").focus({ preventScroll: true });
}

// The buildings found at an address, the first one open. note: under which other address or number it was found.
function showFound({ building, hits, apartment, note }) {
  current = hits.map((hit) => ({ ...hit, apartment }));
  showBuilding(building, { apartment });
  const lines = [note && `<p class="also" data-found-as>${esc(note)}</p>`, hits.length > 1 && `<p class="also">Also matching: ${hits.slice(1).map((h, i) =>
    `<a href="#" data-hit="${i + 1}">${esc(h.label)}</a>`).join(" · ")}</p>`].filter(Boolean);
  if (lines.length) $("answer").insertAdjacentHTML("afterbegin", trustedHtml(lines.join("")));
}

async function answer(text) {
  // A search leaves the example run.
  await Example.exit();
  const t0 = performance.now(), r0 = copy.requests, b0 = copy.bytes;
  $("q").value = text;
  // Asked for while the copy is still being opened, it waits for that.
  const r = await ready.then(() => copy.find(text)).catch((error) => {
    console.error("The copy of the city's records was not read", error);
    return { kind: "unread" };
  });
  if (r.kind === "unread") {
    $("answer").innerHTML = trustedHtml(`<div class="not-found" data-kind="unread"><p data-not-found="unread">${UNREAD}</p><p>${citySearch}</p></div>`);
  } else if (r.kind === "found") {
    showFound(r);
  } else {
    const known = ["none", "no-street"].includes(r.kind); // an address of the city, by its form
    $("answer").innerHTML = trustedHtml(`<div class="not-found" data-kind="${r.kind}"><p data-not-found="${r.kind}">${NOT_FOUND[r.kind](r)}</p>
      ${r.street ? `<p><button type="button" class="chip" data-street="${esc(r.street.address)}">Did you mean ${esc(r.street.name)}?</button></p>` : ""}
      ${r.kind === "none" ? NEARBY : ""}${known ? cityLookUp(text) : ""}<p>Try one of these: ${exampleButtons()}</p>${known ? "" : `<p>${citySearch}</p>`}</div>`);
    if (r.kind === "none") showNearby(r.address);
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
  const b = await copy.building(e).catch(() => null);
  // A new copy may have come online since this page was opened, without this building; or its file did not come.
  if (!b) return answer(e.address);
  showBuilding(b);
  keepAddress(e.address);
  mark(e.violation);
  document.querySelector(`[data-violation="${CSS.escape(e.violation)}"]`)?.scrollIntoView({ block: "nearest" });
  stats(t0, r0, null);
  document.body.dataset.answered = "found";
}

// How long an answer took and what it fetched, kept out of sight for the tests and the curious.
function stats(t0, r0, bytes) {
  Object.assign($("stats").dataset, { ms: String(Math.round(performance.now() - t0)), requests: String(copy.requests - r0),
    ...(bytes == null ? {} : { bytes: String(bytes) }) });
}

// The page's address after a search, so that what was searched for is there again when the page is loaded again or come back
// to. A repair on the board stays in it, too, or the page would come back without it: next to a search about another
// building with that building's own address (of). Not when its visit is booked: the list of its building has the way to
// that board (planOrBooked).
function keepAddress(text) {
  const { violation, building, booking } = repair;
  if (!violation) return setAddress(text);
  if (document.querySelector("#answer [data-building]")?.dataset.building === building.id) return setAddress(building.label, violation.id);
  setAddress(text, ...(booking ? [] : [violation.id, building.label]));
}

function setAddress(q, plan = null, of = null) {
  const url = new URL(location.href);
  for (const [name, value] of Object.entries({ q, plan, of })) {
    if (value === null) url.searchParams.delete(name);
    else url.searchParams.set(name, value);
  }
  history.replaceState(history.state, "", url);
  opened = `${q}|${plan}`;
}

// Show, or the street offered in place of one typed with a slip (streetMeant in nyc-copy.js).
async function search(text) {
  await answer(text);
  keepAddress(text);
  // The answer comes into sight when it stands in the lower half of the screen or out of it; with the way back to
  // the board over it, when a repair is planned.
  const found = $("plan-bar").hidden ? $("answer") : $("plan-bar");
  const { top } = found.getBoundingClientRect();
  if (top < 0 || top > innerHeight / 2) found.scrollIntoView({ block: "start" });
}

// A violation of the building in the list, planned on the board: by its button, or as the page's address names it.
function planRepair(id) {
  select(id);
  putOnBoard(shown, shown.violations.find((v) => v.id === id));
  // The address keeps the building and the violation: the page opens on them again when a
  // provider's sign-in brings the visitor back, or from a link.
  setAddress(shown.label, id);
  // The keyboard goes on from the board, not from the rest of the list.
  $("board-heading").focus({ preventScroll: true });
}

function putOnBoard(building, violation) {
  repair.sources = sources();
  Board.plan(building, violation);
  showCost(violation);
}

// Whether a visit can be planned in this building for a violation, by the city's list of today.
const planable = (building, id) => building?.violations.find((v) => v.id === id && v.plan.offered);

// A violation of the example run's building, planned from today's copy.
async function planLive(id) {
  const { building } = Example.record;
  await Example.exit({ live: true });
  await answer(building.label);
  if (!planable(shown, id)) return;
  KeptBoard.forget();
  planRepair(id);
}

// Plan the repair under an answer of the open chat (Board.offerPlans): as by the button of the violation in its building's list, which is
// opened first when the page has another one, or none. of: the building.
async function planFromChat(id, of) {
  if (shown?.label !== of || !planable(shown, id)) await answer(of);
  if (!planable(shown, id)) return; // the page says what it has of that address
  KeptBoard.forget();
  planRepair(id);
}

// Run it live, on the band of the example run and at the end of the film on the first screen (the event mendby:live): the recorded
// violation on the board, from today's copy and with a limit typed for the visitor, who can change it. Once the city's list has it no more, or
// no visit can be planned for it, an example of the day stands in for it, and the board says so. With no model to run on the
// board has the panel for that, and no limit is typed.
async function runLive() {
  // The first screen folds at once, as on Show (js/face.js): folded once the board is there, it would take the board out of sight.
  const { dataset } = document.documentElement;
  delete dataset.film;
  dataset.q = "1";
  // Without the recording the examples of the day are there all the same.
  const record = await Example.recording().catch(() => null);
  await Example.exit({ live: true });
  // Neither an example run that is still being loaded (#recorded-run) nor, on a page loaded again, the film (#watch) is to open over
  // this one.
  if (location.hash) history.replaceState(history.state, "", location.pathname + location.search);
  const today = record && await ready.then(() => copy.find(record.building.label)).catch(() => null);
  let id = record?.violationId, instead = "";
  if (planable(today?.building, id)) await answer(record.building.label);
  else {
    // The first of them that a visit can be planned for: they begin with the kitchen cabinet, when the copy has one.
    const days = await examplesOfDay.catch(() => []);
    for (let i = 0; i < days.length && !instead; i++) {
      await openExample(i);
      if (planable(shown, days[i].violation)) [id, instead] = [days[i].violation, liveInstead(days[i].kind === "cabinet")];
    }
    // Nothing to put on the board: the page says what it has of the recorded address, or that the copy did not load.
    if (!instead) return answer(record?.building.label ?? "");
  }
  KeptBoard.forget();
  showBuilding(withoutNumbers(shown)); // the example is an order in somebody's home
  planRepair(id);
  // A visit is booked for it in this tab: its board has opened, with nothing to type or to press.
  if (Board.bookings.has(id)) return;
  await Board.goLive({ limit: Access.state === "needed" ? null : LIVE_LIMIT_USD, instead: record ? instead : "" });
}
document.addEventListener("mendby:live", runLive);

// The violation on the board, marked in the list and on the page.
function select(id) {
  mark(id);
  document.body.dataset.plan = id;
}

document.addEventListener("click", (ev) => {
  const el = ev.target;
  // The buttons only: the page's body has data-example while the example run plays, and data-plan
  // once a violation is planned.
  if (el.matches("button[data-example]")) openExample(Number(el.dataset.example));
  if (el.dataset.hit !== undefined) {
    ev.preventDefault();
    const hit = current[Number(el.dataset.hit)];
    // The field and the page's address follow, so that the page loaded again opens this building and not the first one.
    copy.building(hit).then((b) => { showBuilding(b, { apartment: hit.apartment }); $("q").value = hit.label; }, () => answer(hit.label)).then(() => keepAddress(hit.label));
  }
  if (el.matches("[data-reload]")) {
    // The address typed since, if it is another one: the page's own may name a violation, too, whose board comes back with it.
    const { value } = $("q");
    if (value && value !== new URL(location.href).searchParams.get("q")) keepAddress(value);
    location.reload();
  }
  if (el.matches("button[data-street]")) {
    // The button goes with the answer it stands in, and the keyboard goes on from the address; not on a phone (see "submit").
    if (!matchMedia("(pointer: coarse)").matches) $("q").focus({ preventScroll: true });
    search(el.dataset.street);
  }
  if (el.matches("button[data-look-up]")) lookUp(el);
  if (el.matches("button[data-nearest]")) openNearest();
  if (el.id === "show-all") showAll(el);
  if (el.matches("button[data-send], button[data-job]")) sendRecord(el);
  if (el.matches("button[data-plan]")) {
    // In the example run the list is the recorded building's: a violation planned there is
    // planned live, from today's copy.
    if (Example.on) return planLive(el.dataset.plan);
    KeptBoard.forget();
    planRepair(el.dataset.plan);
  }
  if (el.matches("button[data-chat-plan]")) planFromChat(el.dataset.chatPlan, el.dataset.of);
  if (el.matches("[data-example-live]")) runLive();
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
let copyComes = true; // it is on its way
$("search").addEventListener("submit", (ev) => {
  if (copyComes) return; // js/first.js makes it the page's address, which is opened below
  ev.preventDefault();
  // On a phone the keyboard goes away: it would cover the answer.
  if (matchMedia("(pointer: coarse)").matches) $("q").blur();
  search($("q").value);
});
$("answer").addEventListener("change", (ev) => { if (ev.target.id === "your-apartment") chooseApartment(ev.target); });
$("license-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const r = await copy.license($("license-number").value, $("license-day").value || copy.today());
  $("license").textContent = r.text;
});

const slow = setTimeout(() => { $("source").innerHTML = trustedHtml(`Loading the copy… It takes longer than usual. ${TRY_AGAIN}`); }, SLOW_COPY_MS);
try {
  await ready;
} catch (error) {
  $("source").innerHTML = trustedHtml(UNREAD);
  throw error;
} finally {
  clearTimeout(slow);
  copyComes = false;
}
const source = copy.source();
if ($("copy-lead")) $("copy-lead").textContent = copyLead(copy.meta, copy.today());
$("source").textContent = source.line;
if (source.stale) { $("stale").hidden = false; $("stale").textContent = source.warning; }
examplesOfDay.then((found) => {
  examples = found;
  $("examples").innerHTML = trustedHtml(exampleButtons());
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
  const [q, plan, of] = ["q", "plan", "of"].map((name) => p.get(name));
  if (!q || `${q}|${plan}` === opened || Example.on) return;
  opened = `${q}|${plan}`;
  // The example run, opened meanwhile, waits for the list, too (Board.liveBusy).
  await Board.trackLive(answer(q));
  // What the tab has kept stays kept: the page loaded again brings it back.
  if (document.body.dataset.answered === "unread") return;
  // The repair of another building than the one searched for (keepAddress): its board comes back next to the list.
  let building = plan && of ? await Board.trackLive(copy.find(of).then((r) => r.building, () => null)) : shown;
  const kept = plan && KeptBoard.read(building?.label ?? of ?? q, plan);
  // The board of the example comes back as it was, with no number of an apartment (runLive).
  if (building && kept?.violation?.apartment === NUMBER_HIDDEN) {
    building = withoutNumbers(building);
    if (!of) showBuilding(building);
  }
  const violation = building?.violations.find((v) => v.id === plan);
  const button = [...document.querySelectorAll("button[data-plan]")].find((b) => b.dataset.plan === plan);
  if (button) planRepair(plan);
  else if (of && violation?.plan.offered) {
    putOnBoard(building, violation);
    document.body.dataset.plan = plan;
  }
  // A violation with no visit to plan, by the link of its record: marked, and in sight.
  else if (plan && !kept) {
    mark(plan);
    document.querySelector("#answer [data-selected]")?.scrollIntoView({ block: "center" });
  }
  if (!kept) return;
  Board.trackLive(Board.putBack(kept, { building, violation, sources: sources() }).then(() => {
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
  select(violation);
  document.body.dataset.answered = "found";
});
document.addEventListener("example-end", () => {
  if (!beforeExample) return;
  ({ shown, current } = beforeExample);
  showCost(repair.violation);
  $("answer").innerHTML = trustedHtml(beforeExample.html);
  // The city was being asked when the example run began: its answer has not been waited for.
  const waiting = document.querySelector('[data-city-says="waiting"]')?.closest(".city-lookup");
  if (waiting) waiting.outerHTML = trustedHtml(cityLookUp(waiting.dataset.typed));
  $("q").value = beforeExample.q;
  for (const key of ["answered", "plan"]) {
    if (beforeExample[key] === undefined) delete document.body.dataset[key];
    else document.body.dataset[key] = beforeExample[key];
  }
  beforeExample = null;
});
if (location.hash === "#recorded-run") Example.start();

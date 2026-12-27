// The page of a visitor's own price list (price-list.html): up to eight lines in their own words, one real city order, and what
// the contractor template's assistant makes of the two, in one call of the model that the visitor has connected on the main
// page, or of the site's trial model. Nothing is signed, and no contractor's site is asked. What is typed is written on the page
// as text only, never as HTML.
//
// price-list.html#order=<the city's order, percent-encoded> opens the page with that order: the board's own (repair.order), which
// has neither an address nor an apartment in it.
import { isOrder } from "./offer-line.js";
import { MAX_COVERS, MAX_LINES, MAX_NAME, partyOf, readRows } from "./price-list-party.js";
import { DECLINED, noAnswer, READING, readWords, runsOn, SETTINGS, UNCLEAR, WAIT_S, WHERE } from "./price-list-words.js";
import { keepRefusals, SITE_NOTICE_MODEL } from "./provider-refusal.js";
import { SITE_MODEL, SITE_NAME } from "./site-config.js";

const HOME = new URL("../", import.meta.url).href;
const CONNECT = "./#assistant"; // the main page's part with AI model settings
const EXAMPLE = [
  { name: "Kitchens and baths", covers: "cabinets, counters, shelves, and the tiles around a tub or a sink", usd: "180" },
  { name: "Doors and windows", covers: "doors, their hinges and locks, window sashes and guards", usd: "140" },
  { name: "Walls and ceilings", covers: "plaster, drywall and paint", usd: "220" },
];
// Real orders of the city, as the board gives them to a contractor (orderOf in repair.js): of violations 19546666, 19505539,
// 19441818, 19468064 and 19514567.
export const ORDERS = [
  "SECURE THE LOOSE UPPER CABINET AT EAST WALL IN THE KITCHEN",
  "REPAIR THE BROKEN OR DEFECTIVE PLASTERED SURFACES AND PAINT IN A UNIFORM COLOR AT CEILING IN THE BATHROOM",
  "REFIT ENTRANCE DOOR IN THE BATHROOM",
  "REPAIR, REPLACE OR PROVIDE AN APPROVED AND OPERATIONAL SMOKE DETECTING DEVICE, INSTALLED IN ACCORDANCE WITH DEPARTMENT OF BUILDINGS RULES AND REGULATIONS MISSING IN THE ENTIRE APARTMENT",
  "REPAIR THE ROOF SO THAT IT WILL NOT LEAK OVER CEILING IN THE KITCHEN",
];
// The lines typed stay in this tab: the way to connect a provider goes over the main page and back.
const KEPT = "mendby.price-list";

const $ = (id) => document.getElementById(id);
const node = (tag, props = {}, ...children) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
};
const refusals = keepRefusals(window);
let running = false;
let runs = { state: "needed", reason: "", limit: null, provider: "" };

// ---- the lines ----

const rows = () => [...$("pl-lines").children];
const field = (row, name) => row.querySelector(`[name="${name}"]`);
const typed = () => rows().map((row) => ({ name: field(row, "name").value, covers: field(row, "covers").value, usd: field(row, "usd").value, notNumber: field(row, "usd").validity.badInput }));

function addLine({ name = "", covers = "", usd = "" } = {}) {
  const part = (label, input) => node("label", {}, node("span", { textContent: label }), input);
  const row = node("li", {},
    part("Name", node("input", { name: "name", type: "text", maxLength: MAX_NAME, value: name })),
    part("What it covers", node("textarea", { name: "covers", rows: 2, maxLength: MAX_COVERS, value: covers })),
    part("Price, USD", node("input", { name: "usd", type: "number", min: "1", max: "999999", step: "any", inputMode: "decimal", value: usd })),
    node("button", { type: "button", className: "link", textContent: "Remove" }));
  row.querySelector("button").addEventListener("click", () => {
    const next = row.nextElementSibling ?? row.previousElementSibling;
    row.remove();
    changed();
    (next ? field(next, "name") : $("pl-add")).focus();
  });
  $("pl-lines").append(row);
  return row;
}
// Each field is named by its line, too, for those who hear the page.
function number() {
  rows().forEach((row, i) => {
    for (const el of row.querySelectorAll("input, textarea")) el.setAttribute("aria-label", `${el.parentElement.firstChild.textContent}, line ${i + 1}`);
    row.querySelector("button").setAttribute("aria-label", `Remove line ${i + 1}`);
  });
  $("pl-add").disabled = rows().length >= MAX_LINES;
}
// Another list or another order: the answer on the page is not of it.
function changed() {
  number();
  say("");
  try { sessionStorage.setItem(KEPT, JSON.stringify(typed())); } catch { /* the lines are only not kept */ }
}
function keptLines() {
  try {
    const kept = JSON.parse(sessionStorage.getItem(KEPT)).filter(Boolean);
    return kept.length ? kept.slice(0, MAX_LINES) : EXAMPLE;
  } catch {
    return EXAMPLE;
  }
}

// ---- the order ----

const givenOrder = () => new URLSearchParams(location.hash.slice(1)).get("order");
const chosenOrder = () => $("pl-form").elements.order.value;
function drawOrders() {
  const given = givenOrder();
  const own = given !== null && isOrder(given) && !ORDERS.includes(given) ? [given] : [];
  const first = ORDERS.includes(given) ? given : own[0] ?? ORDERS[0];
  $("pl-order-list").replaceChildren(...[...own, ...ORDERS].map((order) => node("label", {},
    node("input", { type: "radio", name: "order", value: order, checked: order === first }),
    node("span", {}, `“${order}”`, ...(order === own[0] ? [node("small", { textContent: " the order this page was opened with" })] : [])))));
  $("pl-order-note").textContent = given !== null && !isOrder(given) ? "This page's address has an order that cannot be read: it is left out." : "";
}

// ---- the assistant ----

// words: AI model settings on the main page is a link in them. tone: "yes", "no", "wait" or "refusal".
function linked(words) {
  const [before, after] = words.split(SETTINGS);
  return after === undefined ? [words] : [before, node("a", { href: CONNECT, textContent: SETTINGS }), after];
}
function say(words, tone = "") {
  $("pl-answer").replaceChildren(...linked(words));
  $("pl-answer").dataset.tone = tone;
  if (words) $("pl-answer").scrollIntoView({ block: "nearest" });
  for (const el of document.querySelectorAll("#pl-lines [data-read]")) delete el.dataset.read;
  for (const el of document.querySelectorAll("#pl-lines [aria-invalid]")) el.removeAttribute("aria-invalid");
}

// What the assistant can run on now: the visitor's setup, saved on the main page, or the trial model, as that page picks it.
async function connection() {
  const [{ fetchManifest }, { selectTopRouter }, { getSelectedByokProfile, loadTabByokSetup }, { InUseLine }, { API_KEY_PROVIDERS }, { KeyAddress }] = await Promise.all(
    ["remote.js", "engine.js", "byok.js", "in-use-line.js", "ui.js"].map((file) => import(`../runtime/${file}`)).concat(import("./key-address.js")));
  KeyAddress.forget();
  const setup = loadTabByokSetup(getSelectedByokProfile());
  const { manifest } = await fetchManifest(HOME);
  const router = selectTopRouter(manifest, setup.router, setup.key, setup.model);
  const now = { router, key: setup.key, model: setup.model, state: "needed", provider: "", reason: "", limit: null };
  if (router.mock || (setup.key && setup.key !== "demo")) return { ...now, state: "own", provider: InUseLine.providerLabel(router.baseUrl, API_KEY_PROVIDERS) };
  if (!router.publisherFunded) return now;
  const { state, limit = null } = SITE_MODEL ? await fetch(SITE_MODEL.status, { cache: "no-store" }).then((r) => r.json()).catch(() => ({})) : {};
  return state === "used-up" || state === "off" ? { ...now, reason: state, limit } : { ...now, state: "trial" };
}
function showRuns(now) {
  runs = now;
  document.body.dataset.key = now.state;
  const more = { trial: "Use your own AI provider", needed: "Connect your AI provider on the main page" }[now.state];
  $("pl-runs").replaceChildren(runsOn(now, { site: SITE_NAME, label: SITE_MODEL?.label }), ...(more ? [" ", node("a", { href: CONNECT, textContent: more })] : []));
  $("pl-where").textContent = now.state === "trial" ? WHERE.trial(SITE_NAME) : WHERE.own;
}

// The list as typed, or null when something in it is to be put right first: that is said, and the first such field has the focus.
function listTyped() {
  const { lines, problems } = readRows(typed());
  if (!problems.length) return { lines, ...partyOf(lines) };
  say(problems.map(({ words }) => words).join(" "), "refusal");
  const wrong = problems.map((p) => rows()[p.row] && field(rows()[p.row], p.field)).filter(Boolean);
  for (const el of wrong) el.setAttribute("aria-invalid", "true");
  (wrong[0] ?? $("pl-add")).focus();
  return null;
}

async function read() {
  if (running) return;
  const list = listTyped();
  if (!list) return;
  running = true;
  hold(true);
  say(READING, "wait");
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), WAIT_S * 1000);
  let now = null;
  try {
    // A provider connected in another tab since this page was opened counts too.
    now = await connection();
    showRuns(now);
    if (now.state === "needed") return say(`${runsOn(now, { site: SITE_NAME })} Connect your AI provider in ${SETTINGS}, then press the button again.`, "refusal");
    const [{ LlmClient }, { callFor, choiceIn }] = await Promise.all([import("../runtime/llm.js"), import("./price-list-read.js")]);
    const { baseUrl, mock, publisherFunded } = now.router;
    const client = new LlmClient({ baseUrl, apiKey: now.key, mock, publisherFunded });
    const result = await client.chat({ ...callFor(list.party, chosenOrder(), now.model), signal: deadline.signal });
    const choice = choiceIn(result, list.party);
    if (choice.trade) {
      const line = list.lines[list.codes.indexOf(choice.trade)];
      say(readWords(line), "yes");
      rows()[line.row].dataset.read = "";
    } else if (choice.declined) say(DECLINED, "no");
    else refuse({ result }, now);
  } catch (error) {
    if (now) refuse({ error, late: deadline.signal.aborted }, now);
    else {
      say("The assistant could not load. Reload the page.", "refusal");
      console.error("The assistant could not load", error);
    }
  } finally {
    clearTimeout(timer);
    running = false;
    hold(false);
  }
}
function refuse({ result = null, error = null, late = false }, { state, key, model }) {
  // The trial model's notice comes as an answer; any other answer without a choice is the assistant's own.
  if (result && result.model !== SITE_NOTICE_MODEL) return say(UNCLEAR, "refusal");
  const { words, needed } = noAnswer({ result, error, late, refusals, trial: state === "trial", key, model });
  if (needed) showRuns({ ...runs, state: "needed", ...needed });
  say(words, "refusal");
}
// While the model reads, the list and the order stay as they were sent; the focus is kept on the button.
function hold(on) {
  if (on && document.activeElement?.closest("#pl-list, #pl-orders")) $("pl-read").focus();
  for (const id of ["pl-list", "pl-orders"]) $(id).disabled = on;
  $("pl-read").setAttribute("aria-disabled", String(on));
}

// ---- the party file ----

function save() {
  const list = listTyped();
  if (!list) return;
  const url = URL.createObjectURL(new Blob([`${JSON.stringify(list.party, null, 2)}\n`], { type: "application/json" }));
  node("a", { href: url, download: "party.json" }).click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

for (const line of keptLines()) addLine(line);
number();
drawOrders();
$("pl-form").addEventListener("input", changed);
$("pl-form").addEventListener("submit", (ev) => { ev.preventDefault(); read(); });
$("pl-add").addEventListener("click", () => { field(addLine(), "name").focus(); changed(); });
$("pl-save").addEventListener("click", save);
addEventListener("hashchange", () => { drawOrders(); say(""); });
const look = () => connection().then((now) => { if (!running) showRuns(now); });
document.addEventListener("visibilitychange", () => { if (!document.hidden && runs.state !== "own" && !running) look().catch(() => {}); });
await look().catch((error) => {
  $("pl-runs").textContent = "The assistant could not load. Reload the page.";
  console.error("The assistant could not load", error);
});
document.body.dataset.ready = "";

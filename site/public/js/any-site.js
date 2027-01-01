// The page that asks any contractor's site for a price (any-site.html): one city order, the address of a site that the visitor
// types, the text it would get, and after Allow what its assistant answers. The price is read by code and marked as not checked; it
// goes to no board, no receipt and no storage of this browser.
//
// any-site.html#order=<the city's order>&borough=<BROOKLYN>&by=<2026-12-31>, each percent-encoded, opens the page with the order of the
// board (repair.js). An address of a site is never taken from the link: a link must not send the visitor's browser to a site.
import { askSite, fence, offerIn, readAddress } from "./any-site-ask.js";
import { checkSite } from "./any-site-check.js";
import * as words from "./any-site-words.js";
import { ORDERS } from "./city-orders.js";
import { isOrder } from "./offer-line.js";
import { NOT_REACHED, noAnswer, SETTINGS } from "./price-list-words.js";
import { keepRefusals } from "./provider-refusal.js";
import { CHECKER, OUTSIDE_MODEL, OUTSIDE_SAMPLE, PARTNERS, SITE_MODEL, SITE_NAME } from "./site-config.js";
import { day } from "./when.js";

const HOME = new URL("../", import.meta.url).href;
const CONNECT = "./#assistant"; // the main page's part with AI model settings
const BOROUGHS = ["BROOKLYN", "QUEENS", "MANHATTAN", "BRONX", "STATEN ISLAND"];
const DAYS = 30;
const BOARD = PARTNERS.map(({ page }) => new URL(page).host);

const $ = (id) => document.getElementById(id);
const node = (tag, props = {}, ...children) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
};
const refusals = keepRefusals(window);
fence(window, HOME, OUTSIDE_MODEL?.status);
const today = new Date().toISOString().slice(0, 10);
let running = false;
let asking = null; // what Allow would send: { site, job, setup }, or { site, check: true }: the address of the site, to the checker
const against = new Map(); // the checker's last verdict on each site, by its origin, where that is a no

// ---- the order ----

function givenJob() {
  const given = new URLSearchParams(location.hash.slice(1));
  const [order, borough, by] = ["order", "borough", "by"].map((name) => given.get(name));
  if (order === null && borough === null && by === null) return null;
  const real = /^\d{4}-\d\d-\d\d$/.test(by) && !Number.isNaN(Date.parse(by)) && new Date(by).toISOString().slice(0, 10) === by;
  return isOrder(order) && BOROUGHS.includes(borough) && real ? { order, borough, by } : { wrong: true };
}
let place = null;
function drawOrders() {
  const given = givenJob();
  const own = given && !given.wrong ? given : null;
  place = own ?? { borough: BOROUGHS[0], by: new Date(Date.now() + DAYS * 86_400_000).toISOString().slice(0, 10) };
  $("as-order-list").replaceChildren(...(own ? [own.order] : ORDERS).map((order, i) => node("label", {},
    node("input", { type: "radio", name: "order", value: order, checked: i === 0 }), node("span", {}, `“${order}”`))));
  $("as-place").textContent = words.orderFor(place.borough, day(place.by, { today }));
  $("as-order-note").textContent = given?.wrong ? "This page's address has an order that cannot be read: it is left out." : "";
}
const job = () => ({ borough: place.borough, by: place.by, order: $("as-form").elements.order.value });
// The text of step 1 on the board (requests in repair.js; a test compares the two).
const requestOf = ({ borough, by, order }) => `Sealed offer in ${borough}, correct by ${by}, for this city order: ${order}`;

// ---- what the page says ----

// The words AI model settings on the main page are a link there.
function linked(text) {
  const [before, after] = text.split(SETTINGS);
  return after === undefined ? [text] : [before, node("a", { href: CONNECT, textContent: SETTINGS }), after];
}
// tone: "wait", "refusal" or "answer".
function say(tone, ...parts) {
  $("as-answer").replaceChildren(...parts);
  $("as-answer").dataset.tone = parts.length ? tone : "";
  if (parts.length) $("as-answer").scrollIntoView({ block: "nearest" });
}
const refuse = (text) => say("refusal", node("p", {}, ...linked(text)));

function showOffer(host, offer) {
  say("answer",
    node("p", { className: "as-from" }, node("b", { textContent: host }), " ", node("span", { className: "as-mark", textContent: words.NOT_CHECKED(SITE_NAME) })),
    node("p", { className: "as-price", textContent: words.priceLine(offer, today) }),
    node("p", { textContent: words.licenceLine(offer.licence) }),
    node("p", { className: "as-under", textContent: words.UNDER(SITE_NAME) }));
}
function showWords(host, text) {
  const other = words.otherWords(host, text);
  say("answer", node("p", { textContent: other.words }), ...(other.said ? [node("blockquote", { textContent: other.said })] : []), node("p", { className: "as-under", textContent: words.UNDER(SITE_NAME) }));
}
// The checker's words as text; the way to its full report is made here, and not by its answer.
function showVerdict({ host, origin, path }, { title, said, bad, words: none }) {
  const quote = said ? [node("blockquote", { textContent: said })] : [];
  if (none) return say("refusal", node("p", { textContent: none }), ...quote);
  if (bad) against.set(origin, title);
  else against.delete(origin);
  const report = node("a", { href: `${CHECKER.page}?inspect=${encodeURIComponent(origin + path)}`, target: "_blank", rel: "noopener", textContent: words.FULL_REPORT(CHECKER.name) });
  say(bad ? "refusal" : "answer",
    node("p", { className: "as-from" }, node("b", { textContent: host }), " ", node("span", { className: "as-mark", textContent: words.CHECKED_BY(CHECKER.name, SITE_NAME) })),
    node("p", { className: "as-price", textContent: words.verdictLine(CHECKER.name, title) }),
    ...quote,
    node("p", { className: "as-under" }, words.NO_PROMISE(CHECKER.name, host), " ", report));
}

// ---- the model ----

// What another site's assistant would run on now: the visitor's setup, saved on the main page, or the trial model for other sites. { setup,
// own } or { words }: why there is none.
async function connection() {
  const [{ fetchManifest }, { selectTopRouter }, { getSelectedByokProfile, loadTabByokSetup }, { KeyAddress }] = await Promise.all(
    ["remote.js", "engine.js", "byok.js"].map((file) => import(`../runtime/${file}`)).concat(import("./key-address.js")));
  KeyAddress.forget();
  const { key, router: saved, model } = loadTabByokSetup(getSelectedByokProfile());
  const router = SITE_MODEL && `${saved}/`.startsWith(new URL("./", SITE_MODEL.status).href) ? "" : saved;
  const { manifest } = await fetchManifest(`${HOME}outside`);
  const chosen = selectTopRouter(manifest, router, key, model);
  if (chosen.mock || (key && key !== "demo")) return { own: true, setup: { key, router, model } };
  if (!chosen.publisherFunded) return { words: words.OUTSIDE_NOTICES.off(SITE_NAME) };
  // A state that cannot be read does not close the way: the call itself says it.
  const { state, limit = null } = await fetch(OUTSIDE_MODEL.status, { cache: "no-store" }).then((r) => r.json()).catch(() => ({}));
  if (state === "used-up" || state === "off") return { words: words.trialNotice({ code: state, limit }, limits) };
  return { own: false, setup: { key: "", router: "", model: "" } };
}
const limits = { site: SITE_NAME, day: OUTSIDE_MODEL?.day, minute: OUTSIDE_MODEL?.minute };

// ---- the two presses ----

// The address in the field, once it is one to ask; else the page says what is wrong with it.
function typedSite() {
  close();
  const site = readAddress($("as-url").value, { own: location.origin, board: BOARD });
  if (!site.words) return site;
  refuse(site.words);
  $("as-url").setAttribute("aria-invalid", "true");
  $("as-url").focus();
  return null;
}
// The card: to whom, what goes, and what becomes of it, with Allow and Cancel. Over that, when the site itself is to be asked, a verdict against
// it that the checker has given, at whatever address of it: its words, as text.
function card(what, to, text, gets) {
  asking = what;
  const verdict = what.check ? undefined : against.get(what.site.origin);
  $("as-warned").hidden = verdict === undefined;
  $("as-warned").textContent = verdict === undefined ? "" : words.warnedLine(CHECKER.name, verdict);
  $("as-to").textContent = to;
  $("as-text").textContent = text;
  $("as-gets").textContent = gets;
  $("as-consent").hidden = false;
  $("as-to").focus(); // and not Allow: a second Enter must not press it
  $("as-consent").scrollIntoView({ block: "nearest" });
}
// Check this site first: nothing goes to the checker or to the site. It needs no model.
function proposeCheck() {
  if (running) return;
  const site = typedSite();
  if (site) card({ site, check: true }, words.sendAddress(CHECKER.name), site.origin + site.path, words.getsAddress(CHECKER.name, site.host, SITE_NAME));
}
// Ask this site: nothing goes to it. What it would get is shown, with Allow and Cancel.
async function propose() {
  if (running) return;
  const site = typedSite();
  if (!site) return;
  hold(true);
  try {
    const now = await connection();
    if (now.words) return refuse(now.words);
    card({ site, job: job(), ...now }, words.sendTo(site.host), requestOf(job()), words.gets(now.own ? words.YOUR_PROVIDER : words.trialModel(SITE_NAME)));
  } catch (error) {
    refuse("The assistant could not load. Reload the page.");
    console.error("The assistant could not load", error);
  } finally {
    hold(false);
  }
}
function close() {
  asking = null;
  $("as-consent").hidden = true;
  $("as-url").removeAttribute("aria-invalid");
  say("");
}

async function allow() {
  if (running || !asking) return;
  const { site, check, job: asked, own, setup } = asking;
  close();
  hold(true);
  $(check ? "as-check" : "as-ask").focus();
  say("wait", node("p", { textContent: check ? words.checking(CHECKER.name, site.host) : words.reading(site.host) }));
  try {
    if (check) return showVerdict(site, await checkSite(site));
    const result = await askSite({ site, home: HOME, request: requestOf(asked), setup, now: () => say("wait", node("p", { textContent: words.answering(site.host) })) });
    if (result.words) return refuse(result.words);
    if (result.notice) return refuse(words.trialNotice(result.notice, limits));
    if (result.error) return refuse(noAnswer({ error: result.error, refusals, trial: !own, key: setup.key, model: setup.model }).words);
    const offer = await offerIn(result.text, asked);
    if (offer) showOffer(site.host, offer);
    else showWords(site.host, result.text);
  } catch (error) {
    refuse(check ? words.notOpened(CHECKER.name, site.host) : NOT_REACHED);
    console.error("The site could not be asked", error);
  } finally {
    hold(false);
  }
}
// While a site is asked, the address and the order stay as they were sent.
function hold(on) {
  running = on;
  for (const id of ["as-orders", "as-site"]) $(id).disabled = on;
  for (const id of ["as-check", "as-ask"]) $(id).setAttribute("aria-disabled", String(on));
}

drawOrders();
$("as-form").addEventListener("input", close);
$("as-form").addEventListener("submit", (ev) => { ev.preventDefault(); propose(); });
$("as-sample").addEventListener("click", () => {
  if (running) return;
  $("as-url").value = OUTSIDE_SAMPLE;
  close();
  $("as-ask").focus();
});
$("as-check").addEventListener("click", proposeCheck);
$("as-bad").addEventListener("click", () => {
  if (running) return;
  $("as-url").value = CHECKER.bad;
  proposeCheck();
});
$("as-allow").addEventListener("click", allow);
$("as-cancel").addEventListener("click", () => { const press = asking?.check ? "as-check" : "as-ask"; close(); $(press).focus(); });
addEventListener("hashchange", () => { drawOrders(); close(); });
document.body.dataset.ready = "";

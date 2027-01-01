// The page's own few moves (index.html, face.css, desk.css): the buttons of the model's settings at the top, the fold of the first
// screen, the city's order as a sheet on the desk, and the journal, which is folded on a phone. The search and the lists are
// main.js's, the board is board.js's, the example run is guide.js's.
import { Board } from "./board.js";
import { shortAddress } from "./board-words.js";
import { Example } from "./example.js";
import { placeLabel, shortDate } from "./nyc-copy.js";
import { priceLists, repair } from "./page.js";

const root = document.documentElement;
const $ = (selector, from = document) => from.querySelector(selector);

// An address on its way folds the first screen to its form at once, before main.js hears of it (capture): what is found then
// stands where it stays. An address of the page itself is js/first.js's.
const fold = () => { root.dataset.q = "1"; };
document.addEventListener("submit", (ev) => { if (ev.target.id === "search") fold(); }, true);
document.addEventListener("click", (ev) => { if (ev.target.closest?.("button[data-example]")) fold(); }, true);

document.addEventListener("click", (ev) => {
  const link = ev.target.closest?.('a[href="#settings-panel"]'); // in the board's line on a provider that has refused (Board.showLine)
  if (link || ev.target.closest?.("#top-settings, #run-settings")) {
    if (link) ev.preventDefault(); // the page's address stays the repair's
    const panel = $("#settings-panel");
    panel.open = true;
    panel.scrollIntoView({ block: "nearest" });
    ($("#ns-key") ?? panel.querySelector("summary")).focus({ preventScroll: true });
  }
});

// ---- the open chat ----
// With the chat open and no repair planned the page gives it a wide place (body[data-chat] in face.css). Opened or closed by its own line,
// that line stays where it was under the pointer, and the page moves around it.
const chat = $("#chat-panel");
const chatIsOpen = () => { document.body.toggleAttribute("data-chat", chat.open); };
chat.addEventListener("toggle", chatIsOpen);
$("summary", chat).addEventListener("click", (ev) => {
  ev.preventDefault();
  const line = ev.currentTarget;
  const { top } = line.getBoundingClientRect();
  chat.open = !chat.open;
  chatIsOpen();
  scrollBy({ top: line.getBoundingClientRect().top - top, behavior: "instant" });
});

// ---- the city's order on the desk ----
// Its class, what the contractors are asked to price (the city's own words, repair.order), its deadline, address and number. Drawn when
// the board has drawn the violation.
const part = (tag, className, ...parts) => {
  const el = Object.assign(document.createElement(tag), { className });
  el.append(...parts);
  return el;
};
let on = "";
function drawNotice() {
  const { violation: v, building } = repair;
  if (!v || on === `${building.id} ${v.id}`) return;
  on = `${building.id} ${v.id}`;
  const order = repair.order ?? v.text;
  const place = placeLabel(v);
  const words = part("p", "n-order", order);
  // A long order is set smaller, so that the sheet leaves the limit in sight.
  if (order.length > 80) words.dataset.long = order.length > 150 ? "2" : "1";
  const letter = part("span", "n-class", v.class);
  letter.dataset.is = v.class;
  $("#notice").replaceChildren(part("p", "n-head", letter, " ", part("b", "", v.classWord)), words,
    part("p", "n-foot", part("b", "", `Correct by ${shortDate(v.correctBy, "")}`), " ", part("span", "", shortAddress(building)), " ", ...(place ? [part("span", "", place), " "] : []),
      part("span", "", `NYC HPD violation ${v.id}`)));
}
new MutationObserver(drawNotice).observe($("#board-violation"), { childList: true });

// ---- the price lists before their sites are asked ----
// Nothing is read from a contractor's site before the visitor's Allow. Until then the sheets of the samples have the lines that these
// lists had on the day of the recording; the site's own list takes their place as soon as it is asked (Board.readList), and so it
// does under an answer that the tab has kept.
Example.recording().then(({ priceLists: recorded = {} }) => {
  for (const [id, list] of Object.entries(recorded)) if (!priceLists.has(id)) priceLists.set(id, list);
  Board.render();
}, () => {});
document.addEventListener("board-drawn", () => {
  for (const p of repair.partners) {
    const answered = repair.offers.has(p.id) || repair.rejected.has(p.id);
    if (answered && p.role === "contractor" && !Board.example?.on && !Board.listsRead.has(p.id)) Board.readList(p);
    // Nobody has asked this site yet: the desk says so in the place of "Waiting" (desk.css).
    const row = $(`#board [data-party="${p.id}"]`);
    row?.toggleAttribute("data-untouched", !answered && !repair.asked.has(p.id) && !Board.questions.has(p.id) && !Board.notes.get(p.id) && $(".party-status", row).textContent === "Waiting");
  }
  // Nothing fits, and the board has a button that changes that: the first of them is the one to press, and no step is (desk.css).
  const ways = [...document.querySelectorAll('#board-result[data-state="no"] .choice:is([data-choice="limit"], [data-choice="late"], [data-job])')].filter((el) => el.getClientRects().length);
  ways.forEach((el, i) => el.toggleAttribute("data-first", !i));
  $("#board").toggleAttribute("data-way", ways.length > 0);
});

// ---- the journal ----
const phone = matchMedia("(max-width: 1023px)");
const foldJournal = () => { $("#journal").open = !phone.matches; };
phone.addEventListener("change", foldJournal);
foldJournal();

// What the board says of where the visit stands, wherever it stands now: in the scene (#now), or with no scene in the board's own lines
// (#board-result), and after that in the folds under it: about the booking, after the visit, the receipt and why this visit. A script of
// every page of the cases: window.boardSays() is all of it in one text; boardSays({ shown: true }) only what is in sight, without what is
// folded. And boardReads(): the folds under the sheets, "How the three sites read it": one line for a site, and the lines around them.
export const boardSays = () => {
  if (self !== top) return;
  const plain = (text) => text.replaceAll("\u00a0", " ").replace(/\s+/g, " ").trim();
  // A text as it is read: a line of its own is apart from the one before it.
  const text = (at) => [...at.childNodes].map((n) => (n.nodeType === Node.TEXT_NODE ? n.data : n.nodeType !== Node.ELEMENT_NODE ? "" : /^(?:P|DIV|LI|UL|OL|DL|DT|DD|SUMMARY|DETAILS|H\d)$/.test(n.tagName) ? ` ${text(n)} ` : text(n))).join("");
  const words = (el) => plain(text(el));
  window.boardSays = ({ shown = false } = {}) => {
    const now = document.querySelector("#now");
    const result = document.querySelector("#board-result");
    // The seconds of a step that runs are not of its words.
    const title = now?.querySelector(".now-title").cloneNode(true);
    title?.querySelector(".now-time")?.remove();
    const scene = now && !now.hidden ? [title, now.querySelector(".now-line"), ...now.querySelectorAll(".now-note > *, .now-act > .choice")].map(words) : [];
    return [...scene, result ? (shown ? plain(result.innerText) : words(result)) : "", ...(shown ? [] : [...document.querySelectorAll("#folds > details:not([hidden]) > div")].map(words))].filter(Boolean).join(" ");
  };
  window.boardReads = () => {
    const fold = document.querySelector("#how-read");
    if (!fold || fold.hidden) return { title: "", order: "", sites: [], count: "", systems: null };
    const said = (selector) => { const el = fold.querySelector(selector); return el && !el.hidden ? words(el) : ""; };
    const systems = fold.querySelector("#systems");
    return { title: words(fold.querySelector("summary")), order: said("#one-order"), count: said("#read-count"), sites: [...fold.querySelectorAll("#read-sites li")].map(words),
      systems: systems.hidden ? null : { title: words(systems.querySelector("summary")), open: systems.open, inside: [...systems.querySelectorAll("p")].map((p) => p.textContent) } };
  };
};

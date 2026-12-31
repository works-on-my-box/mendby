// A press on the board, from the pointer going down to the click that ends it. A partner's answer
// that is drawn in between moves the pressed button from under the pointer, and the browser then
// sends no click to it. So while a press lasts, nothing on the board is drawn, moved or taken away:
// what there is to draw waits, each part of the board once, and is drawn right after the click.
// A press that ends with no click ends the wait too: the pointer has left the board, the browser
// took the press over (a scroll, a drag, a menu) or the window lost the focus. Only the drawing
// waits: what the site's code knows does not. A key, and a click with no pointer such as a screen
// reader's, hold nothing.
const BOARD = "#board, #assistant-consents";
const onBoard = (el) => Boolean(el?.closest?.(BOARD));
// On a touch screen the click comes a moment after the finger is up.
const CLICK_WAIT_MS = 500;
// The longest any press holds the board, should the browser never say how it ended.
const LONGEST_MS = 10_000;
// A press again, and not one of something else: so soon after the first, and so near to it.
const AGAIN_MS = 1000;
const AGAIN_PX = 24;
const BOOK = '#board [data-step="3"]';

export const Press = {
  pointer: null,          // the id of the pointer that is down on the board; null: no press
  lifted: false,          // it is up again, and its click has not come yet
  waiting: new Map(),     // what to draw after the press, by the part of the board: the last one of each
  spot: null,             // where the button stood that the pointer has pressed last (Board.clearBook); null for a key
  at: null,               // and where on it, { x, y } in the window: the card of a step that the page presses by itself stands clear of it (board.js)

  // Whether this has to wait: during a press, draw is kept for its end.
  holds(part, draw) {
    if (this.pointer === null) return false;
    this.waiting.set(part, draw);
    return true;
  },

  // Draws now, or at the end of the press.
  after(part, draw) {
    if (!this.holds(part, draw)) draw();
  },

  // Resolves when there is no press, or no longer one.
  over() {
    return new Promise((done) => this.after(done, done));
  },

  start(ev) {
    // A form field takes the focus with the mousedown, and the slider is dragged: neither needs a click.
    if (!ev.isPrimary || ev.button !== 0 || !onBoard(ev.target) || ev.target.closest("input")) return;
    this.pointer = ev.pointerId;
    this.lifted = false;
    this.endIn(LONGEST_MS);
  },

  endIn(ms) {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.end(), ms);
  },

  end() {
    clearTimeout(this.timer);
    this.pointer = null;
    const waiting = [...this.waiting.values()];
    this.waiting.clear();
    for (const draw of waiting) draw();
  },

  watch(page) {
    const its = (ev) => this.pointer !== null && ev.pointerId === this.pointer;
    page.addEventListener("pointerdown", (ev) => this.start(ev), true);
    page.addEventListener("pointerup", (ev) => {
      if (!its(ev)) return;
      this.lifted = true;
      this.endIn(CLICK_WAIT_MS);
    }, true);
    // A finger that is lifted leaves the page as well, before its click.
    page.addEventListener("pointerout", (ev) => { if (its(ev) && !this.lifted && !onBoard(ev.relatedTarget)) this.end(); }, true);
    // The browser's own click, once every listener of the page has had it.
    page.addEventListener("click", (ev) => { if (ev.isTrusted) this.end(); });
    for (const over of ["pointercancel", "dragstart", "contextmenu", "blur"]) page.addEventListener(over, () => this.end());
    // A button that has done its work may be gone, and in its place stands a link to another site, or Book this visit, whose press is a yes by
    // itself (Board.allowBooking): a press too many on that spot opens nothing and decides nothing. Nor does one of a key, which has no spot but the
    // focus, that has gone on to that button: also of a key that is held down.
    let last = null; // { at, x, y, button, key }
    page.addEventListener("click", (ev) => {
      if (!ev.isTrusted) return;
      const key = !ev.detail;
      const button = ev.target.closest?.("button");
      const other = button !== last?.button && ev.target.closest?.(key ? BOOK : `a[target=_blank], ${BOOK}`);
      if (last && (ev.timeStamp - last.at >= AGAIN_MS || key !== last.key || Math.hypot(ev.clientX - last.x, ev.clientY - last.y) >= AGAIN_PX)) last = null; // a press of something else
      if (last && other) {
        ev.preventDefault();
        if (!button) return;
        ev.stopImmediatePropagation();
        last.at = ev.timeStamp;
        this.end();
      } else if (button && onBoard(ev.target)) {
        last = { at: ev.timeStamp, x: ev.clientX, y: ev.clientY, button, key };
        this.spot = key ? null : button.getBoundingClientRect();
        this.at = key ? null : { x: ev.clientX, y: ev.clientY };
      }
    }, true);
  },
};

if (typeof window !== "undefined" && window.addEventListener) Press.watch(window);

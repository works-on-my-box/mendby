// The way back out of a window of this site, once the page that opened it has been sent its answer. That page closes the window then, by itself. But a
// phone puts a page that is out of sight to sleep after a minute or so: the answer waits there until somebody looks at it again, and the window
// stays, with nothing on it to go on by. So when it is still there a moment later, it has a button that closes it, and the browser goes back.
const CLOSES_MS = 1500;
const STAYED_MS = 300;

// after: the element that the button comes under. from: the origin of the site that asked.
export function wayBack(after, from) {
  setTimeout(() => {
    const button = Object.assign(document.createElement("button"), { type: "button", className: "way-back", textContent: `Back to ${new URL(from).host}` });
    button.addEventListener("click", () => {
      window.close();
      // A browser lets no script close a tab that none has opened.
      setTimeout(() => button.replaceWith(Object.assign(document.createElement("p"), { className: "way-back", textContent: "You can close this tab." })), STAYED_MS);
    });
    after.after(button);
    button.focus();
  }, CLOSES_MS);
}

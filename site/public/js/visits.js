// Tells the site's own server (functions/api/visits.js) that the main page was opened, Plan the repair was
// pressed, a visit was booked, or the receipt check was opened: one word, which adds one to a number of
// the day. site/build.mjs puts this script on the two pages only in a build that has the function. A
// browser that a program drives is not counted.
const tell = (what) => {
  if (navigator.webdriver) return;
  fetch(new URL(`../api/visits?what=${what}`, import.meta.url), { method: "POST", keepalive: true }).catch(() => {});
};

tell(location.pathname.includes("/verify/") ? "checked" : "opened");

// A press by the visitor: the page also presses the button itself, after the example run (main.js).
document.addEventListener("click", (ev) => {
  if (ev.isTrusted && ev.target.closest?.("button[data-plan]")) tell("planned");
});

// The board tells of a booking and of one that is off the board again (noteBooking in board.js), and
// writes the reference to its data-booked right after. The tab keeps the last one counted: a page loaded
// again has the same booking back. The example run books nothing.
const COUNTED = "mendby.counted";
document.addEventListener("visit-booked", () => setTimeout(() => {
  const { booked } = document.querySelector("#board").dataset;
  if (!booked || sessionStorage.getItem(COUNTED) === booked) return;
  sessionStorage.setItem(COUNTED, booked);
  tell("booked");
}));

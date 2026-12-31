// Runs before the styles, not as a module: a page opened with an address (?q=), or on the recording (#watch, #recorded-run), never draws
// the first screen's picture (face.css). With no address the first screen is there again once the recording is left (js/guide.js).
// And with scripts nobody needs the page told in one text at its top (#in-short).
document.documentElement.dataset.js = "1";
if (new URLSearchParams(location.search).get("q") || ["#watch", "#recorded-run"].includes(location.hash)) document.documentElement.dataset.q = "1";

// On a slow network the first screen is there long before the page's modules. A press of its main button, or of the recording that plays by
// itself, is kept for js/guide.js, which starts it once the page is ready, and the button says so meanwhile (html[data-waits], face.css); of
// two presses the last one counts. When one of the modules does not come there is nothing to wait for: the button then loads the page again.
document.addEventListener("click", ({ target }) => {
  const { dataset } = document.documentElement;
  const watch = target.closest("#watch-recording");
  if (!watch && !target.closest("#run-order, #run-again")) return;
  if (dataset.waits !== "lost") dataset.waits = watch ? "watch" : "run";
  else {
    if (watch) history.replaceState(null, "", "#watch"); // which the page then opens on
    location.reload();
  }
}, true);
// So with an address typed there and Show, until main.js takes it: it becomes the page's own, which main.js opens once the city's copy is
// there; a repair that the page's address names stays in it with its building (of), as in keepAddress.
document.addEventListener("submit", (ev) => {
  if (ev.target.id !== "search" || ev.defaultPrevented) return;
  ev.preventDefault();
  const { dataset } = document.documentElement;
  const field = document.getElementById("q");
  if (!field.value.trim()) return field.focus();
  const url = new URL(location.href);
  const { searchParams: names } = url;
  if (names.has("plan") && !names.has("of")) names.set("of", names.get("q"));
  names.set("q", field.value);
  url.hash = "";
  if (dataset.waits === "lost") return location.assign(url);
  history.replaceState(history.state, "", url);
  delete dataset.waits;
  dataset.q = "1";
  if (matchMedia("(pointer: coarse)").matches) field.blur(); // the keyboard would cover the answer
});
addEventListener("error", ({ target }) => {
  const [, name] = (target.localName === "script" && /\/(site|main|js\/guide)\.js$/.exec(target.src)) || [];
  if (!name) return;
  const { dataset } = document.documentElement;
  dataset.waits = "lost";
  if (name === "main") delete dataset.q; // nobody opens the page's address: the first screen is there, with that button
}, true);

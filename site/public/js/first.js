// Runs before the styles, not as a module: a page opened with an address (?q=), or on the recording (#watch, #recorded-run), never draws
// the first screen's picture (face.css). With no address the first screen is there again once the recording is left (js/guide.js).
if (new URLSearchParams(location.search).get("q") || ["#watch", "#recorded-run"].includes(location.hash)) document.documentElement.dataset.q = "1";

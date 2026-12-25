// The about page (about.html): this site's address, for those who call it, and the date of the
// city's data copy. A script file of its own, not inline: the page's Content-Security-Policy runs
// scripts from this site's files only (_headers).
import { copy, ready } from "./js/page.js";

for (const el of document.querySelectorAll(".this-site")) el.textContent = location.origin;

await ready;
const s = copy.source();
document.getElementById("copy-date").textContent = `The city's data on this site is a copy of NYC Open Data made on ${s.copiedAt} New York time. The city last updated the dataset on ${s.portalUpdated}.`;

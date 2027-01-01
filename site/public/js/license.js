// The page that checks a contractor license (license.html): the number, in the copy of the city register, on the day that is asked about.
// One file of the copy is read, by the number's last digit; no AI model and no contractor's site is asked.
import { NycCopy } from "./nyc-copy.js";
import { copyAddress, fetchJson } from "./open-violations.js";
import { COPY_BASE } from "./site-config.js";

const copy = new NycCopy({ copyBase: copyAddress(new URL("../", import.meta.url), COPY_BASE, location), fetchJson });
const $ = (id) => document.getElementById(id);

$("license-form").addEventListener("submit", async (ev) => {
  ev.preventDefault();
  const r = await copy.license($("license-number").value, $("license-day").value || copy.today())
    .catch(() => ({ text: "The copy of the city register did not load. Press Check again." }));
  $("license").textContent = r.text;
});
$("license-day").value = copy.today();
document.body.dataset.ready = "";

// The receipt check page (verify/index.html). A script file of its own, not inline: the page's
// Content-Security-Policy runs scripts from this site's files only (_headers).
//
// The receipt check of the Accord kit (check.js, copied here by site/build.mjs), said in a
// visitor's words (words.js). The signatures on the receipt are checked with the keys that the
// partner sites publish now, which this page reads from each of them; the kit's sample receipt,
// known by its hash, with the example keys that come with it. The check's own lines (the whole
// hash, the version of the check, the offer and the time as the receipt writes them), the
// receipt itself and the form to check another one are under Details.
import { checkReceipt, readSample } from "./check.js";
import { PARTNERS } from "../js/site-config.js";
import { checkWords } from "./words.js";

const $ = (id) => document.getElementById(id);
const PRIVATE = /is private and not on the receipt/;
const KEYS_MS = 10_000;

// The public keys of the partner sites, each from the file its own site publishes. Where a site
// is comes from this site's own list, never from the receipt. The files are read when the check
// first asks for a party's keys, all at once, and again for the next check: null for a party
// this site does not know, and a refusal when the file could not be read.
function partnerKeys() {
  let files = null;
  const read = async ({ page }) => {
    const response = await fetch(new URL(".well-known/accord-party.json", page), { cache: "no-store", signal: AbortSignal.timeout?.(KEYS_MS) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const { keys } = await response.json();
    return Array.isArray(keys) ? keys : [];
  };
  return async (id) => {
    files ??= new Map(PARTNERS.map((p) => {
      const file = read(p);
      file.catch(() => {}); // said when the check asks for this party
      return [p.id, file];
    }));
    return files.get(id) ?? null;
  };
}

const item = (text) => Object.assign(document.createElement("li"), { textContent: text });
function show({ verdict, tone, lines }, tech) {
  $("verdict").textContent = verdict;
  $("verdict").className = tone;
  $("lines").replaceChildren(...lines.map(item));
  $("tech").replaceChildren(...tech.map(item));
}

let runs = 0;
// linkHash: the hash that came in one link with the receipt. Anybody can write such a link, so the
// page says that the receipt checks out only for a hash the visitor gives: the one the
// contractor's window showed. The verdict of the check before goes first, and of two checks at
// once only the later one says its own: a verdict is always of the receipt in the form.
async function run(linkHash = null) {
  const mine = ++runs;
  const fromLink = linkHash !== null;
  const text = $("text").value;
  const hash = linkHash ?? $("hash").value;
  show({ verdict: "", tone: "", lines: [] }, []);
  let words;
  let tech = [];
  try {
    const result = await checkReceipt(text, hash, undefined, { fromLink, keysFor: partnerKeys(), sample: await readSample() });
    words = checkWords(result, text, { fromLink });
    tech = result.lines.filter((line) => !PRIVATE.test(line));
  } catch (error) {
    words = { verdict: "The receipt does not check out.", tone: "no", lines: [`The check stopped: ${error.message}`] };
  }
  if (mine === runs) show(words, tech);
}
$("file").addEventListener("change", async () => {
  const file = $("file").files[0];
  if (file) { $("text").value = await file.text(); await run(); }
});
$("sample").addEventListener("click", async () => {
  const [text, hash] = await Promise.all(["sample-receipt.json", "sample-receipt.sha256"].map(async (file) => (await fetch(file)).text()));
  $("text").value = text;
  $("hash").value = hash.trim();
  await run();
});
$("check").addEventListener("click", () => run());
// A receipt or a hash changed by hand is not the one the verdict is of: the verdict goes, also that
// of a check which has not ended yet.
for (const id of ["text", "hash"]) {
  $(id).addEventListener("input", () => {
    runs += 1;
    show({ verdict: "", tone: "", lines: [] }, []);
  });
}
// Another link opened in this tab changes the address's fragment only, and the browser does not
// load the page again: it starts again here, with that receipt.
window.addEventListener("hashchange", () => location.reload());
// A receipt handed over in the address: #receipt=<the receipt, base64url>&hash=<its hash>. The
// fragment stays in this browser: it is not sent with the page's request. The hash of the link
// is not put in the field for the one the visitor was shown. With no receipt in the address,
// the form is open.
const given = new URLSearchParams(location.hash.slice(1));
if (given.get("receipt")) {
  try {
    const bytes = Uint8Array.from(atob(given.get("receipt").replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    $("text").value = new TextDecoder().decode(bytes);
  } catch {
    $("text").value = "";
  }
  await run(given.get("hash"));
} else {
  $("details").open = true;
}

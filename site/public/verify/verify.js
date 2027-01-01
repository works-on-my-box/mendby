// The receipt check page (verify/index.html). A script file of its own, not inline: the page's
// Content-Security-Policy runs scripts from this site's files only (_headers).
//
// The receipt check of the Accord kit (check.js, copied here by site/build.mjs), said in a
// visitor's words (words.js). The signatures on the receipt, and the one on the booking that may come
// with it, are checked with the keys that the partner sites publish now, which this page reads from
// each of them; the kit's sample receipt, known by its hash, with the example keys that come with it. The place
// of the violation and the licenses, which nobody signs, are looked up again in this site's copies (records.js).
// Under Details, folded unless the page is opened with no receipt: in full what fits, the check's own lines (the
// whole hash, the version of the check, the offer and the time as the receipt writes them), the receipt itself and
// the form to check another one, which with no receipt is the first thing on the page, with the button of the sample; and
// last how the check works. What speaks against a receipt is never only there (linesOf in words.js).
import { checkReceipt, readSample } from "./check.js";
import { wholeBuilding } from "../js/nyc-copy.js";
import { bookedStatement } from "../js/offer-line.js";
import { partyFile } from "../js/party-file.js";
import { PARTNERS } from "../js/site-config.js";
import { lookUp } from "./records.js";
import { checkWords } from "./words.js";

const $ = (id) => document.getElementById(id);
const PRIVATE = /is private and not on the receipt/;

// The public keys of the partner sites, each from the file its own site publishes (js/party-file.js), and what a contractor's
// site calls the lines of its price list there. Where a site is comes from this site's own list, never from the receipt. The
// files are read when the check first asks for a party's keys, all at once, and again for the next check. keysFor: null for a
// party this site does not know, and a refusal when the file could not be read; namesOf: no names then, and where the check
// asked no site.
function partnerFiles() {
  let files = null;
  return {
    async keysFor(id) {
      files ??= new Map(PARTNERS.map((p) => {
        const file = partyFile(p.page);
        file.catch(() => {}); // said when the check asks for this party
        return [p.id, file];
      }));
      return (await files.get(id))?.keys ?? null;
    },
    namesOf: async (id) => (await files?.get(id)?.catch(() => null))?.tradeNames ?? {},
  };
}

const item = (text) => Object.assign(document.createElement("li"), { textContent: text });
// Under the verdict the word that begins one of the four lines of every receipt, or the city's order among them, stands out.
function labelled(text) {
  const [label] = /^(?:(?:For|Visit|Contractor|Signed|Second visit|The receipt says):(?= )|The city's order(?=, by ))/.exec(text) ?? [];
  if (!label) return item(text);
  const li = item("");
  li.append(Object.assign(document.createElement("b"), { textContent: label }), text.slice(label.length));
  return li;
}
const NOTHING = { verdict: "", tone: "", lines: [], more: [] };
function show({ verdict, tone, lines, more }, tech) {
  $("verdict").textContent = verdict;
  $("verdict").className = tone;
  $("lines").replaceChildren(...lines.map(labelled));
  $("more").replaceChildren(...more.map(item));
  $("tech").replaceChildren(...tech.map(item));
  $("in-full").hidden = !more.length;
  $("as-checked").hidden = !tech.length;
}

let runs = 0;
// linkHash: the hash that came in one link with the receipt. Anybody can write such a link, so the
// page says that the receipt checks out only for a hash the visitor gives, the one the contractor's
// window showed, or with a booking that the contractor's site signed: the hash is in it. The verdict of
// the check before goes first, and of two checks at once only the later one says its own: a verdict is
// always of the receipt and the booking in the form.
async function run(linkHash = null) {
  const mine = ++runs;
  const fromLink = linkHash !== null;
  const text = $("text").value;
  const hash = linkHash ?? $("hash").value;
  const booked = $("booking").value.trim();
  show(NOTHING, []);
  let words;
  let tech = [];
  try {
    const files = partnerFiles();
    const [result, records] = await Promise.all([checkReceipt(text, hash, undefined, { fromLink, keysFor: files.keysFor, sample: await readSample(),
      booking: booked ? { text: booked, bookedStatement, wholeBuilding } : null }), lookUp(text)]);
    words = checkWords(result, text, { fromLink, records, tradeNames: result.sha256 ? await files.namesOf(JSON.parse(text).decision?.party) : {} });
    tech = result.lines.filter((line) => !PRIVATE.test(line));
  } catch (error) {
    words = { ...NOTHING, verdict: "The receipt does not check out.", tone: "no", lines: [`The check stopped: ${error.message}`] };
  }
  if (mine !== runs) return;
  show(words, tech);
  $("verdict").scrollIntoView({ block: "nearest" }); // Check stands at the end of Details, far below it
  lastHash = linkHash;
  $("price").textContent = isDearer() ? "Put the price back and check again" : "Change the price by $1 and check again";
  $("try").hidden = words.tone === "no" && !isDearer();
}

// What somebody who edits a receipt could do, at the press of a button: another price, on the offer and
// on the visit alike, so that the visit still follows from the offer. The hash and the booking stay as
// they are. The same button puts the receipt back.
let lastHash = null; // the link's hash of the last check
let dearer = null; // { text, from }: the receipt with the other price and the one it was made from
const isDearer = () => dearer !== null && $("text").value === dearer.text;
$("price").addEventListener("click", async () => {
  if (isDearer()) $("text").value = dearer.from;
  else {
    const from = $("text").value;
    const receipt = JSON.parse(from);
    const { decision, parties } = receipt;
    decision.usd += 1;
    parties.find((p) => p.id === decision.party).terms.find((t) => t.id === decision.offer).usd = decision.usd;
    $("text").value = JSON.stringify(receipt);
    dearer = { text: $("text").value, from }; // the text as the field gives it back
  }
  await run(lastHash);
});
// A file goes into its field. A booking says nothing without its receipt: it waits for one.
for (const [input, field] of [["file", "text"], ["booking-file", "booking"]]) {
  $(input).addEventListener("change", async () => {
    const file = $(input).files[0];
    if (!file) return;
    $(field).value = await file.text();
    if (field === "text" || $("text").value) await run();
  });
}
$("sample").addEventListener("click", async () => {
  const [text, hash] = await Promise.all(["sample-receipt.json", "sample-receipt.sha256"].map(async (file) => (await fetch(file)).text()));
  $("text").value = text;
  $("hash").value = hash.trim();
  $("booking").value = "";
  await run();
});
$("check").addEventListener("click", () => run());
// A receipt, a hash or a booking changed by hand is not the one the verdict is of: the verdict goes,
// also that of a check which has not ended yet.
for (const id of ["text", "hash", "booking"]) {
  $(id).addEventListener("input", () => {
    runs += 1;
    show(NOTHING, []);
    $("try").hidden = true;
  });
}
// Another link opened in this tab changes the address's fragment only, and the browser does not
// load the page again: it starts again here, with that receipt.
window.addEventListener("hashchange", () => location.reload());
// A receipt handed over in the address: #receipt=<the receipt, base64url>&hash=<its hash>, and, once
// the visit is booked, &booking=<the booking as its file has it, base64url>. The fragment stays in this
// browser: it is not sent with the page's request. The hash of the link is not put in the field for the
// one the visitor was shown. With no receipt in the address, the form is open.
const given = new URLSearchParams(location.hash.slice(1));
const decoded = (value) => new TextDecoder().decode(Uint8Array.from(atob(value.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0)));
// What cannot be read goes into its field as it came: the check says that it is no receipt and no booking.
for (const [name, field] of [["receipt", "text"], ["booking", "booking"]]) {
  const value = given.get(name) ?? "";
  try {
    $(field).value = decoded(value);
  } catch {
    $(field).value = value;
  }
}
if (given.get("receipt")) await run(given.get("hash"));
else {
  $("details").open = true;
  $("form-title").textContent = "Load your receipt, or try the sample";
}

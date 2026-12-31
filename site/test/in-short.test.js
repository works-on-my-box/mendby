// The page for a reader without its scripts: one text at the top of the first page (site/lib/in-short.mjs) and the description in its head.
// What it tells of the example is held here against the recorded run, by the page's own code.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { day, timeRange } from "../../parties/lib/when.js";
import { buildSite } from "../build.mjs";

const OUT = fileURLToPath(new URL("../../dist/test-site-in-short/", import.meta.url));
let index, said, record, orderOf, readOfferLine;
before(async () => {
  await buildSite({ out: OUT, siteModel: "https://mendby.example/api/model" });
  index = await readFile(`${OUT}public/index.html`, "utf8");
  record = JSON.parse(await readFile(new URL("../../data/example-run.json", import.meta.url), "utf8"));
  ({ orderOf } = await import(pathToFileURL(`${OUT}public/js/repair.js`).href));
  ({ readOfferLine } = await import(pathToFileURL(`${OUT}public/js/offer-line.js`).href));
  said = /<section id="in-short"[^]*?<\/section>/.exec(index)[0].replace(/<[^>]+>/g, "").replaceAll("&amp;", "&").replaceAll("&quot;", '"').replace(/\s+/g, " ").trim();
});

test("it is the first thing in the page's body, in one piece: what this is, whom it is for, what comes out of it, an example with its result, and what is real", () => {
  assert.match(index, /<body>\s*<!--[^]*?-->\s*<section id="in-short" class="wrap" aria-labelledby="in-short-heading">/);
  const parts = ["Mendby in short", "What it is. Mendby is a free website for the owners and the tenants of rental homes in New York City.", "What you get. Type an address: the building's open violations, each with the days left to correct it.",
    "An example, recorded on ", "What is real, and what is made up. Real: the city's orders, their dates and the city's register of contractor licenses, copied from NYC Open Data;",
    "Made up: the three sample contractors with their prices and licenses, and the sample tenant. So nobody comes after a booking here. No contractor pays Mendby.", "The page under this text needs JavaScript: without it the words of all its states stand there at once."];
  const at = parts.map((part) => said.indexOf(part));
  assert.ok(at.every((place, i) => place > (at[i - 1] ?? -1)), parts.filter((_, i) => at[i] <= (at[i - 1] ?? -1)).join(" | "));
  assert.ok(said.split(" ").length < 380, `${said.split(" ").length} words`);
  assert.doesNotMatch(said, /undefined|NaN|null|\[object|%[A-Z_]+%/);
});

test("the example is the recorded run, to the booking: the order, who read it as what and for how much, the tenant's note, the limit and the visit", async () => {
  const violation = record.building.violations.find((v) => v.id === record.violationId);
  assert.ok(said.includes(`An example, recorded on ${day(record.asOf, { year: true })} on ${record.model.label}. At 705 Gerard Ave, Bronx, the city ordered: “${orderOf(violation, record.building.label)}”, to be corrected by ${day(violation.correctBy, { year: true })}.`), said);
  const answers = record.steps.find((s) => s.step === 1).answers;
  let booked;
  for (const { partner, returned } of answers) {
    const { name, tradeNames } = JSON.parse(await readFile(new URL(`../../parties/sites/${partner}/party.json`, import.meta.url), "utf8"));
    const [{ line, declined }] = returned;
    const shown = name.replace(/^Sample /, "");
    if (declined) assert.ok(said.includes(`${shown} declined: no such line on its price list.`), shown);
    else {
      const { offer } = await readOfferLine(line);
      assert.ok(said.includes(`${shown}' assistant read it as “${tradeNames[offer.trade]}” on its price list: $${offer.usd}.`), shown);
      if (partner === record.window.partner) booked = offer;
    }
  }
  const [, window] = /window (\S+), receipt hash/.exec(record.steps.find((s) => s.step === 3).answers[0].text);
  const spare = Math.round((Date.parse(violation.correctBy) - Date.parse(window.slice(0, 10))) / 86_400_000);
  if (record.door) assert.ok(said.includes(`The note on the tenant's page: “${record.door.note}”`));
  const when = timeRange(window, booked.hours, { year: true });
  assert.ok(said.includes(`The result, within an owner's limit of $${record.ownerLimitUsd}: a visit booked with ${record.window.contractor}, ${when.replace(/\s+/g, " ")}, $${booked.usd}, ${spare} days before the city's deadline.`), said);
  assert.ok(record.window.when.startsWith(when), "as the contractor's window had it");
});

test("where the scripts run it is not shown: the first of them says so before the page is drawn", async () => {
  const [first, face] = await Promise.all(["js/first.js", "face.css"].map((file) => readFile(new URL(`../public/${file}`, import.meta.url), "utf8")));
  assert.match(first, /^document\.documentElement\.dataset\.js = "1";$/m);
  assert.match(face, /^html\[data-js\] #in-short \{ display: none; \}$/m);
  assert.ok(index.indexOf('<script src="js/first.js"></script>') < index.indexOf('href="face.css"'), "and it runs before the styles");
});

test("the description in the page's head: what it is in a line that a list of links shows whole", () => {
  const [, words] = /<meta name="description" content="([^"]+)">/.exec(index);
  assert.equal(words, "Type a New York City rental address: the repairs the city has ordered, their deadlines, and a repair visit that owner, contractor and tenant agree to. Free.");
  assert.ok(words.length <= 160, String(words.length));
});

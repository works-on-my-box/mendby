// The picture on the first screen (site/lib/film.mjs): the recorded run's order and the contractors' sites, before any of them has seen
// that order, checked here against the record; and another recording gives another picture and no gap in it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { filmOf, stageHtml } from "../lib/film.mjs";
import { buildSite, LOCAL_PARTNERS } from "../build.mjs";
import { allSamples } from "../public/js/samples.js";

const json = (file) => JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), "utf8"));
const record = json("data/example-run.json");
const party = (id) => json(`parties/sites/${id}/party.json`);
const partners = Object.entries(LOCAL_PARTNERS).map(([id, origin]) => ({ ...party(id), page: `${origin}/` })).sort((a, b) => (a.id < b.id ? -1 : 1));
const film = filmOf(record, partners);
// The words of a piece of the page, as they are read.
const words = (html) => html.replace(/<svg[\s\S]*?<\/svg>/g, "").replace(/<[^>]+>/g, " ").replaceAll("&nbsp;", " ").replaceAll("&amp;", "&").replaceAll("&#39;", "'").replace(/\s+/g, " ").trim();

const OUT = fileURLToPath(new URL("../../dist/test-site-film/", import.meta.url));
let built;
before(async () => {
  await buildSite({ out: OUT });
  const load = (file) => import(pathToFileURL(path.join(OUT, "public/js", file)).href);
  built = { ...await load("repair.js"), ...await load("board-words.js") };
});

test("the picture ends with the sides and says nothing of itself: that its order is a real one of the city says the line over the button", () => {
  const page = readFileSync(path.join(OUT, "public/index.html"), "utf8");
  assert.ok(page.indexOf('<p class="hero-lead when-open">See how it works, on a real order from the city:</p>') < page.indexOf('id="run-order"'));
  assert.match(stageHtml(film, "Mendby"), /<\/ol>\s*<\/div>\s*<\/section>$/);
});

test("the order, the class, the dates and how long the price lists are, by the record", () => {
  const violation = record.building.violations.find((v) => v.id === record.violationId);
  assert.equal(film.order, built.orderOf(violation, record.building.label));
  assert.deepEqual([film.violation, film.class, film.issued, film.correctBy], [violation.id, violation.class, violation.issued, violation.correctBy]);
  assert.equal(film.address, built.shortAddress(record.building));
  assert.deepEqual(film.lists.map((l) => [l.name, l.lines]), ["larkspur", "tamarack", "thriftwell"].map((id) => [built.shownName(party(id).name), party(id).trades.length]));
});

test("a sheet has the site's name, its address and how many lines its price list has: no line of it, no sum, no answer", () => {
  const html = stageHtml(film, "Mendby");
  assert.doesNotMatch(html, /picked|wm-pick|s-lines|data-read|<button|<a /);
  const text = words(html);
  assert.deepEqual(text.match(/\d+ lines? on its price list/g), film.lists.map((l) => `${l.lines} lines on its price list`));
  assert.doesNotMatch(text, /\$|Declined|booked|Recorded|Plain word matching|AI assistant/i);
  assert.equal(text.match(/not asked yet/g).length, 4, "the three sites and the tenant's page");
  assert.match(text, /The tenant's door not asked yet/);
  assert.match(text, /Issued Dec 22 · correct by Jan 26, 2027 · 705 Gerard Ave, Bronx/);
  assert.ok(!html.includes(record.building.violations.find((v) => v.id === record.violationId).apartment), "the apartment is not named");
  assert.doesNotMatch(html, /undefined|NaN|null|\[object/);
});

test("while every side is made up, one line over the sheets says so, and no name has a tag of its own", () => {
  const html = stageHtml(film, "Mendby");
  assert.deepEqual(html.match(/<p class="samples"[^]*?<\/p>/g), [`<p class="samples" title="Sample sites in Mendby's partner sandbox, not real companies and not a real household">Sample contractors and tenant</p>`]);
  assert.ok(html.indexOf('class="samples"') < html.indexOf('<ol class="sheets">') && html.indexOf('class="samples"') > html.indexOf("</article>"), "over the sheets, and not over the city's order");
  assert.doesNotMatch(html, /class="tag"/);
  assert.equal(html.match(/class="sheet"/g).length, 3);
});

test("with one side that is no sample there is no such line, and each sample is called one by name", () => {
  const parts = (change) => {
    const html = stageHtml(filmOf(record, partners.map((p) => ({ ...p, ...change(p) }))), "Mendby");
    assert.doesNotMatch(html, /class="samples"|Sample contractors and tenant/);
    const sheets = [...html.matchAll(/<li class="sheet" data-sheet="([a-z]+)"[^]*?<\/li>/g)].map(([li, id]) => [id, /<span class="tag">([^<]+)<\/span>/.exec(li)?.[1] ?? ""]);
    return [Object.fromEntries(sheets), /<span class="tag">([^<]+)<\/span>/.exec(/<div class="door">[^]*?<\/div>/.exec(html)[0])?.[1] ?? ""];
  };
  const all = { larkspur: "sample", tamarack: "sample", thriftwell: "sample" };
  // A real company whose booking here is a demo; one whose booking is real; and a tenant's page that is no sample.
  assert.deepEqual(parts((p) => p.id === "thriftwell" && { name: "Thriftwell Repairs", sample: undefined, demoBooking: true }), [{ ...all, thriftwell: "real company, demo booking" }, "sample"]);
  assert.deepEqual(parts((p) => p.id === "larkspur" && { name: "Larkspur Repairs", sample: undefined }), [{ ...all, larkspur: "" }, "sample"]);
  assert.deepEqual(parts((p) => p.role === "tenant" && { name: "Door times", sample: undefined }), [all, ""]);
});

test("who counts as made up for that line: the mark of the party's file and its name both, and no demo booking", () => {
  const as = (change) => allSamples(partners.map((p) => (p.id === "tamarack" ? { ...p, ...change } : p)));
  assert.equal(as({}), true);
  for (const change of [{ sample: undefined }, { name: "Tamarack Repairs" }, { name: "Samples and Sons" }, { demoBooking: true }]) assert.equal(as(change), false, JSON.stringify(change));
});

test("nothing in it is what the board or its tests look for on the page", () => {
  assert.doesNotMatch(stageHtml(film), / id="|data-(?:party|step|plan|violation|class|next|count|booked|example|turn)\b/);
});

test("another recording: another order, a violation of the whole building, two contractors, one line on a list", () => {
  const run = structuredClone(record);
  const order = "REPLACE THE BROKEN FLOOR TILES IN THE HALL";
  Object.assign(run.building.violations.find((v) => v.id === run.violationId), { class: "C", classWord: "immediately hazardous" });
  run.priceLists = { larkspur: run.priceLists.larkspur, tamarack: { tradeNames: { flooring: "Floors" }, tradeNotes: {} } };
  run.steps = [{ step: 1, requests: [], answers: [{ partner: "larkspur", text: "", returned: [{ line: "", signed: { statement: JSON.stringify({ about: { order } }), sig: "" } }] }] },
    { step: 3, requests: [], answers: [{ partner: "larkspur", text: "" }] }];
  run.window.partner = "larkspur";
  const f = filmOf(run, partners);
  const html = stageHtml(f, "Mendby");
  const text = words(html);
  assert.match(text, new RegExp(`Immediately hazardous NYC HPD violation \\d+ ${order}`));
  assert.match(text, /Tamarack Repairs \S+ 1 line on its price list/);
  assert.match(text, /The tenant's door not needed/);
  assert.doesNotMatch(html, /undefined|NaN|null|\[object/);
});

test("a recording with no booking is of no use to the page: the build says so", () => {
  const run = structuredClone(record);
  run.steps.pop();
  assert.throws(() => filmOf(run, partners), /has no booked visit with a signed offer/);
});

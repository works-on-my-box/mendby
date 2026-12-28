// The picture on the first screen (site/lib/film.mjs): the recorded run's order and the contractors' sites, before any of them has seen
// that order, checked here against the record; and another recording gives another picture and no gap in it.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { before, test } from "node:test";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { filmOf, stageHtml } from "../lib/film.mjs";
import { buildSite, LOCAL_PARTNERS } from "../build.mjs";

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

test("the caption, as it was settled, on the recorded run: one line and nothing else", () => {
  assert.equal(film.caption, "Three sites have not seen this order yet.");
  assert.match(stageHtml(film), /<div class="caption"><p class="cap-step">Three sites have not seen this order yet\.<\/p><\/div>/);
});

test("the order, the class, the dates and how long the price lists are, by the record", () => {
  const violation = record.building.violations.find((v) => v.id === record.violationId);
  assert.equal(film.order, built.orderOf(violation, record.building.label));
  assert.deepEqual([film.violation, film.class, film.issued, film.correctBy], [violation.id, violation.class, violation.issued, violation.correctBy]);
  assert.equal(film.address, built.shortAddress(record.building));
  assert.deepEqual(film.lists.map((l) => [l.name, l.lines]), ["larkspur", "tamarack", "thriftwell"].map((id) => [built.shownName(party(id).name), party(id).trades.length]));
});

test("a sheet has the site's name, its address and how many lines its price list has: no line of it, no sum, no answer", () => {
  const html = stageHtml(film);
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

test("every side that is made up is called a sample: each of the three sheets, and the tenant's door", () => {
  const built = stageHtml(film);
  const door = built.slice(built.indexOf('<div class="door">'), built.indexOf('<ol class="sheets">'));
  const sheets = built.slice(built.indexOf('<ol class="sheets">'), built.indexOf('<div class="caption">'));
  assert.equal(door.match(/<span class="tag">sample<\/span>/g)?.length, 1);
  assert.deepEqual([sheets.match(/class="sheet"/g).length, sheets.match(/class="tag">sample/g).length], [3, 3]);
  // A tenant's page that is no sample is not called one.
  const own = stageHtml(filmOf(record, partners.map((p) => (p.role === "tenant" ? { ...p, sample: false } : p))));
  assert.doesNotMatch(own.slice(own.indexOf('<div class="door">'), own.indexOf('<ol class="sheets">')), /sample/);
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
  const text = words(stageHtml(f));
  assert.equal(f.caption, "Two sites have not seen this order yet.");
  assert.match(text, new RegExp(`Immediately hazardous NYC HPD violation \\d+ ${order}`));
  assert.match(text, /Tamarack Repairs \S+ 1 line on its price list/);
  assert.match(text, /The tenant's door not needed/);
  assert.doesNotMatch(stageHtml(f), /undefined|NaN|null|\[object/);
});

test("a recording with no booking is of no use to the page: the build says so", () => {
  const run = structuredClone(record);
  run.steps.pop();
  assert.throws(() => filmOf(run, partners), /has no booked visit with a signed offer/);
});

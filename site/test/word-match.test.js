// Plain word matching (public/js/word-match.js): the rule that the count of 300 orders is made with, and the words of the
// order that it went by, which the example on the first screen marks.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { matchWords, ruledOut } from "../public/js/word-match.js";

const json = (file) => JSON.parse(readFileSync(new URL(`../../${file}`, import.meta.url), "utf8"));
const SIDES = ["larkspur", "tamarack", "thriftwell"];
const parties = Object.fromEntries(SIDES.map((id) => [id, json(`parties/sites/${id}/party.json`)]));

test("the line and the words of the order it was picked by, as they stand there", () => {
  const order = "SECURE THE LOOSE UPPER CABINET AT EAST WALL IN THE KITCHEN";
  assert.deepEqual(matchWords(parties.larkspur, order), { line: "cabinets", words: ["CABINET", "KITCHEN"] });
  assert.deepEqual(matchWords(parties.tamarack, order), { line: "walls_ceilings", words: ["WALL"] });
  assert.deepEqual(matchWords(parties.thriftwell, order), { line: "paint_and_patch", words: ["WALL"] });
  assert.deepEqual(matchWords(parties.larkspur, "REPLACE THE TILES AND THE TILE AT FLOOR"), { line: "floors_tiles", words: ["TILES", "TILE", "FLOOR"] });
  assert.deepEqual(matchWords(parties.larkspur, "REMOVE THE RUBBISH"), { line: null, words: [] });
});

test("a price list as its site publishes it, the names and the notes only, gives the same", () => {
  const { orders } = json("data/readings/sample-300.json");
  for (const id of SIDES) {
    const { tradeNames, tradeNotes } = parties[id];
    for (const { order } of orders) assert.deepEqual(matchWords({ tradeNames, tradeNotes }, order), matchWords(parties[id], order));
  }
  assert.equal(matchWords({ tradeNames: { plaster_walls: "Walls" } }, "REPAIR THE WALL").line, "plaster_walls");
  assert.equal(matchWords({}, "REPAIR THE WALL").line, null);
});

test("on the 300 orders: the same wrong lines as in the recorded count", () => {
  const { orders } = json("data/readings/sample-300.json");
  const key = new Map(json("data/readings/key-300.json").orders.map((o) => [o.id, o]));
  const { wordMatching } = json("data/readings/result.json");
  const wrong = orders.flatMap(({ id, order }) => SIDES.map((side) => ({ id, side, line: matchWords(parties[side], order).line ?? "decline", right: key.get(id)[side], order })))
    .filter(({ line, right }) => !right.includes(line));
  assert.deepEqual(wrong, wordMatching.wrong);
  assert.equal(wordMatching.right, wordMatching.of - new Set(wrong.map(({ id }) => id)).size);
});

test("what a price list rules out of an order, in its own words: of the thing the order names, and not of one it only mentions", () => {
  const order = (text) => ruledOut(parties.thriftwell, text);
  assert.equal(order("SECURE THE LOOSE UPPER CABINET AT EAST WALL IN THE KITCHEN"), "no cabinets");
  assert.equal(order("REPAIR OR REPLACE THE BROKEN OR DEFECTIVE WINDOW FRAME AT EAST WALL"), "no repair of a window or its sash");
  assert.equal(order("REPAIR THE HANDRAIL AT PUBLIC HALL"), "no handrails", "up to the next no");
  assert.equal(order("REPAIR THE CABINET AT THE FLOOR"), "no cabinets", "the one that the order names first");
  assert.equal(order("REPAIR THE FLOOR UNDER THE CABINET"), "no floors");
  // "repair" is in both, and means nothing.
  assert.equal(order("REPAIR THE ROOF SO THAT IT WILL NOT LEAK"), "");
  assert.equal(ruledOut(parties.larkspur, "REPAIR OR REPLACE THE BROKEN OR DEFECTIVE CAULKING AROUND BATHTUB"), "not caulking around a bathtub or a sink");
  assert.equal(ruledOut(parties.larkspur, "REPAIR WITH SIMILAR MATERIAL THE ENAMEL GLAZE AT BATHTUB"), "");
  assert.equal(ruledOut(parties.tamarack, "REPAIR THE SPRING BALANCE AT LOWER SASH WINDOW"), "no work on the window itself");
  assert.equal(ruledOut({ tradeNotes: { a: `no windows ${"of any kind ".repeat(9)}` } }, "REPAIR THE WINDOW"), "", "too long for a sheet");
  for (const list of [undefined, {}, { tradeNames: { a: "Walls" } }]) assert.equal(ruledOut(list, "REPAIR THE WALL"), "");
  // Always words that stand in the list as they are.
  const { orders } = json("data/readings/sample-300.json");
  for (const id of SIDES) for (const { order: text } of orders) assert.ok(Object.values(parties[id].tradeNotes).some((note) => note.includes(ruledOut(parties[id], text))), text);
});

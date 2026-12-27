// Plain word matching: which line of a contractor's price list shares words with a city order, with no model asked. It is
// the same rule everywhere: in the count of 300 orders (scenario/readings.mjs), in the example on the first screen
// (site/lib/film.mjs) and next to an assistant's own pick on the board.
//
// The line whose name and note share the most words with the order; of two with as many, the first; with no word shared, none
// of the lines. The endings S, ES, ED and ING, and an E before them, do not count: "tiles" is "tile". Neither do these words:
const LITTLE = new Set("THE AND WITH THEIR ITS ANY EVERY KIND THAT FOR FROM NOT THIS WILL ALL ALSO WHEN NEW BUT SUCH THEM THESE THOSE WHICH INTO THAN THEN OWN REPAIR".split(" "));
export const stem = (word) => word.replace(/(?<=\w{3})E?S$/, "").replace(/(?<=\w{3})(?:ED|ING)$/, "").replace(/(?<=\w{3})E$/, "");
const written = (text) => (text.toUpperCase().match(/[A-Z]{3,}/g) ?? []).filter((word) => !LITTLE.has(word));
const wordsOf = (text) => new Set(written(text).map(stem));

// party: { trades, tradeNames, tradeNotes } of a contractor's profile, or only the names and the notes, as its site publishes
// them (party-file.js). -> { line, words }: the code of the line, or null for none of them, and the words of the order that
// it was picked by, as they stand there, each once.
export function matchWords(party, order) {
  const asked = wordsOf(order);
  let best = { line: null, shared: [] };
  for (const line of party.trades ?? Object.keys({ ...party.tradeNames, ...party.tradeNotes })) {
    const name = party.tradeNames?.[line] ?? line.replaceAll("_", " ");
    const shared = [...wordsOf(`${name} ${party.tradeNotes?.[line] ?? ""}`)].filter((word) => asked.has(word));
    if (shared.length > best.shared.length) best = { line, shared };
  }
  return { line: best.line, words: [...new Set(written(order))].filter((word) => best.shared.includes(stem(word))) };
}

// What a price list itself says is not of its lines: "no cabinets", "not the door of a cabinet". Up to the next comma, stop or no.
const NOT = /\bnot?\b(?:(?!\s+(?:and|or|nor|but)\s+not?\b)[^,;.])*/g;
const LONGEST = 60; // of such words on a sheet

// Of a contractor whose assistant found no line for an order: the words of its own price list that rule out something the order names, as they
// stand in its notes, "no cabinets"; of several the ones about what the order names first. What they rule out is their first word that
// means a thing: "not caulking around a bathtub" is nothing to an order about the bathtub's enamel. "" for none. Nobody has said that this
// is why: the reader has the order's word and the list's next to each other, and no more.
export function ruledOut(party, order) {
  const asked = written(order).map(stem);
  const found = Object.values(party?.tradeNotes ?? {}).flatMap((note) => [...String(note).matchAll(NOT)].map(([clause]) => clause.trim())).filter((clause) => clause.length <= LONGEST)
    .map((clause) => ({ clause, at: asked.indexOf([...wordsOf(clause)].find((word) => word !== "WORK")) }))
    .filter(({ at }) => at >= 0);
  return found.reduce((first, one) => (first && first.at <= one.at ? first : one), null)?.clause ?? "";
}

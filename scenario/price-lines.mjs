// What the board calls the lines of the sample contractors' price lists: by the names in their party files, and a line that
// has none by its code (lineOf in site/public/js/party-file.js). No two of the three share a code with another name.
import { readFile } from "node:fs/promises";

const names = Object.assign({}, ...await Promise.all(["larkspur", "tamarack", "thriftwell"].map(async (id) =>
  JSON.parse(await readFile(new URL(`../parties/sites/${id}/party.json`, import.meta.url), "utf8")).tradeNames)));
// The names are read here and not by the site's own lineOf, which the cases check with them.
export const byCode = (trade) => trade.replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase());
export const lineName = (trade) => names[trade] ?? byCode(trade);

// A visitor's own price list (price-list.html) as a contractor's site keeps one: the public profile of a contractor, the
// party.json that the contractor template is built from (parties/build.mjs). What is typed is somebody else's text: here it
// gets the length and the marks that such a build takes, and the page never writes it as HTML.
//
// The same module runs in the browser and in Node.

export const MAX_LINES = 8;
// Of a line's name and of what it covers, in characters: tradeNames and tradeNotes of a party.json take no more.
export const MAX_NAME = 40;
export const MAX_COVERS = 200;
// The contractor the assistant is told it works for. The site's trial model answers this assistant by it (site/build.mjs).
const COMPANY = "Your Repair Company";
// The word for an order that is on none of the lines.
const DECLINE = "none_of_these";

// A party.json takes none of " < > & \ ` $, and { } would name a part of the assistant's rules. What has words of its own is
// written with them; control characters, marks that turn a line around and line breaks are a space.
const WRITTEN = { "&": " and ", $: " USD ", '"': "'", "`": "'", "{": "(", "}": ")" };
export const clean = (text) => String(text ?? "").normalize("NFC").replace(/[&$"`{}]/g, (mark) => WRITTEN[mark])
  .replace(/[<>\\\p{C}\p{Z}]+/gu, " ").replace(/ (?=[,.;:!?)])/g, "").trim();

// A price is a number of dollars, with cents or without, as an offer line can carry it.
const PRICE = /^\d{1,6}(?:\.\d{1,2})?$/;

// rows: [{ name, covers, usd }] as typed. A row with nothing in it is no line. lines: [{ row, name, covers, usd }], usd a
// number; problems: [{ row, field, words }], each to be put right before the list can be read or saved.
export function readRows(rows) {
  const lines = [];
  const problems = [];
  rows.forEach((typed, row) => {
    const [name, covers, usd] = [clean(typed.name), clean(typed.covers), String(typed.usd ?? "").trim()];
    if (!name && !covers && !usd && !typed.notNumber) return;
    const wrong = (field, words) => problems.push({ row, field, words: `Line ${row + 1}: ${words}` });
    if (!name) wrong("name", "it needs a name.");
    else if (name.length > MAX_NAME) wrong("name", `the name can have up to ${MAX_NAME} characters.`);
    if (covers.length > MAX_COVERS) wrong("covers", `what it covers can have up to ${MAX_COVERS} characters.`);
    if (!PRICE.test(usd) || !Number(usd)) wrong("usd", "the price is a number of dollars, such as 180.");
    lines.push({ row, name, covers, usd: Number(usd) });
  });
  if (!lines.length) problems.push({ row: 0, field: "name", words: "The price list is empty: type at least one line." });
  if (lines.length > MAX_LINES) problems.push({ row: MAX_LINES, field: "name", words: `A price list has up to ${MAX_LINES} lines.` });
  return { lines, problems };
}

// A line's code, as a party.json has it: lower case letters and _, each code once.
function codeOf(name, taken) {
  const words = name.normalize("NFKD").replace(/[\p{M}'’]/gu, "").toLowerCase().replace(/[^a-z]+/g, "_").slice(0, 28).replace(/^_+|_+$/g, "") || "line";
  for (const more of ["", "_b", "_c", "_d", "_e", "_f", "_g", "_h", "_i"]) if (!taken.has(words + more)) return words + more;
}
// The template's assistant reads a line by its code and by what it covers. Where the code has lost some of the name, a number
// or letters that are not Latin, the name goes in front of what the line covers.
function noteOf({ name, covers }) {
  if (!covers) return name;
  const lost = /[\p{L}\p{N}]/u.test(name.normalize("NFKD").replace(/[\p{M}a-z]/giu, ""));
  return lost && name.length + covers.length + 2 <= MAX_COVERS ? `${name}: ${covers}` : covers;
}

// lines: of readRows, without problems. codes[i] is the code of lines[i] in the profile. The prices are not in it: a
// contractor's prices are private terms of its own server. Its name, license number, id and address are for the contractor to put in.
export function partyOf(lines) {
  const codes = [];
  for (const { name } of lines) codes.push(codeOf(name, new Set([DECLINE, ...codes])));
  const each = (what) => Object.fromEntries(lines.map((line, i) => [codes[i], what(line)]));
  return {
    codes,
    party: {
      id: "your-repairs",
      role: "contractor",
      name: COMPANY,
      network: "your_repairs",
      colour: "#1f4e79",
      offerPrefix: "YR",
      licence: { label: "Home improvement contractor license", number: "YOUR-LICENSE-NUMBER" },
      trades: codes,
      tradeNames: each(({ name }) => name),
      tradeNotes: each(noteOf),
      decline: DECLINE,
      boroughs: ["BROOKLYN", "QUEENS", "MANHATTAN", "BRONX", "STATEN ISLAND"],
      visitHours: 2,
    },
  };
}

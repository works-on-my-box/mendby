// A partner's party file, on its own site: the public keys its server signs its answers with. A read
// that failed on the way (the connection lost, no answer in time, a status that is not 2xx) is tried
// once more, and only once, so that one lost request does not refuse a good answer. A file that came
// is not read again, whatever is in it: what the keys are worth is for the checks of the signatures.
const FIRST_MS = 4_000;
const SECOND_MS = 10_000;

async function read(page, ms) {
  const response = await fetch(new URL(".well-known/accord-party.json", page), { cache: "no-store", signal: AbortSignal.timeout?.(ms) });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return response.text();
}

// page: the address of the partner's site. Of its file: { keys, tradeNames, tradeNotes }, the keys, and what a contractor
// calls the lines of its price list and what belongs to each, by the line's code: a list or an object with nothing in it
// when the file has none; rejects when the file could not be read. Nobody signs the names and the notes, and they are
// somebody else's text: whoever shows them does it as a partner's other words (plain.js).
export async function partyFile(page) {
  const { keys, tradeNames, tradeNotes } = JSON.parse(await read(page, FIRST_MS).catch(() => read(page, SECOND_MS)));
  return { keys: Array.isArray(keys) ? keys : [], tradeNames: texts(tradeNames, 40), tradeNotes: texts(tradeNotes, 200) };
}
export const partyKeys = async (page) => (await partyFile(page)).keys;
// No longer than the build of a party takes them (parties/build.mjs): a longer one counts as none.
const texts = (given, most) => Object.fromEntries((given && typeof given === "object" ? Object.entries(given) : [])
  .filter(([, text]) => typeof text === "string" && text.trim() && [...text].length <= most));

// A line of a contractor's price list by its name there; without one, by its code: "roof_leaks" is "Roof leaks".
export function lineOf(trade, names = {}) {
  const words = String(trade).replaceAll("_", " ");
  return Object.hasOwn(names, trade) ? names[trade] : `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

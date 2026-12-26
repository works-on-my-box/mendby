// Checks a receipt in the terminal, with the same code and the same words as the check page:
// the SHA-256 of the receipt's canonical JSON, whether it is the hash you were shown, whether
// the choice follows from the receipt's own data and, with the parties' keys, who signed the
// terms on it.
//
//   node kit/check.mjs <receipt.json> [sha256] [--party <id>=<site address> ...] [--keys <file>] [--booking <file>]
//
// --party names the site that stands for a party: its public keys are read from the site's
// /.well-known/accord-party.json, as the check page reads them: a read that failed is tried once
// more. --keys takes them from a file, { "<id>": [key, ...] }, and asks no site; a party given both
// ways is read from its site. The addresses are yours: a receipt never says where its parties' keys
// are. Without either the signatures are not checked.
//
// --booking takes the booking of a repair visit, { "statement", "sig" }, that the contractor's site
// signed for this receipt. The receipt's hash is in it, so with its keys no hash is needed.
//
// A receipt of a repair visit, one that names a violation or a job in a borough, has to show what was priced
// (../site/public/verify/priced.js): a contractor's signed offer on it names the city's order. One that names a kind of
// work instead is of an earlier form, and a line says so.
//
// Exit 0: the receipt checks out. Exit 1: it does not; there is no hash to compare with, neither given
// nor in a signed booking; the booking is not one, is not signed by its contractor's site or is not for
// this receipt; the receipt is of a repair visit and an offer signed on it names no city order; or keys were
// given and a party's terms are not signed with them, its keys could not be read, or a party you named is not
// on the receipt.

import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import * as accord from "../accord/index.js";
import { bookedStatement } from "../parties/lib/offer-line.js";
import { partyKeys } from "../site/public/js/party-file.js";
import { placeWords, wholeBuilding } from "../site/public/js/place.js";
import { EARLIER, notPriced, pricedFor } from "../site/public/verify/priced.js";
import { plain } from "./plain.js";
import { checkReceipt } from "./verify/check.js";

const USAGE = "Usage: node kit/check.mjs <receipt.json> [sha256] [--party <id>=<site address> ...] [--keys <file>] [--booking <file>]";
const stop = (...lines) => {
  for (const line of lines) console.error(plain(line));
  process.exit(1);
};

let given;
try {
  given = parseArgs({ allowPositionals: true, options: { party: { type: "string", multiple: true, default: [] }, keys: { type: "string" }, booking: { type: "string" } } });
} catch (error) {
  stop(USAGE, error.message);
}
const { positionals: [file, expected = "", ...more], values } = given;
if (!file || more.length) stop(USAGE);

const sites = new Map();
for (const text of values.party) {
  const [, id, address] = /^([^=]+)=(https?:\/\/[^/].*)$/.exec(text) ?? [];
  if (!id || !URL.canParse(address)) stop(`--party takes <id>=<site address>, such as larkspur=https://larkspur.example, not "${text}".`);
  sites.set(id, new URL("/", address));
}
let own = {};
if (values.keys !== undefined) {
  try {
    own = JSON.parse(await readFile(values.keys, "utf8"));
  } catch (error) {
    stop(`--keys ${values.keys}: ${error.message}`);
  }
  if (!own || typeof own !== "object" || Array.isArray(own) || !Object.values(own).every((list) => Array.isArray(list))) stop(`--keys ${values.keys}: expected { "<id>": [key, ...] }.`);
}

let booking = null;
if (values.booking !== undefined) {
  try {
    booking = { text: await readFile(values.booking, "utf8"), bookedStatement, wholeBuilding };
  } catch (error) {
    stop(`--booking ${values.booking}: ${error.message}`);
  }
}

// The sites are asked at once; one that does not answer is said by the check, party by party.
const read = new Map([...sites].map(([id, url]) => [id, partyKeys(url)]));
for (const reading of read.values()) reading.catch(() => {});
const keysFor = async (id) => read.get(id) ?? (Object.hasOwn(own, id) ? own[id] : null);

const named = [...new Set([...sites.keys(), ...Object.keys(own)])];
const withKeys = sites.size > 0 || values.keys !== undefined;
const text = await readFile(file, "utf8");
const result = await checkReceipt(text, expected, accord, { booking, placeWords, ...(withKeys ? { keysFor, named } : {}) });
// Of a repair visit: for what the contractors signed their prices, by the rule and in the words of the main site's check
// page. A receipt that does not check out by itself keeps its verdict, as there.
const receipt = result.sha256 ? JSON.parse(text) : null;
const priced = receipt ? pricedFor(receipt, result) : new Map();
const against = receipt && notPriced(receipt, result, priced, (id) => id);
const red = against && result.tone !== "no";
console.log(plain(red ? against : result.verdict));
for (const line of [...(against && !red ? [against] : []), ...([...priced.values()].includes("work") ? [EARLIER] : []), ...result.lines].map(plain)) {
  console.log(`  ${line}`);
  if (/^Signed terms on this receipt, not checked: /.test(line)) console.log("  Give --party <id>=<site address> or --keys <file> to check them.");
}
process.exit(result.ok && !against ? 0 : 1);

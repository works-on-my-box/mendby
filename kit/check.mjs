// Checks a receipt in the terminal, with the same code and the same words as the check page:
// the SHA-256 of the receipt's canonical JSON, whether it is the hash you were shown, whether
// the choice follows from the receipt's own data and, with the parties' keys, who signed the
// terms on it.
//
//   node kit/check.mjs <receipt.json> [sha256] [--party <id>=<site address> ...] [--keys <file>]
//
// --party names the site that stands for a party: its public keys are read from the site's
// /.well-known/accord-party.json. --keys takes them from a file, { "<id>": [key, ...] }, and
// asks no site; a party given both ways is read from its site. The addresses are yours: a
// receipt never says where its parties' keys are. Without either the signatures are not checked.
//
// Exit 0: the receipt checks out. Exit 1: it does not; no hash was given to compare with; or keys
// were given and a party's terms are not signed with them, its keys could not be read, or a party
// you named is not on the receipt.

import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import * as accord from "../accord/index.js";
import { plain } from "./plain.js";
import { checkReceipt } from "./verify/check.js";

const USAGE = "Usage: node kit/check.mjs <receipt.json> [sha256] [--party <id>=<site address> ...] [--keys <file>]";
const WAIT_MS = 10_000;
const stop = (...lines) => {
  for (const line of lines) console.error(plain(line));
  process.exit(1);
};

let given;
try {
  given = parseArgs({ allowPositionals: true, options: { party: { type: "string", multiple: true, default: [] }, keys: { type: "string" } } });
} catch (error) {
  stop(USAGE, error.message);
}
const { positionals: [file, expected = "", ...more], values } = given;
if (!file || more.length) stop(USAGE);

const sites = new Map();
for (const text of values.party) {
  const [, id, address] = /^([^=]+)=(https?:\/\/[^/].*)$/.exec(text) ?? [];
  if (!id || !URL.canParse(address)) stop(`--party takes <id>=<site address>, such as larkspur=https://larkspur.example, not "${text}".`);
  sites.set(id, new URL("/.well-known/accord-party.json", address));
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

async function readKeys(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(WAIT_MS) });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const { keys } = await response.json();
  return Array.isArray(keys) ? keys : [];
}
// The sites are asked at once; one that does not answer is said by the check, party by party.
const read = new Map([...sites].map(([id, url]) => [id, readKeys(url)]));
for (const reading of read.values()) reading.catch(() => {});
const keysFor = async (id) => read.get(id) ?? (Object.hasOwn(own, id) ? own[id] : null);

const named = [...new Set([...sites.keys(), ...Object.keys(own)])];
const withKeys = sites.size > 0 || values.keys !== undefined;
const result = await checkReceipt(await readFile(file, "utf8"), expected, accord, withKeys ? { keysFor, named } : {});
console.log(plain(result.verdict));
for (const line of result.lines.map(plain)) {
  console.log(`  ${line}`);
  if (/^Signed terms on this receipt, not checked: /.test(line)) console.log("  Give --party <id>=<site address> or --keys <file> to check them.");
}
process.exit(result.ok ? 0 : 1);

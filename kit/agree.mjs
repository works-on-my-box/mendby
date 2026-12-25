// The coordinator's side: put the parties' answers into a deal, check every party against
// the format, run the solver, and write the receipt with its SHA-256 hash.
//
//   node kit/agree.mjs <deal.json> [party.json ...] [--out receipt.json]
//
// deal.json: { asOf, subject?, sources?, parties: [...] }. Each party.json is one party's
// answer, { id, role, terms }, and joins the deal. An answer whose id is already in the deal is
// refused: an answer cannot take another party's place. An answer names its own id, so before
// putting one into a deal check that the id is the one in the profile of the site that gave it.
// A party that signed its terms ("signed") and has a private one is refused: the statement it
// signed goes onto the receipt as it is, and the private term with it.
// Exit 0: agreed, the receipt is written (to --out as its canonical text, else printed).
// Exit 2: no agreement, the smallest change on each term and the refusals are printed.
// Exit 1: a party or the deal does not fit the format, an answer's id is already in the deal, or a
// signed party has a private term.

import { readFile, writeFile } from "node:fs/promises";
import { issueReceipt, solve } from "../accord/index.js";
import { plain, plainJson } from "./plain.js";
import { validate } from "./schema.js";

const say = (line) => console.log(plain(line));
const stop = (...lines) => {
  for (const line of lines) console.error(plain(line));
  process.exit(1);
};

const args = process.argv.slice(2);
const outAt = args.indexOf("--out");
const out = outAt >= 0 ? args.splice(outAt, 2)[1] : null;
if (!args.length) stop("Usage: node kit/agree.mjs <deal.json> [party.json ...] [--out receipt.json]");
const readJson = async (file) => {
  const text = await readFile(file, "utf8");
  try {
    return JSON.parse(text);
  } catch (error) {
    return stop(`${file} is not JSON: ${error.message}`);
  }
};
const schema = await readJson(new URL("./party.schema.json", import.meta.url));

const deal = await readJson(args[0]);
const cameFrom = new Map((deal.parties ?? []).map((party) => [party, args[0]]));
for (const file of args.slice(1)) {
  const party = await readJson(file);
  if ((deal.parties ?? []).some((p) => p.id === party.id)) stop(`${file}: the deal already has a party "${party.id}".`);
  deal.parties = [...(deal.parties ?? []), party];
  cameFrom.set(party, file);
}
const problems = (deal.parties ?? []).flatMap((party, i) => validate(schema, party).map((e) => `${party.id ?? `party ${i}`} ${e}`));
if (problems.length) stop("Not in the Accord party format:", ...problems.map((line) => `  ${line}`));
const hasPrivate = (terms) => Array.isArray(terms) && terms.some((term) => term?.visibility === "private");
for (const [party, file] of cameFrom) {
  if (!party.signed) continue;
  let statement = null;
  try { statement = JSON.parse(party.signed.statement); } catch {} // not a statement: the check of the receipt says so
  if (hasPrivate(party.terms) || hasPrivate(statement?.terms)) {
    stop(`${file}: "${party.id}" is signed and has a private term. A statement goes onto the receipt as it is: sign public terms only.`);
  }
}

let result;
try {
  result = solve(deal);
} catch (error) {
  stop(`The deal does not fit: ${error.message}`);
}
if (!result.agreed) {
  say("No agreement.");
  for (const line of [...result.gaps, ...result.facts]) say(`  ${line.text}`);
  process.exit(2);
}
const { text, sha256 } = await issueReceipt(deal);
const d = result.decision;
const days = (n) => `${n} day${n === 1 ? "" : "s"}`;
say(`Agreed: ${d.party}, offer ${d.offer}, ${d.window}, $${d.usd}.`);
// The days before a date are counted from the day the work is finished: said, when that is after the slot.
const later = deal.parties.flatMap((p) => p.terms).find((t) => t.kind === "offer" && t.id === d.offer).finishDays;
for (const line of d.deadlines) {
  say(line.overdueDays != null ? `  ${line.party}'s date ${line.date} was ${days(line.overdueDays)} ago: earliest finish taken.`
    : `  ${later ? "Finished " : ""}${days(line.spareDays)} before ${line.party}'s date ${line.date}.`);
}
say(`Receipt SHA-256: ${sha256}`);
if (out) {
  // Exactly the canonical text, with no newline at the end: sha256sum of the file is the hash.
  await writeFile(out, text);
  say(`Receipt written to ${out}`);
} else {
  console.log(plainJson(text));
}

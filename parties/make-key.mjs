// Makes a signing key for one party site: <folder>/key.json, which the build reads next to the
// party's private terms.
//
//   node parties/make-key.mjs <folder>
//
// { note, kty, crv, x, d, previous }: an Ed25519 key as a JWK. x is the public part, which the
// site publishes in its party file; d is the private part, which stays on its server. A key that
// is there is never written over: to change it, move the old file away, make a new key and put
// the old x in the new file's previous, so that receipts signed with it still check.
// Prints the public part only.

import { writeFile } from "node:fs/promises";
import path from "node:path";
import { newKey } from "./lib/sign.js";

const folder = process.argv[2];
if (!folder) throw new Error("Usage: node parties/make-key.mjs <folder>");
const file = path.join(path.resolve(folder), "key.json");
const key = { note: "Private signing key of a party site. Read only by its server function; never served.", ...await newKey(), previous: [] };
try {
  await writeFile(file, `${JSON.stringify(key, null, 2)}\n`, { flag: "wx", mode: 0o600 });
} catch (error) {
  console.error(error.code === "EEXIST" ? `${file} is there already: nothing was written.` : error.message);
  process.exit(1);
}
console.log(`${file}: a new signing key. Its public part: ${key.x}`);

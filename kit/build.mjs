// Builds the receipt check page as a static site: the page, its check module, the Accord code
// it runs (copied from accord/, unchanged), the words for a place in a building (the main site's
// place.js), and the sample receipt with its hash and the example keys that signed it.
//
//   node kit/build.mjs [--out dist/kit]       then: node parties/serve.mjs dist/kit --port 18200
//
// <out>/public/ is the site; any static host serves it as it is.

import { copyFile, mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, "..");

export async function buildVerifyPage({ out }) {
  const pub = path.join(out, "public");
  await mkdir(path.join(pub, "accord"), { recursive: true });
  for (const file of ["index.html", "check.js"]) await copyFile(path.join(HERE, "verify", file), path.join(pub, file));
  await copyFile(path.join(ROOT, "site", "public", "js", "place.js"), path.join(pub, "place.js"));
  for (const file of await readdir(path.join(ROOT, "accord"))) {
    if (file.endsWith(".js")) await copyFile(path.join(ROOT, "accord", file), path.join(pub, "accord", file));
  }
  for (const file of ["sample-receipt.json", "sample-receipt.sha256", "sample-keys.json"]) {
    await copyFile(path.join(HERE, "examples", file), path.join(pub, file));
  }
  return { out: path.resolve(out), page: path.join(path.resolve(pub), "index.html") };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const i = process.argv.indexOf("--out");
  const out = path.resolve(i > 0 ? process.argv[i + 1] : path.join(ROOT, "dist", "kit"));
  const built = await buildVerifyPage({ out });
  console.log(`Receipt check page: ${built.page}`);
}

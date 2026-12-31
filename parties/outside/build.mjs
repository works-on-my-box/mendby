// Builds a contractor's site that is on no list: "Sample Fernhill Repairs", the site that any-site.html offers for a first try. It is
// made the way parties/README.md has it for a contractor that runs its own site, in a clone with no other contractor in it and with a
// signing key of its own. Nothing of the main site and of the other party sites is built from here, and none of them reads this folder.
//
//   node parties/outside/build.mjs <folder> [--key <folder of key.json>] [--callers https://<main site>] [--tenant https://<tenant's page>]
//
// <folder>/clone is that clone and <folder>/fernhill the built site: serve it with node parties/serve.mjs <folder>/fernhill --port 18085.
// --key: a key made earlier with parties/make-key.mjs, for a site that is online and should keep it; else a new one is made.

import { execFile } from "node:child_process";
import { copyFile, cp, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "../..");
const run = promisify(execFile);
const ID = "fernhill";

export async function buildOutside({ out, key = null, callers = "https://mendby.pages.dev", tenant = "https://sample-tenant-door.pages.dev" }) {
  const clone = path.join(out, "clone");
  const put = async (from, to = from) => {
    await mkdir(path.dirname(path.join(clone, to)), { recursive: true });
    await cp(path.join(ROOT, from), path.join(clone, to), { recursive: true });
  };
  for (const part of ["package.json", "site.config.json", "runtime", "accord", "parties/build.mjs", "parties/make-key.mjs", "parties/lib", "parties/templates",
    "site/lib", "site/public/js", "parties/sites/tenant-door/party.json"]) await put(part);
  await put(`parties/outside/${ID}/party.json`, `parties/sites/${ID}/party.json`);
  await put(`parties/outside/${ID}/terms.json`, `parties/sites/${ID}/private/terms.json`);
  // Of the tenant's page its address and public key alone.
  const door = path.join(clone, "parties/sites/tenant-door/party.json");
  await writeFile(door, `${JSON.stringify({ ...JSON.parse(await readFile(door, "utf8")), site: tenant }, null, 2)}\n`);
  // Two lines of the template are of the sites on the main site's list: this one says what it is.
  const change = async (file, was, is) => {
    const at = path.join(clone, "parties", file);
    const text = await readFile(at, "utf8");
    if (!text.includes(was)) throw new Error(`parties/${file} has no "${was}" any more: change parties/outside/build.mjs`);
    await writeFile(at, text.replace(was, () => is));
  };
  const [main] = callers.split(",");
  await change("build.mjs", "Sample contractor site in the ${product} partner sandbox — not a real company.", "Sample contractor site — not a real company, and not on ${product}'s list.");
  await change("templates/contractor/public/index.html", "{{sides}}", `<nav class="sides" aria-label="About this site"><p><b>Not on {{product}}'s list.</b> A sample site of its own, built from {{product}}'s public template. `
    + `<a href="${main}/any-site">Ask it for a price from {{product}}</a></p></nav>`);
  const own = path.join(clone, "parties/sites", ID, "private");
  if (key) await copyFile(path.join(key, "key.json"), path.join(own, "key.json"));
  else if (!(await readdir(own)).includes("key.json")) await run(process.execPath, [path.join(clone, "parties/make-key.mjs"), own]);
  const { stdout } = await run(process.execPath, [path.join(clone, "parties/build.mjs"), "--out", out, "--runtime", path.join(clone, "runtime"), "--callers", callers]);
  return { site: path.join(out, ID), said: stdout };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const option = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);
  const out = args.find((a, i) => !a.startsWith("--") && !args[i - 1]?.startsWith("--"));
  if (!out) throw new Error("Usage: node parties/outside/build.mjs <new folder> [--key <folder>] [--callers <origins>] [--tenant <origin>]");
  const { site, said } = await buildOutside({ out: path.resolve(out), key: option("--key"), callers: option("--callers"), tenant: option("--tenant") });
  console.log(`${said.trim()}\n${site}`);
}

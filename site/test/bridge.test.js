// The read this site shares with every other agent site, run the way its action bridge runs
// it: registered from bridge/bridge-actions.js, reading the copy next to the site. Skipped
// when there is no copy at dist/copy (or COPY_DIR).
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildSite } from "../build.mjs";

const COPY = process.env.COPY_DIR || fileURLToPath(new URL("../../dist/copy/", import.meta.url));

test("the open read is shared with every site and answers an address from the copy", { skip: !existsSync(COPY) && "no copy" }, async () => {
  const out = fileURLToPath(new URL("../../dist/test-site-bridge/", import.meta.url));
  await buildSite({ out, copy: COPY });
  // The bridge frame fetches the copy over HTTP; here the same files come from disk.
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => (String(url).startsWith("file:") ? new Response(await readFile(new URL(url))) : realFetch(url));
  try {
    const definitions = [];
    const { registerActions } = await import(pathToFileURL(`${out}public/bridge/bridge-actions.js`).href);
    registerActions({ register: (d) => definitions.push(d) });
    assert.deepEqual(definitions.map((d) => [d.name, d.effect, d.availability, d.callerOrigins]), [["open_violations", "read", "bridge", ["*"]]]);
    const manifest = JSON.parse(await readFile(`${out}public/agent-manifest.json`, "utf8"));
    assert.ok(manifest.actions.agentTools.includes("open_violations"));

    const { pickExamples } = await import(pathToFileURL(`${out}public/js/nyc-copy.js`).href);
    const meta = JSON.parse(await readFile(`${out}public/copy/meta.json`, "utf8"));
    const example = pickExamples(meta, meta.copied_at_new_york.slice(0, 10), 1)[0];
    const found = await definitions[0].execute({ address: example.label });
    assert.equal(found.found, true, JSON.stringify(found).slice(0, 300));
    assert.ok(found.violations.length >= 1 && found.violations.length <= 25);
    assert.match(found.source, /NYC Open Data/);
    assert.ok(Buffer.byteLength(JSON.stringify(found)) < 64 * 1024);
    const outside = await definitions[0].execute({ address: "1 Infinite Loop, Cupertino, CA 95014" });
    assert.equal(outside.found, false);
    assert.match(outside.answer, /^Outside New York City/);
  } finally {
    globalThis.fetch = realFetch;
  }
});

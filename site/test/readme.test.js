// The README is for a first look: a picture, a result with its number and the address of the site at its top, and what is long in
// docs/. And every link inside the repository leads to a file, and to a heading, that is there.
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const read = (file) => readFileSync(path.join(ROOT, file), "utf8");
const FILES = ["README.md", ...readdirSync(path.join(ROOT, "docs")).filter((file) => file.endsWith(".md")).map((file) => `docs/${file}`),
  "site/README.md", "parties/README.md", "kit/README.md", "data/readings/README.md", "data/door-notes/rules.md", "data/door-notes-2/rules.md"];

test("the README's first twenty lines have the site's address, a picture and the result with its number, and all of it is no longer than 1,500 words", () => {
  const readme = read("README.md");
  const top = readme.split("\n").slice(0, 20);
  const line = (part) => top.findIndex((text) => text.includes(part));
  const picture = top.findIndex((text) => text.startsWith("!["));
  assert.ok(picture > 0 && line("https://mendby.pages.dev") < picture && line("https://mendby.pages.dev") > 0);
  assert.equal(line("put **278** on the right line"), picture + 2);
  const words = readme.split(/\s+/).filter(Boolean).length;
  assert.ok(words <= 1500, `${words} words`);
  for (const file of readdirSync(path.join(ROOT, "docs")).filter((name) => name.endsWith(".md"))) assert.ok(readme.includes(`](docs/${file})`), file);
});

// Whose it is, by what stands in the file itself: a library that the runtime's bundle holds, and its row in docs/licenses.md, with the version
// where the bundle has one.
const IN_BUNDLE = { "openai-node) 7.53.0 | Apache License 2.0": '"7.53.0"', "langchainjs) | MIT": "langchain_core", "langsmith-sdk) 0.11.8 | MIT": '"0.11.8"', "zod) 4.6.7 | MIT": "{major:4,minor:6,patch:7}",
  "cfworker/cfworker) | MIT": "instanceLocation", "dqbd/tiktoken) | MIT": "bpe_ranks", "base64-js) | MIT": "Invalid string. Length must be a multiple of 4", "eventemitter3) | MIT": "The listener must be a function",
  "p-queue), ": "intervalCap", "p-timeout), ": "Promise timed out after", "JSON-Patch) | MIT": "https://github.com/Starcounter-Jack/JSON-Patch", "js-sha256) 0.11.1 | MIT": "@version 0.11.1", "p-retry), ": "Expected `retries` to be a non-negative number.",
  "is-network-error) | MIT": "The Internet connection appears to be offline.", "fast-safe-stringify) | MIT": "[Circular]", "zod-to-json-schema) | ISC": "jsonSchema2019-09", "sax-js) | ISC": "http://mths.be/fromcodepoint",
  "neoqs), as changed by neoqs | BSD 3-Clause": "arrayFormat", "xxhash, as in langsmith | BSD 2-Clause": "0x9E3779B1" };

test("what is not ours is named with its license: the runtime and the libraries in its bundle, the typeface, the city's data and its address service, the AI services", () => {
  const [readme, all, bundle] = ["README.md", "docs/licenses.md", "runtime/generated/agent-runner.bundle.js"].map(read);
  for (const [row, mark] of Object.entries(IN_BUNDLE)) assert.ok(bundle.includes(mark) && all.includes(row), row);
  // No client of another provider is in it: one that came with a newer runtime would need a row.
  assert.ok(!bundle.includes("anthropic-version"));
  for (const folder of ["site/public/fonts", "parties/templates/shared/public/fonts"]) {
    assert.ok(all.includes(`\`${folder}/\``), folder);
    for (const font of readdirSync(path.join(ROOT, folder)).filter((file) => file.endsWith(".woff2"))) {
      assert.match(read(`${folder}/OFL-${font.startsWith("overpass-mono") ? "Overpass-Mono" : "Overpass"}.txt`), /SIL OPEN FONT LICENSE Version 1\.1/, font);
    }
  }
  const license = readme.slice(readme.indexOf("\n## License"));
  for (const words of ["[Apache License 2.0](runtime/LICENSE.txt)", "[each by name](docs/licenses.md)", "[SIL Open Font License](site/public/fonts/OFL-Overpass.txt)", "NYC GeoSearch"]) assert.ok(license.includes(words), words);
  for (const text of [license, all]) assert.ok(text.includes("There are no restrictions on the use of Open Data") && text.includes("(https://www.nyc.gov/opendata/get-started/FAQs)"));
  for (const terms of ["https://otari.ai/terms", "https://openrouter.ai/terms", "https://www.nyc.gov/main/terms-of-use"]) assert.ok(all.includes(`(${terms})`), terms);
});

// As GitHub makes an anchor of a heading: small letters, no punctuation, a hyphen for each space.
const anchorOf = (heading) => heading.replace(/[*`]/g, "").trim().toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").replace(/\s/g, "-");
const anchors = (file) => read(file).replace(/^```[^]*?^```/gm, "").split("\n").filter((line) => /^#{1,6} /.test(line)).map((line) => anchorOf(line.replace(/^#+ /, "")));

test("every link from one file of the repository to another leads there", () => {
  const lost = FILES.flatMap((file) => [...read(file).replace(/^```[^]*?^```/gm, "").matchAll(/\]\(([^)\s]+)\)/g)].map((m) => m[1]).filter((to) => !/^(https?|mailto):/.test(to)).flatMap((to) => {
    const [name, anchor] = to.split("#");
    const target = name ? path.join(path.dirname(file), name) : file;
    if (!existsSync(path.join(ROOT, target))) return [`${file}: ${to}`];
    return anchor && !anchors(target).includes(anchor) ? [`${file}: ${to}, no such heading`] : [];
  }));
  assert.deepEqual(lost, []);
});

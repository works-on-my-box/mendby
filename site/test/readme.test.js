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

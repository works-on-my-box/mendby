// Where the page reads the city's data from: ?copy=<address> is for a local run only, so a link
// to the site online never shows another copy under its name.
import assert from "node:assert/strict";
import { test } from "node:test";
import { copyAddress } from "../public/js/open-violations.js";

const at = (address, copyBase = "https://copy.example/") => {
  const page = new URL(address);
  return copyAddress(new URL("/", page), copyBase, page);
};
const asking = (address) => `?copy=${encodeURIComponent(address)}`;

test("online the copy is the build's, whatever the address asks", () => {
  for (const asked of ["https://other.example/", "//other.example/", "http://127.0.0.1:9999/", "copy-2/", "https://copy.example/"]) {
    assert.equal(at(`https://mendby.example/${asking(asked)}&q=1`), "https://copy.example/", asked);
  }
  assert.equal(at("https://mendby.example/about.html"), "https://copy.example/");
  assert.equal(at(`https://mendby.example/${asking("https://other.example/")}`, "copy/"), "https://mendby.example/copy/");
  assert.equal(at(`https://localhost.example/${asking("https://other.example/")}`), "https://copy.example/");
});

test("on this computer ?copy= takes a copy on this computer, and nothing else", () => {
  for (const host of ["127.0.0.1", "localhost", "[::1]"]) {
    assert.equal(at(`http://${host}:18080/${asking("copy-today/")}`), `http://${host}:18080/copy-today/`);
    assert.equal(at(`http://${host}:18080/${asking("http://127.0.0.1:18095/")}`), "http://127.0.0.1:18095/");
    assert.equal(at(`http://${host}:18080/${asking("https://other.example/")}`), "https://copy.example/");
    assert.equal(at(`http://${host}:18080/`, "copy/"), `http://${host}:18080/copy/`);
  }
});

test("with no page, in the bridge or in Node, the copy is the build's", () => {
  assert.equal(copyAddress(new URL("https://mendby.example/"), "copy/", undefined), "https://mendby.example/copy/");
});

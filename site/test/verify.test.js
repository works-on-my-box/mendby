// The receipt check page's words (public/verify/words.js) on the kit's check (kit/verify/check.js),
// as the build serves them: the verdict of honest receipts and of forged ones, and the line for
// each state of a party's signature.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildSite } from "../build.mjs";
import { IDS, receipts } from "./receipts.js";

const OUT = fileURLToPath(new URL("../../dist/test-site-verify/", import.meta.url));
let checkReceipt, checkWords, made;

before(async () => {
  await buildSite({ out: OUT });
  ({ checkReceipt } = await import(pathToFileURL(path.join(OUT, "public/verify/check.js")).href));
  ({ checkWords } = await import(pathToFileURL(path.join(OUT, "public/verify/words.js")).href));
  made = await receipts();
});

const VERDICTS = {
  good: ["The receipt checks out.", "yes"],
  link: ["The visit follows from this receipt, and its answers are signed. Now compare its hash with the one in the contractor's window.", ""],
  unsigned: ["The visit follows from this receipt, but not every answer on it is signed.", ""],
  unread: ["The visit follows from this receipt. Its signatures could not be checked just now.", ""],
  platform: ["The visit follows from this receipt. This browser cannot check its signatures.", ""],
  "no-tenant": ["The visit follows from this receipt, but no tenant's answer is on it.", ""],
  "not-ours": ["The visit follows from this receipt, but the owner's terms on it are not the ones Mendby works with: a limit, the violation's deadline and a valid license.", ""],
  bad: ["The receipt does not check out: a signature on it does not fit.", "no"],
  refused: ["The receipt does not check out.", "no"],
};
const keysOf = (keys, down = []) => async (id) => {
  if (down.includes(id)) throw new Error("no answer");
  return keys[id] ?? null;
};
const states = (signatures) => signatures.filter((s) => s.answers).map((s) => `${s.party}=${s.state}${s.why ? `/${s.why}` : ""}${s.signs ? "/signs" : ""}`).join(" ");
// The page: the check with the keys of the partner sites, in the page's words.
const page = async (text, hash, options = {}) => {
  const result = await checkReceipt(text, hash, undefined, options);
  return { ...checkWords(result, text, options), result };
};

test("honest receipts stay as they were, and of the forged ones only those pass that no signature could show: the page, the page from a link, the terminal with keys and without", async () => {
  assert.equal(made.cases.length, 45);
  for (const { name, text, sha256, down, want } of made.cases) {
    const keysFor = keysOf(made.keys, down);
    const pasted = await page(text, sha256, { keysFor });
    assert.equal(states(pasted.result.signatures), want.states, name);
    assert.deepEqual([pasted.verdict, pasted.tone], VERDICTS[want.pasted], name);
    const link = await page(text, sha256, { keysFor, fromLink: true });
    assert.deepEqual([link.verdict, link.tone], VERDICTS[want.link], `${name}, from a link`);
    assert.equal(Number(!(await checkReceipt(text, sha256, undefined, { keysFor, named: IDS })).ok), want.named, `${name}, the terminal with the three parties named`);
    assert.equal(Number(!(await checkReceipt(text, sha256)).ok), want.none, `${name}, the terminal with no keys`);
  }
  assert.deepEqual(made.cases.filter((c) => c.want.pasted === "good").map((c) => c.name.split(" ")[0]), ["H0", "H1", "H2", "H5", "10", "11", "13b", "26", "38"]);
  // The kit's own receipts, with nothing signed, through the check with no keys.
  for (const { name, text, sha256 } of made.plain) {
    const check = await checkReceipt(text, sha256);
    assert.deepEqual([check.ok, check.verdict], [true, "The receipt checks out."], name);
    assert.match((await checkReceipt(text)).verdict, /^The choice follows from this receipt's data\. Paste the hash/, name);
  }
});

test("the sample receipt is checked with its own example keys by its hash, whatever the sites publish; a changed copy of it is not", async () => {
  const [{ text, sha256 }] = made.cases;
  const sample = { sha256, keys: made.keys };
  const keysFor = keysOf(made.otherKeys);
  const own = await page(text, sha256, { keysFor, sample });
  assert.deepEqual([own.verdict, own.tone, own.result.bySample], [...VERDICTS.good, true]);
  assert.ok(own.lines.includes("This sample is signed with the example keys of the source, which anyone can read: its signatures show how the check works, not who signed."));
  assert.ok(own.lines.includes("The check shows that the visit follows from the answers on the receipt, and that each answer is signed with one of the example keys that come with this sample."));
  assert.ok(own.lines.includes("Signed with the example key of Larkspur Repairs: this offer, dated Dec 7, 2026."), own.lines.join("\n"));
  assert.ok(own.lines.includes("Signed with the example key of the tenant's page: these answers, dated Dec 7, 2026."));
  assert.deepEqual([(await page(text, sha256, { keysFor, sample, fromLink: true })).verdict], [VERDICTS.link[0]]);
  // Any other receipt signed with the same keys is checked with the keys of the sites.
  const other = made.cases.find((c) => c.name.startsWith("H5"));
  const forged = await page(other.text, other.sha256, { keysFor, sample });
  assert.deepEqual([forged.verdict, forged.tone, forged.result.bySample], [...VERDICTS.bad, false]);
  assert.ok(!forged.lines.some((l) => /example key/.test(l)));
});

// The page on an honest receipt with the signatures' states given: what it says of each.
const said = async (list, { text = made.cases[0].text, bySample = false } = {}) => {
  const { sha256 } = made.cases[0];
  const result = await checkReceipt(text, sha256, undefined, { keysFor: keysOf(made.keys) });
  const full = list.map((s) => ({ answers: true, ...s }));
  return checkWords({ ...result, bySample, signatures: full }, text, {});
};

test("each state of a signature has its line, a contractor's and the tenant's", async () => {
  const dates = { day: "2026-12-23", validUntil: "2026-12-25" };
  const lark = { party: "larkspur" }, door = { party: "tenant-door" };
  const LINES = [
    [{ ...lark, state: "signed", ...dates }, "Signed: a key of the site of Larkspur Repairs signed this offer, dated Dec 23, 2026."],
    [{ ...door, state: "signed", ...dates }, "Signed: a key of the tenant's page signed these answers, dated Dec 23, 2026."],
    [{ ...lark, state: "unsigned", signs: true }, "Not signed: the site of Larkspur Repairs signs its offers, and this one carries no signature. Nothing shows that the site gave it."],
    [{ ...door, state: "unsigned", signs: true }, "Not signed: the tenant's page signs its answers, and these carry no signature. Nothing shows that the page gave them."],
    [{ ...lark, state: "unsigned", why: "unread" }, "Not signed: this offer of Larkspur Repairs carries no signature. The key file of its site could not be read just now."],
    [{ ...door, state: "unsigned", why: "unread" }, "Not signed: these answers of the tenant's page carry no signature. Its key file could not be read just now."],
    [{ party: "acme", state: "unsigned", signs: false }, 'Not signed: nothing shows who gave the terms of "acme".'],
    [{ party: "acme", state: "unchecked", why: "no-site", ...dates }, 'Not checked: this site does not know a party "acme", so it has no key to check its signature with.'],
    [{ ...lark, state: "unchecked", why: "unread", ...dates }, "Not checked: the key file of the site of Larkspur Repairs could not be read just now. Load this page again to try once more."],
    [{ ...door, state: "unchecked", why: "unread", ...dates }, "Not checked: the key file of the tenant's page could not be read just now. Load this page again to try once more."],
    [{ ...lark, state: "bad", why: "format" }, "What the site of Larkspur Repairs signed is not a statement of terms."],
    [{ ...door, state: "bad", why: "format" }, "What the tenant's page signed is not a statement of terms."],
    [{ ...lark, state: "bad", why: "signature", ...dates }, "The signature on the offer of Larkspur Repairs does not fit: no key that its site publishes made it."],
    [{ ...door, state: "bad", why: "signature", ...dates }, "The signature on the tenant's answers does not fit: no key that the tenant's page publishes made it."],
    [{ ...lark, state: "bad", why: "party", ...dates }, "The signed statement next to the offer of Larkspur Repairs is another party's."],
    [{ ...door, state: "bad", why: "party", ...dates }, "The signed statement next to the tenant's answers is another party's."],
    [{ ...lark, state: "bad", why: "sample", ...dates }, "The receipt and the signed statement of Larkspur Repairs disagree on whether it is a sample site."],
    [{ ...door, state: "bad", why: "sample", ...dates }, "The receipt and the signed statement of the tenant's page disagree on whether it is a sample page."],
    [{ ...lark, state: "bad", why: "terms", ...dates }, "The receipt gives other terms for Larkspur Repairs than its site signed."],
    [{ ...door, state: "bad", why: "terms", ...dates }, "The receipt gives other answers than the tenant's page signed."],
    [{ ...lark, state: "bad", why: "licence", ...dates }, "The receipt gives Larkspur Repairs another license number than the one its site signed."],
    [{ ...lark, state: "bad", why: "about", ...dates }, "The site of Larkspur Repairs signed this offer for other work, another borough or another deadline than this receipt names."],
    [{ ...lark, state: "bad", why: "day", ...dates }, "The offer of Larkspur Repairs is dated Dec 23, 2026 and holds to Dec 25, 2026, and the receipt is of Dec 7, 2026."],
    [{ ...door, state: "bad", why: "day", day: "2026-12-21", validUntil: "2026-12-21" }, "The tenant's answers are dated Dec 21, 2026 and hold for that day only, and the receipt is of Dec 7, 2026."],
    // An id the site does not know is quoted, never named as a partner or as the tenant's page.
    [{ party: "acme", state: "bad", why: "terms", ...dates }, 'The receipt gives other terms for "acme" than its site signed.'],
  ];
  const seen = new Set();
  for (const [state, line] of LINES) {
    const { lines } = await said([state]);
    assert.equal(lines.filter((l) => l === line).length, 1, `${line}\n  not in\n${lines.join("\n")}`);
    seen.add(line);
  }
  assert.equal(seen.size, LINES.length);
  const platform = await said([{ ...lark, state: "unchecked", why: "platform", ...dates }, { ...door, state: "unchecked", why: "platform", ...dates }]);
  assert.equal(platform.lines.filter((l) => l === "This browser cannot check signatures. Open this page in a current browser to check them.").length, 1, "once, not for each party");
  // The owner gives no offer and no answer: nothing is said of its signature.
  assert.ok(!(await said([{ party: "owner", state: "unsigned", signs: false, answers: false }])).lines.some((l) => /owner/.test(l)));
});

test("the sentence under \"The visit follows…\": what the signatures show, all, none or some of them", async () => {
  const signed = { state: "signed", day: "2026-12-07", validUntil: "2026-12-09" };
  const under = async (list, options) => {
    const { lines } = await said(list, options);
    return lines[lines.indexOf("The visit follows from the receipt's own data: yes") + 1];
  };
  const all = [{ party: "larkspur", ...signed }, { party: "tenant-door", ...signed }];
  assert.equal(await under(all), "The check shows that the visit follows from the answers on the receipt, and that each answer is signed with a key its site publishes now.");
  assert.equal(await under(all, { bySample: true }), "The check shows that the visit follows from the answers on the receipt, and that each answer is signed with one of the example keys that come with this sample.");
  assert.equal(await under([{ party: "larkspur", state: "unsigned", signs: true }, { party: "owner", state: "unsigned", signs: false, answers: false }]),
    "The check shows that the visit follows from the answers on the receipt. It does not prove who gave them.");
  assert.equal(await under([all[0], { party: "tenant-door", state: "unsigned", signs: true }]),
    "The check shows that the visit follows from the answers on the receipt. Who gave them is shown only for the signed ones.");
});

test("what no signature shows is said too: a licence's status, a contractor that is not on the receipt, and the samples by the site's own list", async () => {
  const read = async (name) => {
    const c = made.cases.find((x) => x.name.startsWith(`${name} `));
    return page(c.text, c.sha256, { keysFor: keysOf(made.keys, c.down) });
  };
  const STATUS = "The license status on the receipt is not signed, and this check does not look it up again.";
  const absent = (names) => `Not on this receipt: ${names}. A receipt names the offers that were taken and were within the owner's limit. An answer left off a receipt leaves no trace on it.`;
  const whole = await read("H0");
  assert.ok(whole.lines.includes(STATUS));
  assert.ok(!whole.lines.some((l) => /^Not on this receipt|^No tenant's answer/.test(l)));
  const { text, sha256 } = made.cases[0];
  const bare = JSON.parse(text);
  for (const p of bare.parties) for (const t of p.terms) delete t.credential;
  assert.ok(!(await page(JSON.stringify(bare), sha256, { keysFor: keysOf(made.keys) })).lines.includes(STATUS), "no licence on the receipt, no word of its status");
  assert.ok((await read("11")).lines.includes(absent("Thriftwell Repairs")));
  assert.ok((await read("26")).lines.includes(absent("Thriftwell Repairs")), "an entry with its offer taken out");
  assert.ok((await read("5")).lines.includes(absent("Larkspur Repairs and Thriftwell Repairs")));
  // The marks taken off: the site knows its own samples, and says so first as before.
  const unmarked = await read("12");
  assert.equal(unmarked.lines[0], "This receipt is from Mendby's partner sandbox: Larkspur Repairs, Thriftwell Repairs and the tenant are sample sites. "
    + "No real company or household gave these answers, and no one is coming.");
  assert.ok(unmarked.lines.some((l) => /^On the receipt: a visit by Thriftwell Repairs \(sample site\) on /.test(l)), unmarked.lines.join("\n"));
  // The violation wiped from the subject does not pass for one of the whole building.
  const gone = JSON.parse(made.cases.find((c) => c.name.startsWith("9 ")).text);
  delete gone.subject.violation;
  const { sha256: hash } = await checkReceipt(JSON.stringify(gone));
  assert.deepEqual((({ verdict, tone }) => [verdict, tone])(await page(JSON.stringify(gone), hash, { keysFor: keysOf(made.keys) })), VERDICTS["no-tenant"]);
});

test("the owner's terms are the first thing the page looks at: with no tenant's answer, with no hash given, and the sample by its hash", async () => {
  const keysFor = keysOf(made.keys);
  const issue = async (name, change) => {
    const receipt = JSON.parse(made.cases.find((c) => c.name.startsWith(`${name} `)).text);
    change(receipt, (id) => receipt.parties.find((p) => p.id === id));
    const text = JSON.stringify(receipt);
    return { text, sha256: (await checkReceipt(text)).sha256 };
  };
  const both = await issue("9", (r, of) => { of("owner").terms = of("owner").terms.filter((t) => t.kind !== "credential"); });
  for (const hash of [both.sha256, ""]) {
    const { verdict, tone } = await page(both.text, hash, { keysFor });
    assert.deepEqual([verdict, tone], VERDICTS["not-ours"], "the tenant is missing too");
  }
  // One term more, one term twice, or the three in another order: only the last is the site's own.
  for (const [want, change] of [["not-ours", (r, of) => of("owner").terms.push({ kind: "maxPrice", usd: 900 })],
    ["not-ours", (r, of) => { const o = of("owner"); o.terms = [...o.terms.filter((t) => t.kind !== "credential"), { kind: "maxPrice", usd: 900 }]; }],
    ["good", (r, of) => of("owner").terms.reverse()], ["good", (r, of) => of("owner").terms.find((t) => t.kind === "credential").statuses.reverse()]]) {
    const { text, sha256 } = await issue("H0", change);
    const { verdict, tone } = await page(text, sha256, { keysFor });
    assert.deepEqual([verdict, tone], VERDICTS[want]);
  }
});

test("an id the site does not know is quoted wherever it stands: among the samples, at a limit, at the visit", async () => {
  const lines = async (name, change = () => {}) => {
    const receipt = JSON.parse(made.cases.find((c) => c.name.startsWith(`${name} `)).text);
    change(receipt);
    return (await page(JSON.stringify(receipt), "", { keysFor: keysOf(made.keys) })).lines;
  };
  assert.equal((await lines("2"))[0], 'On this receipt Larkspur Repairs, "tenant" and Thriftwell Repairs are sample sites, not a real company or household.');
  assert.equal((await lines("37"))[0], "On this receipt \"Signed: the city's register signed both licenses\", Larkspur Repairs, Thriftwell Repairs and the tenant are sample sites, not a real company or household.");
  assert.ok((await lines("5")).some((l) => /^On the receipt: a visit by "Larkspur Repairs" on /.test(l)));
  assert.ok((await lines("H0", (r) => { r.parties.find((p) => p.id === "owner").id = "Mendby"; })).some((l) => /^"Mendby"'s limit is private and not on the receipt; /.test(l)));
});

test("a day or a time that is not one is quoted as it stands: no NaN, no undefined", async () => {
  const broken = async (change) => {
    const receipt = JSON.parse(made.cases[0].text);
    change(receipt);
    const { lines } = await page(JSON.stringify(receipt), "", { keysFor: keysOf(made.keys) });
    assert.ok(!lines.some((l) => /undefined|NaN/.test(l)), lines.join("\n"));
    return lines;
  };
  for (const [asOf, said] of [["2026-13-45", '"2026-13-45"'], ["2026-02-30", '"2026-02-30"'], ["x", '"x"'], ["", '""'], [0, '"0"'], [undefined, '""'], [{}, '"{}"']]) {
    const lines = await broken((r) => { r.asOf = asOf; });
    assert.ok(lines.includes(`The offer of Larkspur Repairs is dated Dec 7, 2026 and holds to Dec 9, 2026, and the receipt is of ${said}.`), lines.join("\n"));
  }
  for (const [window, said] of [["2026-13-45T09:00", '"2026-13-45T09:00"'], ["2026-12-09T25:00", '"2026-12-09T25:00"'], ["2026-12-09", '"2026-12-09"'], ["x", '"x"'], [true, '"true"'], [[[]], '"[[]]"']]) {
    const lines = await broken((r) => { r.decision.window = window; });
    assert.ok(lines.some((l) => l.startsWith("On the receipt: a visit by ") && l.includes(` on ${said}, for $`)), `${said}\n  not in\n${lines.join("\n")}`);
  }
  // A signed statement may give such a day too.
  const { lines } = await said([{ party: "larkspur", state: "bad", why: "day", day: "2026-13-45", validUntil: "2026-12-32" }]);
  assert.ok(lines.includes('The offer of Larkspur Repairs is dated "2026-13-45" and holds to "2026-12-32", and the receipt is of Dec 7, 2026.'), lines.join("\n"));
});

test("a receipt too large to check is refused before anything in it is worked out", async () => {
  const { verdict, tone, lines } = await page(made.cases[0].text.padEnd(65_537), "", { keysFor: keysOf(made.keys) });
  assert.deepEqual([[verdict, tone], lines], [VERDICTS.refused, ["This receipt is too large to check."]]);
  assert.equal((await page(made.cases[0].text.padEnd(65_536), made.cases[0].sha256, { keysFor: keysOf(made.keys) })).tone, "yes");
});

test("what nobody signs is said in the same words on the check page and in the README, and the README says to record the example run again", async () => {
  const NOBODY = "Nobody signs the address, the violation, the owner's terms or the license status: someone who edits a receipt can change them and the signatures still fit.";
  const html = await readFile(path.join(OUT, "public/verify/index.html"), "utf8");
  const readme = await readFile(new URL("../../README.md", import.meta.url), "utf8");
  assert.ok(/<p class="verify-how">([^<]*)<\/p>/.exec(html)[1].includes(NOBODY));
  assert.ok(readme.includes(NOBODY));
  assert.match(readme, /it is never told the address\. The tenant's page signs its yes and no for the times, and nothing about the apartment or the violation\. Nobody signs /);
  for (const text of [html, readme]) assert.doesNotMatch(text, /Nobody signs the license status/);
  assert.ok(readme.includes("make each site's own signing key with `node parties/make-key.mjs ../mendby-private/<id>`. The example run is signed with the keys of our sites: "
    + "record it again with `--party-keys` ([site/README.md](site/README.md)), or its receipt does not check out on your copy."));
});

test("no hash given, a hash of another receipt, another format, and what is no receipt at all", async () => {
  const [{ text, sha256 }, whole] = made.cases;
  const keysFor = keysOf(made.keys);
  const noHash = await page(text, "", { keysFor });
  assert.deepEqual([noHash.verdict, noHash.tone], ["The choice follows from this receipt's data. Paste the hash you were shown to check that it is the same receipt.", ""]);
  const oddDecision = JSON.stringify({ ...JSON.parse(text), decision: { party: { toString: 1 }, window: 5, usd: {} } });
  for (const [name, args] of Object.entries({ "another hash": [text, whole.sha256], "another format": [text.replace("accord-receipt/1", "accord-receipt/2"), ""],
    "not JSON": ["{", sha256], "a list": ["[]", ""], "not a hash": [text, "abc"], "a number JSON takes and a receipt cannot": [text.replace('"usd":310', '"usd":1e999'), ""],
    "a decision that is not one": [oddDecision, ""] })) {
    const r = await page(args[0], args[1], { keysFor });
    assert.deepEqual([r.verdict, r.tone], VERDICTS.refused, name);
    assert.ok(r.lines.length > 0, `${name}: a line says why`);
  }
});

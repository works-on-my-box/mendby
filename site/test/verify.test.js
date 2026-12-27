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
let checkReceipt, checkWords, checkBooking, made, visit;

before(async () => {
  await buildSite({ out: OUT });
  const built = (file) => import(pathToFileURL(path.join(OUT, "public", file)).href);
  ({ checkReceipt, checkBooking } = await built("verify/check.js"));
  ({ checkWords } = await built("verify/words.js"));
  visit = { bookedStatement: (await built("js/offer-line.js")).bookedStatement, wholeBuilding: (await built("js/nyc-copy.js")).wholeBuilding };
  made = await receipts();
});

const VERDICTS = {
  good: ["The receipt checks out.", "yes"],
  link: ["The visit follows from this receipt, and each site signed its own answer. Nobody has signed the address and the violation on it yet: a booking signed by the contractor's site covers them.", ""],
  booked: ["The receipt checks out, and the contractor's site signed the booking for it.", "yes"],
  "other-booking": ["The booking next to this receipt is for another receipt, visit or address.", "no"],
  "stranger-booking": ["The booking next to this receipt is not signed by its contractor's site.", "no"],
  "no-booking": ["What came next to this receipt is not a signed booking.", "no"],
  unsigned: ["The visit follows from this receipt, but not every answer on it is signed.", ""],
  unread: ["The visit follows from this receipt. Its signatures could not be checked just now.", ""],
  platform: ["The visit follows from this receipt. This browser cannot check its signatures.", ""],
  "no-tenant": ["The visit follows from this receipt, but no tenant's answer is on it.", ""],
  "not-ours": ["The visit follows from this receipt, but the owner's terms on it are not the ones Mendby works with: a limit, the violation's deadline and a valid license.", ""],
  "not-late": ["The owner's terms name no deadline: on this receipt's data a visit by Dec 18, 2026 was possible; Mendby allows a late visit only when none is.", ""],
  "no-length": ["The visit follows from this receipt, but an offer on it does not say how long the visit takes. Mendby takes no such offer.", ""],
  "no-door-length": ["The visit follows from this receipt, but the tenant's answer on it does not say how long a visit its yes covers. Mendby takes no such answer.", ""],
  earlier: ["This receipt is of an earlier form: its contractors signed a kind of work, not the city's order.", ""],
  "no-order": ["This receipt does not show what was priced: the signed offer of Thriftwell Repairs names no city order.", "no"],
  "no-order-other": ["This receipt does not show what was priced: the signed offer of Larkspur Repairs names no city order.", "no"],
  "not-priced": ["This receipt does not show what was priced: the offer of Thriftwell Repairs on it is not signed.", "no"],
  bad: ["The receipt does not check out: a signature on it does not fit.", "no"],
  refused: ["The receipt does not check out.", "no"],
};
const keysOf = (keys, down = []) => async (id) => {
  if (down.includes(id)) throw new Error("no answer");
  return keys[id] ?? null;
};
const states = (signatures) => signatures.filter((s) => s.answers).map((s) => `${s.party}=${s.state}${s.why ? `/${s.why}` : ""}${s.signs ? "/signs" : ""}`).join(" ");
// The page: the check with the keys of the partner sites, in the page's words. The city's record has the violation as the
// receipt says, and no register was read; what the page looks up there, and what it says of that, is in verify-records.test.js.
const ORDER = "REPAIR THE BROKEN OR DEFECTIVE PLASTERED SURFACES AND PAINT IN A UNIFORM COLOR THE CEILING IN THE BATHROOM";
const CITY = { class: "B", order: ORDER, text: `§ 27-2005 ADM CODE ${ORDER} LOCATED AT APT 11E, 11th STORY`, status: "NOV SENT OUT", certifyBy: "2027-01-01" };
const FOUND = { place: { state: "same", date: "2026-12-23", address: "100 SAMPLE STREET, Brooklyn 11201", apartment: "11E", due: null, city: CITY }, licenses: [] };
const page = async (text, hash, options = {}) => {
  const result = await checkReceipt(text, hash, undefined, options);
  return { ...allLines(checkWords(result, text, { records: FOUND, ...options })), result };
};
// lines: every line of the page, the ones under the verdict (shown) and then the ones under Details.
const allLines = (words) => ({ ...words, shown: words.lines, lines: [...words.lines, ...words.more] });

test("honest receipts stay as they were, and of the forged ones only those pass that no signature could show: the page, the page from a link, the terminal with keys and without", async () => {
  assert.equal(made.cases.length, 60);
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
  assert.deepEqual(made.cases.filter((c) => c.want.pasted === "good").map((c) => c.name.split(" ")[0]), ["H0", "H1", "H2", "H5", "10", "11", "13b", "26", "30", "38", "40", "41", "41b", "41c"]);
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
  return allLines(checkWords({ ...result, bySample, signatures: full }, text, {}));
};

test("each state of a signature has its line, a contractor's and the tenant's", async () => {
  const dates = { day: "2026-12-23", validUntil: "2026-12-25" };
  const lark = { party: "larkspur" }, door = { party: "tenant-door" };
  const LINES = [
    [{ ...lark, state: "signed", ...dates }, "Signed: a key of the site of Larkspur Repairs signed this offer, dated Dec 23, 2026: one visit of 4 hours that finishes the work."],
    [{ ...door, state: "signed", ...dates }, "Signed: a key of the tenant's page signed these answers, dated Dec 23, 2026, for visits of up to 4 hours."],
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
  assert.deepEqual((await said([{ party: "owner", state: "unsigned", signs: false, answers: false }])).lines, (await said([])).lines);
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
  // What the registers say of it is looked up on the page (verify-records.test.js); here nothing was read.
  const STATUS = "The license status on the receipt is not signed, and the register could not be read just now to look it up again.";
  const absent = (names) => `Not on this receipt: ${names}. A receipt names the offers that were taken and were within the owner's limit, or cost no more than the offer the owner chose. An answer left off a receipt leaves no trace on it.`;
  // Two of this site's three contractors are on it.
  const whole = await read("H0");
  assert.ok(whole.lines.includes(STATUS));
  assert.ok(whole.lines.includes(absent("Tamarack Repairs")));
  assert.ok(!whole.lines.some((l) => /^No tenant's answer/.test(l)));
  const { text, sha256 } = made.cases[0];
  const all = JSON.parse(text);
  const third = structuredClone(all.parties.find((p) => p.id === "larkspur"));
  all.parties.push({ ...third, id: "tamarack", terms: third.terms.map((t) => ({ ...t, id: "TM-000000000000" })) });
  assert.ok(!(await page(JSON.stringify(all), sha256, { keysFor: keysOf(made.keys) })).lines.some((l) => /^Not on this receipt/.test(l)), "all three on it");
  const bare = JSON.parse(text);
  for (const p of bare.parties) for (const t of p.terms) delete t.credential;
  assert.ok(!(await page(JSON.stringify(bare), sha256, { keysFor: keysOf(made.keys) })).lines.includes(STATUS), "no licence on the receipt, no word of its status");
  assert.ok((await read("11")).lines.includes(absent("Tamarack Repairs and Thriftwell Repairs")));
  assert.ok((await read("26")).lines.includes(absent("Tamarack Repairs and Thriftwell Repairs")), "an entry with its offer taken out");
  assert.ok((await read("5")).lines.includes(absent("Larkspur Repairs, Tamarack Repairs and Thriftwell Repairs")));
  // The marks taken off: the site knows its own samples, and says so right after the four lines, as before.
  const unmarked = await read("12");
  assert.equal(unmarked.shown[unmarked.shown.findIndex((l) => l.startsWith("Signed: ")) + 1], "This receipt is from Mendby's partner sandbox: Larkspur Repairs, Thriftwell Repairs and the tenant are sample sites. "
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

test("a receipt of a visit after the deadline, which the owner took: the check says that none on it could finish the work in time, under every verdict that is not red", async () => {
  const LATE = "The owner's terms name no deadline: on this receipt's data no visit could finish the work by Dec 7, 2026; the visit on it is the earliest after that date among the offers on this receipt.";
  const receipt = caseOf("30");
  const about = ({ lines }) => lines.filter((l) => /^The owner's terms name no deadline/.test(l));
  const booked = await made.sign(receipt);
  for (const [said, want] of [[await page(receipt.text, receipt.sha256, { keysFor: keysOf(made.keys) }), "good"], [await page(receipt.text, receipt.sha256, { keysFor: keysOf(made.keys), fromLink: true }), "link"],
    [await page(receipt.text, receipt.sha256, { keysFor: keysOf(made.keys, ["larkspur"]) }), "unread"], [await withBooking(receipt, booked, { fromLink: true }), "booked"]]) {
    isVerdict(said, want, "30");
    assert.deepEqual(about(said), [LATE], want);
  }
  // With a second visit on an offer the first to come is not always the first to finish.
  const second = (window) => edited(receipt, (r) => {
    const larkspur = r.parties.find((p) => p.id === "larkspur");
    delete larkspur.signed;
    Object.assign(larkspur.terms[0], { finishDays: 5, windows: [window] });
  });
  for (const [window, words] of [["2026-12-08T08:00", "the one that finishes the work first"], ["2026-12-10T08:00", "the earliest"]]) {
    const { text, sha256 } = await second(window);
    assert.deepEqual(about(await page(text, sha256, { keysFor: keysOf(made.keys) })), [LATE.replace("the earliest", words)], window);
  }
  // Where the verdict says it, no line does; a red receipt, one that is not ours and one with a deadline have no word of it.
  for (const name of ["30b", "30c", "30d", "H0", "31", "28"]) {
    const { text, sha256 } = caseOf(name);
    assert.deepEqual(about(await page(text, sha256, { keysFor: keysOf(made.keys) })), [], name);
  }
  const red = await edited(receipt, (r) => { r.parties.find((p) => p.id === "larkspur").terms[0].usd = 95; });
  assert.deepEqual(about(await page(red.text, red.sha256, { keysFor: keysOf(made.keys) })), []);
});

test("how long the visit takes, in the visit's line and under each signature; an hour count that is none adds nothing", async () => {
  const lines = async (name, change = () => {}) => {
    const receipt = JSON.parse(made.cases.find((c) => c.name.startsWith(`${name} `)).text);
    change((id) => receipt.parties.find((p) => p.id === id).terms[0], receipt);
    return (await page(JSON.stringify(receipt), "", { keysFor: keysOf(made.keys) })).lines.map((l) => l.replaceAll("\u00a0", " "));
  };
  const has = (list, line) => assert.equal(list.filter((l) => l === line).length, 1, `${line}\n  not in\n${list.join("\n")}`);
  const VISIT = "On the receipt: a visit by Thriftwell Repairs (sample site) on Tue Dec 8, 2026, 1 PM";
  const honest = await lines("H0");
  has(honest, `${VISIT} to 3 PM, for $225.`);
  has(honest, "Signed: a key of the site of Thriftwell Repairs signed this offer, dated Dec 7, 2026: one visit of 2 hours that finishes the work.");
  has(honest, "Signed: a key of the tenant's page signed these answers, dated Dec 7, 2026, for visits of up to 4 hours.");
  // Signed without the hours, or with no word of when the work is finished: the line says that it is signed, and no more.
  for (const name of ["39", "40"]) has(await lines(name), "Signed: a key of the site of Larkspur Repairs signed this offer, dated Dec 7, 2026.");
  has(await lines("41"), "Signed: a key of the site of Thriftwell Repairs signed this offer, dated Dec 7, 2026: a first visit of 2 hours; the work is finished 2 days later, on a second visit.");
  has(await lines("42"), "Signed: a key of the tenant's page signed these answers, dated Dec 7, 2026.");
  has(await lines("43"), "The receipt gives other terms for Thriftwell Repairs than its site signed.");
  for (const hours of [undefined, 0, -1, 2.5, 1e300, "2", null, {}]) has(await lines("H0", (term) => { term("thriftwell").hours = hours; }), `${VISIT}, for $225.`);
  // The visit that the check would pick has its own offer's hours.
  const other = await lines("H0", (term, r) => { r.decision.window = "2026-12-09T13:00"; });
  has(other, "The check picks: a visit by Thriftwell Repairs (sample site) on Tue Dec 8, 2026, 1 PM to 3 PM, for $225.");
});

test("a picked visit that is the first of two: the check says that the second one is not booked and that the tenant was not asked about it", async () => {
  const SECOND = "Second visit: not booked here, and the tenant was not asked about it. Thriftwell Repairs agrees its time with the tenant at the first visit.";
  const NO_DOOR = "Second visit: not booked here. Thriftwell Repairs agrees its time at the first visit.";
  const DETAIL = "By that offer the work is finished 2 days after the day of that slot. No later visit is on this receipt: a yes on it is for the slot it names only.";
  const about = ({ lines }) => lines.filter((l) => /second visit/i.test(l) && !l.startsWith("Signed: "));
  for (const [name, line, day] of [["41b", SECOND, "Tue Dec 8, 2026, 1\u00a0PM to 3\u00a0PM"], ["41c", NO_DOOR, "Tue Dec 8, 2026, 9\u00a0AM to 11\u00a0AM"]]) {
    const receipt = caseOf(name);
    const booked = await made.sign(receipt);
    for (const said of [await page(receipt.text, receipt.sha256, { keysFor: keysOf(made.keys) }), await page(receipt.text, receipt.sha256, { keysFor: keysOf(made.keys), fromLink: true }), await withBooking(receipt, booked, { fromLink: true })]) {
      assert.deepEqual(about(said), [line], name);
      assert.ok(said.shown.includes(line), "never folded");
      assert.ok(said.shown.includes(`Visit: the first of two, ${day}; by the contractor's offer the work is finished on Dec 10, 2026, 8 days before the city's date to correct, Dec 18, 2026.`), said.shown.join("\n"));
      assert.equal(said.more.at(-1), `On the receipt: a visit by Thriftwell Repairs (sample site) on ${day}, for $225.`);
      assert.equal(said.result.lines.filter((l) => l === DETAIL).length, 1, said.result.lines.join("\n"));
    }
    isVerdict(await withBooking(receipt, booked, { fromLink: true }), "booked", name);
  }
  // One day later is one day.
  const one = await edited(caseOf("41b"), (r) => { r.parties.find((p) => p.id === "thriftwell").terms[0].finishDays = 1; r.decision.deadlines[0].spareDays += 1; });
  assert.ok((await checkReceipt(one.text)).lines.includes(DETAIL.replace("2 days", "1 day")));
  // An offer with a second visit that is not the picked one, one visit that finishes the work, and days written in by hand: nothing is said of a second visit.
  for (const receipt of [caseOf("41"), caseOf("H0"), caseOf("40"), await edited(caseOf("H2"), (r) => { r.parties.find((p) => p.id === "thriftwell").terms[0].finishDays = 2; })]) {
    assert.deepEqual(about(await page(receipt.text, receipt.sha256, { keysFor: keysOf(made.keys) })), [], receipt.name ?? "by hand");
  }
});

test("an id the site does not know is quoted wherever it stands: among the samples, at a limit, at the visit", async () => {
  const lines = async (name, change = () => {}) => {
    const receipt = JSON.parse(made.cases.find((c) => c.name.startsWith(`${name} `)).text);
    change(receipt);
    return (await page(JSON.stringify(receipt), "", { keysFor: keysOf(made.keys) })).lines;
  };
  assert.equal((await lines("2"))[5], 'On this receipt Larkspur Repairs, "tenant" and Thriftwell Repairs are sample sites, not a real company or household.');
  assert.equal((await lines("37"))[5], "On this receipt \"Signed: the city's register signed both licenses\", Larkspur Repairs, Thriftwell Repairs and the tenant are sample sites, not a real company or household.");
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

const caseOf = (name) => made.cases.find((c) => c.name.startsWith(`${name} `));
// The page on a receipt with a booking next to it, the booking's text as its file gives it.
const withBooking = ({ text, sha256 }, booking, { hash = sha256, down, keys = made.keys, ...options } = {}) =>
  page(text, hash, { keysFor: keysOf(keys, down), ...options, booking: { text: booking, ...visit } });
const NOT_SIGNED_YET = "Nobody has signed the address and the violation on this receipt yet: a booking signed by the contractor's site covers them.";
const isVerdict = ({ verdict, tone, lines }, want, name) => assert.deepEqual([verdict, tone], VERDICTS[want], `${name}\n${lines.join("\n")}`);
// The same receipt with something changed in it and its hash worked out again, as anybody can write one.
const edited = async (receipt, change) => {
  const r = JSON.parse(receipt.text);
  change(r);
  const text = JSON.stringify(r);
  return { text, sha256: (await checkReceipt(text)).sha256 };
};

test("the first line says what the receipt is for: the address, the place and the violation, as the owner's site wrote them where the city's record was not compared", async () => {
  const records = { place: { state: "unread" }, licenses: [] };
  const first = async (change = () => {}) => {
    const { text } = await edited(caseOf("H0"), change);
    return (await page(text, "", { keysFor: keysOf(made.keys), records })).shown.find((l) => l.startsWith("For: "));
  };
  const IT = "For: 100 SAMPLE STREET, Brooklyn 11201";
  const BY = "as the owner's site wrote it.";
  assert.equal(await first(), `${IT} · apartment 11E · violation 17000001, ${BY}`);
  for (const [apartment, place] of [["BLDG", "common parts of the building"], ["", "common parts of the building"], [null, "common parts of the building"], ["2NDFLO", "2nd floor"], ["BASEME", "basement"], [5, '"5"']]) {
    assert.equal(await first((r) => { r.subject.violation.apartment = apartment; }), `${IT} · ${place} · violation 17000001, ${BY}`);
  }
  assert.equal(await first((r) => { delete r.subject.building; }), `For: no address · apartment 11E · violation 17000001, ${BY}`);
  assert.equal(await first((r) => { delete r.subject.violation; }), `${IT} · no violation, ${BY}`);
  assert.equal(await first((r) => { r.subject.building.address = "1 WALL\u202e STREET\n"; }), `For: 1 WALL\ufffd STREET\ufffd · apartment 11E · violation 17000001, ${BY}`);
  for (const change of [(r) => { r.subject = {}; }, (r) => { delete r.subject; }, (r) => { r.subject = null; }]) assert.equal(await first(change), "For: this receipt names no address and no violation.");
});

test("under the verdict of every receipt stand the same four lines, with the city's order under the contractor's, after the reasons of a red one; what a visitor has to know before trusting it is never folded, and what is folded fits", async () => {
  const FOUR = [/^For: /, /^Visit: /, /^Contractor: /, /^The city's order, by this site's copy of Dec 23, 2026: “REPAIR THE BROKEN .* BATHROOM”$/, /^Signed: /];
  // Whatever is not simply as it should be: against the receipt, or not shown.
  const WARNS = /not signed|Not signed|Not checked|not checked|does not fit|not fit|does not match|could not be read|cannot check|[Nn]obody has signed|other terms|other answers|another|sample sites|sample site,|example keys of|Second visit|no deadline|Not on this receipt|may have changed|No tenant's answer|came in the same link|No hash|data: no$|shown: no,|The check picks|not complete|no visit fits/;
  const FITS = /^(The license status on the receipt is not signed\. Looked up again|The check shows that the visit follows from the answers on the receipt\. )/; // the caution in these stands in lines of its own
  let red = 0;
  for (const c of made.cases) {
    const booked = c.want.pasted === "good" ? await made.sign(c) : null;
    for (const [how, said] of Object.entries({ pasted: await page(c.text, c.sha256, { keysFor: keysOf(made.keys, c.down) }), "from a link": await page(c.text, c.sha256, { keysFor: keysOf(made.keys, c.down), fromLink: true }),
      "no hash": await page(c.text, "", { keysFor: keysOf(made.keys, c.down) }), "another hash": await page(c.text, "0".repeat(64), { keysFor: keysOf(made.keys, c.down) }), ...(booked && { booked: await withBooking(c, booked, { fromLink: true }) }) })) {
      const name = `${c.name}, ${how}\n${said.shown.join("\n")}`;
      const at = said.shown.findIndex((l) => FOUR[0].test(l));
      FOUR.forEach((re, i) => assert.match(said.shown[at + i], re, name));
      for (const re of FOUR) assert.equal(said.shown.filter((l) => re.test(l)).length, 1, name);
      // Reasons stand first, and only a red receipt has any; it has one at least under its verdict, or the verdict is the reason.
      if (said.tone === "no") red += 1;
      else assert.equal(at, 0, name);
      if (said.tone === "no" && VERDICTS.refused[0] === said.verdict) assert.ok(at > 0, name);
      for (const line of said.more) assert.ok(!WARNS.test(line) || FITS.test(line), `folded: ${line}\n${name}`);
      assert.ok(said.shown.some((l) => /sample sites?[.,]/.test(l)), `the samples: ${name}`);
      assert.ok(!said.more.some((l) => FOUR[0].test(l)) && !/undefined|NaN|null/.test(said.shown.join("\n")), name);
    }
  }
  assert.ok(red > 100, `${red} red ones`);
  // An honest booked visit: the four lines and that all of it is a sample, and one contractor that gave no offer.
  const said = await withBooking(caseOf("H0"), await made.book(caseOf("H0")), { fromLink: true });
  assert.deepEqual(said.shown.map((l) => l.replaceAll("\u00a0", " ")), [
    "For: 100 SAMPLE STREET, Brooklyn 11201 · apartment 11E · violation 17000001, as in the city's record (copy of Dec 23, 2026).",
    "Visit: Tue Dec 8, 2026, 1 PM to 3 PM, 10 days before the city's date to correct, Dec 18, 2026.",
    "Contractor: Thriftwell Repairs priced the city's order as its “Paint and patch”: $225. Its assistant chose that line; no signature shows that it is the right line for this order. The owner's limit is private; the check took the lowest that allows this visit, $225.",
    `The city's order, by this site's copy of Dec 23, 2026: “${ORDER}”`,
    "Signed: Larkspur Repairs, Thriftwell Repairs and the tenant's page, each its own answer. Thriftwell Repairs signed the booking too.",
    "This receipt is from Mendby's partner sandbox: Larkspur Repairs, Thriftwell Repairs and the tenant are sample sites. No real company or household gave these answers, and no one is coming.",
    "The license status on the receipt is not signed, and the register could not be read just now to look it up again.",
    "Not on this receipt: Tamarack Repairs. A receipt names the offers that were taken and were within the owner's limit, or cost no more than the offer the owner chose. An answer left off a receipt leaves no trace on it.",
  ]);
});

test("the four lines on receipts that are not as they should be: no visit, no date, a late or an overdue one, a limit that is not private, nobody's signature", async () => {
  const four = async (receipt, options = {}) => {
    const said = await page(receipt.text, "", { keysFor: keysOf(made.keys), ...options });
    return Object.fromEntries(said.shown.map((l) => /^(For|Visit|Contractor|Signed): (.*)$/.exec(l.replaceAll("\u00a0", " "))).filter(Boolean).map(([, label, words]) => [label, words]));
  };
  const H0 = caseOf("H0");
  const none = await four(await edited(H0, (r) => { delete r.decision; }));
  assert.deepEqual([none.Visit, none.Contractor], ["this receipt names none.", "this receipt names none."]);
  const TIME = "Tue Dec 8, 2026, 1 PM to 3 PM";
  for (const [change, words] of [[(r) => { delete r.subject.correctBy; delete r.subject.violation.correctBy; }, `${TIME}. This receipt names no date to correct.`],
    [(r) => { r.subject.correctBy = "soon"; }, `${TIME}; the city's date to correct, "soon".`], [(r) => { r.subject.correctBy = "2026-12-08"; }, `${TIME}, on the city's date to correct, Dec 8, 2026.`],
    [(r) => { r.subject.correctBy = "2026-12-07"; }, `${TIME}, 1 day after the city's date to correct, Dec 7, 2026.`], [(r) => { r.decision.window = "x"; }, '"x"; the city\'s date to correct, Dec 18, 2026.']]) {
    assert.equal((await four(await edited(H0, change))).Visit, words);
  }
  assert.equal((await four(H0, { records: null })).Visit, `${TIME}, 10 days before the date to correct on this receipt, Dec 18, 2026.`);
  // The owner's limit as a receipt gives it, or none; a price that is no number.
  const limited = await edited(H0, (r) => { const t = r.parties.find((p) => p.id === "owner").terms.find((x) => x.kind === "maxPrice"); delete t.visibility; t.usd = 400; });
  const PRICED = "Thriftwell Repairs priced the city's order as its “Paint and patch”: $225. Its assistant chose that line; no signature shows that it is the right line for this order.";
  assert.equal((await four(limited)).Contractor, `${PRICED} The owner's limit is $400.`);
  assert.equal((await four(await edited(H0, (r) => { r.parties = r.parties.filter((p) => p.id !== "owner"); }))).Contractor, `${PRICED} The check took no limit of the owner's.`);
  assert.match((await four(await edited(H0, (r) => { r.decision.usd = {}; }))).Contractor, /^Thriftwell Repairs \(sample site\), "\{\}"\./);
  // Only the signatures that were checked and fit; a booking next to them that nobody could check is not named.
  assert.equal((await four(caseOf("6"))).Signed, "no answer on this receipt, as far as the check can show.");
  assert.equal((await four(caseOf("8"))).Signed, "Larkspur Repairs and Thriftwell Repairs, each its own answer.");
  assert.equal((await four(await edited(H0, (r) => { for (const p of r.parties) if (p.id !== "larkspur") delete p.signed; }))).Signed, "Larkspur Repairs, its own answer.");
  assert.equal((await four(H0, { keysFor: keysOf(made.keys, ["thriftwell"]), booking: { text: await made.book(H0), ...visit } })).Signed, "Larkspur Repairs and the tenant's page, each its own answer.");
  assert.equal((await four(H0, { sample: { sha256: H0.sha256, keys: made.keys } })).Signed, "Larkspur Repairs, Thriftwell Repairs and the tenant's page, each its own answer, with example keys.");
});

test("how the contractor read the city's order is said only where its signature was checked and is for that order: by the name of the line on its price list, else by the line's code", async () => {
  const H0 = caseOf("H0");
  const priced = async (receipt, options = {}) => (await page(receipt.text, "", { keysFor: keysOf(made.keys), ...options })).shown.find((l) => l.startsWith("Contractor: ")).split(". ")[0];
  const READ = (line) => `Contractor: Thriftwell Repairs priced the city's order as its “${line}”: $225`;
  const PLAIN = (usd = 225) => `Contractor: Thriftwell Repairs (sample site), $${usd}`;
  assert.equal(await priced(H0), READ("Paint and patch"));
  assert.equal(await priced(H0, { tradeNames: { paint_and_patch: "Painting, plaster" } }), READ("Painting, plaster"));
  assert.equal(await priced(H0, { tradeNames: { door_repair: "Doors", paint_and_patch: "Paint\u202e\n\nand “patch”" } }), READ("Paint\ufffd and \"patch\""), "somebody else's text stays one line, in its quotes");
  // The same order read as another line of the list, and signed so: the page does not know better, and says which line it is.
  assert.equal(await priced(await edited(H0, () => {}), { tradeNames: { paint_and_patch: "Smoke and CO detectors" } }), READ("Smoke and CO detectors"));
  // A signature that does not fit, that is not there or that nobody could check; a kind of work or no order in it; another price at the visit.
  for (const name of ["17", "6", "H6", "45", "45b"]) assert.equal(await priced(caseOf(name)), PLAIN(name === "17" ? 95 : 225), name);
  assert.equal(await priced(H0, { keysFor: keysOf(made.keys, ["thriftwell"]) }), PLAIN());
  assert.equal(await priced(await edited(H0, (r) => { r.decision.usd = 100; })), PLAIN(100));
  // The other contractor's signature is not the picked one's.
  assert.equal(await priced(caseOf("45c")), READ("Paint and patch"));
});

test("the city's text, its class, its status and the last day for the owner's report are the record's; the receipt's own only where the copy has none of the violation, and then as what the receipt says", async () => {
  const H0 = await edited(caseOf("H0"), (r) => { Object.assign(r.subject.violation, { class: "B", status: "NOV SENT OUT", certifyBy: "2027-01-01" }); });
  const at = async (receipt, options = {}) => page(receipt.text, "", { keysFor: keysOf(made.keys), ...options });
  const RECORD = "The city's record has violation 17000001 as class B, with the status “NOV SENT OUT” and Jan 1, 2027 as the last day to report the correction.";
  const OTHERWISE = "The receipt writes the city's text otherwise than the city's record; the record's text is shown.";
  const own = await at(H0);
  assert.ok(own.more.includes(RECORD) && !own.lines.includes(OTHERWISE), own.lines.join("\n"));
  // Another text on the receipt: the record's is shown, and a line says so; the spaces in it are no other text.
  const text = await at(await edited(H0, (r) => { r.subject.violation.text = "REPLACE ONE DOOR KNOB"; }));
  assert.ok(text.shown.includes(OTHERWISE) && text.shown.includes(`The city's order, by this site's copy of Dec 23, 2026: “${ORDER}”`) && !text.lines.some((l) => /KNOB/.test(l)), text.shown.join("\n"));
  assert.ok(!(await at(await edited(H0, (r) => { r.subject.violation.text = ` ${CITY.text.replaceAll(" ", "  ")}`; }))).lines.includes(OTHERWISE));
  // The status and the last day change in the record with time: next to the verdict, and nothing against the receipt.
  const later = await at(await edited(H0, (r) => { Object.assign(r.subject.violation, { status: "VIOLATION CLOSED", certifyBy: "2027-12-31" }); }));
  assert.ok(later.shown.includes(`${RECORD} The receipt of Dec 7, 2026 says the status “VIOLATION CLOSED” and Dec 31, 2027 as the last day to report the correction; the record may have changed since.`), later.shown.join("\n"));
  assert.equal(later.tone, own.tone);
  assert.ok((await at(await edited(H0, (r) => { r.subject.violation.status = "X"; }))).shown.includes(`${RECORD} The receipt of Dec 7, 2026 says the status “X”; the record may have changed since.`));
  // The class does not: the receipt is red, but for a new notice after its day.
  const forged = await edited(H0, (r) => { r.subject.violation.class = "A"; });
  const RED = "This receipt does not match the city's record: the city has violation 17000001 as class B, and the receipt says class A.";
  for (const said of [await at(forged), await withBooking(forged, await made.sign(forged), { fromLink: true })]) assert.deepEqual([said.verdict, said.tone], [RED, "no"]);
  const renewed = await at(forged, { records: { ...FOUND, place: { ...FOUND.place, due: { now: "2027-02-01", said: "2026-12-18", renewed: "2026-12-20" } } } });
  assert.notEqual(renewed.tone, "no");
  // Not in the copy, or not read: the receipt's own, and it says whose they are.
  for (const state of ["gone", "unread"]) {
    const none = await at(H0, { records: { place: { state, date: "2026-12-23" }, licenses: [] } });
    assert.ok(none.shown.includes(`The receipt says: “${ORDER}”, class B, the status “NOV SENT OUT”, Jan 1, 2027 as the last day to report the correction.`), none.shown.join("\n"));
    assert.ok(!none.lines.some((l) => /^The city's (order|record has)/.test(l)));
  }
  // One from before the orders gives the city's text; one with nothing of it gives no such line; what is no text is quoted.
  const said = async (change) => (await at(await edited(caseOf("H6"), change), { records: null })).shown.filter((l) => l.startsWith("The receipt says: "));
  assert.deepEqual(await said(() => {}), [`The receipt says: “${CITY.text}”.`]);
  assert.deepEqual(await said((r) => { r.subject.violation = { id: "1", apartment: "1A" }; }), []);
  assert.deepEqual(await said((r) => { r.subject.violation = { id: "1", text: "A\u202eB", class: 5, status: {}, certifyBy: "soon" }; }), ['The receipt says: “A\ufffdB”, class "5", the status "{}", "soon" as the last day to report the correction.']);
});

test("a price that no signature ties to the city's order: red when the signed offer names none, or when the visit is booked and its offer is not signed; a receipt of the earlier form is neither green nor red", async () => {
  for (const [name, want] of [["45", "no-order"], ["45b", "no-order"], ["45c", "no-order-other"], ["H6", "earlier"]]) {
    const receipt = caseOf(name);
    const booked = await made.sign(receipt);
    for (const said of [await withBooking(receipt, booked, { fromLink: true }), await withBooking(receipt, booked), await page(receipt.text, "", { keysFor: keysOf(made.keys) })]) isVerdict(said, want, receipt.name);
    // With a signature that does not fit, or no booking of this receipt, it is red as before, and the reason stands under that.
    const bad = await withBooking(receipt, await made.book(caseOf("H0")), { fromLink: true });
    assert.equal(bad.tone, "no");
    assert.ok([bad.verdict, ...bad.shown].includes(VERDICTS[want][0]), `${name}\n${bad.shown.join("\n")}`);
  }
  // Nobody could read the keys: what the statement names is seen without them.
  isVerdict(await page(caseOf("45").text, "", { keysFor: keysOf(made.keys, IDS) }), "no-order", "no site answers");
  // The visit is booked, and the offer it follows from is not signed; the other one's missing signature is as before.
  const off = async (id) => edited(caseOf("H0"), (r) => { delete r.parties.find((p) => p.id === id).signed; });
  const [picked, other] = [await off("thriftwell"), await off("larkspur")];
  isVerdict(await withBooking(picked, await made.sign(picked), { fromLink: true }), "not-priced", "the picked one's");
  isVerdict(await page(picked.text, picked.sha256, { keysFor: keysOf(made.keys) }), "unsigned", "with no booking");
  isVerdict(await withBooking(other, await made.sign(other), { fromLink: true }), "unsigned", "the other one's");
});

test("with no booking nothing passes for a signed address: the verdict from a link says it, and else a line does", async () => {
  // 38 is H0 with another address and violation written in, every signature good.
  for (const name of ["H0", "38", "10", "3", "28"]) {
    const { text, sha256, down } = caseOf(name);
    const keysFor = keysOf(made.keys, down);
    for (const [hash, options] of [[sha256, {}], ["", {}], [sha256, { fromLink: true }]]) {
      const { verdict, shown } = await page(text, hash, { keysFor, ...options });
      assert.equal([verdict, ...shown].filter((l) => /Nobody has signed the address and the violation/.test(l)).length, 1, `${name}: ${verdict}`);
      assert.equal(shown.includes(NOT_SIGNED_YET), verdict !== VERDICTS.link[0], name);
    }
  }
  const none = await edited(caseOf("H0"), (r) => { r.subject = { order: r.subject.order, borough: r.subject.borough, correctBy: r.subject.correctBy }; });
  assert.ok(!(await page(none.text, none.sha256, { keysFor: keysOf(made.keys) })).lines.includes(NOT_SIGNED_YET), "a receipt that names neither");
});

test("a booking that the contractor's server signed for the receipt: it checks out, from a link too, and a line says what was booked", async () => {
  const BOOKED = {
    H0: "Booked: a key of the site of Thriftwell Repairs signed this booking on Dec 7, 2026 for this receipt, Tue Dec 8, 2026, 1 PM, $225, at 100 SAMPLE STREET, Brooklyn 11201, apartment 11E, with the tenant's signed yes.",
    H5: "Booked: a key of the site of Larkspur Repairs signed this booking on Dec 7, 2026 for this receipt, Wed Dec 9, 2026, 1 PM, $310, at 100 SAMPLE STREET, Brooklyn 11201, apartment 11E, with the tenant's signed yes.",
    H1: "Booked: a key of the site of Thriftwell Repairs signed this booking on Dec 7, 2026 for this receipt, Tue Dec 8, 2026, 9 AM, $225, at 100 SAMPLE STREET, Brooklyn 11201, common parts of the building: no apartment door is part of it.",
  };
  for (const [name, line] of Object.entries(BOOKED)) {
    const receipt = caseOf(name);
    const booking = await made.book(receipt);
    for (const [how, options] of Object.entries({ "from a link": { fromLink: true }, "with the hash pasted": {}, "with no hash": { hash: "" } })) {
      const said = await withBooking(receipt, booking, options);
      isVerdict(said, "booked", `${name}, ${how}`);
      assert.equal(said.lines.filter((l) => l === line.replace(/ (AM|PM)/, "\u00a0$1")).length, 1, `${line}\n  not in\n${said.lines.join("\n")}`);
      assert.ok(!said.lines.some((l) => /Nobody has signed the address|came in the same link|No hash to compare/.test(l)), said.lines.join("\n"));
      const hash = `${receipt.sha256.slice(0, 8)}…${receipt.sha256.slice(-8)}`;
      assert.ok(said.lines.includes(how === "with the hash pasted" ? "Same as the receipt you were shown: yes" : `The hash ${hash} is in the booking that the contractor's site signed: it is the receipt that was booked.`), how);
      assert.ok(said.lines.includes(`The owner's limit is private and not on the receipt; the check took the lowest limit that allows this visit, $${name === "H5" ? 310 : 225}.`), how);
      assert.equal(said.result.ok, true);
      assert.equal(said.result.booking.state, "signed");
    }
    // Another receipt's hash in the field or in the link is still another receipt's.
    for (const fromLink of [true, false]) isVerdict(await withBooking(receipt, booking, { hash: "0".repeat(64), fromLink }), "refused", name);
  }
});

test("a booking for another receipt, visit or address is not this receipt's, each time by one field alone, and the check names the field", async () => {
  const H0 = caseOf("H0"), H5 = caseOf("H5"), H1 = caseOf("H1");
  const { place } = JSON.parse(JSON.parse(await made.book(H0)).statement);
  const cases = [
    // What the contractor's own server signs when it is asked for something else.
    ["another receipt", H0, await made.book(H0, { receiptSha256: H1.sha256 }), "receiptSha256"],
    ["another time of the same offer", H5, await made.book(H5, { window: "2026-12-10T09:00" }), "window"],
    ["another address", H0, await made.book(H0, { place: { ...place, address: "1 WALL STREET, Manhattan 10005" } }), "place"],
    ["another apartment", H0, await made.book(H0, { place: { ...place, apartment: "11F" } }), "place"],
    ["another violation", H0, await made.book(H0, { place: { ...place, violation: "17000002" } }), "place"],
    ["the common parts for an apartment", H0, await made.book(H0, { place: { ...place, apartment: null } }), "door, place"],
    ["an apartment for the common parts", H1, await made.book(H1, { window: "2026-12-08T13:00", place: { ...place }, door: JSON.parse(H0.text).parties.find((p) => p.id === "tenant-door").signed }), "door, place, window"],
    // What its server would not sign, with its key.
    ["another price", H0, await made.sign(H0, { usd: 226 }), "usd"],
    ["another license", H0, await made.sign(H0, { licence: "SAMPLE-HIC-1001" }), "licence"],
    ["another offer", H0, await made.sign(H0, { offerId: "TW-0000000AAAAA" }), "offer"],
    ["another answer of the tenant", H0, await made.sign(H0, { door: { statement: JSON.stringify({ party: "tenant-door", day: "2026-12-07" }), sig: "" } }), "door"],
    ["no answer of the tenant", H0, await made.sign(H0, { door: null }), "door"],
  ];
  for (const [name, receipt, booking, fields] of cases) {
    for (const options of [{ fromLink: true }, {}, { hash: "" }]) {
      const said = await withBooking(receipt, booking, options);
      isVerdict(said, "other-booking", name);
      assert.equal(said.result.ok, false);
      assert.ok(said.result.lines.includes(`The booking is for another receipt, visit or address. Not this receipt's: ${fields}.`), `${name}\n${said.result.lines.join("\n")}`);
      assert.ok(!said.lines.some((l) => /^Booked: /.test(l)), name);
    }
  }
});

test("a receipt changed after the booking, its hash worked out again: the booking is for another one", async () => {
  const H0 = caseOf("H0");
  const booking = await made.book(H0);
  const changes = {
    address: (r) => { r.subject.building.address = "1 WALL STREET, Manhattan 10005"; }, apartment: (r) => { r.subject.violation.apartment = "19C"; },
    violation: (r) => { r.subject.violation.id = "1"; }, "the city's text": (r) => { r.subject.violation.text = "REPLACE THE KITCHEN SINK"; },
    "a note, nothing else": (r) => { r.subject.note = "x"; },
  };
  for (const [name, change] of Object.entries(changes)) {
    const receipt = await edited(H0, change);
    for (const fromLink of [true, false]) isVerdict(await withBooking(receipt, booking, { fromLink }), "other-booking", name);
  }
  // Another price or time, written into the offer or the visit too: a signature or the choice does not fit already, and a line says that the booking does not either.
  for (const [want, change] of [["bad", (r) => { r.decision.usd = 226; r.parties.find((p) => p.id === "thriftwell").terms[0].usd = 226; }],
    ["refused", (r) => { r.decision.usd = 226; }], ["refused", (r) => { r.decision.window = "2026-12-09T13:00"; }]]) {
    const said = await withBooking(await edited(H0, change), booking, { fromLink: true });
    isVerdict(said, want, "the price or the time");
    assert.ok(said.lines.includes(VERDICTS["other-booking"][0]), said.lines.join("\n"));
  }
});

test("a booking that no key of the contractor's site signed is nobody's, whoever signed it", async () => {
  const H0 = caseOf("H0");
  const good = JSON.parse(await made.book(H0));
  const LINE = "The signature on the booking does not fit: no key that the site of Thriftwell Repairs publishes made it.";
  for (const [name, booking] of Object.entries({
    "a stranger's key": await made.sign(H0, {}, made.stranger), "the tenant's key": await made.sign(H0, {}, made.key["tenant-door"]), "the other contractor's key": await made.sign(H0, {}, made.key.larkspur),
    "the other contractor's own booking": await made.sign(H0, { id: "larkspur" }),
    "the text changed under the signature": JSON.stringify({ ...good, statement: good.statement.replace('"usd":225', '"usd":226') }),
    "another signature of the same site": JSON.stringify({ ...good, sig: JSON.parse(H0.text).parties.find((p) => p.id === "thriftwell").signed.sig }), "no signature": JSON.stringify({ ...good, sig: "" }),
  })) {
    for (const fromLink of [true, false]) {
      const said = await withBooking(H0, booking, { fromLink });
      isVerdict(said, "stranger-booking", name);
      assert.ok(said.lines.includes(LINE), `${name}\n${said.lines.join("\n")}`);
      assert.ok(said.result.lines.includes("The booking: none of the keys given for thriftwell made its signature."), name);
    }
  }
});

test("what is not a booking is said to be none, and nothing throws", async () => {
  const H0 = caseOf("H0");
  const good = JSON.parse(await made.book(H0));
  const said = JSON.parse(good.statement);
  const signs = async (statement) => JSON.stringify({ ...good, statement: JSON.stringify(statement) });
  for (const [name, booking] of Object.entries({
    "not JSON": "{", "a list": "[]", "null": "null", "a number": "5", "one field more": JSON.stringify({ ...good, note: "x" }), "no signature field": JSON.stringify({ statement: good.statement }),
    "a statement that is an object": JSON.stringify({ ...good, statement: said }), "a statement that is not JSON": JSON.stringify({ ...good, statement: "x" }), "a statement that is null": await signs(null),
    "the contractor's signed offer": JSON.stringify(JSON.parse(H0.text).parties.find((p) => p.id === "thriftwell").signed), "a day that is not one": await signs({ ...said, day: "2026-02-30" }), "no day": await signs({ ...said, day: undefined }),
    "a receipt": H0.text, "too long": JSON.stringify(good).padEnd(4097),
  })) {
    for (const options of [{ fromLink: true }, {}]) isVerdict(await withBooking(H0, booking, options), "no-booking", name);
  }
  // A number that JSON takes and no signed text can be compared with, and a receipt whose parts are not what they should be.
  isVerdict(await withBooking(H0, JSON.stringify({ ...good, statement: good.statement.replace('"usd":225', '"usd":1e999') })), "stranger-booking", "1e999");
  for (const change of [(r) => { delete r.subject; }, (r) => { r.subject = { building: 5, violation: 5 }; }, (r) => { delete r.decision; }, (r) => { r.decision = 5; }, (r) => { r.parties = 5; }, (r) => { r.parties = [null, 5]; },
    (r) => { r.parties.find((p) => p.id === "tenant-door").signed = { statement: "{", sig: 5 }; }]) {
    const { tone, lines } = await withBooking(await edited(H0, change), JSON.stringify(good));
    assert.equal(tone, "no");
    assert.ok(!lines.some((l) => /^Booked: |The check stopped/.test(l)), lines.join("\n"));
  }
});

test("a booking whose signature could not be checked stands for nothing: the verdict is the receipt's own, and a line says so", async () => {
  const H0 = caseOf("H0");
  const booking = await made.book(H0);
  const LINE = "The booking next to this receipt is for it, and its signature was not checked.";
  const unread = await withBooking(H0, booking, { down: ["thriftwell"], fromLink: true });
  isVerdict(unread, "unread", "the contractor's site is silent");
  assert.ok(unread.lines.includes(LINE) && !unread.lines.some((l) => /^Booked: |is in the booking that/.test(l)), unread.lines.join("\n"));
  // One for another address is not this receipt's whether or not its signature can be checked.
  const other = await withBooking(H0, await made.book(H0, { place: { address: "1 WALL STREET, Manhattan 10005", apartment: "11E", violation: "17000001" } }), { down: ["thriftwell"], fromLink: true });
  isVerdict(other, "other-booking", "the contractor's site is silent, another address");
  const { thriftwell, ...rest } = made.keys;
  const unknown = await withBooking(H0, booking, { keys: rest });
  isVerdict(unknown, "unsigned", "no site known for the contractor");
  assert.equal(unknown.result.booking.why, "no-site");
  // The check with no keys at all, as the terminal runs it.
  const bare = await checkReceipt(H0.text, H0.sha256, undefined, { booking: { text: booking, ...visit } });
  assert.deepEqual([bare.ok, bare.verdict, bare.booking.why], [true, "The receipt checks out. Its signatures were not checked.", "no-keys"]);
  assert.equal((await checkReceipt(H0.text, "", undefined, { booking: { text: booking, ...visit } })).outcome, "no-hash", "it does not stand for the hash");
  // A receipt with nothing signed on it, and a booking with a signature that nobody looked at.
  const [plain] = made.plain;
  assert.equal((await checkReceipt(plain.text, plain.sha256, undefined, { booking: { text: booking, ...visit } })).outcome, "other-booking");
  // Another site's keys, the tenant's: the receipt is not all checked, and the booking does not make up for it.
  const door = await withBooking(H0, booking, { down: ["tenant-door"], fromLink: true });
  isVerdict(door, "unread", "the tenant's page is silent");
  assert.ok(door.lines.some((l) => /^Booked: /.test(l)));
});

test("a signed booking does not lift what the page has against the receipt itself: the owner's terms, a missing tenant's answer", async () => {
  for (const [name, want] of [["28", "not-ours"], ["9", "no-tenant"], ["6", "not-priced"]]) {
    const receipt = caseOf(name);
    const said = await withBooking(receipt, await made.sign(receipt), { fromLink: true });
    isVerdict(said, want, receipt.name);
    assert.equal(said.result.booking.state, "signed");
  }
});

test("checkBooking on its own, as the board uses it on a contractor's answer: the state, the statement, the fields that differ", async () => {
  const H0 = caseOf("H0");
  const receipt = JSON.parse(H0.text);
  const ask = async (text, keysFor = keysOf(made.keys)) => {
    const { said, ...rest } = await checkBooking(text, receipt, { keysFor, ...visit });
    return { ...rest, day: said?.day };
  };
  assert.deepEqual(await ask(await made.book(H0)), { state: "signed", party: "thriftwell", day: "2026-12-07" });
  assert.deepEqual(await ask(await made.sign(H0, {}, made.stranger)), { state: "stranger", party: "thriftwell", day: "2026-12-07" });
  assert.deepEqual(await ask(await made.sign(H0, { usd: 226, window: "2026-12-09T09:00" })), { state: "other", party: "thriftwell", differs: ["usd", "window"], day: "2026-12-07" });
  assert.deepEqual(await ask("{}"), { state: "format", party: "thriftwell", day: undefined });
  assert.deepEqual(await ask(await made.book(H0), keysOf(made.keys, ["thriftwell"])), { state: "unchecked", why: "unread", party: "thriftwell", day: "2026-12-07" });
});

test("a receipt too large to check is refused before anything in it is worked out", async () => {
  const { verdict, tone, lines } = await page(made.cases[0].text.padEnd(65_537), "", { keysFor: keysOf(made.keys) });
  assert.deepEqual([[verdict, tone], lines], [VERDICTS.refused, ["This receipt is too large to check."]]);
  assert.equal((await page(made.cases[0].text.padEnd(65_536), made.cases[0].sha256, { keysFor: keysOf(made.keys) })).tone, "yes");
});

test("what nobody signs is said in the same words on the check page and in docs/limits.md, and docs/put-online.md says to record the example run again", async () => {
  const NOBODY = "Nobody signs the address, the violation, the owner's terms or the license status: someone who edits a receipt can change them and the signatures still fit.";
  const html = await readFile(path.join(OUT, "public/verify/index.html"), "utf8");
  const [limits, online] = await Promise.all(["limits", "put-online"].map((name) => readFile(new URL(`../../docs/${name}.md`, import.meta.url), "utf8")));
  assert.ok(/<p class="verify-how">([^<]*)<\/p>/.exec(html)[1].includes(NOBODY));
  assert.ok(limits.includes(NOBODY));
  assert.match(limits, /With its offer a contractor signs [^.;]+, how long a visit takes and when the work is finished, [^.;]+; it is not told the address\. The tenant's page signs its yes and no for the times and the longest visit its yes covers, and nothing about the apartment or the violation\. Nobody signs /);
  assert.ok(limits.includes(`${NOBODY} When a visit is booked, the contractor picked gets the address, the apartment and the violation, and signs them in the booking together with the receipt's hash: a receipt edited after that no longer fits its booking.`));
  for (const text of [html, limits]) assert.doesNotMatch(text, /Nobody signs the license status/);
  assert.ok(online.includes("make each site's own signing key with `node parties/make-key.mjs ../mendby-private/<id>`. The example run is signed with the keys of our sites: "
    + "record it again with `--party-keys` ([site/README.md](../site/README.md)), or its receipt does not check out on your copy."));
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

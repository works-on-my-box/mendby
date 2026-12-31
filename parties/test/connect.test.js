// "Connect a contractor" of parties/README.md, gone through on a copy of the repository: a fourth
// contractor built with the others, and one whose site somebody else runs, both to a receipt that
// the kit's check passes with the keys the sites publish. The party file, the license and the
// commands come from the README itself.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { addDays, todayIn } from "../lib/dates.js";
import { newKey } from "../lib/sign.js";
import { startSite } from "../serve.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const run = promisify(execFile);
const OURS = ["larkspur", "tamarack", "thriftwell", "tenant-door"]; // the sites of the repository
const IDS = [...OURS, "fernhill"];
const PAINT = { larkspur: "plaster_paint", tamarack: "walls_ceilings", thriftwell: "paint_and_patch", fernhill: "painting" }; // one job on four price lists
const WEEK = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const today = todayIn();
const correctBy = addDays(today, 20);
let temp, guide;

before(async () => {
  temp = await mkdtemp(path.join(os.tmpdir(), "connect-"));
  const readme = await readFile(path.join(ROOT, "parties/README.md"), "utf8");
  guide = readme.slice(readme.indexOf("## Connect a contractor"), readme.indexOf("## Build, run, test"));
});

after(() => rm(temp, { recursive: true, force: true }));

const blocks = (lang) => [...guide.matchAll(new RegExp(`\`\`\`${lang}\\n([\\s\\S]*?)\`\`\``, "g"))].map((m) => m[1]);
const json = async (file, change) => {
  const value = JSON.parse(await readFile(file, "utf8"));
  if (change) await writeFile(file, JSON.stringify(change(value) ?? value, null, 2));
  return value;
};
const node = (dir, ...args) => run(process.execPath, args, { cwd: dir });
// The commands of one shell block of the README, without the runtime, which these tests do not copy.
const shell = (dir, block) => run("bash", ["-euc", block.replaceAll(" --runtime runtime", "")], { cwd: dir });

async function clone(name) {
  const dir = path.join(temp, name);
  for (const part of ["accord", "data", "kit", "parties", "site", "site.config.json", "package.json"]) await cp(path.join(ROOT, part), path.join(dir, part), { recursive: true });
  return dir;
}

// Steps 1 to 4 of "On your computer". Free from the next day on, at a time when the sample tenant is in.
async function addFernhill(dir, over = {}) {
  await shell(dir, blocks("shell")[0]);
  const site = path.join(dir, "parties/sites/fernhill");
  const [party, trades, license] = blocks("json").map((text) => JSON.parse(text));
  await writeFile(path.join(site, "party.json"), JSON.stringify({ ...party, ...over }));
  await json(path.join(site, "private/terms.json"), (terms) => { terms.trades = trades; Object.assign(terms.calendar, { leadDays: 1, closed: [], hours: Object.fromEntries(WEEK.map((d) => [d, ["13:00"]])) }); });
  await json(path.join(dir, "parties/sample-register.json"), (register) => { register.licenses.push(license); });
  await json(path.join(dir, "parties/sites/tenant-door/private/door.json"), (door) => Object.assign(door, { away: [], hours: Object.fromEntries(WEEK.map((d) => [d, ["13:00"]])) }));
  return site;
}

// The three steps on the board's code, with what the sites answer over HTTP, and the receipt checked
// in the terminal with the keys read from the sites. folders: { id: built folder }.
async function agree(dir, folders) {
  const sites = {};
  for (const [id, folder] of Object.entries(folders)) sites[id] = await startSite(folder);
  try {
    const code = (file) => import(pathToFileURL(path.join(dir, "dist/site/public/js", file)).href);
    const [{ Repair }, { PARTNERS }] = [await code("repair.js"), await code("site-config.js")];
    const register = (await json(path.join(dir, "dist/site/public/data/sample-register.json"))).licenses;
    const post = async (id, name, body) => (await fetch(`${sites[id].origin}/api/${name}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
    const board = new Repair({ partners: PARTNERS, today: () => today, ownerLimit: 900,
      licence: async (number) => {
        const row = register.find((l) => l.license_nbr === number);
        return { number, status: row?.license_status ?? null, expires: row?.lic_expir_dd ?? null };
      },
      keys: async ({ id }) => (await (await fetch(`${sites[id].origin}/.well-known/accord-party.json`)).json()).keys });
    board.start({ id: "300001", label: "100 SAMPLE STREET", address: { boroid: "3" }, officialUrl: "https://hpdonline.nyc.gov/hpdonline/building/300001" },
      { id: "17000001", class: "B", apartment: "11E", status: "NOV SENT OUT", text: "PAINT THE PLASTERED SURFACES", correctBy, work: { type: "general_repair", label: "General repair" }, plan: { offered: true } });
    assert.deepEqual(board.requests(1).requests.map((q) => q.tool).sort(), ["fernhill_repairs", "larkspur_repairs", "tamarack_repairs", "thriftwell_repairs"]);
    for (const { id } of board.contractors) {
      const offer = await post(id, "offer", { trade: PAINT[id], borough: "BROOKLYN", correctBy, order: board.order });
      assert.equal((await board.takeAnswer(id, offer.line, { step: 1, returned: [offer] })).ok, true, id);
    }
    const windows = board.askedWindows;
    const door = await post("tenant-door", "answer", { windows, offered: board.offeredTimes(windows) });
    assert.equal(door.ok, true, door.reason);
    assert.equal((await board.takeAnswer("tenant-door", door.line, { returned: [door] })).agreed, true);
    const { decision, subject, parties } = board.receipt.receipt;
    assert.deepEqual([decision.party, decision.window], ["fernhill", `${addDays(today, 1)}T13:00`]);
    // Four sites signed for the one order, each with the work by its own name.
    assert.deepEqual([subject.order, subject.work], [board.order, undefined]);
    assert.deepEqual(Object.fromEntries(parties.filter((p) => p.role === "contractor").map((p) => [p.id, p.terms[0].work])), PAINT);
    const visit = { offerId: decision.offer, window: decision.window, receiptSha256: board.receipt.sha256, contactName: "Dana",
      place: { address: "100 SAMPLE STREET", apartment: "11E", violation: "17000001" } };
    assert.match((await post("fernhill", "book", visit)).reason, /only with the tenant's signed yes/);
    const booked = await post("fernhill", "book", { ...visit, door: door.signed });
    assert.equal(booked.ok, true, booked.reason);
    assert.equal(JSON.parse(booked.signed.statement).receiptSha256, board.receipt.sha256);
    // As the contractor's window returns it: the signature apart, where no model reads it.
    const { signed: by, ...rest } = booked;
    assert.deepEqual(await board.takeAnswer("fernhill", "", { returned: [{ ...rest, sly_data: { signed: by } }] }), { ok: true, booking: board.booking });
    await writeFile(path.join(dir, "receipt.json"), board.receipt.text);
    const signed = board.receipt.receipt.parties.filter((p) => p.signed).map((p) => p.id);
    assert.deepEqual(signed.sort(), [...IDS].sort());
    const { stdout } = await node(dir, "kit/check.mjs", "receipt.json", board.receipt.sha256, ...signed.flatMap((id) => ["--party", `${id}=${sites[id].origin}`]));
    assert.match(stdout, /^The receipt checks out\./);
    return board;
  } finally {
    for (const site of Object.values(sites)) await site.close();
  }
}

test("a fourth contractor on your computer, by the README: its offer wins, it books, and the receipt checks out", async () => {
  const dir = await clone("own");
  await addFernhill(dir);
  const { stdout } = await shell(dir, blocks("shell")[1]);
  const said = /answers for the times of [a-z, ]+/.exec(guide)[0];
  assert.ok(stdout.includes(said), stdout);
  assert.match(await readFile(path.join(dir, "dist/site/public/index.html"), "utf8"), /four sample contractors and a sample tenant page/);
  await agree(dir, Object.fromEntries(IDS.map((id) => [id, path.join(dir, "dist/parties", id)])));
});

// Fernhill is made up; here it stands for a company that has agreed to be shown.
test("a real company whose booking is a demo: every place that calls the others samples says so of it, and nothing changes for the samples", async () => {
  const dir = await clone("demo");
  const number = "2099999-DCWP";
  const licence = { label: "Home improvement contractor license", number };
  const site = await addFernhill(dir, { name: "Fernhill Repairs", sample: undefined, demoBooking: true, licence });
  await json(path.join(dir, "parties/sample-register.json"), (register) => { register.licenses.at(-1).license_nbr = number; });
  await shell(dir, blocks("shell")[1]);
  const TAG = "real company, demo booking";
  const read = (rel) => readFile(path.join(dir, "dist", rel), "utf8");
  const text = (html) => html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");

  // Its own page and its window.
  const [own, window, file] = [await read("parties/fernhill/public/index.html"), await read("parties/fernhill/public/bridge/visit-window.js"), JSON.parse(await read("parties/fernhill/public/.well-known/accord-party.json"))];
  assert.deepEqual([file.name, file.sample, file.demoBooking, file.licence.register], ["Fernhill Repairs", undefined, true, "DCWP register of home improvement contractors"]);
  const BAND = `Fernhill Repairs: ${TAG}. Mendby runs this page for it; nothing is sent to the company, and nobody comes.`;
  assert.ok(own.includes(`<title>Fernhill Repairs (${TAG})</title>`) && own.includes(`<div class="sample-band">${BAND}</div>`) && own.includes(`<p class="licence">License <code>${number}</code></p>`), own);
  assert.ok(own.includes("Fernhill Repairs is a real company, and a booking here is a demo: Mendby runs this page and holds its key, so the company itself has signed nothing and gets nothing.</dd>") && own.includes('class="sides"'), own);
  for (const line of [`textContent: "${BAND}"`, '(demo booking)`', `, "")} · ${TAG}\`;`, "Demo booking: Fernhill Repairs is a real company and does not get it. Your details and the address are not stored.",
    '"This is a demo booking: nothing is sent to Fernhill Repairs, nobody comes, and the same hour can be booked twice."', "textContent = `${offer.licence}`;"]) assert.ok(window.includes(line), line);
  for (const said of [own, window]) assert.doesNotMatch(said, /not a real company|no real contractor|[Ss]ample (?:contractor|site|license)|\(sample\)`;|\{\{/);

  // The main site: the first page, the list of the sides, the about page.
  const [index, about] = [await read("site/public/index.html"), await read("site/public/about.html")];
  const side = /<a class="side" href="http:\/\/localhost:18085\/#from-main"[^]*?<\/a>/.exec(index)[0];
  assert.ok(side.includes(`title="A real company. Mendby runs this page for it, and a booking is not sent to it">${TAG}</span>`), side);
  for (const line of [`The AI assistants of three sample contractors and Fernhill Repairs (${TAG}) match it to their price lists, a sample tenant says when, you book.`,
    `The visit itself is a demo: with sample contractors, and with Fernhill Repairs (${TAG}), who is sent nothing.`,
    `three sample contractors and a sample tenant page stand in, so you can run the whole path. Fernhill Repairs: ${TAG}. Mendby runs that page, and nothing is sent to the company.`,
    `Made up: the three sample contractors with their prices and licenses, and the sample tenant. Fernhill Repairs: ${TAG}; Mendby runs that page, and nothing is sent to the company.`]) assert.ok(text(index).includes(line), line);
  assert.ok(text(about).includes("Real company, demo booking: Fernhill Repairs is a real company. The name, the license number and the price list are the company's. Mendby runs the page that answers for it and holds that page's key, "
    + "so the company itself has signed nothing. A booking there is a demo: nothing is sent to the company, and nobody comes."), about);

  // The board, on a booking with it, and the receipt check.
  const board = await agree(dir, Object.fromEntries(IDS.map((id) => [id, path.join(dir, "dist/parties", id)])));
  const built = (rel) => import(pathToFileURL(path.join(dir, "dist/site/public", rel)).href);
  const { consentWords, sandboxTail, sceneOf } = await built("js/board-words.js");
  const { DEMO_TAG, PARTNERS } = await built("js/site-config.js");
  assert.equal(DEMO_TAG, TAG);
  assert.deepEqual(PARTNERS.filter((p) => p.demoBooking).map((p) => [p.id, p.sample]), [["fernhill", undefined]]);
  assert.equal(sandboxTail(board, board.visit()), "Demo booking: Fernhill Repairs is a real company and was sent nothing, so no one is coming; the tenant's page is a sample, and nobody at this address was asked. This site runs the page that booked it.");
  board.booking = null;
  const request = board.requestTo("fernhill", 3);
  assert.equal(consentWords(board, 3, "fernhill", request).gets.at(-1), "You confirm the visit in a window that this site runs for it. Real company, demo booking: the company itself is sent nothing.");
  const scene = (booked) => sceneOf({ planned: true, slowSites: [], live: true, door: true, picked: { when: "Sat", name: "Fernhill Repairs", usd: 285 }, booked: { code: "FHB-000000", signed: true, sampleDoor: true, ...booked } }).booked;
  assert.deepEqual([scene({ demo: true }).sample, scene({ demo: true }).reference], ["Real company, demo booking: it was sent nothing, and nobody is coming, and nobody at this address was asked.", "FHB-000000 · signed by its demo page"]);
  assert.deepEqual([scene({ sample: true }).sample, scene({ sample: true }).reference], ["Sample booking: nobody is coming, and nobody at this address was asked.", "FHB-000000 · signed by its site"]);
  const { checkReceipt } = await built("verify/check.js");
  const { checkWords } = await built("verify/words.js");
  const receipt = await readFile(path.join(dir, "receipt.json"), "utf8");
  const { lines, more } = checkWords(await checkReceipt(receipt, "", undefined, { keysFor: async () => null }), receipt, { fromLink: false, records: null });
  assert.ok(lines.includes(`Fernhill Repairs: ${TAG}. Mendby runs the page that answered for it and holds that page's key: the company itself has signed nothing and was sent nothing, and no one is coming.`), lines.join("\n"));
  assert.ok([...lines, ...more].some((line) => line.includes(`a visit by Fernhill Repairs (${TAG}) on `)), more.join("\n"));

  // What the board draws next to the name goes by the field, and by nothing else.
  const code = await readFile(path.join(ROOT, "site/public/js/board.js"), "utf8");
  for (const part of ['for (const p of repair.contractors) if (p.demoBooking) $(`#board [data-party="${p.id}"] .party-name`).append(demoTag());', "p.demoBooking ? [\" \", demoTag()] : []", 'partner?.demoBooking ? " (demo)" : ""']) assert.ok(code.includes(part), part);

  // The samples are built as without it, byte for byte; and the field is for nobody else.
  const plain = await clone("samples");
  await node(plain, "parties/build.mjs");
  for (const id of ["larkspur", "tamarack", "thriftwell"]) {
    for (const rel of ["public/index.html", "public/bridge/visit-window.js", "public/.well-known/accord-party.json"]) assert.equal(await read(`parties/${id}/${rel}`), await readFile(path.join(plain, "dist/parties", id, rel), "utf8"), `${id} ${rel}`);
  }
  const party = await json(path.join(site, "party.json"));
  for (const [over, reason] of [[{ sample: true }, /demoBooking is for a real company/], [{ name: "Sample Fernhill Repairs" }, /demoBooking is for a real company/], [{ licence: { ...licence, number: "SAMPLE-HIC-4004" } }, /demoBooking is for a real company/], [{ demoBooking: "yes" }, /demoBooking is true, for a contractor, or left out/]]) {
    await writeFile(path.join(site, "party.json"), JSON.stringify({ ...party, ...over }));
    await assert.rejects(node(dir, "parties/build.mjs", "--out", "dist/refused"), reason);
  }
});

test("a contractor that runs its own site: the main site's side builds with its party file, address and public key alone", async () => {
  const [theirs, dir] = [await clone("theirs"), await clone("main")];
  // Its price list has no names for people: a profile written before there were any.
  await addFernhill(theirs, { sample: undefined, tradeNames: undefined });
  // Only so that this day's visit is the same as in the first test; not part of connecting.
  for (const rel of ["parties/sample-register.json", "parties/sites/tenant-door/private/door.json"]) await cp(path.join(theirs, rel), path.join(dir, rel));
  // Step 1 of the contractor's: the other folders go, and of the tenant's page its party file stays.
  for (const rel of ["larkspur", "tamarack", "thriftwell", "tenant-door/private"]) await rename(path.join(theirs, "parties/sites", rel), path.join(temp, `left-${path.basename(rel)}`));
  await json(path.join(theirs, "parties/sites/tenant-door/party.json"), (page) => { page.site = "https://sample-tenant.example"; });
  assert.match((await node(theirs, "parties/build.mjs")).stdout, /^contractor fernhill: [^\n]*; books inside an apartment on the signed yes of tenant-door\n$/);
  // Here the tenant's page is the main site's own local build, which signs with the example key.
  const { x: doorKey } = await json(path.join(dir, "parties/sites/tenant-door/private/key.json"));
  await json(path.join(theirs, "parties/sites/tenant-door/party.json"), (page) => { page.knownKeys = [doorKey]; });
  await node(theirs, "parties/build.mjs");
  const built = path.join(theirs, "dist/parties/fernhill");
  const file = await json(path.join(built, "public/.well-known/accord-party.json"));
  assert.deepEqual([file.sample, file.licence.register], [undefined, "DCWP register of home improvement contractors"]);
  // The line about the sides is only on a sample's page; what the template's functions do is on every page.
  const page = await readFile(path.join(built, "public/index.html"), "utf8");
  assert.ok(!page.includes('class="sides"') && page.includes('<section class="in-visit"') && !page.includes("{{"), page);
  assert.equal("tradeNames" in file, false);
  assert.deepEqual([...page.matchAll(/<dt>([^<]+)<\/dt><dd>[^<]*<\/dd>/g)].map((m) => m[1]).slice(0, 3), ["Painting", "Doors", "Odd jobs"], "each line by its own words");

  const site = path.join(dir, "parties/sites/fernhill");
  await mkdir(site);
  const party = await json(path.join(theirs, "parties/sites/fernhill/party.json"));
  await writeFile(path.join(site, "party.json"), JSON.stringify({ ...party, site: "http://localhost:18085", knownKeys: [file.keys[0].x] }));
  await node(dir, "parties/build.mjs");
  await node(dir, "site/build.mjs");
  await assert.rejects(stat(path.join(dir, "dist/parties/fernhill")), { code: "ENOENT" });
  const side = /<a class="side" href="http:\/\/localhost:18085\/#from-main"[^]*?<\/a>/.exec(await readFile(path.join(dir, "dist/site/public/index.html"), "utf8"))?.[0] ?? "";
  assert.ok(side.includes("<b>Contractor</b>") && !side.includes("party-tag"), `among the sides, with no sample tag: ${side}`);
  await agree(dir, { ...Object.fromEntries(OURS.map((id) => [id, path.join(dir, "dist/parties", id)])), fernhill: built });

  // Without the tenant's page the contractor's build says what it cannot book.
  await rename(path.join(theirs, "parties/sites/tenant-door"), path.join(temp, "left-tenant-door"));
  assert.match((await node(theirs, "parties/build.mjs")).stdout, /; knows no tenant's page, so it books no visit inside an apartment\n$/);

  // What the build does not take in such a party file.
  const refused = async (over, reason) => {
    await writeFile(path.join(site, "party.json"), JSON.stringify({ ...party, site: "https://repairs.example", knownKeys: [file.keys[0].x], ...over }));
    await assert.rejects(node(dir, "parties/build.mjs", "--out", "dist/refused"), reason);
  };
  await refused({ site: "https://repairs.example/visits" }, /site must be the address/);
  await refused({ site: "http://repairs.example" }, /site must be the address/);
  await refused({ knownKeys: undefined }, /knownKeys needs the public key/);
  await refused({ role: "tenant" }, /fernhill and tenant-door are both a tenant's page/);
  for (const host of ["https://repairs.example/", "https://repairs.example;sandbox", "https://*", "https://a.example,b.example"]) await refused({ site: host }, /site must be the address/);
  await refused({ knownKeys: [(await json(path.join(dir, "parties/sites/larkspur/private/key.json"))).x] }, /have the same key/);
  await writeFile(path.join(site, "party.json"), JSON.stringify({ ...party, site: "http://localhost:18081", knownKeys: [file.keys[0].x] }));
  await assert.rejects(node(dir, "site/build.mjs"), /page "http:\/\/localhost:18081\/" is another party's/);
  await writeFile(path.join(site, "party.json"), JSON.stringify({ ...party, site: "https://repairs.example;sandbox", knownKeys: [file.keys[0].x] }));
  await assert.rejects(node(dir, "site/build.mjs"), /The address of "fernhill" must be/);
  await mkdir(path.join(site, "private"));
  await writeFile(path.join(site, "private/key.json"), "{}");
  await refused({}, /private\/ does not belong here/);
});

test("with --private, the example key of this repository is no key of a contractor that runs its own site", async () => {
  const dir = await clone("example-key");
  const own = path.join(temp, "example-key-private");
  const change = { terms: (t) => { for (const p of Object.values(t.trades)) { p.list += 7; p.floor += 7; } Object.assign(t.calendar, { closed: ["2030-01-01"], hours: { Mon: ["11:00"] } }); },
    door: (d) => { Object.assign(d, { away: ["2030-01-01"], hours: { Mon: ["11:00"] } }); } };
  for (const id of OURS) {
    const [name, folder] = [id === "tenant-door" ? "door" : "terms", path.join(own, id)];
    await mkdir(folder, { recursive: true });
    await cp(path.join(dir, "parties/sites", id, "private", `${name}.json`), path.join(folder, `${name}.json`));
    await json(path.join(folder, `${name}.json`), change[name]);
    await node(dir, "parties/make-key.mjs", folder);
  }
  const site = path.join(dir, "parties/sites/fernhill");
  await mkdir(site);
  const save = (x) => writeFile(path.join(site, "party.json"), JSON.stringify({ ...JSON.parse(blocks("json")[0]), site: "https://repairs.example", knownKeys: [x] }));
  await save((await json(path.join(dir, "parties/sites/larkspur/private/key.json"))).x);
  await assert.rejects(node(dir, "parties/build.mjs", "--private", own), /fernhill: the first of knownKeys is an example key/);
  const { buildParties } = await import(pathToFileURL(path.join(dir, "parties/build.mjs")).href);
  await assert.rejects(buildParties({ out: path.join(dir, "dist/keys"), keysDir: own }), /fernhill: the first of knownKeys is an example key/);
  const { x } = await newKey();
  await save(x);
  await node(dir, "parties/build.mjs", "--private", own);
  assert.deepEqual((await json(path.join(dir, "dist/parties/tenant-door/known-parties.json"))).fernhill.map((k) => k.x), [x]);
});

test("slips that a browser would show only as a contractor that never answers stop the party build", async () => {
  const dir = await clone("slips");
  const site = await addFernhill(dir);
  const [party, terms] = [await json(path.join(site, "party.json")), await json(path.join(site, "private/terms.json"))];
  const stops = async (reason, { profile = {}, calendar = {}, args = [] }) => {
    await writeFile(path.join(site, "party.json"), JSON.stringify({ ...party, ...profile }));
    await writeFile(path.join(site, "private/terms.json"), JSON.stringify({ ...terms, calendar: { ...terms.calendar, ...calendar } }));
    await assert.rejects(node(dir, "parties/build.mjs", ...args), reason);
  };
  for (const caller of ["https://mendby.example/", "mendby.example"]) await stops(/--callers: .* is not an origin/, { args: ["--callers", caller] });
  for (const hours of [{ Mon: ["9:00"] }, { Mon: ["24:00"] }, { Monday: ["09:00"] }]) await stops(/hours are lists of times/, { calendar: { hours } });
  await stops(/closed is a list of days/, { calendar: { closed: undefined } });
  // The sites go by the day alone: a time of the day of the request could be over.
  for (const leadDays of [0, 1.5, "1", undefined]) await stops(/fernhill: terms\.json: leadDays, the first day offered, must be a whole number from 1 \(the next day\) to 99/, { calendar: { leadDays } });
  await stops(/boroughs are BROOKLYN/, { profile: { boroughs: ["Brooklyn"] } });
  await stops(/letters, digits and hyphens only/, { profile: { licence: { label: "License", number: "HIC 2107973" } } });
  await stops(/have the same key/, { profile: { knownKeys: (await json(path.join(dir, "parties/sites/larkspur/party.json"))).knownKeys } });
  // A price list whose lines the assistant could not tell apart, or whose word for a refusal is one of its lines.
  const { doors, ...twoNotes } = party.tradeNotes;
  for (const tradeNotes of [undefined, twoNotes, { ...party.tradeNotes, roofs: "roofs" }, { ...party.tradeNotes, doors: " " }, { ...party.tradeNotes, doors: 5 }, { ...party.tradeNotes, doors: "x".repeat(201) }]) {
    await stops(/tradeNotes says for every one of the trades, and for nothing else, what belongs to it, in up to 200 characters/, { profile: { tradeNotes } });
  }
  await stops(/names may not contain quotes/, { profile: { tradeNotes: { ...party.tradeNotes, doors: "doors & locks" } } });
  // A name for a line that is not there, or one that nobody could read.
  for (const tradeNames of [null, ["Doors"], "Doors", { roofs: "Roofs" }, { doors: " " }, { doors: 5 }, { doors: "x".repeat(41) }]) {
    await stops(/tradeNames gives trades, and nothing else, a name for people, in up to 40 characters/, { profile: { tradeNames } });
  }
  await stops(/names may not contain quotes/, { profile: { tradeNames: { doors: "Doors & locks" } } });
  for (const decline of ["doors", "No quote", 5]) await stops(/decline is a word of the same kind that is none of the trades/, { profile: { decline } });
  for (const trades of [["painting", "Doors"], ["painting", "doors", "doors"]]) await stops(/trades are lower case words joined by _, each once/, { profile: { trades } });
  for (const offerAction of [{ name: "book_visit" }, { name: "Price job" }, { trade: "borough" }, { trade: "order" }, { correctBy: "due`" }, { price: "usd" }]) await stops(/offerAction has name, trade, borough and correctBy/, { profile: { offerAction } });
  // Names of its own, one or all: the others stay the usual ones.
  await writeFile(path.join(site, "party.json"), JSON.stringify({ ...party, offerAction: { name: "estimate", correctBy: "deadline" } }));
  await writeFile(path.join(site, "private/terms.json"), JSON.stringify(terms));
  await node(dir, "parties/build.mjs");
  const built = await json(path.join(dir, "dist/parties/fernhill/public/fernhill_repairs.network.json"));
  assert.match(built.tools[0].instructions, /call website_estimate once, with trade \(the kind of work\), borough \(the borough\) and deadline \(the correct-by date\)/);
});

test("the main site's build stops on a copied network name or offer prefix, and on a fifth contractor", async () => {
  const dir = await clone("copied");
  const site = await addFernhill(dir, { network: "larkspur_repairs" });
  const build = () => node(dir, "site/build.mjs", "--partners", [...IDS, "fifth"].map((id, i) => `${id}=http://localhost:${19000 + i}`).join());
  const party = await json(path.join(site, "party.json"));
  await assert.rejects(build(), /network "larkspur_repairs" is another party's/);
  await writeFile(path.join(site, "party.json"), JSON.stringify({ ...party, network: "fernhill_repairs", offerPrefix: "LK" }));
  await assert.rejects(build(), /offerPrefix "LK" is another party's/);
  for (const [id, offerPrefix] of [["fernhill", "FH"], ["fifth", "FI"]]) {
    if (offerPrefix === "FI") await build();
    await mkdir(path.join(dir, "parties/sites", id), { recursive: true });
    await writeFile(path.join(dir, "parties/sites", id, "party.json"), JSON.stringify({ ...party, id, network: `${id}_repairs`, offerPrefix }));
  }
  await assert.rejects(build(), /5 contractors in parties\/sites: one message asks at most 4/);
});

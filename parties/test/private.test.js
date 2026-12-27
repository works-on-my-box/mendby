// The build with --private: the sites that go online take their private terms and their signing
// keys from a folder outside this repository, so nothing in their build is one of the examples
// kept here, and the folder's files stay on the server like the examples do. And a local build
// that takes only the keys from there (keysDir), for recording the example run.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { chmod, cp, mkdir, mkdtemp, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { readSigned } from "../../accord/signed.js";
import { buildParties } from "../build.mjs";
import { addDays, todayIn } from "../lib/dates.js";
import { newKey, signStatement } from "../lib/sign.js";
import { startSite } from "../serve.mjs";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const SITES = path.join(ROOT, "parties", "sites");
const CONTRACTORS = ["larkspur", "tamarack", "thriftwell"];
const FILES = { ...Object.fromEntries(CONTRACTORS.map((id) => [id, ["key.json", "terms.json"]])), "tenant-door": ["door.json", "key.json"] };
const read = async (...parts) => JSON.parse(await readFile(path.join(...parts), "utf8"));
const job = () => ({ trade: "plaster_paint", borough: "BROOKLYN", correctBy: addDays(todayIn(), 20), order: "PAINT THE PLASTERED SURFACES" });
const run = promisify(execFile);
const makeKey = (folder) => run(process.execPath, [path.join(ROOT, "parties", "make-key.mjs"), folder]);

let temp, own, built, earlier;
const sites = {};

// Other terms than the examples in every value the build looks at.
function changed(example) {
  const shift = (hours) => Object.fromEntries(Object.entries(hours).map(([day, times]) => [day, times.map((t) => t.replace(/^\d\d/, (h) => String(Number(h) + 2).padStart(2, "0")))]));
  if (!example.calendar) return { ...example, hours: shift(example.hours), away: ["2030-01-01"] };
  const trades = Object.fromEntries(Object.entries(example.trades).map(([trade, { list, floor }]) => [trade, { list: list + 7, floor: Number((floor + 7).toFixed(2)) }]));
  return { ...example, trades, calendar: { ...example.calendar, hours: shift(example.calendar.hours), closed: ["2030-01-01"] } };
}

before(async () => {
  temp = await mkdtemp(path.join(os.tmpdir(), "party-terms-"));
  own = path.join(temp, "own");
  // Larkspur has changed its key once: the public part of the one before is still in its key file.
  earlier = (await newKey()).x;
  for (const [id, files] of Object.entries(FILES)) {
    await mkdir(path.join(own, id), { recursive: true });
    for (const file of files) {
      const value = file === "key.json" ? { note: "test", ...await newKey(), previous: id === "larkspur" ? [earlier] : [] }
        : changed(await read(SITES, id, "private", file));
      await writeFile(path.join(own, id, file), JSON.stringify(value));
    }
  }
  built = await buildParties({ out: path.join(temp, "built"), privateDir: own });
  for (const site of built) sites[site.id] = await startSite(site.dir);
});

after(async () => {
  for (const site of Object.values(sites)) await site.close();
  if (temp) await rm(temp, { recursive: true, force: true });
});

const post = async (id, name, body) => (await fetch(`${sites[id].origin}/api/${name}`,
  { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
const partyFile = (dir) => read(dir, "public", ".well-known", "accord-party.json");
const published = async (dir) => (await partyFile(dir)).keys.map((key) => key.x);
// Every file of a build as text, with where it is.
async function* textsOf(dir) {
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (entry.isFile()) yield [entry.name, await readFile(path.join(entry.parentPath ?? entry.path, entry.name), "utf8")];
  }
}

test("the sites answer by the terms of the folder, not by the examples", async () => {
  assert.deepEqual(built.map((site) => [site.id, site.terms]), Object.keys(FILES).sort().map((id) => [id, "own"]));
  const offer = await post("larkspur", "offer", job());
  assert.equal(offer.usd, (await read(own, "larkspur", "terms.json")).trades.plaster_paint.list);
  assert.ok(offer.windows.every((w) => /T(11|15):00$/.test(w)), offer.windows.join(" "));
  const day = [1, 2, 3, 4, 5, 6, 7].map((d) => addDays(todayIn(), d)).find((d) => new Date(`${d}T00:00:00Z`).getUTCDay() === 1);
  const windows = [`${day}T13:00`, `${day}T15:00`];
  const list = async (key) => signStatement({ format: "offered-times/1", party: "larkspur", day: todayIn(), validUntil: todayIn(), windows }, key);
  const { answers } = await post("tenant-door", "answer", { windows, offered: [await list(await read(own, "larkspur", "key.json"))] });
  assert.deepEqual(answers.map((a) => a.answer), ["no", "yes"]);
  // A list signed with the example key, which anyone can read, opens nothing here.
  const example = await post("tenant-door", "answer", { windows, offered: [await list(await read(SITES, "larkspur", "private", "key.json"))] });
  assert.deepEqual(Object.keys(example), ["ok", "reason"]);
});

test("a key that a contractor has changed opens no door: the tenant's page answers only for lists signed with the key it signs with now", async () => {
  // Larkspur changed its key: the old one is still among its public keys, for the receipts signed with it.
  const [old, now] = [await newKey(), await newKey()];
  const folder = path.join(temp, "changed-key");
  await cp(own, folder, { recursive: true });
  await writeFile(path.join(folder, "larkspur", "key.json"), JSON.stringify({ note: "test", ...now, previous: [old.x] }));
  const parties = await buildParties({ out: path.join(temp, "changed-key-build"), privateDir: folder });
  assert.deepEqual(await published(parties[0].dir), [now.x, old.x]);
  const door = await startSite(parties.find((site) => site.id === "tenant-door").dir);
  const windows = [`${addDays(todayIn(), 3)}T13:00`];
  const ask = async (key) => (await fetch(`${door.origin}/api/answer`, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ windows, offered: [await signStatement({ format: "offered-times/1", party: "larkspur", day: todayIn(), validUntil: todayIn(), windows }, key)] }) })).json();
  const [taken, good] = [await ask(old), await ask(now)];
  await door.close();
  assert.deepEqual(Object.keys(taken), ["ok", "reason"]);
  assert.match(taken.reason, /^This page answers a repair site that brings a contractor's signed list/);
  assert.equal(good.ok, true);
});

test("a site holds the keys of the other side of a visit, the one each signs with now, in every kind of build", async () => {
  const builds = { "with --private": built, "a local build": await buildParties({ out: path.join(temp, "known-local") }), "with keysDir": await buildParties({ out: path.join(temp, "known-keys"), keysDir: own }) };
  const examples = await Promise.all(CONTRACTORS.map(async (id) => (await read(SITES, id, "private", "key.json")).x));
  for (const [kind, parties] of Object.entries(builds)) {
    const dirOf = (id) => parties.find((site) => site.id === id).dir;
    const known = await read(dirOf("tenant-door"), "known-parties.json");
    assert.deepEqual(known, Object.fromEntries(await Promise.all(CONTRACTORS.map(async (id) => [id, (await partyFile(dirOf(id))).keys.slice(0, 1)]))), kind);
    for (const id of CONTRACTORS) assert.equal(known[id][0].x, (await read(dirOf(id), "private", "key.json")).x, `${kind}: ${id}'s own key`);
    assert.equal(examples.some((x) => JSON.stringify(known).includes(x)), kind === "a local build", kind);
    // A contractor knows the tenant's page and no other contractor.
    const { x } = await read(dirOf("tenant-door"), "private", "key.json");
    for (const id of CONTRACTORS) assert.deepEqual(await read(dirOf(id), "known-parties.json"), { "tenant-door": [{ kty: "OKP", crv: "Ed25519", x }] }, `${kind}: ${id}`);
    assert.equal(x === (await read(SITES, "tenant-door", "private", "key.json")).x, kind === "a local build", kind);
  }
  for (const id of Object.keys(FILES)) assert.equal((await fetch(`${sites[id].origin}/known-parties.json`)).status, 404, id);
});

test("each site signs with the key of the folder and publishes its public part, then the ones it used before", async () => {
  for (const { id, dir } of built) {
    const { x } = await read(own, id, "key.json");
    assert.deepEqual(await published(dir), id === "larkspur" ? [x, earlier] : [x], id);
  }
  const offer = await post("larkspur", "offer", job());
  assert.equal((await readSigned(offer.signed, [{ x: (await read(own, "larkspur", "key.json")).x }]))?.party, "larkspur");
});

test("no value of an example is in any file of the build, and no private file is served", async () => {
  const keys = await Promise.all(Object.keys(FILES).map((id) => read(SITES, id, "private", "key.json")));
  for (const { id, dir } of built) {
    const example = await read(SITES, id, "private", FILES[id].find((name) => name !== "key.json"));
    const values = [JSON.stringify(example.hours ?? example.calendar.hours), JSON.stringify(example.away ?? example.calendar.closed),
      ...Object.values(example.trades ?? {}).flatMap(({ list, floor }) => [`"list":${list},`, String(floor)]), ...keys.flatMap((key) => [key.x, key.d])];
    for await (const [name, text] of textsOf(dir)) {
      for (const value of values) assert.ok(!text.replace(/\s/g, "").includes(value), `${value} of ${id} in ${name}`);
    }
    for (const pathname of FILES[id].flatMap((file) => [`/private/${file}`, `/${id}/${file}`, `/${file}`])) {
      assert.equal((await fetch(sites[id].origin + pathname)).status, 404, `${id} ${pathname}`);
    }
  }
});

test("the private files of a build are for its owner only, also when an earlier build left them open", async () => {
  const out = path.join(temp, "modes");
  const modes = async () => Promise.all(Object.entries(FILES).flatMap(([id, files]) => files.map(async (file) => (await stat(path.join(out, id, "private", file))).mode & 0o777)));
  await buildParties({ out, privateDir: own });
  assert.deepEqual(new Set(await modes()), new Set([0o600]));
  for (const [id, files] of Object.entries(FILES)) for (const file of files) await chmod(path.join(out, id, "private", file), 0o644);
  await buildParties({ out, privateDir: own });
  assert.deepEqual(new Set(await modes()), new Set([0o600]));
});

test("a local build publishes the example key, then the other public keys party.json lists; a build with --private does not read that list", async () => {
  for (const site of await buildParties({ out: path.join(temp, "local") })) {
    const { x } = await read(SITES, site.id, "private", "key.json");
    const { knownKeys = [] } = await read(SITES, site.id, "party.json");
    assert.deepEqual(await published(site.dir), [...new Set([x, ...knownKeys])], site.id);
  }
  // The same build in a copy of this repository where Larkspur's party.json lists three keys: the
  // example's own, one of its site online, and that one again.
  const copy = path.join(temp, "copy");
  for (const part of ["accord", "parties", "site/lib", "site/public/js/place.js", "package.json", "site.config.json"]) await cp(path.join(ROOT, part), path.join(copy, part), { recursive: true });
  const profile = path.join(copy, "parties", "sites", "larkspur", "party.json");
  const party = await read(profile);
  const { x } = await read(SITES, "larkspur", "private", "key.json");
  const online = (await newKey()).x;
  const list = (knownKeys) => writeFile(profile, JSON.stringify({ ...party, knownKeys }));
  const build = (await import(pathToFileURL(path.join(copy, "parties", "build.mjs")).href)).buildParties;
  await list([x, online, online]);
  const [local] = await build({ out: path.join(temp, "copy-local") });
  assert.deepEqual(await published(local.dir), [x, online]);
  const [withOwn] = await build({ out: path.join(temp, "copy-own"), privateDir: own });
  assert.deepEqual(await published(withOwn.dir), [(await read(own, "larkspur", "key.json")).x, earlier]);
  for (const wrong of ["x", ["short"], [`${online}A`], [{ x: online }]]) {
    await list(wrong);
    await assert.rejects(build({ out: path.join(temp, "copy-local") }), /larkspur\/party\.json: knownKeys must be a list of public keys/);
  }
});

test("a local build with keysDir signs with the keys of that folder and keeps the terms of the examples", async () => {
  // The folder holds the private terms of the sites online too, as the one for --private: only key.json is read.
  const out = path.join(temp, "keys-only");
  const sitesBuilt = await buildParties({ out, keysDir: own });
  for (const { id, dir, terms } of sitesBuilt) {
    assert.equal(terms, "example");
    for (const file of FILES[id]) {
      const from = file === "key.json" ? path.join(own, id) : path.join(SITES, id, "private");
      assert.deepEqual(await read(dir, "private", file), await read(from, file), `${id} ${file}`);
    }
    const { x, previous } = await read(own, id, "key.json");
    assert.deepEqual((await published(dir)).slice(0, 1 + previous.length), [x, ...previous], id);
    assert.ok(!(await published(dir)).includes((await read(SITES, id, "private", "key.json")).x), `${id}: the example key is not published`);
  }
  const site = await startSite(sitesBuilt.find(({ id }) => id === "larkspur").dir);
  const offer = await (await fetch(`${site.origin}/api/offer`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(job()) })).json();
  await site.close();
  assert.equal(offer.usd, (await read(SITES, "larkspur", "private", "terms.json")).trades.plaster_paint.list);
  assert.equal((await readSigned(offer.signed, [{ x: (await read(own, "larkspur", "key.json")).x }]))?.party, "larkspur");

  // The key passes the same checks as with --private.
  const key = await read(own, "larkspur", "key.json");
  const withKey = async (name, value) => {
    const keysDir = path.join(temp, `keys-${name}`);
    await cp(own, keysDir, { recursive: true });
    await writeFile(path.join(keysDir, "larkspur", "key.json"), JSON.stringify(value));
    return buildParties({ out: path.join(temp, "keys-refused"), keysDir });
  };
  const EXAMPLE_KEY = /^Error: larkspur: key\.json is an example key, which anyone can read$/;
  await assert.rejects(withKey("own-example", await read(SITES, "larkspur", "private", "key.json")), EXAMPLE_KEY);
  await assert.rejects(withKey("other-example", await read(SITES, "tenant-door", "private", "key.json")), EXAMPLE_KEY);
  await assert.rejects(withKey("two-halves", { ...key, x: (await newKey()).x }), /^Error: larkspur: key\.json: x is not the public part of d$/);
  await assert.rejects(withKey("no-list", { ...key, previous: undefined }), /key\.json needs the fields note, kty, crv, x, d, previous/);
  await assert.rejects(buildParties({ out: path.join(temp, "keys-refused"), keysDir: path.join(temp, "nowhere") }), /nowhere.larkspur.key\.json/);
});

test("make-key.mjs writes a key that the build takes, shows its public part only and never writes over a key", async () => {
  const folder = path.join(temp, "made");
  await cp(own, folder, { recursive: true });
  const file = path.join(folder, "tenant-door", "key.json");
  await rename(file, path.join(temp, "old-key.json"));
  const { stdout } = await makeKey(path.join(folder, "tenant-door"));
  const text = await readFile(file, "utf8");
  const key = JSON.parse(text);
  assert.deepEqual([Object.keys(key), key.kty, key.crv, key.previous], [["note", "kty", "crv", "x", "d", "previous"], "OKP", "Ed25519", []]);
  assert.equal((await stat(file)).mode & 0o777, 0o600);
  assert.ok(stdout.includes(key.x) && !stdout.includes(key.d));
  const made = await buildParties({ out: path.join(temp, "made-build"), privateDir: folder });
  assert.deepEqual(await published(made.find((site) => site.id === "tenant-door").dir), [key.x]);
  await assert.rejects(makeKey(path.join(folder, "tenant-door")), (error) => error.code === 1 && /key\.json is there already/.test(error.stderr) && !error.stderr.includes(key.d));
  assert.equal(await readFile(file, "utf8"), text);
  assert.notEqual((await read(own, "tenant-door", "key.json")).x, key.x);
});

test("the build stops when a party has no terms or key of its own, or has a value of an example", async () => {
  const out = path.join(temp, "refused");
  const variant = async (name, change) => {
    const dir = path.join(temp, name);
    await cp(own, dir, { recursive: true });
    await change(dir);
    return buildParties({ out, privateDir: dir });
  };
  const put = (dir, id, file, value) => writeFile(path.join(dir, id, file), JSON.stringify(value));
  const example = await read(SITES, "larkspur", "private", "terms.json");

  await assert.rejects(buildParties({ out, privateDir: path.join(temp, "nowhere") }), /larkspur: --private needs .*nowhere.larkspur.key\.json, terms\.json/);
  await assert.rejects(variant("extra", (dir) => writeFile(path.join(dir, "larkspur", "notes.txt"), "x")), /and nothing else there/);
  await assert.rejects(variant("copied", (dir) => put(dir, "larkspur", "terms.json", example)), /larkspur: terms\.json has values of the example/);
  await assert.rejects(variant("one-price", async (dir) => {
    const terms = await read(dir, "larkspur", "terms.json");
    terms.trades.cabinets.floor = example.trades.cabinets.floor;
    await put(dir, "larkspur", "terms.json", terms);
  }), /values of the example, which anyone can read: cabinets floor 183\.17$/);
  await assert.rejects(variant("no-days-off", async (dir) => {
    const { away, ...door } = await read(dir, "tenant-door", "door.json");
    await put(dir, "tenant-door", "door.json", door);
  }), /tenant-door: door\.json needs the fields note, hours, away/);
  // The longest visit a yes is for: left out, and what no answer line could carry.
  await assert.rejects(variant("no-longest", async (dir) => {
    const { longestVisitHours, ...door } = await read(dir, "tenant-door", "door.json");
    await put(dir, "tenant-door", "door.json", door);
  }), /tenant-door: door\.json needs the fields .*longestVisitHours$/);
  for (const [i, longestVisitHours] of [0, 100, 2.5, "3", null].entries()) {
    await assert.rejects(variant(`longest-${i}`, async (dir) => put(dir, "tenant-door", "door.json", { ...await read(dir, "tenant-door", "door.json"), longestVisitHours })),
      /^Error: tenant-door: door\.json: longestVisitHours, the longest visit a yes is for, must be a whole number from 1 to 99$/, String(longestVisitHours));
  }
  // The hours of one trade and the days its work goes on, when they are given.
  for (const [name, own, reason] of [["trade-hours", { hours: 0 }, "hours must be a whole number from 1 to 99"], ["trade-days", { finishDays: 1.5 }, "finishDays must be a whole number from 0 to 99"]]) {
    await assert.rejects(variant(name, async (dir) => {
      const terms = await read(dir, "larkspur", "terms.json");
      Object.assign(terms.trades.cabinets, own);
      await put(dir, "larkspur", "terms.json", terms);
    }), { message: `larkspur: terms.json: cabinets: ${reason}` });
  }
  // Prices under the names of the version before: the message says which names the profile has.
  await assert.rejects(variant("old-names", async (dir) => {
    const terms = await read(dir, "larkspur", "terms.json");
    const { plaster_paint: a, doors_locks: b, cabinets: c } = terms.trades;
    await put(dir, "larkspur", "terms.json", { ...terms, trades: { plaster_paint: a, doors_floors: b, carpentry: c } });
  }), { message: "larkspur: private terms price carpentry,doors_floors,plaster_paint, the profile lists plaster_paint,doors_locks,floors_tiles,windows,cabinets,detectors,roof_leaks" });

  // The signing key: missing, an example's (this party's, another party's, or only named as an
  // earlier one), two halves of different keys, or not a key.
  await assert.rejects(variant("no-key", (dir) => rename(path.join(dir, "larkspur", "key.json"), path.join(temp, "moved-key.json"))),
    /larkspur: --private needs .*key\.json, terms\.json, and nothing else there/);
  const key = await read(own, "larkspur", "key.json");
  const examples = { own: await read(SITES, "larkspur", "private", "key.json"), other: await read(SITES, "tenant-door", "private", "key.json") };
  const withKey = (name, value) => variant(name, (dir) => put(dir, "larkspur", "key.json", value));
  const EXAMPLE_KEY = /^Error: larkspur: key\.json is an example key, which anyone can read$/;
  await assert.rejects(withKey("own-example", examples.own), EXAMPLE_KEY);
  await assert.rejects(withKey("other-example", examples.other), EXAMPLE_KEY);
  await assert.rejects(withKey("example-before", { ...key, previous: [earlier, examples.other.x] }), EXAMPLE_KEY);
  await assert.rejects(withKey("two-halves", { ...key, x: (await newKey()).x }), /^Error: larkspur: key\.json: x is not the public part of d$/);
  // The private part put among the earlier public keys, which the build publishes.
  await assert.rejects(withKey("private-before", { ...key, previous: [earlier, key.d] }),
    (error) => error.message === "larkspur: key.json: previous has the private part of the key, and the build publishes that list");
  await assert.rejects(withKey("no-list", { ...key, previous: undefined }), /key\.json needs the fields note, kty, crv, x, d, previous/);
  // The same 32 bytes written with other spare bits at the end are not taken for another key.
  const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
  const respelled = examples.other.x.slice(0, -1) + ALPHABET[ALPHABET.indexOf(examples.other.x.at(-1)) + 1];
  assert.deepEqual(Buffer.from(respelled, "base64url"), Buffer.from(examples.other.x, "base64url"));
  for (const [name, change] of Object.entries({ respelled: { previous: [respelled] }, text: { previous: earlier }, curve: { crv: "Ed448" }, short: { x: key.x.slice(1) } })) {
    await assert.rejects(withKey(`not-a-key-${name}`, { ...key, ...change }), /^Error: larkspur: key\.json is not an Ed25519 key as make-key\.mjs writes it$/, name);
  }
  // No message quotes the file.
  await assert.rejects(variant("cut", async (dir) => writeFile(path.join(dir, "larkspur", "key.json"), JSON.stringify(key).slice(0, -4))),
    (error) => /key\.json is not JSON/.test(error.message) && !error.message.includes(key.d.slice(0, 8)));
});

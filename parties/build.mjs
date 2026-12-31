// Builds the party sites: one folder per data set in parties/sites/, ready for Cloudflare Pages
// and for the local server (serve.mjs).
//
//   node parties/build.mjs [--out dist/parties] [--callers ORIGIN,ORIGIN] [--runtime DIR]
//                          [--private DIR]
//
//   <out>/<id>/public/      the site: the role's template with the party's data filled in
//   <out>/<id>/functions/   the role's server functions (Pages Functions)
//   <out>/<id>/lib/         code the functions share
//   <out>/<id>/party.json   the public profile (package.json marks the code as ES modules)
//   <out>/<id>/known-parties.json   the public keys, by id, that this site takes another side's signed
//                           answer by, each the one that side signs with in this build. The tenant's
//                           page has the contractors' keys and answers only about times signed with one
//                           of them (lib/tenant.js); a contractor has the tenant's page's key and books
//                           a visit inside an apartment only on a yes signed with it (lib/contractor.js).
//                           So after a party changes its key the other side is built and deployed too
//   <out>/<id>/examples.json   on the tenant's page: its example notes, and what the model read in them on
//                           a day that is named, for when the model does not answer
//   <out>/<id>/private/     the party's private terms and its signing key: read by the functions,
//                           never served
//
// A party whose site somebody else runs has only its party.json in parties/sites/<id>/, with the
// site's address in site and its public key first in knownKeys (parties/README.md, "Connect a
// contractor"). Nothing is built for it; its key goes into the other side's known-parties.json.
//
// On Pages, deploy <out>/<id>/public from inside <out>/<id>, where functions/ is found.
// --callers: origins of the sites allowed to book in a contractor's window and to ask the tenant's
// page (default: the main site on its usual local address); any site can ask for an offer. --runtime: a copy of the agentic-web browser runtime,
// copied into each site as runtime/; the assistant on the page needs it, the functions do not.
// --private: a folder outside this repository with the private terms of the sites that go
// online, DIR/<id>/ with the same files as parties/sites/<id>/private/. The files in this
// repository are examples that anyone can read, so without --private the build is for a local
// run and for the tests; with it, every party must have its own files there.
// private/key.json is the key the party signs its answers with (make-key.mjs makes one). The
// party file publishes its public part first, then the public keys the party used before
// (previous in key.json). Without --private it also lists knownKeys of party.json, such as the key
// of the same party's site online: a local site then stands by what that site signed. With
// --private that list is not read, and no key of this repository is taken.
// keysDir of buildParties(): a local build that takes only DIR/<id>/key.json from such a folder,
// with the checks of --private, and keeps the example terms (scenario/run.mjs --party-keys).
// A build writes over an earlier one and stops if the earlier one left files this build would
// not write.

import { chmod, mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { madeBy } from "../accord/signed.js";
import { declineOf, tradeName } from "./lib/contractor.js";
import { isDate } from "./lib/dates.js";
import { MAX_NOTE } from "./lib/note.js";
import { MAX_ORDER } from "./lib/offer-line.js";
import { MAX_LISTS } from "./lib/offered-times.js";
import { MAX_STATEMENT, publicKey, signStatement } from "./lib/sign.js";
import { HORIZON_DAYS, MAX_WINDOWS } from "./lib/tenant.js";
import { offerAction, priceList } from "./templates/contractor/network.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_CALLERS = ["http://127.0.0.1:18080"];
const DAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const BOROUGHS = ["BROOKLYN", "QUEENS", "MANHATTAN", "BRONX", "STATEN ISLAND"];
const SHEETS = ["#ffe98a", "#ffcfc7", "#cfe2ff"]; // canary, pink and sky of site/public/face.css, in the order of site/lib/film.mjs
const UNSAFE = /["<>&\\`$]/;

export async function buildParties({ out, callers = DEFAULT_CALLERS, runtime = null, privateDir = null, keysDir = null }) {
  // The browser compares the caller's origin letter by letter: with a slash at the end nothing would match.
  const odd = callers.find((caller) => !isOrigin(caller));
  if (odd !== undefined) throw new Error(`--callers: "${odd}" is not an origin such as https://mendby.example, with no slash at the end`);
  const parties = [];
  for (const id of (await readdir(path.join(HERE, "sites"))).sort()) {
    parties.push(await readParty(id, privateDir && path.join(privateDir, id), keysDir && path.join(keysDir, id)));
  }
  // A copied key.json or knownKeys: one site could then sign as the other.
  const owner = new Map();
  for (const { party, keys } of parties) for (const { x } of keys) {
    if (owner.has(x) && owner.get(x) !== party.id) throw new Error(`${party.id} and ${owner.get(x)} have the same key ${x}: each party needs its own, from make-key.mjs`);
    owner.set(x, party.id);
  }
  const tenants = parties.filter(({ party }) => party.role === "tenant").map(({ party }) => party.id);
  if (tenants.length > 1) throw new Error(`${tenants.join(" and ")} are both a tenant's page: a repair visit has one`);
  // For the other side of a visit: the key a site signs with in this same build, and none of the others it
  // publishes. Those are for receipts signed earlier; a list of times and a tenant's answer live one day,
  // and a key that was changed because somebody took it must not open the door.
  const knownTo = (role) => Object.fromEntries(parties.filter(({ party }) => party.role !== role).map(({ party, keys }) => [party.id, keys.slice(0, 1)]));
  const built = [];
  // The paper of a contractor's price list, as on the main site: by its place among the contractors, whoever runs their sites.
  const contractors = parties.filter(({ party }) => party.role === "contractor");
  const sheetOf = (read) => SHEETS[contractors.indexOf(read) % SHEETS.length];
  for (const read of parties.filter(({ party }) => !party.site)) built.push(await buildParty(read, path.join(out, read.party.id), callers, runtime, knownTo(read.party.role), sheetOf(read)));
  return built;
}

// A party's profile, the files that stay private with where each comes from, and its public keys.
async function readParty(id, ownTerms, ownKey) {
  const siteDir = path.join(HERE, "sites", id);
  const party = await readJson(path.join(siteDir, "party.json"));
  if (party.site) {
    checkParty(id, party);
    if ((await listFiles(path.join(siteDir, "private"))).length) throw new Error(`${id}: party.json has site, so somebody else runs it and private/ does not belong here`);
    if ((ownTerms || ownKey) && (await exampleKeys()).has(party.knownKeys[0])) throw new Error(`${id}: the first of knownKeys is an example key, which anyone can sign with`);
    return { party, keys: party.knownKeys.map((x) => publicKey({ x })) };
  }
  const examples = path.join(siteDir, "private");
  const privateDir = ownTerms ?? examples;
  const privateFiles = ownTerms ? await checkOwnTerms(id, examples, ownTerms) : await listFiles(examples);
  if (ownKey) await checkOwnFile(id, examples, ownKey, "key.json");
  const privateFile = (name) => path.join(ownKey && name === "key.json" ? ownKey : privateDir, name);
  checkParty(id, party);
  if (party.role === "contractor") {
    const terms = await readJson(path.join(privateDir, "terms.json"));
    const priced = Object.keys(terms.trades).sort().join();
    if (priced !== [...party.trades].sort().join()) throw new Error(`${id}: private terms price ${priced}, the profile lists ${party.trades}`);
    for (const [trade, own] of Object.entries(terms.trades)) {
      for (const [field, least] of [["hours", 1], ["finishDays", 0]]) {
        if (own[field] !== undefined && !fitsLine(own[field], least)) throw new Error(`${id}: terms.json: ${trade}: ${field} must be a whole number from ${least} to 99`);
      }
    }
    checkCalendar(id, terms.calendar);
  } else if (!fitsLine((await readJson(path.join(privateDir, "door.json"))).longestVisitHours, 1)) {
    throw new Error(`${id}: door.json: longestVisitHours, the longest visit a yes is for, must be a whole number from 1 to 99`);
  }
  const key = await readKey(id, privateFile("key.json"));
  const keys = [...new Set([key.x, ...key.previous, ...(ownTerms ? [] : party.knownKeys ?? [])])].map((x) => publicKey({ x }));
  return { party, keys, terms: ownTerms ? "own" : "example", privateFiles: privateFiles.map((rel) => [rel, privateFile(rel)]) };
}

async function buildParty({ party, keys, terms, privateFiles }, dir, callers, runtime, known, sheet) {
  const written = new Set();
  // mode: the file's permissions, also when an earlier build left it with others.
  const put = async (rel, content, mode = null) => {
    await mkdir(path.dirname(path.join(dir, rel)), { recursive: true });
    await writeFile(path.join(dir, rel), content, mode && { mode });
    if (mode) await chmod(path.join(dir, rel), mode);
    written.add(rel.split(path.sep).join("/"));
  };

  const template = path.join(HERE, "templates", party.role);
  const { name: product } = await readJson(path.join(HERE, "..", "site.config.json"));
  const examples = party.role === "tenant" ? await readJson(path.join(HERE, "sites", party.id, "examples.json")) : null;
  const values = fill(party, callers, product, sheet, examples);
  // Of the private door times this one number is on the page, as it is in every answer: the buttons for the length of a visit go up to it.
  if (party.role === "tenant") values.longestVisit = String((await readJson(new Map(privateFiles).get("door.json"))).longestVisitHours);
  // What both roles have as it is: the fonts.
  const shared = path.join(HERE, "templates", "shared", "public");
  for (const rel of await listFiles(shared)) await put(path.join("public", rel), await readFile(path.join(shared, rel)));
  const pages = await listFiles(path.join(template, "public"));
  // marks/<id>.svg is that party's own mark: its site has it as mark.svg, and none of the others'.
  const ownMark = path.join("marks", `${party.id}.svg`);
  for (const rel of pages.filter((page) => path.dirname(page) !== "marks")) {
    const text = await readFile(path.join(template, "public", rel === "mark.svg" && pages.includes(ownMark) ? ownMark : rel), "utf8");
    await put(path.join("public", rel), text.replace(/\{\{(\w+)\}\}/g, (_, key) => {
      if (!(key in values)) throw new Error(`${party.role}/public/${rel}: no value for {{${key}}}`);
      return values[key];
    }));
  }
  const { network } = await import(pathToFileURL(path.join(template, "network.mjs")));
  const net = `${JSON.stringify(network(party), null, 2)}\n`;
  await put(path.join("public", `${party.network}.network.json`), net);
  await put(path.join("public", `${party.network}.hocon`),
    `# ${party.name} assistant. Written by the party build from its role's network.mjs; JSON is valid HOCON.\n${net}`);
  await put(path.join("public", ".well-known", "accord-party.json"), `${JSON.stringify(partyFile(party, keys), null, 2)}\n`);
  if (runtime) {
    for (const rel of await listFiles(runtime)) await put(path.join("public", "runtime", rel), await readFile(path.join(runtime, rel)));
    // The assistant's settings take a pasted key here as on the main site.
    await put(path.join("public", "js", "key-address.js"), await readFile(path.join(HERE, "..", "site", "public", "js", "key-address.js")));
  }

  for (const rel of await listFiles(path.join(template, "functions"))) {
    await put(path.join("functions", rel), await readFile(path.join(template, "functions", rel)));
  }
  for (const rel of await listFiles(path.join(HERE, "lib"))) await put(path.join("lib", rel), await readFile(path.join(HERE, "lib", rel)));
  // The page shows dates the way the main site does, and a contractor's window a place in a building.
  await put(path.join("public", "js", "when.js"), await readFile(path.join(HERE, "lib", "when.js")));
  if (party.role === "contractor") await put(path.join("public", "js", "place.js"), await readFile(path.join(HERE, "..", "site", "public", "js", "place.js")));
  else {
    // The tenant's page has notes read by the main site's small model, counted by its counter (lib/read-note.js).
    for (const file of ["site-model.js", "counts.js"]) await put(path.join("lib", file), await readFile(path.join(HERE, "..", "site", "lib", file)));
    await put("examples.json", `${JSON.stringify(examples, null, 2)}\n`);
  }
  await put("package.json", `${JSON.stringify({ private: true, type: "module" }, null, 2)}\n`);
  await put("party.json", await readFile(path.join(HERE, "sites", party.id, "party.json")));
  await put("known-parties.json", `${JSON.stringify(known, null, 2)}\n`);
  for (const [rel, file] of privateFiles) await put(path.join("private", rel), await readFile(file), 0o600);

  const stale = (await listFiles(dir)).map((rel) => rel.split(path.sep).join("/"))
    .filter((rel) => !written.has(rel) && !rel.startsWith(".wrangler/"));
  if (stale.length) throw new Error(`${dir} has files from an earlier build: ${stale.join(", ")}. Remove them and build again.`);
  return { id: party.id, role: party.role, dir, terms, knows: Object.keys(known) };
}

// A party's private terms and key from outside this repository: the same files with the same
// fields as its examples, and not one value left as in the examples.
async function checkOwnTerms(id, examples, dir) {
  const names = await listFiles(examples);
  if ((await listFiles(dir)).join() !== names.join()) throw new Error(`${id}: --private needs ${path.join(dir, names.join(", "))}, and nothing else there`);
  for (const name of names) await checkOwnFile(id, examples, dir, name);
  return names;
}

// One such file.
async function checkOwnFile(id, examples, dir, name) {
  const [example, own] = [await readJson(path.join(examples, name)), await readJson(path.join(dir, name))];
  if (Object.keys(own).sort().join() !== Object.keys(example).sort().join()) throw new Error(`${id}: ${name} needs the fields ${Object.keys(example).join(", ")}`);
  if (name === "key.json") {
    const shown = await exampleKeys();
    if ([own.x, own.d, own.previous].flat().some((part) => shown.has(part))) throw new Error(`${id}: key.json is an example key, which anyone can read`);
    return;
  }
  const same = [...privateValues(example)].filter((value) => privateValues(own).has(value));
  if (same.length) throw new Error(`${id}: ${name} has values of the example, which anyone can read: ${same.join("; ")}`);
}

// Both parts of every party's example key, and the public parts of the ones before it.
async function exampleKeys() {
  const parts = new Set();
  for (const id of await readdir(path.join(HERE, "sites"))) {
    if (!(await listFiles(path.join(HERE, "sites", id, "private"))).includes("key.json")) continue;
    const { x, d, previous } = await readJson(path.join(HERE, "sites", id, "private", "key.json"));
    for (const part of [x, d, ...previous]) parts.add(part);
  }
  return parts;
}

// 32 bytes in base64url as a JWK writes them, so that one key has one text.
const isKeyPart = (text) => typeof text === "string" && text.length === 43 && Buffer.from(text, "base64url").toString("base64url") === text;

// A party's signing key: { note, kty, crv, x, d, previous }. A trial signature shows that x, the
// part that gets published, belongs to d: not every runtime refuses a key whose halves do not
// fit when it reads it. No message quotes the key.
async function readKey(id, file) {
  const key = await readJson(file);
  if (key.kty !== "OKP" || key.crv !== "Ed25519" || !Array.isArray(key.previous) || ![key.x, key.d, ...key.previous].every(isKeyPart)) {
    throw new Error(`${id}: key.json is not an Ed25519 key as make-key.mjs writes it`);
  }
  if (key.previous.includes(key.d)) throw new Error(`${id}: key.json: previous has the private part of the key, and the build publishes that list`);
  const fits = await signStatement({ trial: id }, key).then((signed) => madeBy(signed, [publicKey(key)]), () => false);
  if (!fits) throw new Error(`${id}: key.json: x is not the public part of d`);
  return key;
}

// What a private file gives away: each price and lowest price, the working hours or door times,
// the closed days or days away.
function privateValues({ trades = {}, calendar, hours = calendar?.hours, away = calendar?.closed }) {
  return new Set([...Object.entries(trades).flatMap(([trade, { list, floor }]) => [`${trade} list ${list}`, `${trade} floor ${floor}`]),
    `hours ${JSON.stringify(hours)}`, `days off ${JSON.stringify(away)}`]);
}

// The open file a party publishes about itself (/.well-known/accord-party.json). The licence
// number is declared by the party; whoever reads it checks the number in a register. keys: the
// public keys its signatures are checked with, the one it signs with now first.
function partyFile(party, keys) {
  const base = { format: "accord-party/1", id: party.id, role: party.role, name: party.name, ...(party.sample ? { sample: true } : {}), ...(party.demoBooking ? { demoBooking: true } : {}), network: party.network, keys };
  if (party.role === "contractor") {
    return { ...base, licence: { ...party.licence, register: party.sample ? "sample register, not the city register" : "DCWP register of home improvement contractors" },
      trades: party.trades, tradeNames: party.tradeNames, tradeNotes: party.tradeNotes, boroughs: party.boroughs };
  }
  return base;
}

// product: the main site's name; the first caller is the main site, which the page's foot links.
// sheet: the paper of a contractor's price list; a tenant's page has none. examples: the example notes of a tenant's
// page; what the model once answered to them stays on its server.
function fill(party, callers, product, sheet, examples) {
  const values = {
    name: party.name,
    shortName: party.name.replace(/^Sample /, ""),
    product,
    home: `${callers[0].replace(/\/$/, "")}/`,
    network: party.network,
    desk: `${party.network}_desk`,
    colour: party.colour,
    callersJson: JSON.stringify(callers),
    maxStatement: String(MAX_STATEMENT),
  };
  values.sides = party.sample || party.demoBooking ? sidesLine(party.role, values) : "";
  if (party.role === "contractor") {
    Object.assign(values, (party.demoBooking ? demoWords : sampleWords)(values));
    const { name, trade, borough, correctBy } = offerAction(party);
    Object.assign(values, {
      sheet,
      offerAction: name, offerTrade: trade, offerBorough: borough, offerCorrectBy: correctBy,
      licenceLabel: party.licence.label,
      licenceNumber: party.licence.number,
      tradesJson: JSON.stringify([...party.trades, declineOf(party)]),
      tradeNamesJson: JSON.stringify(Object.fromEntries(party.trades.map((t) => [t, tradeName(party, t)]))),
      tradeHelpJson: JSON.stringify(`The kind of work, by this site's own price list. ${priceList(party).map((line) => `${line}.`).join(" ")}`),
      maxOrder: String(MAX_ORDER),
      boroughsJson: JSON.stringify(party.boroughs),
      priceListHtml: party.trades.map((t) => `<div><dt>${tradeName(party, t)}</dt><dd>${party.tradeNotes[t]}</dd></div>`).join(""),
      boroughList: listWords(party.boroughs.map(boroughName)),
    });
  } else {
    Object.assign(values, { maxWindows: String(MAX_WINDOWS), horizonDays: String(HORIZON_DAYS), maxLists: String(MAX_LISTS),
      maxNote: String(MAX_NOTE), notesJson: JSON.stringify(examples.notes.map(({ name, lang, note }) => ({ name, lang, note }))) });
  }
  return values;
}

// What the template says a contractor's site is, on its page and in its window: a sample; or, with demoBooking in party.json, a real company
// that has agreed to be shown, while whoever runs the main site runs this page for it, and a booking goes no further than this page.
export const DEMO_TAG = "real company, demo booking"; // the main site says it in the same words (site/build.mjs)
const sampleWords = ({ product }) => ({
  siteKind: "sample contractor site",
  band: `Sample contractor site in the ${product} partner sandbox — not a real company.`,
  licenceWord: "Sample license", licenceTag: " (sample)", windowTag: "sample", contractorTag: "", demoNote: "",
  bookingNote: "Sample site: no real contractor gets this booking, and your details and the address are not stored.",
  noBookings: "A sample contractor keeps no calendar of bookings, so the same hour can be booked twice. A real contractor's site answers from its own calendar.",
});
const demoWords = ({ product, shortName }) => ({
  siteKind: DEMO_TAG,
  band: `${shortName}: ${DEMO_TAG}. ${product} runs this page for it; nothing is sent to the company, and nobody comes.`,
  licenceWord: "License", licenceTag: "", windowTag: "demo booking", contractorTag: ` · ${DEMO_TAG}`,
  demoNote: ` ${shortName} is a real company, and a booking here is a demo: ${product} runs this page and holds its key, so the company itself has signed nothing and gets nothing.`,
  bookingNote: `Demo booking: ${shortName} is a real company and does not get it. Your details and the address are not stored.`,
  noBookings: `This is a demo booking: nothing is sent to ${shortName}, nobody comes, and the same hour can be booked twice.`,
});

// The first line of a sample's page: whose side of a repair visit it is, and the way to the list of
// the sides on the main site. Its second sentence shows only at #from-main, the address the main
// site opens this page with in a new tab.
function sidesLine(role, { product, home }) {
  return `<nav class="sides" aria-label="Sides of a repair visit"><p><b>${role === "tenant" ? "Tenant's" : "Contractor's"} side</b> of a repair visit on ${product}. `
    + `<a href="${home}#sides">See the owner's side and the other sites on ${product}</a></p><p class="came">${product} stays open in its own tab, as you left it.</p></nav>`;
}

function checkParty(id, party) {
  const fail = (what) => { throw new Error(`parties/sites/${id}/party.json: ${what}`); };
  if (party.id !== id) fail(`id must be "${id}", the folder name`);
  if (id === "owner") fail("owner is the id of the building's owner in every deal");
  if (!["contractor", "tenant"].includes(party.role)) fail(`unknown role "${party.role}"`);
  for (const key of ["name", "network", "colour"]) if (typeof party[key] !== "string" || !party[key]) fail(`${key} is missing`);
  if (!/^[a-z][a-z0-9_]{2,40}$/.test(party.network)) fail("network must be lower case letters, digits and _");
  if (!/^#[0-9a-f]{6}$/i.test(party.colour)) fail("colour must be #rrggbb");
  if (party.knownKeys !== undefined && !(Array.isArray(party.knownKeys) && party.knownKeys.every(isKeyPart))) fail("knownKeys must be a list of public keys, x of each as make-key.mjs prints it");
  if (party.site !== undefined) {
    if (!isOrigin(party.site)) fail("site must be the address of the party's site, such as https://repairs.example, with no path and no slash at the end");
    if (!party.knownKeys?.length) fail("with site, knownKeys needs the public key the party signs with");
  }
  const texts = [party.name, party.licence?.label, party.licence?.number, ...(party.trades ?? []), ...Object.values(party.tradeNames ?? {}), ...Object.values(party.tradeNotes ?? {}), ...(party.boroughs ?? [])];
  if (texts.some((t) => t != null && UNSAFE.test(t))) fail("names may not contain quotes, < > & \\ ` or $");
  if (party.demoBooking !== undefined) {
    if (party.demoBooking !== true || party.role !== "contractor") fail("demoBooking is true, for a contractor, or left out");
    if (party.sample || /^Sample\b/.test(party.name) || /^SAMPLE-/.test(party.licence?.number)) fail("demoBooking is for a real company: its own name and license number, and no sample");
  }
  if (party.role === "contractor") {
    if (!/^[A-Z]{2,4}$/.test(party.offerPrefix ?? "")) fail("offerPrefix must be 2 to 4 capital letters");
    if (!party.licence?.number || !party.licence?.label) fail("licence needs a label and a number");
    if (!/^[A-Za-z0-9-]{1,32}$/.test(party.licence.number)) fail("the licence number may have letters, digits and hyphens only");
    if (!Array.isArray(party.trades) || party.trades.length < 1 || party.trades.length > 8) fail("1 to 8 trades");
    if (party.trades.some((t) => !isCode(t)) || new Set(party.trades).size < party.trades.length) fail("trades are lower case words joined by _, each once");
    // The notes tell the site's assistant which line of the price list a job belongs to: a line with none is a guess.
    const { tradeNotes: notes } = party;
    if (!notes || typeof notes !== "object" || Object.keys(notes).sort().join() !== [...party.trades].sort().join() || Object.values(notes).some((n) => typeof n !== "string" || !n.trim() || n.length > 200)) {
      fail("tradeNotes says for every one of the trades, and for nothing else, what belongs to it, in up to 200 characters");
    }
    // Names for people: a line with none is read by its own words (tradeName in lib/contractor.js).
    const { tradeNames: names = {} } = party;
    if (!names || typeof names !== "object" || Object.entries(names).some(([t, n]) => !party.trades.includes(t) || typeof n !== "string" || !n.trim() || n.length > 40)) {
      fail("tradeNames gives trades, and nothing else, a name for people, in up to 40 characters");
    }
    if (!isCode(declineOf(party)) || party.trades.includes(declineOf(party))) fail("decline is a word of the same kind that is none of the trades");
    if (!Array.isArray(party.boroughs) || party.boroughs.length < 1 || party.boroughs.length > 8) fail("1 to 8 boroughs");
    if (party.boroughs.some((b) => !BOROUGHS.includes(b))) fail(`boroughs are ${BOROUGHS.join(", ")}`);
    if (!fitsLine(party.visitHours, 1)) fail("visitHours must be a whole number from 1 to 99");
    // The names go into the site's code and its assistant's rules as they are.
    const { name, trade, borough, correctBy, ...others } = offerAction(party);
    const asks = [trade, borough, correctBy];
    if (!/^[a-z][a-z0-9_]{1,40}$/.test(name) || name === "book_visit" || Object.keys(others).length || new Set([...asks, "order"]).size < 4 || !asks.every((field) => /^[A-Za-z][A-Za-z0-9_]{0,31}$/.test(field))) {
      fail("offerAction has name, trade, borough and correctBy: a name in lower case letters, digits and _, not book_visit, and three different field names in letters, digits and _, none of them order");
    }
  }
}

// A name of a kind of work as an offer line carries it, and the word for a job of none of them.
const isCode = (text) => typeof text === "string" && /^[a-z_]{1,32}$/.test(text);

// A number of hours or days as an offer line and an answer line carry it: one or two digits.
const fitsLine = (value, least) => Number.isInteger(value) && value >= least && value <= 99;

// A calendar the offers can be worked out from: a slip here would show only as an offer that never comes. The first day
// offered is the next one at the earliest: the sites go by the day alone, and a time of the same day could be over.
function checkCalendar(id, { hours, closed, leadDays }) {
  const right = Object.entries(hours).every(([day, times]) => DAYS.includes(day) && times.every((t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)));
  if (!right) throw new Error(`${id}: terms.json: hours are lists of times such as 09:00 for the days ${DAYS.join(", ")}`);
  if (!Array.isArray(closed) || !closed.every(isDate)) throw new Error(`${id}: terms.json: closed is a list of days, YYYY-MM-DD`);
  if (!fitsLine(leadDays, 1)) throw new Error(`${id}: terms.json: leadDays, the first day offered, must be a whole number from 1 (the next day) to 99`);
}

// An address of a site: https, or http on this computer.
// The host goes into the main site's Content-Security-Policy as it is, so it is plain letters, digits,
// dots and hyphens.
export function isOrigin(text) {
  const url = URL.canParse(text) ? new URL(text) : null;
  return url?.origin === text && /^([a-z0-9.-]+|\[::1\])$/.test(url.hostname) && (url.protocol === "https:" || ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname));
}

function listWords(words) {
  if (words.length < 3) return words.join(" and ");
  return `${words.slice(0, -1).join(", ")}, and ${words.at(-1)}`;
}

function boroughName(b) {
  return b === "BRONX" ? "the Bronx" : b.toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());
}

async function readJson(file) {
  const text = await readFile(file, "utf8");
  try {
    return JSON.parse(text);
  } catch {
    // The parser's own message quotes the file, which may be a private one.
    throw new Error(`${file} is not JSON`);
  }
}

// Every file below dir, as paths relative to it; none when dir does not exist.
async function listFiles(dir) {
  const entries = await readdir(dir, { withFileTypes: true, recursive: true }).catch((error) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  return entries.filter((e) => e.isFile())
    .map((e) => path.relative(dir, path.join(e.parentPath ?? e.path, e.name)))
    .sort();
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const option = (name) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : null;
  };
  const out = path.resolve(option("--out") ?? path.join(HERE, "..", "dist", "parties"));
  const callers = option("--callers")?.split(",").map((s) => s.trim()).filter(Boolean) ?? DEFAULT_CALLERS;
  const runtime = option("--runtime") ? path.resolve(option("--runtime")) : null;
  if (args.includes("--private") && !option("--private")) throw new Error("--private needs a folder");
  const privateDir = option("--private") ? path.resolve(option("--private")) : null;
  for (const site of await buildParties({ out, callers, runtime, privateDir })) {
    const knows = site.role === "tenant" ? `answers for the times of ${site.knows.join(", ")}`
      : site.knows.length ? `books inside an apartment on the signed yes of ${site.knows.join(", ")}` : "knows no tenant's page, so it books no visit inside an apartment";
    console.log(`${site.role} ${site.id}: ${site.dir} (${site.terms === "own" ? "its own private terms" : "the terms in parties/sites"}); ${knows}`);
  }
}

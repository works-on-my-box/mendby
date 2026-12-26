// A booking asked of a contractor's server directly, as anybody can: a visit inside an apartment needs
// the tenant's signed yes for that very time, every booking names its place, and the server signs what
// it booked. What is signed is written out here from its description, not made with the code under test.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { after, before, test } from "node:test";
import { fileURLToPath } from "node:url";
import { madeBy } from "../../accord/signed.js";
import { buildParties } from "../build.mjs";
import { addDays, todayIn } from "../lib/dates.js";
import { newKey, signStatement } from "../lib/sign.js";
import { startSite } from "../serve.mjs";

const CONTRACTORS = ["larkspur", "tamarack", "thriftwell"];
const ZEROS = "0".repeat(64);
const HASH = "0123456789abcdef".repeat(4);
const NO_DOOR = "This site books a visit inside an apartment only with the tenant's signed yes for that time. None came with this request.";
const OTHER_DAY = "The tenant's answer is of another day. Ask the tenant's page again.";
const NO_PLACE = "The booking needs the address and the violation.";
const place = { address: "691 Gerard Avenue, Bronx 10451", apartment: "2E", violation: "19371271", text: "REPAIR THE BROKEN PLASTERED SURFACES" };
const PLASTER = { larkspur: "plaster_paint", tamarack: "walls_ceilings", thriftwell: "paint_and_patch" };
const sites = {};
const offers = {};

before(async () => {
  for (const built of await buildParties({ out: fileURLToPath(new URL("../../dist/test-booking/", import.meta.url)) })) {
    sites[built.id] = { ...built, ...(await startSite(built.dir)) };
  }
  for (const id of CONTRACTORS) offers[id] = await post(id, "offer", { trade: PLASTER[id], borough: "BRONX", correctBy: addDays(todayIn(), 20), order: place.text });
});

after(async () => {
  for (const site of Object.values(sites)) await site.close();
});

const post = async (id, name, body) => (await fetch(`${sites[id].origin}/api/${name}`,
  { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) })).json();
const keyOf = async (id) => JSON.parse(await readFile(path.join(sites[id].dir, "private", "key.json"), "utf8"));
const sha256 = (text) => createHash("sha256").update(text).digest("hex");
// The tenant's page's signed answer: a yes to the offer's second time only, unless told otherwise.
const door = async (id, { answers, maxHours, day = todayIn(), by = null, party = "tenant-door" } = {}) => signStatement({ format: "accord-signed/1", party, sample: true, day,
  terms: [{ kind: "access", answers: answers ?? Object.fromEntries(offers[id].windows.map((w, i) => [w, i === 1 ? "yes" : "no"])), maxHours }] }, by ?? await keyOf("tenant-door"));
const booking = (id, over = {}) => ({ offerId: offers[id].offerId, window: offers[id].windows[1], receiptSha256: HASH, place, contactName: "Dana Reyes", phone: "555-0100", ...over });

// Asked both ways: by the window before it shows the visit, and by a booking sent without any window.
async function refused(id, body, reason, name) {
  for (const api of ["book", "offer-lookup"]) assert.deepEqual(await post(id, api, body), { ok: false, reason }, `${name}, ${api}`);
}

test("a time that the tenant said no to is not booked, whatever receipt hash comes with it", async () => {
  for (const id of CONTRACTORS) {
    const window = offers[id].windows[0];
    await refused(id, booking(id, { window, receiptSha256: ZEROS, door: await door(id) }), `The tenant's page said no to ${window}.`, id);
  }
});

test("a visit inside an apartment is not booked without the tenant's signed yes for that time, of today", async () => {
  for (const id of CONTRACTORS) {
    const window = offers[id].windows[1];
    const good = await door(id);
    await refused(id, booking(id), NO_DOOR, `${id}: with no answer`);
    for (const days of [-1, 1]) await refused(id, booking(id, { door: await door(id, { day: addDays(todayIn(), days) }) }), OTHER_DAY, `${id}: a yes ${days} days off`);
    const other = {
      "a yes to another time": await door(id, { answers: { [offers[id].windows[2]]: "yes" } }),
      "signed by a stranger": await door(id, { by: await newKey() }),
      "signed by the contractor itself in the tenant's name": await door(id, { by: await keyOf(id) }),
      "signed by the contractor in its own": await door(id, { by: await keyOf(id), party: id }),
      "a no turned into a yes": { ...await door(id, { answers: { [window]: "no" } }), statement: good.statement },
      "a word other than yes or no": await door(id, { answers: { [window]: "maybe" } }),
      "the contractor's own signed offer": offers[id].signed,
      "its signed list of times": offers[id].times,
      "a yes with no signature": { statement: good.statement },
      "one more field": { ...good, note: "x" },
      "text": "yes", "null": null,
    };
    for (const [name, given] of Object.entries(other)) await refused(id, booking(id, { door: given }), NO_DOOR, `${id}: ${name}`);
  }
});

test("a yes for shorter visits than this one books nothing inside an apartment; one that names no length does, as before", async () => {
  const visits = { larkspur: [4, "The tenant's yes covers a visit of up to 3 hours; this visit takes 4 hours."],
    tamarack: [3, "The tenant's yes covers a visit of up to 2 hours; this visit takes 3 hours."], thriftwell: [2, "The tenant's yes covers a visit of up to 1 hour; this visit takes 2 hours."] };
  for (const id of CONTRACTORS) {
    const [hours, reason] = visits[id];
    assert.equal(offers[id].hours, hours);
    const short = await door(id, { maxHours: hours - 1 });
    await refused(id, booking(id, { door: short }), reason, id);
    // A no is a no, whatever the length.
    await refused(id, booking(id, { door: short, window: offers[id].windows[0] }), `The tenant's page said no to ${offers[id].windows[0]}.`, id);
    for (const maxHours of [hours, hours + 1, undefined]) assert.equal((await post(id, "book", booking(id, { door: await door(id, { maxHours }) }))).ok, true, `${id}: up to ${maxHours}`);
    // The common parts of a building have no tenant's door: nobody's yes is looked at.
    assert.equal((await post(id, "book", booking(id, { place: { ...place, apartment: null }, door: short }))).ok, true);
  }
});

test("a booking names its place: an address and the number of the violation, and an apartment only as one", async () => {
  const good = await door("larkspur");
  const { address, violation, ...rest } = place;
  const other = {
    "no place": undefined, "null": null, "text": address, "a list": [address, violation],
    "no address": { violation, ...rest }, "a blank address": { ...place, address: "  " }, "121 characters of address": { ...place, address: "x".repeat(121) },
    "no violation": { address, ...rest }, "a violation as a number": { ...place, violation: 19371271 }, "words for a violation": { ...place, violation: "leak" },
    "an empty apartment": { ...place, apartment: "" }, "11 characters of apartment": { ...place, apartment: "x".repeat(11) }, "a number for an apartment": { ...place, apartment: 2 },
  };
  for (const [name, given] of Object.entries(other)) await refused("larkspur", booking("larkspur", { place: given, door: good }), NO_PLACE, name);
});

test("the server signs what it booked: the visit, its price, the receipt, the place and the tenant's answer, by its hash", async () => {
  for (const id of CONTRACTORS) {
    const given = await door(id);
    const offer = offers[id];
    const booked = await post(id, "book", booking(id, { door: given }));
    assert.equal(booked.ok, true, booked.reason);
    assert.deepEqual(Object.keys(booked.signed).sort(), ["sig", "statement"]);
    const { keys } = await (await fetch(`${sites[id].origin}/.well-known/accord-party.json`)).json();
    assert.equal(await madeBy(booked.signed, keys.slice(0, 1)), true, "with the key its party file lists first");
    const expected = { format: "accord-booked/1", party: id, sample: true, day: todayIn(), offer: offer.offerId, window: offer.windows[1], usd: offer.usd,
      licence: offer.licence, receiptSha256: HASH, place: { address: "691 Gerard Avenue, Bronx 10451", apartment: "2E", violation: "19371271" },
      door: { party: "tenant-door", day: todayIn(), sha256: sha256(given.statement) } };
    assert.deepEqual(JSON.parse(booked.signed.statement), expected);
    assert.ok(!/Dana|555-0100|PLASTERED/.test(JSON.stringify(booked)), "nothing the visitor typed, and not the city's text");
    // The same visit gives the same booking: nothing is stored.
    assert.deepEqual(await post(id, "book", booking(id, { door: given })), booked);

    // Work that is not in an apartment: no door is asked for, and one that comes along is not signed.
    for (const apartment of [null, undefined]) for (const extra of [{}, { door: given }, { door: "x" }]) {
      const whole = await post(id, "book", booking(id, { place: { ...place, apartment }, ...extra }));
      assert.equal(whole.ok, true, whole.reason);
      assert.deepEqual(JSON.parse(whole.signed.statement), { ...expected, place: { ...expected.place, apartment: null }, door: null });
    }
  }
});

test("the booking window gets the offer of a visit that can be booked, unsigned, and only the booking asks for a name", async () => {
  const given = await door("larkspur");
  const { contactName, phone, ...visit } = booking("larkspur", { door: given });
  const { signed, times, ...offer } = offers.larkspur;
  assert.deepEqual(await post("larkspur", "offer-lookup", visit), offer);
  assert.equal(offer.trade, "plaster_paint", "the window names the work by the offer's id, not by what the asking site says");
  assert.deepEqual(await post("larkspur", "book", visit), { ok: false, reason: "A contact name of 1 to 60 characters is needed." });
});

test("the longest booking there can be fits in a request the server reads", async () => {
  const answers = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [i ? `2026-12-1${i}T09:00` : offers.larkspur.windows[1], "yes"]));
  const longest = booking("larkspur", { door: await door("larkspur", { answers }), contactName: "x".repeat(60), phone: "5".repeat(20),
    place: { address: "\"".repeat(120), apartment: "x".repeat(10), violation: "1".repeat(12), text: "\"\n".repeat(300) } });
  assert.ok(JSON.stringify(longest).length < 4096, `${JSON.stringify(longest).length} characters`);
  assert.equal((await post("larkspur", "book", longest)).ok, true);
});

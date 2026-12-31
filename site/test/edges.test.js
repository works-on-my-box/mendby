// What a visitor, the receipt check and the contractor's server make of the thirteen edges, by the numbers of the points
// in issue 1 of the open repository; the solver alone is in accord/test/edges.test.js. A test passes when the site does
// what its title says; the line under it has the values.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { before, test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";
import { canonicalJson, sha256Hex, verifyReceipt } from "../../accord/index.js";
import { book, makeOffer } from "../../parties/lib/contractor.js";
import { addDays } from "../../parties/lib/dates.js";
import { bookingReference, checksum, formatOfferLine, readOfferLine } from "../../parties/lib/offer-line.js";
import { newKey, publicKey } from "../../parties/lib/sign.js";
import { answerWithLine } from "../../parties/lib/tenant.js";
import { buildSite } from "../build.mjs";
import { receipts } from "./receipts.js";

const ROOT = fileURLToPath(new URL("../../", import.meta.url));
const OUT = path.join(ROOT, "dist", "test-site-edges");
const read = (rel) => JSON.parse(readFileSync(new URL(`../../parties/sites/${rel}`, import.meta.url), "utf8"));
const IDS = ["larkspur", "tamarack", "thriftwell", "tenant-door"];
const party = Object.fromEntries(IDS.map((id) => [id, read(`${id}/party.json`)]));
const terms = Object.fromEntries(IDS.slice(0, 3).map((id) => [id, read(`${id}/private/terms.json`)]));
const key = Object.fromEntries(await Promise.all(IDS.map(async (id) => [id, await newKey()])));
const published = Object.fromEntries(IDS.map((id) => [id, [publicKey(key[id])]]));
const TRADES = { larkspur: "plaster_paint", tamarack: "walls_ceilings", thriftwell: "paint_and_patch" };
const MONDAY = "2026-12-07";
const ORDER = "PAINT WITH LIGHT COLORED PAINT THE PLASTERED SURFACES IN THE ENTIRE APARTMENT";

const built = (file) => import(pathToFileURL(path.join(OUT, "public", file)).href);
let made, Repair, partners, checkReceipt, checkWords, visit, words;
before(async () => {
  ({ partners } = await buildSite({ out: OUT }));
  ({ Repair } = await built("js/repair.js"));
  ({ checkReceipt } = await built("verify/check.js"));
  ({ checkWords } = await built("verify/words.js"));
  words = await built("js/board-words.js");
  visit = { bookedStatement: (await built("js/offer-line.js")).bookedStatement, wholeBuilding: (await built("js/nyc-copy.js")).wholeBuilding };
  made = await receipts();
});

// A repair on the board on Monday, Dec 7, 2026, at 10:00, with every license good; on(): another day and hour in New York.
const board = ({ apartment = "11E", correctBy = "2026-12-18", limit = 400 } = {}) => {
  let [now, hour] = [MONDAY, "10:00"];
  const r = new Repair({ partners, ownerLimit: limit, sources: [], today: () => now, clock: () => hour, keys: async (partner) => published[partner.id],
    licence: async (number) => ({ number, status: "Active", expires: "2027-09-30", register: "sample register" }) });
  r.start({ id: "300001", label: "100 SAMPLE STREET, Brooklyn 11201", address: { boroid: "3" }, officialUrl: "https://hpdonline.nyc.gov/hpdonline/building/300001" },
    { id: "17000001", class: "B", classWord: "hazardous", apartment, status: "NOV SENT OUT", text: `§ 27-2013 ${ORDER}`, correctBy, certifyBy: addDays(correctBy, 5),
      when: `correct by ${correctBy}`, work: { type: "general_repair", label: "General repair" }, plan: { offered: true, reason: null } });
  return { r, on: (day, at = hour) => { [now, hour] = [day, at]; } };
};
const changed = (id, trade = {}, calendar = {}) => ({ ...terms[id], calendar: { ...terms[id].calendar, ...calendar },
  trades: { ...terms[id].trades, [TRADES[id]]: { ...terms[id].trades[TRADES[id]], ...trade } } });
const offerOf = (r, id, on, its = terms[id]) => makeOffer({ trade: TRADES[id], borough: "BROOKLYN", correctBy: r.violation.correctBy, order: r.order }, party[id], its, on, key[id]);
const take = async (r, id, on, its) => {
  const offer = await offerOf(r, id, on, its);
  assert.equal((await r.takeAnswer(id, offer.line, { returned: [offer] })).ok, true, r.rejected.get(id));
  return offer;
};
const HOURS = { hours: Object.fromEntries(["Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => [d, ["09:00", "13:00", "15:00"]])), away: [], longestVisitHours: 4 };
const tenant = async (r, on, door = HOURS) => {
  const answer = await answerWithLine({ windows: r.doorWindows, offered: r.offeredTimes(r.doorWindows) }, party["tenant-door"], door, published, on, key["tenant-door"]);
  return { answer, taken: await r.takeAnswer("tenant-door", answer.line ?? "", { returned: [answer] }) };
};
// Step 3 as the contractor's own server answers it on that day.
const booking = async (r, on, its) => {
  const { party: id, offer, window } = r.receipt.receipt.decision;
  const reply = await book({ contactName: "Dana Reyes", ...r.bookingArgs({ offerId: offer, window, receiptSha256: r.receipt.sha256 }) }, party[id], its ?? terms[id], on,
    { "tenant-door": published["tenant-door"] }, key[id]);
  if (!reply.ok) return { reply };
  const { signed, ...rest } = reply;
  return { reply, taken: await r.takeAnswer(id, "", { step: 3, returned: [{ ...rest, sly_data: { signed } }] }) };
};
const keysFor = async (id) => published[id] ?? null;
const page = async (text, hash, options = {}) => {
  const result = await checkReceipt(text, hash, undefined, { keysFor, ...options });
  const said = checkWords(result, text, { records: null, ...options });
  return { ...said, result, all: [said.verdict, ...said.lines, ...said.more] };
};

test("1 holds on the check page: the order in the subject changed and the hash worked out again, the verdict is red", async (t) => {
  const receipt = JSON.parse(made.cases[0].text);
  receipt.subject.order = "REPLACE THE BROKEN DOOR SADDLE AT ENTRANCE";
  const text = canonicalJson(receipt);
  const seen = await page(text, await sha256Hex(text), { keysFor: async (id) => made.keys[id] ?? null });
  t.diagnostic(`${seen.tone}: ${seen.verdict} ${seen.lines[0]}`);
  assert.equal(seen.tone, "no");
  assert.deepEqual([...new Set(seen.result.signatures.filter((s) => s.state === "bad").map((s) => s.why))], ["about"]);
});

test("8 holds, and it is said: a dearer visit that is done a day earlier wins; the board says why, and the check page has the rule under Details", async (t) => {
  const { r } = board({ apartment: "" });
  await take(r, "larkspur", MONDAY); // Wednesday, the dearer one
  const cheap = changed("tamarack", { list: 95, floor: 80, finishDays: 0 }, { leadDays: 3 });
  const second = await take(r, "tamarack", MONDAY, cheap); // Thursday
  const { decision } = r.receipt.receipt;
  assert.equal(decision.party, "larkspur");
  assert.ok(second.usd < decision.usd);
  const view = r.visit();
  const why = words.whyThisOne(r, view, "Mendby", null);
  const also = words.alsoFitsWords(r.alsoFits()[0], view);
  const seen = await page(r.receipt.text, r.receipt.sha256);
  const rule = seen.all.filter((line) => /earliest|soonest|finished first|done first|finishes the work first/i.test(line));
  t.diagnostic(`picked $${decision.usd} on ${decision.window} over $${second.usd} on ${second.windows[0]}`);
  t.diagnostic(`the board: "${why.split(". ")[0]}." "${also}"`);
  t.diagnostic(`the check page: "${rule.join(" | ")}"`);
  assert.match(why, /^The earliest time that fits/);
  assert.match(also, /less/);
  assert.deepEqual(rule, ["Of the visits that fit, the check takes the one whose work is finished first. The price decides only between visits at the same time."]);
  assert.ok(seen.more.includes(rule[0]));
  // A receipt whose visit does not follow from its data has no such line.
  const other = JSON.parse(r.receipt.text);
  Object.assign(other.decision, { party: "tamarack", offer: second.offerId, window: second.windows[0], usd: second.usd });
  const text = canonicalJson(other);
  assert.deepEqual((await page(text, await sha256Hex(text))).all.filter((line) => line === rule[0]), []);
});

test("9 holds for the receipt, not for the words: a first visit of two is booked on the tenant's yes to it alone; the board and the check page say so", async (t) => {
  const { r } = board();
  const its = changed("tamarack", { finishDays: 2 });
  await take(r, "tamarack", MONDAY, its);
  // Nobody is home on Mondays: the page says no to the only time of the finish day that it is asked about.
  const { taken } = await tenant(r, MONDAY, { ...HOURS, hours: { ...HOURS.hours, Mon: [] } });
  assert.equal(taken.agreed, true);
  const view = r.visit();
  const { decision, parties } = r.receipt.receipt;
  const { answers } = parties.find((p) => p.role === "tenant").terms[0];
  const { reply, taken: booked } = await booking(r, MONDAY, its);
  assert.equal(booked.ok, true);
  const seen = await page(r.receipt.text, r.receipt.sha256, { booking: { text: JSON.stringify(reply.signed), ...visit } });
  t.diagnostic(`visit ${decision.window}, finished on ${view.finishedOn}; the tenant's answers: ${Object.entries(answers).map((a) => a.join(" ")).join(", ")}`);
  t.diagnostic(`the board: "${words.secondVisitWords(view, r.doorNeeded)}"`);
  t.diagnostic(`the check page, ${seen.tone}: "${seen.lines.find((line) => /^Second visit/.test(line))}"`);
  assert.deepEqual([decision.window, view.finishedOn, answers["2026-12-14T15:00"]], ["2026-12-12T09:00", "2026-12-14", "no"]);
  assert.equal(Object.values(decision).includes(view.finishedOn), false, "the decision does not name the finish day");
  assert.match(words.secondVisitWords(view, true), /not booked here, and the tenant was not asked about it/);
  assert.equal(seen.lines.filter((line) => /^Second visit: not booked here, and the tenant was not asked about it/.test(line)).length, 1);
  assert.equal(JSON.parse(reply.signed.statement).finishDays, undefined, "nor does the signed booking say that a second visit is needed");
});

test("9, none of the sample contractors offers a second visit", (t) => {
  const with2 = Object.entries(terms).flatMap(([id, { trades }]) => Object.entries(trades).filter(([, trade]) => trade.finishDays > 0).map(([name]) => `${id} ${name}`));
  t.diagnostic(`price lines with finishDays above 0: ${with2.length}`);
  assert.deepEqual(with2, []);
});

const OVER = "The picked time, Wed, Dec 9, 2026 at 09:00, has passed. Ask the contractors again for new times.";

test("10, the page left open: the whole building, picked on Monday for Wednesday at 09:00, is booked on Wednesday until that hour and not after it; step 1 then brings new times", async (t) => {
  const WEDNESDAY = "2026-12-09";
  const { r, on } = board({ apartment: "" });
  await take(r, "larkspur", MONDAY); // two days ahead, and the offer is good for two days
  assert.equal(r.receipt.receipt.decision.window, `${WEDNESDAY}T09:00`);
  const at = (day, hour) => {
    on(day, hour);
    const { ok, reason } = r.requests(3);
    t.diagnostic(`step 3 on ${day} at ${hour}: ok ${ok}${reason ? `, "${reason}"` : ""}`);
    return ok ? "asks" : reason;
  };
  assert.deepEqual([at(MONDAY, "23:59"), at(WEDNESDAY, "00:00"), at(WEDNESDAY, "08:59")], ["asks", "asks", "asks"]);
  assert.deepEqual([at(WEDNESDAY, "09:00"), at(WEDNESDAY, "15:00")], [OVER, OVER]);
  assert.equal(r.view().cannotStart, OVER, "the assistant reads the same");
  assert.equal(r.step, 3);
  // Without the clock the contractor's server would book it: it goes by the day.
  assert.equal((await book({ contactName: "Dana Reyes", ...r.bookingArgs({ offerId: r.receipt.receipt.decision.offer, window: `${WEDNESDAY}T09:00`, receiptSha256: r.receipt.sha256 }) },
    party.larkspur, terms.larkspur, WEDNESDAY)).ok, true);
  assert.equal(r.requests(1).ok, true);
  await take(r, "larkspur", WEDNESDAY);
  const { window } = r.receipt.receipt.decision;
  t.diagnostic(`after step 1: ${window}, step 3 ok ${r.requests(3).ok}`);
  assert.deepEqual([window, r.requests(3).ok], ["2026-12-11T09:00", true]);
  assert.equal((await booking(r, WEDNESDAY)).taken.ok, true);
});

test("10, the same with an offer of Monday that nobody has renewed: its time that is over is not picked again once another contractor has a new one", async (t) => {
  const { r, on } = board({ apartment: "" });
  await take(r, "larkspur", MONDAY);
  const second = await take(r, "tamarack", MONDAY); // Saturday at the earliest, and good to Wednesday
  on("2026-12-09", "08:00");
  await take(r, "tamarack", "2026-12-09");
  assert.equal(r.receipt.receipt.decision.window, "2026-12-09T09:00", "Larkspur's offer of Monday stands while its time is ahead");
  on("2026-12-09", "15:00");
  assert.equal(r.requests(3).reason, OVER);
  await take(r, "tamarack", "2026-12-09");
  t.diagnostic(`offers on the board: ${[...r.offers.keys()].join(", ")}; picked ${r.receipt.receipt.decision.window}; step 3 ok ${r.requests(3).ok}`);
  assert.deepEqual([[...r.offers.keys()], r.requests(3).ok], [["tamarack"], true]);
  assert.ok(second.windows.every((window) => window > "2026-12-10"));
});

test("10, the clock of the page is New York's, and a page put back has it too", async (t) => {
  const { nyTime } = await built("js/nyc-copy.js");
  assert.deepEqual(["2026-12-09T20:04:59Z", "2026-07-09T20:04:59Z", "2026-12-09T05:00:00Z", "2026-12-09T04:59:00Z"].map((utc) => nyTime(new Date(utc))), ["15:04", "16:04", "00:00", "23:59"]);
  t.mock.method(globalThis, "fetch", () => new Promise(() => {})); // the page's copy of the city's data is not needed here
  const { copy, repair } = await built("js/page.js");
  copy.now = () => new Date("2026-12-09T20:04:00Z");
  t.diagnostic(`the page at 20:04 UTC: ${repair.today()} ${repair.clock()}`);
  assert.deepEqual([repair.today(), repair.clock()], ["2026-12-09", "15:04"]);
  // The board worked out again from what the tab keeps takes the page's day and clock.
  const { KeptBoard } = await built("js/kept-board.js");
  const { r } = board({ apartment: "" });
  const { building, violation, sources } = r;
  const kept = await KeptBoard.workedOutAgain({ day: MONDAY, building, violation, sources, log: [{ limit: 400 }], receipt: null }, r, { building, violation, sources });
  assert.deepEqual([kept.repair.today, kept.repair.clock], [r.today, r.clock]);
});

test("10 does not happen this way in an apartment: a yes of another day books nothing", async (t) => {
  const { r, on } = board();
  await take(r, "larkspur", MONDAY);
  assert.equal((await tenant(r, MONDAY)).taken.agreed, true);
  on(r.receipt.receipt.decision.window.slice(0, 10), "08:00");
  const { ok, reason } = r.requests(3);
  t.diagnostic(`step 3 on the day of the visit, an hour before it: ok ${ok}: ${reason}`);
  assert.equal(ok, false);
  assert.match(reason, /^The tenant's page gave its yes on Dec 7, 2026, and a contractor books only on a yes of the same day\./);
});

test("10, a contractor with a server of its own who offers times of the same day: the tenant's page says yes to 09:00 at any hour, and at 10:00 step 3 does not ask for it", async (t) => {
  const { r } = board();
  const its = changed("larkspur", {}, { leadDays: 0 }); // the sites built here cannot have it (parties/build.mjs)
  await take(r, "larkspur", MONDAY, its);
  const { answer, taken } = await tenant(r, MONDAY);
  const { window } = r.receipt.receipt.decision;
  const { ok, reason } = r.requests(3);
  t.diagnostic(`asked on ${MONDAY} at 10:00: the visit is ${window}; the tenant's page: ${answer.answers[0].answer}; step 3: ok ${ok}, "${reason}"`);
  assert.deepEqual([taken.agreed, window, ok], [true, `${MONDAY}T09:00`, false]);
  assert.match(reason, /^The picked time, Mon, Dec 7, 2026 at 09:00, has passed\./);
});

test("10, none of the sample contractors offers times of the same day", (t) => {
  const lead = Object.entries(terms).map(([id, { calendar, offerValidDays }]) => `${id} ${calendar.leadDays} (good for ${offerValidDays})`);
  t.diagnostic(`leadDays: ${lead.join(", ")}`);
  assert.ok(Object.values(terms).every(({ calendar }) => calendar.leadDays >= 1));
});

// The city's record has the violation as these receipts say.
const PLASTER = "REPAIR THE BROKEN OR DEFECTIVE PLASTERED SURFACES AND PAINT IN A UNIFORM COLOR THE CEILING IN THE BATHROOM";
const FOUND = { place: { state: "same", date: "2026-12-23", address: "100 SAMPLE STREET, Brooklyn 11201", apartment: "11E", due: null,
  city: { class: "B", order: PLASTER, text: `§ 27-2005 ADM CODE ${PLASTER} LOCATED AT APT 11E, 11th STORY`, status: "NOV SENT OUT", certifyBy: "2027-01-01" } }, licenses: [] };
const terminal = (...args) => new Promise((resolve) => {
  execFile(process.execPath, [path.join(ROOT, "kit", "check.mjs"), ...args], (error, stdout) => resolve({ code: error?.code ?? 0, first: stdout.split("\n")[0] }));
});

test("11, second half, does not hold: over every receipt of the tests, hash, booking and keys, green is never on the choice alone", async (t) => {
  const own = async (id) => made.keys[id] ?? null;
  const other = "0".repeat(64);
  const counts = { checks: 0, booked: 0, green: 0, page: 0, bySigned: 0, choiceOnly: 0 };
  const byOutcome = {};
  const wrong = [];
  for (const { name, text, sha256 } of made.cases) {
    const receipt = JSON.parse(text);
    // A booking of this receipt, one that its contractor's site signed for another receipt, and one with a stranger's key.
    const bookings = [null];
    if (["larkspur", "thriftwell"].includes(receipt.decision.party)) {
      const at = { text, sha256 };
      bookings.push(["own", await made.sign(at)], ["other", await made.sign(at, { receiptSha256: other })], ["stranger", await made.sign(at, {}, made.stranger)]);
      counts.booked += 1;
    }
    for (const [hashName, hash] of [["none", ""], ["right", sha256], ["wrong", other]]) {
      for (const fromLink of [false, true]) {
        for (const by of [own, null]) {
          for (const booked of bookings) {
            const options = { fromLink, keysFor: by, booking: booked && { text: booked[1], ...visit } };
            const result = await checkReceipt(text, hash, undefined, options);
            const said = checkWords(result, text, { records: FOUND, fromLink });
            const { hashMatches } = await verifyReceipt(receipt, hash);
            // The hash is shown to be the agreed one in two ways: pasted by the visitor, or signed by the contractor's site.
            const shown = (hashMatches && !fromLink) || (booked?.[0] === "own" && by === own && hashName !== "wrong");
            counts.checks += 1;
            if (result.choiceFollows && !hashMatches) counts.choiceOnly += 1;
            if (said.tone === "yes") counts.page += 1;
            if (result.ok || said.tone === "yes") {
              counts.green += 1;
              byOutcome[result.outcome] = (byOutcome[result.outcome] ?? 0) + 1;
              // Green with hashMatches false: nobody gave a hash, and the contractor's site signed this receipt's in the booking.
              if (!hashMatches) counts.bySigned += 1;
              if (!shown) wrong.push(`${name}: hash ${hashName}, link ${fromLink}, keys ${by === own}, booking ${booked?.[0] ?? "none"}: ${said.verdict}`);
            }
          }
        }
      }
    }
  }
  t.diagnostic(`${made.cases.length} receipts, ${counts.booked} of them with bookings, ${counts.checks} checks; choiceFollows true with hashMatches false: ${counts.choiceOnly}`);
  t.diagnostic(`green: ${counts.green} ${JSON.stringify(byOutcome)}, ${counts.page} of them on the page too; ${counts.bySigned} with no hash given, by the one in the contractor's signed booking; green with no hash shown to be the agreed one: ${wrong.length}`);
  assert.ok(counts.choiceOnly > 100 && counts.green > 100);
  assert.deepEqual(wrong, []);
});

test("11, the other places: the terminal's exit code, the Details of the page, and the board, which takes no booking of another receipt", async (t) => {
  const dir = path.join(OUT, "receipts");
  await mkdir(dir, { recursive: true });
  const [{ text, sha256 }] = made.cases;
  const file = path.join(dir, "receipt.json");
  await writeFile(file, text);
  const [right, wrong, none] = [await terminal(file, sha256), await terminal(file, "0".repeat(64)), await terminal(file)];
  t.diagnostic(`the terminal: right hash ${right.code}, another hash ${wrong.code} "${wrong.first}", no hash ${none.code}`);
  assert.deepEqual([right.code, wrong.code, none.code], [0, 1, 1]);
  // "The visit follows…: yes" stands in Details of a red page as well, without a colour, and the red reason is above it.
  const red = await page(text, "0".repeat(64), { keysFor: async (id) => made.keys[id] ?? null });
  assert.equal(red.tone, "no");
  assert.ok(red.more.includes("The visit follows from the receipt's own data: yes"));
  assert.equal(red.lines[0], "Same as the receipt you were shown: no, it was changed or it is another receipt");
  t.diagnostic(`the page with another hash: ${red.tone}, "${red.verdict}", first line "${red.lines[0]}"`);
  // The board: a booking whose hash is not that of the receipt on it.
  const { r } = board({ apartment: "" });
  await take(r, "larkspur", MONDAY);
  const d = r.receipt.receipt.decision;
  const gave = { ok: true, reference: await bookingReference(party[d.party].offerPrefix, { offerId: d.offer, window: d.window, receiptSha256: "0".repeat(64) }), window: d.window, usd: d.usd, receiptSha256: "0".repeat(64) };
  const refused = await r.takeAnswer(d.party, "", { step: 3, returned: [gave] });
  t.diagnostic(`the board: ok ${refused.ok}, booked ${Boolean(r.booking)}`);
  assert.deepEqual([refused.ok, r.booking], [false, null]);
});

test("12 does not happen on the site: an offer line has two decimals at most, and the limit is rounded to cents", async (t) => {
  const { r } = board();
  const { line } = await offerOf(r, "larkspur", MONDAY);
  const { offer } = await readOfferLine(line);
  await assert.rejects(formatOfferLine({ ...offer, usd: 10.001 }), /cannot be written as a line/);
  const body = line.split("; sum=")[0].replace(/usd=[\d.]+/, "usd=10.001");
  const forged = `${body}; sum=${await checksum(body)}`;
  const answered = await r.takeAnswer("larkspur", forged, { returned: [{ ok: true, line: forged }] });
  t.diagnostic(`a line with usd=10.001 and a right checksum: ok ${answered.ok}, offers on the board ${r.offers.size}`);
  assert.deepEqual([answered.ok, r.offers.size], [false, 0]);
  const set = await r.setOwnerLimit(300.004);
  t.diagnostic(`a limit of 300.004 is kept as ${set.ownerLimitUsd}`);
  assert.equal(set.ownerLimitUsd, 300);
});

test("13 holds, and it is said: with the deadline behind, the board, the check page and the kit's own check name it, at the earliest visit", async (t) => {
  const { r } = board({ apartment: "", correctBy: "2026-11-30" });
  await take(r, "larkspur", MONDAY);
  const view = r.visit();
  const seen = await page(r.receipt.text, r.receipt.sha256);
  const line = seen.lines.find((l) => l.startsWith("Visit:"));
  t.diagnostic(`deadlines on the receipt: ${JSON.stringify(view.deadlines)}`);
  t.diagnostic(`the board: "${words.whyThisOne(r, view, "Mendby", null).split(". ")[0]}."; "${words.ownerYes(view, 400)}"`);
  t.diagnostic(`the check page: "${line}"`);
  const kit = seen.result.lines.filter((l) => /2026-11-30/.test(l));
  t.diagnostic(`the kit's own check: "${kit.join(" | ")}"`);
  assert.deepEqual(kit, ["The date of owner, 2026-11-30, was past on the day of the receipt: it cut nothing off, and the earliest finish was taken."]);
  const inTime = board({ apartment: "" });
  await take(inTime.r, "larkspur", MONDAY);
  assert.ok(!(await page(inTime.r.receipt.text, inTime.r.receipt.sha256)).result.lines.some((l) => /was past/.test(l)));
  assert.equal(view.deadlines[0].overdueDays, 7);
  assert.match(words.whyThisOne(r, view, "Mendby", null), /^The deadline has passed, so this is the earliest time/);
  assert.match(line, /9 days after the date to correct on this receipt, Nov 30, 2026\.$/);
});

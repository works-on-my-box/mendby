// Where the visit stands, as the board says it in one line with one button (sceneOf in site/public/js/board-words.js): its words at every
// state of the board, when there is no scene and the board speaks for itself, and that no warning is lost to a scene. That the page puts
// them where they belong is for a browser.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { before, describe, test } from "node:test";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildSite } from "../build.mjs";

const OUT = fileURLToPath(new URL("../../dist/test-site-scenes/", import.meta.url));
let words, index, board, footWords;
before(async () => {
  await buildSite({ out: OUT });
  words = await import(pathToFileURL(path.join(OUT, "public/js/board-words.js")).href);
  ({ footWords } = await import(pathToFileURL(path.join(OUT, "public/js/journal.js")).href));
  index = await readFile(path.join(OUT, "public/index.html"), "utf8");
  board = await readFile(path.join(OUT, "public/js/board.js"), "utf8");
});

const SITES = ["larkspur", "tamarack", "thriftwell"];
const NAMES = { larkspur: "Larkspur Repairs", tamarack: "Tamarack Repairs", thriftwell: "Thriftwell Repairs" };
// Board.state() of an order that nobody has been asked for yet, but for what is given.
const state = (more = {}) => ({ planned: true, live: true, running: false, quiet: true, led: false, slow: false, slowSites: [], next: "", ready: true, unopened: false, fresh: true, first: true, doorAsked: false, times: 0,
  names: NAMES, answered: "", blocked: false, limits: [], recordedWindow: false, opened: false, step: 1, asking: null, waitingCard: null, offers: [], declined: [], refused: [], silent: [], door: true, answers: null,
  limit: 150, fits: 0, raiseTo: null, picked: null, booked: null, trouble: "", model: { state: "trial", why: "", limit: null, label: "Qwen3.8 Flash" }, message: "", ...more });
const asking = (step, left, sent = []) => ({ running: true, fresh: false, first: !sent.length && step === 1, step, asking: { step, of: step === 1 ? 3 : 1, left, sent } });
const card = (step, kind = "allow") => ({ waitingCard: { kind, party: "x", step, all: false } });
const over = [{ party: "larkspur", usd: 204, fits: false, over: true }, { party: "tamarack", usd: 185, fits: false, over: true }];
const nofit = { fresh: false, first: false, offers: over, declined: ["thriftwell"], limits: [185], raiseTo: 185 };
const fits = { fresh: false, first: false, step: 2, limit: 185, fits: 1, times: 3, offers: [over[0], { ...over[1], fits: true, over: false }], declined: ["thriftwell"], answered: "3 answered: 1 usable, $185; 1 not usable; 1 declined." };
const READ = "Tamarack Repairs' assistant read this as its “Small carpentry”: cabinets, counters, shelves, wood trim and handrails.";
const tamarack = { party: "tamarack", usd: 185, window: "2027-01-02T09:00", hours: 2, taken: false, name: "Tamarack Repairs", when: "Sat, Jan 2, 9 to 11 AM", late: false, second: false, tooLate: false, others: 0, spareDays: 24, overdue: false, read: READ };
const visit = { ...fits, step: 3, answers: ["no", "no", "yes"], picked: tamarack };
const booking = { ...visit, step: "done", booked: { party: "tamarack", code: "TMB-359AA6", signed: true, sample: true, sampleDoor: true } };
// The scene as it is read: its name, its title, its line and the paragraphs under it.
const said = (s) => {
  const scene = words.sceneOf(s);
  return scene && [scene.scene, scene.title, scene.line, ...(scene.note ?? [])];
};

describe("the words of every scene", () => {
  test("on the way of the example, as they were settled", () => {
    for (const s of [state({ led: true }), state(asking(1, SITES))]) assert.deepEqual(said(s), ["prep", "Preparing three requests…", "One to each contractor's site. No site has got anything yet."]);
    assert.deepEqual(words.sceneOf(state({ ...asking(1, SITES), ...card(1) })), { scene: "card", card: 1 });
    assert.deepEqual(said(state(asking(1, SITES, SITES))), ["read", "Three sites are reading the order.", "Each site's own AI assistant picks a line of its price list. Its server sets and signs the price."]);
    assert.deepEqual(said(state(nofit)), ["nofit", "No visit fits your limit of $150.", "The lowest offer is $185. The offers are open to you; your limit is closed to them."]);
    assert.deepEqual(words.sceneOf(state({ ...fits, ...asking(2, ["tenant-door"]), ...card(2) })), { scene: "card", card: 2 });
    assert.deepEqual(said(state({ ...fits, ...asking(2, ["tenant-door"], ["tenant-door"]) })), ["door", "The tenant's page is answering.", "It got three visit times. No address, no price."]);
    assert.deepEqual(said(state(visit)), ["picked", "Visit picked: Sat, Jan 2, 9 to 11 AM · $185", "Tamarack Repairs · 24 days before the deadline", READ]);
    assert.deepEqual(words.sceneOf(state({ ...visit, ...asking(3, ["tamarack"]), ...card(3) })), { scene: "card", card: 3 });
    assert.deepEqual(words.sceneOf(state({ ...visit, ...asking(3, ["tamarack"], ["tamarack"]), ...card(3, "window") })), { scene: "window" });
    assert.deepEqual(said(state(booking)), ["booked", "Booked.", "Sat, Jan 2, 9 to 11 AM · Tamarack Repairs · $185"]);
    assert.deepEqual(words.sceneOf(state(booking)).booked, { yeses: ["Your limit", "A licensed contractor", "The tenant's door"], reference: "TMB-359AA6 · signed by its site",
      sample: "Sample booking: nobody is coming, and nobody at this address was asked." });
  });

  test("a repair of one's own: before the first step, and once an offer fits", () => {
    assert.deepEqual(said(state({ limit: null })), ["start", "Three sides have to agree.", "Type your limit, then ask the contractors."]);
    assert.deepEqual(said(state({ limit: 300 })), ["start", "Three sides have to agree.", "Your limit is $300. Next, ask the contractors."]);
    assert.equal(said(state({ door: false }))[1], "Two sides have to agree.");
    const NEXT = "Next, the tenant's door: its page gets the visit times, no address and no price.";
    assert.deepEqual(said(state(fits)), ["fits", "3 answered: 1 usable, $185; 1 not usable; 1 declined.", `Tamarack Repairs fits. ${NEXT}`]);
    const both = { ...fits, limit: 210, fits: 2, offers: over.map((o) => ({ ...o, fits: true, over: false })), answered: "3 answered: 2 usable, $185–$204; 1 declined." };
    assert.deepEqual(said(state(both)), ["fits", "3 answered: 2 usable, $185–$204; 1 declined.", `Larkspur Repairs and Tamarack Repairs fit. ${NEXT}`]);
    assert.equal(words.sceneOf(state(both)).also, undefined, "all of them have answered: nobody is left to ask");
  });

  // js/guide.js presses step 2 within a fifth of a second: the scene of an offer that fits would be gone before it is read, and on a phone all under it moves twice.
  test("while the page leads, an offer that fits goes straight on to the tenant's door, in the words that stand there once step 2 is pressed", () => {
    const pressed = words.sceneOf(state({ ...fits, led: true, ...asking(2, ["tenant-door"]) }));
    for (const more of [{}, { live: false, ready: false }, { running: true }]) assert.deepEqual(words.sceneOf(state({ ...fits, led: true, ...more })), pressed, JSON.stringify(more));
    assert.deepEqual([pressed.scene, pressed.title, pressed.line, pressed.act], ["door", "Preparing one request…", "To the tenant's page. It has got nothing yet.", undefined]);
    // Nothing is pressed yet, or at all: the visitor sees where it stands.
    for (const more of [{ led: false }, { led: true, ready: false }, { led: true, trouble: "busy" }, { led: true, model: { state: "needed" } }]) assert.equal(words.sceneOf(state({ ...fits, ...more })).scene, "fits", JSON.stringify(more));
  });

  // The visitor declines a card, or a site is silent: the desk had a button there, and neither a title nor a line over it.
  test("an offer that fits has its scene, too, when a site was declined or did not answer, and the board keeps the button that asks it", () => {
    const one = { ...fits, quiet: false, declined: [], offers: [fits.offers[1]], answered: "1 answered: 1 usable, $185." };
    for (const more of [{}, { silent: ["larkspur"] }, { live: false }]) {
      const scene = words.sceneOf(state({ ...one, ...more }));
      assert.deepEqual([scene.scene, scene.title, scene.line, scene.act, scene.also], ["fits", "1 answered: 1 usable, $185.", "Tamarack Repairs fits. Next, the tenant's door: its page gets the visit times, no address and no price.", 2, 1]);
    }
    // Every contractor's answer in, and the tenant's card declined, or its page's answer refused, such as offers of yesterday: the contractors
    // may have to be asked again, and their button stays.
    assert.deepEqual([words.sceneOf(state({ ...fits, quiet: false })).scene, words.sceneOf(state({ ...fits, quiet: false })).also], ["fits", 1]);
    assert.deepEqual([words.sceneOf(state({ ...fits, quiet: false, doorRefused: true })).line, words.sceneOf(state({ ...fits, quiet: false, doorRefused: true })).also],
      ["Tamarack Repairs fits. The last answer of the tenant's page was refused: its row says why.", 1]);
    // While the page leads, in the example, where no offer fits, and after a refusal of the model, the board says it in its own lines.
    for (const more of [{ led: true }, { trouble: "used-up" }, { model: { state: "needed" } }, { fits: 0, step: 1, offers: [over[1]] }, { answers: ["no"] }, { blocked: true, live: false }]) assert.equal(words.sceneOf(state({ ...one, ...more })), null, JSON.stringify(more));
  });

  test("the yeses in the bar say what the title says: none while no visit fits, the owner's and the contractor's together, the tenant's with the visit", () => {
    const deal = (problems, door = true) => ({ doorNeeded: door, contractors: Object.keys(problems).map((id) => ({ id })), offers: new Map(Object.keys(problems).filter((id) => !problems[id].includes("declined")).map((id) => [id, {}])),
      problems: (id) => problems[id].map((kind) => ({ kind })) });
    const on = (...given) => Object.entries(words.yesesOn(...given)).filter(([, yes]) => yes).map(([name]) => name).join();
    assert.equal(on(deal({ a: ["price"], b: ["price"], c: ["declined"] }), null, null), "", "a valid license over the limit is no yes yet");
    assert.equal(on(deal({ a: ["license"], b: ["license", "price"] }), null, null), "");
    assert.equal(on(deal({ a: ["expired"] }), null, null), "");
    assert.equal(on(deal({ a: ["price"], b: [] }), null, { scene: "fits" }), "limit,contractor");
    assert.equal(on(deal({ a: ["deadline"] }), null, null), "limit,contractor", "only its days are wrong");
    assert.equal(on(deal({ a: ["deadline"], b: ["price"] }), null, { scene: "nofit" }), "", "the title says that no visit fits the limit");
    assert.equal(on(deal({ a: [] }), {}, null), "limit,contractor,door");
    assert.equal(on(deal({ a: [] }, false), {}, null), "limit,contractor");
  });

  test("between them: a request being prepared again, some that still read, the assistant's last words, step 3", () => {
    assert.deepEqual(said(state({ led: true, ready: false })), ["prep", "Connecting the assistant…", "Requests to the contractors' sites come next. No site has got anything yet."]);
    assert.deepEqual(said(state({ ...asking(1, ["thriftwell"]), first: false })), ["prep", "Preparing one request…", "To Thriftwell Repairs' site."]);
    assert.deepEqual([["tamarack", "thriftwell"], ["thriftwell"]].map((left) => said(state(asking(1, left, SITES)))[1]), ["Two sites are still reading the order.", "One site is still reading the order."]);
    assert.equal(said(state(asking(1, SITES, ["larkspur"])))[1], "One site is reading the order.", "the two others have not got it");
    assert.deepEqual(said(state({ ...asking(1, ["tamarack", "thriftwell"], ["larkspur"]) })), ["read", "Preparing two requests…", "One to each contractor's site."]);
    assert.deepEqual(said(state({ ...nofit, ...asking(1, [], SITES) })), ["read", "The answers are in.", "Code, not a model, compares them."]);
    assert.deepEqual(said(state({ ...fits, ...asking(2, ["tenant-door"]) })), ["door", "Preparing one request…", "To the tenant's page. It has got nothing yet."]);
    assert.equal(said(state({ ...fits, ...asking(2, ["tenant-door"]), doorAsked: true }))[2], "To the tenant's page.");
    assert.deepEqual(said(state({ ...fits, ...asking(2, [], ["tenant-door"]), answers: ["no", "no", "no"] })), ["door", "The tenant's page has answered.", "Code, not a model, looks for the visit with every yes."]);
    assert.equal(said(state({ ...visit, ...asking(2, [], ["tenant-door"]) }))[0], "picked", "a picked visit does not wait for the assistant's last words");
    assert.deepEqual(said(state({ ...visit, ...asking(3, ["tamarack"]) })), ["window", "Preparing the booking request…", "Tamarack Repairs does not have your address yet."]);
    assert.deepEqual(said(state({ ...visit, ...asking(3, ["tamarack"], ["tamarack"]) })), ["window", "The contractor's own window comes next.", "You confirm the visit there, on the contractor's own site."]);
    assert.deepEqual(said(state({ ...visit, ...asking(3, ["tamarack"], ["tamarack"]), opened: true })), ["window", "Confirm the visit in Tamarack Repairs' window.", "What you confirm there comes back to this board."]);
    // Book this visit has opened the window already: it is there, and the visit is not.
    assert.deepEqual(said(state({ ...visit, ...asking(3, ["tamarack"]), ahead: true })), ["window", "Preparing the booking request…", "Tamarack Repairs does not have your address yet. Its window waits for the visit."]);
    assert.deepEqual(said(state({ ...visit, ...asking(3, ["tamarack"], ["tamarack"]), ahead: true })), ["window", "The visit is on its way to Tamarack Repairs' window.", "You confirm the visit there, on the contractor's own site."]);
  });

  test("by what the board has, in every number and in every kind of visit", () => {
    assert.equal(said(state({ ...nofit, offers: [over[1]] }))[2], "The one offer is $185. It is open to you; your limit is closed to its site.");
    // No visit by the deadline at any price either: the limit stays in the title, and the line says what the lowest offer brings.
    const dear = { ...nofit, dear: { usd: 185, laterDays: 1 } };
    assert.deepEqual(said(state(dear)), ["nofit", "No visit fits your limit of $150.", "The lowest offer that can be used is $185, and its earliest visit is 1 day late."]);
    assert.equal(said(state({ ...dear, offers: [over[1]], dear: { usd: 185, laterDays: 3 } }))[2], "The one offer is $185, and its earliest visit is 3 days late.");
    assert.equal(said(state({ ...fits, ...asking(2, ["tenant-door"], ["tenant-door"]), times: 1 }))[2], "It got one visit time. No address, no price.");
    assert.deepEqual([{ spareDays: 1 }, { spareDays: 0 }, { spareDays: 0, overdue: true }].map((more) => said(state({ ...visit, picked: { ...tamarack, ...more } }))[2]),
      ["Tamarack Repairs · 1 day before the deadline", "Tamarack Repairs · on the day of the deadline", "Tamarack Repairs · the earliest visit, after a deadline that has passed"]);
    // Next to a cheaper one that fits, why this one: in the example, where it is the earliest (Repair.soonest), and not where the tenant's note has changed the visit, which its own lines say.
    const line = (picked, s = {}) => words.sceneOf(state({ ...visit, run: true, ...s, picked: { ...tamarack, others: 1, ...picked } }))?.line;
    assert.equal(line({ soonest: true }), "Tamarack Repairs · the earliest visit that fits\u00a0· 24 days before the deadline");
    assert.equal(line({ soonest: false }), "Tamarack Repairs · 24 days before the deadline");
    assert.equal(line({ soonest: true }, { moved: ["The tenant's note changed the visit."] }), "Tamarack Repairs · 24 days before the deadline");
    assert.equal(line({ soonest: true, spareDays: 0, overdue: true }), "Tamarack Repairs · the earliest visit, after a deadline that has passed");
    assert.equal(line({ soonest: false, taken: true }), undefined, "the owner's own choice has no scene");
    const booked = (more, s = {}) => words.sceneOf(state({ ...booking, ...s, booked: { ...booking.booked, ...more } })).booked;
    assert.equal(booked({ signed: false }, { live: false }).reference, "TMB-359AA6 · example", "the recorded booking has no signature");
    assert.equal(booked({ sampleDoor: false }).sample, "Sample booking: nobody is coming.");
    assert.equal(booked({ sample: false }).sample, "", "a real contractor comes");
    assert.deepEqual(booked({}, { door: false }).yeses, ["Your limit", "A licensed contractor", "The tenant's door: not needed"]);
    for (const [from, hours, when] of [["2027-01-02T09:00", 2, "Sat, Jan 2, 9 to 11 AM"], ["2026-12-31T11:00", 4, "Thu, Dec 31, 11 AM to 3 PM"], ["2026-12-29T13:00", 1, "Tue, Dec 29, 1 to 2 PM"]]) assert.equal(words.visitWhen(from, hours).replaceAll("\u00a0", " "), when);
  });

  test("a slow model, and a step pressed before the last one has ended, have a line of their own", () => {
    assert.deepEqual(said(state({ ...asking(1, SITES, SITES), slow: true })).slice(3), ["The trial model can take up to a minute for a step."]);
    assert.deepEqual(said(state({ ...asking(1, SITES), slow: true, model: { state: "set" } })).slice(3), ["Some AI providers are slow: a step gets 90 seconds, not counting your time on a card or in a window."]);
    const next = words.startsNext(3);
    assert.equal(next, "“Book this visit” starts as soon as the assistant finishes this one.");
    assert.equal(said(state({ ...visit, running: true, next }))[3], next);
  });

  test("a site that is slow to load is named, in the place of the model, in every scene that waits for it", () => {
    const [one, two, door] = [["Larkspur Repairs' site"], ["Larkspur Repairs' site", "Tamarack Repairs' site"], ["the tenant's page"]];
    const waits = (s, slowSites) => said(state({ ...s, slow: true, slowSites })).slice(3);
    assert.deepEqual(waits(asking(1, SITES, SITES), one), ["Larkspur Repairs' site is slow to answer. Still waiting."]);
    assert.deepEqual(waits(asking(1, SITES, SITES), two), ["Two sites are slow to answer. Still waiting."]);
    for (const opened of [false, true]) assert.deepEqual(waits({ ...fits, ...asking(2, ["tenant-door"], ["tenant-door"]), opened }, door), ["The tenant's page is slow to answer. Still waiting."]);
    assert.deepEqual(waits({ ...visit, ...asking(3, ["tamarack"], ["tamarack"]) }, one), ["Larkspur Repairs' site is slow to answer. Still waiting."]);
    // And given up: the board says so over the button that asks it again.
    const lost = words.sceneOf(state({ ...fits, quiet: false, doorSilent: true }));
    assert.deepEqual([lost.line, lost.act], ["Tamarack Repairs fits. The tenant's page did not answer. Ask it again.", 2]);
    assert.equal(words.lateSiteWords(door), "The tenant's page was slow to answer, and the 90 seconds each message gets ran out.");
    assert.equal(words.lateSiteWords(two), "Two sites were slow to answer, and the 90 seconds each message gets ran out.");
  });

  test("no number of a step in any of them, no word of the page having let nothing out, and none on writing", () => {
    for (const s of [state(), state({ led: true }), state(asking(1, SITES)), state(asking(1, SITES, SITES)), state(nofit), state(fits), state({ ...fits, ...asking(2, ["tenant-door"]) }), state(visit), state({ ...visit, ...asking(3, ["tamarack"]) }), state(booking)]) {
      const text = said(s).join(" ");
      assert.doesNotMatch(text, /\bstep [123]\b|[123] ·|\d of 4|left this page|\bwrit(?:ing|ten)\b/i);
      assert.doesNotMatch(text, /[.!?…][A-Za-z]/, "a space after every sentence");
    }
  });
});

describe("one button", () => {
  test("the next step's, the higher limit's or the way on; and none while something runs or the page presses it", () => {
    const act = (s) => words.sceneOf(state(s)).act ?? null;
    assert.deepEqual([{}, fits, visit, nofit, booking].map(act), [1, 2, 3, "limit", "again"]);
    assert.equal(words.sceneOf(state(nofit)).limit, 185);
    for (const s of [asking(1, SITES), asking(1, SITES, SITES), asking(2, ["tenant-door"], ["tenant-door"]), { ...visit, ...asking(3, ["tamarack"]) }, { led: true }, { ...fits, led: true }]) assert.equal(act(s), null);
  });

  test("on a repair of one's own nobody waits for a slow site once an offer fits: the tenant's page can be asked at once", () => {
    const own = (more, left = ["thriftwell"]) => words.sceneOf(state({ ...fits, ...asking(1, left, SITES), step: 2, ...more }));
    assert.deepEqual([own({}).scene, own({}).title, own({}).line, own({}).act], ["read", "One site is still reading the order.", "One offer fits already. You can ask the tenant's page now, or wait for the last site.", 2]);
    assert.equal(own({}, ["tamarack", "thriftwell"]).line, "One offer fits already. You can ask the tenant's page now, or wait for the last two sites.");
    assert.equal(own({ fits: 2 }).line, "Two offers fit already. You can ask the tenant's page now, or wait for the last site.");
    const next = words.startsNext(2);
    assert.deepEqual(own({ next }).note, [next]);
    // The example, live or recorded, led or not; no offer that fits yet; a site that has not got the request.
    for (const [what, s] of [["led", { led: true }], ["the example", { run: true }], ["recorded", { live: false }], ["none fits", { fits: 0, step: 1 }], ["one is not asked yet", { asking: { step: 1, of: 3, left: ["tamarack", "thriftwell"], sent: ["larkspur", "tamarack"] } }]]) {
      assert.equal(own(s).act ?? null, null, what);
      assert.equal(own(s).line, "Each site's own AI assistant picks a line of its price list. Its server sets and signs the price.", what);
    }
  });

  test("the steps by what they ask, and how many", () => {
    assert.deepEqual([words.stepName(1, Object.values(NAMES)), words.stepName(1, ["A", "B"]), words.stepName(1, ["Sample Thriftwell Repairs"]), words.stepName(2), words.stepName(3)],
      ["Ask three contractors", "Ask two contractors", "Ask Thriftwell Repairs", "Ask the tenant's page", "Book this visit"]);
    assert.deepEqual([1, 2, 3].map(words.againWords), ["Ask the contractors again.", "Ask the tenant's page again.", "Press “Book this visit” again."]);
  });
});

describe("no scene, and the board says it all in its own lines", () => {
  test("when something else is to be told than the plain way", () => {
    for (const [what, s] of [
      ["nothing planned", { planned: false }],
      ["a booked visit whose answers could not be checked", { unopened: true }],
      ["a visit after the deadline", { ...visit, picked: { ...tamarack, late: true } }],
      ["one that needs a second visit", { ...visit, picked: { ...tamarack, second: true } }],
      ["one whose work ends after the city's last day for the report", { ...visit, picked: { ...tamarack, tooLate: true } }],
      ["another offer that fits too", { ...visit, picked: { ...tamarack, others: 1 } }],
      ["an offer that the owner took instead", { ...visit, picked: { ...tamarack, taken: true } }],
      ["a visit after the deadline, booked", { ...booking, picked: { ...tamarack, late: true } }],
      ["the card of step 3 for a late visit", { ...visit, picked: { ...tamarack, late: true }, ...asking(3, ["tamarack"]), ...card(3) }],
      ["every site declined", { fresh: false, declined: SITES }],
      ["the visitor declined every card", { ...asking(1, []) }],
      ["a site that did not answer, or a card that was declined, and no offer that fits", { ...nofit, quiet: false }],
      ["the same with a visit picked", { ...visit, quiet: false }],
      ["the tenant's page said no to every time", { ...nofit, limits: [204], answers: ["no", "no", "no"] }],
      ["two limits that help", { ...nofit, limits: [185, 204] }],
      ["the model out, in the example that the page leads", { led: true, trouble: "used-up" }],
      ["the recorded run did not ask for this limit, or did not book this one", { ...fits, live: false, blocked: true }],
      ["a card of the open chat", card(null)],
    ]) assert.equal(words.sceneOf(state(s)), null, what);
  });

  test("in the example, where two offers would fit a higher limit, the button is for that limit", () => {
    const scene = (more) => words.sceneOf(state({ ...nofit, run: true, two: { limit: 210, fit: 2 }, ...more }));
    assert.deepEqual([scene().title, scene().line, scene().act, scene().limit], ["No offer fits $150.", "At $210 two offers fit. The offers are open to you; your limit is closed to them.", "limit", 210]);
    assert.match(scene({ two: { limit: 270, fit: 3 } }).line, /^At \$270 three offers fit\. /);
    assert.deepEqual([scene({ two: null }).title, scene({ two: null }).limit], ["No visit fits your limit of $150.", 185]);
    assert.equal(scene({ limits: [185, 204] }), null, "with more than the limit in the way the board speaks for itself, as before");
  });

  test("and there another offer that fits leaves the picked visit its scene, but not once the owner has taken it, nor on a repair of one's own", () => {
    const others = { ...visit, picked: { ...tamarack, others: 1 } };
    assert.deepEqual(said(state({ ...others, run: true })), said(state(visit)));
    for (const s of [others, { ...others, run: true, picked: { ...others.picked, taken: true } }, { ...others, run: true, picked: { ...others.picked, late: true } }]) assert.equal(words.sceneOf(state(s)), null);
    assert.deepEqual(words.sceneOf(state({ ...others, run: true, ...asking(3, ["tamarack"]), ...card(3) })), { scene: "card", card: 3 });
    assert.match(board, /FITS : overLimitWords\(requests\.some\(\(q\) => q\.party === p\.id && !q\.step\)\)\) : null, licence, alsoFits\.get\(p\.id\)\)/, "the row of that contractor has the line and the button");
  });

  test("“No visit fits” stands only where no offer does, and does not call the button's price the lowest when a cheaper offer cannot be used", () => {
    for (const s of [fits, visit, booking, { declined: SITES, fresh: false }]) assert.doesNotMatch(JSON.stringify(words.sceneOf(state(s))), /No visit fits/);
    for (const expired of [{ usd: 170, over: true }, { usd: 120, over: false }]) {
      assert.equal(said(state({ ...nofit, offers: [...over, { party: "thriftwell", fits: false, ...expired }] }))[2], "The lowest offer that can be used is $185. The offers are open to you; your limit is closed to them.");
    }
  });
});

// The table of the warnings: each has a place in every scene that it is about. Where the scene leaves it out, the board's code puts it in a fold.
describe("where each warning is", () => {
  test("agreement: on the card itself; money: under the limit, in the list of what has left; and samples: in one line over the sheets, else on every one of them, and in the booking", () => {
    assert.match(index, /<p class="limit-stays">No contractor's site and no tenant's page gets it\.<\/p>/);
    assert.equal(footWords([{ step: 3, opened: true }]), "Not sent to any site: your limit.");
    assert.match(footWords([{ step: 1 }]), /^Not sent so far: your address, your apartment, your name\. Not sent to any site: your limit\.$/);
    assert.match(board, /words\.gets\.map\(\(line\) => `<p class="consent-gets">/);
    // The line, in front of the rows whichever of them comes first; the tags only where it is not there (the page in both states: scenario/scenes.mjs).
    assert.match(index, /<p id="samples" class="samples" hidden><\/p>\s*<div class="row" data-row="contractors">/);
    assert.match(board, /\$\("#samples"\)\.after\(\.\.\.\(door \? \[tenant, contractors\] : \[contractors, tenant\]\)\)/);
    assert.match(board, /const tagged = \(p\) => isSample\(p\.name\) && !allSamples\(repair\.partners\);/);
    assert.match(board, /for \(const p of repair\.contractors\) if \(tagged\(p\)\) \$\(`#board \[data-party="\$\{p\.id\}"\] \.party-name`\)\.append\(sampleTag\(p\.role\)\)/);
    assert.match(words.sceneOf(state(booking)).booked.sample, /nobody is coming, and nobody at this address was asked/);
  });

  test("agreement to several requests at once: the card asks about all of them, by their number, and says what each site gets, in the words of a card for one", () => {
    assert.equal(words.askAllWords(3), "Ask 3 contractors for a price?");
    assert.match(board, /const all = group && askAllWords\(rest\.length\);/);
    assert.match(board, /\$\{words \? `\$\{words\.gets\.map\(/, "the lines of both cards are the same ones");
    assert.match(board, /for \(const id of decision === "decline" && group \? rest : \[partner\.id\]\)/, "Decline there is a no to each of them");
  });

  test("agreement to a booking: under Book this visit all that a card for it says, and to whom; only a press of the visitor's own is a yes, to the text that stood there and to no other", () => {
    const draws = /drawBookGets\(open\) \{[^]*?\n  \},/.exec(board)[0];
    assert.match(draws, /const words = text && consentWords\(repair, 3, party, text\);/);
    for (const part of [/words\.gets\.map/, /"gets-host", new URL\(.+\.page\)\.host/, /"Exact message"/]) assert.match(draws, part);
    assert.match(draws, /this\.bookOffer = words \? \{ plan: repair\.plans, party, text \} : null;/);
    assert.match(board, /if \(step\.dataset\.step === "3" && ev\.isTrusted\) Board\.allowBooking\(\);/);
    assert.equal(board.match(/allowBooking\(\)/g).length, 2, "from there alone");
    assert.match(board, /yes\.plan !== repair\.plans \|\| yes\.party !== partner\.id \|\| yes\.text !== text\) return false;/, "for the same plan, contractor and words, whatever the assistant has made of them");
    assert.match(board, /The tenant's page always has a card of its own\. A booking goes only when you press Book this visit\./);
  });

  test("a wrong reading: the line that the order was read as over the button that books, and that it may be wrong in the visit's details, folded, with a scene and without one, until it is booked", () => {
    const [, title, , ...notes] = said(state(visit));
    assert.match(title, /^Visit picked/);
    assert.deepEqual(notes, [READ]);
    assert.match(board, /const check = v\.visit && !v\.booking \? \[node\("p", "", CHECK_THE_LINE\)\] : \[\];/);
    assert.match(board, /<summary>Why this one<\/summary><p>\$\{esc\(because\)\}<\/p>\$\{\s*\[\.\.\.check, \.\.\.around,/);
    assert.equal(board.match(/CHECK_THE_LINE/g).length, 2, "taken in, and put in one place");
  });

  test("an offer that is refused for more than its price keeps its whole reason on the sheet; over the limit and declined are said in short there, and in whole in the fold", () => {
    assert.match(board, /problems\.some\(\(problem\) => problem\.kind !== "price"\) \? node\("span", "verdict", why\)/);
    assert.deepEqual([words.FITS, words.overLimitWords(false), words.NO_LINE], ["fits your limit", "over your limit · that site was not told your limit", "no line for this job"]);
    assert.equal(words.overLimitWords(true), "over your limit", "with a text of the visitor's own that has gone there the page does not say what it does not know");
    assert.deepEqual([1, 2, 3].map(words.howRead), ["How the site read it", "How the two sites read it", "How the three sites read it"]);
    assert.equal(words.offerWhy([{ kind: "declined" }], { today: "2026-12-27" }), "Declined: its assistant read the city's order, and this site does not do this kind of work.");
  });

  test("the folds of a visit: the whole sandbox line and the trial model's, the report to the city, the receipt with why this one", () => {
    const folds = /<div id="folds">[^]*?\n    <\/div>/.exec(index)[0];
    assert.deepEqual([...folds.matchAll(/<details id="([^"]+)" hidden><summary>([^<]+)<\/summary>/g)].map((m) => [m[1], m[2]]),
      [["about-booking", "About this booking"], ["after-visit", "After the visit"], ["receipt-details", "Receipt and details"]]);
    assert.match(board, /"about-booking": \[\.\.\.tails,/);
    assert.match(board, /"after-visit": v\.booking \? after : \[\]/);
    assert.match(board, /"receipt-details": \[whole\(\), \.\.\.bookingFile, node\("p", "why", because\), \.\.\.\(v\.booking \? moved : \[\]\), \.\.\.check, \.\.\.around,/);
  });
});

describe("what became of the limit", () => {
  test("under its field and in the list: who raised it, from what to what, and that no site was told", () => {
    assert.equal(words.limitTraceWords({ from: 150, to: 185, at: "11:45:52" }), "You raised it from $150 to $185 at 11:45:52.");
    assert.equal(words.limitTraceWords({ from: 150, to: 185, at: "" }), "Raised from $150 to $185 in the recorded run.");
    assert.equal(words.limitTraceWords({ from: 185, to: 100, at: "11:46:02" }), "You lowered it from $185 to $100 at 11:46:02.");
    assert.equal(words.limitLineWords({ from: 150, to: 185, live: true }), "you raised your limit to $185 · sent to no site");
    assert.equal(words.limitLineWords({ from: 150, to: 185, live: false }), "raised the owner's limit to $185 · sent to no site");
  });
});

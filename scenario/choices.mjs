// The cases of what the owner chooses and of what the board says around it: another offer taken and given back (choice-…), a deadline
// that no visit can meet (too-late-…), the lines of the board and its length (board-lines-…), the example run with an offer
// that was not booked in it, a contractor's assistant that asks back, or gives no price (no-price-…), a model that fails once (one-off-…)
// and the table of the model calls. On the sites' own signatures and the scripted model, with the visitor's own key.
import { readFile } from "node:fs/promises";
import { byHand, idle, oneByOne, plain, raiseLimit } from "./by-hand.mjs";
import { textColours } from "./contrast.mjs";
import { alone } from "./desk.mjs";
import { inCopy } from "./in-copy.mjs";
import { pressPlan } from "./press-plan.mjs";
import { byCode } from "./price-lines.mjs";
import { workFor } from "./scripted-router.mjs";

const NAMES = { larkspur: "Larkspur Repairs", tamarack: "Tamarack Repairs", thriftwell: "Thriftwell Repairs" };
const TAKE = "Take this one";
const BACK = "Back to the earliest visit";
const LATE = "Take the earliest visit";
const READ_IT = "One city order, read by three assistants into three price lists.";
// Once the action of each of them is known.
const ONE_ORDER = `${READ_IT} Each through its site's own action: get_offer, price_job, quote.`;
const SYSTEMS = "The order and the three calls";
const TURNED = "Each site's own assistant turned it into that site's own action, and Mendby's code added the order's text to it:";
export const HOW = "You decide. Code writes each question and checks every answer.";
const FIRST = "A step's request goes to the AI model first; a partner site gets it only after your Allow.";
// Words with a day (<day>), a number (<n>) and an s that depends on it (<s>).
const says = (text) => new RegExp(`^${text.replace(/[.()$?+*]/g, "\\$&").replaceAll("<day>", "(?:Sun|Mon|Tue|Wed|Thu|Fri|Sat), [A-Z][a-z]{2} \\d{1,2}").replaceAll("<n>", "\\d+").replaceAll("<s>", "s?")}$`);
const untilLate = (text) => /^.*? late\./.exec(text)?.[0] ?? "";
const same = (a, b) => ["owner", "result", "receipt", "next", "limit"].every((k) => a[k] === b[k]);
// No line of the board says of a second visit, of a missed deadline or of a choice what the receipt does not have.
const honest = (s) => ["the words on a second visit, on a late one and on a choice are there only when the visit is such",
  /Second visit:/.test(s.result) === Boolean(s.visit?.finishDays) && / late[.,]/.test(s.owner) === Boolean(s.visit?.late) && /picked by you|passed over/.test(s.result) === Boolean(s.visit?.taken && !s.booked)];
// The owner's yes to a visit after the deadline; the day that hangs on a second visit is the contractor's word.
const lateYes = (s, why, took) => says(`Yes: $<n> is within your limit of $400. ${why}; you took ${took}${
  s.visit.finishDays ? `. ${s.visit.contractor.replace("Sample ", "")}' site signed that the work is finished on <day>, <n> day<s> late, on a second visit that is not agreed here.` : ", on <day>, <n> day<s> late."}`).test(s.owner);

// The board as the visitor reads it, and the visit the page has worked out.
const look = async (page) => {
  const seen = await page.evaluate(async () => {
    const { repair } = await import("/js/page.js");
    const text = (selector) => document.querySelector(selector)?.innerText ?? "";
    const box = (selector) => document.querySelector(selector)?.getBoundingClientRect();
    // The words in sight; of the board without the folded lines on the systems, which a case opens, and without what stands beside it on the
    // working screen, the city's order, the card that waits and the list of what has left the page, and without a card's words under Book this
    // visit (book-gets in one-press.mjs).
    const all = (el) => (el?.checkVisibility() ? el.innerText.match(/\S+/g) ?? [] : []).length;
    const count = (el) => ["#dock", "#journal", "#notice", "#book-gets"].reduce((n, beside) => n - all(el.querySelector(beside)), all(el));
    const board = document.querySelector("#board");
    const result = box("#board-result");
    // How the contractors' assistants read the order is in the fold under the sheets: a line for each of them, and the calls.
    const reads = window.boardReads();
    return { title: text("#now:not([hidden]) .now-title"), reads: reads.sites, owner: document.querySelector("#owner-status").textContent, result: window.boardSays(), why: document.querySelector("#board-result .why p, #receipt-details .why")?.textContent ?? "", message: text("#board-message"), answers: text("#board-answers"),
      second: text(".second-visit"), over: text(".passed-over"), fits: [...document.querySelectorAll(".also-fits")].map((el) => el.innerText), cost: text(".late-cost"), notRecorded: text(".not-recorded"),
      fold: reads.title, oneOrder: reads.order, byKind: /\bkind of work\b/.test(board.innerText),
      systems: { shown: Boolean(reads.systems), open: Boolean(reads.systems?.open), title: reads.systems?.title ?? "", under: Boolean(document.querySelector("#contractor-cards ~ #how-read:not([open]) #one-order ~ #systems")), inside: reads.systems?.inside ?? [] },
      // Among the folded lines at the foot of the board: what is there to read once they are opened.
      about: text("#about-run > summary"), how: [...document.querySelectorAll("#about-run .board-how")].map((el) => el.textContent),
      stepsNote: [...document.querySelectorAll("#about-run .steps-note")].filter((el) => getComputedStyle(el).display !== "none").map((el) => el.textContent).join(""),
      sub: text("#board-sub"), times: Object.fromEntries([...document.querySelectorAll("#read-sites li")].map((el) => [el.textContent.split(" ")[0].toLowerCase(), el.querySelectorAll(".chip").length])), chips:Object.fromEntries([...document.querySelectorAll("#contractor-cards [data-party]")].map((el) => [el.dataset.party, el.querySelectorAll(".chip").length])), words: count(board) - (document.querySelector("#how-read[open]") ? all(document.querySelector("#how-read")) - all(document.querySelector("#how-read > summary")) : 0), height: Math.round(board.getBoundingClientRect().height),
      buttons: [...document.querySelectorAll("#board .choice")].map((x) => [x.textContent, x.disabled]), state: document.querySelector("#board-result").dataset.state,
      rows: Object.fromEntries([...document.querySelectorAll("#contractor-cards [data-party]")].map((el) => [el.dataset.party, { status: el.querySelector(".party-status").textContent, offer: el.querySelector(".party-offer").innerText, note: el.querySelector(".party-note").innerText }])),
      limit: document.querySelector("#owner-limit").value, next: board.dataset.next, booked: board.dataset.booked, receipt: board.dataset.receipt, steps: [...document.querySelectorAll("#board [data-step]")].map((x) => !x.disabled),
      focus: document.activeElement.id || document.activeElement.dataset?.step || document.activeElement.tagName, resultInSight: result.top >= -1 && result.bottom <= innerHeight + 1,
      visit: repair.visit(), terms: Object.fromEntries([...repair.offers].map(([id, { trade, usd, hours, finishDays }]) => [id, { trade, usd, hours, finishDays }])), onReceipt: repair.receipt?.receipt.parties.map((p) => p.id) ?? [],
      sideways: document.documentElement.scrollWidth - innerWidth };
  });
  for (const key of ["owner", "result", "why", "message", "oneOrder", "answers", "second", "over", "cost", "notRecorded", "stepsNote"]) seen[key] = plain(seen[key]);
  for (const list of [seen.fits, seen.how, seen.systems.inside]) list.forEach((text, i) => { list[i] = plain(text); });
  seen.title = plain(seen.title);
  seen.systems.title = plain(seen.systems.title);
  const lines = seen.reads.map(plain);
  seen.reads = Object.fromEntries(Object.entries(NAMES).map(([id, name]) => [id, lines.find((line) => line.startsWith(`${name} `)) ?? ""]));
  for (const row of Object.values(seen.rows)) for (const key of Object.keys(row)) row[key] = plain(row[key]);
  return seen;
};
const choose = async (page, text) => {
  await page.locator("#board .choice", { hasText: text }).first().click();
  await page.waitForTimeout(400);
  return look(page);
};

export function choiceCases(h) {
  const { MODEL, ORIGINS, router, copy, target, truth, trades, wholeBuilding, contractors, priced, orderOf, EXAMPLE, lengthOf, boardReceipt, BOOKED_TOO, changedSite, inTwoVisits, twoVisits, withSitesBack, addDays } = h;
  const { give, made, reload, step } = byHand(h);
  const TODAY = copy.today();
  // A general repair in an apartment, or with whole of the whole building, that every sample contractor has on its price list, due when the case needs it.
  const due = async (from, to, { whole = false } = {}) => {
    const where = whole ? (apartment) => !apartment : (apartment) => apartment && !/PVT|HOUSE/i.test(apartment);
    const is = (b) => (v) => v.plan.offered && v.work.type === "general_repair" && where(v.apartment?.trim()) && v.daysLeft >= from && v.daysLeft <= to && priced(v, b);
    const building = await inCopy(copy, `general repair ${whole ? "of a whole building" : "in an apartment"} due in ${from} to ${to} days in Manhattan, Brooklyn or Queens`,(row) => ["1", "3", "4"].includes(copy.boroOf(row)), (b) => b.violations.some(is(b)));
    return { building, violation: building.violations.find(is(building)) };
  };
  // The sites as the cases of a late visit need them, on whatever day they are played: Thriftwell, whose license has run out, can
  // come from tomorrow on, Larkspur in four days, Tamarack in eight and with plaster in two visits, and somebody is at the tenant's
  // door every day but on the days away.
  const sitesFor = async (away = []) => {
    const hours = Object.fromEntries(["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => [day, ["09:00", "13:00"]]));
    for (const [id, leadDays] of [["thriftwell", 1], ["larkspur", 4], ["tamarack", 8]]) {
      await changedSite(id, "parties-soon", "private/terms.json", (text) => { const terms = id === "tamarack" ? inTwoVisits(JSON.parse(text)) : JSON.parse(text); return JSON.stringify({ ...terms, calendar: { ...terms.calendar, leadDays, hours, closed: [] } }); });
    }
    // A folder of its own for each door: a site's files are read once in a run.
    await changedSite("tenant-door", away.length ? `parties-soon-away-${away.length}` : "parties-soon", "private/door.json", (text) => JSON.stringify({ ...JSON.parse(text), hours, away }));
  };
  const daysAway = (count) => Array.from({ length: count }, (_, i) => addDays(TODAY, i));
  const tooLate = (run, away) => {
    const { custom, checks } = made(async (open) => { await sitesFor(away); return run(open); });
    return { custom: () => withSitesBack(custom), checks };
  };
  const inTwo = (run) => {
    const { custom, checks } = made(async (open) => { await twoVisits(); return run(open); });
    return { custom: () => withSitesBack(custom), checks };
  };
  const press = async (page, n, options) => { await step(page, n, options); return look(page); };
  const again = async (page) => { await reload(page); return look(page); };
  const cases = {};

  for (const [w, height] of [[1440, 900], [390, 844]]) {
    const size = { width: w, height };
    // The owner takes the later and cheaper offer, loads the page again, goes back, takes it again and books it; its second visit is
    // named everywhere, up to the check page, which says who is not on the receipt.
    cases[`choice-take-${w}`] = inTwo(async (open) => {
      const { page } = await open(target, size);
      const one = await press(page, 1);
      const two = await press(page, 2);
      const taken = await choose(page, TAKE);
      const loaded = await again(page);
      const back = await choose(page, BACK);
      const backLoaded = await again(page);
      const retaken = await choose(page, TAKE);
      const booked = await press(page, 3);
      const check = w === 1440 ? (await boardReceipt(page)).link : null;
      const { larkspur, tamarack } = one.terms;
      const picked = says(`Visit picked by you: ${NAMES.tamarack}, <day>, <n>–<n> AM, $${tamarack.usd}.`);
      const secondVisit = `Second visit: not booked here, and the tenant was not asked about it. ${NAMES.tamarack} agrees its time with the tenant at the first visit.`;
      return [
        [`under the sheets, of an offer that can be used, how long its visit is and whether another follows: ${one.reads.larkspur} | ${one.reads.tamarack}`, ["larkspur", "tamarack"].every((id) => one.reads[id].includes(lengthOf(one.terms[id]))) && tamarack.finishDays > 0],
        [`next to the picked visit: ${two.fits.join(" | ")}`, two.fits.length === 1 && says(`Also fits: ${NAMES.tamarack}, <day>, <n> AM, $${tamarack.usd} — needs a second visit, done <n> day<s> later by its offer, $${larkspur.usd - tamarack.usd} less. ${TAKE}`).test(two.fits[0]) && !/Set your limit/.test(two.result)],
        honest(two),
        [`taken: ${taken.result.slice(0, 80)}`, taken.state === "picked" && picked.test(taken.result.split(" The city ordered: ")[0])],
        [`passed over: ${taken.over}`, says(`You passed over ${NAMES.larkspur}, <day>, $${larkspur.usd}. ${BACK}`).test(taken.over)],
        [`its second visit: ${taken.second}`, taken.second === secondVisit],
        [`the owner's yes, with the contractor's word for the day that hangs on the second visit: ${taken.owner}`, says(`Yes: $${tamarack.usd} is within your limit of $400. ${NAMES.tamarack}' site signed that the work is finished on <day>, on a second visit that is not agreed here.`).test(taken.owner)],
        [`why this one: ${taken.why}`, taken.why === `You took this offer. On the receipt it is the earliest visit at $${tamarack.usd} or less that fits the deadline, a valid license and the tenant's yes; dearer offers are left out, as with any limit.`],
        [`the limit is as it was (${taken.limit}), and so is the row of the passed-over contractor (${taken.rows.larkspur.status}), who is not on the receipt (${taken.onReceipt})`, taken.limit === "400" && taken.rows.larkspur.status === "Offer received" && taken.rows.tamarack.status === "Picked" && !taken.onReceipt.includes("larkspur")],
        [`the focus is on the result (${taken.focus}), and it is in sight`, taken.focus === "board-result" && taken.resultInSight],
        honest(taken),
        ["loaded again: the choice is there", same(taken, loaded)],
        ["back: the first visit and the first receipt, loaded again too", back.receipt === two.receipt && back.result === two.result && same(back, backLoaded)],
        ["taken again: the same receipt", retaken.receipt === taken.receipt],
        [`booked with ${NAMES.tamarack}: ${booked.result.slice(0, 60)}, the second visit named`, booked.state === "booked" && /^Booked · TMB-/.test(booked.result) && booked.second === secondVisit && !booked.buttons.length],
        [`no sideways scroll (${[one, two, taken, booked].map((s) => s.sideways)})`, [one, two, taken, booked].every((s) => s.sideways <= 0)],
        ...(check ? [
          [`the check page: ${check.verdict}`, check.verdict === BOOKED_TOO && check.tone === "yes"],
          [`who is not on it: ${check.lines.find((l) => l.startsWith("Not on this receipt"))}`, check.lines.includes(`Not on this receipt: ${NAMES.larkspur}. A receipt names the offers that were taken and were within the owner's limit, or cost no more than the offer the owner chose. An answer left off a receipt leaves no trace on it.`)],
          [`its second visit, right under the verdict and not among the details: ${check.shown.find((l) => l.startsWith("Second visit"))}`, check.shown.includes(`Second visit: not booked here, and the tenant was not asked about it. ${NAMES.tamarack} agrees its time with the tenant at the first visit.`)],
          [`what the contractor signed: ${check.lines.find((l) => l.includes(`site of ${NAMES.tamarack} signed this offer`))}`, check.lines.some((l) => l.startsWith(`Signed: a key of the site of ${NAMES.tamarack} signed this offer, dated `) && l.endsWith(`: a first visit of ${tamarack.hours} hours; the work is finished ${tamarack.finishDays} days later, on a second visit.`))],
          [`under Details: ${check.tech.find((l) => l.startsWith("By that offer"))}`, check.tech.includes(`By that offer the work is finished ${tamarack.finishDays} days after the day of that slot. No later visit is on this receipt: a yes on it is for the slot it names only.`)],
        ] : []),
      ];
    });

    // A violation of the whole building: the same choice, with no word of a tenant.
    cases[`choice-whole-${w}`] = inTwo(async (open) => {
      const { page } = await open(wholeBuilding, size);
      const one = await press(page, 1);
      const taken = await choose(page, TAKE);
      const booked = await press(page, 3);
      return [
        [`after step 1 the visit is picked: ${one.result.slice(0, 70)}`, one.state === "picked" && one.result.startsWith(`Visit picked: ${NAMES.larkspur}`)],
        [`step 3 can be pressed at once, and until the booking (${[one, taken, booked].map((s) => s.steps[2])}); no line says that a price is by the kind of work`, one.steps[2] && taken.steps[2] && !booked.steps[2] && ![one, taken, booked].some((s) => s.byKind)],
        [`taken, with its second visit: ${taken.second}`, taken.visit.taken && taken.second === `Second visit: not booked here. ${NAMES.tamarack} agrees its time at the first visit.`],
        [`why this one: ${taken.why}`, / that fits the deadline and a valid license; dearer offers/.test(taken.why)],
        ["no word of a tenant in the result", !/tenant/i.test(taken.result + taken.why)],
        honest(taken),
        [`booked: ${booked.result.slice(0, 50)}`, booked.state === "booked" && booked.second === taken.second],
      ];
    });

    // The deadline is too close: only a contractor whose license has run out has a time by it. The page is loaded again at every step.
    cases[`too-late-unusable-${w}`] = tooLate(async (open) => {
      const { page } = await open(await due(1, 3), size);
      const one = await press(page, 1);
      const loaded = await again(page);
      const late = await choose(page, LATE);
      const lateLoaded = await again(page);
      const two = await press(page, 2);
      const twoLoaded = await again(page);
      const three = await press(page, 3);
      const check = w === 1440 ? (await boardReceipt(page)).link : null;
      const n = Number(/, (\d+) days? late\./.exec(one.result)?.[1]);
      return [
        [`the result: ${one.result}`, one.state === "no" && says("No usable offer has a time by the deadline (<day>). By its offer the earliest is done on <day>, <n> day<s> late.").test(untilLate(one.result)) && one.result.includes(`${NAMES.thriftwell}: its license expired on `) && !/No visit fits yet/.test(one.result)],
        [`the button: ${JSON.stringify(one.buttons)}`, one.buttons.length === 1 && one.buttons[0][0] === `${LATE}, ${n} day${n === 1 ? "" : "s"} late` && !one.buttons[0][1]],
        [`what a missed date can cost: ${one.cost.slice(0, 90)}`, /^If a violation is not corrected and reported in time, Housing Court may set a civil penalty\. For class [ABC]: .+\(HPD, Penalties and Fees, read on /.test(one.cost)],
        ["loaded again before the choice", same(one, loaded)],
        [`taken: step 2 is next (${late.next}) with the focus on it (${late.focus})`, late.next === "2" && late.focus === "2" && late.steps[1] && late.state === ""],
        ["loaded again after it", same(late, lateLoaded) && lateLoaded.steps[1]],
        [`the owner's yes: ${two.owner}`, lateYes(two, "No visit within your limit was possible by the deadline", "the earliest")],
        [`why this one: ${two.why.slice(0, 140)}`, /^No visit within your limit was possible by the deadline(, so this is the earliest time that fits| *\. Of the visits that fit) your limit, a valid license and the tenant's yes/.test(two.why)],
        honest(two),
        ["loaded again after step 2", same(two, twoLoaded)],
        [`booked: ${three.result.slice(0, 60)}`, three.state === "booked" && three.owner === two.owner],
        ...(check ? [[`the check page: ${check.verdict} ${check.lines.find((l) => /name no deadline/.test(l))}`, check.verdict === BOOKED_TOO && check.tone === "yes"
          && check.lines.some((l) => /^The owner's terms name no deadline: on this receipt's data no visit could finish the work by [A-Z][a-z]{2} \d{1,2}, \d{4}; the visit on it is (the earliest|the one that finishes the work first) after that date among the offers on this receipt\.$/.test(l))]] : []),
      ];
    });

    // Which lines the board has at each step, what the folded one holds, and how long the board is.
    cases[`board-lines-${w}`] = made(async (open) => {
      const { page } = await open(target, size);
      const seen = { plan: await look(page) };
      // A refusal is no Allow: the line on where a request goes first stays.
      await page.click('[data-step="1"]');
      const card = page.locator("#board .consent");
      const answer = async (d) => { await card.first().locator(`button[data-d="${d}"]`).click({ timeout: 20_000 }); await page.waitForTimeout(150); };
      await oneByOne(page);
      await answer("decline");
      await card.first().waitFor({ timeout: 20_000 });
      seen.declined = await look(page);
      await answer("allow");
      seen.allowed = await look(page);
      for (let i = 2; i < contractors.length; i++) await answer("allow");
      await idle(page);
      seen.allButOne = await look(page);
      seen.one = await press(page, 1);
      await page.click("#how-read > summary");
      await page.click("#systems summary");
      seen.opened = await look(page);
      seen.two = await press(page, 2);
      seen.loaded = await again(page);
      seen.booked = await press(page, 3);
      const all = Object.entries(seen);
      const at = (is) => all.filter(([, s]) => is(s)).map(([name]) => name).join();
      const by = target.violation.correctBy;
      // One order, and three calls with a word each site has in its own price list.
      const inside = [`Mendby sent each site the same sentence: “Sealed offer in BROOKLYN, correct by ${by}, for this city order: ${orderOf(target.violation, target.building.label)}”`, TURNED,
        `${NAMES.larkspur}: get_offer(trade: "plaster_paint", borough: "BROOKLYN", correctBy: "${by}")`, `${NAMES.tamarack}: price_job(job: "walls_ceilings", boro: "BROOKLYN", finish_before: "${by}")`,
        `${NAMES.thriftwell}: quote(work: "paint_and_patch", area: "BROOKLYN", due: "${by}")`];
      return [
        [`the model is named only until the first Allow, and a refusal leaves the line: ${at((s) => s.stepsNote === FIRST)}`, at((s) => s.stepsNote === FIRST) === "plan,declined" && all.every(([, s]) => ["", FIRST].includes(s.stepsNote))],
        [`one line on who decides, always: ${seen.one.how.join(" | ")}`, all.every(([, s]) => s.how.join("|") === HOW)],
        [`it, the samples and the model are folded at the foot of the board: ${seen.plan.about}; ${seen.one.about}`, seen.plan.about === "About this run: sample partners, your AI provider" && /^About this run: sample partners, your AI provider, \d+ model calls$/.test(seen.one.about)],
        [`the way to the example run until step 1 is on its way: ${at((s) => /See an example run$/.test(s.sub))}; what is needed until a visit is picked: ${at((s) => s.sub !== "")}`, at((s) => /See an example run$/.test(s.sub)) === "plan" && at((s) => s.sub === "") === "two,loaded,booked"],
        [`the times of an offer stand under the sheets, and not on the sheet: ${JSON.stringify([seen.one.times, seen.one.chips, seen.two.chips])}`, seen.one.times.larkspur === 3 && [seen.one, seen.two].every((s) => Object.values(s.chips).every((n) => !n))],
        [`right under the contractors, once step 1 waits for none of them, what their assistants made of the one order: ${seen.allButOne.oneOrder} ${seen.one.oneOrder}`, at((s) => s.oneOrder === ONE_ORDER) === "one,opened,two,loaded,booked"
          && at((s) => s.oneOrder) === "allButOne,one,opened,two,loaded,booked" && seen.allButOne.oneOrder === "One city order, read by two assistants into two price lists. Each through its site's own action: price_job, quote."],
        ["no line says that a price is by the kind of work", !all.some(([, s]) => s.byKind)],
        [`under that line, folded, the calls, also on a page loaded again: ${at((s) => s.systems.shown)}`, at((s) => s.systems.shown) === "allButOne,one,opened,two,loaded,booked" && seen.one.systems.title === SYSTEMS && !seen.one.systems.open && seen.one.systems.under],
        [`and all of it is one fold, closed: ${seen.one.fold}`, seen.one.fold === "How the three sites read it" && seen.allButOne.fold === "How the two sites read it"],
        [`inside it: ${seen.opened.systems.inside.join(" | ")}`, seen.opened.systems.open && seen.opened.systems.inside.join("|") === inside.join("|")],
        ["opened, it stays open after step 2", seen.two.systems.open],
        ["no contractor's row says what its assistant ran", all.every(([, s]) => Object.values(s.rows).every((row) => !/own action/.test(row.offer)))],
        [`after step 1 the board has ${seen.one.words} words, 184 at most, after step 2 ${seen.two.words}, 250 at most; it is ${seen.one.height} px high${w < 500 ? ", 1550 at most" : ""}`, seen.one.words <= 184 && seen.two.words <= 250 && (w > 500 || seen.one.height <= 1550)],
        [`no sideways scroll (${all.map(([, s]) => s.sideways)})`, all.every(([, s]) => s.sideways <= 0)],
      ];
    });
  }

  // Nobody offers a time by the deadline; then the still later and cheaper offer is taken as well.
  cases["too-late-offers"] = tooLate(async (open) => {
    const { page } = await open(await due(0, 0));
    const one = await press(page, 1);
    await choose(page, LATE);
    const two = await press(page, 2);
    const other = await choose(page, TAKE);
    const loaded = await again(page);
    const back = await choose(page, BACK);
    return [
      [`the result: ${one.result.slice(0, 150)}`, says("No offered time is by the deadline (<day>). By its offer the earliest is done on <day>, <n> day<s> late.").test(untilLate(one.result))],
      [`the owner's yes: ${two.owner}`, lateYes(two, "No offered time was by the deadline", "the earliest")],
      [`late and chosen: ${other.owner}`, lateYes(other, "No offered time was by the deadline", "this one") && !/deadline/.test(other.why) && Boolean(other.visit.late) && other.visit.taken],
      ["loaded again: both", same(other, loaded)],
      ["back: the choice is gone, the late visit stays", back.receipt === two.receipt && Boolean(back.visit.late) && !back.visit.taken],
    ];
  });

  // There were times by the deadline, and nobody is at the tenant's door at any of them.
  cases["too-late-door"] = tooLate(async (open) => {
    const { page } = await open(await due(5, 7));
    await step(page, 1);
    const two = await press(page, 2);
    const late = await choose(page, LATE);
    const done = await press(page, 2);
    return [
      [`the result: ${two.result.slice(0, 170)}`, says("The tenant's door is not open at any offered time by the deadline (<day>). By its offer the earliest other visit is done on <day>, <n> day<s> late.").test(untilLate(two.result)) && !/said no to/.test(two.result)],
      ["the button leads to step 2, on the other times", late.next === "2" && late.steps[1]],
      [`the owner's yes: ${done.owner}`, lateYes(done, "No visit within your limit was possible by the deadline", "the earliest")],
      honest(done),
    ];
  }, daysAway(8));

  // The owner takes the late visit, and nobody is at the tenant's door at the late times either: the board says that new times come
  // on another day only, also when step 1 is pressed again at once, and that a higher limit brings another offer while it does.
  const NO_LATER = "The tenant's door is not open at any later offered time either. The contractors offer new times on another day: ask them again then.";
  const EXPIRED = `${NAMES.thriftwell}: its license expired on `;
  // The result without the line on Thriftwell's license, which stands last.
  const shut = (s) => ({ ...s, result: s.result.split(` ${EXPIRED}`)[0], licence: s.result.includes(` ${EXPIRED}`) });
  // The board says nothing of a visit that cannot be: no line of its own, or the scene in which the tenant's page is next.
  const goesOn = (s) => s.result === "" || (/^\d answered: \d usable\b/.test(s.result) && s.result.includes(" Next, the tenant's door: "));
  const raise = (from, to) => `Raise your limit by $${to - from} and an offer fits.`;
  // The one button under such a line: the limit that it tells of.
  const helps = (s, usd) => s.buttons.length === 1 && s.buttons[0][0] === `Set limit to $${usd}` && !s.buttons[0][1];
  // The limit of the cheaper of the two contractors whose license is valid, after step 1; the dearer one is Larkspur.
  const cheaperOnly = async (page, one) => {
    const { larkspur, tamarack } = one.terms;
    await give(page, tamarack.usd);
    return [tamarack.usd, larkspur.usd];
  };
  for (const [w, height] of [[1440, 900], [390, 844]]) {
    cases[`too-late-shut-${w}`] = tooLate(async (open) => {
      const { page } = await open(await due(1, 3), { width: w, height });
      const [low, high] = await cheaperOnly(page, await press(page, 1));
      const late = await choose(page, LATE);
      const two = shut(await press(page, 2));
      const loaded = shut(await again(page));
      const one = shut(await press(page, 1));
      const oneLoaded = shut(await again(page));
      const raised = shut(await choose(page, `Set limit to $${high}`));
      const more = shut(await press(page, 2));
      const moreLoaded = shut(await again(page));
      return [
        ["the late visit is taken, and step 2 asks about its times", late.next === "2" && late.steps[1]],
        [`the tenant's page says no to them: ${two.result}`, two.state === "no" && two.result === `${NO_LATER} ${raise(low, high)}` && two.licence && helps(two, high) && two.owner === "No: nothing fits yet. The reason is below."],
        ["loaded again: the same", same(two, loaded) && loaded.state === "no"],
        [`step 1 pressed again on the same day: ${one.result}`, one.result === two.result && one.licence && one.state === "no" && helps(one, high) && one.next === "1"],
        ["loaded again after it: the same", same(one, oneLoaded)],
        [`the button raises the limit (${raised.limit}): step 2 is next (${raised.next}) with the focus on it (${raised.focus}), on the times of the dearer offer`, raised.limit === String(high) && raised.next === "2" && raised.focus === "2" && raised.steps[1]
          && raised.state === "" && goesOn(raised)],
        [`no to these too, and the limit is no help any more: ${more.result}`, more.result === NO_LATER && more.licence && more.state === "no" && !more.buttons.length],
        ["loaded again: the same", same(more, moreLoaded)],
        honest(more),
        [`no sideways scroll (${[two, one, more].map((s) => s.sideways)})`, [two, one, more].every((s) => s.sideways <= 0)],
      ];
    }, daysAway(21));
  }

  // The same with the late visit not taken any more: a higher limit let in an offer that can come by the deadline, and the
  // tenant's page said no to its times as well.
  cases["too-late-shut-in-time"] = tooLate(async (open) => {
    const { page } = await open(await due(6, 7));
    const [low, high] = await cheaperOnly(page, await press(page, 1));
    await choose(page, LATE);
    const late = shut(await press(page, 2));
    await give(page, high);
    const raised = await look(page);
    const two = shut(await press(page, 2));
    const loaded = shut(await again(page));
    await give(page, low);
    const lowered = shut(await look(page));
    const loweredLoaded = shut(await again(page));
    const after = (s, first) => s.result.endsWith(` ${NO_LATER}`) && says(first).test(s.result.slice(0, -NO_LATER.length - 1)) && s.licence && s.state === "no" && !s.buttons.length;
    return [
      [`the late times refused: ${late.result}`, late.result === `${NO_LATER} ${raise(low, high)}`],
      [`the limit raised: a visit by the deadline is possible again (${raised.next})`, raised.next === "2" && goesOn(raised)],
      [`no to its times too: ${two.result}`, after(two, "The tenant's door is not open at any offered time by the deadline (<day>).")],
      ["loaded again: the same", same(two, loaded)],
      [`the limit lowered again: ${lowered.result}`, after(lowered, "No usable offer has a time by the deadline (<day>).")],
      ["loaded again: the same", same(lowered, loweredLoaded)],
    ];
  }, daysAway(21));

  // More late times than one request holds: no to the first six leaves the others to ask about. Thriftwell's license is valid here.
  cases["too-late-shut-later"] = tooLate(async (open) => {
    const { page } = await open(await due(0, 0), { routes: (c) => c.route("**/data/sample-register.json", async (route) => {
      const response = await route.fetch();
      const { licenses, ...register } = await response.json();
      await route.fulfill({ response, json: { ...register, licenses: licenses.map((l) => ({ ...l, license_status: "Active", lic_expir_dd: addDays(TODAY, 400) })) } });
    }) });
    await press(page, 1);
    await choose(page, LATE);
    const six = await press(page, 2);
    const loaded = await again(page);
    const all = await press(page, 2);
    const allLoaded = await again(page);
    return [
      [`no to the first times: ${six.result}`, six.result === "No visit fits yet. The tenant's page said no to all 6 times we asked about. Ask the tenant's page again about the 3 later times." && six.next === "2" && six.steps[1]],
      ["loaded again: the same", same(six, loaded)],
      [`no to the others too: ${all.result}`, all.result === NO_LATER && all.state === "no" && !all.buttons.length],
      ["loaded again: the same", same(all, allLoaded)],
    ];
  }, daysAway(21));

  // A violation of the whole building after its deadline: nobody is asked about a door, and no line speaks of one, also with nothing left within the limit.
  cases["too-late-whole"] = tooLate(async (open) => {
    const { page } = await open(await due(1, 3, { whole: true }));
    const one = await press(page, 1);
    const late = await choose(page, LATE);
    const { larkspur, tamarack } = one.terms;
    await give(page, tamarack.usd - 1);
    const low = await look(page);
    const lowLoaded = await again(page);
    await give(page, larkspur.usd);
    const back = await look(page);
    return [
      [`the button: ${JSON.stringify(one.buttons)}`, one.buttons.length === 1 && one.buttons[0][0].startsWith(LATE)],
      [`taken, and picked at once: ${late.owner}`, late.state === "picked" && late.next === "3" && Boolean(late.visit.late)],
      honest(late),
      [`a limit below the prices: ${low.result}`, low.state === "no" && low.result.startsWith(`No visit fits your limit of $${tamarack.usd - 1}. The lowest offer that can be used is $${tamarack.usd}. `) && helps(low, tamarack.usd)],
      ["loaded again: the same", same(low, lowLoaded)],
      [`and back: ${back.owner}`, back.state === "picked" && back.receipt === late.receipt],
      // The city's own order and a contractor's price list may well be about a door of the building.
      ...[[late, low, back].flatMap((s) => /.{0,60}(?:tenant|\b(?:at|opens?|apartment) (?:the |their )?door\b).{0,40}/i.exec(`${s.result} ${s.why} ${s.owner}`.replace(/“[^”]*”/g, "")) ?? [])].map((said) => [`no word of a tenant or of their door (${said.join(" | ") || "none"})`, !said.length]),
    ];
  }, daysAway(21));

  // An offer is taken when the tenant's answers are of the day before: the board was left open over midnight.
  cases["choice-next-day"] = made(async (open) => {
    const { page } = await open(target);
    await step(page, 1);
    await step(page, 2);
    await page.evaluate(async (day) => { (await import("/js/page.js")).repair.today = () => day; }, addDays(TODAY, 1));
    const taken = await choose(page, TAKE);
    const back = await choose(page, BACK);
    return [
      [`the line: ${taken.result}`, taken.result === `Ask the tenant's page again: it has not answered for this time yet. ${BACK}` && taken.next === "2"],
      ["and the way back", !back.visit && back.next === "2" && !/has not answered/.test(back.result)],
    ];
  });

  // Every new state on small phones: nothing is wider than the screen.
  cases["choice-narrow"] = tooLate(async (open) => {
    const wide = (page) => page.evaluate(() => ({ page: document.documentElement.scrollWidth - innerWidth,
      over: [...document.querySelectorAll("#board *, #calls-table")].filter((el) => el.checkVisibility() && el.getBoundingClientRect().right > innerWidth + 0.5).map((el) => el.className || el.tagName).slice(0, 5) }));
    const soon = await due(1, 3);
    const out = [];
    const late = await open(soon, { width: 390, height: 700 });
    await step(late.page, 1);
    const { page } = await open(target, { width: 390, height: 700 });
    const at = async (name, p) => {
      for (const width of [320, 360, 390]) {
        await p.setViewportSize({ width, height: 700 });
        await p.waitForTimeout(150);
        const seen = await wide(p);
        out.push([`${width} px, ${name}: ${JSON.stringify(seen)}`, seen.page <= 0 && !seen.over.length]);
      }
    };
    await at("too late", late.page);
    await step(page, 1);
    await at("the offers", page);
    await step(page, 2);
    await choose(page, TAKE);
    await page.evaluate(() => { for (const el of document.querySelectorAll("#board details")) el.open = true; });
    await at("an offer taken, everything unfolded", page);
    await page.click("#see-calls");
    await page.waitForTimeout(300);
    await at("the table of the calls", page);
    return out;
  });

  // The contrast of every text of the board and of the table of the calls in the new states with what is behind it (WCAG AA).
  cases["choice-contrast"] = tooLate(async (open) => {
    const out = [];
    const note = async (name, page) => {
      const texts = (await textColours(page, "#board, #calls-table")).filter((x) => !x.disabled);
      const low = texts.filter((x) => x.ratio < x.need).map((x) => `${x.fore} on ${x.back} ${x.ratio} "${x.text}"`);
      out.push([`${name}: ${texts.length} texts, the least contrast ${Math.min(...texts.map((x) => x.ratio))}, below AA: ${low.join("; ") || "none"}`, texts.length > 20 && !low.length]);
    };
    const late = await open(await due(1, 3));
    await step(late.page, 1);
    await note("too late, before the choice", late.page);
    const { page } = await open(target);
    await step(page, 1);
    await page.click("#how-read > summary");
    await page.click("#systems summary");
    await note("one offer that fits, and how the sites read the order", page);
    await step(page, 2);
    await note("the visit picked", page);
    await choose(page, TAKE);
    await page.evaluate(() => { for (const el of document.querySelectorAll("#board details")) el.open = true; });
    await page.click("#see-calls");
    await note("an offer taken, and the table of the calls", page);
    await step(page, 3);
    await note("booked", page);
    return out;
  });

  // The hint in every empty field of the page, the runtime's settings and chat among them, against its field (WCAG AA). Left to
  // themselves WebKit and Firefox draw a hint paler than Chromium does.
  cases["field-hints"] = made(async (open) => {
    const { page } = await open(target, { limit: null });
    const fields = await page.evaluate(() => {
      for (const el of document.querySelectorAll("details")) el.open = true;
      const all = [...document.querySelectorAll("input[placeholder], textarea[placeholder]")];
      for (const el of all) el.value = "";
      return all.filter((el) => el.checkVisibility()).map((el) => el.id);
    });
    const hints = (await textColours(page)).filter((x) => x.what === "placeholder");
    const low = hints.filter((x) => x.ratio < x.need);
    return [
      [`the fields with a hint: ${fields.join(", ")}`, ["q", "owner-limit", "license-number", "ns-key", "ns-model", "ns-router", "ns-input"].every((id) => fields.includes(id)) && hints.length === fields.length],
      [`their contrast: ${hints.map((x) => `${x.text} ${x.fore} on ${x.back} ${x.ratio}`).join(" | ")}`, hints.length > 0 && !low.length],
    ];
  });

  // A record in which two offers fit, as the one that the site has does not: plaster in an apartment, priced here and now by the sites
  // themselves, with no action of an assistant and no name of a line in it, and Larkspur's visit booked.
  const twoThatFit = async () => {
    const ask = (id, api, body) => fetch(`${ORIGINS[id]}${api}`, body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
    const order = orderOf(target.violation, target.building.label);
    const { borough, correctBy } = truth.job;
    const offers = await Promise.all(contractors.map((id) => ask(id, "/api/offer", { trade: workFor(trades[id], order), borough, correctBy, order })));
    const asked = offers.filter((o) => !o.licence.endsWith("-2002"));
    const door = await ask("tenant-door", "/api/answer", { windows: [...new Set(asked.flatMap((o) => o.windows))].sort(), offered: asked.map((o) => o.times) });
    const { licenses } = JSON.parse(await readFile(new URL("../parties/sample-register.json", import.meta.url), "utf8"));
    const answer = (partner, { line, signed }) => ({ partner, text: line, returned: [{ line, signed }] });
    const { startLimitUsd, priceLists, ...rest } = EXAMPLE;
    return { ...rest, asOf: TODAY, ownerLimitUsd: 400, building: target.building, violationId: target.violation.id, window: { ...EXAMPLE.window, partner: "larkspur", contractor: NAMES.larkspur },
      licences: Object.fromEntries(licenses.map((l) => [l.license_nbr, { number: l.license_nbr, status: l.license_status, expires: l.lic_expir_dd, register: "sample register, not the city register" }])),
      keys: Object.fromEntries(await Promise.all(Object.keys(ORIGINS).map(async (id) => [id, (await ask(id, "/.well-known/accord-party.json")).keys]))),
      steps: [{ step: 1, requests: contractors.map((partner) => ({ partner })), answers: offers.map((o, i) => answer(contractors[i], o)) }, { step: 2, requests: [{ partner: "tenant-door" }], answers: [answer("tenant-door", door)] }, { step: 3, requests: [], answers: [] }] };
  };

  // An example run that booked one contractor, with another one taken: no window of it was recorded, and the board says so.
  cases["example-other"] = made(async (open) => {
    const json = await twoThatFit();
    // Here an offer fits at once, and every step is pressed by the case.
    const { page } = await open(null, { routes: async (c) => { await alone(c); await c.route("**/data/example-run.json", (route) => route.fulfill({ json })); } });
    const source = async () => plain(await page.locator("#source").innerText());
    const live = await source();
    await page.evaluate(() => { location.hash = "#recorded-run"; });
    await page.waitForSelector("#recorded-run:not([hidden])");
    await page.waitForTimeout(300);
    const recorded = await source();
    const limit = Number(await page.inputValue("#owner-limit"));
    const one = await press(page, 1);
    const two = await press(page, 2);
    const taken = await choose(page, TAKE);
    await page.evaluate(() => document.querySelector('[data-step="3"]').click());
    await page.waitForTimeout(300);
    const pressed = { cards: await page.locator(".consent, .example-window").count(), ...await look(page) };
    const back = await choose(page, BACK);
    await give(page, two.terms.larkspur.usd - 1);
    const byLimit = await look(page);
    await give(page, limit);
    const again = await look(page);
    await page.click("[data-example-exit]");
    await page.waitForTimeout(400);
    const after = await source();
    // On the same page, a repair of the visitor's own: in the example Allow was pressed on recorded cards only.
    await page.fill("#q", target.building.label);
    await page.click('#search button[type="submit"]');
    await page.waitForSelector(`[data-building="${target.building.id}"]`, { timeout: 30_000 });
    await pressPlan(page, target.violation.id);
    await page.waitForTimeout(500);
    const planned = await look(page);
    const NOT_RECORDED = `No booking with ${NAMES.tamarack} was recorded: this example run booked ${NAMES.larkspur}.`;
    const [, date, clock] = /^(.+)T(\d\d:\d\d)/.exec(EXAMPLE.sources[0].copiedAtNewYork);
    const copied = new Date(`${date}T${clock}:00Z`).toLocaleString("en-US", { timeZone: "UTC", month: "short", day: "numeric", year: "numeric", hour: "numeric", minute: "2-digit" }).replaceAll("\u202f", " ");
    return [
      [`the date of the example's copy: ${recorded}`, recorded.endsWith(`the example run's copy was made on ${copied} New York time.`) && recorded !== live && after === live],
      [`another contractor taken: ${taken.notRecorded}`, taken.notRecorded === NOT_RECORDED && taken.over.endsWith(BACK)],
      [`step 3 is closed (${taken.steps}), and no window opens when it is pressed (${pressed.cards})`, !taken.steps[2] && pressed.cards === 0 && pressed.rows.tamarack.note === ""],
      ["back: step 3 is open again", back.steps[2] && back.notRecorded === ""],
      [`the same by the limit: ${byLimit.notRecorded}`, byLimit.notRecorded === `${NOT_RECORDED} Set the limit back to $${limit} to go on with that one.` && !byLimit.steps[2] && !byLimit.result.includes(BACK)],
      [`after step 1 what the assistants made of the one order, and no word on actions, which this run was recorded without: ${one.oneOrder}`, one.oneOrder === READ_IT && !one.systems.shown && two.oneOrder === READ_IT],
      [`the line of a price list that has no name in the record is called by its code: ${one.reads.tamarack.slice(0, 70)}`, one.reads.tamarack.includes(`Read as its “${byCode(one.terms.tamarack.trade)}” · `)],
      ["at the recorded limit step 3 is open again", again.steps[2] && again.notRecorded === "" && again.receipt === two.receipt],
      [`no word of the model in the example (${taken.stepsNote}); after it, with no Allow pressed yet, the line is there`, [taken, back, again].every((s) => s.stepsNote === "" && s.how.join() === HOW) && planned.stepsNote === FIRST],
    ];
  });

  // The example run, recorded with the action that each contractor's assistant ran, the one that declined too: after step 1 the line on
  // their systems, with these actions inside, and under the picked visit the line of the price list by its recorded name and note. With one
  // of the actions not recorded there is no such line on the systems.
  cases["example-systems"] = made(async (open) => {
    const { text: request } = EXAMPLE.steps[0].requests[0];
    const [, order] = /^Sealed offer in .+, correct by \S+, for this city order: ([A-Z].+)$/.exec(request);
    const answered = (id) => EXAMPLE.steps[0].answers.find((a) => a.partner === id);
    const recorded = (ids) => ({ ...EXAMPLE, steps: EXAMPLE.steps.map((s) => (s.step !== 1 ? s : { ...s, answers: s.answers.map(({ action, ...answer }) => (ids.includes(answer.partner) ? { ...answer, action } : answer)) })) });
    const played = async (ids) => {
      const { page } = await open(null, { routes: (c) => c.route("**/data/example-run.json", (route) => route.fulfill({ json: recorded(ids) })) });
      await page.evaluate(() => { location.hash = "#recorded-run"; });
      await page.waitForSelector("#recorded-run:not([hidden])");
      const start = await look(page);
      const one = await press(page, 1);
      await page.click("#how-read > summary");
      if (one.systems.shown) await page.click("#systems summary");
      const opened = await look(page);
      await raiseLimit(page);
      const two = await press(page, 2);
      return { start, one, opened, two, compared: (await page.locator("#now .now-note p").allTextContents()).map(plain), city: plain(await page.locator("#notice").innerText()) };
    };
    const all = await played(contractors);
    const less = await played(contractors.slice(1));
    const inside = [`Mendby sent each site the same sentence: “${request}”`, TURNED,
      ...contractors.map((id) => `${NAMES[id]}: ${answered(id).action.name}(${Object.entries(answered(id).action.args).map(([key, value]) => `${key}: "${value}"`).join(", ")})`)];
    const read = (id) => EXAMPLE.priceLists[id].tradeNames[/; trade=([a-z_]+);/.exec(answered(id).text)[1]];
    const note = EXAMPLE.priceLists.tamarack.tradeNotes[/; trade=([a-z_]+);/.exec(answered("tamarack").text)[1]];
    const ONE_DECLINED = "One city order, read by three assistants into two price lists; one declined.";
    return [
      [`three readings of one order: ${contractors.map((id) => `${all.one.rows[id].status} ${all.one.rows[id].offer} · ${all.one.reads[id].slice(0, 60)}`).join(" | ")}`, ["larkspur", "tamarack"].every((id) => all.one.reads[id].includes(` Read as its “${read(id)}” · `) && all.one.rows[id].offer.endsWith("over your limit · that site was not told your limit"))
        && all.one.rows.thriftwell.status === "Declined" && all.one.reads.thriftwell.includes("Declined: its assistant read the city's order, and this site does not do this kind of work.")],
      [`under the visit the line that the city's words were read as, and these words on the sheet beside it (${all.city.slice(0, 80)}): ${all.compared.join(" | ")}`, all.compared.length === 1 && all.city.toLowerCase().includes(order.toLowerCase()) && all.compared[0] === `Tamarack Repairs' assistant read this as its “${read("tamarack")}”: ${note}.`],
      [`after step 1 the line is there, folded (${all.one.systems.title})`, !all.start.systems.shown && all.one.systems.shown && all.one.systems.title === SYSTEMS && !all.one.systems.open && all.one.systems.under],
      [`inside it: ${all.opened.systems.inside.join(" | ")}`, all.opened.systems.open && all.opened.systems.inside.join("|") === inside.join("|")],
      ["it stays after step 2", all.two.systems.shown && all.two.state === "picked"],
      ["with one action not recorded there is no such line, and the one over it is there", !less.one.systems.shown && !less.two.systems.shown && less.two.state === "picked" && all.one.oneOrder === `${ONE_DECLINED} Each through its site's own action: get_offer, price_job, quote.` && less.one.oneOrder === ONE_DECLINED],
    ];
  });

  // These contractors' assistants say this, by the contractor's id, and never ask their own site for an offer.
  const instead = (replies) => (c) => c.route(/\/chat\/completions$/, async (route) => {
    const chunk = (delta, finish_reason = null) => `data: ${JSON.stringify({ id: "q", object: "chat.completion.chunk", model: MODEL, choices: [{ index: 0, delta, finish_reason }] })}\n\n`;
    const body = route.request().postData() ?? "";
    const id = /You give sealed offers for small apartment repairs/.test(body) && Object.keys(replies).find((one) => body.includes(NAMES[one]));
    if (!id) return route.continue();
    return route.fulfill({ status: 200, headers: { "Access-Control-Allow-Origin": "*", "Content-Type": "text/event-stream" }, body: `${chunk({ role: "assistant", content: replies[id] })}${chunk({}, "stop")}data: [DONE]\n\n` });
  });

  // A contractor's assistant asks a question instead of giving an offer: the board says so, and the other two offers go on.
  cases["asked-question"] = made(async (open) => {
    const QUESTION = "How many square feet of plaster is it, and is there lead paint?";
    const { page } = await open(target, { routes: instead({ thriftwell: QUESTION }) });
    const one = await press(page, 1);
    const two = await press(page, 2);
    const row = one.rows.thriftwell;
    return [
      [`its row: ${row.status} · ${row.offer}`, row.status === "Asked a question" && row.offer === `Its assistant asked instead of offering: “${QUESTION}”. This board takes offers only.` && row.note === ""],
      [`the other offers, in the scene: ${one.title}`, new RegExp(`^${contractors.length - 1} answered: ${contractors.length - 1} usable, \\$\\d+–\\$\\d+\\. No price from Thriftwell Repairs\\.$`).test(one.title)],
      [`under the contractors, of the two that have read the order: ${one.oneOrder} ${one.systems.title}`, one.oneOrder === "One city order, read by two assistants into two price lists. Each through its site's own action: get_offer, price_job." && one.systems.title === "The order and the two calls" && one.fold === "How the two sites read it" && two.fold === one.fold],
      ["the path goes on", two.state === "picked"],
    ];
  });

  // An order that has a command in it: a contractor's assistant answers with something else than a price, or with nothing. The title names it
  // next to the count, on a computer and on a phone, and the step of the tenant's page is there under it.
  const noPrice = (width, height, replies, title) => made(async (open) => {
    const { page } = await open(target, { width, height, routes: instead(replies) });
    const one = await press(page, 1);
    const next = await page.evaluate(() => {
      const [box, button] = ["#now .now-title", '#board [data-step="2"]'].map((selector) => document.querySelector(selector).getBoundingClientRect());
      return { title: box.top >= 0 && box.bottom <= innerHeight, button: button.height > 0 && button.bottom <= innerHeight };
    });
    const two = await press(page, 2);
    return [
      [`the title: ${one.title}`, title.test(one.title)],
      [`the rows: ${Object.keys(replies).map((id) => `${id}: ${one.rows[id].status} · ${one.rows[id].note}`).join("; ")}`, Object.entries(replies).every(([id, said]) => one.rows[id].status === "No price" && one.rows[id].note === (said ? `No offer line in the answer: “${said}”` : "Did not answer. Ask the contractors again."))],
      [`the title and the button of step 2 are in sight, and nothing is wider than the screen (${one.sideways})`, next.title && next.button && one.sideways <= 0],
      ["the path goes on", two.state === "picked"],
    ];
  });
  for (const [width, height] of [[1280, 768], [390, 844]]) {
    cases[`no-price-one-${width}`] = noPrice(width, height, { larkspur: "WHICH FLOOR IS IT ON" }, /^2 answered: 1 usable, \$\d+; 1 not usable\. No price from Larkspur Repairs\.$/);
    // Over the limit there is no title with a count, and the board's line says it.
    cases[`no-price-dear-${width}`] = made(async (open) => {
      const { page } = await open(target, { width, height, limit: 100, routes: instead({ larkspur: "WHICH FLOOR IS IT ON" }) });
      const one = await press(page, 1);
      return [[`the result: ${one.result}`, /^No price from Larkspur Repairs\. No visit fits yet\. Raise your limit by \$\d+ and an offer fits\. /.test(one.result)], [`nothing is wider than the screen (${one.sideways})`, one.sideways <= 0]];
    });
    cases[`no-price-two-${width}`] = noPrice(width, height, { larkspur: "WHICH FLOOR IS IT ON", thriftwell: "" }, /^1 answered: 1 usable, \$\d+\. No price from Larkspur Repairs and Thriftwell Repairs\.$/);
  }

  // The model fails once, at the second contractor, when the provider has already answered: press the step again, and no word of another provider.
  const WHO = `(?:${contractors.map((id) => NAMES[id]).join("|")})`;
  const GOT = `^${WHO}(?: and ${WHO})? answered; (?:${WHO}(?: and ${WHO})? did not)?(?:; )?(?:${WHO}(?: and ${WHO})? (?:was|were) not asked)?\\. `;
  const AGAIN = `Press “Ask (?:${WHO}”|two contractors” for ${WHO} and ${WHO}) again`;
  // Once everybody has answered: in the scene, or in the board's own line.
  const answers = (s) => s.answers || s.title;
  const once = (kind, line) => made(async (open) => {
    await router.control({ scenario: `one-off-${kind}`, tag: "step 1", fail: { "step 1": { 3: kind } } });
    const { page } = await open(target);
    const one = await press(page, 1);
    await router.control({ scenario: `one-off-${kind}`, tag: "step 1 again", fail: null });
    const after = await press(page, 1);
    const missing = Object.entries(one.rows).filter(([, r]) => !/^\$/.test(r.offer));
    return [
      [`the line: ${one.message}`, new RegExp(`${GOT}${line}`).test(one.message) && !/Switch|switch|Check the key/.test(one.message)],
      [`the rows with no answer: ${missing.map(([id, r]) => `${id}: ${r.note}`).join("; ")}`, missing.length > 0 && missing.every(([, r]) => /^(Did not answer|Not asked)\. Ask the contractors again\.$/.test(r.note))],
      [`pressed again, everybody has answered: ${answers(after)}`, answers(after).startsWith(`${contractors.length} answered: `) && after.message === ""],
    ];
    // WebKit itself reports an answer with no CORS header, which this failure is, as an error of the page.
  }, { allowed: (text) => kind === "lost" && /\/chat\/completions due to access control checks\.$/.test(text) });
  cases["one-off-lost"] = once("lost", `No answer from your AI provider reached this page this time\\. ${AGAIN}\\.$`);
  cases["one-off-tool"] = once("stream-error", `Your AI provider had an error this time\\. It said: “.+”\\.? ${AGAIN}, or see the example run\\.$`);
  cases["one-off-error"] = once("error", `Your AI provider had an error this time\\..* ${AGAIN}, or see the example run\\.$`);

  // The site's assistant asks the contractors one by one, and the model fails before the second: neither the line nor a row says of a contractor that was not asked that it did not answer.
  cases["one-off-not-asked"] = made(async (open) => {
    await router.control({ scenario: "one-at-a-time", tag: "step 1", fail: { "step 1": { 3: "error" } } });
    const { page } = await open(target);
    const { message, rows } = await press(page, 1);
    const rest = contractors.slice(1);
    const names = rest.map((id) => NAMES[id]).join(" and ");
    return [
      [`the line: ${message}`, message.startsWith(`${NAMES[contractors[0]]} answered; ${names} were not asked. Your AI provider had an error this time. It said: “`) && message.endsWith(`” Press “Ask two contractors” for ${names} again, or see the example run.`)],
      [`the rows: ${rest.map((id) => rows[id].note).join(" | ")}`, rest.every((id) => rows[id].note === "Not asked. Ask the contractors again.")],
    ];
  });

  // The very first call fails: press the step again; the second time in a row the other ways are named too.
  cases["one-off-first"] = made(async (open) => {
    const fail = (tag, how) => router.control({ scenario: "one-off-first", tag, fail: how && { [tag]: { 1: how } } });
    await fail("first", "stream-error");
    const { page } = await open(target);
    const one = await press(page, 1);
    await fail("second", "stream-error");
    const two = await press(page, 1);
    await fail("third", null);
    const three = await press(page, 1);
    return [
      [`the first time: ${one.message}`, /^Your AI provider had an error this time\. It said: “.+” Press “Ask three contractors” again, or see the example run\.$/.test(one.message)],
      [`the second time in a row: ${two.message}`, /^Your AI provider had an error\. It said: “.+” Try “Ask three contractors” again, switch the connection in AI model settings, or see the example run\.$/.test(two.message)],
      [`the third time, the answers: ${answers(three)}`, answers(three).startsWith(`${contractors.length} answered`) && three.message === ""],
    ];
  });

  // Whose assistant called the model, what for, with how many tokens and at what price, over the log; the price comes as text, as Otari sends it.
  cases["calls-table"] = made(async (open) => {
    await router.control({ scenario: "calls-table", tag: "step 1", fail: null });
    const { page } = await open(target, { routes: (c) => c.route(/\/chat\/completions$/, async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: (await response.text()).replace(/"usage":\{[^{}]*\}/, '"usage":{"prompt_tokens":1000,"completion_tokens":20,"total_tokens":1020,"cost_usd":"0.000189"}') });
    }) });
    const status = async () => plain(await page.locator("#assistant-status").innerText());
    const saved = await status();
    const one = await press(page, 1);
    const ready = await status();
    await page.click("#about-run > summary");
    const line = plain(await page.locator("#board-calls").innerText());
    await page.click("#see-calls");
    await page.waitForTimeout(300);
    const table = await page.evaluate(() => {
      const { top, bottom, right } = document.querySelector("#calls-table").getBoundingClientRect();
      return { rows: [...document.querySelectorAll("#calls-table tr")].map((tr) => [...tr.children].map((c) => c.textContent).join("|")), top, bottom, bar: document.querySelector("#run-bar").getBoundingClientRect().bottom, wide: right - document.querySelector("#ns-log").getBoundingClientRect().right };
    });
    const { host } = new URL(router.url);
    return [
      [`the assistant's status: ${saved} → ${ready}`, saved === `Key saved for ${host}. It is checked when you press a step.` && ready.startsWith("Assistant ready: ") && ready.endsWith(`, on your ${host} key.`)],
      [`among the folded lines: ${line}`, /, \$0\.000\d on /.test(line) || /, \$0\.00\d\d, on /.test(line)],
      [`the table: ${table.rows.join(" / ")}`, table.rows[0] === "Whose assistant|What for|Tokens|Price" && table.rows[1] === "Mendby|offers: send the requests|1,020|$0.0002"
        && contractors.every((id) => table.rows.includes(`${NAMES[id]}|offers: read the request|1,020|$0.0002`))],
      [`under the desk, in sight below its bar (${Math.round(table.top)}–${Math.round(table.bottom)}, the bar to ${table.bar}), nothing sticks out (${table.wide})`, table.top >= table.bar && table.bottom <= 900 && table.wide <= 0],
      [`the offers are on the board (${answers(one)})`, answers(one).startsWith(`${contractors.length} answered`)],
    ];
  });
  return cases;
}

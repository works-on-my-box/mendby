// The cases of what the owner allows, limits and books: Allow all 3 on a card of step 1 (allow-all-3), a limit under every price or under
// the only offer whose times the tenant has not refused (limit-times, limit-overdue), a finger that goes from the limit's field straight to step 3
// (limit-tap), a booked visit that nothing takes off the board (booked-stays), the times of the offers (offer-times), the length of the
// board in the example run (example-words) and the chat's answer in sight (chat-in-sight). On the sites' own signatures and the scripted model.
import { byHand, idle, plain, raiseLimit } from "./by-hand.mjs";
import { inCopy } from "./in-copy.mjs";
import { pressPlan } from "./press-plan.mjs";

const NAMES = { larkspur: "Larkspur Repairs", tamarack: "Tamarack Repairs" };
const CARD = "#board .consent";
const STAYS = "This visit is booked, so the limit and the choice stay as they are.";
const EVERY_DAY = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const daily = (...hours) => Object.fromEntries(EVERY_DAY.map((day) => [day, hours]));

const look = async (page) => {
  const seen = await page.evaluate(async () => {
    const { repair } = await import("/js/page.js");
    const text = (selector) => document.querySelector(selector)?.innerText ?? "";
    const board = document.querySelector("#board");
    const count = (el) => (el?.checkVisibility() ? el.innerText.match(/\S+/g) ?? [] : []).length;
    const limit = document.querySelector("#owner-limit");
    // The owner's yes is there for a screen reader only: the innerText of WebKit has no words of it.
    return { owner: document.querySelector("#owner-status").textContent, result: window.boardSays(), message: text("#board-message"), way: document.querySelector(".on-the-way")?.textContent, report: document.querySelector(".report")?.textContent, reportLink: document.querySelector(".report a")?.href ?? "",
      buttons: [...document.querySelectorAll("#board .choice")].map((x) => x.textContent), limit: limit.value, locked: limit.readOnly, why: text("#owner-limit-why"), next: board.dataset.next, booked: board.dataset.booked ?? "", receipt: board.dataset.receipt ?? "",
      steps: [...board.querySelectorAll("[data-step]")].map((x) => !x.disabled), focus: document.activeElement.dataset?.step ?? document.activeElement.id, words: ["#dock", "#journal", "#notice", "#book-gets"].reduce((n, beside) => n - count(board.querySelector(beside)), count(board)),
      rows: Object.fromEntries([...board.querySelectorAll("[data-party]")].map((el) => [el.dataset.party, el.innerText])), certifyBy: repair.violation?.certifyBy ?? null, answers: Object.values(repair.answers ?? {}), sideways: document.documentElement.scrollWidth - innerWidth };
  });
  for (const key of ["owner", "result", "message", "way", "report", "why"]) seen[key] = plain(seen[key]);
  for (const id of Object.keys(seen.rows)) seen.rows[id] = plain(seen.rows[id]);
  return seen;
};
const cardWords = (page) => page.locator(CARD).first().evaluate((el) => ({ title: el.querySelector(".consent-title").textContent, gets: [...el.querySelectorAll(".consent-gets")].map((p) => p.textContent), buttons: [...el.querySelectorAll("button")].map((b) => b.textContent) }));

export function limitCases(h) {
  const { ORIGINS, BROWSER, EXAMPLE, copy, target, wholeBuilding, contractors, priced, changedSite, withSitesBack } = h;
  const { made, reload, step } = byHand(h);
  const phone = { width: 390, height: 844, device: { hasTouch: true, ...(BROWSER === "firefox" ? {} : { isMobile: true }) } };
  const press = async (page, n, options) => { await step(page, n, options); return look(page); };
  const choose = async (page, text) => {
    await page.locator("#board .choice", { hasText: text }).first().click();
    await page.waitForTimeout(400);
    return look(page);
  };
  const example = async (page) => {
    await page.evaluate(() => { location.hash = "#recorded-run"; });
    await page.waitForSelector("#recorded-run:not([hidden])");
  };
  // Every request of the page to a partner's site, with its body, read as a person would.
  const sentTo = (context) => {
    const sent = [];
    context.on("request", (q) => { if (Object.values(ORIGINS).some((origin) => q.url().startsWith(`${origin}/`))) sent.push(decodeURIComponent(`${q.url()} ${q.postData() ?? ""}`.replace(/%(?![0-9a-f]{2})/gi, "%25"))); });
    return sent;
  };
  const cases = {};

  // Allow all 3 answers for the three contractors, for step 1 and for this plan: step 2 has its card, and step 3 too when the assistant has
  // changed the request that its button is the yes to. Nothing with the address goes to a site while that card stands or after a Decline on
  // it, and the next plan asks again.
  cases["allow-all-3"] = made(async (open) => {
    const { context, page } = await open(target);
    const sent = sentTo(context);
    const cards = { 1: [], 2: [], 3: [], 4: [], 5: [] };
    const note = (n) => async (seen) => { if (seen.kind === "card") cards[n].push({ ...await cardWords(page), party: seen.party, sent: sent.length }); };
    const one = await press(page, 1, { answer: "all", onCard: note(1) });
    await press(page, 2, { onCard: note(2) });
    const before = sent.length;
    const windows = context.pages().length;
    await h.router.control({ scenario: "changed-word", tag: null });
    const declined = await press(page, 3, { answer: "decline", onCard: note(3) });
    await h.router.control({ scenario: "allow-all-3", tag: null });
    const opened = context.pages().length - windows;
    const street = target.building.label.split(",")[0];
    const told = sent.filter((q) => q.includes(street) || q.includes(target.violation.id));
    const booked = await press(page, 3);
    await page.fill("#q", wholeBuilding.building.label);
    await page.click('#search button[type="submit"]');
    await page.waitForSelector(`[data-building="${wholeBuilding.building.id}"]`, { state: "attached" });
    await pressPlan(page, wholeBuilding.violation.id);
    await page.fill("#owner-limit", "400");
    await page.dispatchEvent("#owner-limit", "change");
    await page.waitForTimeout(300);
    // The next repair on the same page: its own count of the model's calls, and a no to one contractor, which the others are not asked about.
    const calls = () => page.locator("#about-run > summary").textContent().then((text) => plain(text).split(", ").at(-1));
    const counts = [await calls()];
    const other = await press(page, 1, { onCard: note(4), answer: ({ party }) => (party === contractors[0] ? "decline" : "allow") });
    counts.push(await calls());
    const statuses = await page.locator("#contractor-cards .party-status").allTextContents();
    await press(page, 1, { onCard: note(5) });
    const [first, second, third] = [cards[1][0], cards[2][0], cards[3][0]];
    // Of the requests until the card of step 3, those that ask a site for something: the press has opened the contractor's window, an empty page of that site.
    const asks = (until) => sent.slice(before, until).filter((q) => /\/api\//.test(q)).length;
    return [
      [`one card for all three (${cards[1].map((c) => c.party)}): ${first.buttons.join(", ")}`, cards[1].length === 1 && first.buttons.join() === "Allow all 3,One by one,Decline" && contractors.every((id) => /\$\d+/.test(one.rows[id]))],
      [`what it says: ${first.gets.join(" | ")}`, first.gets.length === 2 && /^Gets: the city's order without your address or apartment, the borough \(.+\), the deadline \(.+\)\.$/.test(first.gets[0]) && first.gets[1] === "Not sent: your address, your limit, your name. City orders are public, so the building can be found by this one."],
      [`step 2 asks all the same: ${second?.gets.join(" | ")}`, cards[2].length === 1 && second.buttons.join() === "Allow,Decline" && /^Gets: \d+ visit times? and the contractors' signed lists of (them|it)\.$/.test(second.gets[0]) && second.gets[1] === "Not sent: the address, the apartment, the prices."],
      [`and so does step 3 when its request was changed, with the address named: ${third?.gets.join(" | ")}`, cards[3].length === 1 && third.buttons.join() === "Allow,Decline"
        && third.gets.join("|") === `Gets: your address, apartment ${target.violation.apartment.trim()}, the city's number and text of the violation, the visit time, the tenant's signed answers.|Not sent: your limit, the other offers.|You confirm the visit in its own window.`],
      [`while that card stands and after Decline no site was asked for anything (${asks(third?.sent)}), no request has the address in it (${told.length}), no window is left (${opened})`, asks(third?.sent) === 0 && !told.length && !opened && !declined.booked],
      [`pressed again, with the request as it stood under the button, it is booked with no card (${booked.booked})`, /^LKB-/.test(booked.booked)],
      [`the next repair has cards again (${cards[4].map((c) => `${c.party}: ${c.buttons.join(", ")}`).join("; ")}): One by one brings a card for each, and a no to the first is no answer for the others`, cards[4].map((c) => c.party).join() === contractors.join()
        && cards[4].every((c) => c.buttons.join() === "Allow,Decline")],
      [`whose no it was: ${statuses.join(", ")}; ${other.rows[contractors[1]]}`, statuses[0] === "You declined" && statuses[1] === "Picked"],
      [`step 1 pressed again asks the first one alone (${cards[5].map((c) => `${c.party}: ${c.buttons.join(", ")}`)})`, cards[5].length === 1 && cards[5][0].party === contractors[0] && cards[5][0].buttons.join() === "Allow,Decline"],
      [`the calls of the repair before are not in its count: ${counts.join(", then ")}`, counts[0] === "your AI provider" && counts[1] === "4 model calls"],
    ];
  });

  // Tamarack, the cheaper of the two contractors with a valid license, comes at times when nobody is at the tenant's door; Larkspur
  // comes sooner, when somebody is.
  const otherTimes = async () => {
    for (const [id, calendar] of [["larkspur", { leadDays: 1, hours: daily("09:00", "13:00") }], ["tamarack", { leadDays: 3, hours: daily("10:00") }]]) {
      await changedSite(id, "parties-other-times", "private/terms.json", (text) => { const terms = JSON.parse(text); return JSON.stringify({ ...terms, calendar: { ...terms.calendar, closed: [], ...calendar } }); });
    }
    await changedSite("tenant-door", "parties-other-times", "private/door.json", (text) => JSON.stringify({ ...JSON.parse(text), hours: daily("09:00", "13:00"), away: [] }));
  };

  // The limit under every price; then under the only offer whose times the tenant has not refused: the board says what was asked and
  // what was not, with a button for the limit that helps.
  const times = made(async (open) => {
    await otherTimes();
    const { page } = await open(target, { limit: 100 });
    const none = await press(page, 1);
    const prices = await page.evaluate(async () => { const { repair } = await import("/js/page.js"); return Object.fromEntries([...repair.offers].map(([id, { usd }]) => [id, usd])); });
    const low = await choose(page, `Set limit to $${prices.tamarack}`);
    const refused = await press(page, 2);
    const high = await choose(page, `Set limit to $${prices.larkspur}`);
    const picked = await press(page, 2);
    await reload(page);
    const loaded = await look(page);
    return [
      [`under every price: ${none.result.slice(0, 80)} ${JSON.stringify(none.buttons)}`, none.result.startsWith(`No visit fits your limit of $100. The lowest offer that can be used is $${prices.tamarack}. `) && none.buttons.join() === `Set limit to $${prices.tamarack}`],
      [`the button gives that limit (${low.limit}), and step 2 is next with the focus on it (${low.focus})`, low.limit === String(prices.tamarack) && low.next === "2" && low.focus === "2"],
      [`no to the times within the limit: ${refused.result.slice(0, 240)}`, new RegExp(`The tenant's page said no to (the one time|all \\d times) by the deadline within your limit\\. ${NAMES.larkspur} has times by the deadline at \\$${prices.larkspur}, \\$${prices.larkspur - prices.tamarack} over your limit; the tenant has not been asked about them\\.`).test(refused.result)],
      ["not a word that the door is shut at every time, and the tenant's row says no to these times only", !/not open at any offered time|No visit was possible/.test(refused.result) && refused.rows["tenant-door"].includes("No to these times")],
      [`the first button: ${JSON.stringify(refused.buttons)}; its limit: ${high.limit}`, refused.buttons[0] === `Set limit to $${prices.larkspur}` && high.limit === String(prices.larkspur) && high.next === "2" && high.focus === "2"],
      [`a visit by the deadline: ${picked.result.slice(0, 80)}`, new RegExp(`^Visit picked: [^·]+ · \\$${prices.larkspur} ${NAMES.larkspur} · \\d+ days? before the deadline `).test(picked.result) && picked.owner.startsWith(`Yes: $${prices.larkspur} is within your limit of $${prices.larkspur}, and the visit is on `)],
      ["loaded again: the same", loaded.limit === picked.limit && loaded.result === picked.result],
    ];
  });
  cases["limit-times"] = { ...times, custom: () => withSitesBack(times.custom) };

  // The same after the deadline, and after the city's last day for the owner's report: no word of times by the deadline, the button for
  // the limit all the same, and under the visit that the report comes too late.
  const overdue = made(async (open) => {
    await otherTimes();
    const today = copy.today();
    const is = (b) => (v) => v.plan.offered && v.work.type === "general_repair" && v.apartment?.trim() && !/PVT|HOUSE/i.test(v.apartment) && v.overdue && v.certifyBy && v.certifyBy <= today && priced(v, b);
    const building = await inCopy(copy, "overdue general repair in an apartment, past the last day to report it", (row) => ["1", "3", "4"].includes(copy.boroOf(row)), (b) => b.violations.some(is(b)));
    const { page } = await open({ building, violation: building.violations.find(is(building)) }, { limit: 100 });
    await step(page, 1);
    const prices = await page.evaluate(async () => { const { repair } = await import("/js/page.js"); return Object.fromEntries([...repair.offers].map(([id, { usd }]) => [id, usd])); });
    await choose(page, `Set limit to $${prices.tamarack}`);
    const refused = await press(page, 2);
    const high = await choose(page, "Set limit to $");
    const picked = await press(page, 2);
    return [
      [`no to the times within the limit: ${refused.result.slice(0, 200)}`, refused.result.includes(`Raise your limit by $${prices.larkspur - prices.tamarack} and an offer fits.`) && !/by the deadline/.test(refused.result)],
      [`the button: ${JSON.stringify(refused.buttons)}; its limit: ${high.limit}`, refused.buttons.join() === `Set limit to $${prices.larkspur}` && high.limit === String(prices.larkspur) && high.next === "2"],
      [`the sooner visit: ${picked.owner}`, picked.result.startsWith(`Visit picked: ${NAMES.larkspur}, `) && picked.owner === `Yes: $${prices.larkspur} is within your limit of $${prices.larkspur}, and this is the earliest visit.`],
      [`the report to the city: ${picked.report}`, /^The contractor's site signed that the work is finished on (Sun|Mon|Tue|Wed|Thu|Fri|Sat), [A-Z][a-z]{2} \d{1,2}, after the city's last day to report it \([A-Z][a-z]{2} \d{1,2}(, \d{4})?\)\.$/.test(picked.report)],
    ];
  });
  cases["limit-overdue"] = { ...overdue, custom: () => withSitesBack(overdue.custom) };

  // A finger that goes from the limit's field straight to step 3: the step waits for the new limit and asks, and does not say that no visit is picked.
  // The visit is the same with each of these limits, and so is the request that stood under the button: the press is the yes to it, and no card comes. On
  // the page the contractor's window is next; in the example, where nothing is sent, the booking. (A limit that changes the visit: book-changed.)
  const tap = (inExample) => made(async (open) => {
    const out = [];
    // Between the two prices no other offer fits, so the tenant's answers hold for each of these.
    for (const usd of inExample ? [3, 1, 2].map((more) => EXAMPLE.ownerLimitUsd + more) : [305, 302, 309]) {
      const { page } = await open(inExample ? null : target, { ...phone, limit: 300 });
      if (inExample) await example(page);
      await step(page, 1);
      if (inExample) await raiseLimit(page);
      await step(page, 2);
      const field = page.locator("#owner-limit");
      await field.scrollIntoViewIfNeeded();
      await field.tap();
      await field.fill("");
      await page.keyboard.type(String(usd));
      const third = page.locator('#board [data-step="3"]');
      let at;
      // Firefox brings the field that is typed in back into sight by itself.
      for (let i = 0; i < 20; i++) {
        await third.evaluate((el) => el.scrollIntoView({ block: "center" }));
        await page.waitForTimeout(50);
        at = await third.boundingBox();
        if (at.y > 0 && at.y + at.height < phone.height) break;
      }
      await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2);
      if (inExample) {
        await page.waitForFunction(() => document.querySelector("#board").dataset.booked, null, { timeout: 15_000 }).catch(() => {});
        const end = await look(page);
        out.push([`$${usd}, then step 3 at once: booked (${end.booked}) at $${end.limit} ${end.message}`, end.booked === EXAMPLE.window.reference && end.limit === String(usd) && end.message === ""]);
        continue;
      }
      const came = await page.locator("#board .window-card").waitFor({ timeout: 10_000 }).then(() => true, () => false);
      const [now, cards] = [await look(page), await page.locator(CARD).count()];
      out.push([`$${usd}, then step 3 at once: ${came ? "the card of the contractor's window" : "nothing"}, ${cards} to answer, at $${now.limit} ${now.message}`, came && !cards && now.limit === String(usd) && now.message === ""]);
    }
    return out;
  });
  cases["limit-tap"] = tap(false);
  cases["limit-tap-example"] = tap(true);

  // A booked visit: no limit and no choice takes it off, the list leads back to its board, also when its answers cannot be checked just
  // now, and nothing leads to a second booking of it. Under it: what the code went around, and until when the owner reports to the city.
  cases["booked-stays"] = made(async (open) => {
    const { context, page } = await open(target);
    await press(page, 1);
    const two = await press(page, 2);
    const booked = await press(page, 3);
    const holds = (s) => s.booked === booked.booked && s.receipt === booked.receipt && s.locked && !s.steps.some(Boolean) && !s.buttons.length;
    const other = async (label, id) => {
      await page.fill("#q", label);
      await page.click('#search button[type="submit"]');
      await page.waitForSelector(`[data-building="${id}"]`, { state: "attached" });
    };
    const row = page.locator(`[data-violation="${target.violation.id}"] .v-booked`);
    const openIt = async () => {
      if (await page.locator('body[data-plan="on"]').count()) await page.click("#plan-list");
      await row.locator("button").click();
    };
    await page.evaluate(() => { const field = document.querySelector("#owner-limit"); field.value = "900"; field.dispatchEvent(new Event("change", { bubbles: true })); });
    await page.waitForTimeout(400);
    const past = await look(page);
    await other(wholeBuilding.building.label, wholeBuilding.building.id);
    await pressPlan(page, wholeBuilding.violation.id);
    await page.waitForTimeout(400);
    const away = await look(page);
    await other(target.building.label, target.building.id);
    const line = plain(await row.textContent());
    await openIt();
    await page.waitForFunction(() => document.querySelector("#board").dataset.booked, null, { timeout: 20_000 });
    const back = await look(page);
    // No key file can be read: the visit stays booked, with nothing of it on the board and no step to press.
    await other(wholeBuilding.building.label, wholeBuilding.building.id);
    await pressPlan(page, wholeBuilding.violation.id);
    await context.route("**/.well-known/accord-party.json", (route) => route.abort());
    await page.reload();
    await page.waitForFunction(() => document.body.dataset.key && document.body.dataset.answered, null, { timeout: 30_000 });
    await other(target.building.label, target.building.id);
    await openIt();
    await page.waitForFunction(() => /could not be checked/.test(document.querySelector("#board-message").textContent), null, { timeout: 20_000 });
    const shut = await look(page);
    await context.unroute("**/.well-known/accord-party.json");
    const report = /^When all that the city ordered is done, the owner reports the correction to HPD\. The city's record gives [A-Z][a-z]{2} \d{1,2}(, \d{4})? as the last day for that\.$/;
    const no = two.answers.filter((a) => a === "no").length;
    return [
      [`what the code went around: ${two.way}`, new RegExp(`^Before this visit was picked: Thriftwell Repairs left out \\(license expired [A-Z][a-z]{2} \\d{1,2}(, \\d{4})?\\)${no ? `; the tenant's door shut at ${no} of ${two.answers.length} times` : ""}\\.$`).test(two.way) && booked.way === two.way],
      [`the report to the city, and once it is booked how to make it: ${two.report} ${booked.reportLink}`, Boolean(two.certifyBy) && report.test(two.report) && !two.reportLink && booked.report === `${two.report} How to certify (HPD)` && booked.reportLink === "https://www.nyc.gov/site/hpd/services-and-information/clear-violations.page"],
      [`booked (${booked.booked}): no other limit, no choice and no step: ${booked.why}`, holds(booked) && booked.why === STAYS],
      ["a limit put past the field changes nothing", holds(past)],
      ["another repair has a board of its own, with its limit open", !away.booked && !away.receipt && !away.locked && away.next === "1"],
      [`in the list: ${line}`, line === `Visit booked (sample) · ${booked.booked} · Open`],
      ["Open: the same board", holds(back) && back.result === booked.result && back.message === ""],
      [`its answers cannot be checked: ${shut.message}`, shut.message === `Visit booked · ${booked.booked}. Its answers could not be checked again just now: load the page again to see the board.` && !shut.receipt && !shut.result && shut.locked && !shut.steps.some(Boolean)],
    ];
  }, { allowed: (text) => /Load failed|NetworkError|Failed to fetch/.test(text) });

  // Nine times fit and the tenant's page is asked about six: the times of an offer leave its row only when all of them were asked about.
  cases["offer-times"] = made(async (open) => {
    const { page } = await open(target, { limit: 600, routes: (c) => c.route("**/data/sample-register.json", async (route) => {
      const response = await route.fetch();
      const { licenses, ...register } = await response.json();
      await route.fulfill({ response, json: { ...register, licenses: licenses.map((l) => ({ ...l, license_status: "Active", lic_expir_dd: h.addDays(h.copy.today(), 400) })) } });
    }) });
    await step(page, 1);
    await step(page, 2);
    const seen = await page.evaluate(async () => {
      const { repair } = await import("/js/page.js");
      return [...repair.offers].map(([id, { windows }]) => ({ id, asked: windows.every((w) => w in repair.answers), times: windows.length, chips: document.querySelectorAll(`#contractor-cards [data-party="${id}"] .chip`).length }));
    });
    return [
      [`asked about some of the times only: ${JSON.stringify(seen)}`, seen.length === 3 && seen.some((x) => !x.asked)],
      ["the times stand in the row of the offers that were not asked about in full, and in no other", seen.every((x) => x.chips === (x.asked ? 0 : x.times))],
    ];
  });

  // The board of the example run, from a limit that is too low to the booking: how long it is.
  for (const [width, height] of [[1366, 768], [390, 844]]) {
    cases[`example-words-${width}`] = made(async (open) => {
      const { page } = await open(null, { width, height });
      await example(page);
      const one = await press(page, 1, { answer: "all" });
      await raiseLimit(page);
      const raised = await look(page);
      const two = await press(page, 2);
      const booked = await press(page, 3);
      return [
        [`after step 1 the board has ${one.words} words, and ${raised.words} with the limit that helps, 192 at most, after step 2 ${two.words}, 200 at most`, one.words <= 192 && raised.words <= 192 && two.words <= 200],
        [`Allow all 3 there too, and the booking locks the limit (${booked.booked}): ${booked.why}`, Boolean(booked.booked) && booked.locked && booked.why === STAYS],
        [`no sideways scroll (${[one, two, booked].map((s) => s.sideways)})`, [one, two, booked].every((s) => s.sideways <= 0)],
      ];
    });

    // The open chat under three steps' messages: the question is in sight as it is sent, and the answer when it comes, whatever the visitor
    // has scrolled to meanwhile.
    cases[`chat-in-sight-${width}`] = made(async (open) => {
      const { context, page } = await open(target, { width, height });
      await step(page, 1);
      await step(page, 2);
      await page.evaluate(() => { document.querySelector("#chat-panel").open = true; });
      await context.route(/\/chat\/completions$/, async (route) => { await new Promise((done) => { setTimeout(done, 1200); }); await route.continue(); });
      const running = (on) => page.waitForFunction((is) => document.querySelector(".ns-inputbar").dataset.turnActive === is, String(on), { timeout: 20_000 });
      const input = page.locator("#ns-input");
      const asked = [];
      for (const text of ["What does this violation ask the owner to fix?", "And until when is it to be fixed? Say it once more, in full, please."]) {
        await input.scrollIntoViewIfNeeded();
        await input.fill(text);
        await input.press("Enter");
        await running(true);
        await page.waitForTimeout(300);
        asked.push(await page.evaluate(() => { const { top, bottom } = [...document.querySelectorAll("#ns-msgs .ns-msg.user")].at(-1).getBoundingClientRect(); return top >= 0 && bottom <= innerHeight; }));
        await page.evaluate(() => { document.querySelector(".col-side").scrollTop = 0; if (innerWidth < 600) scrollTo(0, 0); });
        await running(false);
        await page.waitForTimeout(500);
      }
      const seen = await page.evaluate(() => {
        const all = [...document.querySelectorAll("#ns-msgs > *")];
        const side = document.querySelector(".col-side");
        const column = side.getBoundingClientRect();
        const [from, to] = getComputedStyle(side).position === "sticky" ? [Math.max(0, column.top), Math.min(innerHeight, column.bottom)] : [0, innerHeight];
        return all.slice(all.findLastIndex((m) => m.matches(".ns-msg.user")) + 1).map((m) => { const { top, bottom } = m.getBoundingClientRect(); return { text: m.innerText.slice(0, 40), at: `${Math.round(top)}–${Math.round(bottom)} of ${Math.round(from)}–${Math.round(to)}`, seen: top >= from - 1 && bottom <= to + 1 }; });
      });
      return [
        [`each question is in sight as it is sent (${asked})`, asked.length === 2 && asked.every(Boolean)],
        [`and the whole answer: ${seen.map((m) => `"${plain(m.text)}" ${m.at}`).join("; ")}`, seen.length > 0 && seen.every((m) => m.seen)],
      ];
    });
  }
  return cases;
}

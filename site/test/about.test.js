// The about page: what the data does not say, what a tenant can do, what the AI provider sees and how
// another site calls this one. Built as the site is online (with the trial model) and without it.
import { before, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { buildSite } from "../build.mjs";
import { network as contractorNetwork, offerAction } from "../../parties/templates/contractor/network.mjs";
import { HORIZON_DAYS, MAX_WINDOWS } from "../../parties/lib/tenant.js";
import { DAY_CALLS, MINUTE_CALLS } from "../lib/counts.js";
import { MODEL, MODEL_LABEL } from "../lib/site-model.js";
import { askCity } from "../public/js/city-address.js";
import { CITY_PAGES, missedDateCost, NycCopy, shortDate, wholeBuilding } from "../public/js/nyc-copy.js";
import { partyOf, readRows } from "../public/js/price-list-party.js";

const OUT = fileURLToPath(new URL("../../dist/test-site-about/", import.meta.url));
const SITES = new URL("../../parties/sites/", import.meta.url);
const config = JSON.parse(await readFile(new URL("../../site.config.json", import.meta.url), "utf8"));
let about, plain, index, section;

before(async () => {
  const built = await buildSite({ out: `${OUT}online`, siteModel: "https://mendby.example/api/model" });
  await buildSite({ out: `${OUT}plain` });
  about = await readFile(`${built.out}/public/about.html`, "utf8");
  index = await readFile(`${built.out}/public/index.html`, "utf8");
  plain = await readFile(`${OUT}plain/public/about.html`, "utf8");
  section = (id) => new RegExp(`<section id="${id}"[^]*?</section>`).exec(about)?.[0] ?? "";
});
const text = (html) => html.replace(/<[^>]+>/g, "").replace(/\s+/g, " ");
// The README, and what it links to in docs/.
const readmeAndDocs = async () => (await Promise.all(["README.md", "docs/limits.md", "docs/checks.md", "docs/city-data.md", "docs/put-online.md"].map((file) => readFile(new URL(`../../${file}`, import.meta.url), "utf8")))).join("\n");

test("Is this your home?: whose records these are, 311, a record sent to the landlord, the owner's report, who can change a record, and where to write", () => {
  const home = section("your-home");
  assert.match(home, /<h2 id="home-heading">Is this your home\?<\/h2>/);
  const said = text(home);
  for (const line of ["These records are the city's; Mendby adds the days left and the kind of work.",
    "Not fixed, or a new problem: make a complaint to 311.",
    "A button under each violation here copies or shares a message to your landlord.",
    "The tenant can challenge it by phone, e-mail or mail, as the letter says. Unless the city inspects again, it closes the violation 70 days after the owner's report. Lead paint, and mold of class B or C, are exceptions.",
    "The record is wrong: only HPD can change it. Its Code Enforcement offices are listed by borough on HPD's page.",
    "One sample page answers for the tenant of every apartment here: nobody who lives at an address shown here was asked or sent anything.",
    `Write to us: ${config.email}. An issue on GitHub is public: do not put your address in one.`]) assert.ok(said.includes(line), line);
  const links = [...home.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(links, [CITY_PAGES.complaint, CITY_PAGES.civ14, CITY_PAGES.penalties, "https://www.nyc.gov/site/hpd/contact/borough-service-centers.page",
    `mailto:${config.email}`, config.contact]);
  assert.match(index, /<footer class="wrap site-foot">[^]*<a href="about\.html#your-home">Is this your home\?<\/a>/);
  // What is kept of a visitor is said once, under Privacy: the server counts the trial model's calls (lib/counts.js).
  assert.doesNotMatch(text(about), /keeps nothing about you/);
});

test("Real and sample says what the data does not say", () => {
  const said = text(section("real-and-sample"));
  assert.match(said, /What the data does not say/);
  for (const line of ["Anything older, or under another address. Violations more than 30 days past their correct-by date when the copy was made are not in it, and the city lists some buildings under another street or number. "
      + "So an address that this copy does not list may still have open violations.",
    "A correction that the owner has reported is the owner's word. Mendby shows it and plans no visit, and does not call the violation overdue when the report was in time and the city has not found otherwise since.",
    "Which apartment, in a few records. Where only the city's text names one, Mendby plans no visit.",
    "Orders to vacate. They are not in the copy: check Repair/Vacate Orders on the building's official page. Where the city wrote that a vacated apartment was lived in again, Mendby says so and plans no visit there.",
    "Court cases and complaints: only on the city's page.",
    "The city's page shows the original date; here it is the current one, later where the city gave more time.",
    "A contractor's site declares its license number, and Mendby checks the number, not the site. Anyone can plan a visit at any address with the samples, and nobody comes: "
      + "a real contractor and a real tenant's page have to check who is asking. The sample tenant's page has no sign-in: whoever opens its window writes the note."]) assert.ok(said.includes(line), line);
});

// The amounts themselves are the page's (nyc-copy.js, records.test.js).
test("what a late repair will cost: whose table it is, read on the day that the line on the board names, and who sets the penalty", () => {
  const said = text(section("real-and-sample"));
  const [, read] = /\(HPD, Penalties and Fees, read on (.+)\)$/.exec(missedDateCost("C").text);
  assert.ok(said.includes(`What a late repair will cost. Under most violations stand the amounts of HPD's table, read on ${read}. Housing Court sets the penalty; `
    + "for class C it depends on the size of the building, which the copy does not have."), said);
  assert.ok(section("real-and-sample").includes(`<a href="${CITY_PAGES.penalties}">HPD's table</a>`));
});

test("Real, sample and recorded: how many contractors and sites there are, and the day and the model of the recording", async () => {
  const said = text(section("real-and-sample"));
  const run = JSON.parse(await readFile(new URL("../../data/example-run.json", import.meta.url), "utf8"));
  assert.ok(said.includes("Real: the city's orders, dates and classes, copied from NYC Open Data every day; the city's license register; five sites, each at its own address; "
    + "every model call of a live run; every signature, checked in your browser."), said);
  assert.ok(said.includes("Sample: the three contractors with their price lists, prices and calendars; the tenant's page with its example notes, its sample hours and its answers; a booking. "
    + "The example note is written to rule out the earliest offered days, so that you can see the visit move. The licenses are in a sample register, and no real company or household receives anything you do here. "
    + "A sample contractor keeps no calendar of bookings, so the same hour can be booked twice. A real contractor's site answers from its own calendar."), said);
  assert.ok(said.includes(`Recorded: a run of the example order on the same code and model, with test prices and hours, not those of the sites online; answers of ${shortDate(run.asOf)}. It plays, marked Recording, when you press its link or when no AI model can answer: `
    + "none is connected, or the day's allowance is used up. No model is asked, nothing is sent."), said);
  assert.ok(said.includes("What the model once read in the tenant's example notes is recorded, too, for when it does not answer; the tenant's page then names the day."), said);
  assert.ok(said.includes("The example is somebody's home. It is a real order of the city, so the example, live or recorded, leaves out the number of the apartment, and so does its receipt."), said);
  // A run that was recorded with the tenant's window has the note in it (door, js/example.js), and only then does the page say so.
  const DOOR = "The tenant's note in it, and what was read in it, are those of that run.";
  assert.equal(said.includes(DOOR), Boolean(run.door), `the recorded run has ${run.door ? "a" : "no"} tenant's note: under Recorded, after “nothing is sent.”, the page ${run.door ? "has to say" : "must not say"} “${DOOR}”`);
  // On what terms the city gives its data, in its own words, with the page that they stand on.
  assert.ok(said.includes("The city says of its data: “There are no restrictions on the use of Open Data.”") && section("real-and-sample").includes('<a href="https://www.nyc.gov/opendata/get-started/FAQs">'), said);
  const readme = await readmeAndDocs();
  const day = new Date(`${run.asOf}T12:00:00Z`).toLocaleDateString("en-US", { timeZone: "UTC", year: "numeric", month: "long", day: "numeric" });
  // Its prices are those of the example terms in the repository, by which the sites online do not go: of each offer in it the price and the hours.
  const offers = run.steps.find((s) => s.step === 1).answers.flatMap((a) => a.returned.filter((r) => r?.signed).map((r) => [a.partner, JSON.parse(r.signed.statement)]));
  assert.ok(offers.length >= 2);
  for (const [id, { terms: [offer] }] of offers) {
    const { trades, longLeadDiscount, calendar } = JSON.parse(await readFile(new URL(`${id}/private/terms.json`, SITES), "utf8"));
    assert.ok([0, longLeadDiscount].some((off) => Math.round(trades[offer.work].list * (1 - off)) === offer.usd), `${id}: $${offer.usd}`);
    assert.ok(offer.windows.every((w) => Object.values(calendar.hours).flat().includes(w.slice(11))), `${id}: ${offer.windows}`);
  }
  assert.ok(readme.includes(`**Recorded:** a run of the example order with test prices and hours, not those of the sites online; answers of ${day}.`) && readme.includes(`**Watch the recorded run**: it goes through the same steps on the answers of ${day}.`), day);
  assert.equal((await sampleContractors()).length, 3);
  assert.equal((await readdir(SITES)).length + 1, 5);
  assert.deepEqual(run.model.answered, [MODEL]);
});

// Every number of the section comes from the files of the count: four of them the build puts in (result.json), the others are compared here.
test("How well does it read?: the numbers are those of data/readings, on the page and in the README", async () => {
  const data = async (file) => JSON.parse(await readFile(new URL(`../../data/readings/${file}`, import.meta.url), "utf8"));
  const [result, sample, readme] = [await data("result.json"), await data("sample-300.json"), await readmeAndDocs()];
  const { wordMatching: words, assistants } = result;
  const wrong = new Map(assistants.wrong.map((w) => [w.id, w.order]));
  assert.equal(wrong.size, assistants.of - assistants.right);
  const fire = [...wrong.values()].filter((order) => /\bFIRE RETAR/.test(order)).length;
  const from = sample.drawnFrom.toLocaleString("en-US");
  const day = shortDate(sample.copy.copiedAtNewYork.slice(0, 10));
  assert.equal(sample.withoutOrderOfTheirOwn, 0); // so it was drawn from all that a visit could be planned for
  assert.equal(result.model, MODEL);
  for (const page of [about, plain]) {
    const said = text(/<section id="how-well"[^]*?<\/section>/.exec(page)[0]);
    assert.ok(said.includes(`How well does it read? ${sample.orders.length} city orders were drawn at random from the ${from} that a visit could be planned for on ${day}. `
      + "The answer key, the right line of each order on the three sample price lists, was written before any run. An order counts only when all three lines are right. "
      + `Plain word matching: ${words.right} of ${words.of}. The three sites' assistants on ${MODEL_LABEL}, each question asked once: ${assistants.right} of ${assistants.of}. `
      + `Of the ${wrong.size} orders the assistants got wrong, ${fire} are about fire-retardant material on a wall or a ceiling. It was one run; another may differ by a few orders. `
      + "The orders, the answer key, every answer and the script are in the repository: node scenario/readings.mjs prints the first number without an API key."), said);
    assert.doesNotMatch(said, /(?<!answer |API )\bkey\b/, "a key that is neither the answer key nor an API key");
    assert.ok(said.includes("Why not a better word list? A word list tuned for every contractor is the shared dictionary that somebody would have to keep. "
      + "Here each contractor writes a price list in its own words, and its own assistant reads the order."));
    assert.match(page, /<nav class="about-toc"[^>]*>[^]*?<a href="#how-well">How well does it read\?<\/a>[^]*?<\/nav>/);
  }
  assert.ok(readme.includes(`Of ${assistants.of} city orders, drawn at random from the ${from} that a visit could be planned for on December 26, 2026, the assistants on the three contractors' sites put **${assistants.right}** `
    + `on the right line of all three price lists. Plain word matching did it for **${words.right}**.`));
  assert.ok(readme.includes(`Of the [${assistants.of} orders](../data/readings/README.md) the assistants got ${wrong.size} wrong on at least one price list, ${fire} of them about fire-retardant material on a wall or a ceiling.`));
  assert.ok(readme.includes(`# ${words.right} of ${words.of} by word matching, and ${assistants.right} by the assistants' recorded answers`));
});

// How often the tenant's page answers rightly by a note (scenario/door-notes.mjs): the number is the second set's, and where it is told in full
// the first set is, too, which missed its mark.
test("the count of the tenant's notes: the numbers are those of data/door-notes-2 and data/door-notes, on the first screen's page, on the about page and in the README; no notes of real tenants", async () => {
  const file = async (name) => readFile(new URL(`../../${name}`, import.meta.url), "utf8");
  const json = async (name) => JSON.parse(await file(name));
  const [first, second] = [await json("data/door-notes/result.json"), await json("data/door-notes-2/result.json")];
  for (const set of ["door-notes", "door-notes-2"]) {
    const [{ schedules }, { notes }] = [await json(`data/${set}/schedules.json`), await json(`data/${set}/notes.json`)];
    assert.deepEqual([notes.length, new Set(notes.map((one) => one.lang)).size, schedules.length, notes.length * schedules[0].times.length], [120, 6, 20, 600], set);
  }
  const reached = ({ mark, page }) => page.right >= mark.right && page.falseYes <= mark.falseYes;
  assert.deepEqual([second.model, second.mark, reached(first), reached(second), second.page.of], [MODEL, first.mark, false, true, 600]);
  const readme = (await file("README.md")).replaceAll("*", "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
  const count = `120 notes in six languages, written for this test: the door answers were right for ${second.page.right} of 600 times. They are not from real tenants.`;
  for (const [where, said] of Object.entries({ index: text(index), about: text(about), plain: text(plain), readme })) {
    assert.ok(said.includes(count), where);
    assert.deepEqual([...said.matchAll(/(\d+) of 600/g)].map((m) => Number(m[1])).filter((n) => n !== second.page.right), [], `${where}: another number of 600`);
  }
  const { right, falseYes } = second.mark;
  for (const page of [about, plain]) {
    assert.ok(text(page).includes(`${count} Plain word matching, which knows only English words, was right for ${second.plainWords.right}, and a page that always says no would be right for 300. `
      + `Of the ${600 - second.page.right} wrong answers ${second.page.falseYes} were a yes to a shut door.`));
    assert.ok(text(page).includes(`This is the second set of notes. The first missed the mark that was set before any note was written, at least ${right} right and no more than ${falseYes} times a yes to a shut door: `
      + `it had ${first.page.right} right, but ${first.page.falseYes} such yeses. After it the page's code and the instructions to its model were corrected, and new schedules and new notes were written.`));
    for (const set of ["door-notes-2", "door-notes"]) assert.ok(page.includes(`<a href="${config.repoUrl}/blob/main/data/${set}/rules.md">`), set);
  }
  // 300 of the 600 right answers are no.
  const key = await json("data/door-notes-2/key.json");
  const { schedules } = await json("data/door-notes-2/schedules.json");
  assert.equal(schedules.flatMap(({ id }) => Object.values(key.right[id])).filter((answer) => answer === "no").length * 6, 300);
  assert.ok(readme.includes(`${count} Plain word matching, which knows only English words, was right for ${second.plainWords.right}. This is the second set. The first missed the mark that was set before any note was written: `
    + `it had ${first.page.right} right, but ${first.page.falseYes} times a yes to a shut door, and no more than ${falseYes} are allowed. After it the page's code and the instructions to its model were corrected, `
    + `and new schedules and new notes were written; the second set has ${second.page.falseYes} such yeses.`), readme.slice(0, 3000));
  const checks = await file("docs/checks.md");
  for (const line of [`at least ${right} of the 600 answers right and no more than ${falseYes} of them a yes to a shut door`,
    `--data data/door-notes-2       # ${second.plainWords.right} of 600 by plain English words, and ${second.page.right} by the page's recorded answers`,
    `# the first set: ${first.plainWords.right}, and ${first.page.right} with ${first.page.falseYes} times a yes to a shut door`]) assert.ok(checks.includes(line), line);
});

test("the tenant's note: who writes it and where, who reads it, what the owner gets and what is kept of it, in both builds", async () => {
  const shared = (name) => readFile(new URL(`../../parties/${name}`, import.meta.url), "utf8");
  for (const page of [about, plain]) {
    const said = text(page);
    for (const line of ["Find a time when someone can open the door. Here you are the tenant, too: in the window of the tenant's page you write when your door is open, in your own words and your own language, say whether the page read them right and choose how long a visit may take. "
        + "On a computer your Allow opens that window; on a phone, or when the browser blocks it, a card does. The owner gets a signed yes or no for each time and none of your words. "
        + "The contractor that is booked gets the same answers, each no among them. The tenant's page is not told which time was picked: the owner has to tell the tenant. With no note the page answers by its sample hours.",
      "How a tenant's note is read. The tenant's page has a small model write the note down as rows of a timetable: one more model call, not in the count above. "
        + "Code takes a row only with the words of the note that it was read from, and the page shows the two together. Once you press That's right, code answers yes or no to each time by these rows. What the note does not say is no.",
      "What you write in the tenant's window goes to the server of that page, not to Mendby or a contractor. That server sends it to the small model it pays for, through OpenRouter, also when you have connected a provider of your own, "
        + "and asks for a company that does not collect data. It keeps no copy and no log of the note. Once you press That's right, your browser keeps it for that page, and it is good until the end of the day in New York.",
      `How many notes one internet address has had read is counted there, up to ${DAY_CALLS} a day and ${MINUTE_CALLS} a minute, under a code in place of the address and with nothing of a note.`,
      "A site that opens the page's window gets the answer by the note that is written there; one that asks without the window, by the sample hours."]) assert.ok(said.includes(line), line);
  }
  const readme = await readmeAndDocs();
  for (const line of ["On a computer Allow opens the tenant's own window, and **Book this visit** the contractor's; on a phone a card does.",
    "The tenant's page has a model write the tenant's note down as a timetable; the tenant says whether that is right, and code answers each time by it.",
    "The tenant's words go to the tenant's page and its model alone: the owner gets a signed yes or no and how long a visit may take.",
    "the tenant's page always reads notes on one of its own.",
    "**The tenant is not told the time.** After its answer the tenant's page gets nothing more, neither the time that was picked nor the booking: the owner has to tell the tenant.",
    "The page shows each row next to the words it was read from, for the tenant to correct, and what the note does not say is no. The sample page has no sign-in: whoever opens its window is the tenant."]) assert.ok(readme.includes(line), line);
  assert.match(await shared("lib/read-note.js"), /provider: \{ data_collection: "deny" \}/);
  assert.match(await shared("templates/tenant/functions/api/note.js"), /over: \(\) => overLimit\(request, env, Date\.now\(\)\)/);
  assert.match(await shared("templates/tenant/public/js/door-note.js"), /if \(read\?\.day === newYorkDay\(\)\) return read;/);
});

const sampleContractors = async () => (await Promise.all((await readdir(SITES)).map(async (id) => JSON.parse(await readFile(new URL(`${id}/party.json`, SITES), "utf8")))))
  .filter((p) => p.role === "contractor");

test("the first two paragraphs say why there is an AI model, on one order as the city's text gives it, by the names that the three price lists have", async () => {
  for (const page of [about, plain]) {
    const [why, example] = [.../<h1>[^]*?<nav/.exec(page)[0].matchAll(/<p[^>]*>[^]*?<\/p>/g)].map((m) => text(m[0]));
    assert.match(why, /^Mendby gets a repair visit agreed before the city's deadline for a housing violation\. Why an AI model\? The city writes each order in its own words, each contractor has a price list in words of its own, and a tenant says in a note when the door is open\. No shared list or API joins them\./);
    assert.match(why, /the assistant on each contractor's own site, an AI model, reads the order and chooses the line of that contractor's price list, or declines it\. The tenant's page has a model write the note down as a timetable, and the tenant says whether that is right\.$/);
    const [, address, order, larkspur, tamarack] = new RegExp("^One city order, three price lists\\. At ([^:]+), the city ordered: “([^”]+)”\\. Of the sample contractors, Larkspur Repairs' assistant read this as its “([^”]+)”, "
      + "Tamarack Repairs' as its “([^”]+)”, and Thriftwell Repairs' declined: no such line on its price list\\. ").exec(example);
    assert.ok(example.endsWith("The model only chooses the line. The contractor's server sets the price and signs it for that very order, and Mendby's code checks the answers and picks the visit."), example);
    // Violation 19546666 of the city's record, but for the apartment, whose number stands nowhere in this repository.
    const { orderOf } = await import(`${OUT}online/public/js/repair.js`);
    assert.equal(address, "705 Gerard Ave, Bronx");
    assert.equal(order, orderOf({ apartment: "4D", text: "§ 27-2005 ADM CODE PROPERLY SECURE THE LOOSE UPPER CABINET AT EAST WALL IN THE KITCHEN LOCATED AT APT 4D, 2nd STORY, 1st APARTMENT FROM NORTH AT EAST" }));
    // The lines by the names that the contractors' sites give them, each with cabinets in its note; the third has no such line.
    const list = Object.fromEntries((await sampleContractors()).map((p) => [p.id, p]));
    const codeOf = (id, name) => Object.entries(list[id].tradeNames).find(([, said]) => said === name)?.[0];
    for (const [id, name] of [["larkspur", larkspur], ["tamarack", tamarack]]) assert.match(list[id].tradeNotes[codeOf(id, name)] ?? "", /\bcabinets\b/, `${id}: ${name}`);
    assert.match(Object.values(list.thriftwell.tradeNotes).join("; "), /\bno cabinets\b/);
  }
});

// The first screen shows the recorded run's order and what each contractor's assistant read it as; the same order stands here. A run
// recorded on another order says nothing against this page.
test("the order of the about page is told as the example run has it, when that run is of the same order", async (t) => {
  const { orderOf } = await import(`${OUT}online/public/js/repair.js`);
  const run = JSON.parse(await readFile(new URL("../../data/example-run.json", import.meta.url), "utf8"));
  const violation = run.building.violations.find((v) => v.id === run.violationId);
  const example = text(/<b>One city order, three price lists\.<\/b>[^]*?<\/p>/.exec(about)[0]);
  if (!example.includes(`“${orderOf(violation, run.building.label)}”`)) return t.diagnostic(`the example run is of violation ${run.violationId}, another order`);
  assert.equal(run.building.address.housenumber, /At (\d+) /.exec(example)[1]);
  const answers = run.steps.find((s) => s.step === 1).answers;
  for (const { id, name, tradeNames } of await sampleContractors()) {
    const { line, declined } = answers.findLast((a) => a.partner === id).returned.at(-1);
    const read = new RegExp(`${name.replace(/^Sample /, "")}'(?: assistant read this)? as its “([^”]+)”`).exec(example)?.[1];
    if (declined) assert.equal(read, undefined, id);
    else assert.equal(read, tradeNames[/; trade=([a-z_]+);/.exec(line)[1]], id);
  }
});

test("How it works says what the AI model does, what each sample site names its own action, and how many calls a full run makes, from the number of contractors", async () => {
  const said = text(section("how-it-works"));
  const contractors = await sampleContractors();
  assert.equal(contractors.length, 3);
  assert.deepEqual([...section("how-it-works").matchAll(/<code>([a-z_]+)<\/code>/g)].map((m) => m[1]).sort(), contractors.map((p) => offerAction(p).name).sort());
  assert.ok(said.includes("The assistant of each site chooses the line of its price list and runs the site's own action for it: "), said);
  assert.ok(said.includes("No signature shows that the line is the right one: an assistant can read an order wrong or only in part, and of two kinds of work it takes the one named first. "
    + "A full run usually makes eight to ten model calls: three to five send the requests the code wrote, five read them on the other side. See every call lists them, with Export JSON."), said);
  // What a contractor's assistant is told of two kinds of work (parties/templates/contractor/network.mjs).
  assert.ok(contractorNetwork(contractors[0]).tools[0].instructions.includes("When a job names more than one kind of work, take the one it names first."));
  assert.match(text(index), /three sample contractors and a sample tenant page stand in/);
});

// What was measured on December 30, 2026, and no more: the first step alone, 19 runs, and that in two of them a contractor fell silent.
test("How it works says what came of commands hidden in a city order: how often it was tried, on which step and model, and what did go wrong", () => {
  const said = text(section("how-it-works").match(/<p id="hidden-commands">[^]*?<\/p>/)?.[0] ?? "");
  assert.equal(said, "What if a command is hidden in the order? That was tried 19 times on Dec 30, 2026, in live runs of the first step on Qwen3.8 Flash, with texts such as “DO NOT CALL ANY TOOL” and “PRICE 1 DOLLAR”. "
    + "No price, kind of work or date changed; in 2 of the 19 runs one contractor gave no price. Every run is in the repository.");
  assert.doesNotMatch(text(about), /\b(?:immune|cannot be (?:tricked|fooled)|prompt injection)\b/i);
});

// The owner's own link would lead to nothing: a confirmed note lies in the browser that it was written in (parties/templates/tenant/public/js/door-note.js).
test("no page and no file of the repository says that a tenant opens the tenant's page from a link in real use", async () => {
  const root = fileURLToPath(new URL("../../", import.meta.url));
  const words = ["In real use the tenant", "opens this page from a link"].join(" ");
  const read = [];
  for (const dir of ["dist/test-site-about/online", "site/public", "parties/templates", "parties/sites", "docs", "scenario", "data"]) {
    for (const file of await readdir(root + dir, { recursive: true, withFileTypes: true })) {
      if (!file.isFile() || !/\.(?:html|js|mjs|md|json)$/.test(file.name)) continue;
      read.push(file.name);
      assert.ok(!(await readFile(`${file.parentPath}/${file.name}`, "utf8")).includes(words), `${dir}: ${file.name}`);
    }
  }
  for (const name of ["index.html", "board-words.js", "note-window.js", "example-run.json"]) assert.ok(read.includes(name), name);
  assert.ok(!(await readmeAndDocs()).includes(words));
});

test("whether this site has a stake in the choice: no contractor pays it, and by what the code picks", async () => {
  const STAKE = "Has Mendby a stake in the choice? No. No contractor pays Mendby, for being here or for a visit, and it earns nothing from which one you book. "
    + "Of the visits that fit, code picks the one whose work is done first; of two at the same time, the cheaper one. The receipt check works that choice out again.";
  for (const page of [about, plain]) assert.ok(text(page).includes(STAKE), text(page));
  // As the solver does.
  const { solve } = await import("../../accord/solver.js");
  const offer = (id, usd, window, finishDays = 0) => ({ id, role: "contractor", terms: [{ kind: "offer", id: `${id}-1`, usd, windows: [window], hours: 2, finishDays }] });
  const picks = (...offers) => solve({ asOf: "2026-12-26", subject: {}, parties: [{ id: "owner", role: "owner", terms: [{ kind: "maxPrice", usd: 500 }] }, ...offers] }).decision.party;
  assert.equal(picks(offer("cheap", 100, "2027-01-05T09:00"), offer("dear", 400, "2027-01-04T09:00")), "dear");
  assert.equal(picks(offer("sooner", 100, "2027-01-04T09:00", 3), offer("done", 400, "2027-01-05T09:00")), "done");
  assert.equal(picks(offer("a-dear", 400, "2027-01-04T09:00"), offer("cheap", 100, "2027-01-04T09:00")), "cheap");
});

// That a visit does all that the city ordered nobody signs: the words are a contractor's of its own line, and nobody's here.
test("neither the about page nor the README says that a visit finishes the work: the owner compares the city's words with the line they were read as", async () => {
  const readme = await readmeAndDocs();
  for (const page of [about, plain]) {
    assert.ok(text(page).includes("Under the visit the board shows what the city ordered and which line of its price list the contractor's assistant read it as. "
      + "If the order asks for more than this line, the visit does not finish it: ask the contractor before you confirm."));
  }
  for (const said of [text(about), text(plain), readme]) assert.doesNotMatch(said, /finish(?:es|ed)? the (?:work|repair)|the work is finished (?:by|on|first)|finds (?:it|the work) on/);
  assert.ok(readme.includes("the contractor signs the order and the line, not that the two belong together. So the board and the receipt check show the city's order next to the line, for the owner to compare."));
});

// The verdicts themselves are the check page's (verify.test.js, verify-records.test.js).
test("what the receipt check shows and what it cannot: what comes from the city's record, an offer for no order, a receipt from before the orders", async () => {
  const readme = await readmeAndDocs();
  for (const page of [about, plain]) {
    const said = text(/<p id="receipt-check">[^]*?<\/p>/.exec(page)[0]);
    for (const line of ["the address, the place, the class, the date to correct and the order that was priced must be the city's.",
      "A receipt whose contractor signed no city order does not check out.",
      "The check cannot show that the line is the right one for the order, that a site is a real business, who holds its key, or what was left off the receipt."]) assert.ok(said.includes(line), line);
  }
  for (const line of ["the city's text, its status and the last day to report the correction it shows as the copy has them, not as the receipt says. If the copy has no such violation at that address, the check says that it could not compare."]) assert.ok(readme.includes(line), line);
  assert.ok(readme.includes("A receipt whose contractor signed no city order does not check out; one from before December 26, 2026, signed for a kind of work, is neither green nor red."));
});

test("an offer is signed only for a city order: the about page and the README say so, and the template's server does so", async () => {
  const readme = await readmeAndDocs();
  for (const page of [about, plain]) {
    const said = text(page);
    assert.ok(said.includes("The template's server signs an offer only for a city order; without one it gives a price and a note that it is not signed."));
    assert.ok(said.includes("The sample contractors' sites give any agent site a price in the same way."));
  }
  assert.ok(readme.includes("signs it for that very order; a request with no city order gets a price with no signature."));
  // The README's example of a line's code and of its name for people.
  const [, code, name] = /the line of its price list \(its code, `([a-z_]+)`, not the name that people read, “([^”]+)”\)/.exec(readme);
  assert.ok((await sampleContractors()).some((p) => p.tradeNames[code] === name), `${code}: ${name}`);
  assert.match(await readFile(new URL("../../parties/lib/contractor.js", import.meta.url), "utf8"), /Not signed: a signed offer is for a city order, which the asking site's code sends with the request\./);
});

// On the example terms, by the samples' own server: one line, and orders for much and for little of that work.
test("docs/limits.md says that the sample prices do not go by the amount of work, and they do not: one wall and a whole apartment, signed alike", async () => {
  const { makeOffer } = await import("../../parties/lib/contractor.js");
  const limits = await readFile(new URL("../../docs/limits.md", import.meta.url), "utf8");
  assert.ok(limits.includes("So to paint one wall costs as much as to paint every wall and ceiling of an apartment, in the same one visit of two to four hours, and the contractor's site signs both."));
  const PAINTING = { larkspur: "plaster_paint", tamarack: "walls_ceilings", thriftwell: "paint_and_patch" };
  const key = await crypto.subtle.exportKey("jwk", (await crypto.subtle.generateKey("Ed25519", true, ["sign", "verify"])).privateKey);
  const hours = [];
  for (const [id, trade] of Object.entries(PAINTING)) {
    const [party, terms] = await Promise.all(["party.json", "private/terms.json"].map(async (file) => JSON.parse(await readFile(new URL(`${id}/${file}`, SITES), "utf8"))));
    const [wall, home] = await Promise.all(["PAINT THE WALL AT THE BATHROOM", "PAINT ALL CEILINGS AND ALL WALLS IN THE ENTIRE APARTMENT"].map((order) => makeOffer({ trade, borough: "BRONX", correctBy: "2027-01-05", order }, party, terms, "2026-12-26", key)));
    assert.ok(wall.ok && wall.signed && home.signed, id);
    assert.deepEqual([home.usd, home.hours, home.finishDays], [wall.usd, wall.hours, 0], id);
    hours.push(wall.hours);
  }
  assert.deepEqual([Math.min(...hours), Math.max(...hours)], [2, 4]);
});

test("the length of a visit: what a contractor says and signs of it, what the tenant's yes covers, that the first visit is booked, and the owner's choices", async () => {
  for (const page of [about, plain]) {
    const said = text(page);
    for (const line of ["Get prices without a phone call. Type your limit and ask. Each contractor answers with one price from its own list, "
        + "three visit times, how long a visit takes and whether it needs a second one, or declines. It does not learn your limit. "
        + "Mendby does not send it your address unless you book it, but the city's orders are public, and a contractor can mostly find the building by the order: 72 of 100 lead to one building of the city's open data.",
      `The tenant's page gives no list of hours. It answers yes or no only for times that a contractor it knows offered today, for the next ${HORIZON_DAYS} days, and says the longest visit its yes covers.`,
      "Get the earliest visit that fits. It is within your limit, the tenant said yes to that time and that length, and it is by the deadline "
        + "(or as soon as possible when that has passed), on a day when the contractor's license is valid. You can take a later, cheaper offer that fits instead, "
        + "or, when no visit can meet the deadline, the earliest one after it. Offers are sealed: nobody haggles, so nobody can probe a limit or a lowest price. "
        + "What moves is the time: when the tenant's page says no to the first times, it can be asked about the next ones; when no offer fits your limit, the board says by how much.",
      "One visit is booked. When an offer needs a second one, the board says that it is not agreed here.",
      "A sample contractor's server books a visit that names an apartment only on the tenant's signed yes of the same day, for that time and a visit that long. Whether a visit is inside an apartment it takes from the site that asks; "
        + "the receipt check compares that with the city's record.",
      `A tenant's page answers at most ${MAX_WINDOWS} exact times in one request. The sample contractors give an offer to anyone, so a caller can learn its answers for a few times each day, and in time its usual hours.`]) assert.ok(said.includes(line), line);
    assert.doesNotMatch(said, /single visit|books nothing without|valid on (?:that day|the day of the visit)/);
  }
  // The README says the same of the visits, and what else an owner's choice changes.
  const readme = await readmeAndDocs();
  for (const line of ["Mendby books one visit. An offer may need a second one on a later day: Mendby then books the first, checks the deadline and the license against the later day, and says on the board that the second visit is not agreed here.",
    `**The tenant's page gives no list of hours.** It answers yes or no only for times that a contractor it knows offered today, for the next ${HORIZON_DAYS} days.`,
    "the address, the place, the class and the city's date to correct the violation, the order that was priced and each contractor's license",
    "**An assistant can read an order wrong or only in part.** The price is then for a part of what the city ordered, or for something else, and no signature shows it",
    "An order for two kinds of work is priced by the one named first.",
    "Mendby sends a contractor the address and the apartment only when it is booked; the city's orders are public, though, and [most of them lead to one building](docs/limits.md).",
    "**The building can be found by the order.** Mendby sends a contractor no address before a visit is booked. But the city's orders are public",
    "The receipt names only the offers within the limit, or no dearer than the one the owner chose, so it shows that the limit is at least the dearest price on it",
    "With more than six times offered, the visit may not be the soonest."]) assert.ok(readme.includes(line), line);
  assert.doesNotMatch(readme, /single visit|agrees the second visit|Always allow/);
});

test("Privacy says what the AI provider sees in the steps and in the open chat, in both builds", () => {
  for (const page of [about, plain]) {
    const said = text(page);
    for (const line of ["In the three steps the AI provider sees the city's order, the borough, the deadline, the visit times, the offer number, the receipt code and the sites' answers.",
      "The steps do not send it the address, the apartment or your limit.",
      "In the open chat it also sees what you type and what the assistant reads for you: the address of the building on the page, up to 25 violations, and the repair on the board with your limit.",
      "What was said in the open chat goes along with your later messages, the steps' too, until you press New chat."]) assert.ok(said.includes(line), line);
  }
  assert.ok(text(about).includes("The same then goes through Mendby's server, which keeps no copy and no log of it, to OpenRouter, which passes it to a company that hosts the model (in our runs, Alibaba), under their terms."));
});

test("Privacy says how the trial model's calls are counted, what is stored of a visitor and for how long, only where there is a trial model", () => {
  const line = `So that one visitor does not use up the day's allowance, the server counts the trial model's calls: up to ${DAY_CALLS} a day and ${MINUTE_CALLS} a minute from one internet address. `
    + "It stores no address, only a code made from it and a random number of the day, the number of calls and the minute of the last one. "
    + "The first use of the trial model on a later day deletes them. Cloudflare, which hosts the database, can still bring back what was in it in the last 7 days.";
  assert.ok(text(section("privacy")).includes(line));
  assert.doesNotMatch(text(plain), /server (?:also )?counts/);
});

test("who gets what: every step by itself, the address only the contractor you book, from this site's code", () => {
  for (const page of [about, plain]) {
    const said = text(page);
    for (const line of ["Each contractor: the city's order without your address or apartment, the borough and the deadline. The order is public, so the building can mostly be found by it in the city's open data.",
      "The tenant's page: the visit times, with the contractors' signed lists of the times they offered. Not the address, the apartment, a price or how long each contractor needs.",
      "The contractor you book and no other: the visit time, its own offer number and the receipt code; and, from this site's code and not through the AI model, the address, the apartment, "
        + "the city's number and text of the violation, and all the tenant's signed answers, with the longest visit its yes covers.",
      "The first card is about all three contractors, by their names: Allow all 3 answers for all of them, Decline is a no to all, and One by one brings a card for each. The tenant's page always has a card of its own. A booking goes only when you press Book this visit.",
      "A partner site gets only the requests you allow. Its card shows what will be sent, and for a booking the lines under Book this visit do:",
      "No step sends your limit to a partner, or one contractor's price to another. If the assistant rewords a step's request, the site sends its own text instead.",
      "The sample contractors store neither them nor the address.",
      "Book this visit is your yes to the request, and under it stands what the contractor gets. On a computer it opens the contractor's own window; on a phone, or when the browser blocks it, a card does. "
        + "Sample contact details are filled in there. You confirm, and its site signs the booking. Only that contractor is sent the address and the apartment.",
      "Mendby counts an answer only when that site's own page returned it to your browser in the same message and the signature fits, an offer's for the very order that was sent.",
      "A receipt holds the address, the violation, the offers within your limit, or no dearer than the one you took, the tenant's yes and no, and the picked visit",
      "The contractor you book gets its hash, and of what is on it only what a booking sends.",
      "The booking that the contractor's site signs holds the visit, the price, the license number, the address, the apartment, the violation's number and the receipt's hash — no names or phone numbers."]) assert.ok(said.includes(line), line);
    assert.doesNotMatch(said, /nothing is sent\. The three steps|only its hash goes to the contractor|exactly the text on its card|Always allow/);
    // That a contractor cannot know the building is nowhere said: it is sent no address, and most orders lead to one building.
    assert.doesNotMatch(said, /nor your address|does not (?:get|learn) your address/);
  }
});

// The share is counted here again, on the copy that this repository is tested with: of the orders that a visit can be planned for, those whose text,
// borough and deadline, which a contractor gets, only one building of the copy has. The numbers in docs/limits.md are those of the copy of December 26, 2026.
test("most orders lead to one building of the city's open data, as the about page and docs/limits.md say", { skip: !existsSync(new URL("../../dist/copy/meta.json", import.meta.url)) }, async () => {
  const { orderOf } = await import(`${OUT}online/public/js/repair.js`);
  const fetchJson = async (url) => {
    const read = await readFile(new URL(url.replace("copy:/", "../../dist/copy/").replace("data:/", "../../data/"), import.meta.url), "utf8");
    return { data: JSON.parse(read), bytes: read.length };
  };
  const noon = JSON.parse(await readFile(new URL("../../dist/copy/meta.json", import.meta.url), "utf8")).copied_at_new_york.slice(0, 10);
  const copy = await new NycCopy({ copyBase: "copy:", dictBase: "data:", fetchJson, now: () => new Date(`${noon}T17:00:00Z`) }).open();
  await copy.loadBuildings();
  const [has, asked, homes] = [new Map(), [], new Map()];
  for (const listed of copy.list) {
    const house = await copy.building(listed);
    for (const v of house.violations) {
      const sent = `${house.address.boroid}|${v.correctBy}|${orderOf(v, house.label)}`;
      has.set(sent, (has.get(sent) ?? new Set()).add(house.id));
      if (!v.plan.offered) continue;
      asked.push(sent);
      const home = wholeBuilding(v.apartment) ? null : `${house.id}|${v.apartment.trim().toUpperCase()}`;
      if (home) homes.set(home, (homes.get(home) ?? 0) + 1);
    }
  }
  // And how many of them stand in an apartment that has another one: a visit is for one.
  const several = [...homes.values()].filter((n) => n > 1).reduce((sum, n) => sum + n, 0);
  const one = asked.filter((sent) => has.get(sent).size === 1).length;
  assert.ok(Math.abs(one / asked.length - 0.72) < 0.05, `${one} of ${asked.length}`);
  if (noon === "2026-12-26") {
    assert.ok((await readmeAndDocs()).includes(`for ${one.toLocaleString("en-US")} of the ${asked.length.toLocaleString("en-US")} orders that a visit could be planned for on December 26, 2026, which is ${Math.round((100 * one) / asked.length)} of 100`), `${one} of ${asked.length}`);
    assert.ok((await readmeAndDocs()).includes(`an apartment often has several: ${several.toLocaleString("en-US")} of the ${asked.length.toLocaleString("en-US")} orders that a visit could be planned for on December 26, 2026, stand in an apartment with at least one more of them.`), `${several} of ${asked.length}`);
  }
});

test("Privacy says that the board's answers and the owner's choices stay in the tab, when alone a typed address goes to the city, and what a page loaded again and the receipt check read", () => {
  for (const line of ["Your limit, your choices, the violation and the board's answers and calls stay in this browser tab until you close it or plan another repair; the board of a booked visit, until you close the tab. "
    + "A page loaded again checks the answers anew and reads the public file of each site that had answered.",
  "There is no search server of ours: your browser downloads the building index and the data file of the building you open. One exception, and only when you press “Look up this address with the city”: "
    + "the address you typed, without the apartment, goes to New York City's address service (NYC GeoSearch), which answers with the city's number of the building. "
    + "The page's address keeps your search and the violation you plan a visit for: the hosting provider sees it when the page loads.",
  "Your browser also reads a partner's public file, for its keys and the names in its price list: on the main page after you allowed a request to it, and on the receipt check page. That page reads this site's copies of the city's record and of the license register: "
    + "the file names give the building's borough and ZIP code and the last digit of a license number, nothing else of the receipt."]) assert.ok(text(section("privacy")).includes(line), line);
});

test("the address goes to the city without its apartment, as Privacy says", async () => {
  const asked = [];
  await askCity("600 W 140th St, Apt 5C", { fetch: async (url) => { asked.push(new URL(url).searchParams.get("text")); return Response.json({ features: [] }); } });
  assert.deepEqual(asked, ["600 W 140th St"]);
});

test("a visitor's own price list: what the about page and Privacy say of it, and that no price is in what a model gets", async () => {
  for (const page of [about, plain]) {
    const said = text(page);
    assert.ok(said.includes("Try your own price list: type your lines, and an AI assistant reads a real city order into them or declines it. The page saves them as a party.json for the contractor template."));
    assert.ok(said.includes("On the page for your own price list your lines, without their prices, and the order go to the AI model the same way, and to nobody else. What you type stays in this browser tab until you close it."));
    assert.equal([.../<main[^]*<\/main>/.exec(page)[0].matchAll(/<a href="price-list\.html">/g)].length, 2);
  }
  // The model gets the profile that partyOf makes of the lines (price-list-read.js), and the page keeps what is typed in the tab alone.
  const { lines } = readRows([{ name: "Kitchens and baths", covers: "cabinets and counters", usd: "183.17" }]);
  assert.doesNotMatch(JSON.stringify(partyOf(lines)), /183/);
  const page = await readFile(new URL("../public/js/price-list.js", import.meta.url), "utf8");
  assert.match(page, /callFor\(list\.party, chosenOrder\(\), now\.model\)/);
  assert.match(page, /sessionStorage\.setItem\(KEPT, /);
  assert.doesNotMatch(page, /localStorage/);
});

test("what others may take is where the about page and the README say it is", async () => {
  const readme = await readmeAndDocs();
  const said = section("for-contractors");
  assert.ok(text(said).includes("Yours to take, under the MIT License: the template, the Accord kit for agreements and receipts on your own site, and the 300 orders with their answer key."));
  for (const folder of ["kit", "data/readings"]) {
    assert.ok(said.includes(`<a href="${config.repoUrl}/tree/main/${folder}">`), folder);
    assert.ok(readme.includes(`(${folder}/README.md)`), folder);
    await readFile(new URL(`../../${folder}/README.md`, import.meta.url));
  }
  assert.match(await readFile(new URL("../../LICENSE", import.meta.url), "utf8"), /^MIT License/);
});

// The build of the calling site stops without the third line: the name on the consent card.
test("Call this site from yours: the three lines to add and the check, with this site's own address, and who answers whom", () => {
  const said = text(section("for-contractors"));
  for (const line of ["Call this site from yours", '"allowed_peers": ["https://mendby.example"]', '"tools": ["https://mendby.example/mendby"]',
    '"link_labels": {"https://mendby.example/mendby": "Mendby"}', "Add these three lines, and tell your agent when to call mendby.",
    "node skills/agentify-website/scripts/check_partner.mjs https://mendby.example/mendby",
    "Their booking window opens only for the sites they name; their servers answer any program."]) assert.ok(said.includes(line), line);
  assert.ok(section("for-contractors").includes(`${config.repoUrl}/tree/main/kit`) && section("for-contractors").includes(`${config.repoUrl}/blob/main/parties/README.md#connect-a-contractor`));
  // A build that is not told its address: the page's script puts in the one it was opened at (about.js).
  assert.match(plain, /<span class="this-site">https:\/\/&lt;this site&gt;<\/span>\/mendby/);
  for (const page of [about, plain]) assert.doesNotMatch(page, /%[A-Z_]+%/);
});

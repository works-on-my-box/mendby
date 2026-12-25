// The about page: what the data does not say, what a tenant can do, what the AI provider sees and how
// another site calls this one. Built as the site is online (with the trial model) and without it.
import { before, test } from "node:test";
import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { buildSite } from "../build.mjs";
import { CITY_PAGES } from "../public/js/nyc-copy.js";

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

test("Is this your home?: whose records these are, 311, the owner's report, who can change a record, what this site has of you, and where to write", () => {
  const home = section("your-home");
  assert.match(home, /<h2 id="home-heading">Is this your home\?<\/h2>/);
  const said = text(home);
  for (const line of ["These records are the city's, not Mendby's. Mendby shows a copy of NYC Open Data and adds the days left and the kind of work.",
    "Not fixed, or a new problem: make a complaint to 311.",
    "The tenant can challenge it by phone, e-mail or mail, as the letter says. Unless the city inspects again, it closes the violation 70 days after the owner's report. Lead paint, and mold of class B or C, are exceptions.",
    "The record is wrong: only HPD can change it. Its Code Enforcement offices are listed by borough on HPD's page.",
    "Mendby has no accounts and keeps nothing about you. It cannot change the city's record.",
    "A sample page answers for the tenant on this site. Nobody who lives at an address shown here was asked anything, and nothing was sent to them.",
    `Write to us: ${config.email}. An issue on GitHub is public: do not put your address in one.`]) assert.ok(said.includes(line), line);
  const links = [...home.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
  assert.deepEqual(links, [CITY_PAGES.complaint, CITY_PAGES.civ14, CITY_PAGES.penalties, "https://www.nyc.gov/site/hpd/contact/borough-service-centers.page",
    `mailto:${config.email}`, config.contact]);
  assert.match(index, /<footer class="wrap site-foot">[^]*<a href="about\.html#your-home">Is this your home\?<\/a>/);
});

test("Real and sample says what the data does not say", () => {
  const said = text(section("real-and-sample"));
  assert.match(said, /What the data does not say/);
  for (const line of ["Anything older. Violations more than 30 days past their correct-by date when the copy was made are not in it",
    "Orders to vacate. The copy holds only violations with a correct-by date, so an order itself is not in it. Where the city wrote that a vacated apartment was lived in again, Mendby says so and plans no visit there. "
      + "For any other apartment, check Repair/Vacate Orders on the building's official page.",
    "Court cases and complaints: only on the city's page.",
    "The correct-by date here is the current one. The city's page shows the original date, so the two differ where the city gave more time.",
    "Mendby checks the number, not the site.", "Mendby does not check who you are either."]) assert.ok(said.includes(line), line);
});

test("How it works says why there is an AI model, and how many calls a full run makes, from the number of contractors", async () => {
  const said = text(section("how-it-works"));
  assert.ok(said.includes("Why an AI model at all. Mendby and a contractor's site never agreed on an API."), said);
  const contractors = (await Promise.all((await readdir(SITES)).map(async (id) => JSON.parse(await readFile(new URL(`${id}/party.json`, SITES), "utf8")))))
    .filter((p) => p.role === "contractor").length;
  assert.equal(contractors, 3);
  assert.ok(said.includes("A full run usually makes eight model calls, and none of them decides anything: three send the requests the code wrote, five read them on the other side."), said);
  assert.match(text(section("real-and-sample")), /Sample: three sample contractors and the tenant's page: /);
  assert.match(text(index), /three sample contractors and a sample tenant page stand in/);
  assert.ok(said.includes("Every model call and every message between the assistants, since the page was loaded, is listed under Chat with the assistant, Developer, with Export JSON; See every call, under the step buttons, opens the list."), said);
});

test("the length of a visit: what a contractor says and signs of it, what the tenant's yes covers, and that one visit is agreed", () => {
  for (const page of [about, plain]) {
    const said = text(page);
    for (const line of ["Get prices without a phone call. Type your limit and ask. Each contractor answers with one price, three visit times, how long the visit takes and whether one visit finishes the work. "
        + "They learn the kind of work, the borough and the deadline, not your limit.",
      "The tenant's page says yes or no to the times that fit, and only to times a contractor has offered, and says the longest visit its yes covers. It gives no list of door times.",
      "Get the earliest visit that works. It is within your limit, it finishes the work by the deadline (or as soon as possible when the deadline has passed), the tenant said yes to that time and to a visit of that length, "
        + "and the contractor's license is valid on that day. If nothing fits, you see what would help, such as how much higher your limit would need to be.",
      "One visit. Mendby agrees a single visit. A contractor whose work needs a later visit too says so in its offer, and Mendby does not take that offer.",
      "Other sites get only its offers: one price, the next three free times, how long a visit takes and when the work is finished.",
      "a sample contractor's server checks that the yes is for that time, for a visit that long and of the same day, and books nothing without it."]) assert.ok(said.includes(line), line);
  }
});

test("Privacy says what the AI provider sees in the steps and in the open chat, in both builds", () => {
  for (const page of [about, plain]) {
    const said = text(page);
    for (const line of ["In the three steps the AI provider sees the kind of work, the borough, the deadline, the visit times, the offer number, the receipt code and the sites' answers.",
      "The steps do not send it the address, the apartment or your limit.",
      "In the open chat it also sees what you type and what the assistant reads for you: the address of the building on the page, up to 25 violations, and the repair on the board with your limit.",
      "What was said in the open chat goes along with your later messages, the steps' too, until you press New chat."]) assert.ok(said.includes(line), line);
  }
  assert.ok(text(about).includes("The same then goes through Mendby's server to OpenRouter, which passes it to a company that hosts the model (in our runs, Alibaba), under their terms."));
});

test("who gets what: every step by itself, the address only the contractor you book, from this site's code", () => {
  for (const page of [about, plain]) {
    const said = text(page);
    for (const line of ["Step 1, each contractor: the kind of work, the borough and the deadline.",
      "Step 2, the tenant's page: the visit times, with the contractors' signed lists of the times they offered. Not the address, the apartment, a price or how long each contractor needs.",
      "Step 3, the contractor you book and no other: the visit time, its own offer number and the receipt code; and, from this site's code and not through the AI model, the address, the apartment, "
        + "the city's number and text of the violation, and the tenant's signed answer: yes to this time, with its answers for the other times you asked about, and the longest visit its yes covers. "
        + "Work on the building itself has no apartment and no tenant's answer to send.",
      "step 3's with the address too: the card that opens the contractor's window then says what it gets.",
      "No step sends your limit to a partner, or one contractor's price to another. If the assistant rewords a step's request, the site sends its own text instead.",
      "The sample contractors store neither them nor the address.",
      "The contractor you book, and only that one, gets the address, the city's number and text of the violation and the tenant's signed answer.",
      "the contractor you book gets its hash, and of what is on it only what step 3 sends.",
      "The booking that the contractor's site signs holds the visit, the price, the license number, the address, the apartment, the violation's number and the receipt's hash — no names or phone numbers."]) assert.ok(said.includes(line), line);
    assert.doesNotMatch(said, /nothing is sent\. The three steps|only its hash goes to the contractor|exactly the text on its card/);
  }
});

test("Privacy says that the board's answers stay in the tab, and what a page loaded again reads", () => {
  assert.ok(text(section("privacy")).includes("Your limit, the violation and the answers on the board stay in this browser tab until you close it or plan another repair, so that changing the AI connection does not lose them. "
    + "When the page loads again it checks them again and, for that, reads the public key file of each site that had answered."));
});

test("Call this site from yours: the address, the two lines to add and the check, with this site's own address", () => {
  const said = text(section("for-contractors"));
  for (const line of ["Call this site from yours", "https://mendby.example/mendby", '"allowed_peers": ["https://mendby.example"]', '"tools": ["https://mendby.example/mendby"]',
    "node skills/agentify-website/scripts/check_partner.mjs https://mendby.example/mendby"]) assert.ok(said.includes(line), line);
  assert.ok(section("for-contractors").includes(`${config.repoUrl}/tree/main/kit`) && section("for-contractors").includes(`${config.repoUrl}/blob/main/parties/README.md#connect-a-contractor`));
  // A build that is not told its address: the page's script puts in the one it was opened at (about.js).
  assert.match(plain, /<span class="this-site">https:\/\/&lt;this site&gt;<\/span>\/mendby/);
  for (const page of [about, plain]) assert.doesNotMatch(page, /%[A-Z_]+%/);
});

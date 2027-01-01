// Builds the main site: site/public with the product name from site.config.json filled in,
// the dictionaries and the example run from data/ served as data/, the Accord code the page
// runs, the receipt check page (verify/, the site's page around the kit's check), the agent
// network and its manifest, and, with
// --runtime, the agentic-web browser runtime.
//
//   node site/build.mjs [--out dist/site] [--copy dist/copy] [--copy-url copy/]
//                       [--runtime runtime] [--partners id=origin,id=origin,...]
//                       [--site-model https://<this site>/api/model]
//                       [--outside-sample https://<a contractor's site that is not on the list>]
//
// --copy places a copy built by copy/build_copy.py next to the page as copy/ (for a local
// run); online the copy has its own address, given as --copy-url (a page on this computer
// also takes ?copy=<address on this computer>). --partners gives each party site's origin
// (default: the local ports below, or the address in a party's own site field); the parties
// themselves come from parties/sites/*/party.json.
//
// --site-model gives the address of the site's trial model, the functions in functions/api/model/
// (lib/site-model.js): until the visitor connects an AI provider, the assistant runs there on a
// small model the site pays for, with the key in the function's secret SITE_MODEL_KEY. The
// manifest then names that address as its default router, paid for by the site
// (llm_router.publisher_funded), and the about page says so. How many calls one visitor may make there
// is counted in the function's D1 database COUNTS (lib/counts.js), and so is how often the site is opened
// and used (functions/api/visits.js); without the database nothing is counted. Without --site-model the
// site runs only on the visitor's own AI provider and counts nothing.
//
// any-site.html asks a site that is not on the list for a price (public/js/any-site-ask.js). It has an agent network and a manifest of
// its own in outside/, a policy of its own, and with --site-model a trial model of its own next to the first one, the functions in
// functions/api/outside-model/ with the key in OUTSIDE_MODEL_KEY. --outside-sample is the site that the page offers for a first try
// (default: OUTSIDE_SAMPLE below; parties/outside/ has its files).
//
// The result is laid out like the party sites: <out>/public is the site and, with
// --site-model, <out>/functions and <out>/lib are its functions; serve it with
//   node parties/serve.mjs <out> --port 18080 [--env SITE_MODEL_KEY,SITE_MODEL_UPSTREAM]

import { cp, mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { DEMO_TAG, isOrigin } from "../parties/build.mjs";
import { MAX_ORDER } from "../parties/lib/offer-line.js";
import { MAX_WINDOWS } from "../parties/lib/tenant.js";
import { network as contractorNetwork, offerAction } from "../parties/templates/contractor/network.mjs";
import { DAY_CALLS, MINUTE_CALLS, OUTSIDE_LIMITS } from "./lib/counts.js";
import { day } from "../parties/lib/when.js";
import { filmOf, stageHtml } from "./lib/film.mjs";
import { inShortHtml } from "./lib/in-short.mjs";
import { MODEL_LABEL } from "./lib/site-model.js";
import { network } from "./network.mjs";
import { CHECKER, OUTSIDE_NETWORK, outsideNetwork } from "./outside-network.mjs";
import { MAX_ROWS } from "./public/js/open-violations.js";
import { partyOf } from "./public/js/price-list-party.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, "..");
export const LOCAL_PARTNERS = {
  larkspur: "http://localhost:18081",
  thriftwell: "http://localhost:18082",
  tamarack: "http://localhost:18084",
  "tenant-door": "http://[::1]:18083",
};
// A contractor's site of the public template that is on no list of this site (parties/outside/).
const OUTSIDE_SAMPLE = "https://sample-fernhill.pages.dev";
// The runtime asks at most this many other sites in one message, and step 1 asks every contractor.
const MAX_CONTRACTORS = 4;
const COUNTS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven"];
// A full run: this site's assistant sends each of the three steps' requests in one model call, and the
// assistant of each contractor in step 1, of the tenant's page in step 2 and of the chosen contractor
// in step 3 reads its request in one. Some models take up to two calls more to send them: one asks the
// contractors one by one, another asks a site first that the step does not name.
const SENDING_CALLS = [3, 5];
const readingCalls = (contractors) => contractors + 2;
const range = (from, to) => `${COUNTS[from]} to ${COUNTS[to]}`;
// What more there is to say of a real company whose booking here is a demo, under DEMO_TAG next to its name.
const demoHint = (name) => `A real company. ${name} runs this page for it, and a booking is not sent to it`;
const namesOf = (names) => names.map((name, i, all) => (!i ? name : `${i === all.length - 1 ? " and " : ", "}${name}`)).join("");
// What the tenant's page calls itself at its top (parties/templates/tenant/public/index.html).
const TENANT_PAGE = "Door times";
const AGENT_TOOLS = ["open_violations", "get_case"];
const PROTOCOL = "nsdeploy";
// The pages whose visits are counted (lib/counts.js), and where the script that tells of them is from there.
const COUNTED_PAGES = { "index.html": "js/visits.js", "verify/index.html": "../js/visits.js" };
// The contractor of a visitor's own price list (price-list.html), before there is a line on it.
const VISITOR = partyOf([]).party;

export async function buildSite({ out, copy = null, copyUrl = "copy/", runtime = null, partnerOrigins = LOCAL_PARTNERS, siteModel = null, outsideSample = OUTSIDE_SAMPLE, checker = CHECKER }) {
  const { name, repoUrl, contact, email } = checkConfig(JSON.parse(await readFile(path.join(ROOT, "site.config.json"), "utf8")));
  const modelUrl = siteModel ? siteModel.replace(/\/+$/, "") : null;
  if (modelUrl && !/^(https:\/\/|http:\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?\/)[^"<>&\\`$\s]+$/.test(modelUrl)) {
    throw new Error("--site-model must be an https: address (or http: on this computer), such as https://<this site>/api/model");
  }
  if (!isOrigin(outsideSample)) throw new Error(`--outside-sample must be https://<host>, or http:// on this computer, with no path: ${outsideSample}`);
  // api/outside-model, next to api/model.
  const outsideUrl = modelUrl && new URL("outside-model", modelUrl).href;
  // A build without the trial model must not keep the functions of an earlier build with it.
  if (!modelUrl && await stat(path.join(out, "functions")).then(() => true, () => false)) {
    throw new Error(`${out} has functions/ from an earlier build with --site-model. Remove functions/ and lib/ and build again.`);
  }
  const partners = await readPartners(partnerOrigins);
  const contractors = partners.filter((p) => p.role === "contractor");
  const samples = contractors.filter((p) => p.sample).length;
  const reading = readingCalls(contractors.length);
  // The first screen's one order comes out of the recorded run, and the numbers under it out of the count of 300 orders: never typed into the page.
  const dataOf = async (file) => JSON.parse(await readFile(path.join(ROOT, "data", file), "utf8"));
  const readings = await dataOf("readings/result.json");
  const record = await dataOf("example-run.json");
  const { right, of } = readings.assistants;
  const sampleContractors = `${COUNTS[samples]} sample contractor${samples === 1 ? "" : "s"}`;
  // The real companies among the contractors whose booking is a demo (demoBooking in party.json). With none the pages say of them nothing.
  const demos = contractors.filter((p) => p.demoBooking).map((p) => p.name);
  const [demoNames, isDemo] = [namesOf(demos), demos.length === 1 ? "is a real company" : "are real companies"];
  const links = {
    "%STAGE%": stageHtml(filmOf(record, partners), name),
    "%IN_SHORT%": inShortHtml({ record, partners, name, model: record.model.label, samples: sampleContractors, demos: demoNames }),
    "%WHO_PRICES%": `${sampleContractors}${demos.length ? ` and ${demoNames} (${DEMO_TAG})` : ""}`,
    "%RUNS_ON%": demos.length ? `The visit itself is a demo: with sample contractors, and with ${demoNames} (${DEMO_TAG}), who ${demos.length === 1 ? "is" : "are"} sent nothing.` : "The visit itself runs on sample contractors until real ones connect.",
    "%DEMO_IN_SANDBOX%": demos.length ? ` ${demoNames}: ${DEMO_TAG}. ${name} runs that page, and nothing is sent to the company.` : "",
    "%DEMO_COMPANIES%": demos.length ? `\n    <p id="demo-companies"><b>Real company, demo booking:</b> ${demoNames} ${isDemo}. The name, the license number and the price list are the company's. ${name} runs the page that answers for it and holds that page's key, so the company itself has signed nothing. `
      + "A booking there is a demo: nothing is sent to the company, and nobody comes.</p>" : "",
    "%BRAND%": brand("./", name),
    "%MODEL_LABEL%": MODEL_LABEL,
    "%RECORDED_ON%": day(record.asOf, { year: true }),
    "%READ_RIGHT%": String(right),
    "%READ_WRONG%": String(of - right),
    "%READ_BY_WORDS%": String(readings.wordMatching.right),
    "%READ_OF%": String(of),
    "%SAMPLE_CONTRACTORS%": sampleContractors,
    "%MODEL_CALLS%": range(...SENDING_CALLS.map((n) => n + reading)),
    "%SENDING_CALLS%": range(...SENDING_CALLS),
    "%READING_CALLS%": COUNTS[reading],
    "%SIDES%": sidesList(name, partners),
    ...trialTexts(name, Boolean(modelUrl)),
    "%SOURCE_LINK%": ` · <a href="${repoUrl}">Source</a>`,
    "%CONTACT_LINK%": ` · <a href="${contact}">Contact</a>`,
    "%MAX_WINDOWS%": String(MAX_WINDOWS),
    "%CHECKER%": checker.name,
    "%REPO%": repoUrl,
    "%CONTACT%": contact,
    "%EMAIL%": email,
    // This site's own address, for those who call it. Only a build with the trial model is told it; the
    // about page puts the address it was opened at in its place (about.js).
    "%SITE%": modelUrl ? new URL(modelUrl).origin : "https://&lt;this site&gt;",
    "%SOURCE_SECTION%": `<section id="source" aria-labelledby="source-heading"><h2 id="source-heading">Source · Contact</h2>`
      + `<p>Source: <a href="${repoUrl}">${repoUrl}</a></p><p>Contact: <a href="${contact}">${contact.replace(/^mailto:/, "")}</a></p><p>Made by Oleg Naryzhnykh.</p></section>`,
  };
  const networkName = name.toLowerCase().replace(/[^a-z0-9]+/g, "_");
  const pub = path.join(out, "public");
  const put = async (rel, text) => {
    await mkdir(path.dirname(path.join(pub, rel)), { recursive: true });
    await writeFile(path.join(pub, rel), text);
  };
  const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

  await mkdir(pub, { recursive: true });
  await cp(path.join(HERE, "public"), pub, { recursive: true });
  for (const file of ["index.html", "about.html", "price-list.html", "license.html", "any-site.html", "404.html", "verify/index.html", "_headers", "_redirects"]) {
    let text = (await readFile(path.join(pub, file), "utf8")).replaceAll("%TOPBAR%", () => topbar(file)).replaceAll("%NAME%", name).replaceAll("%NETWORK%", networkName);
    for (const [mark, html] of Object.entries(links)) text = text.replaceAll(mark, () => html);
    // The count of visits needs the functions.
    if (modelUrl && COUNTED_PAGES[file]) text = text.replace("</body>", `<script type="module" src="${COUNTED_PAGES[file]}"></script>\n</body>`);
    await writeFile(path.join(pub, file), text);
  }
  // The dictionaries, and the example run: a real run of the three steps, recorded by
  // scenario/run.mjs --record, that the board plays when no model can run the steps.
  for (const file of ["status-map.json", "work-types.json", "street-aliases.json", "example-run.json"]) {
    await cp(path.join(ROOT, "data", file), path.join(pub, "data", file));
  }
  await cp(path.join(ROOT, "parties", "sample-register.json"), path.join(pub, "data", "sample-register.json"));
  for (const file of await readdir(path.join(ROOT, "accord"))) {
    if (file.endsWith(".js")) {
      await cp(path.join(ROOT, "accord", file), path.join(pub, "accord", file));
      await cp(path.join(ROOT, "accord", file), path.join(pub, "verify", "accord", file));
    }
  }
  // The receipt check page, verify/: the site's own page (public/verify/index.html) around the
  // kit's check (kit/verify/check.js). A receipt's "Check this receipt" opens it with that
  // receipt in the address's fragment, which is never sent to a server.
  await cp(path.join(ROOT, "kit", "verify", "check.js"), path.join(pub, "verify", "check.js"));
  await cp(path.join(pub, "js", "place.js"), path.join(pub, "verify", "place.js"));
  for (const file of ["sample-receipt.json", "sample-receipt.sha256", "sample-keys.json"]) await cp(path.join(ROOT, "kit", "examples", file), path.join(pub, "verify", file));
  for (const file of ["offer-line.js", "answer-line.js", "when.js"]) await cp(path.join(ROOT, "parties", "lib", file), path.join(pub, "js", file));
  await cp(path.join(ROOT, "kit", "plain.js"), path.join(pub, "js", "plain.js"));
  // For the visitor's own price list (js/price-list-read.js): the rules of a contractor's assistant and its action for an
  // offer, from the contractor template's own files.
  await cp(path.join(ROOT, "parties", "lib"), path.join(pub, "parties", "lib"), { recursive: true });
  await cp(path.join(ROOT, "parties", "templates", "contractor", "network.mjs"), path.join(pub, "parties", "templates", "contractor", "network.mjs"));
  await put("js/contractor-offers.js", await visitorOffers());
  if (copy) await cp(path.resolve(copy), path.join(pub, "copy"), { recursive: true });
  if (runtime) await cp(path.resolve(runtime), path.join(pub, "runtime"), { recursive: true });

  await put("_headers", (await readFile(path.join(pub, "_headers"), "utf8")).replaceAll("%PAGE_CSP%", pagePolicy(partners)).replaceAll("%ANY_SITE_CSP%", anySitePolicy(partners)));
  await put("js/site-config.js", "// Written by site/build.mjs: where the copy is and which party sites this site asks.\n"
    + `export const DEMO_TAG = ${JSON.stringify(DEMO_TAG)}; // of a real company whose booking here is a demo: demoBooking of PARTNERS\nexport const SITE_NAME = ${JSON.stringify(name)};\nexport const COPY_BASE = ${JSON.stringify(copyUrl)};\nexport const PARTNERS = ${JSON.stringify(partners, null, 2)};\n`
    + `export const SITE_MODEL = ${JSON.stringify(modelUrl ? { label: MODEL_LABEL, status: `${modelUrl}/status` } : null)};\n`
    + "// For any-site.html: the trial model of other sites' assistants with one visitor's calls a day and a minute, and a site to try first.\n"
    + `export const OUTSIDE_MODEL = ${JSON.stringify(outsideUrl ? { status: `${outsideUrl}/status`, day: OUTSIDE_LIMITS.day, minute: OUTSIDE_LIMITS.minute } : null)};\n`
    + `export const OUTSIDE_SAMPLE = ${JSON.stringify(outsideSample)};\n`
    + `export const CHECKER = ${JSON.stringify(checker)}; // whom that page asks about a site, before the site is asked\n`);

  const net = network({ name, networkName, partners });
  if (modelUrl) {
    await cp(path.join(HERE, "functions"), path.join(out, "functions"), { recursive: true });
    // Without what only this build runs (lib/*.mjs).
    await cp(path.join(HERE, "lib"), path.join(out, "lib"), { recursive: true, filter: (file) => !file.endsWith(".mjs") });
    await writeFile(path.join(out, "lib", "site-model.json"), json({ name, agents: await agentStarts(net) }));
  }
  await put(`${networkName}.network.json`, json(net));
  await put(`${networkName}.hocon`, `# ${name} assistant. Written by site/build.mjs from site/network.mjs; JSON is valid HOCON.\n${json(net)}`);
  const front = net.tools[0].name;
  const peers = [...new Set(partners.map((p) => new URL(p.url).origin))];
  const checkerOrigin = new URL(checker.page).origin;
  const manifest = {
    brand: `${name} Assistant`,
    networks: [{ name: networkName, front_man: front, hocon: `./${networkName}.network.json`,
      description: net.metadata.description, tags: ["agentified-website"], sample_queries: net.metadata.sample_queries }],
    llm_router: modelUrl
      ? { base_url: modelUrl, mock: false, publisher_funded: true, byok_router: "https://api.otari.ai/api/v1" }
      : { base_url: "https://api.otari.ai/api/v1", mock: false, byok_router: "https://api.otari.ai/api/v1" },
    allowed_peers: [...peers, checkerOrigin],
    peer_policy: { mode: "closed", deny_origins: [], note: `Calls the partner sites in allowed_peers after the visitor agrees, plus page-local actions. On /any-site, and after the visitor agrees there too, ${checker.name} checks a site's agent files, and any other site is asked for a price.` },
    agent_mcp: { protocol: `${PROTOCOL}-agent-mcp/v1`, network: networkName, front_man: front, available: false,
      reason: "This is a static bundle; a public MCP facade requires an application host." },
    theme: { primary: "#0a3d2e" },
    linking: { protocol: `${PROTOCOL}-link/v1`,
      exports: [{ network: networkName, front_man: front, aliases: [networkName, front], url: networkName }],
      imports: [], link_updates: { mode: "browser-local" } },
    deployment: { mode: "static", self_contained_runtime: true, browser_mock: false, direct_byok: true,
      direct_mcp_requires_cors: true, public_mcp_facade: false },
    actions: { version: 1, module: "./site-actions.js", bridge: "./bridge/action-bridge.html", agentTools: AGENT_TOOLS },
  };
  await put("agent-manifest.json", json(manifest));
  // The page any-site.html as a caller of its own: any site but this one and the ones on the list, which the board asks.
  const desk = outsideNetwork({ name, checker });
  await put(`outside/${OUTSIDE_NETWORK}.network.json`, json(desk));
  await put("outside/links.json", json({ version: 1, networks: { [OUTSIDE_NETWORK]: {} } }));
  await put("outside/agent-manifest.json", json({
    brand: `${name}, any contractor's site`,
    networks: [{ name: OUTSIDE_NETWORK, front_man: desk.tools[0].name, hocon: `./${OUTSIDE_NETWORK}.network.json`, description: desk.metadata.description, sample_queries: desk.metadata.sample_queries }],
    llm_router: { ...manifest.llm_router, ...(outsideUrl ? { base_url: outsideUrl } : {}) },
    allowed_peers: [checkerOrigin],
    peer_policy: { mode: "open", deny_origins: [...(outsideUrl ? [new URL(outsideUrl).origin] : []), ...peers],
      note: `Asks the one site whose address the visitor typed, after the visitor agrees: its read-only actions alone, and none of its own code or other servers. ${checker.name} gets that address to check, and nothing else, after the visitor agrees to that.` },
  }));
  await put("links.json", json({ version: 1, networks: { [networkName]: {} } }));
  await put("agent-mcp.json", json(manifest.agent_mcp));
  await put(`.well-known/${PROTOCOL}.json`, json(manifest.linking));
  await put(`.well-known/${PROTOCOL}-agent.json`, json(manifest.agent_mcp));
  await put("bridge/agent-manifest.json", json({ networks: [{ name: networkName }], actions: { version: 1, module: "./bridge-actions.js" } }));
  await writeFile(path.join(out, "package.json"), json({ private: true, type: "module" }));
  return { out: path.resolve(out), name, network: networkName, partners, copy: Boolean(copy), runtime: Boolean(runtime), siteModel: modelUrl };
}

// site.config.json: the product's name, where its source is (repoUrl) and how to reach the people
// behind it: in public (contact) and by mail (email), for those who must not put an address on a
// public page. The pages show all four, so a build without one of them stops.
export function checkConfig({ name, repoUrl, contact, email }) {
  if (!name || /["<>&\\`$]/.test(name)) throw new Error("site.config.json: a plain product name is needed");
  for (const [key, value] of Object.entries({ repoUrl, contact })) {
    if (!/^(https:\/\/|mailto:)[^"<>&\\`$\s]+$/.test(value ?? "")) throw new Error(`site.config.json: ${key} is needed, an https: or mailto: address`);
  }
  if (!/^[\w.+-]+@[\w-]+(\.[\w-]+)+$/.test(email ?? "")) throw new Error("site.config.json: email is needed, a mail address such as desk@example.org");
  return { name, repoUrl, contact, email };
}

// The site's sign and name, the link to its first page: in the bar of every page, and in the bar of the working screen.
const brand = (href, name) => `<a class="brand" href="${href}"><svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" d="M12 1.5 1.5 10.4V22a.8.8 0 0 0 .8.8h19.4a.8.8 0 0 0 .8-.8V10.4z"/><path class="tick" d="m7.2 14.6 3.4 3.4 6.4-7"/></svg>${name}</a>`;

// The bar at the top of every page. On the first one, also what the assistant runs on now, one of three lines by body[data-key]
// (js/access.js), and the way to its settings (js/face.js).
function topbar(file) {
  const up = { "verify/index.html": "../", "404.html": "/" }[file] ?? "";
  const links = [["about.html", "How it works"], ["price-list.html", "For contractors"], ["verify/", "Check a receipt"]]
    .map(([href, words]) => `<a href="${up}${href}"${file.replace(/index\.html$/, "") === href ? ' aria-current="page"' : ""}>${words}</a>`);
  const assistant = `
    <p class="live"><span data-for="trial">AI model ready: ${MODEL_LABEL}. No API key needed.</span><span data-for="set">Your AI provider is connected.</span><span data-for="needed">No AI model connected yet.</span></p>
    <button type="button" id="top-settings">AI model settings</button>`;
  return `<header class="topbar">
  <div class="wrap topbar-in">
    ${brand(up || "./", "%NAME%")}
    <nav class="topnav" aria-label="%NAME%">${links.join("")}</nav>${file === "index.html" ? assistant : ""}
  </div>
</header>`;
}

// The list above the board: the owner's side, which is this site, and the site of every contractor
// and of the tenant, each opened in a new tab, because a deal on the board lives in the page. #from-main tells a sample's page that the main site stays open in its own tab
// (parties/build.mjs, sidesLine). A contractor's name comes from its own party file.
function sidesList(name, partners) {
  const escaped = (text) => text.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);
  const link = (p) => {
    const [who, hint] = p.role === "tenant" ? [`<b>Tenant</b> ${TENANT_PAGE}`, `A sample page in ${name}'s partner sandbox, not a real household`]
      : [`<b>Contractor</b> ${escaped(p.name.replace(/^Sample /, ""))}`, p.demoBooking ? demoHint(name) : `A sample site in ${name}'s partner sandbox, not a real company`];
    return `<li><a class="side" href="${p.page}#from-main" target="_blank" rel="noopener">${who} `
      + `${p.sample || p.demoBooking ? `<span class="party-tag" title="${hint}">${p.sample ? "sample" : DEMO_TAG}</span>` : ""}`
      + '<span class="new-tab" aria-hidden="true">↗</span><span class="vh"> (opens in a new tab)</span></a></li>';
  };
  const of = (role) => partners.filter((p) => p.role === role).map(link);
  return `<nav id="sides" class="sides" aria-labelledby="sides-label">
    <p id="sides-label" class="sides-label">Three sides of a repair visit, each on its own site</p>
    <ul>
      ${[`<li><span class="side" aria-current="page"><b>Owner</b> ${name}, this site</span></li>`, ...of("contractor"), ...of("tenant")].join("\n      ")}
    </ul>
  </nav>`;
}

// What the about page says about the model. With the trial model the site pays for, where the
// visitor's messages go without a provider of their own; without it, as before.
function trialTexts(name, trial) {
  // What a model call has in it. The steps' messages are the code's (repair.stepMessage); in the open chat
  // the assistant may read an address (open_violations) and the board (get_case), and the runtime sends
  // the conversation so far with every later message.
  const sees = "      <li>In the three steps the AI provider sees the city's order, the borough, the deadline, the visit times, the offer number, the receipt code and the sites' answers. "
    + "The steps do not send it the address, the apartment or your limit. In the open chat it also sees what you type and what the assistant reads for you: "
    + `the address of the building on the page, up to ${MAX_ROWS} violations, and the repair on the board with your limit. `
    + "What was said in the open chat goes along with your later messages, the steps' too, until you press New chat. The provider handles all of it under its own terms.</li>\n"
    + `      <li>Ask any contractor's site sends the request on its card to the site whose address you type, after your Allow. That site's assistant runs in your browser on your AI provider${trial
      ? `, or on ${name}'s trial model for outside sites, the same way as below: up to ${OUTSIDE_LIMITS.day} calls a day and ${OUTSIDE_LIMITS.minute} a minute from one internet address, counted apart` : ""}. ${name} keeps nothing of the answer.</li>`;
  if (!trial) {
    return {
      "%MODEL_HOW%": `<p>The assistant runs on the AI provider you connect. ${name} has no AI model of its own.</p>`,
      "%MODEL_PRIVACY%": `<li>The assistant runs in your browser on the AI provider you connect. Your key is kept in this browser and sent only to that provider.</li>\n${sees}`,
      "%RECEIPT_PRIVACY%": receiptWords(name),
    };
  }
  return {
    "%MODEL_HOW%": `<p>Before you connect anything, the assistant runs on a trial model that ${name} pays for: ${MODEL_LABEL}, through OpenRouter, with a small daily allowance shared by all visitors. `
      + "To use your own AI provider, sign in to Otari or OpenRouter, or paste a key of another provider with an OpenAI-compatible API. "
      + `${name} trains and hosts no AI model of its own.</p>`,
    "%MODEL_PRIVACY%": "<li>With your own AI provider connected, the assistant runs in your browser on that provider. "
      + `Your key is kept in this browser and sent only to that provider, never to ${name}'s server.</li>\n${sees}\n`
      + `      <li>Until you connect a provider, the assistant uses ${name}'s trial model. The same then goes through ${name}'s server, which keeps no copy and no log of it, to OpenRouter, `
      + "which passes it to a company that hosts the model (in our runs, Alibaba), under their terms.</li>\n"
      // What lib/counts.js stores and for how long. D1 can bring a database back as it was in the last 7 days.
      + `      <li>So that one visitor does not use up the day's allowance, the server counts the trial model's calls: up to ${DAY_CALLS} a day and ${MINUTE_CALLS} a minute from one internet address. `
      + "It stores no address, only a code made from it and a random number of the day, the number of calls and the minute of the last one. "
      + "The first use of the trial model on a later day deletes them. Cloudflare, which hosts the database, can still bring back what was in it in the last 7 days.</li>\n"
      + "      <li>The server also counts, with nothing about who, how many times a day the main page is opened, Plan the repair is pressed, a visit is booked and the receipt check is opened.</li>",
    "%RECEIPT_PRIVACY%": receiptWords(name),
  };
}

// What the receipt and the signed booking hold, and where they go.
function receiptWords(name) {
  return "<li>A receipt holds the address, the violation, the offers within your limit, or no dearer than the one you took, the tenant's yes and no, and the picked visit — no names or phone numbers. "
    + "It leaves your limit out, but shows that the limit is at least the dearest price on it. "
    + `${name} does not store it. The contractor you book gets its hash, and of what is on it only what a booking sends. `
    + "The assistant sees its hash and the picked visit, not the receipt itself.</li>\n"
    + "      <li>The booking that the contractor's site signs holds the visit, the price, the license number, the address, the apartment, the violation's number and the receipt's hash — no names or phone numbers. "
    + "Check this receipt opens the check page with the receipt and the booking in the part of its address that a browser does not send to any server.</li>";
}

// The contractor template's js/offers.js, filled in as the build of a contractor's site fills it (fill in parties/build.mjs),
// with no line on its price list: the page puts in the ones that the visitor types.
async function visitorOffers() {
  const { name, trade, borough, correctBy } = offerAction(VISITOR);
  const values = { offerAction: name, offerTrade: trade, offerBorough: borough, offerCorrectBy: correctBy, maxOrder: String(MAX_ORDER),
    tradesJson: "[]", tradeNamesJson: "{}", tradeHelpJson: '""', boroughsJson: JSON.stringify(VISITOR.boroughs) };
  const text = await readFile(path.join(ROOT, "parties", "templates", "contractor", "public", "js", "offers.js"), "utf8");
  return text.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    if (!(key in values)) throw new Error(`The contractor template's js/offers.js: no value for {{${key}}}`);
    return values[key];
  });
}

// The first sentence of the rules of every agent this page runs (its own network's, that of a visitor's own price list and
// its partners'), as the runtime puts them at the start of the system message: the trial model
// answers only these agents.
async function agentStarts(net) {
  const nets = [net, contractorNetwork(VISITOR)];
  for (const id of (await readdir(path.join(ROOT, "parties", "sites"))).sort()) {
    const party = JSON.parse(await readFile(path.join(ROOT, "parties", "sites", id, "party.json"), "utf8"));
    const { network: partyNetwork } = await import(pathToFileURL(path.join(ROOT, "parties", "templates", party.role, "network.mjs")).href);
    nets.push(partyNetwork(party));
  }
  const starts = [];
  for (const n of nets) {
    const strings = n.commondefs?.replacement_strings ?? {};
    for (const agent of n.tools) {
      if (!agent.instructions) continue;
      const rules = agent.instructions.replace(/\{([A-Za-z0-9_]+)\}/g, (m, key) => strings[key] ?? m).trim();
      starts.push(/^.+?\.(?=\s|$)/.exec(rules)?.[0] ?? rules.split("\n")[0]);
    }
  }
  return [...new Set(starts)];
}

// The party sites this site asks, from their public profiles: never their private terms.
async function readPartners(origins) {
  const partners = [];
  for (const id of (await readdir(path.join(ROOT, "parties", "sites"))).sort()) {
    const party = JSON.parse(await readFile(path.join(ROOT, "parties", "sites", id, "party.json"), "utf8"));
    const origin = origins[id] ?? party.site;
    if (!origin) throw new Error(`No origin for the party site "${id}": give it with --partners ${id}=<origin>, next to the addresses of all the others`);
    if (!isOrigin(origin.replace(/\/$/, ""))) throw new Error(`The address of "${id}" must be https://<host>, or http:// on this computer, with no path: ${origin}`);
    const base = origin.replace(/\/?$/, "/");
    partners.push({
      id, role: party.role, name: party.name, ...(party.sample ? { sample: true } : {}), ...(party.demoBooking ? { demoBooking: true } : {}), network: party.network, tool: party.network,
      url: `${base}${party.network}`, page: base,
      ...(party.role === "contractor" ? { offerPrefix: party.offerPrefix, licence: party.licence } : {}),
      ...(party.site ? { doorKey: party.knownKeys?.[0] } : {}),
    });
  }
  // The assistant's tool for a partner is named by its network, its answers are told apart by its
  // address, and an offer's contractor is found by its prefix: a copied party.json that keeps one of
  // them would answer for another party.
  const contractors = partners.filter((p) => p.role === "contractor");
  for (const [field, list] of [["network", partners], ["page", partners], ["offerPrefix", contractors]]) {
    const twice = list.find((p, i) => list.findIndex((q) => q[field] === p[field]) !== i);
    if (twice) throw new Error(`${twice.id}: ${field} "${twice[field]}" is another party's: each needs its own`);
  }
  if (contractors.length > MAX_CONTRACTORS) throw new Error(`${contractors.length} contractors in parties/sites: one message asks at most ${MAX_CONTRACTORS}`);
  return partners;
}

// The Content-Security-Policy of the site's own pages (index, about, verify/), for _headers:
// scripts only from this site's files, and Trusted Types for every HTML a script writes, from
// the runtime's policy (agentify-website) or the page's own (site-page); styles from this site
// and inline, as the runtime's chat sets its own; the visitor's AI provider at any https:
// address, or a model server on the visitor's computer; frames only of this site and of the
// partner sites it asks (a partner's actions run in a hidden frame on that partner's site); no
// plugins, no <base>, and no other site may frame these pages. A partner origin a policy cannot
// name, an IPv6 address on this computer, is allowed by its scheme.
export function pagePolicy(partners) {
  const peers = [...new Set(partners.map((p) => {
    const url = new URL(p.url);
    return url.hostname.startsWith("[") ? url.protocol : url.origin;
  }))].join(" ");
  return [
    "default-src 'self'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    `connect-src 'self' https: http://localhost:* http://127.0.0.1:* ${peers}`,
    "img-src 'self' data:",
    `frame-src 'self' ${peers}`,
    "object-src 'none'",
    "base-uri 'none'",
    "frame-ancestors 'none'",
    "require-trusted-types-for 'script'",
    "trusted-types agentify-website site-page",
  ].join("; ");
}

// The same for any-site.html, whose frame is of the site that the visitor typed: any https: one, or one on this computer.
export const anySitePolicy = (partners) => pagePolicy(partners).replace(/frame-src [^;]*/, "frame-src 'self' https: http://localhost:* http://127.0.0.1:*");

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const option = (flag, fallback) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : fallback);
  const given = option("--partners", null);
  const partnerOrigins = given ? Object.fromEntries(given.split(",").map((s) => s.trim().split("="))) : LOCAL_PARTNERS;
  const built = await buildSite({
    out: option("--out", path.join(ROOT, "dist/site")),
    copy: option("--copy", null),
    copyUrl: option("--copy-url", "copy/"),
    runtime: option("--runtime", null),
    partnerOrigins,
    siteModel: option("--site-model", null),
    outsideSample: option("--outside-sample", undefined),
  });
  console.log(`${built.name}: ${built.out}${built.copy ? " (with the copy)" : ""}${built.runtime ? " (with the runtime)" : ""}`
    + `${built.siteModel ? ` (with the trial model at ${built.siteModel})` : ""}`);
}

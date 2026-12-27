// How often is a city order read into the right line of a contractor's price list? 300 orders drawn at random from the
// copy of the city's data, on each of the three price lists: by plain word matching, and by the assistants on the
// contractors' sites. An order counts only when all three lines are right.
//
//   node scenario/readings.mjs                                      word matching, and the recorded answers of the assistants if there are any
//   OPENROUTER_API_KEY=... node scenario/readings.mjs               the assistants too, asked now: 900 model calls or a few more, about $0.30
//       [--out dist/readings] [--model-key-env NAME] [--model-upstream URL] [--parallel 6] [--max-usd 0.50]
//   [--sample data/readings/sample-300.json] [--key data/readings/key-300.json]    another sample with its key
//
//   node scenario/readings.mjs --draw [--copy dist/copy]            draws the sample; when it is there, checks that it is the same
//   node scenario/readings.mjs --join MARKING MARKING               joins two markings of the sample into the key
//
// The order of the work: the price lists, then the sample, then the key (data/readings/rules.md), then a run. With no key
// nothing is run, word matching neither, so that there is no answer to see while the key is written. The key belongs to one
// sample and to the price lists as they were: when either has changed, nothing is run.
//
// The assistants are asked as in step 1 on the board, by the same code and with no copy of any text: the sites are built and
// served here (site/build.mjs, parties/build.mjs), the runtime reads each contractor's network from its site and runs its
// assistant on the site's trial model (site/lib/site-model.js), the request is the board's own, the contractor's action
// asks the contractor's server, and what comes back is taken as the board takes it (repair.js): an offer counts by its line,
// with a good signature and for the borough, the date and the order asked. So an answer that is on no line of the price list,
// or that names another date, counts as the site counts it: no offer. Two things are not as in a browser: the
// contractor's action runs here and not in a hidden frame, and this site's own assistant, which only passes the request on, is left out.
//
// Every pair of an order and a price list is asked once. When the provider refuses, or its answer breaks off, that is no
// reading: the pair is asked again, and after a few times left open. Each pair's request to the model and its answer, as they
// came, are kept in <out>/raw/, so the same command goes on where a run has stopped. The model's key stays in this process.
//
// Exit code: 0 done, 1 the sample is another one, 2 not started, 3 stopped before every pair had its answer.
import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildParties } from "../parties/build.mjs";
import { tradeName } from "../parties/lib/contractor.js";
import { startSite } from "../parties/serve.mjs";
import { buildSite } from "../site/build.mjs";
import { MODEL, UPSTREAM, chat } from "../site/lib/site-model.js";
import { BORO_NAMES, NycCopy, nyToday } from "../site/public/js/nyc-copy.js";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SEED = 20261227;
const SIZE = 300;
export const SIDES = ["larkspur", "tamarack", "thriftwell"];
export const DECLINE = "decline"; // on every price list, whatever the contractor's own word for it is
const TRIES = 4;
const BOROIDS = Object.fromEntries(Object.entries(BORO_NAMES).map(([id, name]) => [name.toUpperCase(), id]));
const readJson = (file) => JSON.parse(readFileSync(file, "utf8"));
const PARTIES = Object.fromEntries(SIDES.map((id) => [id, readJson(path.join(ROOT, "parties/sites", id, "party.json"))]));
const sha256 = (text) => createHash("sha256").update(text).digest("hex");
const PRICE_LISTS = sha256(JSON.stringify(SIDES.map((id) => [id, PARTIES[id].trades, PARTIES[id].tradeNames, PARTIES[id].tradeNotes])));

class NotStarted extends Error {}

// ---- plain word matching ----
// The line whose name and note share the most words with the order; of two with as many, the first; with no word shared, none
// of the lines. The endings S, ES, ED and ING, and an E before them, do not count: "tiles" is "tile". Neither do these words:
const LITTLE = new Set("THE AND WITH THEIR ITS ANY EVERY KIND THAT FOR FROM NOT THIS WILL ALL ALSO WHEN NEW BUT SUCH THEM THESE THOSE WHICH INTO THAN THEN OWN REPAIR".split(" "));
const stem = (word) => word.replace(/(?<=\w{3})E?S$/, "").replace(/(?<=\w{3})(?:ED|ING)$/, "").replace(/(?<=\w{3})E$/, "");
const wordsOf = (text) => new Set((text.toUpperCase().match(/[A-Z]{3,}/g) ?? []).filter((word) => !LITTLE.has(word)).map(stem));

export function matchWords(party, order) {
  const asked = wordsOf(order);
  let best = { line: DECLINE, shared: 0 };
  for (const line of party.trades) {
    const shared = [...wordsOf(`${tradeName(party, line)} ${party.tradeNotes[line]}`)].filter((word) => asked.has(word)).length;
    if (shared > best.shared) best = { line, shared };
  }
  return best.line;
}

// ---- the sample ----
// So many of the items, each with the same chance: the first steps of a Fisher-Yates shuffle on the numbers of mulberry32.
export function drawn(items, size, seed) {
  let state = seed >>> 0;
  const random = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t = (t + Math.imul(t ^ (t >>> 7), t | 61)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
  const rest = [...items];
  for (let i = 0; i < size; i += 1) {
    const j = i + Math.floor(random() * (rest.length - i));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return rest.slice(0, size);
}

// Every violation of the copy that a visit could be planned for on the copy's day, with the order as the contractors get it
// (orderOf in repair.js), but for those whose text gives no order of its own: they get "GENERAL REPAIR IN …" there.
async function drawSample(copyDir, out) {
  const { orderOf } = await builtSite(out).then(({ dir }) => import(pathToFileURL(path.join(dir, "public/js/repair.js")).href));
  const fetchJson = async (url) => ({ data: JSON.parse(await readFile(path.join(url.startsWith("copy:") ? copyDir : path.join(ROOT, "data"), url.slice(5)), "utf8")), bytes: 0 });
  const { counts, copied_at_new_york, dataset_modified } = readJson(path.join(copyDir, "meta.json"));
  const copy = await new NycCopy({ copyBase: "copy:", dictBase: "data:", fetchJson, now: () => new Date(`${counts.date}T17:00:00Z`) }).open();
  await copy.loadBuildings();
  const all = [];
  let planned = 0;
  for (const row of copy.list) {
    const building = await copy.building(row);
    for (const v of building.violations) {
      if (!v.plan.offered) continue;
      planned += 1;
      const order = orderOf(v, building.label);
      if (/^GENERAL REPAIR IN (?:AN APARTMENT|A COMMON PART OF THE BUILDING)$/.test(order)) continue;
      all.push({ id: String(v.id), borough: BORO_NAMES[building.address.boroid].toUpperCase(), correctBy: v.correctBy, order });
    }
  }
  if (planned !== counts.visit_can_be_planned) throw new Error(`${planned} violations that a visit can be planned for; the copy counts ${counts.visit_can_be_planned}`);
  all.sort((a, b) => Number(a.id) - Number(b.id));
  return lines({ seed: SEED, drawnFrom: all.length, drawnFromSha256: sha256(all.map((o) => `${o.id}\t${o.order}\n`).join("")), withoutOrderOfTheirOwn: planned - all.length,
    copy: { copiedAtNewYork: copied_at_new_york, datasetModified: dataset_modified }, priceListsSha256: PRICE_LISTS }, drawn(all, SIZE, SEED));
}

// An object with a list of orders, one on a line.
const lines = (head, orders) => `${JSON.stringify(head, null, 2).slice(0, -2)},\n  "orders": [\n${orders.map((o) => `    ${JSON.stringify(o)}`).join(",\n")}\n  ]\n}\n`;

// ---- the key ----
// Two markings of one sample, each { orders: [{ id, larkspur: [line, ...], tamarack: [...], thriftwell: [...], why }] }, as one
// key: where they differ, the lines of both are right.
export function joinMarkings(sampleText, one, two, name) {
  const { orders } = JSON.parse(sampleText);
  const markings = [one, two].map((marking) => checkedMarking(marking, orders));
  let differ = 0;
  const joined = orders.map(({ id }) => {
    const [a, b] = markings.map((marking) => marking.get(id));
    const apart = SIDES.filter((side) => [...a[side]].sort().join() !== [...b[side]].sort().join());
    differ += apart.length;
    const why = [...new Set([a.why, b.why].filter(Boolean))];
    return { id, ...Object.fromEntries(SIDES.map((side) => [side, [...new Set([...a[side], ...b[side]])]])), ...(apart.length ? { differ: apart } : {}), ...(why.length ? { why } : {}) };
  });
  return lines({ sample: name, sampleSha256: sha256(sampleText), priceListsSha256: PRICE_LISTS, pairs: orders.length * SIDES.length, differ }, joined);
}

function checkedMarking({ orders: marked }, orders) {
  const byId = new Map(marked.map((o) => [o.id, o]));
  const wrong = orders.filter((o) => !byId.has(o.id)).map((o) => `${o.id} is missing`);
  if (marked.length !== orders.length) wrong.push(`${marked.length} orders in place of ${orders.length}`);
  for (const o of marked) {
    for (const side of SIDES) {
      const given = Array.isArray(o[side]) ? o[side] : [];
      const odd = given.filter((line) => line !== DECLINE && !PARTIES[side].trades.includes(line));
      if (!given.length || odd.length || new Set(given).size < given.length) wrong.push(`${o.id}: ${side} has ${odd.join(", ") || "no line, or one twice"}`);
      if (given.length > 1 && !o.why?.trim()) wrong.push(`${o.id}: ${side} has ${given.length} right answers and no reason`);
    }
  }
  if (wrong.length) throw new NotStarted(`Not a marking of this sample: ${wrong.join("; ")}`);
  return byId;
}

function loadKey(file, sampleText) {
  if (!existsSync(file)) throw new NotStarted(`There is no key at ${file}. It is written before any run: mark the sample by data/readings/rules.md, then join the two markings with --join.`);
  const key = readJson(file);
  if (key.sampleSha256 !== sha256(sampleText)) throw new NotStarted(`The key at ${file} is of another sample.`);
  if (key.priceListsSha256 !== PRICE_LISTS) throw new NotStarted("The price lists have changed since the key was written: it needs a new sample and a new key.");
  return new Map(key.orders.map((o) => [o.id, o]));
}

// How many orders have the right line on all three price lists, and on each. read(order, side) -> a line, DECLINE, or null for no answer.
export function score(orders, key, read) {
  const bySide = Object.fromEntries(SIDES.map((side) => [side, 0]));
  const wrong = [];
  let right = 0;
  for (const o of orders) {
    const missed = SIDES.filter((side) => {
      const line = read(o, side);
      const good = key.get(o.id)[side].includes(line);
      if (good) bySide[side] += 1;
      else wrong.push({ id: o.id, side, line, right: key.get(o.id)[side], order: o.order });
      return !good;
    });
    if (!missed.length) right += 1;
  }
  return { right, of: orders.length, bySide, wrong };
}

// ---- the assistants ----
const builtSite = (out, more = {}) => buildSite({ out: path.join(out, "build/site"), ...more }).then((site) => ({ dir: site.out }));
const freePort = async () => {
  const server = http.createServer();
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const { port } = server.address();
  await new Promise((done) => server.close(done));
  return port;
};

async function askAll(sampleText, { out, modelKey, upstream, parallel, maxUsd }) {
  const { orders } = JSON.parse(sampleText);
  const load = (...file) => import(pathToFileURL(path.join(...file)).href);
  const at = Object.fromEntries(await Promise.all(["mendby", ...SIDES, "tenant-door"].map(async (id) => [id, `http://127.0.0.1:${await freePort()}`])));
  const { mendby, ...partnerOrigins } = at;
  const { dir: site } = await builtSite(out, { partnerOrigins, siteModel: `${mendby}/api/model` });
  const parties = await buildParties({ out: path.join(out, "build/parties"), callers: [mendby] });
  const dirs = Object.fromEntries(parties.map(({ id, dir }) => [id, dir]));

  // A run goes on only on the same sample, price lists, assistants and model.
  const made = SIDES.map((id) => ["agent-manifest.json", `${PARTIES[id].network}.network.json`, "js/offers.js"].map((file) => readFileSync(path.join(dirs[id], "public", file), "utf8")));
  const run = JSON.stringify({ model: MODEL, sampleSha256: sha256(sampleText), assistantsSha256: sha256(JSON.stringify(made).replaceAll(mendby, "")) }, null, 2);
  const runFile = path.join(out, "run.json");
  if (existsSync(runFile) && readFileSync(runFile, "utf8") !== run) throw new NotStarted(`${out} has the answers of another run: name another folder with --out.`);
  await mkdir(path.join(out, "raw"), { recursive: true });
  await writeFile(runFile, run);

  const rawFile = (o, side) => path.join(out, "raw", `${o.id}-${side}.json`);
  const pairs = orders.flatMap((o) => SIDES.map((side) => ({ o, side })));
  const answers = new Map();
  let spent = 0;
  const keep = (o, side, answer) => {
    answers.set(`${o.id} ${side}`, answer);
    spent += answer.usd;
  };
  const open = pairs.filter(({ o, side }) => {
    if (!existsSync(rawFile(o, side))) return true;
    keep(o, side, readJson(rawFile(o, side)));
    return false;
  });

  const servers = await Promise.all(["mendby", ...SIDES].map((id) => startSite(id === "mendby" ? site : dirs[id], { port: Number(new URL(at[id]).port) })));
  const pageFetch = globalThis.fetch;
  try {
    const [{ Engine }, { DeadlineClock }, { Repair }, { PARTNERS }, { partyKeys }] = await Promise.all([load(ROOT, "runtime/engine.js"), load(ROOT, "runtime/runner.js"),
      ...["repair.js", "site-config.js", "party-file.js"].map((file) => load(site, "public/js", file))]);
    const agents = readJson(path.join(site, "lib/site-model.json"));
    const actions = {};
    for (const side of SIDES) {
      actions[side] = [];
      (await load(dirs[side], "public/bridge/bridge-actions.js")).registerActions({ register: (definition) => actions[side].push(definition) });
    }

    // The model's address is the site's function, which is run here, and what it passes on to the provider is kept for the
    // pair it is of. A contractor's page finds its server next to its own file, and the server is at its site's address.
    const asking = new AsyncLocalStorage();
    const provider = async (url, init) => {
      const call = { request: JSON.parse(init.body), status: null, answer: "" };
      asking.getStore().push(call);
      const answer = await pageFetch(url, init);
      call.status = answer.status;
      call.answer = await answer.text();
      return new Response(call.answer, { status: call.status });
    };
    const pages = SIDES.map((side) => [pathToFileURL(path.join(dirs[side], "public")).href, at[side]]);
    globalThis.fetch = (url, init = {}) => {
      if (String(url).startsWith(`${mendby}/api/model/`)) {
        return chat(new Request(url, { ...init, headers: { ...init.headers, Origin: mendby } }), { SITE_MODEL_KEY: modelKey, SITE_MODEL_UPSTREAM: upstream }, agents, { fetch: provider });
      }
      const [page, origin] = pages.find(([start]) => String(url).startsWith(`${start}/api/`)) ?? [];
      return pageFetch(page ? `${origin}${String(url).slice(page.length)}` : url, init);
    };
    const manifest = await (await pageFetch(`${mendby}/agent-manifest.json`)).json();

    const ask = async (o, side) => {
      const repair = new Repair({ partners: PARTNERS, keys: (partner) => partyKeys(partner.page), today: nyToday, ownerLimit: 500,
        licence: async (number) => ({ number, status: "Active", expires: "2099-12-31", register: "sample" }) });
      Object.defineProperty(repair, "order", { value: o.order }); // the sample has the order as orderOf gave it, not the city's whole text
      repair.start({ id: "1", label: "", address: { boroid: BOROIDS[o.borough] }, officialUrl: "" },
        { id: o.id, class: "B", text: o.order, apartment: "1A", correctBy: o.correctBy, work: { type: "general_repair", label: "General repair" }, plan: { offered: true, reason: null } });
      const partner = PARTNERS.find((p) => p.id === side);
      const request = repair.requestTo(side, 1);
      const engine = new Engine({ originUrl: mendby });
      engine.top = { manifest, base: mendby };
      Object.assign(engine.top, await engine._compile(mendby, manifest, manifest.networks[0], { isTop: true }));
      const scope = { base: at[side], network: partner.network };
      const returned = [];
      for (const definition of actions[side]) {
        engine.actions.register(scope, definition, async (args) => {
          const value = definition.effect === "read" ? await definition.execute(repair.offerArgs(args, { step: 1, takesOrder: Object.hasOwn(definition.inputSchema.properties, "order") }))
            : { ok: false, reason: "No visit has been picked." };
          returned.push(value);
          return value;
        });
      }
      engine.actions.remoteLoads = new Map([[`${scope.base}::${scope.network}`, Promise.resolve()]]); // they are here: no hidden frame
      // As on the board, an assistant is done once its own site has answered it.
      engine.actions.stepAnswer = () => returned.map((v) => v?.line ?? (v?.ok === false ? v.reason : null)).findLast((words) => typeof words === "string") ?? null;
      const composition = { remoteCalls: 0, peerCalls: new Map(), maxRemoteCalls: 4, maxCallsPerPeer: 1, agentCalls: 0, maxAgentCalls: 24, deadline: Date.now() + 90_000 };
      composition.clock = new DeadlineClock(composition);
      const calls = [];
      let text = "";
      let error = null;
      try {
        await asking.run(calls, async () => {
          const session = await engine.resolveRemote(partner.url, [], null, manifest);
          ({ result: { text } } = await session.invoke({ user_message: { text: request }, sly_data: {} }, { chain: [], composition }));
        });
      } catch (e) {
        error = String(e.message);
      } finally {
        composition.clock.end();
      }
      const taken = await repair.takeAnswer(side, text ?? "", { step: 1, returned });
      const line = taken.ok ? repair.offers.get(side).trade : taken.declined ? DECLINE : null;
      return { id: o.id, side, line, ...(line ? {} : { why: taken.results?.find((r) => !r.ok)?.reason ?? taken.reason ?? error ?? "no answer" }),
        usd: calls.reduce((sum, call) => sum + costOf(call), 0), request, returned, text, error, calls };
    };

    let refused = null;
    let next = 0;
    await Promise.all(Array.from({ length: parallel }, async () => {
      while (next < open.length && !refused && spent < maxUsd) {
        const { o, side } = open[next++];
        for (let tries = 1; tries <= TRIES; tries += 1) {
          const answer = await ask(o, side);
          const lost = answer.line === null && (!answer.calls.length || !answer.calls.every(isWhole));
          if (!lost) {
            // Under another name first: a run that is stopped here leaves no half a file.
            await writeFile(`${rawFile(o, side)}.part`, JSON.stringify(answer, null, 1));
            await rename(`${rawFile(o, side)}.part`, rawFile(o, side));
            keep(o, side, answer);
            break;
          }
          spent += answer.usd;
          const status = answer.calls.at(-1)?.status;
          if ([401, 402, 403].includes(status)) refused = `the provider refuses the key (${status})`;
          if (refused || tries === TRIES) break;
          await new Promise((done) => setTimeout(done, 1000 * 2 ** tries));
        }
      }
    }));
    const left = pairs.length - answers.size;
    return { answers, spent, left, why: refused ?? (spent >= maxUsd ? `the limit of $${maxUsd} is reached` : "the provider did not answer") };
  } finally {
    globalThis.fetch = pageFetch;
    await Promise.all(servers.map((server) => server.close()));
  }
}

// The events of a provider's answer. Whole: it has come to its end, whatever the model wrote; one that broke off, or that the provider ended with an error, is not.
const eventsOf = (call) => call.answer.split("\n").filter((line) => line.startsWith("data: {")).flatMap((line) => { try { return [JSON.parse(line.slice(6))]; } catch { return []; } });
export function isWhole(call) {
  const events = eventsOf(call);
  return call.status === 200 && !events.some((e) => e.error) && events.some((e) => ![null, undefined, "error"].includes(e.choices?.[0]?.finish_reason));
}
// What the provider says that a call cost; when it does not say, a guess that is rather too high.
function costOf(call) {
  const usage = eventsOf(call).findLast((e) => e.usage)?.usage;
  if (typeof usage?.cost === "number") return usage.cost;
  return call.status === 200 ? ((usage?.prompt_tokens ?? 3000) * 0.2 + (usage?.completion_tokens ?? 2048)) / 1e6 : 0;
}

// ---- the command ----
const said = (who, { right, of, bySide }) => `${who}: the right line of all three price lists for ${right} of ${of} orders (${SIDES.map((side) => `${side} ${bySide[side]}`).join(", ")}).`;
const slips = ({ wrong }) => wrong.map((w) => `  ${w.id} ${w.side}: ${w.line ?? "no offer"}, right: ${w.right.join(" or ")} | ${w.order}`).join("\n");

async function main(args) {
  const option = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
  const file = (name, fallback) => path.resolve(option(name, path.join(ROOT, fallback)));
  const out = file("--out", "dist/readings");
  const sampleFile = file("--sample", "data/readings/sample-300.json");
  const keyFile = file("--key", "data/readings/key-300.json");

  if (args.includes("--draw")) {
    const text = await drawSample(file("--copy", "dist/copy"), out);
    const { drawnFrom, copy } = JSON.parse(text);
    const there = existsSync(sampleFile);
    if (!there) await writeFile(sampleFile, text);
    const same = !there || readFileSync(sampleFile, "utf8") === text;
    console.log(`${SIZE} of ${drawnFrom} orders, seed ${SEED}, from the copy of ${copy.copiedAtNewYork}: ${!there ? `written to ${sampleFile}` : same ? "the same as in" : "not the same as in"}${there ? ` ${sampleFile}` : ""}`);
    return same ? 0 : 1;
  }

  if (!existsSync(sampleFile)) throw new NotStarted(`There is no sample at ${sampleFile}: --draw makes it.`);
  const sampleText = readFileSync(sampleFile, "utf8");
  if (args.includes("--join")) {
    if (existsSync(keyFile)) throw new NotStarted(`There is a key at ${keyFile} already.`);
    const [one, two] = args.slice(args.indexOf("--join") + 1).map((name) => readJson(path.resolve(name)));
    const text = joinMarkings(sampleText, one, two, path.basename(sampleFile));
    await writeFile(keyFile, text);
    const { pairs, differ } = JSON.parse(text);
    console.log(`${keyFile}: the markings differ in ${differ} of ${pairs} places (${(100 * differ / pairs).toFixed(1)}%)`);
    return 0;
  }

  const key = loadKey(keyFile, sampleText);
  const { orders } = JSON.parse(sampleText);
  const words = score(orders, key, (o, side) => matchWords(PARTIES[side], o.order));
  console.log(said("Word matching", words));

  const keyEnv = option("--model-key-env", "OPENROUTER_API_KEY");
  if (!process.env[keyEnv]) {
    const recorded = path.join(path.dirname(sampleFile), "answers.jsonl");
    if (!existsSync(recorded)) {
      console.log(`The assistants were not asked: there is no key for the model in ${keyEnv}.`);
      return 0;
    }
    const answers = new Map(readFileSync(recorded, "utf8").trim().split("\n").map((row) => JSON.parse(row)).map((a) => [`${a.id} ${a.side}`, a.line]));
    const again = score(orders, key, (o, side) => answers.get(`${o.id} ${side}`) ?? null);
    console.log(`${said("The assistants, as recorded", again)}\n${slips(again)}`);
    return 0;
  }

  const { answers, spent, left, why } = await askAll(sampleText, { out, modelKey: process.env[keyEnv], upstream: option("--model-upstream", UPSTREAM),
    parallel: Number(option("--parallel", 6)), maxUsd: Number(option("--max-usd", 0.5)) });
  if (left) {
    console.log(`${left} of ${orders.length * SIDES.length} answers are still open: ${why}. The same command goes on from here. $${spent.toFixed(4)} so far.`);
    return 3;
  }
  const answerOf = (o, side) => answers.get(`${o.id} ${side}`);
  const assistants = score(orders, key, (o, side) => answerOf(o, side).line);
  await writeFile(path.join(out, "answers.jsonl"), `${orders.flatMap((o) => SIDES.map((side) => answerOf(o, side))).map(({ id, side, line, why: reason }) => JSON.stringify({ id, side, line, why: reason })).join("\n")}\n`);
  await writeFile(path.join(out, "result.json"), `${JSON.stringify({ model: MODEL, askedOn: nyToday(), usd: Number(spent.toFixed(4)), wordMatching: words, assistants }, null, 2)}\n`);
  console.log(`${said(`The assistants, on ${MODEL}`, assistants)}\n${slips(assistants)}\n$${spent.toFixed(4)}; the answers are in ${out}`);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).then((code) => process.exit(code), (error) => {
    console.error(error instanceof NotStarted ? error.message : error);
    process.exit(2);
  });
}

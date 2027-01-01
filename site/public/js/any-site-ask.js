// Asks one site that is not on this site's list for a price: the request goes to the assistant that the site publishes, which
// runs here in the browser, on its own site's read-only actions and on nothing else. Used by any-site.js, after the visitor's Allow.
//
// What the other site's files may do here is bounded four times over:
// - fence(): this page's own requests go to that site (reads only), to this page's own agent files and to the model, and nowhere else;
// - refused(): a network that wants code of its own, another server or another site's assistant is not run at all;
// - askSite(): the site's actions run in the runtime's hidden, sandboxed frame; those that change something or want a window are taken
//   out before the assistant starts, and a window is never opened;
// - three steps for each of its agents, four agents and a minute for the whole answer (outside/ in site/build.mjs has the steps).
//
// readAddress, networkIn, refused and offerIn run in Node too.
import { readOfferLine } from "./offer-line.js";
import { ANSWER_S, needsMore, noManifest, noNetwork, onBoard, outOfSteps, READ_S, several, shut, silent, TYPE_FULL } from "./any-site-words.js";

const LOCAL = ["localhost", "127.0.0.1"]; // a site under construction, on the visitor's own computer
const MAX_FILE = 512 * 1024; // characters of one agent file of another site
const MAX_AGENTS = 4; // of its agents, each time one is run
const LINE = /offer=[^"\\\n]{20,600}; sum=[0-9a-f]{8}/;

// ---- the address ----

// { host, origin, path } or { words }: why the address is not one to ask. own: this site's origin; board: the hosts of its list.
export function readAddress(typed, { own, board }) {
  let url;
  try {
    url = new URL(String(typed).trim());
  } catch {
    return { words: TYPE_FULL };
  }
  const open = url.protocol === "https:" || (url.protocol === "http:" && LOCAL.includes(url.hostname));
  if (!open || url.username || url.password || url.origin === own) return { words: TYPE_FULL };
  if (board.includes(url.host)) return { words: onBoard(url.host) };
  return { host: url.host, origin: url.origin, path: url.pathname };
}

// Where the manifest can be for an address: /a/b is the folder /a/b, or the assistant b of the folder /a; /a/b/ is the folder alone.
function folders({ origin, path }) {
  const at = `${origin}${path}`.replace(/\/+$/, "");
  if (path.endsWith("/")) return [{ base: at, name: null }];
  const cut = at.lastIndexOf("/");
  return [{ base: at, name: null }, { base: at.slice(0, cut), name: decodeURIComponent(at.slice(cut + 1)) }];
}

// Which of a manifest's networks the address means: { name }, or { names } when it names none and there are several.
export function networkIn(manifest, name = null) {
  const names = (Array.isArray(manifest?.networks) ? manifest.networks : [])
    .filter((n) => typeof n?.name === "string" && n.name && !n.name.includes("/") && typeof n.hocon === "string").map((n) => n.name);
  if (name !== null && names.includes(name)) return { name };
  return names.length === 1 ? { name: names[0] } : { names };
}

// ---- what is let through ----

let allowed = { site: null, model: null, notice: null };
// This page's fetch from now on. Before a site is asked, and after, it reads this page's own agent files and the state of the trial
// model (status), and nothing else.
export function fence(win, home, status) {
  const send = win.fetch.bind(win);
  win.fetch = async (input, init = {}) => {
    const url = new URL(input?.url ?? input, win.location.href);
    const read = ["GET", "HEAD"].includes(String(init.method ?? input?.method ?? "GET").toUpperCase());
    if (allowed.model && url.href.startsWith(`${allowed.model}/`)) {
      const answer = await send(input, init);
      const code = answer.headers.get("X-Site-Model");
      if (code) allowed.notice = { code, limit: answer.headers.get("X-Site-Model-Limit") };
      return answer;
    }
    if (read && (url.href.startsWith(`${home}outside/`) || url.href === status)) return send(input, init);
    if (!read || url.origin !== allowed.site) throw Object.assign(new Error(`${url.host} is not asked from this page.`), { fenced: true });
    const answer = await send(input, { ...init, redirect: "error", credentials: "omit", signal: AbortSignal.timeout(READ_S * 1000) });
    return new Response(await upTo(answer, MAX_FILE), { status: answer.status, headers: { "Content-Type": answer.headers.get("Content-Type") ?? "" } });
  };
}
async function upTo(answer, max) {
  const reader = answer.body?.getReader();
  const decoder = new TextDecoder();
  let text = "";
  for (;;) {
    const { done, value } = await (reader?.read() ?? { done: true });
    if (done) return text;
    text += decoder.decode(value, { stream: true });
    if (text.length > max) {
      reader.cancel().catch(() => {});
      throw new Error("The file is too long.");
    }
  }
}

// What a network needs beyond its own agents and its own site's actions, as the kinds the runtime gives (kernel.js): none may run here.
export function refused(network) {
  const kinds = [];
  for (const agent of network.config.tools ?? []) {
    for (const ref of agent?.tools ?? []) {
      const { kind, spec } = network.classifyTool(ref);
      const own = kind === "agent" || kind === "missing" // the runtime leaves out a tool that is not there
        || (kind === "toolbox" && /^website_/.test(spec?.toolbox) && !spec.args?.url);
      if (!own) kinds.push(kind);
    }
  }
  const front = network.getAgentSpec(network.findFrontMan());
  if (!front || front.class || front.toolbox) kinds.push("front");
  return kinds;
}

// ---- its answer ----

// The offer in a text, when it is one of the contractor template's lines, whole, and for this very job; else null.
export async function offerIn(text, { borough, by }) {
  const read = await readOfferLine(text);
  return read.ok && read.offer.borough === borough && read.offer.correctBy === by ? read.offer : null;
}

// ---- one site ----

const no = (words) => ({ words });
export const late = (ms, promise) => {
  let timer;
  return Promise.race([promise, new Promise((resolve) => { timer = setTimeout(resolve, ms, "late"); })]).finally(() => clearTimeout(timer));
};

// site: of readAddress; setup: { router, key, model }, the visitor's own as saved on the main page, or none for the trial model;
// now(phase): called with "answering" once the request goes out. Gives { text } (the assistant's answer), { words } (why there is none),
// { notice } (a state of the trial model) or { error } (what the visitor's own provider said).
export async function askSite({ site, home, request, setup, now = () => {} }) {
  allowed = { ...allowed, site: site.origin, model: null, notice: null };
  try {
    const found = await findNetwork(site);
    if (found.words) return found;
    return await run(found, { site, home, request, setup, now });
  } finally {
    allowed = { ...allowed, site: null, model: null };
    for (const frame of document.querySelectorAll("iframe")) frame.remove(); // one that has not answered in time
  }
}

async function findNetwork(site) {
  for (const { base, name } of folders(site)) {
    const manifest = await fetch(`${base}/agent-manifest.json`).then((r) => (r.ok ? r.json() : null)).catch(() => null);
    const found = networkIn(manifest, name);
    if (found.name) return { base, name: found.name };
    if (found.names.length) return no(several(site.host, found.names, base));
  }
  return no(noManifest(site.host));
}

async function run({ base, name }, { site, home, request, setup, now }) {
  const [{ Engine }, { DeadlineClock }, { setActionWindowPrompt }] = await Promise.all(["engine", "runner", "action-transport"].map((file) => import(`../runtime/${file}.js`)));
  setActionWindowPrompt(async () => { throw new Error("This page opens no window of another site."); });
  const engine = new Engine({ originUrl: `${home}outside`, sandboxWorkerUrl: `${home}runtime/sandbox-worker.js`, byokKey: setup.key, routerOverride: setup.router, modelOverride: setup.model });
  engine.onConsent = async () => "decline";
  engine.actions.frameWaitMs = () => READ_S * 1000; // and no window in the place of a frame that does not open
  // The site's own offer line is its answer: no model is asked to say it again.
  engine.actions.stepAnswer = (_, results) => results.map((r) => LINE.exec(r.content)?.[0]).find(Boolean) ?? null;
  await engine.loadTop();
  allowed.model = engine.top.llm.baseUrl;

  let session;
  try {
    session = await late(3 * READ_S * 1000, engine.resolveRemote(`${base}/${encodeURIComponent(name)}`, [], null, engine.top.manifest));
  } catch (error) {
    if (error.fenced) return no(needsMore(site.host));
    // The runtime comes to the site's actions once it has read the site's network.
    return no(engine.actions.remoteLoads ? shut(site.host) : noNetwork(site.host));
  }
  if (session === "late") return no(shut(site.host));
  for (const [ref, { effect, availability }] of engine.actions.entries) if (effect !== "read" || availability === "top-level") engine.actions.entries.delete(ref);
  if (refused(session.network).length) return no(needsMore(site.host));

  now("answering");
  const composition = { remoteCalls: 1, maxRemoteCalls: 1, peerCalls: new Map(), maxCallsPerPeer: 1, agentCalls: 0, maxAgentCalls: MAX_AGENTS, deadline: Date.now() + ANSWER_S * 1000 };
  composition.clock = new DeadlineClock(composition);
  try {
    const answer = await late(ANSWER_S * 1000, session.invoke({ user_message: { text: request }, sly_data: {} }, { composition }));
    if (answer === "late") return no(silent(site.host));
    return allowed.notice ? { notice: allowed.notice } : { text: answer.result.text ?? "" };
  } catch (failed) {
    if (allowed.notice) return { notice: allowed.notice };
    const error = failed.cause ?? failed;
    if (composition.clock.signal.aborted) return no(silent(site.host));
    if (/of its steps on tool calls and gave no answer/.test(error.message)) return no(outOfSteps(site.host));
    return { error };
  } finally {
    composition.clock.end();
  }
}

// Asks Agent Customs (CHECKER in site-config.js), another team's site, about the agent files of a site whose address the visitor typed.
// Used by any-site.js, after the visitor's Allow. The address goes into the hidden frame that Agent Customs publishes for other sites;
// its code there, which is its own and not this site's, reads the site's public agent files and answers by rules. No model is called.
//
// readVerdict runs in Node too.
import { late } from "./any-site-ask.js";
import { CHECK_S, clean, FRAME_S, noSite, notChecked, notOpened, noVerdict, several, unread } from "./any-site-words.js";
import { CHECKER } from "./site-config.js";

// Its codes, and whether the verdict is against the site.
const VERDICTS = { CLEARED: false, CONDITIONS: false, HOLD: true, DENIED: true, INVALID: true, UNREADABLE: true, RECALLED: true };
const TITLE_MAX = 80;
const SAID_MAX = 400;
// What its own page does next, and this one cannot.
const PIN = /\s*Pin the fingerprint[^.]*\./;

// What its answer comes to, for the page: { title, said, bad } (its verdict, its words) or { words, said? } (why there is none).
export function readVerdict(value, { host, origin, path }) {
  const report = value?.report;
  if (value?.ok === false && typeof value.reason === "string") return { words: notChecked(CHECKER.name, host), said: clean(value.reason, SAID_MAX) };
  const title = clean(report?.verdictTitle, TITLE_MAX);
  if (value?.ok !== true || !Object.hasOwn(VERDICTS, report?.verdict) || typeof report.verdictTitle !== "string" || !title) return { words: unread(CHECKER.name, host) };
  // No fingerprint: it has read no network, and its verdict is about the address.
  if (typeof report.fingerprint !== "string" || !report.fingerprint) {
    const names = (Array.isArray(report.choices) ? report.choices : []).filter((at) => typeof at === "string" && at.startsWith(`${origin}/`));
    if (!names.length) return { words: noSite(CHECKER.name, host, path === "/" ? null : origin) };
    const cut = names[0].lastIndexOf("/");
    return { words: several(host, names.map((at) => at.slice(at.lastIndexOf("/") + 1)), names[0].slice(0, cut)) };
  }
  return { title, said: clean(typeof report.summary === "string" ? report.summary.replace(PIN, "") : "", SAID_MAX), bad: VERDICTS[report.verdict] };
}

// site: of readAddress in any-site-ask.js. Gives what readVerdict gives.
export async function checkSite(site) {
  const { ActionBridgeClient } = await import("../runtime/action-transport.js");
  const client = new ActionBridgeClient(new URL("bridge/action-bridge.html", CHECKER.page).href, CHECKER.name);
  const asked = async () => {
    try {
      await client.connect(false, undefined, FRAME_S * 1000);
    } catch {
      return { words: notOpened(CHECKER.name, site.host) };
    }
    const value = await client.request("execute", { name: "inspect_agent_network", args: { url: `${site.origin}${site.path}` }, requestId: "check", slyData: {} });
    return readVerdict(value, site);
  };
  try {
    const answer = await late(CHECK_S * 1000, asked().catch(() => ({ words: unread(CHECKER.name, site.host) })));
    return answer === "late" ? { words: noVerdict(CHECKER.name, site.host) } : answer;
  } finally {
    client.dispose(); // with its frame, answered or not
  }
}

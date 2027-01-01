// What any-site.html says. A host is the one of the address that the visitor typed. Nothing here quotes what a site calls itself;
// its own words, and the names of its assistants, go on the page as text and cut to a length.
import { SETTINGS } from "./price-list-words.js";
import { time } from "./when.js";

export const READ_S = 10; // for each of a site's agent files, and for its hidden frame to open
export const ANSWER_S = 60;
export const STEPS = 3; // max_steps of site/outside-network.mjs
const SAID_MAX = 400;
const NAMES_MAX = 8;

// Marks that turn a line around, control characters and line breaks are a space.
export const clean = (text, max) => {
  const line = String(text ?? "").replace(/[\p{C}\p{Z}]+/gu, " ").trim();
  return line.length > max ? `${line.slice(0, max).trimEnd()}…` : line;
};

// ---- before anything is sent ----
export const TYPE_FULL = "Type a full https:// address, such as https://repairs.example.";
export const onBoard = (host) => `${host} is already on the board. Ask it with Plan the repair on the main page.`;
export const orderFor = (borough, by) => `In ${borough}, correct by ${by}.`;
export const sendTo = (host) => `Send this request to ${host}?`;
export const gets = (runsOn) => `It gets this text and nothing else: no address, no apartment, no limit. Its assistant runs in your browser on ${runsOn}.`;
export const YOUR_PROVIDER = "your AI provider";
export const trialModel = (site) => `${site}'s trial model`;

// ---- while it is asked ----
export const reading = (host) => `Reading ${host}'s agent files…`;
export const answering = (host) => `${host}'s assistant is answering…`;

// ---- the check before it: another team's site reads the agent files of this one ----
export const FRAME_S = 20; // for the checker's hidden frame to open: thirty files, which take a slow phone eight seconds
export const CHECK_S = 30; // for all of its answer
export const sendAddress = (checker) => `Send this address to ${checker}?`;
export const getsAddress = (checker, host, site) => `${checker} is another team's site, not ${site}'s. It gets this address and nothing else, and then reads ${host}'s public agent files from your browser. No AI model is asked.`;
export const checking = (checker, host) => `${checker} is reading ${host}'s agent files…`;
export const CHECKED_BY = (checker, site) => `checked by ${checker}, not by ${site}`;
export const verdictLine = (checker, title) => `${checker} says: ${title}`;
// On the card that asks a site, after a verdict against it. The price can be asked for all the same.
export const warnedLine = (checker, title) => `${checker}, checked just now: “${title}”.`;
export const NO_PROMISE = (checker, host) => `${checker} has read ${host}'s public agent files by its own rules. That is no promise that the site is safe, or that its price or license is right.`;
export const FULL_REPORT = (checker) => `Full report at ${checker}`;
export const notOpened = (checker, host) => `${checker} did not open within ${FRAME_S} seconds. The address was not sent, and ${host} is not checked.`;
export const noVerdict = (checker, host) => `No verdict from ${checker} in ${CHECK_S} seconds: ${host} is not checked.`;
export const unread = (checker, host) => `${checker} answered, but not with a verdict this page can read: ${host} is not checked.`;
export const notChecked = (checker, host) => `${checker} did not check ${host}. Its words:`;
export const noSite = (checker, host, origin) => `${checker} gives no verdict: at this address it cannot read ${host} as one site with an assistant. `
  + (origin ? `Try the site's own address, ${origin}.` : "The site may publish none, or not let other sites read it.");

// ---- its answer ----
export const NOT_CHECKED = (site) => `not checked by ${site}`;
export const priceLine = ({ usd, windows, hours }, today) => `$${usd} · ${windows.slice(0, 3).map((at) => time(at, { today })).join(" · ")} · ${hours} h per visit`;
export const licenceLine = (licence) => `License as the site states it: ${licence}. Not looked up.`;
export const UNDER = (site) => `${site} has not checked who runs this site, its license or its signature. This price stays off the board: no visit is booked with this site.`;
export const otherWords = (host, text) => {
  const said = clean(text, SAID_MAX);
  return { words: `${host} answered, but not with an offer this page can read.${said ? " Its words:" : ""}`, said };
};

// ---- no answer ----
export const noManifest = (host) => `No agent manifest at ${host} that another site may read. This page asks only sites that publish one.`;
export const several = (host, names, base) => `${host} publishes ${names.length} assistants: ${names.slice(0, NAMES_MAX).map((name) => clean(name, 40)).join(", ")}${names.length > NAMES_MAX ? "…" : ""}. `
  + `Add one to the address, such as ${base}/${encodeURIComponent(names[0])}.`;
export const noNetwork = (host) => `${host} publishes an agent manifest, but its assistant's own file cannot be read here. Your request was not sent.`;
export const needsMore = (host) => `${host}'s assistant needs its own code or other servers. This page runs only assistants that use their own site's read-only actions.`;
export const shut = (host) => `${host} did not open its actions to this site within ${READ_S} seconds. Your request was not sent.`;
export const silent = (host) => `No answer from ${host} in ${ANSWER_S} seconds.`;
export const outOfSteps = (host) => `${host}'s assistant used its ${STEPS} steps and gave no answer.`;

// The trial model for other sites, by the code its server gives (lib/site-model.js, which has the same sentences; a test compares
// the two). limit "visitor": the visitor's own share is used up, and not the day's.
const CONNECT = `connect your own AI provider in ${SETTINGS}`;
export const OUTSIDE_NOTICES = {
  "used-up": (site) => `${site}'s trial model for outside sites is used up for today. To ask now, ${CONNECT}: your key goes straight to your provider.`,
  "visitor-day": (site, calls) => `${site}'s trial model answers outside sites up to ${calls} calls a day from one internet address, and yours has reached that.`,
  "visitor-minute": (site, calls) => `${site}'s trial model answers outside sites up to ${calls} calls a minute from one internet address, and yours has reached that. Try again in a minute.`,
  off: () => `Outside sites are asked on your own AI provider. Connect one in ${SETTINGS}.`,
  busy: (site) => `${site}'s trial model for outside sites is busy right now. Try again in a minute, or ${CONNECT}.`,
  "too-large": (site) => `This site's assistant sends more than ${site}'s trial model for outside sites takes. To ask it, ${CONNECT}.`,
};
export function trialNotice({ code, limit = null }, { site, day, minute }) {
  const visitor = limit === "visitor" && { "used-up": ["visitor-day", day], busy: ["visitor-minute", minute] }[code];
  if (visitor) return OUTSIDE_NOTICES[visitor[0]](site, visitor[1]);
  return (OUTSIDE_NOTICES[code] ?? OUTSIDE_NOTICES.busy)(site);
}

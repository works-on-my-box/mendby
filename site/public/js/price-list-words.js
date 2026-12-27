// What price-list.html says: what the assistant chose, what it runs on, and why a call brought no answer. A refusal is said in
// the words that the board has for it (js/board.js; site/test/price-list.test.js compares the two), with this page's button in
// place of the board's step.
import { SITE_NOTICE_MODEL, readRefusal } from "./provider-refusal.js";

export const WAIT_S = 90; // what one message of the assistant gets on the main page

export const price = (usd) => `$${Number.isInteger(usd) ? usd : usd.toFixed(2)}`;
export const readWords = ({ name, usd }) => `Read as “${name}”: ${price(usd)}.`;
export const DECLINED = "Declined: none of your lines covers this order.";
export const UNCLEAR = "The assistant chose no line of your price list and did not decline either. Press the button again.";
export const READING = "Your list and the order are with the assistant…";

// What the assistant runs on. state: "own" (the visitor's provider), "trial" or "needed"; the reason for "needed", and whose
// allowance is used up, as in js/access.js.
const NO_MODEL = { "used-up": "Today's trial allowance is used up.", visitor: "This internet address has used its share of the trial model for today.", off: "The trial model is switched off." };
const BACK = " The trial allowance comes back at 7 PM New York time.";
export function runsOn({ state, provider = "", reason = "", limit = null }, { site, label }) {
  if (state === "own") return `The assistant runs on your own AI provider: ${provider}.`;
  if (state === "trial") return `Trial model on: ${label}, paid for by ${site}.`;
  const why = NO_MODEL[limit] ?? NO_MODEL[reason];
  return why ? `${why}${reason === "used-up" ? BACK : ""}` : "The assistant runs on your own AI model.";
}
// Under the answer: what became of what was typed.
export const WHERE = {
  own: "Nothing here is signed or sent to a contractor. The text goes to the AI provider you connected, as on the main page.",
  trial: (site) => `Nothing here is signed or sent to a contractor. The text goes through ${site}'s server to its trial model, as on the main page.`,
};

export const TRIAL_LINES = {
  "not-reached": "No answer from the trial model reached this page.",
  "used-up": "The trial allowance for today ran out.",
  busy: "The trial model is busy right now.",
  "too-large": "This message is too long for the trial model.",
  off: "The trial model is switched off.",
};
export const VISITOR_LINES = {
  "used-up": "This internet address has used its share of the trial model for today.",
  busy: "Too many calls to the trial model from this internet address in one minute.",
};
export const REFUSED = {
  key: "did not accept the key.",
  denied: "refused this key for this request.",
  model: "does not know this model or this address.",
  unserved: "cannot run this request on this model.",
  region: "says this key belongs to another region.",
  refused: "refused the request.",
};
export const NOT_REACHED = "No answer from your AI provider reached this page.";
const AGAIN = "Press the button again";
// Where the visitor's provider is connected: the page makes a link of these words.
export const SETTINGS = "AI model settings on the main page";
const TODO = {
  key: `Check the key in ${SETTINGS}.`,
  denied: `Check the key and the model in ${SETTINGS}.`,
  model: `Choose another model in ${SETTINGS}.`,
  unserved: `Choose another model in ${SETTINGS}.`,
  region: `Connect again in the key's own region in ${SETTINGS}.`,
  refused: `Switch the connection in ${SETTINGS}.`,
};
const inTime = (s) => (s < 120 ? `${s} s` : `${Math.floor(s / 3600) ? `${Math.floor(s / 3600)} h ` : ""}${Math.ceil((s % 3600) / 60)} min`);
const itSaid = (said) => (said ? ` It said: “${said}”${/[.!?…]$/.test(said) ? "" : "."}` : "");
const CUT_SHORT = /was cut off at its length limit\.$/; // the runtime's words (runtime/llm.js)

// Why there is no answer: { words, needed }. needed: the trial model cannot answer today, for this reason and whose limit.
// result: what the model answered, when that was the trial model's notice; error: what the call threw; late: its time ran out;
// refusals: keepRefusals of provider-refusal.js; trial: the call went to the trial model.
export function noAnswer({ result = null, error = null, late = false, refusals, trial, key = "", model = "" }) {
  const who = trial ? "the trial model" : "your AI provider";
  const Who = trial ? "The trial model" : "Your AI provider";
  const own = `connect your own AI provider in ${SETTINGS}`;
  const again = trial ? `${AGAIN}, or ${own}.` : `${AGAIN}, or switch the connection in ${SETTINGS}.`;
  const ofTrial = (code, limit = null) => {
    const line = (limit === "visitor" && VISITOR_LINES[code]) || (TRIAL_LINES[code] ?? TRIAL_LINES.busy);
    const spent = code === "used-up" || code === "off";
    const todo = spent || code === "too-large" ? `To go on, ${own}.` : code === "not-reached" ? again : `${AGAIN} in a minute, or ${own}.`;
    return { words: `${line} ${todo}`, needed: spent ? { reason: code, limit } : null };
  };
  if (late) return { words: `${Who} did not finish within the ${WAIT_S} seconds each message gets. ${again}` };
  if (result?.model === SITE_NOTICE_MODEL) {
    const { code, limit } = refusals.notice() ?? { code: "busy" };
    return ofTrial(code, limit);
  }
  const text = String(error?.message ?? error ?? "");
  const kept = refusals(text);
  if (kept?.siteModel) return ofTrial(kept.siteModel, kept.limit);
  // The runtime keeps the provider's reply with a refusal by status and with one inside the stream of an HTTP 200.
  if (kept || error?.status) {
    if (trial) return ofTrial("busy");
    const read = readRefusal(error?.status ?? kept.status, error?.body ?? kept.text, key);
    const wait = read.retryS ? ` in ${inTime(Math.ceil(read.retryS))}` : "";
    if (read.kind === "credit") return { words: `${Who} asks for payment before it ${model ? `runs ${model}` : "answers"}.${itSaid(read.said)} Add credit with your provider, or switch the connection in ${SETTINGS}.` };
    if (read.kind === "minute") return { words: `${Who} ${read.tokens ? "limits tokens per minute" : "limits requests per minute"}. ${AGAIN}${wait || " in a minute"}.` };
    if (read.kind === "day") return { words: `${Who}'s daily limit is used up. Connect another provider in ${SETTINGS}.` };
    if (read.kind === "busy") return { words: `${Who} is busy right now${model ? ` (${model})` : ""}. ${AGAIN}${wait}, or choose another model in ${SETTINGS}.` };
    if (read.kind === "limit") return { words: `${Who}'s limit is used up for now. Switch the connection in ${SETTINGS}.` };
    if (read.kind === "error") return { words: `${Who} had an error this time.${itSaid(read.said)} ${again}` };
    return { words: `${Who} ${REFUSED[read.kind]}${itSaid(read.said)} ${TODO[read.kind]}` };
  }
  if (CUT_SHORT.test(text)) return { words: `The answer from ${who} was cut off at its length limit. ${again}` };
  const lost = refusals.unheard(text);
  if (lost === "broke-off") return { words: `The answer from ${who} broke off before it was complete. ${again}` };
  if (lost) return trial ? ofTrial("not-reached") : { words: `${NOT_REACHED} Check the key and the provider's URL in ${SETTINGS}.` };
  // The runtime's own words, for a setup that lacks something: a key, or a model.
  return { words: text || `${Who} gave no answer. ${again}` };
}

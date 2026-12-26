// What a refusal of the visitor's AI provider says: what was refused, by the provider's own code
// for it; else when to try again, read from the provider's text (a limit per minute, a limit per
// day, a busy provider); else what was refused, by its words or by the HTTP status; and the
// provider's own first sentence. Every number comes from that text. The same module runs in the
// browser and in Node.

const MINUTE_WORDS = /per min(?:ute)?\b|PerMinute/i;
const DAY_WORDS = /per day|PerDay/i;
// The limit counts tokens, not requests: Groq's and OpenAI's "tokens per minute (TPM): Limit 8000",
// Google's "InputTokensPerModelPerMinute".
const TOKEN_WORDS = /tokens per (?:min|day)|TokensPer\w*(?:Minute|Day)/i;
// A shared queue of a free model, or a provider short of capacity: trying again soon may work.
const BUSY_WORDS = /rate-limited upstream|shared_pool|high demand|overloaded|temporarily unavailable/i;
export const MINUTE_MAX_S = 120;
// What was refused, by the code in the provider's reply: Otari's and OpenAI's codes, and what
// OpenRouter notes beside its message (that the key's own limit is used up, or which of its
// checks left the model with no endpoint for the request).
const BY_CODE = [
  ["credit", /"(?:budget_exceeded|insufficient_funds|insufficient_quota|credit_balance_exhausted|[a-z_]+_spend_limit_exceeded|openrouter_key_limit)"/],
  ["unserved", /"(?:pricing_required|model_not_allowed|model_not_serving|failed_routing_step)"/],
  ["model", /"(?:model_not_found|invalid_model)"/],
  // Groq: the model spoilt its own call of a tool, once in a while, with nothing wrong in the request.
  ["error", /"tool_use_failed"/],
];
// The same by the provider's words, where it sends no code, or the status says something else:
// OpenRouter, Otari, Anthropic (no money left is its HTTP 400) and Google (a wrong key is its 400).
const BY_WORDS = [
  ["credit", /key limit exceeded|credit balance is too low/i],
  ["unserved", /no (?:eligible endpoint|endpoints found|pricing is configured)/i],
  ["model", /not a valid model/i],
  ["key", /valid API key/i],
];
// The same by the status of a refusal whose text says none of it.
const BY_STATUS = { 401: "key", 402: "credit", 403: "denied", 404: "model", 421: "region", 429: "limit" };
const SAID_MAX = 160;
// An answer that broke off after it had begun, as Chromium, Firefox and Safari word it. WebKit's
// "Load failed" is also its word for a call with no answer, so the runtime puts its own message
// (provider-error.js) in its place.
const BROKE_OFF_WORDS = /^(?:network error$|Error in input stream$|The network connection was lost\.?$|Couldn.t connect to the (?:local )?AI router )/;
// How long the page waits for the visitor's provider to list its models (headers and body)
// before it goes on without the list, as for a provider that publishes none. It must stay under
// START_HOLD_MS (board.js): a press then becomes a turn before the board lets the controls go.
export const CATALOG_MAX_MS = 20_000;
// The model name of the site's trial model's notice (lib/site-model.js, NOTICE_MODEL): a
// visitor's state, the allowance used up, the trial model off or busy, answered with HTTP 200 as
// the model's own answer. The runtime's trace names it as the model that answered.
export const SITE_NOTICE_MODEL = "site-notice";
// What the runtime's trace says of a message whose agents' 90 seconds ran out (runtime/runner.js,
// OUT_OF_TIME): it stops their model calls then, whatever the provider was doing. Kept here too,
// since the page loads the runtime later than this module, and works without it; a test compares
// the two.
export const OUT_OF_TIME = "The agents did not finish within the 90 seconds each message gets. Try again, or if your AI model is slow, choose a faster one in ⚙ AI model settings.";

// "41.968s", "16h27m22.1s", "1m30s", "820ms": seconds, or null.
export function durationSeconds(token) {
  const m = /^(?:(\d+)h)?(?:(\d+)m(?!s))?(?:(\d+(?:\.\d+)?)(ms|s))?$/.exec(String(token).replace(/\.$/, ""));
  if (!m || !(m[1] || m[2] || m[3])) return null;
  return Number(m[1] ?? 0) * 3600 + Number(m[2] ?? 0) * 60 + Number(m[3] ?? 0) / (m[4] === "ms" ? 1000 : 1);
}

// How long the provider asks to wait, in seconds, or null when its text names no time.
export function retrySeconds(text) {
  const said = String(text ?? "");
  const token = /(?:retry|try again) in ([\d.hms]+)/i.exec(said)?.[1];
  if (token != null && durationSeconds(token) != null) return durationSeconds(token);
  const delay = /"retryDelay":\s*"(\d+(?:\.\d+)?)s"/.exec(said)?.[1];
  if (delay != null) return Number(delay);
  const after = /retry after (\d+(?:\.\d+)?) ?s(?:ec(?:ond)?s?)?\b/i.exec(said)?.[1];
  return after != null ? Number(after) : null;
}

// The provider's own words in its reply: the first sentence, cut at a word to SAID_MAX
// characters. The reply is JSON with the words in error.message, error, message or detail
// (Google puts it in a list), or plain text. null when there are none to show: an HTML page,
// JSON without them, a reply cut off in the middle. The visitor's key, when the provider repeats
// it, is cut out first, as the runtime does in the chat.
function firstSentence(text, key) {
  let raw = String(text ?? "").trim();
  // With no reply kept, the text is the runtime's short message: only what it quotes is the
  // provider's.
  if (/^The AI provider\b.*?\(HTTP \d{3}\)\./.test(raw)) raw = / It said: "(.*)"$/.exec(raw)?.[1] ?? "";
  let reply;
  try {
    reply = JSON.parse(raw);
  } catch {
    reply = /^[[{]/.test(raw) ? null : raw;
  }
  if (Array.isArray(reply)) reply = reply[0];
  const found = [reply, reply?.error?.message, reply?.error, reply?.message, reply?.detail]
    .find((x) => typeof x === "string" && x.trim())?.replace(/\s+/g, " ").trim();
  if (!found || found.startsWith("<")) return null;
  const words = withoutKey(found, String(key ?? "").trim());
  const end = words.search(/[.!?] /);
  const sentence = end > 0 ? words.slice(0, end + 1) : words;
  if (sentence.length <= SAID_MAX) return sentence;
  const space = sentence.lastIndexOf(" ", SAID_MAX - 1);
  return `${sentence.slice(0, space > 0 ? space : SAID_MAX - 1)}…`;
}

// A short key is a word typed for a local model that needs none, such as "x": it is cut out only
// where it stands alone, not from the middle of the provider's words.
function withoutKey(words, key) {
  if (!key) return words;
  if (key.length >= 8) return words.replaceAll(key, "[key removed]");
  return words.replace(new RegExp(`(^|[^\\w-])${key.replace(/\W/g, "\\$&")}(?![\\w-])`, "g"), "$1[key removed]");
}

// kind: "minute" (a wait of up to two minutes, or the text speaks of a minute), "day" (a
// limit per day, or a longer wait), "busy" (a shared queue or short of capacity, by its words or by
// HTTP 503 or 529), "limit" (any other 429); by the provider's code, or with no wait in the text by
// its words or the status: "key", "credit", "denied", "model" (one the provider does not know),
// "unserved" (one it knows and does not run for this request), "region", "error" (any other 5xx, or a call of a
// tool that its model spoilt: the provider's own fault) or "refused" (any other). said: the provider's own first sentence, without
// the visitor's key, or null. tokens: the limit it names counts tokens, not requests; the number is
// then in tokensPerMinute, else in perMinute or perDay. holdS: how long a new request would be
// refused, when the text says so.
export function readRefusal(status, text, key = "") {
  const said = String(text ?? "");
  const http = Number(status);
  const retryS = retrySeconds(said);
  const limit = Number(/\blimit:? (\d+)/i.exec(said)?.[1]) || null;
  const tokens = TOKEN_WORDS.test(said);
  let wait = null;
  if (BUSY_WORDS.test(said) || http === 503 || http === 529) wait = "busy";
  else if ((retryS != null && retryS <= MINUTE_MAX_S) || MINUTE_WORDS.test(said)) wait = "minute";
  else if (DAY_WORDS.test(said) || retryS != null) wait = "day";
  const by = (list) => list.find(([, mark]) => mark.test(said))?.[0];
  const kind = by(BY_CODE) ?? wait ?? by(BY_WORDS) ?? BY_STATUS[http] ?? (http >= 500 ? "error" : "refused");
  return {
    kind, http, said: firstSentence(said, key), retryS, tokens,
    perMinute: MINUTE_WORDS.test(said) && !tokens ? limit : null,
    tokensPerMinute: MINUTE_WORDS.test(said) && tokens ? limit : null,
    perDay: DAY_WORDS.test(said) && !tokens ? limit : null,
    holdS: retryS ?? (kind === "minute" ? 60 : null),
  };
}

// The runtime reports a refused model call as a short message with the status in brackets,
// "The AI provider at <host> has reached its limit (HTTP 429). …", and at most the first
// sentence of the provider's text, which leaves out the limit and the time to wait. The
// page keeps the whole text of each refused chat call that goes through this window's fetch,
// and finds it again by the status. The site's trial
// model refuses a request that is not the site's own, or too long, in one plain sentence, which
// the runtime shows as it is, with its code in X-Site-Model: the page finds it by the sentence
// and keeps the code. A visitor's state (used up, off, busy) the trial model answers with HTTP
// 200, its notice, with the code in X-Site-Model too: the page keeps the code, read by
// lookup.notice().
// A model list request (GET …/models) with no signal of its own ends after CATALOG_MAX_MS, its
// body included: the runtime then goes on as for a provider with no list. No other request is
// changed.
// Two failures come with no refusal to read. A chat call the browser gave the page no answer to:
// a refusal the provider sent without allowing this site to read it, a model server that is not
// running, a mistyped address; the browser does not say which. And an answer that broke off after
// it had begun. The browsers' words do not always tell them apart, but only the first makes the
// page's own fetch fail, and the runtime reports it before anything else runs in the page.
// Returns lookup(error) -> { status, text, at, siteModel } or null for any other error,
// lookup.unheard(error) -> "not-reached", "broke-off" or null, for such an error, and
// lookup.notice() -> { code, limit } of the trial model's latest notice, or null; limit: "visitor" when it is the
// visitor's own share that is used up, and not the site's (X-Site-Model-Limit).
export function keepRefusals(win) {
  const kept = [];
  let noAnswer = false;
  const send = win.fetch.bind(win);
  win.fetch = async (input, init) => {
    const url = String(input?.url ?? input).split("?")[0];
    const method = String(init?.method ?? input?.method ?? "GET").toUpperCase();
    if (method === "GET" && url.endsWith("/models") && !(init?.signal ?? input?.signal)) {
      init = { ...init, signal: AbortSignal.timeout(CATALOG_MAX_MS) };
    }
    const response = await send(input, init).catch((error) => {
      // A call that was stopped, by the visitor or because the message's 90 seconds ran out
      // (OUT_OF_TIME), says nothing of the provider: its own signal has aborted.
      const stopped = error?.name === "AbortError" || (init?.signal ?? input?.signal)?.aborted;
      if (url.endsWith("/chat/completions") && !stopped) {
        noAnswer = true;
        setTimeout(() => { noAnswer = false; });
      }
      throw error;
    });
    if (url.endsWith("/chat/completions")) {
      const siteModel = response.headers.get("X-Site-Model");
      if (!response.ok) {
        const text = await response.clone().text().catch(() => "");
        kept.push({ status: response.status, text, at: Date.now(), siteModel });
      } else if (siteModel) {
        kept.push({ status: response.status, text: "", at: Date.now(), siteModel, limit: response.headers.get("X-Site-Model-Limit") });
      }
      if (kept.length > 20) kept.shift();
    }
    return response;
  };
  const lookup = (error) => fullRefusal(error, kept);
  lookup.unheard = (error) => (noAnswer ? "not-reached" : BROKE_OFF_WORDS.test(String(error ?? "")) ? "broke-off" : null);
  lookup.notice = () => {
    const last = kept.findLast((k) => k.status < 300 && k.siteModel);
    return last ? { code: last.siteModel, limit: last.limit } : null;
  };
  return lookup;
}

export function fullRefusal(error, kept = []) {
  const said = String(error ?? "");
  const trial = said && kept.findLast((k) => k.siteModel && k.text.slice(0, 300) === said);
  if (trial) return trial;
  const status = Number(/\(HTTP (\d{3})\)/.exec(said)?.[1]);
  if (!status) return null;
  return kept.findLast((k) => k.status === status && !k.siteModel) ?? { status, text: said, at: Date.now(), siteModel: null };
}

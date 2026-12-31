// The site's trial model: two Pages Functions that let the assistant run before the visitor
// connects an AI provider of their own (spec §4, "Default inference"; the manifest marks the
// router with llm_router.publisher_funded, so the runtime sends no key to it). Each model call
// of the site's own agents goes on to one small model the site pays for. The spend is capped
// by the limit of the provider key, on the provider's side, not here; how much of it one visitor
// can use is limited in counts.js.
//
// The messages are not stored and not logged, and neither is the visitor's address; the
// console gets only the provider's status code when it refuses. From the visitor's request
// only the messages and the tools go on: the model, the answer's length, the provider and the
// key come from here and from the function's settings.
//
// A second pair of functions, api/outside-model/ (OUTSIDE below), does the same for the assistant of a site that is not on this
// site's list, asked on the page any-site.html: any assistant's rules go, so it has a key of its own with a small limit, and shorter
// calls and fewer of them for one visitor. Neither route ever uses the other's key.
//
//   SITE_MODEL_KEY        the provider key (a Pages secret); without it the trial model is off
//   OUTSIDE_MODEL_KEY     the one for other sites' assistants; without it these run on the visitor's own provider only
//   SITE_MODEL_UPSTREAM   the provider's OpenAI-compatible API, OpenRouter by default
//   COUNTS                a D1 database with the tables of counts.sql; without it nobody's calls are counted
//
// site: { name, agents } from lib/site-model.json, written by site/build.mjs --site-model:
// the product name and the first sentence of the rules of every agent of the site and of its
// partner sites. A call whose system message starts with none of them is refused.

import { DAY_CALLS, dayUsedUp, MINUTE_CALLS, OUTSIDE_LIMITS, overLimit, ownPage } from "./counts.js";

export const MODEL = "qwen/qwen3.8-flash";
export const MODEL_LABEL = "Qwen3.8 Flash";
export const UPSTREAM = "https://openrouter.ai/api/v1";
// Twice the largest request of the three steps (10 KB on this model), and at least 32 KB.
export const MAX_BODY = 32 * 1024;
// Twice the longest answer of one call on this model (935 tokens, its reasoning included), rounded up:
// an answer that runs into the limit is lost.
export const MAX_TOKENS = 2048;
const MAX_MESSAGES = 60;
const MAX_TOOLS = 12;
const STATUS_TTL_MS = 60_000;
const ANSWER_WAIT_MS = 60_000;
const USED_UP_USD = 0.01;

// The page tells the states apart by X-Site-Model. A visitor's state (the allowance used up, the
// trial model off or busy) is answered with HTTP 200, as the model's own answer in the chat: the
// sentence asks for the visitor's provider. A request that is not the site's own, or too long,
// is refused in one sentence of plain text, which the runtime shows in the chat as it is.
// A visitor over a limit of their own (counts.js) gets the state that the page can already act on, used
// up for the day and busy for the minute, with "visitor" in X-Site-Model-Limit; the sentence says whose
// limit it is.
const WAYS_ON = (name) => `connect your own AI provider with the buttons above this chat: your key goes straight to your provider, never to ${name}. You can also open the example run on this page.`;
const NOTICES = {
  "used-up": (name) => `${name}'s trial allowance for today is used up. To go on, ${WAYS_ON(name)}`,
  off: (name) => `${name}'s trial model is switched off. To go on, ${WAYS_ON(name)}`,
  busy: (name) => `${name}'s trial model is busy right now. Try again in a minute, or ${WAYS_ON(name)}`,
  "visitor-day": (name, now) => `${name}'s trial model answers up to ${DAY_CALLS} calls a day from one internet address, and yours has reached that. It comes back at ${midnightUtc(now)} New York time. To go on now, ${WAYS_ON(name)}`,
  "visitor-minute": (name) => `${name}'s trial model answers up to ${MINUTE_CALLS} calls a minute from one internet address, and yours has reached that. Try again in a minute, or ${WAYS_ON(name)}`,
};
const VISITOR_STATES = { "visitor-day": "used-up", "visitor-minute": "busy" };
// The next midnight of UTC, when a day's count and the key's limit begin again, on a clock in New York: "7 PM",
// and "8 PM" in daylight saving time.
const midnightUtc = (now) => new Date(new Date(now).setUTCHours(24, 0, 0, 0))
  .toLocaleTimeString("en-US", { timeZone: "America/New_York", hour: "numeric" }).replace(/\s/, " ");
const TEXTS = {
  "too-large": (name) => [413, `This message is too long for ${name}'s trial model. Connect your own AI provider to send it.`],
  refused: (name) => [400, `This address runs only ${name}'s own assistant.`],
};
const OWN = { key: "SITE_MODEL_KEY", body: MAX_BODY, usedUpUsd: USED_UP_USD, ownAgents: true, notices: NOTICES, texts: TEXTS };

// The route of other sites' assistants. Its sentences are the ones of the page (OUTSIDE_NOTICES in public/js/any-site-words.js), which
// tells the states apart by their codes. Its key has a limit of cents a day: it is used up when less than two calls are left on it.
const CONNECT = "connect your own AI provider in AI model settings on the main page";
export const OUTSIDE = {
  key: "OUTSIDE_MODEL_KEY",
  body: 16 * 1024, // twice the longest call of a contractor's assistant of this template, and at least 16 KB
  usedUpUsd: 0.0006,
  ownAgents: false,
  limits: OUTSIDE_LIMITS,
  notices: {
    "used-up": (name) => `${name}'s trial model for outside sites is used up for today. To ask now, ${CONNECT}: your key goes straight to your provider.`,
    off: () => "Outside sites are asked on your own AI provider. Connect one in AI model settings on the main page.",
    busy: (name) => `${name}'s trial model for outside sites is busy right now. Try again in a minute, or ${CONNECT}.`,
    "visitor-day": (name) => `${name}'s trial model answers outside sites up to ${OUTSIDE_LIMITS.day} calls a day from one internet address, and yours has reached that.`,
    "visitor-minute": (name) => `${name}'s trial model answers outside sites up to ${OUTSIDE_LIMITS.minute} calls a minute from one internet address, and yours has reached that. Try again in a minute.`,
  },
  texts: {
    "too-large": (name) => [413, `This site's assistant sends more than ${name}'s trial model for outside sites takes. To ask it, ${CONNECT}.`],
    refused: (name) => [400, `This address answers only ${name}'s own page.`],
  },
};
// The model name of the notice's chunks: the page knows the notice by it in the runtime's trace.
export const NOTICE_MODEL = "site-notice";

// A refusal: one sentence of plain text, its code in X-Site-Model, no CORS header. For a
// visitor's state, the notice below instead.
export function refusal(name, code, status = null, now = Date.now(), route = OWN) {
  if (route.notices[code]) return notice(name, code, now, route);
  const [usual, text] = route.texts[code](name);
  return new Response(text, {
    status: status ?? usual,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Site-Model": code },
  });
}

// A visitor's state as a model's answer: HTTP 200, a stream of chat completion chunks with the
// sentence and the end of the answer, its code in X-Site-Model, no CORS header. No error object
// and no tool call is in it, so the runtime shows the sentence in the chat and the turn ends.
export function notice(name, code, now = Date.now(), route = OWN) {
  const chunk = (delta, finish) => `data: ${JSON.stringify({ id: "notice", object: "chat.completion.chunk", model: NOTICE_MODEL,
    choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  const body = chunk({ role: "assistant", content: route.notices[code](name, now) }, null) + chunk({}, "stop") + "data: [DONE]\n\n";
  const visitor = VISITOR_STATES[code];
  return new Response(body, {
    status: 200,
    headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store", "X-Site-Model": visitor ?? code, ...(visitor ? { "X-Site-Model-Limit": "visitor" } : {}) },
  });
}

// POST /api/model/chat/completions: the call as the runtime makes it, answered by the
// provider's stream as it is. route: OUTSIDE for POST /api/outside-model/chat/completions.
export async function chat(request, env, site, { fetch: send = fetch, now = Date.now(), route = OWN } = {}) {
  const refuse = (code, status) => refusal(site.name, code, status, now, route);
  if (request.method !== "POST") return refuse("refused", 400);
  if (!ownPage(request)) return refuse("refused", 403);
  // The runtime sends no key to this router; a key here is a visitor's key in the wrong place.
  if (request.headers.has("Authorization")) return refuse("refused", 403);
  if (!/^application\/json\s*(;|$)/i.test(request.headers.get("Content-Type") ?? "")) return refuse("refused", 400);
  const text = await readUpTo(request, route.body);
  if (text === null) return refuse("too-large");
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    return refuse("refused", 400);
  }
  const wrong = check(body, route.ownAgents ? site.agents : null);
  if (wrong) return refuse("refused", wrong);

  const key = env?.[route.key];
  if (!key) return refuse("off");
  const over = await overLimit(request, env, now, route.limits);
  if (over) return refuse(over);
  const call = { model: MODEL, messages: body.messages };
  if (body.tools?.length) Object.assign(call, { tools: body.tools, tool_choice: "auto" });
  Object.assign(call, { stream: true, max_tokens: MAX_TOKENS });

  // A provider that has not started its answer within a minute counts as busy; once it has,
  // the stream runs as long as it takes.
  const waiting = new AbortController();
  const timer = setTimeout(() => waiting.abort(), ANSWER_WAIT_MS);
  let answer;
  try {
    answer = await send(`${upstreamOf(env)}/chat/completions`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify(call),
      signal: waiting.signal,
    });
  } catch {
    console.log("trial model: no answer from the provider");
    return refuse("busy");
  } finally {
    clearTimeout(timer);
  }
  if (answer.ok) {
    return new Response(answer.body, { status: 200, headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-store" } });
  }
  console.log(`trial model: the provider answered ${answer.status}`);
  answer.body?.cancel().catch(() => {});
  if (answer.status === 401) return refuse("off");
  if (answer.status === 402 || answer.status === 403) return refuse("used-up");
  return refuse("busy");
}

// GET /api/model/status -> { state: "on" | "used-up" | "off", model }. The state comes from the
// provider's free key lookup, kept for a minute; when the lookup fails the state is "on" (a
// refusal at the step is handled all the same). For a visitor who has reached their own limit of the
// day (counts.js) it is "used-up", with limit: "visitor".
const known = new Map();
export async function status(env, { request = null, fetch: send = fetch, now = Date.now(), route = OWN } = {}) {
  const [state, visitor] = await Promise.all([keyState(env, send, now, route), request && dayUsedUp(request, env, now, route.limits)]);
  const said = state === "on" && visitor ? { state: "used-up", limit: "visitor" } : { state };
  return new Response(JSON.stringify({ ...said, model: MODEL_LABEL }), {
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

async function keyState(env, send, now, route) {
  const key = env?.[route.key];
  if (!key) return "off";
  const upstream = upstreamOf(env);
  const kept = known.get(`${route.key} ${upstream}`);
  if (kept && now - kept.at < STATUS_TTL_MS) return kept.state;
  let state = "on";
  try {
    const answer = await send(`${upstream}/key`, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10_000) });
    if (answer.status === 401) state = "off";
    else if (answer.ok) {
      const left = (await answer.json())?.data?.limit_remaining;
      if (typeof left === "number" && left <= route.usedUpUsd) state = "used-up";
    } else {
      answer.body?.cancel().catch(() => {});
    }
  } catch {
    // The lookup failed: "on".
  }
  known.set(`${route.key} ${upstream}`, { at: now, state });
  return state;
}

const upstreamOf = (env) => String(env?.SITE_MODEL_UPSTREAM || UPSTREAM).replace(/\/+$/, "");

// The status of a refusal, or null when the body is a call of one of the site's own agents; agents null: of anybody's.
function check(body, agents) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return 400;
  const { messages, tools, stream } = body;
  if (stream !== true) return 400;
  if (!Array.isArray(messages) || !messages.length || messages.length > MAX_MESSAGES) return 400;
  if (tools !== undefined && (!Array.isArray(tools) || tools.length > MAX_TOOLS)) return 400;
  const first = messages[0];
  if (first?.role !== "system" || typeof first.content !== "string") return 403;
  return !agents || agents.some((start) => first.content.startsWith(start)) ? null : 403;
}

// The request body as text, or null when it is longer than max bytes.
async function readUpTo(request, max) {
  if (Number(request.headers.get("Content-Length")) > max) return null;
  if (!request.body) return "";
  const reader = request.body.getReader();
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

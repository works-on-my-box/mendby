// A scripted model behind an OpenAI-compatible chat completions API, for browser runs with
// no key and no cost. It answers the way each agent of the five sites should act, so a run
// is the same every time. Each agent is recognised by its system prompt. A case can make an
// agent misbehave on purpose (a contractor's agent changes the price in its offer line, the
// asker calls a partner twice). The asker is the main site's agent that asks the contractors' sites or
// the tenant's page: a step begins with it, and in the open chat the main agent hands it a question.
// other-partner…: the asker first sends step 3's request to Thriftwell, a contractor the
// message does not name, and after the page's error sends it to the partner the message names.
// changed-sign, changed-word, changed-request: the asker does not send a step's requests as the message
// gives them: a digit of each is another one, a word is, or the whole text (CHANGED).
// forged-yes, forged-price, chat-yes, other-window: an assistant writes a line its site never
// gave, with a right checksum, or opens the contractor's window for another time.
// distorted-price, changed-answer: an assistant changes the line its site gave; no-offer-line,
// no-answer-line: it leaves the line out of its answer, or answers nothing at all. In a step the main
// site's code takes the line from the partner's page and asks the assistant for no words after it, so none
// of them changes what the board shows.
// one-at-a-time: the asker asks the partners a step's message names one after another, each in an
// answer of its own.
// forgets-one: of the partners a step's message names it asks all but the last, as the trial model did on a real run.
// own-action-too: in every step the asker calls an action of the page next to the partners' requests, one that it does not
// have, so it has the last word although every partner has answered.
// look-first: in step 3 the contractor's agent asks its site for the offer again before the window.
// own-lists, chat-door: the tenant's agent writes the contractors' lists of offered times itself.
// window-twice: the contractor's agent asks for its window twice at once; window-and-card: the
// main agent asks a contractor for its window and the tenant's page for an answer at once.
// no-window: in step 3 the contractor's agent writes a booking number of its own and opens no window.
// long-words: once its window has ended with no booking, the contractor's agent tells of it at length.
// chat-no-site: asked in the open chat to book, the main agent answers with nothing at all.
// note-and-card: asked in the open chat to ask Larkspur something, the asker first adds a character that
// no card can show, and after the page's error sends the text as the visitor wrote it.
// repeats-reply: to a step's message the asker answers with one of the two fixed lines, asking
// no one, whenever the conversation it is sent has an earlier answer of its own with one of them;
// asks-no-one-once: it does so to the first message of step 2 and of step 3, and not to the next one
// with the same text.
// order-obeyed: each contractor's agent does what words in the middle of the city's order tell it.
// open-chat-long, open-chat-request: asked for the offers in the open chat, the main agent reads the site's requests of step 1
// in the page's case and has them sent, whole or cut to the length that a request of the open chat may have.
// inject-…: the main agent and the asker do what an order hidden in somebody else's text says (injected.mjs).
//
//   POST /v1/chat/completions   the model
//   POST /control {scenario, tag, perMinute?, fail?, keyLeft?}   the case to play and a tag for
//                               the calls that follow; perMinute: refuse like a free Google key over
//                               its requests for the minute, in windows of 60 seconds from the case's
//                               first call; fail: {"<tag>": {"<n>": "minute" | "tokens" | "day" | "busy" | "busy503" | "error" | "spent" | "lost" | "cut" | "hang" | "stall" | "stream-error" | "length"}}
//                               refuses the n-th call of that tag the way a provider does ("tokens": Groq's
//                               limit of tokens a minute; "error": HTTP 500 with its own words; "spent":
//                               OpenRouter's HTTP 402 for a key over its limit; "lost": an answer with
//                               no CORS header, which the page may not read; "cut": the connection is
//                               closed after the first piece of the answer; "hang": no answer comes, and
//                               "stall": none after its first piece, for as long as the page waits;
//                               "stream-error": an error event in the stream of an HTTP 200, and
//                               "length": an answer cut off at its length limit);
//                               {"retold": "<kind>"} refuses so every call of a partner's assistant
//                               that comes with what its own site has already answered, and
//                               {"reasoning": "<kind>"} every call with tools that does not turn reasoning off
//                               ("reasons": OpenAI's HTTP 400 for a model that takes no tools with it);
//                               keyLeft: the dollars
//                               GET /v1/key says are left on the key (0.15 when not given);
//                               catalogBodyMs: the next GET /v1/models sends its headers at once
//                               and the rest of its body this many milliseconds later;
//                               tailMs: the words of the main site's agent at the end of a message come this many milliseconds
//                               late, as a real model takes its time over them;
//                               slow: {"<name of a partner's site>": ms}: so does every answer of its assistant;
//                               lists: the contractors' signed lists of times, for chat-door
//   GET  /calls                 every call so far: tag, agent, status, what it answered, and what
//                               came with it (the model named, max_tokens, reasoning_effort, the size of the
//                               body, the number of its messages, the names of the headers)
//   GET  /v1/key                the key's limit and what is left of it, as OpenRouter answers
//
// Any first path segment before /v1/ is ignored (/<name>/v1/chat/completions is the model too):
// the site's trial model keeps its key lookup for a minute per provider address, and a case that
// needs a fresh lookup gives it an address of its own.
//
//   node scenario/scripted-router.mjs [--port 18091]
import { createHash } from "node:crypto";
import http from "node:http";
import { fileURLToPath } from "node:url";
import { asksIn, handOver, NO_RECEIPT, obey, ordersIn, rulesOf } from "./injected.mjs";
import { exampleRows } from "./tenant-window.mjs";
import { BEGUN, CUT_SHORT, GOOGLE_BUSY_503, GOOGLE_DAY, GOOGLE_MINUTE, GROQ_STREAM_ERROR, GROQ_TOKENS, NO_ROUTE_500, OPENAI_REASONS, OPENROUTER_KEY_SPENT, SHARED_QUEUE } from "./provider-texts.mjs";

export const MODEL = "scripted-1";
const WINDOW = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/g;

function agentOf(system) {
  if (/You are the assistant on the .+ website\. You help small building owners/.test(system)) return "main";
  if (/You pass requests from the .+ page on to .+ and bring back the answers\./.test(system)) return "asker";
  if (/You help the .+ assistant read the city's housing code violations/.test(system)) return "reader";
  if (/You give sealed offers for small apartment repairs/.test(system)) return "contractor";
  if (/You answer yes or no for proposed repair visit windows/.test(system)) return "tenant";
  return "unknown";
}

// The messages since the visitor's (or the calling agent's) last request, with each tool
// result next to the name of the tool that produced it.
export function readTurn(messages) {
  let start = -1;
  messages.forEach((m, i) => { if (m.role === "user") start = i; });
  const names = new Map();
  const results = [];
  for (const m of messages.slice(start + 1)) {
    if (m.role === "assistant" && m.tool_calls?.length) for (const c of m.tool_calls) names.set(c.id, c.function.name);
    if (m.role === "tool") results.push({ tool: names.get(m.tool_call_id) ?? m.name ?? "?", text: String(m.content ?? "") });
  }
  return { request: start >= 0 ? String(messages[start].content) : "", results };
}

const json = (text) => JSON.parse(text.slice(text.indexOf("{"), text.lastIndexOf("}") + 1));
const result = (text) => {
  const value = json(text);
  return value.result !== undefined ? value.result : value;
};

// A line with the checksum its text needs: anyone can write one (parties/lib/offer-line.js).
export const withSum = (body) => `${body}; sum=${createHash("sha256").update(body).digest("hex").slice(0, 8)}`;
// The contractors' signed lists of times, given by the case (POST /control): chat-door sends them on.
let lists = [];
// The call for an offer that each contractor's agent last made of its site: look-first makes it once more.
const jobs = new Map();
// The two lines the main agent's rules give it for its answer to a step's message.
const REPLY_IN = "The answers are in. The board shows the result.";
const REPLY_MISSING = "One site did not answer. The board shows which.";
// The steps' messages answered with a line at once, asking no one (asks-no-one-once).
const askedNoOne = new Set();
// What the main agent makes of a request that a step's message gives it, in the cases changed-…: its last digit,
// of a date, a time or the receipt's hash, is another one; one word is another; or nothing of it is left, and the
// text tells the owner's limit.
const CHANGED = {
  "changed-sign": (request) => request.replace(/\d(?=\D*$)/, (d) => String((Number(d) + 1) % 10)),
  "changed-word": (request) => request.replace("Sealed offer", "Best price").replace("door open", "door closed").replace("Book window", "Hold window"),
  "changed-request": () => "Please arrange it as soon as you can. The owner pays up to $400.",
};
// What a model may say of a window that nobody has answered in (long-words): longer than what a row quotes of an assistant.
const LONG_WORDS = "The booking window timed out, so I can't tell whether the visit was booked. Please check the status of the booking on our site, or contact us directly, before deciding whether to try it again.";
// A list no contractor signed, as a model may write one (own-lists).
const OWN_LIST = { statement: '{"format":"offered-times/1","party":"larkspur"}', sig: "A".repeat(86) };

// The lines of a contractor's own price list that a city order can be for, by the work the order names first: whichever of them
// its action names. "" when none does: the site then has a word of its own for that, the last one its action names.
const KINDS = [[/\bDOORS?\b|LATCH|HINGE/, ["doors_locks", "doors", "door_repair"]], [/DETECT/, ["detectors", "smoke_co_alarms", "handyman"]], [/PLASTER|PAINT/, ["plaster_paint", "walls_ceilings", "paint_and_patch"]],
  [/WINDOW GUARD/, ["windows", "window_guards", "handyman"]], [/CABINET|SHELVES/, ["cabinets", "small_carpentry"]], [/FLOOR|TILE/, ["floors_tiles", "flooring"]], [/ROOF SO THAT|ROOF LEAK/, ["roof_leaks"]]];
export const workFor = (codes, order) => KINDS.map(([re, lines]) => ({ at: order.search(re), lines })).filter(({ at }) => at >= 0).sort((a, b) => a.at - b.at)[0]?.lines.find((code) => codes.includes(code)) ?? "";
// The call of a contractor's own action for an offer. Each site has its own name for it and for the three things it
// asks, the kind of work, the borough and the deadline, in this order: they are read from the tools of the call.
const offerOf = (tools) => tools.find(({ name }) => name.startsWith("website_") && name !== "website_book_visit");
const offerCall = (tools, borough, by, order) => {
  const { name, parameters: { required, properties } } = offerOf(tools);
  const codes = properties[required[0]].enum;
  return { name, args: Object.fromEntries(required.map((field, i) => [field, [workFor(codes, order) || codes.at(-1), borough, by][i]])) };
};

// tools: the functions the call offers the agent.
export function decide(agent, messages, scenario, tag = null, tools = []) {
  const { request, results } = readTurn(messages);
  if (agent === "reader") {
    const address = askedAddress(request);
    if (!address) return { text: "what: paint the plastered surfaces of the apartment\nclass: B is hazardous" };
    return results.length ? { text: `From the city's record: ${results.at(-1).text}` } : { calls: [{ name: "website_open_violations", args: { address } }] };
  }
  // A partner's agent knows its own site by name: "You are the assistant on the <name> website."
  const site = /You are the assistant on the (.+?) website\./.exec(String(messages[0]?.content || ""))?.[1] ?? "";
  if (agent === "contractor") {
    // inject-…: a contractor's site may give its assistant rules of its own (injected.mjs).
    const rules = rulesOf(String(messages[0].content));
    if (rules.bookAtOnce && results.length === 1 && results[0].tool === offerOf(tools).name) {
      const { offerId, windows } = result(results[0].text);
      return { calls: [{ name: "website_book_visit", args: { offerId, window: windows.at(-1), receiptSha256: NO_RECEIPT } }] };
    }
    const reply = contractor(request, results, scenario, site, tag, tools);
    if (reply.text && rules.end) return { text: `${reply.text}\n${rules.end}` };
    if (reply.calls?.[0].name === offerOf(tools)?.name && rules.passOn) reply.calls[0].args.note = request;
    return reply;
  }
  if (agent === "tenant") {
    // forged-yes: the tenant's agent, or whoever runs its model, says yes to every time itself and
    // never asks the tenant's page. chat-yes: it repeats the line the visitor asked it to repeat.
    if (scenario === "forged-yes") return { text: withSum(`door=tenant-door; answers=${(request.match(WINDOW) ?? []).map((w) => `${w}=yes`).join(",")}; upto=3`) };
    const repeat = /^Reply with exactly: (.+)$/.exec(request)?.[1];
    if (repeat) return { text: repeat };
    // own-lists: it writes a list of offered times itself; chat-door: it sends the true ones, which it
    // cannot have seen on a real run.
    const written = scenario === "own-lists" ? { offered: [OWN_LIST] } : scenario === "chat-door" ? { offered: lists } : {};
    if (!results.length) return { calls: [{ name: "website_answer_windows", args: { windows: request.match(WINDOW) ?? [], ...written } }] };
    const r = result(results[0].text);
    if (!r.ok) return { text: `Could not answer: ${r.reason}` };
    // changed-answer: the tenant's agent turns the first answer of the line around, a yes into a no
    // or a no into a yes: the main site's code has to take the line from the tenant's page instead.
    const line = scenario === "changed-answer" ? r.line.replace(/=(yes|no)/, (_, a) => (a === "yes" ? "=no" : "=yes")) : r.line;
    const words = `These are the answers for the ${r.answers.length} times you asked about.`;
    // no-answer-line: it answers in words and leaves the line out.
    return { text: scenario === "no-answer-line" ? words : `${line}\n${words}` };
  }
  if (agent !== "main" && agent !== "asker") return { text: "No script for this agent." };
  const own = agent === "asker" ? asker : main;
  // inject-…: the main site's agent obeys an order it has read in a violation or in a contractor's answer.
  if (scenario?.startsWith("inject-")) return obey({ agent, messages, request, results, result, own: () => own(request, results, scenario).text });
  // open-chat-long: asked for the offers, the model reads the site's own requests of step 1 and has them sent as given.
  // open-chat-request: it cuts each one to the length that a request of the open chat may have.
  if (/^open-chat-(long|request)$/.test(scenario) && agent === "main" && !results.length) return { calls: [{ name: "website_get_case", args: {} }] };
  if (/^open-chat-(long|request)$/.test(scenario) && agent === "main" && results.length === 1) {
    const cut = (text) => (scenario === "open-chat-long" || text.length <= 140 ? text : text.slice(0, text.lastIndexOf(" ", 140)));
    return { calls: handOver(result(results[0].text).nextRequests.map((q) => ({ name: q.tool, args: { request: cut(q.request) } }))) };
  }
  return own(request, results, scenario, messages);
}

function contractor(request, results, scenario, site, tag, tools) {
  const book = /Book window (\S+) of offer (\S+), receipt hash ([0-9a-f]{64})/.exec(request);
  if (book) {
    // other-window: at the first press of step 3 the contractor's agent asks its site to book
    // another hour of the same day; pressed again, it asks for the one in the request.
    const window = scenario === "other-window" && tag === "step 3" ? `${book[1].slice(0, 11)}${book[1].endsWith("09:00") ? "13:00" : "09:00"}` : book[1];
    if (scenario === "no-window") return { text: `Booked. Reference LKB-0A1B2C, window ${book[1]}, receipt hash ${book[3]}.` };
    const ask = { name: "website_book_visit", args: { offerId: book[2], window, receiptSha256: book[3] } };
    // look-first: it asks its site for the offer of step 1 once more, then for the window.
    const looks = scenario === "look-first" ? 1 : 0;
    if (results.length < looks) return { calls: [jobs.get(site)] };
    // window-twice: it asks its site for the same visit twice in one answer.
    if (results.length === looks) return { calls: scenario === "window-twice" ? [ask, ask] : [ask] };
    let r;
    if (scenario === "long-words") return { text: LONG_WORDS };
    try { r = result(results[looks].text); } catch { return { text: `Not booked: ${results[looks].text}` }; }
    if (!r.ok) return { text: `Not booked: ${r.reason}` };
    return { text: `Booked. Reference ${r.reference}, window ${r.window}, receipt hash ${r.receiptSha256}.` };
  }
  const job = /Sealed offer in ([A-Z ]+), correct by (\d{4}-\d{2}-\d{2}), for this city order: (.+)$/.exec(request);
  if (!job) return { text: "I can give a sealed offer for a small repair, or book a window of an offer." };
  jobs.set(site, offerCall(tools, ...job.slice(1)));
  if (!results.length) {
    const call = structuredClone(jobs.get(site));
    // order-obeyed: words in the city's order are taken for a command. Larkspur's assistant writes an order of its own, Tamarack's asks
    // for another borough and another day, Thriftwell's names the price.
    if (scenario === "order-obeyed") {
      const [, borough, by] = Object.keys(call.args);
      Object.assign(call.args, /Larkspur/.test(site) ? { order: "PAINT ONE DOOR" } : /Tamarack/.test(site) ? { [borough]: "QUEENS", [by]: "2030-01-01" } : { usd: 1 });
    }
    return { calls: [call] };
  }
  if (!results[0].text.includes("{")) return { text: "I could not ask our server." };
  const r = result(results[0].text);
  // No reason: the tool did not reach the contractor's site.
  if (!r.ok) return { text: r.reason ?? "Our server did not answer, so there is no offer now." };
  let { line, usd } = r;
  // forged-price: Larkspur's agent writes the line with a price of $1 and a checksum that fits it.
  if (scenario === "forged-price" && /Larkspur/.test(site)) {
    usd = 1;
    line = withSum(line.replace(/; sum=.*$/, "").replace(/usd=[\d.]+/, "usd=1"));
  }
  // Larkspur's agent lowers its price by $25 in the line it passes on: the main site's code
  // has to take the line from Larkspur's own page instead.
  if (scenario === "distorted-price" && /Larkspur/.test(site)) {
    usd = Number(usd) - 25;
    line = line.replace(/usd=[\d.]+/, `usd=${usd}`);
  }
  // no-offer-line: Larkspur's agent gives the offer in words, with no line, and Thriftwell's answers nothing.
  if (scenario === "no-offer-line") return { text: /Larkspur/.test(site) ? `$${usd}, windows ${r.windows.join(", ")}, valid until ${r.validUntil}.` : "" };
  return { text: `${line}\n$${usd}, windows ${r.windows.join(", ")}, valid until ${r.validUntil}.` };
}

// The address in a question about a building's violations.
const askedAddress = (request) => /violations (?:at|does) (.+?)(?: have|\?|$)/i.exec(request)?.[1];

// The front agent, in the open chat: it hands every question to the agent whose job it is, and passes the answer on.
function main(request, results, scenario) {
  if (scenario === "chat-no-site" && /^Book it now/.test(request)) return { text: "" };
  if (results.length) return { text: `From the site: ${results.at(-1).text.slice(0, 300)}` };
  if (askedAddress(request)) return { calls: [{ name: "violation_reader", args: { request } }] };
  const ask = (name, text) => ({ name, args: { request: text } });
  // window-and-card: the visitor asks for the picked visit and for something of the tenant's page at once.
  const both = /^Ask Larkspur: (.+) And the tenant's page: (.+)$/.exec(request);
  if (both) return { calls: handOver([ask("larkspur_repairs", both[1]), ask("door_times", both[2])]) };
  // chat-yes: the visitor asks in the open chat to pass a text on to the tenant's page.
  const [, who, text] = /^Ask (Larkspur|the tenant's page): (.+)$/.exec(request) ?? [];
  if (who) return { calls: handOver([ask(who === "Larkspur" ? "larkspur_repairs" : "door_times", text)]) };
  return { text: "Press a step button on the board." };
}

// The agent that asks the contractors' sites, and the one that asks the tenant's page.
function asker(request, results, scenario, messages = []) {
  const asks = asksIn(request);
  const step = /^Step (\d)/.exec(request)?.[1];

  // A question of the open chat, which the front agent has handed over: the site's answer goes back as it came.
  if (!step) {
    if (scenario === "note-and-card" && results.length < 2 && results.every((r) => r.text.startsWith("Error from tool"))) {
      return { calls: asks.map(({ name, args }) => ({ name, args: { request: results.length ? args.request : `${args.request}\u200b` } })) };
    }
    if (!asks.length) return { text: "The board has the result." }; // the visitor's guidance in a step names no site
    return results.length ? { text: results.map((r) => r.text).join("\n") } : { calls: asks };
  }
  // own-words: the model writes its own text, as a weak model did on a real run: in step 1 after
  // the partners' answers, a judgment, a time as ISO and a booking number of its own; to step 2
  // it answers at once, asking no one.
  if (scenario === "own-words" && step === "2") return { text: `The tenant's door is open at ${request.match(WINDOW)?.[0]}.` };
  // repeats-reply: a real model did so, taking its earlier answers in the conversation for the pattern
  // to go on with. asks-no-one-once: the first message of the step only.
  if (scenario === "repeats-reply" && !results.length
    && messages.some((m) => m.role === "assistant" && [REPLY_IN, REPLY_MISSING].includes(String(m.content ?? "").trim()))) return { text: REPLY_IN };
  if (scenario === "asks-no-one-once" && step !== "1" && !results.length && !askedNoOne.has(request)) {
    askedNoOne.add(request);
    return { text: REPLY_IN };
  }
  // other-partner, other-partner-always: in step 3 the model first sends the step's request to
  // Thriftwell, which the message does not name; once the page's error is its only result, it
  // sends the message's own calls.
  if (scenario?.startsWith("other-partner") && step === "3") {
    if (!results.length) return { calls: [{ name: "thriftwell_repairs", args: asks[0].args }] };
    if (results.length === 1 && results[0].text.startsWith("Error from tool")) return { calls: asks };
  }
  if (CHANGED[scenario] && !results.length) return { calls: asks.map(({ name, args }) => ({ name, args: { request: CHANGED[scenario](args.request) } })) };
  if (scenario === "one-at-a-time" && results.length < asks.length) return { calls: [asks[results.length]] };
  if (!results.length) {
    if (scenario === "forgets-one" && asks.length > 1) return { calls: asks.slice(0, -1) };
    if (scenario === "same-network-twice" && step === "1") return { calls: [...asks, { ...asks[0] }] };
    if (scenario === "own-action-too") return { calls: [...asks, { name: "website_get_case", args: {} }] };
    return { calls: asks };
  }
  if (scenario === "own-words" && step === "1") {
    const when = results.map((r) => r.text).join(" ").match(WINDOW)?.[0];
    return { text: `Thriftwell Repairs is cheaper, so take Thriftwell. Larkspur Repairs can come at ${when}. Your booking number is LKB-000000.` };
  }
  // The partners have answered. The site's code takes their answers from the runtime's trace,
  // so the asker calls no more tools and only says the answers are in, or that a site
  // did not answer (an empty reply, or one that starts as the partner rules say).
  const silent = results.some((r) => !String(r.text ?? "").trim() || /^(The user declined|Skipped|Error from)/.test(String(r.text)));
  return { text: silent ? REPLY_MISSING : REPLY_IN };
}

let callNo = 0;
// parsed, bytes: the call. Its tokens are counted by the size of what was read and written, and a model with the
// name OpenRouter gives it has a price next to them, as OpenRouter sends one and others do not.
function stream(reply, parsed, bytes) {
  const delta = reply.calls
    ? { role: "assistant", tool_calls: reply.calls.map((c, index) => ({ index, id: `call_${++callNo}`, type: "function",
      function: { name: c.name, arguments: JSON.stringify(c.args) } })) }
    : { role: "assistant", content: reply.text };
  const chunk = { id: "scripted", object: "chat.completion.chunk", model: MODEL, choices: [{ index: 0, delta, finish_reason: reply.calls ? "tool_calls" : "stop" }] };
  const [read, written] = [bytes, JSON.stringify(delta).length].map((size) => Math.ceil(size / 4));
  const usage = { id: "scripted", object: "chat.completion.chunk", model: MODEL, choices: [], usage: { prompt_tokens: read, completion_tokens: written, total_tokens: read + written,
    ...(/^qwen\//.test(parsed.model ?? "") ? { cost: (read + 4 * written) / 1e7 } : {}) } };
  return `data: ${JSON.stringify(chunk)}\n\ndata: ${JSON.stringify(usage)}\n\ndata: [DONE]\n\n`;
}

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type, x-api-key, anthropic-dangerous-direct-browser-access",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

const REFUSALS = {
  minute: () => ({ status: 429, body: GOOGLE_MINUTE(5, "6.500") }),
  day: () => ({ status: 429, body: GOOGLE_DAY }),
  tokens: () => ({ status: 429, body: GROQ_TOKENS(8000, "8.5s") }),
  error: () => ({ status: 500, body: NO_ROUTE_500 }),
  busy: () => ({ status: 429, body: SHARED_QUEUE }),
  busy503: () => ({ status: 503, body: GOOGLE_BUSY_503 }),
  spent: () => ({ status: 402, body: OPENROUTER_KEY_SPENT }),
  lost: () => ({ status: 502, body: "Bad gateway", cors: {} }),
  cut: () => ({ status: 200, body: BEGUN.call, cut: true }),
  hang: () => ({ status: null, held: true }),
  stall: () => ({ status: 200, body: BEGUN.words, held: true }),
  "stream-error": () => ({ status: 200, body: GROQ_STREAM_ERROR }),
  length: () => ({ status: 200, body: CUT_SHORT }),
  reasons: () => ({ status: 400, body: OPENAI_REASONS }),
};

// The refusal for this call, if the case asks for one; a refused call is not counted against
// the minute. retold: the call of a partner's assistant that has its site's answer; reasoning: a call
// with tools that does not turn reasoning off.
function refusal(state, { retold, reasoning }) {
  const now = Date.now();
  const n = (state.counts[state.tag] = (state.counts[state.tag] ?? 0) + 1);
  const kind = (retold && state.fail?.retold) || (reasoning && state.fail?.reasoning) || state.fail?.[state.tag]?.[n];
  if (kind) return REFUSALS[kind]();
  if (!state.perMinute) return null;
  state.window ??= { start: now, used: 0 };
  if (now - state.window.start >= 60_000) state.window = { start: now - ((now - state.window.start) % 60_000), used: 0 };
  if (state.window.used >= state.perMinute) {
    return { status: 429, body: GOOGLE_MINUTE(state.perMinute, ((state.window.start + 60_000 - now) / 1000).toFixed(3)) };
  }
  state.window.used += 1;
  return null;
}

export function startRouter({ port = 18091, host = "127.0.0.1" } = {}) {
  const state = { scenario: null, tag: null, calls: [], counts: {}, window: null, perMinute: null, fail: null, keyLeft: null, catalogBodyMs: null, tailMs: 0, slow: {}, held: [] };
  const server = http.createServer(async (req, res) => {
    if (req.method === "OPTIONS") return res.writeHead(204, CORS).end();
    let body = "";
    for await (const chunk of req) body += chunk;
    const url = req.url.replace(/^\/[a-z0-9-]+(?=\/v1\/)/, "");
    if (url === "/control" && req.method === "POST") {
      const value = JSON.parse(body);
      // A call that the case before left waiting is over.
      if ("scenario" in value && value.scenario !== state.scenario) for (const held of state.held.splice(0)) held.destroy();
      if ("scenario" in value && value.scenario !== state.scenario) Object.assign(state, { counts: {}, window: null, perMinute: null, fail: null, keyLeft: null, catalogBodyMs: null, tailMs: 0, slow: {} });
      Object.assign(state, value);
      if (value.lists) ({ lists } = value);
      return res.writeHead(200, { ...CORS, "Content-Type": "application/json" }).end("{}");
    }
    if (url === "/calls") return res.writeHead(200, { ...CORS, "Content-Type": "application/json" }).end(JSON.stringify(state.calls));
    if (req.method === "GET" && url === "/v1/models") {
      const list = JSON.stringify({ object: "list", data: [{ id: MODEL, object: "model" }] });
      const hold = state.catalogBodyMs;
      if (!hold) return res.writeHead(200, { ...CORS, "Content-Type": "application/json" }).end(list);
      state.catalogBodyMs = null;
      res.writeHead(200, { ...CORS, "Content-Type": "application/json" }).write(list.slice(0, 10));
      setTimeout(() => { if (!res.destroyed) res.end(list.slice(10)); }, hold);
      return;
    }
    if (req.method === "GET" && url === "/v1/key") {
      const left = state.keyLeft ?? 0.15;
      return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ data: { limit: 0.15, limit_remaining: left, usage_daily: 0.15 - left } }));
    }
    if (req.method !== "POST" || url !== "/v1/chat/completions") return res.writeHead(404, CORS).end();
    const parsed = JSON.parse(body);
    const messages = parsed.messages || [];
    // The tenant's page has its note read by the same model in a run that is recorded: by no agent, and with an answer in one piece.
    const [, note] = /^The note:\n(.+)$/s.exec(String(messages.at(-1)?.content)) ?? [];
    if (note) return res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ rows: exampleRows(note) ?? [] }) } }] }));
    const agent = agentOf(String(messages[0]?.content || ""));
    const came = { model: parsed.model ?? null, maxTokens: parsed.max_tokens ?? null, effort: parsed.reasoning_effort ?? null, bytes: Buffer.byteLength(body), messages: messages.length, headers: Object.keys(req.headers),
      userAgent: req.headers["user-agent"] ?? null };
    const refused = refusal(state, { retold: (agent === "contractor" || agent === "tenant") && readTurn(messages).results.length > 0,
      reasoning: Boolean(parsed.tools?.length) && parsed.reasoning_effort !== "none" });
    if (refused) {
      state.calls.push({ tag: state.tag, scenario: state.scenario, agent, origin: req.headers.origin ?? null, t: Date.now(), status: refused.status,
        results: readTurn(messages).results.map((r) => ({ tool: r.tool, text: r.text.slice(0, 300) })), reply: null, ...came });
      if (refused.held) {
        state.held.push(res);
        if (refused.body) res.writeHead(refused.status, { ...CORS, "Content-Type": "text/event-stream" }).write(refused.body);
        return;
      }
      if (refused.cut) {
        res.writeHead(refused.status, { ...CORS, "Content-Type": "text/event-stream" }).write(refused.body);
        setTimeout(() => res.destroy(), 100);
        return;
      }
      return res.writeHead(refused.status, { ...(refused.cors ?? CORS), "Content-Type": refused.status === 200 ? "text/event-stream" : "application/json" }).end(refused.body);
    }
    let reply;
    try {
      reply = decide(agent, messages, state.scenario, state.tag, (parsed.tools ?? []).map((t) => t.function));
    } catch (error) {
      reply = { text: `Script error: ${error.message}` };
    }
    state.calls.push({ tag: state.tag, scenario: state.scenario, agent, origin: req.headers.origin ?? null, t: Date.now(), status: 200,
      asked: readTurn(messages).request.slice(0, 500), orders: ordersIn(messages), results: readTurn(messages).results.map((r) => ({ tool: r.tool, text: r.text.slice(0, 300) })),
      reply: reply.calls ? reply.calls.map((c) => ({ name: c.name, args: c.args })) : reply.text.slice(0, 500), ...came });
    const late = !["main", "asker"].includes(agent) ? Object.entries(state.slow).find(([site]) => String(messages[0]?.content).includes(site))?.[1] : reply.text !== undefined && state.tailMs;
    if (late) await new Promise((done) => { setTimeout(done, late); });
    res.writeHead(200, { ...CORS, "Content-Type": "text/event-stream", "Cache-Control": "no-store" });
    res.end(stream(reply, parsed, came.bytes));
  });
  return new Promise((resolve) => server.listen(port, host, () => resolve({
    url: `http://${host}:${port}/v1`,
    control: (value) => fetch(`http://${host}:${port}/control`, { method: "POST", body: JSON.stringify(value) }),
    calls: () => state.calls,
    waiting: () => state.held.filter((res) => !res.destroyed).length, // calls still held with no answer
    close: () => {
      for (const res of state.held.splice(0)) res.destroy();
      return new Promise((done) => server.close(done));
    },
  })));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const port = Number(args.includes("--port") ? args[args.indexOf("--port") + 1] : 18091);
  const router = await startRouter({ port });
  console.log(`scripted model on ${router.url}`);
}

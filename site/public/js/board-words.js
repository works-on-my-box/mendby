// What the board says, in the visitor's words, built from the same data the site's code
// works with. The messages to the partner sites and what the assistant reads stay as the code
// writes them; only the board's own lines are written here. The same module runs in Node for
// the tests.

import { CITY_SEARCH_URL, namesAddress, officialBuildingUrl, placeOf } from "./nyc-copy.js";
import { DOOR_DAYS, tradeFor } from "./repair.js";
import { day, hoursLong, time } from "./when.js";

const TRADE_WORDS = { plaster_paint: "plaster and paint", doors_floors: "doors and floors", carpentry: "carpentry" };
// The trades a violation's text names; carpentry is the contractors' default for the rest of
// general repair, not something the text says.
const TRADE_TITLES = { plaster_paint: "Plaster and paint", doors_floors: "Doors and floors" };
const tradeWords = (trade) => TRADE_WORDS[trade] ?? String(trade).replace(/_/g, " ");
const titleCase = (s) => String(s).toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
const boroughWords = (borough) => (borough === "BRONX" ? "the Bronx" : titleCase(borough));
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
// What the contractor of the picked visit gets of the violation (bookingArgs in repair.js), and signs the number of.
const CITY_RECORD = "the city's number and text of the violation";

// A violation in plain words, "Plaster and paint · Apartment 11E": its kind of work and where
// it is. Null when the kind of work is not known (not a repair job, or not in the repair list):
// the city's own text is then the only description.
export function violationTitle(violation) {
  if (!violation?.work?.type) return null;
  const kind = TRADE_TITLES[tradeFor(violation)] ?? violation.work.label;
  return `${kind} · ${placeOf(violation.apartment).label}`;
}

// "1f56ebdb…739558ed": a receipt's hash, short.
export const shortHash = (sha256) => `${sha256.slice(0, 8)}…${sha256.slice(-8)}`;

// A party's name as the board shows it: without the "Sample" its data carries, which the tag
// next to the name says instead.
export const isSample = (name) => /^Sample\b/.test(String(name));
export const shownName = (name) => String(name).replace(/^Sample /, "");

// "Sample license SAMPLE-HIC-1001 · active until Sep 30, 2027".
export function licenseLine(c, { today }) {
  const until = c.expires ? day(c.expires, { today }) : null;
  const state = c.status == null ? "not in the register"
    : c.status === "Active" || c.status === "Ready for Renewal" ? `${c.status === "Active" ? "active" : "ready for renewal"}${until ? ` until ${until}` : ""}`
      : c.status === "Expired" ? `expired${until ? ` ${until}` : ""}` : c.status.toLowerCase();
  return `${/^SAMPLE-/.test(c.number) ? "Sample license" : "License"} ${c.number} · ${state}`;
}

// The consent card's question and what the partner gets, for the request the code wrote to this
// partner on this step. Null for any other text, also for that request with a space added: the card
// would not show the space, and spaces can carry a number. With no step running it is always null:
// a request from the open chat goes on the card as it is.
export function consentWords(repair, step, partnerId, requestText) {
  const request = step ? repair.requestTo(partnerId, step) : null;
  if (!request || request !== String(requestText ?? "")) return null;
  const partner = repair.partners.find((p) => p.id === partnerId);
  const today = repair.today();
  if (step === 1) {
    const work = `${tradeWords(repair.trade)}${repair.trade === "carpentry" ? ", the contractors' name for general repair" : ""}`;
    return { title: `Ask ${shownName(partner.name)} for a sealed offer?`,
      gets: `It gets: the kind of work (${work}), the borough (${titleCase(repair.borough)}) and the deadline (${day(repair.violation.correctBy, { today })}). `
        + "Not your address, your limit or your name: the contractor you book gets the address in step 3, and only that one." };
  }
  if (step === 2) {
    const times = repair.doorWindows.map((w) => time(w, { today })).join("; ");
    return { title: "Ask the tenant's page about the door?",
      gets: `It gets: ${plural(repair.doorWindows.length, "visit time")} — ${times}, `
        + "with the contractors' signed lists of the times they offered, so it can see that these times were really offered. It answers yes or no for each and says the longest visit its yes covers. "
        + "Not the address, the apartment, the price or how long each contractor needs." };
  }
  // What goes with the request is what bookingArgs in repair.js sends. The tenant's page signs all its
  // answers at once, so the one to this time cannot go without the others.
  const { decision, subject } = repair.receipt.receipt;
  const address = `the address (${subject.building.address})`;
  const { whole, floor, apartment } = placeOf(subject.violation.apartment);
  const place = floor ? `the place in the building (${floor})` : `the apartment (${apartment})`;
  const others = Object.keys(repair.answers ?? {}).length > 1 ? ", with its answers for the other times you asked about," : "";
  const extra = whole ? `${address} and ${CITY_RECORD}. No apartment door is part of this visit. Not your limit or the other offers.`
    : `${address}, ${place}, ${CITY_RECORD} and the tenant's signed answer: yes to this time${others} and the longest visit its yes covers. Not your limit or the other offers' prices.`;
  return { title: `Ask ${shownName(partner.name)} to book the visit?`,
    gets: `It gets: the visit time (${time(decision.window, { today })}), its own offer number and this agreement's receipt code. With them, from this site's code and not through the AI model: `
      + `${extra} You confirm and type your contact details in its own window, not here.` };
}

// Under a booking with a sample contractor: that nobody is coming, and with a sample tenant's page asked
// about the door, that nobody at the address was asked. "" for a contractor that is no sample.
export function sandboxTail(repair, visit) {
  if (!isSample(visit.contractor)) return "";
  const contractor = shownName(visit.contractor);
  const who = repair.doorNeeded && isSample(repair.tenant.name)
    ? `${contractor} and the tenant's page are samples, so no one is coming and nobody at this address was asked`
    : `${contractor} is a sample site, so no one is coming`;
  return `Sandbox booking: ${who}. With a connected contractor this is their real calendar.`;
}

// What a text of the open chat tells the partner it goes to, of what a step's request to a partner keeps
// back: the owner's limit, the address and the apartment of the repair being planned. A sentence each, for its
// card. The numbers and names are read as people write them ("$1,200", "19 E 109th St", "apt 11-E");
// one told in other words ("three hundred") is not noticed, so no sentence is no promise.
// partnerId: who it goes to. The contractor of the picked visit can book it only from a text with the receipt's code
// in it (isPickedVisit), and its window then gets what it gets in step 3 (bookingArgs): the last sentence says so.
export function textTells(text, repair, partnerId = null) {
  if (!repair.violation) return [];
  const said = String(text).normalize("NFKC");
  const tells = [];
  const numbers = said.matchAll(/(?<!\w|\d[:.,/-])(?:USD? ?)?\$? ?(\d{1,3}(?:,\d{3})+|\d+)(\.\d+)?(?:usd|dollars?|bucks)?(?!\w|[:.,/-]\d)/gi);
  if ([...numbers].some(([, whole, cents = ""]) => Number(whole.replaceAll(",", "") + cents) === repair.ownerLimit)) tells.push(`This message tells them your limit ($${repair.ownerLimit}).`);
  if (namesAddress(said, repair.building.label)) tells.push("This message has the address in it.");
  if (namesPlace(said, placeOf(repair.apartment))) tells.push("This message names the apartment.");
  if (repair.receipt?.receipt.decision.party === partnerId && said.includes(repair.receipt.sha256)) {
    tells.push(`This message can book the picked visit. If the contractor's window opens for that, this site gives it ${repair.doorNeeded
      ? `the address, the apartment, ${CITY_RECORD} and the tenant's signed answer` : `the address and ${CITY_RECORD}`} too.`);
  }
  return tells;
}

// Whether a text names this apartment or floor: "11E" or "11-e" by itself, a plain number or letter only
// after a word for an apartment ("apt 5").
function namesPlace(text, { whole, floor, apartment }) {
  if (whole) return false;
  const sign = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  if (floor) return new RegExp(`\\b${floor}\\b`, "i").test(text);
  const name = apartment.split(/[ -]+|(?<=\d)(?=[A-Z])|(?<=[A-Z])(?=\d)/i).map(sign).join("[ -]?");
  const alone = /\d/.test(apartment) && /[A-Z]/i.test(apartment) ? `|(?<![\\w-])${name.replaceAll("[ -]?", "-?")}(?!\\w|-\\w)` : "";
  return new RegExp(`(?:\\b(?:apartment|apt|unit)\\.? ?#?|#) ?${name}(?!\\w)${alone}`, "i").test(text);
}

// Whether a link the assistant wrote may be clicked: only this site's own pages, the partners' pages
// and the city's pages that this site links itself, each with exactly that address. Anything added to
// an address goes to whoever runs that site, and the assistant knows the owner's limit.
// site: this site's origin; pages: the partners' pages.
export function linkKept(href, { site, pages }) {
  return href.startsWith(`${site}/`) || pages.includes(href) || [CITY_SEARCH_URL, "https://portal.311.nyc.gov/"].includes(href)
    || (/\/\d+$/.test(href) && href === officialBuildingUrl(href.split("/").at(-1)));
}

// Why a contractor's offer is not usable, or its line was refused: one sentence.
export function offerWhy(problems, { today }) {
  if (!problems.length) return "";
  const first = problems[0];
  if (first.kind === "changed") return "Offer refused: the offer line was changed on the way, so it does not match what the contractor's site wrote.";
  if (first.kind === "other-license") return "Offer refused: the license number on the offer is not the one its site declares.";
  if (first.kind === "other-site") return "Offer refused: this offer line is another contractor's.";
  if (first.kind === "not-given") return "Offer refused: the contractor's site did not give this offer line.";
  if (first.kind === "unsigned") return "Offer refused: the contractor's site did not sign this offer.";
  if (first.kind === "signature") return "Offer refused: the signature on this offer does not fit the key on the contractor's site.";
  if (first.kind === "no-key") return "Offer refused: the contractor's signing key could not be read from its site. Press step 1 again.";
  if (first.kind === "day") return "Offer refused: the contractor's site signed this offer on a later day than today on this computer. Check the computer's date.";
  if (first.kind === "times") return "Offer refused: one of its dates or times cannot be read.";
  if (first.kind === "no-length") return "Offer refused: the offer does not say how long the visit takes and whether it finishes the work.";
  if (first.kind === "visits") return `Offer refused: its site says the work is not finished in the visit, only ${plural(first.days, "day")} later. This board agrees a single visit.`;
  if (first.kind === "unknown-key") return "Offer refused: the tenant's page does not know the key this contractor signs with now.";
  if (first.kind === "no-list") return "Offer refused: it came without the signed list of its times, which the tenant's page asks for.";
  if (first.kind === "browser") return "Offer refused: this browser cannot check signatures. Update the browser, or see the example run.";
  if (first.kind === "expired") return `Offer refused: the offer was valid until ${day(first.valid, { today })}.`;
  if (first.kind === "trade") return `Offer refused: the offer is for ${tradeWords(first.trade)} work, and this repair needs ${tradeWords(first.needed)}.`;
  if (first.kind === "borough") return `Offer refused: the offer is for work in ${boroughWords(first.borough)}, and this building is in ${boroughWords(first.needed)}.`;
  if (first.kind === "by") return `Offer refused: the offer was worked out for a deadline of ${day(first.by, { today })}, and this violation's deadline is ${day(first.needed, { today })}.`;
  const why = problems.map((p) => {
    if (p.kind === "price") return `$${p.usd} is over your limit of $${p.limit}`;
    if (p.kind === "far") return `none of its times is within ${DOOR_DAYS} days, as far ahead as the tenant's page answers`;
    if (p.kind === "deadline") return `none of its times is by the deadline (${day(p.date, { today })})`;
    if (p.reason === "not-found") return "its license number is not in the register";
    if (p.reason === "expires") return `its license expires on ${day(p.expires, { today })}, before the offered times`;
    if (p.status === "Expired") return p.expires ? `its license expired on ${day(p.expires, { today })}` : "its license has expired";
    return `its license status is ${p.status}`;
  });
  return `Not usable: ${why.join("; ")}.`;
}

// No visit fits: the contractors that did not answer (silent: their names), what would change it, and the
// refusals no change can fix.
export function outcomeWords(outcome, repair, silent = []) {
  const today = repair.today();
  const nameOf = (offerId) => shownName([...repair.offers.values()].find((o) => o.offerId === offerId)?.name ?? "A contractor");
  const lines = [];
  for (const g of outcome.gaps ?? []) {
    if (g.kind === "maxPrice") lines.push(`Raise your limit by $${g.raiseUsd} and an offer fits.`);
    if (g.kind === "deadline") lines.push(`The earliest offered time is ${plural(g.laterDays, "day")} after the deadline.`);
  }
  for (const f of outcome.facts ?? []) {
    if (f.kind === "credential") lines.push(`${nameOf(f.offer)}: ${offerWhy([{ ...f, kind: "license" }], { today }).replace(/^Not usable: /, "")}`);
    if (f.kind === "access") {
      const short = f.reason === "too-long";
      const declined = short ? [] : f.windows.filter((w) => repair.answers?.[w] === "no");
      if (short) lines.push(`The tenant's page said yes only to visits of up to ${hoursLong(f.maxHours)}, and the visits offered at those times take longer.`);
      if (declined.length === 1) lines.push("The tenant's page said no to the one time we asked about.");
      if (declined.length > 1) lines.push(`The tenant's page said no to all ${declined.length} times we asked about.`);
      if ((short || declined.length) && repair.later?.length) lines.push(`Press step 2 again to ask about ${repair.later.length === 1 ? "the one later time" : `the ${repair.later.length} later times`}.`);
    }
    if (f.kind === "far") lines.push(`No offered time is within ${DOOR_DAYS} days, as far ahead as the tenant's page answers.`);
    // With no offer on the board there is no offered time to speak of.
    if (f.kind === "offer") lines.push(repair.offers.size ? "No offered time is today or later." : "There is no offer to pick from: the contractors' rows say why.");
  }
  const missing = silent.length ? `${listed(silent)} did not answer. ` : "";
  return `${missing}No visit fits yet. ${lines.length ? lines.join(" ") : "None of the offered times works."}`;
}

// "Larkspur Repairs", "Larkspur Repairs and Thriftwell Repairs", "A, B and C".
export const listed = (names) => names.map((name, i, all) => (!i ? name : `${i === all.length - 1 ? " and " : ", "}${name}`)).join("");

// The owner's row with a visit picked: the price next to the limit, and the day on which the visit finishes
// the work, its own (acceptOffers in repair.js takes no other offer), next to the deadline.
export function ownerYes({ priceUsd, window, deadlines: [{ overdueDays, spareDays }] }, limit, { today }) {
  return `Yes: $${priceUsd} is within your limit of $${limit}, and ${overdueDays ? "this is the earliest visit that finishes the work"
    : `the visit finishes the work on ${day(window, { today })}, ${spareDays ? `${plural(spareDays, "day")} before the deadline` : "the day of the deadline"}`}.`;
}

// The tenant's row once its page has answered. A yes that is only for shorter visits than the offered ones is no
// yes to any of them, and no "no" either.
export function doorWords({ receipt, outcome, later }) {
  if (receipt) return "Yes";
  if (outcome?.facts?.some((f) => f.reason === "too-long")) return "Yes, but only to shorter visits";
  return later.length ? "No to these times" : "No: none of the offered times works";
}

// "Why this one", under the picked visit: why this time, what the sites signed about its length, and who
// picked it. site: this site's name.
export function whyThisOne(repair, visit, site) {
  const overdue = Boolean(visit.deadlines?.[0]?.overdueDays);
  const terms = ["your limit", ...(overdue ? [] : ["the deadline"]), "a valid license", ...(repair.doorNeeded ? ["the tenant's yes"] : [])];
  const list = `${terms.slice(0, -1).join(", ")} and ${terms.at(-1)}`;
  const { parties } = repair.receipt.receipt;
  const signed = (id) => !repair.signaturesUnchecked && parties.some((p) => p.id === id && p.signed);
  const name = shownName(visit.contractor);
  const length = signed(repair.receipt.receipt.decision.party) ? `${name}${name.endsWith("s") ? "'" : "'s"} site signed that this one visit of ${hoursLong(visit.hours)} finishes the work`
    + `${signed(repair.tenant.id) ? `, and the tenant's page signed a yes for this time and for visits of up to ${hoursLong(repair.doorMaxHours)}` : ""}. ` : "";
  return `${overdue ? "The deadline has passed, so this is the earliest time" : "The earliest time"} that fits ${list}. ${length}`
    + `Picked by ${site}'s code from the sites' signed answers, not by an AI model. The assistants carried the questions; they cannot change a price, a time or a license check.`;
}

// "Also fits", under the picked visit, for another offer that fits too (alsoFits in repair.js): when and for how
// much, next to the picked visit's window, and the owner's limit that makes the code pick it.
export function alsoFitsWords({ contractor, window, usd, laterDays, lessUsd, limitBelow, atOnce }, picked, { today }) {
  const later = laterDays ? `${plural(laterDays, "day")} later` : window === picked ? "at the same time" : "later the same day";
  const price = lessUsd > 0 ? `$${lessUsd} less` : lessUsd < 0 ? `$${-lessUsd} more` : "the same price";
  const how = limitBelow === null ? "At any limit another offer comes first."
    : `Set your limit below $${limitBelow} and ${atOnce ? "the code picks it" : "press step 2 again: the code then picks it"}.`;
  return `Also fits: ${shownName(contractor)}, ${time(window, { today })}, $${usd} — ${later}, ${price}. ${how}`;
}

// The line under the step buttons: how many model calls the page has made, whose they were, and what the provider
// itself said of their tokens and price; nothing is worked out in its place. calls: Board.calls; site: this site's
// name; on: the model, and who pays for it; again: the page was loaded again, and the calls before that are not here.
export function callsWords(calls, { site, on, again = false }) {
  const add = (list, what) => list.reduce((sum, call) => sum + call[what], 0);
  const whose = [["send", `by ${site}'s assistant to send the requests`], ["read", "by the other sites' assistants to read them"], ["chat", "for the open chat"]]
    .map(([by, words]) => [calls.filter((call) => call.by === by).length, words]).filter(([n]) => n).map((part) => part.join(" "));
  const lost = calls.filter((call) => !call.answered).length;
  const counted = calls.filter((call) => call.tokens !== null);
  const spent = [counted.length ? `${add(counted, "tokens").toLocaleString("en-US")} tokens` : "", counted.length && counted.every((call) => call.usd !== null) ? usdWords(add(counted, "usd")) : ""].filter(Boolean).join(", ");
  const some = counted.length < calls.length ? ` for the ${plural(counted.length, "call")} the provider counted` : "";
  return `Model calls ${again ? "since the page was loaded again" : "so far"}: ${calls.length} — ${whose.join(", ")}. ${lost ? `${lost} brought no answer. ` : ""}${spent ? `${spent}${some}, on` : "On"} ${on}.`;
}

// A provider's price of a few calls, which is mostly a part of a cent.
const usdWords = (usd) => (!usd ? "$0" : usd < 0.0001 ? "less than $0.0001" : `$${usd.toFixed(usd < 1 ? 4 : 2)}`);

// The tenant's row: whose answers these are. A sample page is called one, stands in for the household of the
// violation's place, and none of its answers is a person's.
export function tenantWords(tenant, apartment) {
  const place = placeOf(apartment);
  if (!isSample(tenant.name)) return { name: place.tenant, standsFor: "", said: "" };
  if (place.whole) return { name: "Sample tenant page", standsFor: "", said: "" };
  const where = place.floor ? `the ${place.floor}` : `apartment ${place.apartment}`;
  const lives = /floor$/.test(place.floor) ? "on" : "in";
  return { name: "Sample tenant page", standsFor: `stands in for ${where}`, said: `Sample answers. Nobody who lives ${lives} ${where} was asked.` };
}

// The conversation as the assistant reads it before a step's message: without the steps sent before
// it and without every turn that ended in one of the two fixed lines. The runtime keeps of a turn the
// visitor's text and the assistant's last words, not its calls, so an earlier step reads as "a step's
// message is answered with that line", and a model then answers the next step with the line, asking
// no one. history: the runtime's turns, [{ role, content }]; sent: the texts of the steps' messages
// the board has sent; fixed: the two lines. A text with no answer yet stays.
export function withoutSteps(history, sent, fixed) {
  const kept = [];
  let turn = [];
  for (const entry of history) {
    turn.push(entry);
    if (entry?.role !== "assistant") continue;
    const step = fixed.includes(String(entry.content ?? "").trim()) || turn.some((e) => e?.role === "user" && sent.has(String(e.content ?? "").trim()));
    if (!step) kept.push(...turn);
    turn = [];
  }
  return [...kept, ...turn];
}

// Whether a step's message ended with no site asked and nothing in the way of asking again: the
// assistant answered (answers: its model calls that came back) and called no tool at all (tools: the
// results it got, a call the page stopped among them), so no card was shown (cards), no partner
// answered (heard) and no partner's page returned anything (returned); the provider refused nothing
// and asks for no wait (trouble, notice, hold); and the violation is the one the message began with
// (moved).
export function noSiteAsked({ step, moved, cards, heard, returned, tools, answers, trouble, notice, hold }) {
  return Boolean(step) && !moved && !cards && !heard && !returned && !tools && answers > 0 && !trouble && !notice && !hold;
}

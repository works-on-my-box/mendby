// What the board says, in the visitor's words, built from the same data the site's code
// works with. The messages to the partner sites and what the assistant reads stay as the code
// writes them; only the board's own lines are written here. The same module runs in Node for
// the tests.

import { CITY_SEARCH_URL, namesAddress, officialBuildingUrl, placeLabel, placeOf, shortStreet } from "./nyc-copy.js";
import { lineOf } from "./party-file.js";
import { plain } from "./plain.js";
import { DOOR_DAYS, tradeFor } from "./repair.js";
import { isSample } from "./samples.js";
import { day, hoursLong, time } from "./when.js";
import { ruledOut } from "./word-match.js";

// The kinds of work that a violation's text names, for its heading; the rest of general repair is called so.
const TRADE_TITLES = { plaster_paint: "Plaster and paint", doors_floors: "Doors and floors" };
const titleCase = (s) => String(s).toLowerCase().replace(/\b[a-z]/g, (c) => c.toUpperCase());
const boroughWords = (borough) => (borough === "BRONX" ? "the Bronx" : titleCase(borough));
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
export const whose = (name) => (name.endsWith("s") ? `${name}'` : `${name}'s`);
// "Mon, Dec 28" of a day or a visit time: the weekday says which year's it is, so near. And its hour, "9 AM".
const onDay = (when) => new Date(`${when.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", timeZone: "UTC" });
const atHour = (window) => time(window).split(", ").at(-1);
// What the contractor of the picked visit gets of the violation (bookingArgs in repair.js), and signs the number of.
const CITY_TEXT = "the city's number and text";
const CITY_RECORD = `${CITY_TEXT} of the violation`;

// A violation in plain words, "Plaster and paint · Apartment 11E": its kind of work, by the name the copy has for it
// (work.title) when it has one, and where it is. Null when the kind of work is not known (not a repair job, or not in the repair list):
// the city's own text is then the only description. The kind alone when the place is not known, as when only the city's
// text names an apartment, or is the kind itself ("Fire escape").
export function violationTitle(violation) {
  if (!violation?.work?.type) return null;
  const kind = violation.work.title ?? TRADE_TITLES[tradeFor(violation)] ?? violation.work.label;
  const place = placeLabel(violation);
  return place && place !== kind ? `${kind} · ${place}` : kind;
}

// The way between the board and the building's list, over the violation the board is for. count: how many violations
// the list has, when that is known, which are not all that the building has; open: the whole list is open, next to the board.
export const listLink = (count, open) => (open ? "Back to the repair visit →" : count > 1 ? `← All ${count} in this list` : "← This building's list");

// Run it live: over the board, when an example of the day stands in for the recorded violation, sameKind when it is a kitchen
// cabinet as well; and under the limit's field, that the limit in it is not the visitor's own yet.
export const liveInstead = (sameKind) => `Live on today's example${sameKind ? " of the same kind" : ""}: the recorded order has left the city's list.`;
export const liveLimit = (usd) => `Example limit: $${usd}. You can change it.`;
// What the limit's field is called: example, while the limit in it is the example's own.
export const limitName = (example) => `${example ? "Example" : "Your"} limit for this repair, USD`;

// The three steps by what their buttons say. asked: the names of the contractors that step 1 would ask now.
export const stepName = (step, asked = []) => (step === 1 ? `Ask ${asked.length === 1 ? shownName(asked[0]) : `${inWord(asked.length)} contractors`}`
  : { 2: "Ask the tenant's page", 3: "Book this visit" }[step]);
// To press one of them again, in a line that says why; and what a step is about, in the list of the model's calls.
export const againWords = (step) => ({ 1: "Ask the contractors again.", 2: "Ask the tenant's page again.", 3: "Press “Book this visit” again." }[step]);
const ABOUT = { 1: "offers", 2: "the door", 3: "the booking" };

// "1f56ebdb…739558ed": a receipt's hash, short.
export const shortHash = (sha256) => `${sha256.slice(0, 8)}…${sha256.slice(-8)}`;

// A party's name as the board shows it: without the "Sample" its data carries, which the line
// over the cards, or the tag next to the name, says instead (samples.js).
export const shownName = (name) => String(name).replace(/^Sample /, "");

// "License active until Sep 30, 2027 · sample register", in the row of an offer that can be used: as the register has it, where this site's code
// looked the number up, and not as the contractor says (licence in page.js). The number is on the receipt and in the contractor's window. That
// the contractor's site signed the offer stands on the line under it (tookWords).
export function licenseLine(c, { today }) {
  const until = c.expires ? ` until ${day(c.expires, { today })}` : "";
  return `License ${c.status === "Ready for Renewal" ? "ready for renewal" : c.status.toLowerCase()}${until}${c.register ? ` · ${/^sample/.test(c.register) ? "sample" : "city"} register` : ""}`;
}

// "answered in 6.2 s · signed", under a site's answer on the board; recorded: the day of the example run, for "recorded Dec 26 · signed".
export const tookWords = (seconds, { recorded = null, signed = false } = {}) => `${recorded ? `recorded ${day(recorded, { today: recorded })}` : `answered in ${seconds.toFixed(1)} s`}${signed ? " · signed" : ""}`;

// The consent card's question and, a line each, what the partner gets and what it does not (gets), for the
// request the code wrote to this partner on this step. Null for any other text, also for that request with a
// space added: the card would not show the space, and spaces can carry a number. With no step running it is
// always null: a request from the open chat goes on the card as it is.
// leaves: the same in a few words, for the list of what has left this page.
export function consentWords(repair, step, partnerId, requestText) {
  const request = step ? repair.requestTo(partnerId, step) : null;
  if (!request || request !== String(requestText ?? "")) return null;
  const partner = repair.partners.find((p) => p.id === partnerId);
  const name = shownName(partner.name);
  if (step === 1) {
    const { correctBy } = repair.violation;
    const borough = titleCase(repair.borough);
    return { title: `Ask ${name} for a sealed offer?`,
      gets: [`Gets: the city's order without your address or apartment, the borough (${borough}), the deadline (${day(correctBy, { today: repair.today() })}).`,
        // Most orders lead to one building of the city's open data (docs/limits.md), so "does not get your address" would not be the whole of it.
        "Not sent: your address, your limit, your name. City orders are public, so the building can be found by this one."],
      leaves: `the order, ${borough}, the deadline` };
  }
  if (step === 2) {
    const times = plural(repair.doorWindows.length, "visit time");
    return { title: "Ask the tenant's page about the door?",
      gets: [`Gets: ${times} and the contractors' signed lists of ${repair.doorWindows.length === 1 ? "it" : "them"}.`, "Not sent: the address, the apartment, the prices."],
      leaves: `${times}, the contractors' signed lists` };
  }
  // What goes with the request is what bookingArgs in repair.js sends. The tenant's page signs all its
  // answers at once, so the one to this time does not go without the others.
  const { whole, floor, apartment } = placeOf(repair.receipt.receipt.subject.violation.apartment);
  const place = floor ? `the ${floor}` : `apartment ${apartment}`;
  const goes = (record) => ["your address", ...(whole ? [] : [place]), record, "the visit time", ...(whole ? [] : ["the tenant's signed answers"])].join(", ");
  return { title: `Ask ${name} to book the visit?`,
    gets: [`Gets: ${goes(CITY_RECORD)}.`, "Not sent: your limit, the other offers.",
      partner.demoBooking ? "You confirm the visit in a window that this site runs for it. Real company, demo booking: the company itself is sent nothing." : "You confirm the visit in its own window."],
    leaves: goes(CITY_TEXT) };
}

// The title of the card of step 1 that is about several contractors at once: they all get the same request, so its lines are those of a card for one.
export const askAllWords = (count) => `Ask ${count} contractors for a price?`;

// Of a contractor that does not do such work: the words of its own price list that rule out what the order names, "no cabinets", next to its
// no (ruledOut in word-match.js). "" when its list has none, or has not been read. Not "because": its assistant has given no reason.
export function listSays(repair, id, list) {
  const words = repair.order && list && repair.problems(id)[0]?.kind === "declined" ? ruledOut(list, repair.order) : "";
  return words && `Its price list says “${plain(words)}”.`;
}

// What each of the other sites has got from this page for the repair on the board, and what it has answered: a finished line for each, for the
// assistant of the open chat to give as it stands (get_case in site-actions.js). An assistant that was left to tell it in words of its own
// said that a contractor had got the address and the apartment, or the kind of work by this page's name for it. The texts are the ones that
// went out, whole; what else goes with them, and what does not, is what their cards said (consentWords).
// requests: every live one of this page, each with its plan (page.js); lists: the contractors' price lists by their ids.
export function gotLines(repair, requests, lists = new Map()) {
  const nameOf = (p) => (p.role === "tenant" ? "The tenant's page" : `${whose(shownName(p.name))} site`);
  // A text of the open chat went as it is; one that booked the picked visit opened the contractor's window, too, with what its card named.
  const fromChat = (name, q) => `${name} got this text: “${q.text}”${q.back === "booked" ? `, and once you opened its window your address and what its card named. It booked the visit: ${q.code}` : ""}.`;
  if (!repair.violation) return requests.length ? requests.map((q) => fromChat(nameOf(repair.partners.find((p) => p.id === q.party)), q)) : ["No other site has got anything from this page."];
  const { whole } = placeOf(repair.apartment);
  const mine = requests.filter((q) => q.plan === repair.plans);
  const before = requests.length - mine.length;
  const lines = repair.partners.map((p) => {
    const tenant = p.role === "tenant";
    const name = nameOf(p);
    const [offers, doors, bookings] = [1, 2, 3].map((step) => mine.filter((q) => q.party === p.id && q.step === step));
    // A step pressed again: the answer is the last one that came, and every text that went out is there.
    const [offer, door, booking] = [offers, doors, bookings].map((list) => list.findLast((q) => q.back && q.back !== "failed") ?? list.at(-1));
    const texts = (list, only = "") => {
      const all = [...new Set(list.map((q) => `“${q.text}”`))];
      return `${all.length > 1 ? `these ${all.length} texts` : `this text${list.length > 1 ? ` ${list.length} times` : ""}`}${only}: ${all.join(", ")}`;
    };
    const said = [];
    if (offer) {
      const more = mine.some((q) => q.party === p.id && q.step !== 1); // the site has got something else after it
      said.push(`${more ? "For the offer " : ""}${name} got ${texts(offers, more ? "" : " and nothing else")}. Not sent ${more ? "with it" : "to it"}: your address, ${whole ? "" : "your apartment, "}your limit, your name.`,
        { offer: `It answered with ${offer.signed ? "a signed" : "an"} offer of $${offer.usd}.`, declined: [offer.no ? `It declined in these words: “${offer.no}”` : "It declined.", "It gave no other reason.", listSays(repair, p.id, lists.get(p.id))].filter(Boolean).join(" "),
          "": "It has not answered yet." }[offer.back] ?? "No answer came back that this page could take.");
    }
    if (door) {
      said.push(`${name} got ${texts(doors)}, and the contractors' signed lists of these times. Not sent to it: the address, the apartment, the prices, your limit.`,
        door.answers ? `It answered ${Object.entries(door.answers).map(([window, answer]) => `${answer} to ${doorTime(window)}`).join(", ")}.${door.by === "note" ? " The tenant's words stayed on its site: this page got yes or no, and how long a visit may take." : ""}` : door.back ? "No answer came back that this page could take." : "It has not answered yet.");
    }
    if (booking) {
      const opened = bookings.some((q) => q.back && q.opened !== false); // at one of the presses at least
      said.push(`${offer ? "For the booking it" : name} got ${texts(bookings)}`
        + (!opened && booking.back ? ". Its window was not opened, so your address did not go to it." : `, and ${opened ? "once you opened its window" : "once you open its window it gets"}: ${booking.leaves}. Not sent to it: your limit, the other offers.`),
      booking.back === "booked" ? `Your contact details you confirmed in that window yourself. It booked the visit: ${booking.code}.` : booking.back ? "It booked nothing." : "It has not answered yet.");
    }
    for (const q of mine.filter((one) => one.party === p.id && !one.step)) said.push(fromChat(said.length ? "From this chat it" : name, q));
    if (said.length) return said.join(" ");
    // An answer that this tab has kept since before the page was loaded again: its request went out then.
    if (tenant ? repair.answers : repair.offers.has(p.id) || repair.rejected.has(p.id)) return `${name} answered before this page was loaded again, and the text that it got then is not kept here.`;
    return `${name} has got nothing for this repair${repair.asked.get(p.id) === "declined" ? ": you declined its request" : tenant && !repair.doorNeeded ? ": there is no apartment door to ask about" : ""}.`;
  });
  return [...lines, ...(before ? [`For repairs planned before this one ${plural(before, "request")} went out; these lines are not about ${before === 1 ? "it" : "them"}.`] : [])];
}

// Under a booking with a sample contractor: that nobody is coming, and with a sample tenant's page asked
// about the door, that nobody at the address was asked. "" for a contractor that is no sample; a real company whose booking here is a demo
// (demoBooking in its party.json, parties/README.md) has a line of its own.
export function sandboxTail(repair, visit) {
  const contractor = shownName(visit.contractor);
  if (repair.partners.some((p) => p.demoBooking && p.name === visit.contractor)) {
    return `Demo booking: ${contractor} is a real company and was sent nothing, so no one is coming${repair.doorNeeded && isSample(repair.tenant.name) ? "; the tenant's page is a sample, and nobody at this address was asked" : ""}. This site runs the page that booked it.`;
  }
  if (!isSample(visit.contractor)) return "";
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

// The line of the contractor's own price list that its assistant read the city's order as, by the name that the
// contractor's site gives it, and without one by its code there ("walls_ceilings"), which is what the offer has and its
// site signed. list: { tradeNames, tradeNotes }, as the site publishes them (party-file.js): somebody else's text.
const tradeWords = (trade, list) => `“${plain(lineOf(trade, list?.tradeNames))}”`;
export const readAsWords = ({ trade }, list) => `Read as its ${tradeWords(trade, list)}`;

// Over the contractors' rows: what each of them prices.
export const orderWords = (order) => `The city's order, as each contractor gets it: “${order}”`;
export const orderedWords = (order) => `The city ordered: “${order}”`;
// Under a picked visit: the city's order next to the line that the picked contractor's assistant read it as, for the owner to
// compare, as nobody else does. name: the contractor's; trade: the line's code; list: as in readAsWords.
export function compareWords(order, { name, trade }, list) {
  const note = Object.hasOwn(list?.tradeNotes ?? {}, trade) ? `: ${plain(list.tradeNotes[trade])}` : "";
  return [orderedWords(order), `${whose(shownName(name))} assistant read this as its ${tradeWords(trade, list)}${note}.`];
}
// With why this visit was picked, folded.
export const CHECK_THE_LINE = "An assistant can read an order wrong or only in part. If the city's order asks for more than this line, the visit does not finish it: ask the contractor before you confirm.";
// On a contractor's sheet, when its assistant read the order otherwise than plain word matching does (word-match.js). line: the code of
// the line that shares the most words with the order; list: as in readAsWords; declined: the assistant found no line for it.
export const wordMatchWords = (line, list, { declined = false } = {}) => `Plain word matching would have ${declined ? "priced it as" : "picked"} ${tradeWords(line, list)}.`;
// On how many of the price lists here, with what the run is made of; and, folded under the sheets, the way to the count on 300 city
// orders (data/readings/result.json).
export const disagreeWords = (n, of) => `Plain word matching and the assistants disagree on ${n} of ${of} price lists here.`;
export const READINGS = "215 against 278 of 300 orders";
// How long the work of an offer takes, as its site signed it: one visit, or a first one and the days until a second one.
export const lengthWords = ({ hours, finishDays }) => (finishDays
  ? `first of two visits, ${hoursLong(hours)}; the second, ${plural(finishDays, "day")} later` : `one visit, ${hoursLong(hours)}`);

// Under the contractors, once they have answered: what their assistants made of the one city order. priced: how many of
// them found it on their site's price list; declined: how many did not, and have read it all the same. "" with fewer than
// two of them, which say nothing of different price lists.
const inWord = (n) => ["no", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"][n] ?? String(n);
export function oneOrderWords(priced, declined) {
  const read = priced + declined;
  if (read < 2) return "";
  const lists = priced ? ` into ${inWord(priced)} price list${priced === 1 ? "" : "s"}` : "";
  const no = !declined ? "" : `; ${priced ? inWord(declined) : read === 2 ? "both" : `all ${inWord(read)}`} declined`;
  return `One city order, read by ${inWord(read)} assistants${lists}${no}.`;
}
// After it, once the action of every one of them is known: its name on each site. actions: the names, in the board's order.
export const throughWords = (actions) => `Each through its site's own action: ${actions.map(plain).join(", ")}.`;
// Under that line, folded: the request they all got, which has the order in it, and over their actions (calls: how many)
// what these are. site: this site's name.
export const callsTitle = (calls) => `The order and the ${inWord(calls)} calls`;
export const sentWords = (request, site) => `${site} sent each site the same sentence: “${request}”`;
export const turnedWords = (site) => `Each site's own assistant turned it into that site's own action, and ${site}'s code added the order's text to it:`;
// The action that a contractor's assistant ran for the offer, with the arguments it wrote: somebody else's text, on one line.
const RAN_MAX = 200;
export function ranWords({ name, args }) {
  const written = plain(Object.entries(args ?? {}).map(([key, value]) => `${key}: ${JSON.stringify(value)}`).join(", "));
  return `${plain(name)}(${written.length > RAN_MAX ? `${written.slice(0, RAN_MAX)}…` : written})`;
}
// A contractor's assistant asked something and gave no offer. quoted: its words as repair.js quotes them.
export const askedWords = (quoted) => `Its assistant asked instead of offering: ${quoted}. This board takes offers only.`;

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
  if (first.kind === "no-key") return "Offer refused: the contractor's signing key could not be read from its site. Ask the contractors again.";
  if (first.kind === "day") return "Offer refused: the contractor's site signed this offer on a later day than today on this computer. Check the computer's date.";
  if (first.kind === "times") return "Offer refused: one of its dates or times cannot be read.";
  if (first.kind === "no-length") return "Offer refused: the offer does not say how long the visit takes and whether it needs a second one.";
  if (first.kind === "unknown-key") return "Offer refused: the tenant's page does not know the key this contractor signs with now.";
  if (first.kind === "no-list") return "Offer refused: it came without the signed list of its times, which the tenant's page asks for.";
  if (first.kind === "browser") return "Offer refused: this browser cannot check signatures. Update the browser, or see the example run.";
  if (first.kind === "expired") return `Offer refused: the offer was valid until ${day(first.valid, { today })}.`;
  if (first.kind === "order") return "Offer refused: its site did not sign the city's order that it priced.";
  if (first.kind === "declined") return "Declined: its assistant read the city's order, and this site does not do this kind of work.";
  if (first.kind === "borough") return `Offer refused: the offer is for work in ${boroughWords(first.borough)}, and this building is in ${boroughWords(first.needed)}.`;
  if (first.kind === "by") return `Offer refused: the offer was worked out for a deadline of ${day(first.by, { today })}, and this violation's deadline is ${day(first.needed, { today })}.`;
  const why = problems.map((p) => {
    if (p.kind === "price") return `$${p.usd} is over your limit of $${p.limit}`;
    if (p.kind === "far") return `none of its times is within ${DOOR_DAYS} days, as far ahead as the tenant's page answers`;
    // finishDays: the work goes on after the visit, and it is the day of its end that is too late.
    if (p.kind === "deadline") return `${p.finishDays ? "the work would be finished after" : "none of its times is by"} the deadline (${day(p.date, { today })})`;
    if (p.reason === "not-found") return "its license number is not in the register";
    if (p.reason === "expires") return `its license expires on ${day(p.expires, { today })}, before the ${p.finishDays ? "work would be finished" : "offered times"}`;
    if (p.status === "Expired") return p.expires ? `its license expired on ${day(p.expires, { today })}` : "its license has expired";
    return `its license status is ${p.status}`;
  });
  return `Not usable: ${why.join("; ")}.`;
}

// No visit by the deadline is possible, and there is one after it that the owner can take (outcome.late in repair.js):
// why none is, and by when the earliest other one is done, by its contractor's offer.
const NONE_BY = { door: "The tenant's door is not open at any offered time by the deadline", unusable: "No usable offer has a time by the deadline", offers: "No offered time is by the deadline" };
const noneBy = (reason, date) => `${NONE_BY[reason] ?? NONE_BY.offers} (${onDay(date)}).`;
const lateWords = ({ reason, date, finishedOn, laterDays }, over) => `${over ?? noneBy(reason, date)} By its offer the earliest ${reason === "door" ? `other visit ${over ? "within your limit " : ""}` : ""}is done on ${
  onDay(finishedOn)}, ${plural(laterDays, "day")} late.`;
// The tenant's page has refused the times by the deadline within the limit, and a dearer offer has others that nobody has
// asked it about (outcome.over in repair.js): not a shut door, and what a higher limit may bring. refused: how many times it
// refused; null when it said yes to some, only for shorter visits, which has its own line.
const overWords = ({ party, usd, raiseUsd, refused }, repair) => `${refused ? `The tenant's page said no to ${refused === 1 ? "the one time" : `all ${refused} times`} by the deadline within your limit. ` : ""}${
  shownName(repair.nameOf(party))} has times by the deadline at $${usd}, $${raiseUsd} over your limit; the tenant has not been asked about them.`;
// Every offer that can be used is over the limit, and late as well (outcome.dear in repair.js): what the lowest one brings. one: it is the one offer
// there is; limit: said next to the price where no title has said it.
const dearWords = ({ usd, laterDays }, { one = false, limit = null } = {}) => `The ${one ? "one offer" : "lowest offer that can be used"} is $${usd}, ${limit === null ? "" : `over your limit of $${limit}, `}and its earliest visit is ${plural(laterDays, "day")} late.`;
// The limits that the lines of outcomeWords tell of, a button each: the lowest one that lets each such offer in.
export const helpfulLimits = (outcome, repair) => [...new Set([outcome.over?.usd, outcome.dear?.usd, ...(outcome.gaps ?? []).filter((g) => g.kind === "maxPrice").map((g) => Math.round((repair.ownerLimit + g.raiseUsd) * 100) / 100)].filter(Boolean))];
export const setLimitWords = (usd) => `Set limit to $${usd}`;
export const takeLateWords = ({ laterDays }) => `Take the earliest visit, ${plural(laterDays, "day")} late`;
// The tenant's page has said no to every later time too (outcome.shut). Asked again on the same day a contractor gives the same offer.
const NO_LATER = "The tenant's door is not open at any later offered time either. The contractors offer new times on another day: ask them again then.";
// Every contractor's site has said that it does not do this kind of work: what the owner can still do, and under it the button
// that the violation has in the building's list (main.js).
const allDeclinedWords = (contractors) => `${contractors === 2 ? "Both" : `All ${inWord(contractors)}`} contractors declined this kind of work. Ask them again, or send the job to a contractor of your own.`;
export const COPY_JOB = "Copy this job for your contractor";

// What makes the longest visit of a note's yes as long as it is: whoever answers presses a length in the tenant's window, and a note that says when the door
// shuts can leave less than that. One number goes with every yes, and this page does not get which of the two it was.
const upToByNote = (hours) => `yes only to visits of up to ${hoursLong(hours)}: the length chosen there, or less where the door shuts sooner.`;

// No visit fits: the contractors that did not answer (silent: their names) or answered with something else than a price (unpriced), what
// would change it, and the refusals no change can fix. by: who has given the tenant's answers, as doorBy has it.
export function outcomeWords(outcome, repair, silent = [], unpriced = [], by = "") {
  const today = repair.today();
  const offerOf = (offerId) => [...repair.offers.values()].find((o) => o.offerId === offerId);
  const nameOf = (offerId) => shownName(offerOf(offerId)?.name ?? "A contractor");
  const { late, shut } = outcome;
  const allDeclined = repair.contractors?.every((p) => repair.refusals.get(p.id)?.kind === "declined");
  const over = outcome.over ? overWords(outcome.over, repair) : null;
  // Once the owner has taken the late visit, why none is by the deadline has been said.
  const lines = late ? [lateWords(late, over)] : shut ? [...(repair.late ? [] : [over ?? noneBy(repair.lateReason(), repair.violation.correctBy)]), NO_LATER] : over ? [over]
    : outcome.dear ? [dearWords(outcome.dear, { one: repair.offers.size === 1, limit: repair.ownerLimit })] : [];
  for (const g of outcome.gaps ?? []) {
    if (g.kind === "maxPrice") lines.push(`Raise your limit by $${g.raiseUsd} and an offer fits.`);
    // Every later time is further ahead than the tenant's page answers: there is none to take.
    if (g.kind === "deadline" && !late && !over) lines.push(noneBy(repair.lateReason(), repair.violation.correctBy));
  }
  for (const f of outcome.facts ?? []) {
    if (f.kind === "credential") lines.push(`${nameOf(f.offer)}: ${offerWhy([{ ...f, kind: "license", finishDays: offerOf(f.offer)?.finishDays }], { today }).replace(/^Not usable: /, "")}`);
    if (f.kind === "access" && !shut) {
      const short = f.reason === "too-long";
      const declined = short || over || late?.reason === "door" ? [] : f.windows.filter((w) => repair.answers?.[w] === "no");
      if (short) lines.push(by === "note" ? `The tenant's page said ${upToByNote(f.maxHours)} The visits offered then take longer.`
        : `The tenant's page said yes only to visits of up to ${hoursLong(f.maxHours)}, and the visits offered at those times take longer.`);
      if (declined.length === 1) lines.push("The tenant's page said no to the one time we asked about.");
      if (declined.length > 1) lines.push(`The tenant's page said no to all ${declined.length} times we asked about.`);
      // The length is the tenant's own press: where nothing else can be asked about, that is what may change.
      if (short && !over && !repair.later?.length) lines.push("Ask the tenant's page again if a longer visit is all right.");
      if ((short || declined.length) && repair.later?.length) lines.push(`Ask the tenant's page again about ${repair.later.length === 1 ? "the one later time" : `the ${repair.later.length} later times`}.`);
    }
    if (f.kind === "far") lines.push(`No offered time is within ${DOOR_DAYS} days, as far ahead as the tenant's page answers.`);
    // With no offer on the board there is no offered time to speak of.
    if (f.kind === "offer") lines.push(repair.offers.size ? "No offered time is today or later." : allDeclined ? allDeclinedWords(repair.contractors.length)
      : "There is no offer to pick from: the contractors' rows say why.");
  }
  const missing = silent.length ? `${listed(silent)} did not answer. ` : "";
  return `${missing}${unpriced.length ? `No price from ${listed(unpriced)}. ` : ""}${late || shut ? "" : "No visit fits yet. "}${lines.length ? lines.join(" ") : "None of the offered times works."}`;
}

// The line under the step buttons once contractors have answered: how many did, how many of the offers can be used and
// at what prices, how many cannot, and how many contractors do not do such work (declined). usable: the prices of those that
// can. unpriced: the names of those that the count leaves out (noPriceFrom). "" with no answer.
export function answeredWords(answered, usable, declined = 0, unpriced = []) {
  if (!answered) return "";
  const [low, high] = [Math.min(...usable), Math.max(...usable)];
  const unusable = answered - usable.length - declined;
  const parts = [usable.length ? `${usable.length} usable, $${low}${high > low ? `–$${high}` : ""}` : "", unusable ? `${unusable} not usable` : "", declined ? `${declined} declined` : ""];
  return `${answered} answered: ${parts.filter(Boolean).join("; ")}.${unpriced.length ? ` No price from ${listed(unpriced)}.` : ""}`;
}
// The contractors with neither an offer nor a no on the board: silent, or with an answer that is no price; the row says which. Not one
// whose card the visitor has declined. And the word on the sheet of one, once it is not waited for (Board.noPrice).
export const noPriceFrom = (repair) => repair.contractors.filter((p) => !repair.offers.has(p.id) && !repair.rejected.has(p.id) && repair.asked.get(p.id) !== "declined");
export const NO_PRICE = "No price";
// The same line while the step still waits for some of them.
export const waitingWords = (left) => `Waiting for ${left} more ${left === 1 ? "answer" : "answers"}.`;
// A step pressed while a message runs goes out when that one has ended.
export const startsNext = (step) => `“${step === 1 ? "Ask the contractors" : stepName(step)}” starts as soon as the assistant finishes this one.`;

// "Larkspur Repairs", "Larkspur Repairs and Thriftwell Repairs", "A, B and C".
export const listed = (names) => names.map((name, i, all) => (!i ? name : `${i === all.length - 1 ? " and " : ", "}${name}`)).join("");

// Why the owner took a visit after the deadline, by visit.late. A dearer offer may have had a time by it, so with offered
// times by the deadline this speaks of the owner's limit only.
const notBy = ({ reason }) => (reason === "offers" ? "No offered time was by the deadline" : "No visit within your limit was possible by the deadline");

// The owner's row with a visit picked (Repair.visit): the price next to the limit, and the day of the visit next to the
// deadline. That the visit finishes what the city ordered is for nobody here to say: the board has only what a contractor's
// site signed of its own line. So the day that hangs on a second visit (finishDays above 0) is said as its word: nobody has
// agreed that visit. A visit after the deadline has no deadline on its receipt: late says why none is by it.
// signed: this browser has checked the sites' signatures.
export function ownerYes({ contractor, priceUsd, window, finishDays = 0, finishedOn, deadlines, late, taken }, limit, { signed = true } = {}) {
  const within = `Yes: $${priceUsd} is within your limit of $${limit}`;
  const second = (when) => `${signed ? `${whose(shownName(contractor))} site signed that` : `${shownName(contractor)} says`} the work is finished on ${when}, on a second visit that is not agreed here.`;
  if (late) {
    const [took, when] = [taken ? "this one" : "the earliest", `${onDay(finishedOn)}, ${plural(late.laterDays, "day")} late`];
    return `${within}. ${notBy(late)}; you took ${finishDays ? `${took}. ${second(when)}` : `${took}, on ${when}.`}`;
  }
  if (finishDays) return `${within}. ${second(onDay(finishedOn))}`;
  const [{ overdueDays, spareDays }] = deadlines;
  if (overdueDays) return `${within}, and ${taken ? `the visit is on ${onDay(window)}` : "this is the earliest visit"}.`;
  return `${within}, and the visit is on ${onDay(window)}, ${spareDays ? `${plural(spareDays, "day")} before the deadline` : "the day of the deadline"}.`;
}

// Under a picked visit whose offer needs a second one (finishDays above 0): that this one is not booked, and that nobody has
// asked the tenant about it. "" for any other visit.
export function secondVisitWords({ contractor, finishDays }, doorNeeded) {
  if (!finishDays) return "";
  return `Second visit: not booked here${doorNeeded ? ", and the tenant was not asked about it" : ""}. ${shownName(contractor)} agrees its time ${doorNeeded ? "with the tenant " : ""}at the first visit.`;
}

// The tenant's row once its page has answered. A yes that is only for shorter visits than the offered ones is no
// yes to any of them, and no "no" either. With other times it was not asked about, later ones or those of a dearer offer,
// its no is to these only.
export function doorWords({ receipt, outcome, later }) {
  if (receipt) return "Yes";
  if (outcome?.facts?.some((f) => f.reason === "too-long")) return "Yes, but only to shorter visits";
  return later.length || outcome?.over || outcome?.gaps?.some((g) => g.kind === "maxPrice") ? "No to these times" : "No: none of the offered times works";
}

// "Why this one", under the picked visit: why this time, what the sites signed about its length, and who
// picked it, the code or the owner (visit.taken). The code takes the visit whose work is done first by the contractors' signed
// offers, which is not the earliest one when another that fits is sooner and needs a second visit. site: this site's name;
// list: the picked contractor's, as in readAsWords.
export function whyThisOne(repair, visit, site, list) {
  const overdue = Boolean(visit.deadlines?.[0]?.overdueDays);
  const terms = [...(overdue || visit.late ? [] : ["the deadline"]), "a valid license", ...(repair.doorNeeded ? ["the tenant's yes"] : [])];
  const sooner = repair.alsoFits().some((o) => o.window < visit.window);
  if (visit.taken) {
    return `You took this offer. On the receipt it is the ${sooner ? "visit to be done first" : "earliest visit"} at $${visit.priceUsd} or less that fits ${listed(terms)}${sooner ? ", by the sites' signed offers" : ""}; `
      + "dearer offers are left out, as with any limit.";
  }
  const why = overdue ? "The deadline has passed" : visit.late ? notBy(visit.late) : "";
  const fits = listed(["your limit", ...terms]);
  const { parties } = repair.receipt.receipt;
  const signed = (id) => !repair.signaturesUnchecked && parties.some((p) => p.id === id && p.signed);
  const { party } = repair.receipt.receipt.decision;
  const work = tradeWords(repair.offers.get(party).trade, list);
  const length = signed(party) ? `${whose(shownName(visit.contractor))} site signed ${visit.finishDays
    ? `a first visit of ${hoursLong(visit.hours)}, with its ${work} work finished ${plural(visit.finishDays, "day")} later, on a second visit` : `that this one visit of ${hoursLong(visit.hours)} finishes its ${work} work`}`
    + `${signed(repair.tenant.id) ? `, and the tenant's page signed a yes for this time and for visits of up to ${hoursLong(repair.doorMaxHours)}` : ""}. ` : "";
  return `${sooner ? `${why ? `${why}. ` : ""}Of the visits that fit ${fits}, this one is done first, by the sites' signed offers.` : `${why ? `${why}, so this is the earliest time` : "The earliest time"} that fits ${fits}.`} ${length}`
    + `Picked by ${site}'s code from the sites' signed answers, not by an AI model. Each contractor's assistant read the order and chose the line of its price list; its server set and signed the price. No assistant can change a price, a time or a license check.`;
}

// "Also fits", under the picked visit, for another offer that fits too (alsoFits in repair.js): when and for how much,
// next to the picked visit, by the day on which each contractor's own work is done. An offer that some limit of the owner's
// would pick (limitBelow) can be taken; of any other the line says why the code never picks it: it is no cheaper, or
// cheaper than the picked one and behind a third (behind). An offer that needs a second visit (finishDays above 0) says so
// first, and that the day is by it. picked: the window of the picked visit.
export function alsoFitsWords({ contractor, window, usd, finishDays = 0, laterDays, lessUsd, limitBelow, behind }, picked) {
  const offer = `Also fits: ${shownName(contractor)}, ${onDay(window)}, ${atHour(window)}, $${usd} — ${finishDays ? "needs a second visit, " : ""}`;
  if (limitBelow === null && lessUsd <= 0) {
    return `${offer}${window === picked && !laterDays ? "at the same time" : window < picked ? "done later by its offer" : "later"} and no cheaper, so the code never picks it.`;
  }
  const when = laterDays ? `${plural(laterDays, "day")} later` : "the same day";
  const next = `${offer}${finishDays ? `done ${when} by its offer` : when}, $${lessUsd} less.`;
  return limitBelow === null ? `${next} ${shownName(behind)} is sooner and costs no more, so the code never picks it.` : next;
}

// The visit the owner took in place of the one the code picks, "Tamarack Repairs, Thu, Dec 31, 9–11 AM, $219.", and
// the one passed over (Repair.passedOver).
export function takenWords({ contractor, window, hours, priceUsd }) {
  const end = new Date(Date.parse(`${window}:00Z`) + hours * 3_600_000).toISOString().slice(0, 16);
  const [from, to] = [atHour(window), atHour(end)];
  return `${shownName(contractor)}, ${onDay(window)}, ${from.slice(-2) === to.slice(-2) ? from.slice(0, -3) : from}–${to}, $${priceUsd}.`;
}
export const passedOverWords = ({ contractor, window, usd }) => `You passed over ${shownName(contractor)}, ${onDay(window)}, $${usd}.`;

// What the code went around on the way to the picked visit, in one line: the contractors it left out, each with why, and the
// times at which the tenant's door is shut. silent: the ids of the contractors that were asked and did not answer. "" when
// there was nothing in the way.
const LEFT_OUT = { price: () => "over your limit", declined: () => "does not do this kind of work", far: () => "no time soon enough for the tenant's page", expired: () => "offer expired",
  deadline: (p) => (p.finishDays ? "finished after the deadline" : "no time by the deadline"),
  license: (p, today) => (p.reason === "not-found" ? "license not in the register" : p.reason === "expires" ? `license expires ${day(p.expires, { today })}`
    : `license ${p.status.toLowerCase()}${p.status === "Expired" && p.expires ? ` ${day(p.expires, { today })}` : ""}`) };
const leftOut = (problems, today) => problems.map((x) => LEFT_OUT[x.kind]?.(x, today) ?? "offer refused").join(", ");
export function onTheWayWords(repair, silent = new Set()) {
  const today = repair.today();
  const out = repair.contractors.flatMap((p) => {
    const problems = repair.problems(p.id);
    const why = problems.length ? leftOut(problems, today) : silent.has(p.id) && !repair.offers.has(p.id) ? "no answer" : "";
    return why ? [`${shownName(p.name)} left out (${why})`] : [];
  });
  const answers = Object.values(repair.answers ?? {});
  const shut = answers.filter((a) => a === "no").length;
  if (shut) out.push(`the tenant's door shut at ${shut} of ${answers.length} times`);
  return out.length ? `Before this visit was picked: ${out.join("; ")}.` : "";
}

// A partner's row once a visit is picked, folded to a line, after the partner's name: the kind of work by the contractor's own
// price list, its price and what became of its offer, or why there is none to use; to how many of the times the tenant's page
// said yes, also when the owner's limit has left none of them to ask about. short: in a scene, without the kind of work, and with no
// visit yet whether the price fits. visit: Repair.visit();
// fits: the ids of the contractors whose offers fit too; over: the one that the owner has passed over; silent, questions:
// as Board keeps them; lists: the contractors' price lists by their ids, each as in readAsWords.
export function foldedWords(repair, id, { visit = null, fits = [], over = null, silent = new Set(), questions = new Map(), lists = new Map(), short = false }) {
  if (id === repair.tenant.id) {
    if (!repair.doorNeeded) return "not needed";
    const { said } = repair;
    const answers = Object.values(repair.answers ?? (!repair.doorWindows.length && said?.day === repair.today() ? said.answers : {}));
    if (answers.length) return `yes to ${answers.filter((a) => a === "yes").length} of ${plural(answers.length, "time")}`;
    return repair.rejected.has(id) ? "answer refused" : repair.doorWindows.length ? "not asked" : "no time to ask about";
  }
  const offer = repair.offers.get(id);
  const problems = repair.problems(id);
  // Declined by the contractor's site, or by the visitor on its card.
  if (!offer) {
    if (problems.length) return problems[0].kind === "declined" ? "declined" : "offer refused";
    return repair.asked.get(id) === "declined" ? "you declined" : questions.has(id) ? "asked a question" : silent.has(id) ? "no answer" : repair.asked.get(id) === "allowed" ? "no price" : "not asked";
  }
  const picked = visit?.offerId === offer.offerId;
  const kind = short ? "" : `${tradeWords(offer.trade, lists.get(id))} · `;
  // A booked offer stays booked when the day it was good for is over.
  if (problems.length && !(picked && repair.booking)) return `${kind}${problems.every((p) => p.kind === "price") ? `$${offer.usd} · over your limit` : `not usable: ${leftOut(problems, repair.today())}`}`;
  if (!visit && short) return `$${offer.usd} · ${FITS}`;
  const times = repair.usableWindows(id);
  const said = (answer) => (window) => repair.answers?.[window] === answer;
  const what = picked ? `${repair.booking ? "booked" : "picked"}${visit.late ? `, ${plural(visit.late.laterDays, "day")} late` : ""}`
    : fits.includes(id) ? "also fits" : over === id ? "passed over" : times.every(said("no")) ? "tenant's door shut at its times"
      : times.some(said("yes")) ? "visit longer than the tenant's yes" : "tenant not asked about its times";
  return `${kind}$${offer.usd} · ${what}`;
}

// Under a booked visit, after the line on the owner's report to the city (Repair.reportLine): how to make it.
export const HOW_TO_CERTIFY = { words: "How to certify (HPD)", href: "https://www.nyc.gov/site/hpd/services-and-information/clear-violations.page" };

// The owner took another offer, and its time is not among those the tenant's page has answered for.
export const ASK_AGAIN = "Ask the tenant's page again: it has not answered for this time yet.";
// In the example run, with a visit picked of a contractor that the recorded run did not book. booked: the name of the
// one it did; limit: the limit it had, when another one has picked this visit, else null.
export const notRecordedWords = (contractor, booked, limit) => `No booking with ${shownName(contractor)} was recorded: this example run booked ${shownName(booked)}.${
  limit === null ? "" : ` Set the limit back to $${limit} to go on with that one.`}`;
// In it, with the visit that it booked, at a limit that leaves out one of the offers on the receipt of that booking.
export const otherLimitWords = (limit) => `No booking at this limit was recorded. Set the limit back to $${limit} to go on.`;
// In it, too, with a limit that lets in times the recorded run did not ask the tenant's page about: with that run's limit it goes on.
export const notAskedWords = (limit) => `In the recorded run the tenant's page was not asked about these times. Set the limit back to $${limit} to go on.`;

// A building's address as people write it: "705 Gerard Ave, Bronx" of the one that the copy lists as "705 GERARD AVENUE, Bronx 10451".
export const shortAddress = ({ address, label }) => `${address.housenumber} ${shortStreet(address.streetname)}, ${label.split(", ").at(-1).replace(/ \d{5}$/, "")}`;

// The line under the step buttons: how many model calls this repair has taken, whose they were, and what the provider
// itself said of their tokens and price; nothing is worked out in its place. calls: as Board.calls has them; site: this site's
// name; on: the model, and who pays for it; again: the page was loaded again, and the calls before that are not here.
export function callsWords(calls, { site, on, again = false }) {
  const add = (list, what) => list.reduce((sum, call) => sum + call[what], 0);
  const whose = [["send", `by ${site}'s assistant to send the requests`], ["read", "by the other sites' assistants to read them"], ["chat", "for the open chat"]]
    .map(([by, words]) => [calls.filter((call) => call.by === by).length, words]).filter(([n]) => n).map((part) => part.join(" "));
  const lost = calls.filter((call) => !call.answered).length;
  const counted = calls.filter((call) => call.tokens !== null);
  const spent = [counted.length ? `${add(counted, "tokens").toLocaleString("en-US")} tokens` : "", counted.length && counted.every((call) => call.usd !== null) ? usdWords(add(counted, "usd")) : ""].filter(Boolean).join(", ");
  const some = counted.length < calls.length ? ` for the ${plural(counted.length, "call")} the provider counted` : "";
  return `Model calls ${again ? "since the page was loaded again" : "for this repair"}: ${calls.length} — ${whose.join(", ")}. ${lost ? `${lost} brought no answer. ` : ""}${spent ? `${spent}${some}, on` : "On"} ${on}.${unpriced(calls)}`;
}

// " The provider sent no price.", after them: of the calls that it answered, what it did not say. A provider asked directly, such as OpenAI or
// Anthropic, may send neither the tokens nor a price; with a price for a part of the calls, the line has no sum, and this says for how many.
function unpriced(calls) {
  const answered = calls.filter((call) => call.answered);
  const without = answered.filter((call) => call.usd === null);
  if (!without.length) return "";
  if (without.length < answered.length) return ` The provider sent no price for ${without.length} of these calls.`;
  return ` The provider sent no ${answered.every((call) => call.tokens === null) ? "count of tokens and no price" : "price"}.`;
}

// The calls one by one, the first row their headings: whose assistant made each, for what, and the provider's own tokens
// and price; no column of prices when it sent none.
export function callsTable(calls) {
  const FOR = { send: "send the requests", read: "read the request" };
  const priced = calls.some((call) => call.usd !== null);
  const line = (whose, what, tokens, usd) => [whose, what, tokens, ...(priced ? [usd] : [])];
  return [line("Whose assistant", "What for", "Tokens", "Price"), ...calls.map((call) => line(call.whose, call.step ? `${ABOUT[call.step]}: ${FOR[call.by]}` : "open chat",
    call.tokens !== null ? call.tokens.toLocaleString("en-US") : call.answered ? "not said" : "no answer", call.usd !== null ? usdWords(call.usd) : "—"))];
}

// A provider's price of a few calls, which is mostly a part of a cent.
const usdWords = (usd) => (!usd ? "$0" : usd < 0.0001 ? "less than $0.0001" : `$${usd.toFixed(usd < 1 ? 4 : 2)}`);

// The tenant's row: whose answers these are. A sample page is called one, and none of its answers is a person's (said,
// next to the answers). by: who has answered, as in doorWords' by; a visitor's note is not a sample, and still nobody's in that place.
export function tenantWords(tenant, apartment, by = "") {
  const place = placeOf(apartment);
  if (!isSample(tenant.name)) return { name: place.tenant, said: "" };
  const where = place.floor ? `${/floor$/.test(place.floor) ? "on" : "in"} the ${place.floor}` : `in apartment ${place.apartment}`;
  return { name: "Sample tenant page", said: place.whole ? "" : `${by === "note" ? "Your note answered" : "Sample answers"}: nobody ${where} was asked.` };
}

// Under the tenant's answers: how long a visit its yes covers, when there is a yes, and that its page signed them.
export function doorTerms(answers, maxHours, signed) {
  const yes = Object.values(answers).includes("yes") ? `Yes to visits of up to ${hoursLong(maxHours)}` : "";
  return `${yes}${signed ? (yes ? " · signed" : "Signed") : ""}`;
}

// The card that opens the tenant's own window where the owner's Allow has not (Board.tenantCard); the scene behind that window has its title and who.
// It says whose side comes now, and that the visitor, whose yes before it was the owner's, answers for the tenant in the sandbox. sample: the way without a window. blocked: once the browser gave none.
// show: on that scene, for the window that is open already.
// next: the same on the card before it, under the owner's Allow, for that press opens the window.
export const TENANT_CARD = {
  next: "Next, you answer for the tenant.",
  title: "Now the tenant's side.", who: "In this run you answer for the tenant.",
  lines: ["The repair needs the door open. Say when, on the tenant's own page: an example note is there, or write yours.", "Your words stay there. The owner gets yes or no, and how long a visit may take."],
  open: "Open the tenant's page", show: "Show the tenant's window", sample: "Answer by the sample hours",
  blocked: "Your browser blocked the window. Allow pop-ups for this page and press again, or answer by the sample hours.",
};
// Under the tenant's answer in the list of what has left the page: who has said when the door is open. by: "note", what was written and
// confirmed in the tenant's window; "sample", the page's sample hours, as the visitor chose; "closed", the same after a window in which
// nobody answered; "" when there was no window.
export const doorBy = (by) => ({ note: "The tenant's words stayed on its site.", sample: "Answered by the page's sample hours.", closed: "Nobody answered in its window: it went by its sample hours." }[by] ?? "");
// What the tenant's note has changed (Repair.movedBy), in three lines: that it has, the visit that a yes to every time would have been, and the
// one that is picked. The first is also said in the list of what has left the page. longest: the hours of the longest visit that the note's yes is for.
export const NOTE_MOVED = "The tenant's note changed the visit.";
export function movedWords({ was, picked, no, first }, longest) {
  const visit = ({ window, contractor, usd }) => `${time(window, { today: window })}, ${shownName(contractor)}, $${usd}`;
  return [NOTE_MOVED, `${first ? "Earliest offered" : "Without the note"}: ${visit(was)}. The note said ${no ? "no." : upToByNote(longest)}`, `Picked: ${visit(picked)}.`];
}
// The tag of the tenant's line on the folded board: whose the answers are, by the same by.
export const doorTag = (by) => (by === "note" ? "your note" : "sample answers");
// The answers for a moment on the door, before the visit that comes of them (told in Board.state).
function toldScene({ answers, told, moved }) {
  const [n, yes] = [answers.length, answers.filter((a) => a === "yes").length];
  const note = told === "note";
  return { scene: "door", moved, title: `The tenant${note ? "" : "'s page"} said ${yes ? `yes to ${yes} of ${plural(n, "visit time")}` : `no to ${n === 1 ? "the one visit time" : `all ${n} visit times`}`}.`,
    line: note ? "The tenant's words stayed on its site. This page got yes or no, and how long a visit may take, signed." : "Nobody answered in its window, so it went by its sample hours." };
}

// The folded lines at the foot of the board, by what they are about: "About this run: sample partners, trial model,
// 7 model calls". samples: whether the partners' sites are samples; on: whose model the steps run on, "" when that is
// not known or none does; calls: how many model calls the steps have made.
export const aboutRunWords = ({ samples, on, calls }) => `About this run: ${[samples ? "sample partners" : "", on, calls ? plural(calls, "model call") : ""].filter(Boolean).join(", ")}`;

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

// ---- where the visit stands, in one line and one thing to press ----
const COUNTS = ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine"];
const inCapital = (n) => COUNTS[n] ?? String(n);
// While a long step runs: whose model is slow (Activity in board.js).
export const slowWords = (trial) => (trial ? "The trial model can take up to a minute for a step." : "Some AI providers are slow: a step gets 90 seconds, not counting your time on a card or in a window.");
// And which site is (Board.slowSites), or how many are: while the step waits for them, and once the message's time has run out over them. names:
// "Larkspur Repairs' site".
const slowSites = (names, [one, more]) => (names.length === 1 ? `${names[0][0].toUpperCase()}${names[0].slice(1)} ${one}` : `${inCapital(names.length)} sites ${more}`);
export const slowSiteWords = (names) => `${slowSites(names, ["is", "are"])} slow to answer. Still waiting.`;
export const lateSiteWords = (names) => `${slowSites(names, ["was", "were"])} slow to answer, and the 90 seconds each message gets ran out.`;
// "Sat, Jan 2, 9 AM": a time that the tenant's page is asked about, on its door.
export const doorTime = (window) => `${onDay(window)}, ${atHour(window)}`;
// "Sat, Jan 2, 9 to 11 AM": a visit from its start to its end. The day and the hours stay whole at the end of a line.
export function visitWhen(window, hours) {
  const [from, to] = [atHour(window), atHour(new Date(Date.parse(`${window}:00Z`) + hours * 3_600_000).toISOString().slice(0, 16))];
  return [`${onDay(window)},`, `${from.slice(-2) === to.slice(-2) ? from.slice(0, -3) : from} to ${to}`].map((part) => part.replaceAll(" ", "\u00a0")).join(" ");
}
// By when the picked visit is, next to the deadline.
const beforeDeadline = ({ spareDays, overdue }) => (overdue ? "the earliest visit, after a deadline that has passed" : spareDays ? `${plural(spareDays, "day")} before the deadline` : "on the day of the deadline");
// The yeses of a visit: one of the whole building has no door to open.
export const yesNames = (door) => ({ limit: "Your limit", contractor: "A licensed contractor", door: door ? "The tenant's door" : "The tenant's door: not needed" });
// Which of them are there. The owner's and the contractor's come together, with an offer within the limit by a contractor whose license is in
// force: neither is of any use without the other. Its days may still be wrong, which is no matter of theirs. The tenant's comes with the visit
// that its page said yes to. While the board says that no visit fits the limit (scene) there is none.
const DAYS = ["far", "deadline"];
export function yesesOn(repair, visit, scene) {
  const both = Boolean(visit) || (scene?.scene !== "nofit" && repair.contractors.some((p) => repair.offers.has(p.id) && repair.problems(p.id).every(({ kind }) => DAYS.includes(kind))));
  return { limit: both, contractor: both, door: Boolean(visit) && repair.doorNeeded };
}

// The scene of the board (Board.drawNow), out of what the board says of itself (Board.state) and nothing else: { scene, title, line, note, act,
// booked, card, moved }. card: the step whose card waits. moved: the lines on what the tenant's note has changed (movedWords), under the line. title and line: what goes on, or what the visitor decides; note: paragraphs under them; act: the one button, "limit", a
// step's number, "again" (another address) or "sample" (the tenant's page goes by its sample hours, which is no main button: on a computer that is the one which shows its window), null for none; also: a step whose button stays in its own place on the board;
// booked: what a booking has in the place of the note. A card that waits for the visitor says it all itself: { scene } alone. null: no scene, and
// the board says where it stands in its own lines. So it does whenever something else than the plain way is to be told: a visit after
// the deadline, a second one, another offer that fits, a model that does not answer, and a site that is silent, has refused or was declined,
// unless an offer fits all the same and the tenant's page is next. In the example another offer that fits is no reason: its limit is for two of
// them, and the row of that contractor tells of it.
export function sceneOf(s) {
  if (!s.planned || s.unopened) return null;
  const { asking, waitingCard: waits, picked, booked } = s;
  const several = picked && (picked.late || picked.second || picked.tooLate);
  const plain = picked && !several && !picked.taken && (s.run || !picked.others) && !s.blocked;
  const site = s.slowSites.length ? [slowSiteWords(s.slowSites)] : [];
  if (booked) {
    return !picked || several ? null : { scene: "booked", title: "Booked.", line: `${picked.when} · ${picked.name} · $${picked.usd}`, act: "again",
      booked: { yeses: Object.values(yesNames(s.door)), reference: [booked.code, booked.signed ? `signed by its ${booked.demo ? "demo page" : "site"}` : "", s.live ? "" : "example"].filter(Boolean).join(" · "),
        sample: booked.sample || booked.demo ? `${booked.demo ? "Real company, demo booking: it was sent nothing, and nobody" : "Sample booking: nobody"} is coming${booked.sampleDoor ? ", and nobody at this address was asked" : ""}.` : "" } };
  }
  const card = waits?.kind === "allow" ? waits.step : null;
  // The tenant's own window: the card that opens it, or in the recorded run what it showed; and what was said there.
  if ((waits?.kind === "window" && waits.step === 2) || s.recordedDoor) return { scene: "card", card: 2 };
  if (["note", "closed"].includes(s.told) && s.answers && !waits) return toldScene(s);
  if (waits?.kind === "window" || s.recordedWindow || card === 3 || asking?.step === 3) {
    if (!plain) return null;
    if (card) return { scene: "card", card };
    if (waits || s.recordedWindow) return { scene: "window" };
    // ahead: Book this visit has opened the window already, and the visit has not come there yet.
    if (!asking.sent.length) return asking.left.length ? { scene: "window", title: "Preparing the booking request…", line: `${picked.name} does not have your address yet.${s.ahead ? " Its window waits for the visit." : ""}` } : null;
    return { scene: "window", title: s.opened ? `Confirm the visit in ${whose(picked.name)} window.` : s.ahead ? `The visit is on its way to ${whose(picked.name)} window.` : "The contractor's own window comes next.", line: s.opened ? "What you confirm there comes back to this board." : "You confirm the visit there, on the contractor's own site.", note: site };
  }
  if (waits) return card ? { scene: "card", card } : null;
  // The first request of all: said of the sites, and not of the page, for the step's message has gone to the AI model by then.
  const nothing = s.first ? " No site has got anything yet." : "";
  const slow = site.length ? site : s.slow ? [slowWords(s.model.state === "trial")] : [];
  // A step that the visitor has pressed while a message runs waits for its end, and that is said in every scene with its button.
  const kept = s.next ? { note: [s.next] } : {};
  const preparing = (names) => ({ scene: "prep", title: `Preparing ${inWord(names.length)} request${names.length === 1 ? "" : "s"}…`,
    line: `${names.length === 1 ? `To ${whose(names[0])} site.` : "One to each contractor's site."}${nothing}`, note: slow });
  const toDoor = { scene: "door", title: "Preparing one request…", line: `To the tenant's page.${s.doorAsked ? "" : " It has got nothing yet."}`, note: slow };
  if (asking) {
    const { step, left, sent } = asking;
    if (!left.length) {
      if (!sent.length) return null; // the visitor has declined every card
      // The assistant says its last words: a visit that is picked, or can be asked about, does not wait for them.
      const after = sceneOf({ ...s, asking: null });
      if (typeof after?.act === "number") return after;
      return step === 1 ? { scene: "read", title: "The answers are in.", line: "Code, not a model, compares them.", ...kept }
        : { scene: "door", title: "The tenant's page has answered.", line: "Code, not a model, looks for the visit with every yes.", ...kept };
    }
    if (step === 1) {
      if (!sent.length) return preparing(left.map((id) => s.names[id]));
      const reading = left.filter((id) => sent.includes(id)).length;
      if (!reading) return { ...preparing(left.map((id) => s.names[id])), scene: "read" };
      const title = `${inCapital(reading)} site${reading === 1 ? " is" : "s are"} ${reading < sent.length ? "still " : ""}reading the order.`;
      // On a repair of one's own nobody has to wait for a slow site once an offer fits (Board.goOnWithout). The example goes its way.
      if (s.live && !s.led && !s.run && s.step === 2 && s.fits && reading === left.length) {
        return { scene: "read", title, line: `${inCapital(s.fits)} offer${s.fits === 1 ? " fits" : "s fit"} already. You can ask the tenant's page now, or wait for the last ${reading === 1 ? "site" : `${inWord(reading)} sites`}.`,
          note: [...slow, s.next].filter(Boolean), act: 2 };
      }
      return { scene: "read", title, line: "Each site's own AI assistant picks a line of its price list. Its server sets and signs the price.", note: slow };
    }
    if (!sent.length) return toDoor;
    if (s.opened) return { scene: "door", title: TENANT_CARD.title, line: `${TENANT_CARD.who} Go on in the window that has opened: press “Read my note” there, choose how long a visit may take, then press “That's right”.`, note: site, act: "sample" };
    return { scene: "door", title: "The tenant's page is answering.", line: `It got ${inWord(s.times)} visit time${s.times === 1 ? "" : "s"}. No address, no price.`, note: slow };
  }
  // An offer that fits, with the tenant's page next. So it is, too, when a site was declined or has not answered: the title counts the answers
  // and names who gave no price, its sheet says what came of it, and the board keeps its button that asks the contractors (also): it may be the way on, too, once the
  // tenant's page has refused offers of an earlier day. While the page leads, the board says that by itself.
  const fitting = s.offers.filter((o) => o.fits).map((o) => s.names[o.party]);
  const fits = s.step === 2 && fitting.length && !s.answers && !s.blocked ? { scene: "fits", title: s.answered,
    line: `${listed(fitting)} ${fitting.length === 1 ? "fits" : "fit"}. ${s.doorRefused ? "The last answer of the tenant's page was refused: its row says why." : s.doorSilent ? "The tenant's page did not answer. Ask it again." : "Next, the tenant's door: its page gets the visit times, no address and no price."}`,
    note: [s.next].filter(Boolean), act: s.led ? null : 2, ...(s.quiet ? {} : { also: 1 }) } : null;
  const stuck = s.live && (s.trouble || s.model.state === "needed"); // then the board's own line says what the model has said
  if (!s.quiet) return s.led || stuck ? null : fits;
  // Why this one and not the cheaper one under it, unless the lines on the tenant's note say that, or the deadline's own words do.
  const why = picked?.soonest && !picked.overdue && !s.moved ? " · the earliest visit that fits\u00a0·" : " ·"; // no line begins with the dot
  if (picked) return plain ? { scene: "picked", title: `Visit picked: ${picked.when} · $${picked.usd}`, line: `${picked.name}${why} ${beforeDeadline(picked)}`, moved: s.moved, note: [s.next, picked.read].filter(Boolean), act: 3 } : null;
  if (s.fresh) {
    // A browser with no Ed25519 (Board.canCheck): no answer could be taken in it. The one button is the way to the recording.
    if (s.unsigned) return { scene: "stopped", title: "This browser cannot check the partner sites' signatures, so the three steps cannot run in it.", line: "Update the browser, or see the example run.", act: "recording" };
    if (!s.led) return { scene: "start", title: `${s.door ? "Three" : "Two"} sides have to agree.`, line: s.limit === null ? "Type your limit, then ask the contractors." : `Your limit is $${s.limit}. Next, ask the contractors.`, act: 1, ...kept };
    return stuck ? null : s.live && !s.ready ? { scene: "prep", title: "Connecting the assistant…", line: `Requests to the contractors' sites come next.${nothing}` } : preparing(Object.values(s.names));
  }
  if (s.answers || s.blocked) return null;
  // A higher limit is all that is wanting (s.limits), or what comes first, before a late visit can be taken (s.dear). An offer with something else against
  // it, such as an expired license, says so on its sheet: the lowest price may be its.
  const [raise, ...more] = s.limits;
  if (raise && !more.length && s.offers.length && !s.offers.some((o) => o.fits)) {
    if (s.two) return { scene: "nofit", title: `No offer fits $${s.limit}.`, line: `At $${s.two.limit} ${inWord(s.two.fit)} offers fit. The offers are open to you; your limit is closed to them.`, act: "limit", limit: s.two.limit };
    return { scene: "nofit", title: `No visit fits your limit of $${s.limit}.`, line: s.dear ? dearWords(s.dear, { one: s.offers.length === 1 }) : s.offers.length === 1 ? `The one offer is $${raise}. It is open to you; your limit is closed to its site.`
      : `The lowest offer ${s.offers.some((o) => o.usd < raise) ? "that can be used " : ""}is $${raise}. The offers are open to you; your limit is closed to them.`, act: "limit", limit: raise };
  }
  // The page that leads presses step 2 in a moment: it goes straight on to the door, and what would stand for a blink is not shown.
  if (fits && s.led && !stuck && (s.ready || !s.live)) return toDoor;
  return fits;
}

// What became of the owner's limit while offers are on the board, by the event of it (Board.noteLimit): under its field, with the time by the
// visitor's clock, and in the list of what has left the page. at: that time, "" in the recording.
const moved = ({ from, to }) => (to > from ? "raised" : "lowered");
export const limitTraceWords = ({ from, to, at }) => (at ? `You ${moved({ from, to })} it from $${from} to $${to} at ${at}.` : `${to > from ? "Raised" : "Lowered"} from $${from} to $${to} in the recorded run.`);
export const limitLineWords = ({ from, to, live }) => `${live ? "you " : ""}${moved({ from, to })} ${live ? "your" : "the owner's"} limit to $${to} · sent to no site`;

// On a contractor's sheet in a scene, in place of its row's words: whether its price fits the owner's limit; and of one over it, that its site
// does not know by how much, for no step tells the limit. Not once a text of the open chat has gone to that site: the visitor may have written it there.
export const FITS = "fits your limit";
const OVER = "over your limit";
const NOT_TOLD = "that site was not told your limit";
export const overLimitWords = (told) => (told ? OVER : `${OVER} · ${NOT_TOLD}`);
// And under its name, when its site does not do such work: the whole sentence is under How the sites read it.
export const NO_LINE = "no line for this job";
export const howRead = (n) => (n === 1 ? "How the site read it" : `How the ${inWord(n)} sites read it`);

// Whether a step's message ended with no site asked and nothing in the way of asking again: the
// assistant answered (answers: its model calls that came back) and called no tool at all (tools: the
// results it got, a call the page stopped among them), so no card was shown (cards), no partner
// answered (heard) and no partner's page returned anything (returned); the provider refused nothing
// and asks for no wait (trouble, notice, hold); and the violation is the one the message began with
// (moved).
export function noSiteAsked({ step, moved, cards, heard, returned, tools, answers, trouble, notice, hold }) {
  return Boolean(step) && !moved && !cards && !heard && !returned && !tools && answers > 0 && !trouble && !notice && !hold;
}

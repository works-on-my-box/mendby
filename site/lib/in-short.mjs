// The page in one text, for whoever reads it without its scripts, a program that fetches the address among them: what it is, whom it
// is for, what comes out of it, one example with its result, and what of it is real. site/build.mjs writes it into index.html, before
// all else in the body; where the scripts run it is not shown (js/first.js, face.css), for there the page says it itself.
//
// The example is the recorded run (data/example-run.json) from its order to its booking: nothing of it is typed in here.
import { daysBetween } from "../../accord/solver.js";
import { DEMO_TAG } from "../../parties/build.mjs";
import { day, timeRange } from "../../parties/lib/when.js";
import { filmOf } from "./film.mjs";

const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const whose = (name) => (name.endsWith("s") ? `${name}'` : `${name}'s`);
const listed = (names) => names.map((name, i, all) => (!i ? name : `${i === all.length - 1 ? " and " : ", "}${name}`)).join("");

// record, partners: as filmOf takes them. -> the example's sentences, as data.
export function exampleOf(record, partners) {
  const film = filmOf(record, partners);
  const answersTo = (step, party) => record.steps.filter((s) => s.step === step).flatMap((s) => s.answers).filter((a) => a.partner === party).flatMap((a) => a.returned ?? []);
  const offers = film.lists.flatMap(({ id, name }) => {
    const [offer] = answersTo(1, id).flatMap((r) => (r?.signed ? JSON.parse(r.signed.statement).terms : []));
    if (offer) return [{ id, name, usd: offer.usd, hours: offer.hours, line: record.priceLists[id].tradeNames?.[offer.work] ?? offer.work }];
    return answersTo(1, id).some((r) => r?.declined) ? [{ id, name, declined: true }] : [];
  });
  const { window: booked } = record;
  const [, window] = /\bwindow (\d{4}-\d{2}-\d{2}T\d{2}:\d{2})\b/.exec(record.steps.findLast((s) => s.step === 3).answers[0].text);
  const { usd, hours } = offers.find(({ id }) => id === booked.partner);
  return { film, offers, note: record.door?.note ?? "", limit: record.ownerLimitUsd, recordedOn: record.asOf,
    visit: { contractor: booked.contractor, window, hours, usd, spareDays: daysBetween(window.slice(0, 10), film.correctBy) } };
}

// name: this site's; samples: how many of the contractors are samples, in words; demos: the names of the real companies whose booking here
// is a demo, "" with none; model: what the example ran on.
export function inShortHtml({ record, partners, name, model, samples, demos = "" }) {
  const { film, offers, note, limit, recordedOn, visit } = exampleOf(record, partners);
  const priced = offers.filter((o) => !o.declined).map((o) => `${whose(o.name)} assistant read it as “${o.line}” on its price list: $${o.usd}.`);
  const declined = offers.filter((o) => o.declined).map((o) => o.name);
  const result = [`At ${film.address}, the city ordered: “${film.order}”, to be corrected by ${day(film.correctBy, { year: true })}.`, ...priced,
    ...(declined.length ? [`${listed(declined)} declined: no such line on its price list.`] : []),
    ...(note ? [`The note on the tenant's page: “${note}”`] : []),
    `The result, within an owner's limit of $${limit}: a visit booked with ${visit.contractor}, ${timeRange(visit.window, visit.hours, { year: true })}, $${visit.usd}, `
      + `${visit.spareDays} days before the city's deadline.`];
  const parts = [
    ["What it is", `${name} is a free website for the owners and the tenants of rental homes in New York City. When an inspector finds a housing violation, the city orders a repair by a date. `
      + `${name} shows these orders by address, and turns one of them into a repair visit that three sides have said yes to: the owner, a licensed contractor and the tenant.`],
    ["What you get", "Type an address: the building's open violations, each with the days left to correct it. Then plan the visit for one of them. The AI assistants on the contractors' own sites read the city's order into "
      + "their price lists, and each site signs one price; the tenant says in a note, in any language, when the door is open; code picks the visit that is done first within the owner's limit, before the deadline and with a valid "
      + "license. The owner books it and gets a receipt that anyone can check."],
    [`An example, recorded on ${day(recordedOn, { year: true })} on ${model}`, result.join(" ")],
    ["What is real, and what is made up", "Real: the city's orders, their dates and the city's register of contractor licenses, copied from NYC Open Data; in a live run every answer of the AI model; every signature. "
      + `Made up: the ${samples} with their prices and licenses, and the sample tenant. ${demos ? `${demos}: ${DEMO_TAG}; ${name} runs that page, and nothing is sent to the company. ` : ""}So nobody comes after a booking here. No contractor pays ${name}.`],
  ];
  return `<section id="in-short" class="wrap" aria-labelledby="in-short-heading">
  <h2 id="in-short-heading">${esc(name)} in short</h2>
  ${parts.map(([title, text]) => `<p><b>${esc(title)}.</b> ${esc(text)}</p>`).join("\n  ")}
  <p>The page under this text needs JavaScript: without it the words of all its states stand there at once. <a href="about.html">How it works</a> reads without it.</p>
</section>`;
}

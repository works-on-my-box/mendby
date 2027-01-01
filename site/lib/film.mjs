// The picture on the first screen: one order of the city, the three sites that it goes to and the tenant's door, before any of those
// sites has seen it. site/build.mjs writes it into index.html, show.css draws it, and nothing moves in it: the order is read on the
// working screen (js/guide.js), once its button is pressed.
//
// Nothing in it is typed in by hand. Its order and dates are those of the recorded run (data/example-run.json), which the button runs
// live on today's copy, and the price lists are the ones that the contractors' sites published then: how many lines each has.
import { DEMO_TAG } from "../../parties/build.mjs";
import { day } from "../../parties/lib/when.js";
import { BORO_NAMES, shortStreet } from "../public/js/nyc-copy.js";
import { allSamples, SAMPLES, samplesHint } from "../public/js/samples.js";

const COUNTS = ["no", "one", "two", "three", "four", "five", "six", "seven", "eight"];
const capital = (words) => words.charAt(0).toUpperCase() + words.slice(1);
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const TINTS = ["canary", "pink", "sky"];

// record: data/example-run.json; partners: the party sites as the page has them (js/site-config.js). -> what the picture says, as data.
export function filmOf(record, partners) {
  const violation = record.building.violations.find((v) => v.id === record.violationId);
  const answers = (step) => record.steps.filter((s) => s.step === step).flatMap((s) => s.answers);
  // What the booked contractor's site signed, of its own answer: its offer is for the order as that site got it.
  const booked = answers(1).find((a) => a.partner === record.window?.partner)?.returned?.flatMap((r) => (r?.signed ? [JSON.parse(r.signed.statement)] : [])).at(-1);
  // The page shows this run from the order to the booking when no model can run it live: one that ends before that is no use to it.
  if (!violation || !booked || !record.steps.some((s) => s.step === 3 && s.answers.length)) throw new Error("The recorded run (data/example-run.json) has no booked visit with a signed offer: record another one.");
  const lists = partners.filter((p) => p.role === "contractor" && record.priceLists[p.id]).map((p) => {
    const { tradeNames, tradeNotes } = record.priceLists[p.id];
    return { id: p.id, name: p.name.replace(/^Sample /, ""), sample: Boolean(p.sample), demo: Boolean(p.demoBooking), host: new URL(p.page).host, lines: Object.keys({ ...tradeNames, ...tradeNotes }).length };
  });
  return { order: booked.about.order, violation: violation.id, class: violation.class, classWord: capital(violation.classWord), issued: violation.issued, correctBy: violation.correctBy,
    address: `${record.building.address.housenumber} ${shortStreet(record.building.address.streetname)}, ${BORO_NAMES[record.building.address.boroid]}`,
    lists, door: answers(2).length > 0, doorSample: partners.some((p) => p.role === "tenant" && p.sample), samples: allSamples(partners), caption: `${capital(COUNTS[lists.length])} sites have not seen this order yet.` };
}

const NOT_ASKED = "not asked yet";
const DOOR = `<svg viewBox="0 0 150 226" aria-hidden="true"><rect x="6" y="6" width="138" height="220" rx="3" fill="#e9e2d0"/><rect x="18" y="18" width="114" height="208" fill="#243b53"/>
          <rect x="30" y="32" width="90" height="70" rx="2" fill="none" stroke="#3d5a7a" stroke-width="3"/><rect x="30" y="116" width="90" height="96" rx="2" fill="none" stroke="#3d5a7a" stroke-width="3"/>
          <circle cx="75" cy="52" r="4" fill="#e0b252"/><circle cx="118" cy="128" r="6" fill="#e0b252"/><rect x="112" y="138" width="12" height="4" rx="2" fill="#e0b252"/></svg>`;

const SAMPLE = '<span class="tag">sample</span>'; // on whoever is made up, where the line over the sheets does not say it of all of them
const DEMO = `<span class="tag">${DEMO_TAG}</span>`; // on a real company whose booking here is a demo

// What stands in <div id="stage">. site: the product's name.
export function stageHtml(film, site) {
  const sample = film.samples ? "" : SAMPLE;
  const sheet = (l, i) => `<li class="sheet" data-sheet="${esc(l.id)}" data-tint="${TINTS[i % TINTS.length]}">
          ${l.sample ? sample : l.demo ? DEMO : ""}
          <p class="s-name">${esc(l.name)}</p>
          <p class="s-host">${esc(l.host)}</p>
          <p class="s-count">${l.lines} line${l.lines === 1 ? "" : "s"} on its price list</p>
          <p class="s-wait">${NOT_ASKED}</p>
        </li>`;
  return `
  <section class="film" aria-label="One order of the city, and the sites that have not seen it yet">
    <div class="set">
      <article class="nov">
        <span class="pin" aria-hidden="true"></span>
        <p class="n-head"><span class="bullet" data-hazard="${esc(film.class)}">${esc(film.class)}</span><b>${esc(film.classWord)}</b><span class="n-id">NYC HPD violation ${esc(film.violation)}</span></p>
        <p class="n-order">${esc(film.order)}</p>
        <p class="n-foot">Issued ${day(film.issued, { today: film.issued })} · <b>correct by ${day(film.correctBy, { year: true })}</b><span class="n-dot"> · </span><span class="n-address">${esc(film.address)}</span></p>
      </article>
      <div class="door">
        ${film.doorSample ? sample : ""}
        ${DOOR}
        <p class="d-label">The tenant's door</p>
        <p class="s-wait">${film.door ? NOT_ASKED : "not needed"}</p>
      </div>
      ${film.samples ? `<p class="samples" title="${esc(samplesHint(site))}">${SAMPLES}</p>` : ""}
      <ol class="sheets">
        ${film.lists.map(sheet).join("\n        ")}
      </ol>
    </div>
    <div class="caption"><p class="cap-step">${esc(film.caption)}</p></div>
  </section>`;
}

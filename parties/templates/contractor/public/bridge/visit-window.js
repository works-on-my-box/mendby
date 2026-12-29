// Books one visit from an offer, in a window on this site. The visitor sees the offer, the place and
// the receipt hash of the agreement here, may type a contact name here (never in another site's
// chat) in the place of a sample one, and confirms. The calling chat gets only the booking reference, what was booked and
// the receipt hash this site accepted.
//
// The window may be there before the visit is: a site opens it in its visitor's press, and its assistant still asks for the visit.
//
// The place and the tenant's signed answer come from the code of the site that asks, not from its
// assistant, and the signed booking, which names the place, goes back to that code alone: as sly_data,
// which the runtime takes out of the result before a model reads it. No assistant needs an address.
import { bookVisit, lookUpVisit, TRADE_NAMES } from "../js/offers.js";
import { placeWords } from "../js/place.js";
import { wayBack } from "../js/way-back.js";
import { hoursLong, timeRange } from "../js/when.js";

const SITE_NAME = "{{name}}";
const DOOR_PAGE = "Door times"; // what the tenant's page calls itself
const STYLES_MS = 4000;
// Before the visit is here; and of a window that is loaded again with one in it, which the site that asked cannot send it any more.
const WAITS = "The visit comes here in a moment. The site that opened this window is asking for it now.";
const LOST = "This window was loaded again, and the visit in it is gone. Close it: the site that opened it says what to press.";
// Under the visit, and after the booking for as long as the window is open: the browser runtime closes it once it has the answer.
const NO_BOOKINGS = "A sample contractor keeps no calendar of bookings, so the same hour can be booked twice. A real contractor's site answers from its own calendar.";
// "1f56ebdb…739558ed": the receipt's hash, short; the whole hash is in its title.
const short = (sha256) => `${sha256.slice(0, 8)}…${sha256.slice(-8)}`;
const showHash = (el, sha256) => Object.assign(el, { textContent: short(sha256), title: sha256 }).setAttribute("data-sha256", sha256);

export class VisitWindow {
  static definition(callers) {
    return {
      name: "book_visit",
      description: "Book one visit window from an offer, only when the request asks to book. Use the offerId and one window from {{offerAction}}, and the receipt hash from the request, all exactly as given. A window opens on this site where the visitor checks the visit and types their own contact details, so never ask for them. Returns the booking reference and the accepted receipt hash, or ok false with the reason, such as the visitor cancelling.",
      effect: "irreversible",
      availability: "bridge",
      callerOrigins: callers,
      confirmsInWindow: true,
      slyData: { writes: ["signed"] },
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["offerId", "window", "receiptSha256"],
        properties: {
          offerId: { type: "string", minLength: 4, maxLength: 24, description: "The offerId from {{offerAction}}." },
          window: { type: "string", minLength: 16, maxLength: 16, description: "One window from the offer, YYYY-MM-DDTHH:MM." },
          receiptSha256: { type: "string", minLength: 64, maxLength: 64, description: "The receipt hash of the agreement, 64 hex characters." },
          place: {
            type: "object",
            additionalProperties: false,
            required: ["address", "violation", "text"],
            properties: {
              address: { type: "string", maxLength: 120 },
              apartment: { type: "string", maxLength: 10 }, // left out when the work is not in one
              violation: { type: "string", maxLength: 12 },
              text: { type: "string", maxLength: 600 },
            },
            description: "Where the work is. The code of the repair site that asks adds it: leave this out.",
          },
          door: {
            type: "object",
            additionalProperties: false,
            required: ["statement", "sig"],
            properties: { statement: { type: "string", maxLength: {{maxStatement}} }, sig: { type: "string", maxLength: 86 } },
            description: "The tenant's signed answer. The code of the repair site that asks adds it: leave this out.",
          },
        },
      },
      execute: VisitWindow.book,
    };
  }

  // Shows the window before a visit is there. Not for a hidden frame, where this page has none.
  static async open() {
    document.title = `Confirm your visit - ${SITE_NAME} (sample)`;
    await VisitWindow.dress();
    if (VisitWindow.asked) return;
    const main = VisitWindow.page();
    main.innerHTML = '<h1 tabindex="-1">Confirm your visit</h1><p class="note asked" role="status"></p>';
    const lost = Boolean(history.state?.asked);
    main.querySelector(".asked").textContent = lost ? LOST : WAITS;
    main.querySelector(".asked").classList.toggle("waits", !lost);
    main.querySelector("h1").focus();
  }

  // The band and the page under it, there once.
  static page() {
    const there = document.querySelector("main.visit-window");
    if (there) return there;
    const band = Object.assign(document.createElement("div"), { className: "sample-band", textContent: "Sample contractor site in the {{product}} partner sandbox — not a real company." });
    const main = Object.assign(document.createElement("main"), { className: "visit-window" });
    document.body.append(band, main);
    return main;
  }

  // visit: the arguments of book_visit. This site's server has checked all of it, the tenant's
  // signature too, before the window shows it: a visit that cannot be booked asks the visitor nothing.
  static async book(visit, context) {
    const dressed = VisitWindow.dress();
    const offer = await lookUpVisit(visit);
    if (!offer.ok) return { ok: false, reason: offer.reason };
    await dressed;
    VisitWindow.asked = true;
    history.replaceState({ asked: true }, ""); // this page has it for as long as it is there
    return new Promise((resolve) => VisitWindow.show(offer, visit, context?.callerOrigin, resolve));
  }

  // The bridge page has neither a viewport, without which a phone lays the window out for a desktop and shrinks it, nor this
  // site's styles. Resolves once they are in: the visit is not to be shown bare first, with the fields and the button
  // somewhere down the page, and then to jump. Styles that do not come hold it for STYLES_MS at most.
  static dress() {
    return VisitWindow.dressed ??= VisitWindow.putOn();
  }

  static putOn() {
    const viewport = Object.assign(document.createElement("meta"), { name: "viewport", content: "width=device-width, initial-scale=1" });
    const sheet = Object.assign(document.createElement("link"), { rel: "stylesheet", href: new URL("../styles.css", import.meta.url).href });
    const ready = new Promise((done) => {
      for (const end of ["load", "error"]) sheet.addEventListener(end, done);
      setTimeout(done, STYLES_MS);
    });
    document.head.append(viewport, sheet);
    return ready;
  }

  static show(offer, visit, caller, resolve) {
    const { place, door } = visit;
    const main = VisitWindow.page();
    const from = caller ? new URL(caller).host : "another site";
    // The fields stand above the city's text, which can be long: on a phone they would wait far below it.
    main.innerHTML = `
      <h1 tabindex="-1">Confirm your visit</h1>
      <p class="note asked"></p>
      <dl>
        <dt>Contractor</dt><dd class="contractor"></dd>
        <dt>When</dt><dd class="when"></dd>
        <dt>Price</dt><dd class="price"></dd>
        <dt>Where</dt><dd class="where"></dd>
        <dt>Work</dt><dd class="work"></dd>
      </dl>
      <form>
        <p class="note filled">Sample details are filled in. Type your own if you like.</p>
        <label>Contact name <input name="contactName" autocomplete="name" maxlength="60" required value="Sample Owner"></label>
        <label>Phone <input name="phone" type="tel" autocomplete="tel" maxlength="20" value="555-0100"></label>
        <p class="note">Sample site: no real contractor gets this booking, and your details and the address are not stored.</p>
        <p class="error" hidden></p>
        <button type="submit">Book this visit</button>
        <button type="button" class="cancel">Do not book</button>
      </form>
      <dl>
        <dt>What to fix</dt><dd class="text"></dd>
        <dt>Tenant's door</dt><dd class="door"></dd>
        <dt>License</dt><dd class="licence"></dd>
        <dt>Receipt</dt><dd class="hash"></dd>
      </dl>
      <p class="note">${NO_BOOKINGS}</p>`;
    main.querySelector(".asked").textContent = `The assistant on ${from} asked us to book this visit. Type your details here, not in the chat. Its chat gets only the booking reference.`;
    main.querySelector(".contractor").textContent = offer.contractor.replace(/^Sample /, "");
    // The line of this site's own price list that the offer is for, as its server reads it from the offer's id.
    main.querySelector(".work").textContent = `“${TRADE_NAMES[offer.trade]}” on our price list`;
    main.querySelector(".text").textContent = place.text;
    main.querySelector(".where").textContent = `${place.address}, ${placeWords(place.apartment)}`;
    const { hours, finishDays } = offer;
    // What the one visit finishes is the line of this site's price list, not all that the city ordered: nobody here has compared the two.
    main.querySelector(".when").textContent = `${timeRange(visit.window, hours, { year: true })}. `
      + (finishDays ? `First of two visits: the second, ${finishDays} day${finishDays === 1 ? "" : "s"} later, is not booked here.` : `By our offer, this one visit finishes our “${TRADE_NAMES[offer.trade]}” work.`);
    const said = place.apartment ? JSON.parse(door.statement) : null;
    const upTo = said?.terms[0].maxHours;
    main.querySelector(".door").textContent = said
      ? `Yes for this time${upTo ? ` and for a visit of up to ${hoursLong(upTo)}` : ""}, signed by ${DOOR_PAGE}${said.sample ? " (sample)" : ""}`
      : "No apartment door: the owner or the super lets us in";
    main.querySelector(".price").textContent = `$${offer.usd}`;
    main.querySelector(".licence").textContent = `${offer.licence} (sample)`;
    showHash(main.querySelector(".hash"), visit.receiptSha256);
    const form = main.querySelector("form");
    const error = main.querySelector(".error");
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const result = await bookVisit({
        ...visit,
        contactName: form.elements.contactName.value,
        phone: form.elements.phone.value,
      }).catch((e) => ({ ok: false, reason: e.message }));
      if (!result.ok) {
        error.textContent = result.reason;
        error.hidden = false;
        return;
      }
      main.innerHTML = `<p class="done"></p><p>Receipt <span class="hash"></span></p><p class="note">${NO_BOOKINGS}</p>`;
      main.querySelector(".done").textContent = `Booked. Your reference is ${result.reference}.`;
      showHash(main.querySelector(".hash"), result.receiptSha256);
      wayBack(main.querySelector(".done"), caller);
      resolve({
        ok: true,
        reference: result.reference,
        window: result.window,
        usd: result.usd,
        licence: result.licence,
        receiptSha256: result.receiptSha256,
        sly_data: { signed: result.signed },
      });
    });
    main.querySelector(".cancel").addEventListener("click", () => {
      main.innerHTML = '<h1 tabindex="-1">Nothing was booked</h1>';
      wayBack(main.querySelector("h1"), caller);
      resolve({ ok: false, reason: "The visitor chose not to book." });
    });
    // The visitor reads the visit first: with the focus in the form the window would open past it.
    main.querySelector("h1").focus();
  }
}

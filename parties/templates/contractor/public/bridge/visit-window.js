// Books one visit from an offer, in a window on this site. The visitor sees the offer and the
// receipt hash of the agreement here, types a contact name here (never in another site's
// chat), and confirms. The calling chat gets only the booking reference, what was booked and
// the receipt hash this site accepted.
import { bookVisit, lookUpOffer } from "../js/offers.js";
import { time } from "../js/when.js";

const SITE_NAME = "{{name}}";
// "1f56ebdb…739558ed": the receipt's hash, short; the whole hash is in its title.
const short = (sha256) => `${sha256.slice(0, 8)}…${sha256.slice(-8)}`;
const showHash = (el, sha256) => Object.assign(el, { textContent: short(sha256), title: sha256 }).setAttribute("data-sha256", sha256);

export class VisitWindow {
  static definition(callers) {
    return {
      name: "book_visit",
      description: "Book one visit window from an offer, only when the request asks to book. Use the offerId and one window from get_offer, and the receipt hash from the request, all exactly as given. A window opens on this site where the visitor checks the visit and types their own contact details, so never ask for them. Returns the booking reference and the accepted receipt hash, or ok false with the reason, such as the visitor cancelling.",
      effect: "irreversible",
      availability: "bridge",
      callerOrigins: callers,
      confirmsInWindow: true,
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["offerId", "window", "receiptSha256"],
        properties: {
          offerId: { type: "string", minLength: 4, maxLength: 24, description: "The offerId from get_offer." },
          window: { type: "string", minLength: 16, maxLength: 16, description: "One window from the offer, YYYY-MM-DDTHH:MM." },
          receiptSha256: { type: "string", minLength: 64, maxLength: 64, description: "The receipt hash of the agreement, 64 hex characters." },
        },
      },
      execute: VisitWindow.book,
    };
  }

  static async book(args, context) {
    const offer = await lookUpOffer(args.offerId);
    if (!offer.ok) return { ok: false, reason: offer.reason };
    if (!offer.windows.includes(args.window)) return { ok: false, reason: "That window is not part of the offer." };
    return new Promise((resolve) => VisitWindow.show(offer, args.window, args.receiptSha256, context?.callerOrigin, resolve));
  }

  static show(offer, window, receiptSha256, caller, resolve) {
    document.title = `Confirm your visit - ${SITE_NAME} (sample)`;
    // The bridge page has none. Without it a phone lays the window out for a desktop and shrinks it.
    const viewport = Object.assign(document.createElement("meta"), { name: "viewport", content: "width=device-width, initial-scale=1" });
    const sheet = document.createElement("link");
    sheet.rel = "stylesheet";
    sheet.href = new URL("../styles.css", import.meta.url).href;
    document.head.append(viewport, sheet);
    const band = Object.assign(document.createElement("div"), { className: "sample-band", textContent: "Sample contractor site in the {{product}} partner sandbox — not a real company." });
    document.body.append(band);
    const main = document.createElement("main");
    main.className = "visit-window";
    const from = caller ? new URL(caller).host : "another site";
    main.innerHTML = `
      <h1>Confirm your visit</h1>
      <p class="note asked"></p>
      <dl>
        <dt>Contractor</dt><dd class="contractor"></dd>
        <dt>Work</dt><dd class="trade"></dd>
        <dt>When</dt><dd class="when"></dd>
        <dt>Price</dt><dd class="price"></dd>
        <dt>License</dt><dd class="licence"></dd>
        <dt>Receipt</dt><dd class="hash"></dd>
      </dl>
      <form>
        <label>Contact name <input name="contactName" autocomplete="name" maxlength="60" required></label>
        <label>Phone <input name="phone" type="tel" autocomplete="tel" maxlength="20"></label>
        <p class="note">Sample site: no real contractor gets this booking, and your details are not stored.</p>
        <p class="error" hidden></p>
        <button type="submit">Book this visit</button>
        <button type="button" class="cancel">Do not book</button>
      </form>`;
    main.querySelector(".asked").textContent = `The assistant on ${from} asked us to book this visit. Type your details here, not in the chat. Its chat gets only the booking reference.`;
    main.querySelector(".contractor").textContent = offer.contractor.replace(/^Sample /, "");
    main.querySelector(".trade").textContent = offer.trade.replace("_", " and ");
    main.querySelector(".when").textContent = `${time(window, { year: true })}, ${offer.visitHours} hours`;
    main.querySelector(".price").textContent = `$${offer.usd}`;
    main.querySelector(".licence").textContent = `${offer.licence} (sample)`;
    showHash(main.querySelector(".hash"), receiptSha256);
    const form = main.querySelector("form");
    const error = main.querySelector(".error");
    form.addEventListener("submit", async (event) => {
      event.preventDefault();
      const result = await bookVisit({
        offerId: offer.offerId,
        window,
        receiptSha256,
        contactName: form.elements.contactName.value,
        phone: form.elements.phone.value,
      }).catch((e) => ({ ok: false, reason: e.message }));
      if (!result.ok) {
        error.textContent = result.reason;
        error.hidden = false;
        return;
      }
      main.innerHTML = `<p class="done"></p><p>Receipt <span class="hash"></span></p>`;
      main.querySelector(".done").textContent = `Booked. Your reference is ${result.reference}.`;
      showHash(main.querySelector(".hash"), result.receiptSha256);
      resolve({
        ok: true,
        reference: result.reference,
        window: result.window,
        usd: result.usd,
        licence: result.licence,
        receiptSha256: result.receiptSha256,
      });
    });
    main.querySelector(".cancel").addEventListener("click", () => {
      resolve({ ok: false, reason: "The visitor chose not to book." });
    });
    document.body.append(main);
    form.elements.contactName.focus();
  }
}

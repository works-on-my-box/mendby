// For what each contractor on the receipt of a repair visit signed its price: the rule and its words, one for the receipt
// check page (words.js) and for the check in the terminal (kit/check.mjs). The Accord check itself (kit/verify/check.js)
// knows no repairs: a statement that says nothing of what it is about fits any receipt. Any site that asks a contractor's
// site for a price can name it any work, so a price is the city's order's only by a signature that names the order.

// Said of a receipt from before the contractors' sites signed the city's order: nothing against it, and nothing for it.
export const EARLIER = "This receipt is of an earlier form: its contractors signed a kind of work, not the city's order.";

// result: what checkReceipt gave for the receipt. By the id of each contractor whose signed offer fits the receipt: "order",
// the city's order; "work", a kind of work, as the sites signed until they got the order; null when its statement names
// neither, and so does not say what was priced, whatever else is on the receipt. No key is needed to see that. Nobody on a
// receipt that is of no violation and no job in a borough, such as another trade's.
export function pricedFor({ format, subject, parties }, { signatures }) {
  const { violation, borough, correctBy } = subject ?? {};
  if (format !== "accord-receipt/1" || (violation?.id == null && (borough == null || correctBy == null))) return new Map();
  const about = ({ signed }) => { try { return JSON.parse(signed.statement).about ?? {}; } catch { return {}; } };
  const fits = signatures.filter((s) => s.state === "signed" || s.state === "unchecked").map((s) => s.party);
  return new Map((Array.isArray(parties) ? parties : []).filter((p) => fits.includes(p?.id) && p.terms?.some?.((t) => t?.kind === "offer")).map((p) => {
    const { order, work } = about(p);
    return [p.id, typeof order === "string" ? "order" : typeof work === "string" ? "work" : null];
  }));
}

// Why the receipt does not show what was priced, or null: a signed offer that names no order of the city's, the picked
// contractor's first; or a visit that is booked, while its offer is not signed. nameOf(id): the contractor's name.
export function notPriced({ decision }, { signatures, booking }, priced, nameOf) {
  const NOTHING = "This receipt does not show what was priced:";
  const none = [decision?.party, ...priced.keys()].find((id) => priced.get(id) === null);
  if (none !== undefined) return `${NOTHING} the signed offer of ${nameOf(none)} names no city order.`;
  return booking?.state === "signed" && signatures.some((s) => s.party === decision?.party && s.state === "unsigned") ? `${NOTHING} the offer of ${nameOf(decision.party)} on it is not signed.` : null;
}

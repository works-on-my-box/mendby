// Talks to this contractor's own server. Prices and the calendar are worked out there from
// terms that never reach the browser; the browser only ever sees the sealed offer.
export const TRADES = {{tradesJson}};
export const BOROUGHS = {{boroughsJson}};

const API = new URL("../api/", import.meta.url);

async function post(name, body) {
  const response = await fetch(new URL(name, API), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!response.ok) throw new Error(`The contractor's server answered ${response.status}.`);
  return response.json();
}

// The action that gives an offer, by this site's own names for it and for what it asks (offerAction in
// party.json). This site's server has one way to be asked, trade, borough and correctBy, and answers the
// same whatever the action is called here.
export const OFFER_ACTION = "{{offerAction}}";
const ASKS = {
  trade: ["{{offerTrade}}", { type: "string", enum: TRADES, description: "The kind of work, one of these words." }],
  borough: ["{{offerBorough}}", { type: "string", enum: BOROUGHS, description: "The New York City borough of the building, one of these names." }],
  correctBy: ["{{offerCorrectBy}}", { type: "string", format: "date", description: "The legal deadline: the date after \"correct by\" in the request, YYYY-MM-DD, exactly as given." }],
};

export function requestOffer(input) {
  return post("offer", Object.fromEntries(Object.entries(ASKS).map(([field, [name]]) => [field, input[name]])));
}

export function lookUpVisit(visit) {
  return post("offer-lookup", visit);
}

export function bookVisit(input) {
  return post("book", input);
}

export const OFFER_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: Object.values(ASKS).map(([name]) => name),
  properties: {
    ...Object.fromEntries(Object.values(ASKS)),
  },
};

export const OFFER_DESCRIPTION = "Get this contractor's sealed offer for one job: the price, three visit windows, how long a visit takes (hours), how many days after the visit the work is finished (finishDays, 0: in the visit itself), the licence number and the offer line. The price is final for these terms: asking again with the same terms on the same day returns the same offer with the same id. Changes nothing.";

// Another trade, same solver: a truck missed its unloading slot; find a new one before the store's date.
import { issueReceipt } from "../../accord/index.js";

export const deal = {
  asOf: "2027-01-11",
  subject: { load: "PO 4471, 22 pallets", site: "Sample DC, door 7" },
  parties: [
    { id: "store", role: "receiver", terms: [{ kind: "deadline", date: "2027-01-14" },
      { kind: "maxPrice", usd: 400, visibility: "private" }] },
    { id: "door-7", role: "dock", terms: [{ kind: "access", answers: {
      "2027-01-12T06:00": "no", "2027-01-12T14:00": "yes", "2027-01-13T06:00": "yes" } }] },
    { id: "north-haul", role: "carrier", terms: [{ kind: "offer", id: "NH-1", usd: 350,
      windows: ["2027-01-12T06:00", "2027-01-13T06:00"] }] },
    { id: "east-freight", role: "carrier", terms: [{ kind: "offer", id: "EF-1", usd: 420, windows: ["2027-01-12T14:00"] }] },
  ],
};
const { receipt, sha256 } = await issueReceipt(deal);
console.log(receipt.decision, sha256);

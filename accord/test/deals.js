// Sample deals for the tests and the browser check. All parties, licence numbers and
// dates here are made up.

export const LICENCE = "Home improvement contractor licence";

// An owner with a private price limit and a correct-by date, two contractors, one tenant.
// Contractor B is cheaper and earlier, but its licence has expired.
export function repairDeal() {
  return {
    asOf: "2026-12-01",
    subject: {
      violation: "SAMPLE-V-1",
      class: "B",
      text: "§ 27-2005 ADM CODE PROPERLY REPAIR THE BROKEN PLASTER AT CEILING IN THE KITCHEN, APT 2B",
      correctBy: "2026-12-09",
      certifyBy: "2026-12-23",
    },
    sources: [
      { name: "Housing code violations, sample copy", copyTaken: "2026-11-30" },
      { name: "Licence register, sample copy", copyTaken: "2026-11-30" },
    ],
    parties: [
      {
        id: "owner",
        role: "owner",
        terms: [
          { kind: "maxPrice", usd: 300, visibility: "private" },
          { kind: "deadline", date: "2026-12-09" },
          { kind: "credential", label: LICENCE, statuses: ["Active", "Ready for Renewal"] },
        ],
      },
      {
        id: "contractor-a",
        role: "contractor",
        terms: [{
          kind: "offer", id: "a-1", usd: 260,
          windows: ["2026-12-04T09:00", "2026-12-08T13:00"],
          credential: { number: "SAMPLE-1001", status: "Active", expires: "2027-03-31" },
        }],
      },
      {
        id: "contractor-b",
        role: "contractor",
        terms: [{
          kind: "offer", id: "b-1", usd: 210,
          windows: ["2026-12-03T09:00", "2026-12-05T15:00"],
          credential: { number: "SAMPLE-2002", status: "Expired", expires: "2026-11-15" },
        }],
      },
      {
        id: "tenant-2b",
        role: "tenant",
        terms: [{
          kind: "access",
          answers: {
            "2026-12-03T09:00": "yes",
            "2026-12-04T09:00": "no",
            "2026-12-05T15:00": "yes",
            "2026-12-08T13:00": "yes",
          },
        }],
      },
    ],
  };
}

export const party = (deal, id) => deal.parties.find((p) => p.id === id);
export const term = (deal, id, kind) => party(deal, id).terms.find((t) => t.kind === kind);

// Accord solver: given the terms of every party, pick the earliest time slot that all of
// them accept, or name the smallest change that would make an agreement. Plain code,
// no model and no network: the same deal always gives the same answer.
//
// A deal is plain data:
//
//   {
//     asOf: "2026-12-01",          // the day the request is made, local date where the visit happens
//     subject: { ... },            // what the agreement is about; carried into the receipt as is
//     sources: [ ... ],            // optional: data copies the terms came from, with their dates
//     parties: [ { id, role, terms: [ term, ... ] } ]
//   }
//
// Roles are labels. What a party asks for or offers is its list of terms, one of these kinds:
//
//   offer       { id, usd, windows: ["YYYY-MM-DDTHH:MM", ...], credential? }
//               A provider's offer: a price and the time slots it can do (local time).
//               credential = { number, status, expires: "YYYY-MM-DD" } as found in a register,
//               expires: null for a register that keeps no expiry date (then only the status
//               counts), or { number, status: null } when the register has no such number.
//   maxPrice    { usd }               the price must not exceed usd
//   deadline    { date }              the slot must fall on or before date; when date is already
//                                     past on asOf, there is no cut-off and the aim is the
//                                     earliest slot
//   credential  { label, statuses }   the offer's credential must have one of these statuses and
//                                     must not expire before the day of the slot
//   access      { answers: { "YYYY-MM-DDTHH:MM": "yes" | "no" } }
//               only slots answered "yes" work (someone has to open the door)
//
// Every term may carry visibility: "public" (default) or "private". Private terms are left
// out of receipts. Only maxPrice may be private: a receipt can still be checked without it
// (see receipt.js).

export const SOLVER_VERSION = "accord-solver/1.0.0";

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const WINDOW = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const DAY_MS = 86_400_000;

const dayOf = (window) => window.slice(0, 10);
const cents = (usd) => Math.round(usd * 100) / 100;

export function daysBetween(from, to) {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);
}

// Why a credential does not hold on a given day, or null when it does.
function credentialProblem(term, credential, day) {
  if (!credential || credential.status == null) return "not-found";
  if (!term.statuses.includes(credential.status)) return "status";
  if (credential.expires != null && credential.expires < day) return "expires";
  return null;
}

// What each kind of term checks. A kind with `gap` can be relaxed: when there is no
// agreement, the solver says how far. A kind with `assume` may be private.
export const KINDS = {
  maxPrice: {
    passes: (term, c) => c.usd <= term.usd,
    gap: (term, cands) => {
      const raiseUsd = cents(Math.min(...cands.map((c) => c.usd)) - term.usd);
      return { raiseUsd, text: `Raise the limit by $${raiseUsd}.` };
    },
    // The lowest limit that still allows the chosen price.
    assume: (term, decision) => ({ kind: "maxPrice", usd: decision.usd }),
  },
  deadline: {
    passes: (term, c, asOf) => term.date < asOf || dayOf(c.window) <= term.date,
    gap: (term, cands) => {
      const laterDays = Math.min(...cands.map((c) => daysBetween(term.date, dayOf(c.window))));
      return { laterDays, text: `The earliest workable slot is ${laterDays} days after ${term.date}.` };
    },
  },
  credential: {
    passes: (term, c) => credentialProblem(term, c.credential, dayOf(c.window)) === null,
  },
  access: {
    passes: (term, c) => term.answers[c.window] === "yes",
  },
};

export function solve(deal) {
  const { asOf, parties } = readDeal(deal);

  const offers = [];
  const conditions = [];
  for (const party of parties) {
    for (const term of party.terms) {
      if (term.kind === "offer") offers.push({ party: party.id, term });
      else conditions.push({ party: party.id, term });
    }
  }

  // A candidate is one offer at one of its slots. Slots before asOf are not candidates.
  const candidates = [];
  for (const { party, term } of offers) {
    for (const window of [...new Set(term.windows)].sort()) {
      if (dayOf(window) < asOf) continue;
      candidates.push({ party, offer: term.id, window, usd: term.usd, credential: term.credential });
    }
  }

  const passing = candidates.map((c) => conditions.map(({ term }) => KINDS[term.kind].passes(term, c, asOf)));
  const facts = describeRefusals(offers, conditions, candidates, asOf);
  const workable = candidates.filter((_, i) => passing[i].every(Boolean)).sort(byRank);

  if (workable.length) {
    const best = workable[0];
    const decision = {
      party: best.party,
      offer: best.offer,
      window: best.window,
      usd: best.usd,
      deadlines: conditions.filter(({ term }) => term.kind === "deadline").map(({ party, term }) => {
        return term.date < asOf
          ? { party, date: term.date, overdueDays: daysBetween(term.date, asOf) }
          : { party, date: term.date, spareDays: daysBetween(dayOf(best.window), term.date) };
      }),
    };
    return { solver: SOLVER_VERSION, agreed: true, decision, facts };
  }

  // No agreement. For each term that can be relaxed, on its own: the smallest change that
  // would let some candidate through while every other term stays as it is.
  const gaps = [];
  conditions.forEach(({ party, term }, k) => {
    const kind = KINDS[term.kind];
    if (!kind.gap) return;
    const blockedOnlyHere = candidates.filter((_, i) => passing[i].every((ok, j) => ok || j === k));
    if (blockedOnlyHere.length) gaps.push({ party, kind: term.kind, ...kind.gap(term, blockedOnlyHere) });
  });
  if (!candidates.length) {
    facts.push({ kind: "offer", reason: "no-slots", text: `No offered slot falls on or after ${asOf}.` });
  }
  return { solver: SOLVER_VERSION, agreed: false, gaps, facts };
}

// Earliest slot first; on the same slot, the lower price; then the offer id, so the
// order of the input never changes the answer.
function byRank(a, b) {
  if (a.window !== b.window) return a.window < b.window ? -1 : 1;
  if (a.usd !== b.usd) return a.usd - b.usd;
  return a.offer < b.offer ? -1 : a.offer > b.offer ? 1 : 0;
}

// Refusals that no concession could fix are stated as facts with their dates:
// a credential that does not hold on the day, a door that is closed at every slot.
function describeRefusals(offers, conditions, candidates, asOf) {
  const facts = [];
  for (const { party, term } of conditions) {
    if (term.kind === "credential") {
      for (const offer of offers) {
        const cred = offer.term.credential;
        const slots = candidates.filter((c) => c.offer === offer.term.id);
        const refused = slots.filter((c) => credentialProblem(term, cred, dayOf(c.window)));
        if (!refused.length) continue;
        const reason = credentialProblem(term, cred, dayOf(refused[0].window));
        const base = { party, kind: "credential", offer: offer.term.id, reason, number: cred?.number ?? null };
        if (reason === "not-found") {
          facts.push({ ...base, text: `${term.label} ${base.number ?? "(no number)"} is not in the register.` });
        } else if (reason === "status") {
          const until = cred.expires == null ? "" : ` (expires ${cred.expires})`;
          facts.push({ ...base, status: cred.status, expires: cred.expires ?? null,
            text: `${term.label} ${cred.number} has status "${cred.status}"${until}: not valid on any day.` });
        } else {
          facts.push({ ...base, expires: cred.expires, windows: refused.map((c) => c.window),
            text: `${term.label} ${cred.number} expires ${cred.expires}, before ${refused.map((c) => c.window).join(", ")}.` });
        }
      }
    }
    if (term.kind === "access") {
      const offered = [...new Set(candidates.map((c) => c.window))];
      if (offered.length && !offered.some((w) => term.answers[w] === "yes")) {
        facts.push({ party, kind: "access", reason: "none-accepted", windows: offered.sort(),
          text: `${party} said yes to none of the ${offered.length} offered slots.` });
      }
    }
  }
  return facts;
}

function readDeal(deal) {
  const fail = (path, what) => { throw new TypeError(`${path}: ${what}`); };
  const isDate = (s) => typeof s === "string" && DATE.test(s)
    && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
  const isWindow = (s) => typeof s === "string" && WINDOW.test(s) && isDate(dayOf(s))
    && Number(s.slice(11, 13)) < 24 && Number(s.slice(14, 16)) < 60;
  const isUsd = (n) => typeof n === "number" && Number.isFinite(n) && n >= 0;

  if (!deal || typeof deal !== "object") fail("deal", "expected an object");
  if (!isDate(deal.asOf)) fail("deal.asOf", "expected a date YYYY-MM-DD");
  if (!Array.isArray(deal.parties) || !deal.parties.length) fail("deal.parties", "expected a non-empty list");

  const partyIds = new Set();
  const offerIds = new Set();
  deal.parties.forEach((party, p) => {
    const at = `deal.parties[${p}]`;
    if (typeof party?.id !== "string" || !party.id) fail(`${at}.id`, "expected a string");
    if (partyIds.has(party.id)) fail(`${at}.id`, `"${party.id}" is used twice`);
    partyIds.add(party.id);
    if (!Array.isArray(party.terms)) fail(`${at}.terms`, "expected a list");
    party.terms.forEach((term, t) => {
      const here = `${at}.terms[${t}]`;
      const kind = term?.kind;
      if (kind !== "offer" && !Object.hasOwn(KINDS, kind)) fail(`${here}.kind`, `unknown kind "${kind}"`);
      const visibility = term.visibility ?? "public";
      if (visibility !== "public" && visibility !== "private") fail(`${here}.visibility`, "expected public or private");
      if (visibility === "private" && !KINDS[kind]?.assume) fail(`${here}.visibility`, `a ${kind} term cannot be private`);
      if (kind === "offer") {
        if (typeof term.id !== "string" || !term.id) fail(`${here}.id`, "expected a string");
        if (offerIds.has(term.id)) fail(`${here}.id`, `offer "${term.id}" is used twice`);
        offerIds.add(term.id);
        if (!isUsd(term.usd)) fail(`${here}.usd`, "expected a price of 0 or more");
        if (!Array.isArray(term.windows)) fail(`${here}.windows`, "expected a list");
        term.windows.forEach((w, i) => { if (!isWindow(w)) fail(`${here}.windows[${i}]`, `"${w}" is not YYYY-MM-DDTHH:MM`); });
        const cred = term.credential;
        if (cred != null && cred.expires != null && !isDate(cred.expires)) fail(`${here}.credential.expires`, "expected a date YYYY-MM-DD or null");
      }
      if (kind === "maxPrice" && !isUsd(term.usd)) fail(`${here}.usd`, "expected a price of 0 or more");
      if (kind === "deadline" && !isDate(term.date)) fail(`${here}.date`, "expected a date YYYY-MM-DD");
      if (kind === "credential" && !(Array.isArray(term.statuses) && typeof term.label === "string")) {
        fail(here, "expected a label and a list of statuses");
      }
      if (kind === "access") {
        if (!term.answers || typeof term.answers !== "object") fail(`${here}.answers`, "expected an object");
        for (const [w, a] of Object.entries(term.answers)) {
          if (!isWindow(w)) fail(`${here}.answers`, `"${w}" is not YYYY-MM-DDTHH:MM`);
          if (a !== "yes" && a !== "no") fail(`${here}.answers["${w}"]`, `expected "yes" or "no"`);
        }
      }
    });
  });
  return { asOf: deal.asOf, parties: deal.parties };
}

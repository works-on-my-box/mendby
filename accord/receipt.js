// Receipts: what was agreed and from what, as canonical JSON with a SHA-256 hash, and a check
// that recomputes both the hash and the choice.
//
// A receipt holds the request day, the subject and its sources, every party's public terms,
// and the decision. Private terms appear only as { kind, visibility: "private" } with no
// value. To check a receipt, the solver runs again on the receipt's own data; a private price
// limit is taken as the chosen price, the lowest limit that allows it. The same choice at that
// limit shows that it finishes the work earliest among the offers at or under its price. Whether a
// dearer offer on the receipt was within the real limit, the check cannot know.

import { canonicalJson, sha256Hex } from "./canonical.js";
import { KINDS, SOLVER_VERSION, solve } from "./solver.js";

export const RECEIPT_FORMAT = "accord-receipt/1";

export async function issueReceipt(deal) {
  if (!solve(deal).agreed) throw new Error("No agreement: there is nothing to put on a receipt.");
  // The decision lists the deadlines as the parties and their terms stand in the deal. The solver
  // gets them in the receipt's order, as a check does: then the check comes to the same list.
  const parties = inOrder(deal.parties);
  const { solver, decision } = solve({ asOf: deal.asOf, parties });
  const receipt = {
    format: RECEIPT_FORMAT,
    solver,
    asOf: deal.asOf,
    subject: deal.subject ?? {},
    sources: deal.sources ?? [],
    parties: parties.map((party) => ({ ...party, terms: party.terms.map(onReceipt) })),
    decision,
  };
  const text = canonicalJson(receipt);
  return { receipt: JSON.parse(text), text, sha256: await sha256Hex(text) };
}

// A term as the receipt has it: a private one without its value, an offer's slots in time order.
function onReceipt(term) {
  if (term.visibility === "private") return { kind: term.kind, visibility: "private" };
  if (term.kind === "offer") return { ...term, windows: [...new Set(term.windows)].sort() };
  return term;
}

// Same deal in any order gives the same receipt: parties by id, terms by their canonical text on
// the receipt.
function inOrder(parties) {
  return parties
    .map((party) => ({
      ...party,
      terms: party.terms
        .map((term) => [canonicalJson(onReceipt(term)), term])
        .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
        .map(([, term]) => term),
    }))
    .sort((a, b) => (a.id < b.id ? -1 : 1));
}

// receipt: the receipt object (or its JSON text); expectedSha256: the hash shown at booking.
export async function verifyReceipt(receipt, expectedSha256) {
  if (typeof receipt === "string") receipt = JSON.parse(receipt);
  const sha256 = await sha256Hex(canonicalJson(receipt));
  const out = {
    sha256,
    hashMatches: sha256 === expectedSha256,
    sameSolver: receipt.solver === SOLVER_VERSION,
    choiceFollows: false,
    assumed: [],
    recomputed: null,
  };
  if (receipt.format !== RECEIPT_FORMAT) return { ...out, reason: `Unknown receipt format "${receipt.format}".` };
  if (!out.sameSolver) return { ...out, reason: `Made by ${receipt.solver}; this check runs ${SOLVER_VERSION}.` };

  let rerun;
  try {
    const parties = receipt.parties.map((party) => ({
      ...party,
      terms: party.terms.map((term) => {
        if (term.visibility !== "private") return term;
        const assumed = KINDS[term.kind]?.assume?.(term, receipt.decision);
        if (assumed) out.assumed.push({ party: party.id, ...assumed });
        return assumed ?? term;
      }),
    }));
    rerun = solve({ asOf: receipt.asOf, parties });
  } catch (error) {
    return { ...out, reason: error.message };
  }
  if (!rerun.agreed) return { ...out, reason: "On the receipt's own data the solver finds no agreement." };
  out.recomputed = rerun.decision;
  out.choiceFollows = canonicalJson(rerun.decision) === canonicalJson(receipt.decision);
  if (!out.choiceFollows) out.reason = "On the receipt's own data the solver picks a different visit.";
  return out;
}

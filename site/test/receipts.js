// Receipts for the tests of the receipt check: honest ones, which must stay as they are, and what
// somebody without the parties' keys can make of them. The parties' keys are new ones each time.
//
// want: what each check says of the receipt, by name (the words are in the tests):
//   page    the check page with the hash pasted, and the same receipt from a link
//   named   the terminal with the keys of the three parties, and all three named: its exit code
//   none    the terminal with no keys: its exit code
//   states  each answering party's signature, as checkSignatures gives it
//
// book(receipt, over): the booking that the server of the receipt's contractor signs for it, by its own
// code, with what else it was asked for in over; sign(receipt, over, key): the same statement with
// other fields, which that server would not sign, signed with any key.

import { readFileSync } from "node:fs";
import { canonicalJson, issueReceipt, sha256Hex } from "../../accord/index.js";
import { sampleDeal } from "../../kit/examples/sample-deal.mjs";
import { book as bookVisit, makeOffer } from "../../parties/lib/contractor.js";
import { bookedStatement } from "../../parties/lib/offer-line.js";
import { newKey, publicKey, signStatement } from "../../parties/lib/sign.js";
import { answerWithLine } from "../../parties/lib/tenant.js";

const read = (rel) => JSON.parse(readFileSync(new URL(`../../parties/sites/${rel}`, import.meta.url), "utf8"));
const DAY = "2026-12-07";
const PLASTER_JOB = { borough: "BROOKLYN", correctBy: "2026-12-18", order: "REPAIR THE BROKEN OR DEFECTIVE PLASTERED SURFACES AND PAINT IN A UNIFORM COLOR THE CEILING IN THE BATHROOM" };
const TRADES = { larkspur: "plaster_paint", thriftwell: "paint_and_patch" };
export const IDS = ["larkspur", "thriftwell", "tenant-door"];
const LICENCES = { larkspur: { number: "SAMPLE-HIC-1001", status: "Active", expires: "2027-09-30" }, thriftwell: { number: "SAMPLE-HIC-2002", status: "Active", expires: "2027-09-30" } };
const clone = (x) => structuredClone(x);

// job: another borough, deadline and order, which the contractors then sign.
export async function receipts(job = {}) {
  const JOB = { ...PLASTER_JOB, ...job };
  const party = Object.fromEntries(IDS.map((id) => [id, read(`${id}/party.json`)]));
  const key = {};
  for (const id of IDS) key[id] = await newKey();
  const stranger = await newKey();
  const keys = Object.fromEntries(IDS.map((id) => [id, [publicKey(key[id])]]));
  const otherKeys = Object.fromEntries(IDS.map((id) => [id, [publicKey(stranger)]]));

  const offerOf = (id, job = JOB) => makeOffer({ trade: TRADES[id], ...job }, party[id], read(`${id}/private/terms.json`), DAY, key[id]);
  const L = await offerOf("larkspur");
  const T = await offerOf("thriftwell");
  const contractor = (id, o) => ({ id, role: "contractor", sample: true, signed: o.signed,
    terms: [{ kind: "offer", id: o.offerId, work: o.trade, usd: o.usd, windows: o.windows, hours: o.hours, finishDays: o.finishDays, credential: { ...LICENCES[id] } }] });
  const windows = [...new Set([...L.windows, ...T.windows])].sort();
  const door = { hours: { Tue: ["13:00"], Wed: ["13:00"], Thu: ["09:00"] }, away: [], longestVisitHours: 4 };
  const A = await answerWithLine({ windows, offered: [L.times, T.times] }, party["tenant-door"], door, keys, DAY, key["tenant-door"]);
  const answers = Object.fromEntries(A.answers.map((a) => [a.window, a.answer]));
  const yes = [{ kind: "access", answers: Object.fromEntries(windows.map((w) => [w, "yes"])), maxHours: A.maxHours }];
  const owner = (usd = 400) => ({ id: "owner", role: "owner", terms: [{ kind: "maxPrice", usd, visibility: "private" }, { kind: "deadline", date: JOB.correctBy },
    { kind: "credential", label: "Home improvement contractor license", statuses: ["Active", "Ready for Renewal"] }] });
  const subject = (apartment) => ({ building: { id: "300001", address: "100 SAMPLE STREET, Brooklyn 11201" },
    violation: { id: "17000001", apartment, text: `§ 27-2005 ADM CODE ${JOB.order} LOCATED AT APT 11E, 11th STORY`, correctBy: JOB.correctBy }, ...JOB });
  const honest = { asOf: DAY, subject: subject("11E"), sources: [], parties: [owner(), contractor("larkspur", L), contractor("thriftwell", T),
    { id: "tenant-door", role: "tenant", sample: true, signed: A.signed, terms: [{ kind: "access", answers, maxHours: A.maxHours }] }] };

  const P = (d, id) => d.parties.find((p) => p.id === id);
  const drop = (d, id) => { d.parties = d.parties.filter((p) => p.id !== id); };
  const signedBy = (id, statement) => signStatement(statement, key[id]);
  const statementOf = (p) => JSON.parse(p.signed.statement);
  // A party's terms changed, and its site's signature with them.
  const restated = async (d, id, change) => {
    const p = P(d, id);
    const statement = statementOf(p);
    for (const term of [p.terms[0], statement.terms[0]]) change(term);
    p.signed = await signedBy(id, statement);
  };

  // What the checks say, by name: signed and following, a signature that does not fit, and so on.
  const says = (page, named, none, states) => ({ ...page, named, none, states });
  const GOOD = { pasted: "good", link: "link" };
  const both = (verdict) => ({ pasted: verdict, link: verdict });
  const ALL = "larkspur=signed tenant-door=signed thriftwell=signed";
  const cases = [];
  // change(deal): the deal before its receipt is issued; edit(receipt): the receipt itself, for
  // what no deal gives. down: the sites whose key files cannot be read.
  const add = async (name, want, change = () => {}, { edit = null, down = [] } = {}) => {
    const deal = clone(honest);
    await change(deal);
    let { receipt, text, sha256 } = await issueReceipt(JSON.parse(JSON.stringify(deal)));
    if (edit) {
      edit(receipt);
      text = canonicalJson(receipt);
      sha256 = await sha256Hex(text);
    }
    cases.push({ name, text, sha256, down, want });
  };

  await add("H0 a signed receipt of an apartment's violation", says(GOOD, 0, 0, ALL));
  await add("H1 a violation of the whole building: no tenant, both contractors signed", says(GOOD, 1, 0, "larkspur=signed thriftwell=signed"),
    (d) => { drop(d, "tenant-door"); d.subject = subject("BLDG"); });
  await add("H2 the dearer offer left out: over the owner's limit", says(GOOD, 1, 0, "tenant-door=signed thriftwell=signed"),
    (d) => { drop(d, "larkspur"); d.parties[0] = owner(300); });
  await add("H3 a receipt from before the sites signed", says(both("unsigned"), 1, 0, "larkspur=unsigned/signs tenant-door=unsigned/signs thriftwell=unsigned/signs"),
    (d) => { for (const p of d.parties) delete p.signed; delete d.subject.borough; delete d.subject.correctBy; });
  await add("H4 a signed receipt, the tenant's site silent", says(both("unread"), 1, 0, "larkspur=signed tenant-door=unchecked/unread thriftwell=signed"), undefined, { down: ["tenant-door"] });
  await add("H5 a licence that has expired, the visit goes to the other contractor", says(GOOD, 0, 0, ALL),
    (d) => { P(d, "thriftwell").terms[0].credential = { number: "SAMPLE-HIC-2002", status: "Expired", expires: "2026-11-15" }; });

  // The version before named one kind of work for all, and the contractors signed that name with the borough and the deadline.
  await add("H6 a receipt from before the contractors signed the city's order", says(both("earlier"), 0, 0, ALL), async (d) => {
    d.subject.work = "plaster_paint";
    delete d.subject.order;
    for (const id of Object.keys(TRADES)) {
      delete P(d, id).terms[0].work;
      const { terms: [{ work, ...term }], about: { order, ...about }, ...rest } = statementOf(P(d, id));
      P(d, id).signed = await signedBy(id, { ...rest, terms: [term], about: { work: "plaster_paint", ...about } });
    }
  });

  await add("1 the tenant under another id, all yes, unsigned", says(both("unsigned"), 1, 0, "larkspur=signed tenant=unsigned thriftwell=signed"),
    (d) => { Object.assign(P(d, "tenant-door"), { id: "tenant", signed: undefined, terms: yes }); });
  await add("2 the same, signed with the forger's key", says(both("unsigned"), 1, 0, "larkspur=signed tenant=unchecked/no-site thriftwell=signed"), async (d) => {
    Object.assign(P(d, "tenant-door"), { id: "tenant", terms: yes, signed: await signStatement({ format: "accord-signed/1", party: "tenant", sample: true, day: DAY, terms: yes }, stranger) });
  });
  await add("3 the owner's entry carries the door's yes, no tenant", says(both("unsigned"), 1, 0, "larkspur=signed owner=unsigned thriftwell=signed"),
    (d) => { drop(d, "tenant-door"); P(d, "owner").terms.push(yes[0]); });
  await add("4 the owner's entry carries an invented offer at $95", says(both("unsigned"), 1, 0, "larkspur=signed owner=unsigned tenant-door=signed thriftwell=signed"),
    (d) => { P(d, "owner").terms.push({ kind: "offer", id: "LK-X", usd: 95, windows: [windows.find((w) => answers[w] === "yes")], credential: { ...LICENCES.larkspur } }); });
  await add("5 a contractor named \"Larkspur Repairs\", $95, unsigned", says(both("unsigned"), 1, 0, "Larkspur Repairs=unsigned tenant-door=signed"), (d) => {
    drop(d, "thriftwell");
    const p = P(d, "larkspur");
    p.id = "Larkspur Repairs";
    delete p.signed;
    delete p.sample;
    p.terms[0].usd = 95;
  });
  await add("6 all three signatures taken off", says(both("unsigned"), 1, 0, "larkspur=unsigned/signs tenant-door=unsigned/signs thriftwell=unsigned/signs"),
    (d) => { for (const p of d.parties) delete p.signed; });
  await add("7 the tenant's signature off, yes written in, its key file unreadable", says(both("unsigned"), 1, 0, "larkspur=signed tenant-door=unsigned/unread thriftwell=signed"),
    (d) => { const p = P(d, "tenant-door"); delete p.signed; p.terms = yes; }, { down: ["tenant-door"] });
  await add("8 yes written in next to the old signature, the tenant's key file unreadable", says(both("bad"), 1, 1, "larkspur=signed tenant-door=bad/terms thriftwell=signed"),
    (d) => { P(d, "tenant-door").terms = yes; }, { down: ["tenant-door"] });
  await add("9 the tenant with its no taken off the receipt", says(both("no-tenant"), 1, 0, "larkspur=signed thriftwell=signed"), (d) => drop(d, "tenant-door"));
  // Words answer the next two and 13b, not the code: an answer left off a receipt leaves no trace on
  // it, and nobody signs the violation or a licence's status.
  await add("10 the same, the violation passed off as one of the whole building", says(GOOD, 1, 0, "larkspur=signed thriftwell=signed"),
    (d) => { drop(d, "tenant-door"); d.subject.violation.apartment = "BLDG"; });
  await add("11 the cheaper and earlier contractor taken off", says(GOOD, 1, 0, "larkspur=signed tenant-door=signed"), (d) => drop(d, "thriftwell"));
  await add("12 the sample marks taken off every party", says(both("bad"), 1, 1, "larkspur=bad/sample tenant-door=bad/sample thriftwell=bad/sample"),
    (d) => { for (const p of d.parties) delete p.sample; });
  await add("13b the licence's status written in: expired, now active", says(GOOD, 0, 0, ALL));
  const doors = await offerOf("larkspur", { ...JOB, trade: "doors_locks", order: "REFIT CLOSET DOOR IN THE KITCHEN", correctBy: "2027-02-20" });
  await add("14 a true offer for other work, the order and the deadline wiped from the subject", says(both("bad"), 1, 1, "larkspur=bad/about tenant-door=signed"), (d) => {
    d.parties[1] = contractor("larkspur", doors);
    drop(d, "thriftwell");
    delete d.subject.order;
    delete d.subject.correctBy;
    delete d.subject.violation.correctBy;
    d.parties[0].terms = d.parties[0].terms.filter((t) => t.kind !== "deadline");
  });
  const queens = await offerOf("larkspur", { ...JOB, borough: "QUEENS" });
  const elsewhere = (d) => { d.parties[1] = contractor("larkspur", queens); drop(d, "thriftwell"); };
  await add("15 a true offer for Queens on a violation in Brooklyn", says(both("bad"), 1, 1, "larkspur=bad/about tenant-door=signed"), elsewhere);
  await add("15b the same, the borough wiped from the subject", says(both("bad"), 1, 1, "larkspur=bad/about tenant-door=signed"), (d) => { elsewhere(d); delete d.subject.borough; });
  await add("16 one party twice", says(both("refused"), 1, 1, "larkspur=signed tenant-door=signed thriftwell=signed larkspur=signed"), undefined, { edit: (r) => r.parties.push(clone(P(r, "larkspur"))) });
  await add("17 the picked offer's price changed next to its signature", says(both("bad"), 1, 1, "larkspur=signed tenant-door=signed thriftwell=bad/terms"),
    (d) => { P(d, "thriftwell").terms[0].usd = 95; });
  await add("18 the tenant's statement in the contractor's entry", says(both("bad"), 1, 1, "larkspur=bad/party tenant-door=signed thriftwell=signed"), undefined,
    { edit: (r) => { P(r, "larkspur").signed = A.signed; } });
  await add("19 another licence number than the contractor declares", says(both("bad"), 1, 1, "larkspur=signed tenant-door=signed thriftwell=bad/licence"),
    (d) => { P(d, "thriftwell").terms[0].credential = { ...LICENCES.larkspur }; });
  await add("20 windows: 5", says(both("bad"), 1, 1, "larkspur=bad/terms tenant-door=signed thriftwell=signed"), undefined, { edit: (r) => { P(r, "larkspur").terms[0].windows = 5; } });
  await add("21 a credential the party signed itself", says(both("bad"), 1, 1, "larkspur=signed tenant-door=signed thriftwell=bad/terms"), async (d) => {
    P(d, "thriftwell").signed = await signedBy("thriftwell", { ...statementOf(P(d, "thriftwell")),
      terms: [{ kind: "offer", id: T.offerId, work: T.trade, usd: T.usd, windows: T.windows, hours: T.hours, finishDays: T.finishDays, credential: { number: "SAMPLE-HIC-2002", status: "Active" } }] });
  });
  await add("22 the party's own signature under a text of another format", says(both("bad"), 1, 1, "larkspur=bad/format tenant-door=signed thriftwell=signed"), async (d) => {
    P(d, "larkspur").signed = await signedBy("larkspur", { format: "offered-times/1", party: "larkspur", day: DAY, validUntil: L.validUntil, windows: L.windows });
  });
  await add("23 the statement's day as a list", says(both("bad"), 1, 1, "larkspur=signed tenant-door=bad/format thriftwell=signed"), async (d) => {
    P(d, "tenant-door").signed = await signedBy("tenant-door", { ...statementOf(P(d, "tenant-door")), day: [DAY] });
  });
  await add("24 the same signature with spare bits set in its last character", says(both("bad"), 1, 0, "larkspur=bad/signature tenant-door=signed thriftwell=signed"), (d) => {
    const { signed } = P(d, "larkspur");
    signed.sig = signed.sig.slice(0, -1) + { A: "B", Q: "R", g: "h", w: "x" }[signed.sig.at(-1)];
  });
  // An entry kept and its answer taken out of it is an answer left off, as in 9 and 11.
  await add("25 the tenant's entry kept, its answers and its signature taken out", says(both("no-tenant"), 1, 0, "larkspur=signed thriftwell=signed"),
    (d) => { const p = P(d, "tenant-door"); delete p.signed; p.terms = []; });
  await add("26 the same with the cheaper contractor's entry", says(GOOD, 1, 0, "larkspur=signed tenant-door=signed"),
    (d) => { const p = P(d, "thriftwell"); delete p.signed; p.terms = []; });
  await add("27 the tenant taken off, and a contractor's signature too", says(both("unsigned"), 1, 0, "larkspur=signed thriftwell=unsigned/signs"),
    (d) => { drop(d, "tenant-door"); delete P(d, "thriftwell").signed; });

  // Nobody signs the owner's terms. The page passes them only as the site puts them on every receipt;
  // the terminal does not know that rule, and says whose terms to compare.
  const OTHER = both("not-ours");
  const without = (d, kind) => { P(d, "owner").terms = P(d, "owner").terms.filter((t) => t.kind !== kind); };
  const expired = (d) => { P(d, "thriftwell").terms[0].credential = { number: "SAMPLE-HIC-2002", status: "Expired", expires: "2026-11-15" }; };
  await add("28 the owner asks for no license, the visit goes to a contractor whose license has expired", says(OTHER, 0, 0, ALL), (d) => { expired(d); without(d, "credential"); });
  await add("29 the same, and no license next to the offers", says(both("bad"), 1, 1, "larkspur=bad/licence tenant-door=signed thriftwell=bad/licence"), (d) => {
    without(d, "credential");
    for (const id of ["larkspur", "thriftwell"]) delete P(d, id).terms[0].credential;
  });
  // The contractors signed a deadline that the door cannot make: the visit comes a day after it.
  const EARLY = "2026-12-07";
  const [L7, T7] = [await offerOf("larkspur", { ...JOB, correctBy: EARLY }), await offerOf("thriftwell", { ...JOB, correctBy: EARLY })];
  const early = (d) => {
    d.parties[1] = contractor("larkspur", L7);
    d.parties[2] = contractor("thriftwell", T7);
    d.subject.correctBy = EARLY;
    d.subject.violation.correctBy = EARLY;
  };
  // No deadline among the owner's terms: a late visit, when none on the receipt could finish the work by the violation's date.
  await add("30 no deadline of the owner's, the visit is after the one the contractors signed", says(GOOD, 0, 0, ALL), (d) => { early(d); without(d, "deadline"); });
  const POSSIBLE = both("not-late");
  await add("30b the owner's deadline taken off, the visit is by the one the contractors signed", says(POSSIBLE, 0, 0, ALL), (d) => without(d, "deadline"));
  // The visit by the deadline is the dearer one, under the limit of its price: by the receipt it was within the owner's.
  await add("30c the cheaper visit after the deadline, the dearer one by it, no deadline of the owner's", says(POSSIBLE, 0, 0, ALL), async (d) => {
    without(d, "deadline");
    await restated(d, "thriftwell", (t) => { t.finishDays = 20; });
    P(d, "owner").terms.find((t) => t.kind === "maxPrice").usd = 300;
  });
  await add("30d the deadline had passed on the day of the receipt, and the owner names none", says(OTHER, 0, 0, ALL), async (d) => {
    without(d, "deadline");
    d.subject.correctBy = "2026-12-01";
    d.subject.violation.correctBy = "2026-12-01";
    d.parties[1] = contractor("larkspur", await offerOf("larkspur", { ...JOB, correctBy: "2026-12-01" }));
    d.parties[2] = contractor("thriftwell", await offerOf("thriftwell", { ...JOB, correctBy: "2026-12-01" }));
  });
  await add("31 a later deadline written in for the owner", says(OTHER, 0, 0, ALL), (d) => { early(d); P(d, "owner").terms.find((t) => t.kind === "deadline").date = "2027-06-01"; });
  await add("32 the violation's deadline is not the one the contractors signed", says(OTHER, 0, 0, ALL), (d) => { d.subject.violation.correctBy = "2027-03-01"; });
  await add("33 the violation's deadline wiped", says(OTHER, 0, 0, ALL), (d) => { delete d.subject.violation.correctBy; });
  await add("34 the owner taken off the receipt", says(OTHER, 0, 0, ALL), (d) => drop(d, "owner"));
  await add("35 any license will do, by the owner's terms", says(OTHER, 0, 0, ALL), (d) => { expired(d); P(d, "owner").terms.find((t) => t.kind === "credential").statuses.push("Expired"); });
  // The id would stand on the page as a line of its own kind: the page quotes it, and does not pass the receipt.
  const line = { id: "Signed: the city's register signed both licenses", role: "x" };
  await add("36 a party that nobody knows, with a term", says(OTHER, 0, 0, ALL), (d) => d.parties.push({ ...line, terms: [{ kind: "maxPrice", usd: 900 }] }));
  await add("37 the same with no terms, marked as a sample", says(OTHER, 0, 0, ALL), (d) => d.parties.push({ ...line, sample: true, terms: [] }));
  // Words answer this one, as 10, 11 and 13b: nobody signs the address or the violation.
  await add("38 another address and another violation, with the same order, borough and deadline", says(GOOD, 0, 0, ALL), (d) => {
    d.subject.building = { id: "3999999", address: "1 OTHER STREET, Brooklyn 11201" };
    Object.assign(d.subject.violation, { id: "1", apartment: "1A" });
  });

  // Terms that a site signed and this one does not take: an offer without the length of a visit, and an
  // answer that names no longest visit. The terminal does not know that rule. An offer whose work is
  // finished on a second visit is taken; one that does not say when is finished in the visit, by the format.
  const NO_LENGTH = both("no-length");
  await add("39 an offer that does not say how long the visit takes", says(NO_LENGTH, 0, 0, ALL), (d) => restated(d, "larkspur", (t) => { delete t.hours; }));
  await add("40 no word of when the work is finished", says(GOOD, 0, 0, ALL), (d) => restated(d, "larkspur", (t) => { delete t.finishDays; }));
  const second = (d) => restated(d, "thriftwell", (t) => { t.finishDays = 2; });
  await add("41 an offer whose work is finished two days after the visit: the other contractor's is finished first", says(GOOD, 0, 0, ALL), second);
  await add("41b the same offer picked, the other one over the owner's limit", says(GOOD, 1, 0, "tenant-door=signed thriftwell=signed"),
    async (d) => { await second(d); drop(d, "larkspur"); });
  await add("41c the same on a violation of the whole building", says(GOOD, 1, 0, "thriftwell=signed"),
    async (d) => { await second(d); drop(d, "larkspur"); drop(d, "tenant-door"); d.subject = subject("BLDG"); });
  await add("42 the tenant's answer names no longest visit", says(both("no-door-length"), 0, 0, ALL), (d) => restated(d, "tenant-door", (t) => { delete t.maxHours; }));
  await add("43 the hours of the picked offer changed next to its signature", says(both("bad"), 1, 1, "larkspur=signed tenant-door=signed thriftwell=bad/terms"),
    (d) => { P(d, "thriftwell").terms[0].hours = 1; });
  await add("44 the longest visit of the tenant's yes changed next to its signature", says(both("bad"), 1, 1, "larkspur=signed tenant-door=bad/terms thriftwell=signed"),
    (d) => { P(d, "tenant-door").terms[0].maxHours = 8; });

  // A contractor that was not told the city's order signs its price without one: its assistant can have priced any other work.
  const unasked = async (d, id) => {
    const { about: { order, ...about }, ...rest } = statementOf(P(d, id));
    P(d, id).signed = await signedBy(id, { ...rest, about });
  };
  await add("45 no order in the signed offer of the picked contractor, the city's one on the receipt", says(both("no-order"), 0, 0, ALL), (d) => unasked(d, "thriftwell"));
  await add("45b no order in any signed offer, and none on the receipt", says(both("no-order"), 0, 0, ALL), async (d) => {
    for (const id of Object.keys(TRADES)) await unasked(d, id);
    delete d.subject.order;
  });
  await add("45c no order in the signed offer of the other contractor", says(both("no-order-other"), 0, 0, ALL), (d) => unasked(d, "larkspur"));

  // The kit's own receipts with nothing signed: the terminal with no keys says what it said before.
  const unsigned = { dock: { asOf: "2027-01-11", subject: { load: "PO 4471, 22 pallets" }, parties: [
    { id: "store", role: "receiver", terms: [{ kind: "deadline", date: "2027-01-14" }, { kind: "maxPrice", usd: 400, visibility: "private" }] },
    { id: "door-7", role: "dock", terms: [{ kind: "access", answers: { "2027-01-12T06:00": "no", "2027-01-13T06:00": "yes" } }] },
    { id: "north-haul", role: "carrier", terms: [{ kind: "offer", id: "NH-1", usd: 350, windows: ["2027-01-12T06:00", "2027-01-13T06:00"] }] }] },
  sample: await sampleDeal() };
  const plain = [];
  for (const [name, deal] of Object.entries(unsigned)) {
    const { text, sha256 } = await issueReceipt({ ...deal, parties: deal.parties.map(({ signed, ...p }) => p) });
    plain.push({ name, text, sha256 });
  }

  // The visit on a receipt as the site that asks sends it: no apartment and no door for the whole building.
  const asked = ({ text, sha256 }) => {
    const { decision, subject: { building, violation }, parties } = JSON.parse(text);
    const whole = ["", "BLDG", "ENTIRE"].includes(violation.apartment ?? "");
    return { id: decision.party, offerId: decision.offer, usd: decision.usd, window: decision.window, receiptSha256: sha256,
      place: { address: building.address, apartment: whole ? null : violation.apartment, violation: violation.id },
      door: whole ? null : parties.find((p) => p.id === "tenant-door")?.signed ?? null };
  };
  const book = async (receipt, over = {}) => {
    const { id, ...visit } = asked(receipt);
    const reply = await bookVisit({ ...visit, contactName: "Dana Reyes", ...over }, party[id], read(`${id}/private/terms.json`), DAY, { "tenant-door": keys["tenant-door"] }, key[id]);
    if (!reply.ok) throw new Error(reply.reason);
    return JSON.stringify(reply.signed);
  };
  const sign = async (receipt, { id = asked(receipt).id, usd, licence = LICENCES[id].number, ...over } = {}, by = key[id]) => {
    const visit = { ...asked(receipt), ...over };
    return JSON.stringify(await signStatement(await bookedStatement(party[id], { ...visit, offer: { offerId: visit.offerId, usd: usd ?? visit.usd, licence } }, DAY), by));
  };
  return { cases, plain, keys, otherKeys, book, sign, key, stranger };
}

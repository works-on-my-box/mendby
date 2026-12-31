# Accord kit

Accord lets a few sites agree on one thing, such as a time slot at a price, when each site keeps its own terms on its own server. Every party answers with the terms it is willing to show. Plain code picks the slot that every party accepts and that finishes the work earliest, with no model and no network. The result is a receipt: canonical JSON with a SHA-256 hash, which anyone can check later by recomputing the hash and running the solver again on the receipt's own data.

The repair site in this repository (`site/`) uses it to agree a repair visit between a building owner, the contractors' sites and the tenant's page. This kit is the part another developer can reuse: make your own site a party, and check a receipt somebody else made.

Every path in this README is from the root of the repository, and every command runs there.

## What is in the kit

- `accord/`: the solver, the receipts and the check of signed terms, plain ES modules with no dependencies, the same in Node and in browsers (`import { solve, issueReceipt, verifyReceipt, checkSignatures } from "./accord/index.js"`).
- `kit/party.schema.json`: the party format, a JSON Schema (2020-12).
- `kit/accord-party.schema.json`: the open file a party publishes at `/.well-known/accord-party.json`.
- `kit/party-template/`: a party in three files, started with one command.
- `kit/agree.mjs`: the coordinator's command. It puts the parties' answers into a deal, checks them against the format, runs the solver and writes the receipt.
- `kit/check.mjs`: checks a receipt in the terminal.
- `kit/verify/` and `kit/build.mjs`: the receipt check page, the same check in a browser.
- `kit/examples/`: a deal for your party (`your-deal.json`), the sample receipt (`sample-receipt.json`, its hash in `sample-receipt.sha256` and the example keys that signed it in `sample-keys.json`, all worked out by `sample-deal.mjs`), and another trade in twenty lines (`dock-window.mjs`).
- `kit/schema.js`: a small checker for these schemas, no dependencies. Any JSON Schema 2020-12 validator gives the same verdicts.

## Fifteen minutes: your site as a party

You need Node 20.17 or later, `curl`, and a clone of this repository. There is nothing to install. The files you make on the way (`my-terms.json`, `my-receipt.json`, `my-deal.json`) land in the root of the clone and are yours.

### 1. Start a party

```shell
node kit/party-template/party.mjs --port 18201
```

It prints `Sample Glazier on http://127.0.0.1:18201/ ...` and keeps running. In a second terminal, read the file every party publishes about itself:

```shell
curl -s http://127.0.0.1:18201/.well-known/accord-party.json
```

The template is three files:

| File | What it is | Who sees it |
|---|---|---|
| `kit/party-template/accord-party.json` | The profile: format, id, role, name, where to ask for terms. Served at `/.well-known/accord-party.json`. | Everyone, from any site (`Access-Control-Allow-Origin: *`) |
| `kit/party-template/private-terms.json` | The price and the working calendar. Read once when the party starts. | Only the party's own server |
| `kit/party-template/party.mjs` | The server, under ninety lines with no dependencies. `handle(request)` is a plain Fetch API handler, which also runs on Cloudflare Workers and Deno (below). | Only the party's own server |

The fields of `private-terms.json`:

- `usd`: the price of the offer.
- `slots`: the working hours by weekday, `Mon` to `Sun`, each slot a start time `HH:MM`. A weekday that is not listed has no slots.
- `closed`: days with no slots, `YYYY-MM-DD`.
- `leadDays`: the first day the party offers, counted from the day of the request: `1` is the next day.
- `horizonDays`: the last day the party offers, counted the same way.
- `show`: how many slots one offer names, the earliest free ones.
- `note`: a comment for whoever edits the file. The server does not read it.

On Cloudflare Workers or Deno, put a file of two lines next to `party.mjs`, say `worker.mjs`, and run that one, with `wrangler dev worker.mjs` or `deno serve worker.mjs`:

```js
import { handle } from "./party.mjs";
export default { fetch: handle };
```

Keep the two lines in a file of their own: added to `party.mjs` itself they do not work on Deno, which then also starts the server that the file starts in Node.

### 2. Answer a request

Ask the party for its terms on a given day. Without `asOf`, the party takes today's date in UTC.

```shell
curl -s -X POST http://127.0.0.1:18201/api/terms -H 'Content-Type: application/json' -d '{"asOf":"2027-01-11"}' > my-terms.json
cat my-terms.json
```

The answer is one party in the Accord format: an offer at $180 for the three next free slots, `2027-01-12T09:00`, `2027-01-13T14:00` and `2027-01-14T09:00`. One answer names only those three slots. The template takes the day from the caller, so that this guide gives the same answer on any day; a caller that asks for many days can collect the calendar that way, and a real party would count from its own clock. Asking again gives the same offer with the same id.

Now let a coordinator put your answer into a deal with two other parties. One is a requester with a deadline of 2027-01-15 and a private limit of $200. The other is a tenant, `unit-4`, who answered yes or no for each of the template's three slots:

```shell
node kit/agree.mjs kit/examples/your-deal.json my-terms.json --out my-receipt.json
```

```text
Agreed: sample-glazier, offer sample-glazier-2027-01-11, 2027-01-13T14:00, $180.
  2 days before requester's date 2027-01-15.
Receipt SHA-256: 962938af7ad989fd3d3cd88f548e3c4d9102805e7ac36066d0c083c59bd59a45
Receipt written to my-receipt.json
```

The tenant said no to Tuesday 09:00, so the visit is Wednesday 14:00. The requester's $200 limit is private and is not on the receipt. With no agreement, `agree.mjs` exits with code 2 and writes no receipt.

`agree.mjs` refuses an answer whose `id` is already in the deal: an answer cannot take another party's place. Before you put an answer into a deal, check that its `id` is the one in the profile of the site that gave it.

To make the party yours, edit the two JSON files of the template and restart the party:

- In `accord-party.json`, `id` is the id your answers carry, `role` is a label of your choosing, and `name` is the name people see. Remove `"sample": true` when the party stands for a real business: while it is there, the party's answers and its receipts carry it too.
- In `private-terms.json`, set your price and your hours (the fields above).

Try the price first. Set `"usd": 230`, restart, ask again and agree again. The coordinator answers `No agreement.` and `Raise the limit by $30.` When no slot works, the solver names the smallest change for each term on its own.

Then your hours. The tenant in `your-deal.json` answered for the template's three slots, and answers count for exact slots only. If your hours give other slots, `agree.mjs` says `No agreement.` and `unit-4 said yes to none of the 3 offered slots.` Copy the deal, put your own slots from `my-terms.json` into the tenant's `answers` in the copy, each `"yes"` or `"no"`, and agree on the copy:

```shell
cp kit/examples/your-deal.json my-deal.json
node kit/agree.mjs my-deal.json my-terms.json --out my-receipt.json
```

The requester still wants a slot by 2027-01-15 at no more than $200.

### 3. Check a receipt

In the terminal, give the receipt and the hash `agree.mjs` printed. With the template's own terms it is this one:

```shell
node kit/check.mjs my-receipt.json 962938af7ad989fd3d3cd88f548e3c4d9102805e7ac36066d0c083c59bd59a45
```

```text
The receipt checks out.
  SHA-256 of this receipt: 962938af7ad989fd3d3cd88f548e3c4d9102805e7ac36066d0c083c59bd59a45
  Same as the hash you have: yes
  Sample parties (demonstrations, not real businesses or households): sample-glazier.
  Solver: accord-solver/1.1.0, the one this check runs.
  requester's maxPrice is private and not on the receipt; checked with the lowest value that allows the choice, $180.
  The choice follows from the receipt's own data: yes
  No signed terms on this receipt: it does not show who gave them.
  On the receipt: sample-glazier, offer sample-glazier-2027-01-11, 2027-01-13T14:00, $180.
```

It exits with 0 when the receipt checks out and 1 when it does not; a receipt of a repair visit whose signed offers name no order of the city's does not (see "Signed terms" below). The check shows that the receipt was not changed and that its choice follows from the terms on it. It shows who gave those terms only when the parties signed them (see "Signed terms" below). The template's answer is not signed, and the check says so. The hash is of the receipt's canonical JSON: keys sorted, no whitespace, no newline at the end. `agree.mjs` writes exactly that text, so `sha256sum my-receipt.json` prints the same hash. A copy that was pretty-printed, or saved with a newline at the end, is still the same receipt, but its bytes differ, and so does `sha256sum` of the file. `kit/check.mjs` and the check page always hash the canonical form, whatever the layout of the file.

The same check runs in a browser. Build the check page and serve it. The second command keeps running:

```shell
node kit/build.mjs --out dist/kit
node parties/serve.mjs dist/kit --port 18200
```

Open `http://127.0.0.1:18200/`. Choose `my-receipt.json` as the receipt file, paste the hash `agree.mjs` printed, and press **Check**: "The receipt checks out." The page recomputes the hash in your browser and runs the solver again. Nothing is sent anywhere.

Then check a receipt somebody else made. **Load the sample receipt** loads `kit/examples/sample-receipt.json` with its hash, `685b32c5a0675675a9752e8c50fca91e15af47271d5a500b95c2c3660e9d6bff`. It is a repair visit agreed by the sample sites in `parties/` on 2026-12-07. Sample Thriftwell was cheaper and earlier, but its sample license had expired. The tenant said no to Tuesday, so the visit went to Sample Larkspur on Wednesday 09:00 at $310. The owner's limit is private, so the page checks the choice with the lowest limit that allows it, $310. That shows the visit is the earliest among the offers at or under its price. Whether a dearer offer on the receipt was within the real limit, the check cannot know. The sample's parties signed their answers, and the page checks the signatures with the example keys next to it, `kit/examples/sample-keys.json`. Change `310` to `290` in the `decision` part of the text and press **Check** again: the hash no longer matches.

In the terminal the same sample checks out too. The file is pretty-printed for reading, so `sha256sum` of it is not the receipt's hash, while `kit/check.mjs` gives it. Without keys the terminal does not check the signatures, and says so; "Signed terms" below gives it the keys:

```shell
node kit/check.mjs kit/examples/sample-receipt.json $(cat kit/examples/sample-receipt.sha256)
```

`node kit/examples/sample-deal.mjs` works the sample receipt out again from the sample sites' own code and the example terms and keys in `parties/sites/`, and prints its hash, the same one, and the receipt. With `--write` it also writes the three sample files. The sample sites that are online run on other private terms and sign with other keys, so their offers differ from this receipt.

## The party format

A party is `{ id, role, terms }`, with `"sample": true` when it is a demonstration and not a real business or household. The role is a label, and the solver reads neither. The mark stays on the receipt, inside what is hashed, and the check names the sample parties. Terms are a list, each with a `kind`:

| kind | Fields | Meaning |
|---|---|---|
| `offer` | `id`, `usd`, `windows`, optional `work`, `hours`, `finishDays` and `credential` | A provider's price and the slots it can do. `work` is what the price is for, by the provider's own name for it; the solver does not read it. A slot is `YYYY-MM-DDTHH:MM`, local time where the work happens. `hours` is how long one slot takes, a whole number from 1. `finishDays` says that the work is finished this many days after the day of the slot, a whole number; `0`, or no such field, means in the slot itself. |
| `maxPrice` | `usd` | The price must not exceed this. **The only kind that may be `"visibility": "private"`.** |
| `deadline` | `date` | The work must be finished on or before this date. If the date has already passed on the deal's `asOf`, there is no cut-off: the earliest finish wins, and the decision says how many days overdue. |
| `credential` | `label`, `statuses` | The offer's credential must have one of these statuses, and must not expire before the day the work is finished. |
| `access` | `answers`, optional `maxHours` | Only slots answered `"yes"` work: someone has to open the door. Answers are for exact slots only. With `maxHours`, a whole number from 1, the yeses are for slots of up to that many hours: an offer with more `hours`, or with no `hours`, has no yes. An offer with `finishDays` needs a yes to its slot alone: the solver does not look for an answer for the day the work is finished, and a no to a slot of that day changes nothing. |

An offer's `credential` is `{ number, status, expires }` as found in a register by whoever builds the deal, not as the provider states it. `status: null` means the register has no such number. `expires: null` means the register keeps no expiry date, so only the status counts.

The solver forms every pair of an offer and one of its slots, from `asOf` on, and keeps the pairs that pass every term. It picks the earliest finish; on the same day the earlier slot, then the lower price, then the offer id. The order of the input never changes the answer. With no agreement it gives, for each term that can be relaxed, the smallest change that would let a slot through while every other term stays as it is (`Raise the limit by $30.`, `The earliest workable slot is 3 days after 2027-01-14.`). A refusal that no concession can fix is stated as a fact with its date, such as a license that expires before the work is finished, a door that is closed at every offered slot, or one that is open only for shorter slots.

Since `accord-solver/1.1.0` an offer can say how long a slot takes and when the work is finished, and an access answer can say the longest slot it covers. A deadline is compared with the day the work is finished, not with the day the slot starts. This came out of a question in the agentic-web discussions, [#375](https://github.com/cognizant-ai-labs/agentic-web/discussions/375).

Check a party in your own code. Save this as `check-party.mjs` in the root and run `node check-party.mjs`:

```js
import { readFile } from "node:fs/promises";
import { validate } from "./kit/schema.js";
const schema = JSON.parse(await readFile("kit/party.schema.json", "utf8"));
const party = JSON.parse(await readFile("my-terms.json", "utf8"));
console.log(validate(schema, party)); // [] or ["$.terms[0].usd: expected number, got string", ...]
```

## Receipts

`issueReceipt(deal)` writes `{ format: "accord-receipt/1", solver, asOf, subject, sources, parties, decision }` as canonical JSON. In canonical JSON the keys are sorted, there is no whitespace, and parties and terms come in a fixed order. The receipt is hashed with SHA-256 through WebCrypto, which gives the same hash in Node and in browsers. The hash is of that canonical text, not of a file that holds it: `canonicalJson(receipt)` from `accord/index.js` gives the text again from any copy. A private term appears on the receipt as `{ kind, visibility: "private" }`, with no value.

`verifyReceipt(receipt, sha256)` gives `hashMatches`, `sameSolver` and `choiceFollows`. A receipt is the one that was agreed only when both `hashMatches` and `choiceFollows` are true: another receipt can follow from its own data just as well. For a private limit it lists in `assumed` the value it used, which is the chosen price. Both functions are async, because WebCrypto is, so await them:

```js
const { receipt, text, sha256 } = await issueReceipt(deal);
const { hashMatches, choiceFollows } = await verifyReceipt(receipt, sha256);
```

A provider that shows the same hash in its own booking window lets the visitor see that both sides hold the same receipt. The check page is `kit/verify/index.html` on top of `kit/verify/check.js`, and `kit/check.mjs` runs the same `checkReceipt` in Node.

## Signed terms

A receipt's hash shows that the receipt was not changed. It does not show who gave the terms on it. For that a party signs what it states, and the coordinator carries the signature onto the receipt.

- The party signs a statement, JSON text: `{ "format": "accord-signed/1", "party": "<its id>", "day": "YYYY-MM-DD", "validUntil": "YYYY-MM-DD", "terms": [...], "licence": "<number>", "about": {...} }`, with `"sample": true` when the party is a demonstration. `day` is a date the party writes itself. The statement holds from `day` to `validUntil`, or on `day` only when it names no `validUntil`.
- `terms` are its terms as the deal takes them. An offer is signed without `credential`, which the coordinator finds in a register; `licence` is the number the party declares, and the credential on its offers must carry that number. Do not sign a private term: the statement goes onto the receipt as it is, and `agree.mjs` refuses a signed party that has one.
- `about` says what the terms are for. Every field of it must be on the receipt's `subject` with the same value. The sample contractors put the borough, the deadline and the text of the city's order there, and the kind of work by their own names in the offer itself (`work`). So two contractors who call the same job by different names sign for one order.
- The signature is Ed25519 over the exact text. The party answers with `"signed": { "statement": "<the text>", "sig": "<base64url>" }` next to its terms. The field goes into the deal and onto the receipt as it is, inside what the hash covers.
- The party's public keys are in its party file: `"keys": [{ "kty": "OKP", "crv": "Ed25519", "x": "..." }]`. A signature is good when one of them made it. A party that changes its key keeps the old one in the list for as long as its old receipts should still check.

A receipt never says where its parties' keys are: anyone could write an address into it. You name the sites:

```shell
node kit/check.mjs receipt.json <hash> --party larkspur=https://larkspur.example --party tenant-door=https://door.example
node kit/check.mjs kit/examples/sample-receipt.json $(cat kit/examples/sample-receipt.sha256) --keys kit/examples/sample-keys.json
```

`--party` reads the keys from that site's party file, and tries once more when the first read fails. `--keys` takes a file `{ "<id>": [key, ...] }` and needs no network. With either, the check passes only when every party that gave an offer or an answer is signed with a key you gave for it, and every party you named is on the receipt. A site that does not answer, a missing signature and a missing party each fail it, with a line that says which. A party with conditions only, such as the owner, need not be signed: the check names it and the kinds of its terms, or says that no party sets any, and you compare them with what you know. Name only the parties you expect on the receipt: an answer left off a receipt leaves no trace on it, and naming the party is how you ask for it.

Nobody signs a receipt's `subject`. For a repair visit that is the address, the apartment and the violation: someone who edits them and works the hash out again has a receipt whose signatures still fit, and the check says so in a line of its own. What closes this is the booking. When a visit is booked, the contractor's site signs `{ "format": "accord-booked/1", ... }`: the receipt's hash, the offer, the time, the price, its license number, the address, the apartment (`null` for the common parts), the violation it was given, and the hash of the tenant's signed answer. The file of a booking is that signature alone, `{ "statement": "<the text>", "sig": "<base64url>" }`:

```shell
node kit/check.mjs receipt.json --booking booking.json --party larkspur=https://larkspur.example --party tenant-door=https://door.example
```

The check works out what the contractor would sign for this receipt and compares it whole. It passes, "The receipt checks out, and the contractor's site signed the booking for it.", when they are the same, one of that site's keys made the signature and the rest of the receipt checks out. The receipt's hash is in the booking, so you need no other to compare with. A booking of another receipt, time, price or address fails it, and a line names the fields that differ; so does one that another key signed. The contractor signs the address it was given: it does not look up whether the violation is there.

A receipt of a repair visit, one that names a violation or a job in a borough, also has to show what was priced: its contractors' signed offers name the city's order in `about`. With an offer that names none `kit/check.mjs` exits with 1, with keys and without: "This receipt does not show what was priced: the signed offer of larkspur names no city order." One with a kind of work in its place (`about.work`) is of an earlier form: a line says so, and the exit code stays what it was. The main site's check page goes by the same rule. That page also compares the receipt with the city's record, such as the violation's class and the text of its order, which the terminal does not have. The page that `kit/build.mjs` builds does neither. Receipts of other trades are checked as before.

With no keys the check does not look at who signed, and says so. It still fails a receipt whose terms differ from the statement that lies next to them, and one with a booking that is not for it.

A good signature shows that whoever holds that site's key stated these terms, with that date on them. It does not show that the site is a real business, that the key was not taken, that the date is the day it signed, or that the party would say the same now. The sample receipt is signed with the example keys of this repository (`parties/sites/*/private/key.json`). Anyone can read them, so those signatures show how the check works and nothing else. The sites online sign with other keys.

The three-file template does not sign. The full templates in `parties/templates/` do, and `parties/lib/sign.js` is the code to copy.

## `/.well-known/accord-party.json`

Every party publishes one open file about itself at this path, served with `Access-Control-Allow-Origin: *`, so that any site, in a browser or on a server, can read it. The schema is `kit/accord-party.schema.json`.

- Required: `"format": "accord-party/1"`, `role`, `name`.
- `id`: the id the party gives itself in its answers. The schema does not require it, but the template's server builds its answers and its offer ids from it, so keep it there.
- `endpoint`: where the party answers `POST` requests for its terms, as a path on the same site or an https URL. A party that agents reach through an agent-network runtime gives `network` instead, its network name.
- `licence`: `{ label, number, register }`, a credential the party declares. It is a claim. A city register has no column for a company's website, so this file is how a site says "this license is mine". A reader looks the number up in the register its own rules name, and treats the result as a claim that the party made.
- `keys`: the public keys the party signs its terms with (see "Signed terms" above). A party that does not sign leaves it out.
- `sample: true` marks a demonstration party that is not a real business.
- A role may add its own fields, such as the boroughs of a contractor and its price list: `trades`, its own codes for the kinds of work it does, `tradeNames`, what people read in place of each code, and `tradeNotes`, what belongs to each. Nothing private goes in this file.
- `tradeNames` is optional, and so is each name in it, a text of 1 to 40 characters: a code with no name is read by its own words with a capital letter, `small_carpentry` as "Small carpentry". A name is for people only. An offer carries the code in `work`, and that is what its signature covers.

The sample contractor site in this repository publishes:

```json
{
  "format": "accord-party/1",
  "id": "larkspur",
  "role": "contractor",
  "name": "Sample Larkspur Repairs",
  "sample": true,
  "network": "larkspur_repairs",
  "keys": [{ "kty": "OKP", "crv": "Ed25519", "x": "..." }],
  "licence": { "label": "Home improvement contractor license", "number": "SAMPLE-HIC-1001", "register": "sample register, not the city register" },
  "trades": ["plaster_paint", "doors_locks", "floors_tiles", "windows", "cabinets", "detectors", "roof_leaks"],
  "tradeNames": {
    "plaster_paint": "Plaster and paint",
    "doors_locks": "Doors and locks",
    "floors_tiles": "Floors and tiles",
    "windows": "Windows",
    "cabinets": "Cabinets",
    "detectors": "Smoke and CO detectors",
    "roof_leaks": "Roof leaks"
  },
  "tradeNotes": {
    "plaster_paint": "walls and ceilings of plaster or drywall, and painting of any surface",
    "doors_locks": "doors of every kind, with their frames, saddles, hinges, closers and locks; not the door of a cabinet, an appliance or a mailbox",
    "floors_tiles": "floors and floor coverings, and tiles on a floor or a wall; not caulking around a bathtub or a sink",
    "windows": "window sashes, panes, frames and sills, and window guards",
    "cabinets": "cabinets, counters and shelves in a kitchen or a bathroom",
    "detectors": "devices that detect smoke or carbon monoxide",
    "roof_leaks": "repairing a roof that leaks, also when the water comes through a ceiling below it; no new roof"
  },
  "boroughs": ["BROOKLYN", "QUEENS", "MANHATTAN", "BRONX", "STATEN ISLAND"]
}
```

For a party that agents talk to through the agent-network browser runtime, with an assistant on its page, shared actions and its own booking window, start from the full templates in `parties/templates/` instead of the three-file one. The repair board takes a contractor only from such a site: [Connect a contractor](../parties/README.md#connect-a-contractor) goes through it step by step.

### If your party is already up

The changes of late December 2026 ask nothing of a party made from this kit:

- The party format, the receipts and the solver are the same. A party file without `tradeNames` and an answer from the three-file template keep passing as they did, and so do the receipts you have, but for one kind: the terminal check now turns down a receipt of a repair visit whose signed offers name neither the city's order nor a kind of work.
- `kit/accord-party.schema.json` knows one more optional field, `tradeNames`. Add it when your party has a price list and you want people to read "Doors and locks" instead of `doors_locks`.
- If your code asks the sample contractors for offers, send the city's order with each request, in `order`. With none they still give the price and the times, but the answer has no `signed`, so a receipt with it fails a check that names them in `--party`. [What changed for a site that is already running](../parties/README.md#what-changed-for-a-site-that-is-already-running) says more.

## Open read: violations by address

The repair site shares one read with every other agent site: `open_violations`. It returns the open housing code violations at one New York City address from the site's dated copy of NYC Open Data. These are the same facts its public page shows to anyone, and the read changes nothing.

- Shared through the runtime's action bridge with `callerOrigins: ["*"]`: any site may call it, with no sign-in. It runs as plain code in a hidden frame on the repair site's origin and reads the same dated copy the page reads. The calling site needs the agentic-web runtime at commit `f977c39` (2026-12-11) or newer.
- Input: `{ "address": "19 E 109th St, Manhattan", "apartment": "6C" }`: the address in 3 to 120 characters; the apartment may be left out, and with it only the records of that apartment come.
- Answer: `today` (New York), `source` (when the city last updated the dataset and when the copy was made), `copyWarning` when the copy is more than three days old, and `found`. When the building is found: `building`, `officialPage` (the city's own page for the building), `counts`, and up to 25 `violations`, the deadlines still ahead first, the nearest at the top, then those that have passed, the oldest first. Each has its `id`, `class`, `apartment` (or, when the record names none, the place in the building, such as `Public hall, 3rd story`), `text`, `correctBy`, `when` (days left or overdue, or when the owner reported it corrected in time), `reportBy` (the last day for the owner to report the correction to the city, when the record has one), `status` exactly as the city writes it, `work` (kind of work, or the name of the work, such as `Smoke and CO detectors`) and `visit` (whether a repair visit can be planned, or why not). When nothing is found, `answer` says which of three cases it is: outside the city, no open violations with a correct-by date in the copy, or not an address yet. A violation has a `record` where the city wrote more than its status. Next to the list, `notListedHere` says in words what the answer leaves out, `planAVisit` is the page to plan a repair on, and `ifThisIsYourHome` says where a tenant can turn.
- Locally the site's network URL is `http://127.0.0.1:18080/mendby` (see `site/README.md`, "Run locally"). `check_partner.mjs http://127.0.0.1:18080/mendby` from the agentic-web repository, with no `--origin`, checks that another site can call it.

## Another trade in twenty lines

The solver knows nothing about repairs. The roles and the kinds of terms are data. Here a truck missed its unloading slot at a warehouse door. Two carriers offer new slots, the door is free at some of them, and the store needs the load by 2027-01-14 at no more than a private $400:

```js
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
```

`node kit/examples/dock-window.mjs` picks North Haul on 2027-01-13 at 06:00. East Freight's earlier slot costs more than the store's limit, and the door is busy at North Haul's first slot. It prints the decision and the receipt hash, `4ffa43f6e127663cbc8f1c976dc4e688c13594b41a1d659e3c6db704151a56f1`. The file is `kit/examples/dock-window.mjs`, so its import path starts from there.

## Tests

`npm test` from the root runs the kit's tests with everything else. They cover:

- the schema on what the sample contractors' and tenant's sites answer;
- the schema and the solver refusing the same mistakes;
- the party template over HTTP, including that one answer carries only the offered slots;
- the coordinator command, the receipt file it writes and the terminal check, with keys from a file, from the parties' sites and without, and with a booking;
- the sample receipt and tampered copies of it, signatures taken off or left next to changed terms;
- the build of the check page;
- this README's twenty-line example against its file, and the outputs it shows against its commands.

Two of them compare the price and the hours of the template with the ones it comes with: "the party template: …" and "the outputs in the README …". After you edit `kit/party-template/private-terms.json` they fail, and that says nothing against your party.

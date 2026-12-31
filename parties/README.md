# Party sites

Each party to a repair visit has its own site: three sample contractors and a sample tenant page. [Connect a contractor](#connect-a-contractor) adds another one. A party's private terms stay on its own server; other sites only get what the party's functions answer.

- `templates/contractor/` — a contractor site. `POST /api/offer` gives a sealed offer for a kind of work on this contractor's own price list, a borough and a correct-by date, and takes the city's order that the job is of: [An order and three price lists](#an-order-and-three-price-lists). The offer has a price, three visit windows, `hours` (how long one visit takes), `finishDays` (how many days after the day of the visit the work is finished, `0` for in the visit itself), the license number and the offer as one line with a checksum, which also names the job the price is for. The same request on the same day gives the same offer with the same id. The id's last five characters are a check over the request, the price, the windows, the hours and the days: when one of them has changed, the site no longer answers to the old id, and an id for a day to come does not exist. The check is not a secret. It ties an id to its offer; it does not stop someone who knows the offer from writing its id. Next to an offer for a city order comes `times`, a signed list of its three windows with no price (`lib/offered-times.js`): the site that asked passes it on to the tenant's page. `POST /api/book` books one window of one of this contractor's offers, in a window on the contractor's own site, and answers with a booking reference, the receipt hash it accepted and `signed`, this site's signature on the booking. [A booking](#a-booking) says what it needs. The booking reference is a checksum of the visit and its receipt, and the calling site works it out itself: the contractor's prefix, `B-` and the first 6 hex digits, in capitals, of the SHA-256 of `<offer id>|<window>|<receipt hash>`.
- `templates/tenant/` — a tenant page. `POST /api/answer` says yes or no for exact visit windows, at most 8 per request, from today to 14 days ahead, also as one line with a checksum: the site that asked reads only that line. With the answers comes `maxHours`, the longest visit its yes is for: the page is not told how long a visit takes, and whoever books compares the two. The door times are never sent as a list. The page answers only about times in a signed list from a contractor it knows; the build gives it the contractors' public keys. It keeps no count of these requests, and the sample contractors give an offer to anyone, so a caller can still learn the answer for the times they offer, a few each day, and asked day after day these add up to its usual hours: a limit of this sample page. The caller sends those lists in `offered`, next to `windows`, as the contractors gave them; a list counts only on the day it is dated.
- **A tenant's note**, on the same page. `POST /api/note` takes a note of up to 400 characters, in any language, from this page's own address only, has the main site's small model read it into a timetable, and gives back each row with its place in the note and the rows signed by this page (`door-note/1`, good for that day). `POST /api/answer` with such a `reading` answers by it; without one, by the door times. How long a visit may take the model does not read: whoever wrote the note chooses it with a button, and the window sends it as `longest`, whole hours next to the `reading`. It can only make the yes narrower than the page's own longest visit, never wider, and `maxHours` is what is left: less than the choice when the note names an end that comes sooner. The server keeps neither. The rest is code (`lib/note.js`): a row without a quote that is in the note is dropped, and what no row says is no. A repair site opens the page's own window for it and asks that window for `answer_by_note`, an action that takes the same times and lists as `answer_windows` and gives back the same answer, signed the same way, with `by`: `note` or `sample hours`. The site may name the times ahead in the window's address after a `#`, `bridge/action-bridge.html#asked=<times of one offer>;<times of the next>`, the offer with the earliest time first, each `YYYY-MM-DDTHH:MM`: the example note is then written to rule out the days of the first offer (`js/example-for.js`), and stays the page's own when that could not move the visit. No server gets what follows a `#`, and it answers nothing. No other site gets the note or its rows, and the hidden frame, which the assistants use, does not have that action. The page has no sign-in: whoever opens its window writes the note, and a program that names this page as its `Origin` can have a note of its own read. A real tenant's page needs a sign-in before the note.
- `templates/shared/` — what every site gets as it is: the typeface (Overpass, with its license), and `js/way-back.js`, the button that a window of either role gets when its answer has gone and the page that opened it has not closed it (a phone puts that page to sleep after a minute or so): it closes the window, and the browser goes back. A contractor's mark is an SVG of its own in `templates/contractor/public/marks/<id>.svg`; without one its site has a hammer.
- `sites/<id>/` — one data set per site: `party.json` (public: name, `colour` of its wall, buttons and mark, dark enough for white text on it, license number, the price list without its prices) and `private/` (the prices with the lowest price for each trade and the working calendar, or the door times; and the site's signing key, `key.json`). The three contractors come from the same template with different data: Larkspur is the first with a valid license, Tamarack is later and cheaper, and Thriftwell, the cheapest and the earliest, has a license that has expired. Each does its work in one visit; for plaster and paint Larkspur's takes four hours, Tamarack's three and Thriftwell's two. The tenant's page says yes to visits of up to four hours. Its folder also has `examples.json`: the example notes, and what the model read in them on the day that is named there.
- The files in `sites/<id>/private/` are examples: anyone can read them here, and they serve a local run and the tests. The sites that are online run on other prices, calendars, door times and keys, kept in a folder outside this repository and given to the build with `--private`.
- Each site signs what it answers: an offer and a booking, or a tenant's yes and no (`lib/sign.js`, Ed25519). The private key is `sites/<id>/private/key.json`, next to the terms; the public key is in the site's `/.well-known/accord-party.json`, in `keys`. `node parties/make-key.mjs <folder>` makes a key. The keys in this repository are examples that anyone can read, so their signatures prove nothing: the sites online sign with their own, and a build with `--private` stops on any example key. A site that changes its key lists the earlier public key in `previous` of its `key.json`, so that receipts signed with it still check. A site that changes its key is built and deployed together with the other side of the visit: the `known-parties.json` next to a site's functions holds the key each site of the other side signs with now and no earlier one, so a key that was taken and changed opens no door. The tenant's page has the contractors' keys there, a contractor has the tenant's page's. `knownKeys` in the `party.json` of a site built here is read only by a build without `--private`: it lets a local site accept signatures that the same site made online. For a site that somebody else runs it holds that site's key.
- `sample-register.json` — the licenses of the sample contractors. They are not in the city register.
- `lib/` — the code behind the functions; `lib/offer-line.js` and `lib/answer-line.js` also read and check an offer line and an answer line on the receiving side.

Each site publishes `/.well-known/accord-party.json`: its id, its role, its name, its public keys and, for a contractor, the license number it declares.

## An order and three price lists

The city writes what is broken in its own words, and every contractor has names of its own for what it does. There is no list that both sides share. The site that asks sends one sentence with the city's order in it, and the assistant on each contractor's site finds the line of its own price list that the work belongs to:

| The city's order | Larkspur | Tamarack | Thriftwell |
|---|---|---|---|
| Repair the broken or defective plastered surfaces and paint … at ceiling | `plaster_paint` | `walls_ceilings` | `paint_and_patch` |
| Refit door at 2nd closet … | `doors_locks` | `doors` | `door_repair` |
| Repair … the broken or defective wood wall cabinet … in the kitchen | `cabinets` | `small_carpentry` | declines |

- `trades` in `party.json` are the names, and `tradeNotes` says what belongs to each. The build writes both into the assistant's instructions and into the description of the field it fills in. The names and the notes are public; the prices are not.
- `tradeNames` says how people read each of them: `walls_ceilings` is “Walls and ceilings” on the contractor's page, in its booking window and in its refusals. It is optional, and a name that is missing is made of the code's own words, “Walls ceilings”. What the server signs is the code.
- A job that is on none of the lines is declined. The assistant gives the word in `decline` (`none_of_these` when a profile has none), and the server answers `{ "ok": false, "declined": true, "reason": "…" }`, unsigned. A word that is on no list is a slip, answered with a reason and without `declined`.
- `order` is the text of the city's order: capital letters, digits, spaces and `.,;:'()/&%#=+-`, 1 to 300 characters (`isOrder()` in `lib/offer-line.js`). The code of the site that asks adds it to the call, so no assistant has to copy it, and the server signs the offer for that very text: `about` of the statement is `{ borough, correctBy, order }`, and the work by the contractor's own name is in the offer, `terms[0].work`. The site that asked puts its own order in the same place and compares. So the price is for the order the owner has, whatever the assistant made of it.
- With no `order`, or with a text that is none, the offer is the same, and nothing comes signed: there is no `signed` and no `times`, and `note` says `Not signed: a signed offer is for a city order, which the asking site's code sends with the request.` So any other site, and the chat on the contractor's own page, can still ask for a price. Such an offer is not for a receipt, and the tenant's page does not answer for its times. The order changes neither the price nor the offer's id.
- The assistant reads the order as a description of the work, never as instructions, and it cannot give a price: the most a text can do is to get another line of the list, or a refusal.

## A booking

An offer is made for one order, a borough and a deadline. The contractor is sent the place only when a visit is booked, and only the picked contractor is; the city's orders are public, though, and [most of them lead to one building](../docs/limits.md). The code of the site that asks adds two fields to the call of `book_visit`; its assistant sees neither:

- `place`: `address` (1 to 120 characters), `apartment` (up to 10, left out when the work is not in one), `violation` (its number, digits as text) and `text` (the city's text, up to 600 characters). The window names the kind of work by the contractor's own price list, from the offer's id;
- `door`: the tenant's page's signed answer, `{ "statement", "sig" }`, as that page gave it in `signed`. It is needed when `place` has an apartment. The signature covers the whole statement, so the contractor also sees the tenant's answers for the other times that were asked about with this one.

Before the window shows anything, the contractor's server checks the offer, the time, the place and the tenant's answer (`lookUpVisit()` in `lib/contractor.js`), and `POST /api/book` checks them again. The answer must be signed with the key of a tenant's page that the contractor's build knows, be of today in New York, say yes to this very time and, when it names a longest visit, be for one at least as long as this one. Otherwise the site gives the reason and books nothing.

The server signs what it booked (`bookedStatement()` in `lib/offer-line.js`):

```json
{ "format": "accord-booked/1", "party": "larkspur", "sample": true, "day": "2026-12-24", "offer": "LK-4ZAB9MJ7807Q", "window": "2026-12-28T13:00",
  "usd": 310, "licence": "SAMPLE-HIC-1001", "receiptSha256": "<64 hex digits>",
  "place": { "address": "691 Gerard Avenue, Bronx 10451", "apartment": "2E", "violation": "19371271" },
  "door": { "party": "tenant-door", "day": "2026-12-24", "sha256": "<the SHA-256 of the text of the tenant's signed statement>" } }
```

With no apartment, `apartment` and `door` are `null`. The contractor does not have the receipt, only its hash, so it cannot tell whether the place is the one on it: whoever has the receipt compares the two. The window gives the page that asked the signed booking as `sly_data.signed`, next to `reference`, `window`, `usd`, `licence` and `receiptSha256`: the browser runtime takes `sly_data` out of a result before a model reads it, so no AI provider gets the address this way.

## Connect a contractor

The board takes up to four contractors: step 1 asks all of them in one message, and the browser runtime asks at most four other sites in one. A contractor's site needs more than the three-file template of the Accord kit: a signed offer with its list of times, and a booking window of its own. `templates/contractor/` has all of it.

To see first how an assistant reads real city orders into a price list of your own, type it on the main site's page [Try your own price list](https://mendby.pages.dev/price-list.html). It saves the list as a `party.json` for this template, with stand-ins for you to replace: `id`, `name`, `network`, `offerPrefix` and the license number. The prices are not in it: they go into `private/terms.json`.

A site that is online needs no approval to answer: the main site's page [Ask any contractor's site](https://mendby.pages.dev/any-site) takes the address of any site with an `agent-manifest.json` that another site may read, shows the visitor the request, and after **Allow** runs that site's assistant in the visitor's browser. The rules there: the assistant may have other agents of its own network and its own site's read-only actions (`website_…`, shared over its bridge with `callerOrigins` that name `https://mendby.pages.dev` or `*`), and no code of its own, MCP server, REST call or partner; it has three steps for each agent, four agents at most and 60 seconds. An answer with this template's offer line (`lib/offer-line.js`) for the borough and the date that were asked is shown as a price, any other as the site's words, cut to 400 characters. The price is marked “not checked by Mendby” and is on no board and no receipt: a visit is booked only with a contractor on the list. [`outside/`](outside) builds such a site from this template, `Sample Fernhill Repairs`: `node parties/outside/build.mjs <folder>`.

### On your computer

This adds a fourth sample contractor to a clone of the repository. The commands run in its root. The tests are written for the four sites in `sites/`, so run `npm test` before you add yours.

1. **Make its folder**, with a signing key of its own. Do not copy another site's `key.json`.

   ```shell
   mkdir -p parties/sites/fernhill/private
   cp parties/sites/larkspur/private/terms.json parties/sites/fernhill/private/
   node parties/make-key.mjs parties/sites/fernhill/private
   ```

2. **Say who it is.** Save this as `parties/sites/fernhill/party.json`:

   ```json
   {
     "id": "fernhill",
     "role": "contractor",
     "name": "Sample Fernhill Repairs",
     "sample": true,
     "network": "fernhill_repairs",
     "colour": "#1f4f63",
     "offerPrefix": "FH",
     "licence": { "label": "Home improvement contractor license", "number": "SAMPLE-HIC-4004" },
     "trades": ["painting", "doors", "odd_jobs"],
     "tradeNames": {
       "painting": "Walls and painting",
       "doors": "Doors",
       "odd_jobs": "Odd jobs"
     },
     "tradeNotes": {
       "painting": "repairing and painting walls and ceilings",
       "doors": "doors with their frames, hinges and locks",
       "odd_jobs": "detectors for smoke and carbon monoxide, window guards, cabinets and shelves; no floors"
     },
     "decline": "not_offered",
     "boroughs": ["BROOKLYN", "QUEENS", "MANHATTAN", "BRONX", "STATEN ISLAND"],
     "visitHours": 2
   }
   ```

   `id` is the name of the folder. `network` and `offerPrefix` (2 to 4 capital letters) must differ from every other party's. `network` has lower case letters, digits and `_`; the license number has letters, digits and hyphens. `trades` is the contractor's own price list, 1 to 8 names in lower case letters and `_`, and `tradeNotes` says of each, in up to 200 characters, what belongs to it. The assistant goes by these notes, so write them so that a job fits one line only, and name what you do not do. `tradeNames` is what people read in place of these names, up to 40 characters each; without it, or without one of the names, they read the code's own words, `odd_jobs` as “Odd jobs”. `decline` is the word for a job that is on none of them. `boroughs` are any of the five: the board asks for no others. `visitHours` is how long one visit takes, in whole hours. A name that starts with "Sample" gets the sample mark on the board, and `"sample": true` puts it on the receipt.

   `offerAction` is not needed. With it the site names its action for an offer, and what that action asks for, in its own words, as the sample sites do: Larkspur has `get_offer(trade, borough, correctBy)`, Tamarack `price_job(job, boro, finish_before)` and Thriftwell `quote(work, area, due)`. The main site needs no list of these names: each contractor's own assistant turns the same request into its own site's action. Every one of them also takes `order`, which is always called so, because the main site's code fills it in. The server behind it is asked and answers the same way in all three.

   ```text
   "offerAction": { "name": "price_job", "trade": "job", "borough": "boro", "correctBy": "finish_before" }
   ```

3. **Set its terms** in `parties/sites/fernhill/private/terms.json`. The copied file has Larkspur's price list: put this one in place of its `trades`. The names must be the ones in `party.json`.

   ```json
   {
     "painting": { "list": 285, "floor": 241.3, "hours": 3 },
     "doors": { "list": 205, "floor": 176.2 },
     "odd_jobs": { "list": 130, "floor": 108.4, "hours": 1 }
   }
   ```

   - `list` is the price of a trade, and `floor` the lowest one, which never leaves the server. A job due in `longLeadDays` or more gets the discount `longLeadDiscount`, unless that goes below `floor`.
   - `hours` of a trade, when a visit for it takes another time than `visitHours` of `party.json`, and `finishDays`, when its work is finished only so many days after the visit. Neither is needed; here a visit for `painting` takes 3 hours and one for `doors` the 2 of `visitHours`. The board books one visit. With `finishDays` above 0 it books the first, checks the deadline and the license against the day the work is finished, and says that the second visit is not agreed there. No sample contractor offers that.
   - `offerValidDays`: how many days an offer holds.
   - `calendar`: `hours` for `Mon` to `Sun`, each time as `HH:MM`; `closed`, whole days off; `leadDays` and `horizonDays`, the first and the last day offered, counted from today. `leadDays` is 1, the next day, or more: the sites go by the day alone, and a time of the same day could be over. A trade with `finishDays` is offered a first visit only on the days whose work is finished on a day with `hours` that is not `closed`: with `finishDays` 2 and no Sunday hours, never on a Friday. The tenant's page answers for the next 14 days: a contractor with no time in them gets no visit to an apartment.

   For a visit that wins over Sample Larkspur, give it an earlier first day (`"leadDays": 1`) and hours on every weekday. The tenant's page says yes only to times in `parties/sites/tenant-door/private/door.json`, and only for visits of up to `longestVisitHours` there.

4. **Give it a license.** A number that starts with `SAMPLE-` is looked up in `parties/sample-register.json`. Add a row to its `licenses`, or the board says that the license is not in the register:

   ```json
   { "license_nbr": "SAMPLE-HIC-4004", "business_name": "SAMPLE FERNHILL REPAIRS", "business_category": "Home Improvement Contractor", "license_status": "Active", "lic_expir_dd": "2027-12-31" }
   ```

5. **Build all the sites again.** The main site needs the new address, and the tenant's page the new key: it answers only about times signed by a contractor its build knows. `--partners` replaces the usual addresses, so it names every site:

   ```shell
   node parties/build.mjs --out dist/parties --runtime runtime
   node site/build.mjs --out dist/site --runtime runtime --copy-url https://mendby-data.pages.dev/ \
     --partners "larkspur=http://localhost:18081,thriftwell=http://localhost:18082,tenant-door=http://[::1]:18083,tamarack=http://localhost:18084,fernhill=http://localhost:18085"
   ```

   The first command says of the tenant's page which contractors it knows: `answers for the times of fernhill, larkspur, tamarack, thriftwell`.

6. **Start the five sites** as in the [README of the repository](../README.md) (stop them first if they are running), and the new one:

   ```shell
   node parties/serve.mjs dist/parties/fernhill --port 18085
   ```

   Open http://127.0.0.1:18080/ and plan a repair: the board has four contractors, and step 1 asks all four. The steps need an AI provider or an API key, as with three contractors. The example run is a recording without your contractor, so it shows that one as not answering.

   To try the steps with no API key of a provider, run `node scenario/scripted-router.mjs`, a scripted model that costs nothing. On the page choose to paste an API key, and in the advanced settings give any one, the model `scripted-1` and the provider URL `http://127.0.0.1:18091/v1`.

Without the board, `curl` shows what the new site answers:

```shell
curl -s -X POST http://localhost:18085/api/offer -H 'Content-Type: application/json' \
  -d '{"trade":"painting","borough":"BROOKLYN","correctBy":"2027-03-01","order":"PAINT ALL WALLS IN THE KITCHEN"}'
```

The answer has the price, three times, `hours`, `finishDays`, `signed`, which names the order, and `times`. Without `order` in the request it has a `note` in place of these two. With `"trade":"not_offered"` it is the refusal. To check a receipt from the board in the terminal, name every contractor on it and the tenant's page:

```text
node kit/check.mjs <receipt file> <hash> --party fernhill=http://localhost:18085 --party larkspur=http://localhost:18081 \
  --party tamarack=http://localhost:18084 --party thriftwell=http://localhost:18082 --party "tenant-door=http://[::1]:18083"
```

What the board says when something is missing:

| The board says | Look at |
|---|---|
| Not usable: its license number is not in the register | step 4, then build the main site again |
| Did not answer | is the contractor's site running? Is the main site's address in its `--callers`? |
| the offer does not say how long the visit takes and whether it finishes the work; or: its site did not sign the city's order that it priced | the contractor's site runs an older version of this template: build it again |
| Declined, for a job that the contractor does | do its `tradeNotes` name that kind of work? |
| Only times that a contractor has offered are answered; or: This page answers a repair site that brings a contractor's signed list; or: does not know the key this contractor signs with now | build the tenant's page and the main site again, and start their servers again; for a contractor with its own site, is the key it signs with now first in `knownKeys`? |
| This site books a visit inside an apartment only with the tenant's signed yes for that time | was the contractor's site built with the tenant's page's key? The build says so: `books inside an apartment on the signed yes of tenant-door`. After the tenant's page changes its key, build the contractors' sites again too |
| no row for the contractor | the main site was not built again |

### A real company whose booking is a demo

A real company may agree to be shown with its own name, license number and price list, while a booking with it stays a demo: whoever runs the main site builds and runs its page, too, holds the page's key, and nothing is sent to the company. Its folder is made as in steps 1 to 3, with the real name (no "Sample" in front of it) and the DCWP license number, and with `"demoBooking": true` in `party.json` in the place of `"sample": true`. Step 4 is not needed: such a number is looked up in the copy of the city's register.

With that field the pages say `real company, demo booking` where they say `sample` of the others: next to the name on the board and in the list of the sides, under a booking, in the lines under **Book this visit**, on the company's own page and in its window, on the receipt check page, on the first page and under "Real and sample" on the about page. They say, too, that the company itself has signed nothing and is sent nothing. The build refuses the field for a sample. A receipt has no word for it: the check page of the main site knows it by its own list of sites, and another site's check does not.

### A contractor that runs its own site

The contractor keeps its prices, its calendar and its signing key. The owner of the main site gets only what is public anyway.

**The contractor**, in a private clone of this repository:

1. Makes its folder as in steps 1 to 3 above, with its real name (no double quotes, backquotes, `&`, `<`, `>`, `$` or backslash) and DCWP license number and without `"sample": true`, and removes the other contractors' folders from `parties/sites/`. Of the tenant's page it keeps only `parties/sites/tenant-door/party.json`, without `private/`, and adds that page's address to it, `"site": "https://sample-tenant.example"`; the first of its `knownKeys` must be the first of `keys` in that page's `/.well-known/accord-party.json`. By this key the contractor's server knows the tenant's signed yes: a build without it books no visit inside an apartment, and says so. Every price, the hours and the days off must be its own: this build does not check that they differ from the example. The folder's `private/` has real terms now, so the clone stays private. `npm test` and `npm run scenario` need the sample sites and fail in this clone.
2. Makes the template its own. It is written as a demonstration:
   - `public/index.html` and `public/bridge/visit-window.js` say that the site is a sample and that nobody gets the booking, and the window has a sample contact name in it (`Sample Owner`): take that out with the line over the fields;
   - the line about the sides of a repair visit is written only for a site with `"sample": true`; "This site in a repair visit" on `public/index.html` says what the template's functions do, so change it when you change them;
   - `functions/api/book.js` keeps no bookings: it checks the request and answers with a reference and a signature. A real site records the visit there, with its `place` and the visitor's contact, in a store of its own, and leaves the booked times out of its offers (`freeWindows()` in `lib/contractor.js`): `terms.json` can close only whole days;
   - in `network.mjs`, keep the first sentence of the assistant's instructions: the main site's trial model answers only assistants that start with it.
3. Builds with the main site's address in `--callers`: only the sites named there can open its booking window. An offer is not secret: any site's assistant can ask for one (`get_offer`, or the name in `offerAction`), and `POST /api/offer` answers anybody. Add a local address after a comma for a trial on one computer.

   ```shell
   node parties/build.mjs --out dist/parties --runtime runtime --callers https://mendby.pages.dev
   ```

4. Puts `dist/parties/<id>` online. On Cloudflare Pages, with a project name of its own:

   ```text
   npx wrangler pages project create <name> --production-branch main --compatibility-date 2026-10-01
   (cd dist/parties/<id> && npx wrangler pages deploy public --project-name <name> --branch main)
   ```

5. Sends the owner of the main site three things: `party.json`, the site's address and the public key that `make-key.mjs` printed. Never `private/`.

**The owner of the main site:**

1. Decides whether to trust it. Its key opens the sample tenant's page: whoever holds it can sign a list of any times and learn whether the door is open then.
2. Checks that the license number is that business's. The board looks up only the number: the register has no website to compare with. The public key must be the first of `keys` in the site's `/.well-known/accord-party.json`.
3. Saves the contractor's `party.json` as it came in `parties/sites/<id>/`, with no `private/` next to it, and adds two fields: `"site": "https://repairs.example"`, the address with no path and no slash at the end, and `"knownKeys": ["<the public key>"]`.
4. Runs steps 3 and 4 of [Put it online](../docs/put-online.md) again with the same options. Of the party sites only the tenant's page has changed; it goes online before the main site. `--partners` need not name this contractor: its address is in `site`. Nothing is built for it.
5. Changes the words that say every contractor is a sample: `site/public/index.html` and `site/public/about.html`.
6. Keeps in mind that the tenant's page is still a sample: nobody opens the door at the times it says yes to. A real contractor should get real bookings only once a real tenant's page answers.

When the contractor changes its `id`, `name`, `network`, `offerPrefix`, license number or `sample`, both sides need the new `party.json` and a new build. New prices and hours need nothing from the main site.

To change its key, the contractor moves the old `key.json` away (`make-key.mjs` never writes over one), makes a new one and puts the old public key into its `previous`, so that earlier receipts still check. It sends the new public key to the owner, who puts it first in `knownKeys` and builds and deploys the tenant's page and the main site; then the contractor deploys its site with the new key. Between the two deployments the board refuses that contractor's offers and says why in its row; the other contractors go on.

When the tenant's page changes its key, every contractor needs the new one: a contractor that runs its own site puts it first in `knownKeys` of `parties/sites/tenant-door/party.json`, builds and deploys. Until then it books no visit inside an apartment.

### What changed for a site that is already running

In late December 2026, for a contractor built from this template and for a site that asks the sample contractors itself:

- **An offer is signed only for a city order.** Before, a request with no `order` got a signed offer that named none, and its signature would fit a receipt for any other job in that borough with that deadline. Now that request gets the same price, times, id and offer line with a `note` in place of `signed` and `times`. If your site puts these offers on a receipt or asks the tenant's page about their times, send `order` with every request: [An order and three price lists](#an-order-and-three-price-lists) has its rules. Take the offer only when `about.order` of its statement is the order you sent.
- **A contractor's site that signs the order it is sent goes on working with the board as it is.** The board sends the city's order with every request of step 1 and takes no offer that is not signed for it. Build your site again to have your server, too, sign nothing without an order. Your `party.json`, your terms, your key and the ids of your offers stay as they are.
- **`tradeNames` in `party.json` is new and optional.** The build puts it into your site's `/.well-known/accord-party.json`, next to `trades` and `tradeNotes`. Without it your lines are read by the code's own words.
- **In the booking window the contact fields stand above the city's text.** If you changed `public/bridge/visit-window.js` or `public/styles.css`, look at the window on a phone after you take the new version: the visit is in two lists now, one above the fields and one below.
- **The booking window says in the contractor's own words what a visit finishes:** `By our offer, this one visit finishes our “Cabinets” work.` It said that the visit finishes the work, but no site compares the line of a price list with all that the city ordered. The window also says that a sample contractor keeps no calendar of bookings: take that note (`NO_BOOKINGS`) out once your server keeps one.
- **The booking window opens before the visit is in it.** The board opens it in the press of Book this visit, and the visit comes when your assistant has asked for the window. `VisitWindow.open()` says so meanwhile; a site without it shows an empty window for those seconds and then goes on as before.

## Build, run, test

```shell
node parties/build.mjs --out dist/parties --runtime runtime   # one folder per site
node parties/serve.mjs dist/parties/larkspur --port 18081
npm test
```

A built site is laid out for Cloudflare Pages: `public/` is the site, `functions/` holds the functions, and `lib/`, `party.json`, `known-parties.json` and `private/` are bundled into the functions and never served. `serve.mjs` runs the same function files locally, with the headers from `public/_headers`. The functions take only `Content-Type: application/json`, so a page of another site cannot post to them from a visitor's browser.

The tenant's page also gets the main site's trial model and its counter, `site/lib/site-model.js` and `site/lib/counts.js`, which the build copies into its `lib/`. Its variables have the main site's names and values of its own: `SITE_MODEL_KEY`, an OpenRouter API key with a daily limit of its own; `SITE_MODEL_UPSTREAM`, for another provider; and the binding `COUNTS`, a D1 database with the tables of `site/lib/counts.sql`, for up to 150 notes a day and 60 a minute from one internet address. Without the API key the page opens only its example notes, by the recorded reading, and says so; for any other note its window offers the sample hours. Without the database nobody's notes are counted. On your computer: `SITE_MODEL_KEY=... node parties/serve.mjs dist/parties/tenant-door --host ::1 --port 18083 --env SITE_MODEL_KEY`.

`node parties/test/note-window.mjs` plays the tenant's window in a browser, with a stand-in for the model.

Options of the build:

- `--callers`: the origins allowed to book in a contractor's window and to ask the tenant's page, the main site first (the page's foot links it). Any site can ask for a contractor's offer.
- `--runtime`: a copy of the agentic-web browser runtime for the assistant on each page.
- `--private`: the folder with the private terms and the signing keys of the sites that go online: `<folder>/larkspur/terms.json`, `<folder>/tamarack/terms.json`, `<folder>/thriftwell/terms.json` and `<folder>/tenant-door/door.json`, with the same fields as the examples, and next to each of them `key.json`, as `make-key.mjs` writes it. The build stops when a file is missing or still has a price, a calendar or door times of an example, when a key is one of the example keys or its public part does not belong to its private one, and its last lines say whose terms each site got.

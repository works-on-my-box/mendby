# Mendby

Mendby agrees the visit for a rental repair in New York City before the repair's legal deadline. Type an address and see the building's open housing violations, each with the days left to correct it. Pick one and plan the visit: the assistant on each contractor's site reads the city's order into that contractor's own price list, the site's server signs its price for that order, the tenant's page says yes or no to exact times, and plain code picks the earliest visit within the owner's limit, the deadline, a valid license and the tenant's yes. You compare the city's words with what the contractor read them as, confirm in the contractor's own window and get a receipt that anyone can check.

The site: https://mendby.pages.dev

![The first screen: a real order of the city, three price lists that have not seen it yet, and the tenant's door](docs/first-screen.jpg)

![The end of a live run: booked, with the three yeses and the list of what has left the page](docs/booked.jpg)

**How well does it read?** Of 300 city orders, drawn at random from the 63,700 that a visit could be planned for on December 26, 2026, the assistants on the three contractors' sites put **278** on the right line of all three price lists. Plain word matching did it for **215**. The answer key, with the right lines of every order, was written before any run; the assistants ran on Qwen3.8 Flash, each question asked once. The orders, the answer key, every answer and the script are in [`data/readings/`](data/readings/README.md).

- **See it in about a minute.** **Run this order live** on the first screen takes one real order of the city to the three contractors' sites and the tenant's page, on the site's trial model and with no API key of yours. The page itself asks the contractors, and then the tenant's page once an offer fits; you press **Allow**, raise the limit and book, or stop before that. At every moment the screen says in one line where the visit stands, with one button to press next. The list **What has left this page** names each request, the site it went to and what came back, and ends with `Not sent to any site: your limit.`
- **Why an AI model.** The city and every contractor name the same work in words of their own ([one order and three price lists](parties/README.md#an-order-and-three-price-lists)). The assistant on each contractor's own site reads the city's order and chooses the line of that contractor's list, or declines. The contractor's server puts its price on that line and signs it for that very order; a request with no city order gets a price with no signature.
- **Real:** the violations, their deadlines and statuses, and the city's register of contractor licenses, from a dated copy of NYC Open Data. **Sample:** the three contractors, the tenant and their licenses, until real contractors connect their sites ([how a contractor connects](parties/README.md#connect-a-contractor)). **Recorded:** a run of the example order with the sites' answers of December 26, 2026. It plays on the same screen, marked Recording, when you press a link to it or when the trial model's share for the day is used up; no model is asked and nothing is sent.
- **Three yeses on five sites.** The owner, the contractors and the tenant each keep their private terms on their own side. Offers are sealed: nobody haggles, and what moves is the time. A contractor gets the address and the apartment only when it is booked. No site is asked before the visitor presses Allow, and code checks every price, license and date (`accord/`).
- **The AI model is the visitor's:** any provider with an OpenAI-compatible API, and the API key goes from their browser straight to it. The site online also pays for a small trial model. The recorded run needs none.
- **A contractor?** On [the page for your own price list](https://mendby.pages.dev/price-list.html) an assistant reads a real city order into the lines you type, or declines it, and the page saves them as a `party.json` for the contractor template.
- **Yours to take,** under the MIT License: the [contractor template](parties/README.md#connect-a-contractor), the [Accord kit](kit/README.md) for agreements and receipts on your own site, and the [300 orders](data/readings/README.md) with their answer key.
- It is an agent site of the [Open Agentic Web](https://github.com/cognizant-ai-labs/agentic-web): an agent manifest, a network of agents that runs in the visitor's browser, linked partner sites, and one read that any other agent site may call (`open_violations`).

## What it does not do

- **A signature is a site's key, not a person.** A signature on the receipt shows that whoever holds a site's key gave that answer, with that date on it. It does not show that the site is a real business, that the key was not taken, or that the party would answer the same now. With its offer a contractor signs its price, times, how long a visit takes and when the work is finished, the line of its price list (its code, `small_carpentry`, not the name that people read, “Small carpentry”), its license number, the city's order, the borough and the deadline; it is not told the address. The tenant's page signs its yes and no for the times and the longest visit its yes covers, and nothing about the apartment or the violation. Nobody signs the address, the violation, the owner's terms or the license status: someone who edits a receipt can change them and the signatures still fit. When a visit is booked, the contractor picked gets the address, the apartment and the violation, and signs them in the booking together with the receipt's hash: a receipt edited after that no longer fits its booking. The receipt check looks up again, in this site's copies, the address, the place, the class and the city's date to correct the violation, the order that was priced and each contractor's license; the city's text, its status and the last day to report the correction it shows as the copy has them, not as the receipt says. If the copy has no such violation at that address, the check says that it could not compare. A receipt whose contractor signed no city order does not check out; one from before December 26, 2026, signed for a kind of work, is neither green nor red. An answer left off a receipt leaves no trace on it.
- **An assistant can read an order wrong or only in part.** The price is then for a part of what the city ordered, or for something else, and no signature shows it: the contractor signs the order and the line, not that the two belong together. So the board and the receipt check show the city's order next to the line, for the owner to compare. An order for two kinds of work is priced by the one named first. Of the 300 orders above the assistants got 22 wrong on at least one price list, 8 of them about fire-retardant material on a wall or a ceiling.
- **The tenant's page gives no list of hours.** It answers yes or no only for times that a contractor it knows offered today, for the next 14 days. The sample contractors give an offer to anyone, so a caller can learn its answers for a few times each day, and in time its usual hours.
- **One visit.** Mendby books one visit. An offer may need a second one on a later day: Mendby then books the first, checks the deadline and the license against the later day, and says on the board that the second visit is not agreed here. No sample offers that.
- **The owner's limit can be narrowed down.** It is not on the receipt, and no step sends it to a site. The receipt names only the offers within the limit, or no dearer than the one the owner chose, so it shows that the limit is at least the dearest price on it, and a contractor missing from it, or a tenant's answer for a time that no offer on it has, can hint at a price above the limit. In the open chat the visitor's AI provider can read the limit with the rest of the page's data.
- **With more than six times offered, the visit may not be the soonest.** The tenant is asked about six times at once, those that by the contractors' offers are done first. When two contractors offer the same time and the quicker one's visit is longer than the tenant's yes covers, the slower one's is picked, although at a time nobody asked about the work could be done sooner.
- **The city lists some buildings under another street or number.** For an address that the copy does not have, the page says so, and a button looks it up, without the apartment, with New York City's own address service, NYC GeoSearch. The page never asks that service by itself.
- **The penalty under a violation is the city's table, not a bill.** It gives the amounts for the violation's class, as HPD's page had them on December 27, 2026; Housing Court sets the penalty, and for class C it depends on the size of the building, which the copy does not have.
- **The sample contractors keep no bookings,** so the same hour can be booked twice. Their server works a booking out again each time and answers a direct request without the window. A real contractor's server would keep its own record.

## Run it in five minutes

You need Node 20.17 or later and nothing else.

```shell
git clone https://github.com/works-on-my-box/mendby
cd mendby
node site/build.mjs --out dist/site --runtime runtime --copy-url https://mendby-data.pages.dev/
node parties/build.mjs --out dist/parties --runtime runtime
```

The five sites run at five addresses. Start each one in a terminal of its own, or all in one, each command with `&` at its end (`kill %1 %2 %3 %4 %5` stops them):

```shell
node parties/serve.mjs dist/site --port 18080
node parties/serve.mjs dist/parties/larkspur --port 18081
node parties/serve.mjs dist/parties/thriftwell --port 18082
node parties/serve.mjs dist/parties/tenant-door --host ::1 --port 18083
node parties/serve.mjs dist/parties/tamarack --port 18084
```

Open http://127.0.0.1:18080/ (not `localhost`: the party sites answer this address only). Press one of the example addresses, then **Plan the repair** under a violation. For the three steps, connect an AI provider or paste an API key, and type your limit. With neither, the button on the first screen says **Watch the recorded run**: it goes through the same steps on the answers of December 26, 2026.

The violations come from the copy that the site online reads.

## Your own copy of the city's data

`copy/build_copy.py` (Python 3.9 or later and `curl`) reads two datasets of NYC Open Data and writes the files the page reads:

```shell
python3 -I copy/build_copy.py dist/copy-log dist/copy --full-copy dist/full-copy.json.gz
node site/build.mjs --out dist/site --runtime runtime --copy dist/copy
```

It takes a few minutes and writes about 54 MB to `dist/copy`. `dist/full-copy.json.gz` keeps all rows as the portal gave them.

The city's portal is often busy (the script then waits and asks again), and from some countries it answers HTTP 403. The copy online comes with its own `full-copy.json.gz`, so the same works without the portal:

```shell
mkdir -p dist
curl -f -o dist/full-copy.json.gz https://mendby-data.pages.dev/full-copy.json.gz
python3 -I copy/build_copy.py dist/copy-log dist/copy --from-copy dist/full-copy.json.gz
node site/build.mjs --out dist/site --runtime runtime --copy dist/copy
```

## The 300 orders, counted again

[`data/readings/`](data/readings/README.md) has the 300 orders, the rules that the answer key is marked by, the answer key, every answer of the assistants and the result. The history of the repository shows what came first: the price lists, then the orders and the rules, then the answer key, then a run.

```shell
node scenario/readings.mjs                              # 215 of 300 by word matching, and 278 by the assistants' recorded answers
OPENROUTER_API_KEY=... node scenario/readings.mjs       # the three assistants asked again: 900 model calls or a few more, about $0.30
```

An order counts only when its line is right on all three price lists. Without the answer key, or once a price list has changed, the script counts nothing.

## Tests

```shell
npm test
npm run scenario
```

`npm test` skips the tests that read the city's data without `dist/copy`, and those of `copy/` without Python. `npm run scenario` plays the three steps and the cases around them in a headless Chromium against a scripted model. It needs `dist/copy`, `playwright-core` and a Chromium (see [site/README.md](site/README.md), "Run locally"), and the five ports above, so stop the servers first.

The checks of the [agentic-web repository](https://github.com/cognizant-ai-labs/agentic-web) run against the running site. From a clone of it, with Node 22 or later and Chrome:

```shell
node conformance/check_site.mjs http://127.0.0.1:18080/ --local-site --scripted-only
```

Its `build_network.mjs --check`, on the built files, warns `No "cruse" block.` That is expected: the board draws the offers, the consent cards and the receipt, so the assistant generates no forms.

## Put it online

Six projects on Cloudflare Pages, on the free plan. The commands use [wrangler](https://developers.cloudflare.com/workers/wrangler/), which needs Node 22 or later and your Cloudflare login. Use project names of your own, and the addresses that wrangler prints for them, in every command below. Put your own `name`, `repoUrl`, `contact` and `email` into `site.config.json` first: the pages show them. (The tests expect the name Mendby.)

1. **Create the projects**, one per site:

   ```shell
   for project in mendby mendby-data sample-larkspur sample-tamarack sample-thriftwell sample-tenant-door; do
     npx wrangler pages project create "$project" --production-branch main --compatibility-date 2026-10-01
   done
   ```

   Leave Web Analytics off: the about page says that the site has no analytics service.

2. **The dated copy**, as built above, with the full copy next to it for those who rebuild it. Its `_headers` file lets the site read it from another address:

   ```shell
   cp dist/full-copy.json.gz dist/copy/
   npx wrangler pages deploy dist/copy --project-name mendby-data --branch main
   ```

   `.github/workflows/dated-copy.yml` then keeps it fresh: it looks for new data several times a day, builds, checks and deploys a new copy, and leaves the old one online when a check fails. In the repository's settings for Actions it needs the variables `COPY_PROJECT` (`mendby-data`) and `COPY_URL` (`https://mendby-data.pages.dev`) and the secrets `CLOUDFLARE_API_TOKEN` (permission: Cloudflare Pages, edit) and `CLOUDFLARE_ACCOUNT_ID`. The first run is by hand, on the Actions page.

3. **The party sites.** Their prices, calendars and door times in this repository are examples that anyone can read. Copy the file with the terms in each `parties/sites/<id>/private/` (`terms.json` or `door.json`) to a folder outside the repository, as `<folder>/<id>/`, and change every price, the working hours, the door times and the days off. Do not copy `key.json`: make each site's own signing key with `node parties/make-key.mjs ../mendby-private/<id>`. The example run is signed with the keys of our sites: record it again with `--party-keys` ([site/README.md](site/README.md)), or its receipt does not check out on your copy. Give the folder as `--private`; the build names what is still as in the examples. `--callers` lists the sites that may ask the tenant's page and open a contractor's booking window, the main site first:

   ```shell
   node parties/build.mjs --out dist/online-parties --runtime runtime \
     --callers https://mendby.pages.dev --private ../mendby-private
   (cd dist/online-parties/larkspur && npx wrangler pages deploy public --project-name sample-larkspur --branch main)
   (cd dist/online-parties/tamarack && npx wrangler pages deploy public --project-name sample-tamarack --branch main)
   (cd dist/online-parties/thriftwell && npx wrangler pages deploy public --project-name sample-thriftwell --branch main)
   (cd dist/online-parties/tenant-door && npx wrangler pages deploy public --project-name sample-tenant-door --branch main)
   ```

   Deploy from inside each site's folder: `functions/` next to `public/` is its server side.

4. **The main site**, with the addresses of the copy and of the party sites:

   ```shell
   node site/build.mjs --out dist/online --runtime runtime --copy-url https://mendby-data.pages.dev/ \
     --partners larkspur=https://sample-larkspur.pages.dev,tamarack=https://sample-tamarack.pages.dev,thriftwell=https://sample-thriftwell.pages.dev,tenant-door=https://sample-tenant-door.pages.dev \
     --site-model https://mendby.pages.dev/api/model
   npx wrangler pages secret put SITE_MODEL_KEY --project-name mendby
   (cd dist/online && npx wrangler pages deploy public --project-name mendby --branch main)
   ```

   `--site-model` is the trial model for visitors with no provider of their own. `SITE_MODEL_KEY` is an OpenRouter API key that pays for it: give that API key a daily limit of its own, which caps the spend. Leave out both, and the site runs on the visitor's own provider only. A limit for each visitor, and a count of visits, need a small database: see "The trial model" in [site/README.md](site/README.md).

## What is where

- [`site/`](site/README.md): the main site, the board and the three steps, the page for a contractor's own price list, the trial model.
- [`parties/`](parties/README.md): the sample contractors' and the tenant's sites, their build and the local server, and how to connect another contractor.
- [`kit/`](kit/README.md): the Accord kit, to make your own site a party in fifteen minutes and to check a receipt.
- `accord/`: the solver, the receipts and the check of the signatures on them. `copy/`: the dated copy. `data/`: the dictionaries, the recorded example run and the 300 orders with their answer key. `scenario/`: the runs in a browser.
- `runtime/`: the browser runtime of the agentic-web repository; [site/README.md](site/README.md) says which version and what is changed.

## License

Made by Oleg Naryzhnykh. [MIT](LICENSE), except `runtime/`, which comes from the [agentic-web repository](https://github.com/cognizant-ai-labs/agentic-web) under the [Apache License 2.0](runtime/LICENSE.txt). The violations and the licenses are public data of the City of New York ([wvxf-dwi5](https://data.cityofnewyork.us/d/wvxf-dwi5), [w7w3-xahh](https://data.cityofnewyork.us/d/w7w3-xahh)). Mendby is not affiliated with the City of New York, HPD or DCWP, and nothing here is legal advice.

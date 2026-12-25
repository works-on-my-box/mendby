# Mendby

Mendby gets a rental repair in New York City done before its legal deadline. Type an address and see the building's open housing violations, each with the days left to correct it. Pick one, and Mendby plans the visit: contractors' sites give sealed offers, the tenant's page says yes or no to exact times, and plain code picks the earliest visit that finishes the work and fits the owner's limit, the deadline, a valid license and the tenant's yes. The visit is confirmed in the contractor's own window and ends in a receipt: anyone can check that the visit follows from the answers on it, and that the contractors' sites and the tenant's page signed those answers.

The site: https://mendby.pages.dev

- **Three yeses on five sites.** The owner, the contractors and the tenant each keep their private terms on their own side. The assistant carries questions and answers between the sites, and asks another site only after the visitor presses Allow. It never decides: prices, licenses and dates are checked by code (`accord/`). Above the board the page lists the three sides and opens each one's site in a new tab.
- **Real:** the violations, their deadlines and statuses, and the city's register of contractor licenses, from a dated copy of NYC Open Data. **Sample:** the three contractors, the tenant and their licenses, until real contractors connect their sites ([how a contractor connects](parties/README.md#connect-a-contractor)).
- **The AI model is the visitor's:** any provider, with a key that goes from their browser straight to that provider. The site online also has a small trial model that it pays for. The example run on the board needs no model at all.
- It is an agent site of the [Open Agentic Web](https://github.com/cognizant-ai-labs/agentic-web): an agent manifest, a network of agents that runs in the visitor's browser, linked partner sites, and one read that any other agent site may call (`open_violations`).

## What it does not do

- **A signature is a site's key, not a person.** Each contractor's site and the tenant's page sign their answers, and the receipt carries the signatures. A signature shows that whoever holds a site's key gave that answer, with that date on it. It does not show that the site is a real business, that the key was not taken, that the date is the day it signed, or that the party would answer the same now. With its offer a contractor signs its price, its times, how long a visit takes and when the work is finished, its license number, the kind of work, the borough and the deadline; it is not told the address. The tenant's page signs its yes and no for the times and the longest visit its yes covers, and nothing about the apartment or the violation. Nobody signs the address, the violation, the owner's terms or the license status: someone who edits a receipt can change them and the signatures still fit. When a visit is booked, the contractor picked gets the address, the apartment and the violation, and signs them in the booking together with the receipt's hash: a receipt edited after that no longer fits its booking. An answer left off a receipt leaves no trace on it.
- **The tenant's page answers a caller that brings a contractor's signed list of times.** It says yes or no only for times in a list signed by a contractor it knows, and keeps no count of requests. The sample contractors give an offer to anyone, so a caller can still learn the tenant's answer for the times they offer, a few each day; asked day after day, these add up to its usual hours.
- **It agrees a single visit.** A contractor whose work needs a later visit too says so in its offer, and Mendby does not take that offer. The deadline is compared with the day the work is finished, and the tenant's yes counts only for a visit no longer than the tenant's page signed.
- **The owner's limit can be narrowed down.** It is not on the receipt and the steps never send it to a partner. The receipt names only the offers within the limit, so it shows that the limit is at least the dearest price on it, and an asked contractor that is missing from it can hint that its price was above the limit. So can the tenant's answer for a time that no offer on the receipt has: the tenant's page signs all its answers at once, and they stay whole when the owner lowers the limit after them. The visitor's AI provider reads the limit with the rest of the page's data.
- **The sample contractors keep no bookings.** Their server works a booking out again each time and answers a direct request without the window. The window is where the site sends the visitor to confirm; a real contractor's server would keep its own record.

## Run it in five minutes

You need Node 20.17 or later. There is nothing to install.

```shell
git clone https://github.com/works-on-my-box/mendby
cd mendby
node site/build.mjs --out dist/site --runtime runtime --copy-url https://mendby-data.pages.dev/
node parties/build.mjs --out dist/parties --runtime runtime
```

The five sites run at five addresses, as they do online. Start each one in a terminal of its own, or all in one, each command with `&` at its end (`kill %1 %2 %3 %4 %5` stops them):

```shell
node parties/serve.mjs dist/site --port 18080
node parties/serve.mjs dist/parties/larkspur --port 18081
node parties/serve.mjs dist/parties/thriftwell --port 18082
node parties/serve.mjs dist/parties/tenant-door --host ::1 --port 18083
node parties/serve.mjs dist/parties/tamarack --port 18084
```

Open http://127.0.0.1:18080/ (not `localhost`: the party sites answer this address only). Press one of the example addresses, then **Plan the repair** under a violation. To run the three steps, connect an AI provider or paste a key, and type your limit for the repair: the field starts empty, and step 1 asks nobody without it. **See an example run** plays a recorded one, for another building, without any.

The violations come from the same dated copy the site online reads. To work without that address, build your own copy.

## Your own copy of the city's data

`copy/build_copy.py` (Python 3.9 or later and `curl`) reads two datasets of NYC Open Data and writes the files the page reads:

```shell
python3 -I copy/build_copy.py dist/copy-log dist/copy --full-copy dist/full-copy.json.gz
node site/build.mjs --out dist/site --runtime runtime --copy dist/copy
```

It takes a few minutes and writes about 54 MB to `dist/copy`. `dist/full-copy.json.gz` keeps all rows as the portal gave them; `--from-copy` rebuilds `dist/copy` from it without any request.

The city's portal is often busy, and the script then waits and asks again; from some countries the portal answers HTTP 403. The copy online comes with its own `full-copy.json.gz`, so the same can be done without the portal:

```shell
mkdir -p dist
curl -f -o dist/full-copy.json.gz https://mendby-data.pages.dev/full-copy.json.gz
python3 -I copy/build_copy.py dist/copy-log dist/copy --from-copy dist/full-copy.json.gz
node site/build.mjs --out dist/site --runtime runtime --copy dist/copy
```

## Tests

```shell
npm test
npm run scenario
```

`npm test` needs nothing else; the tests that read the city's data are skipped without `dist/copy`, and those of `copy/` without Python. `npm run scenario` plays the three steps and the cases around them in a headless Chromium against a scripted model, at no cost. It needs `dist/copy`, `playwright-core` and a Chromium (see [site/README.md](site/README.md), "Run locally"), and the five ports above, so stop the servers first.

The checks of the [agentic-web repository](https://github.com/cognizant-ai-labs/agentic-web) run against the running site too. From a clone of that repository:

```shell
node conformance/check_site.mjs http://127.0.0.1:18080/ --local-site --scripted-only
```

Its `build_network.mjs --check`, on the built files, warns `No "cruse" block. The render_cruse tool and generative UI context will be off.` That is expected: the board draws the offers, the consent cards and the receipt itself, so the assistant generates no forms.

## Put it online

Six projects on Cloudflare Pages, all on the free plan. The commands use [wrangler](https://developers.cloudflare.com/workers/wrangler/), which needs Node 22 or later and your Cloudflare login. Use project names of your own, and their addresses in every command below; when a name is taken, Cloudflare gives the project another address, which wrangler prints. Put your own `name`, `repoUrl`, `contact` and `email` into `site.config.json` first: the pages show them. (The tests expect the name Mendby.)

1. **Create the projects**, one per site:

   ```shell
   for project in mendby mendby-data sample-larkspur sample-tamarack sample-thriftwell sample-tenant-door; do
     npx wrangler pages project create "$project" --production-branch main --compatibility-date 2026-10-01
   done
   ```

   Leave Web Analytics off: the about page says that the site has no analytics.

2. **The dated copy**, as built above, with the full copy next to it for those who rebuild it. Its `_headers` file lets the site read it from another address:

   ```shell
   cp dist/full-copy.json.gz dist/copy/
   npx wrangler pages deploy dist/copy --project-name mendby-data --branch main
   ```

   `.github/workflows/dated-copy.yml` then keeps it fresh: it looks for new data several times a day, builds, checks and deploys a new copy, and leaves the old one online when a check fails. In the repository's settings for Actions it needs the variables `COPY_PROJECT` (`mendby-data`) and `COPY_URL` (`https://mendby-data.pages.dev`) and the secrets `CLOUDFLARE_API_TOKEN` (permission: Cloudflare Pages, edit) and `CLOUDFLARE_ACCOUNT_ID`. The first run is by hand, on the Actions page.

3. **The party sites.** Their prices, calendars and door times in this repository are examples that anyone can read. Copy the file with the terms in each `parties/sites/<id>/private/` (`terms.json` or `door.json`) to a folder outside the repository, as `<folder>/<id>/`, and change every price, the working hours, the door times and the days off. Do not copy `key.json`: make each site's own signing key with `node parties/make-key.mjs ../mendby-private/<id>`. The example run is signed with the keys of our sites: record it again with `--party-keys` ([site/README.md](site/README.md)), or its receipt does not check out on your copy. Give the folder as `--private`; the build names what is still as in the examples. `--callers` lists the sites that may ask them, the main site first:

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

   `--site-model` is the trial model for visitors with no provider of their own. `SITE_MODEL_KEY` is an OpenRouter key that pays for it: give that key a daily limit of its own, because the limit is what caps the spend. Leave out both, and the site runs on the visitor's own provider only.

## What is where

- [`site/`](site/README.md): the main site, the board and the three steps, the trial model.
- [`parties/`](parties/README.md): the sample contractors' and the tenant's sites, their build and the local server, and how to connect another contractor.
- [`kit/`](kit/README.md): the Accord kit, to make your own site a party in fifteen minutes and to check a receipt.
- `accord/`: the solver, the receipts and the check of the signatures on them. `copy/`: the dated copy. `data/`: the dictionaries and the recorded example run. `scenario/`: the runs in a browser.
- `runtime/`: the browser runtime of the agentic-web repository; [site/README.md](site/README.md) says which version and what is changed.

## License

[MIT](LICENSE), except `runtime/`, which comes from the [agentic-web repository](https://github.com/cognizant-ai-labs/agentic-web) under the [Apache License 2.0](runtime/LICENSE.txt). The violations and the licenses are public data of the City of New York ([wvxf-dwi5](https://data.cityofnewyork.us/d/wvxf-dwi5), [w7w3-xahh](https://data.cityofnewyork.us/d/w7w3-xahh)). Mendby is not affiliated with the City of New York, HPD or DCWP, and nothing here is legal advice.

# Mendby

Mendby agrees the visit for a rental repair in New York City before the repair's legal deadline. Type an address and see the building's open housing violations, each with the days left to correct it. Pick one and plan the visit: the assistant on each contractor's site reads the city's order into that contractor's own price list, the site's server signs its price for that order, the tenant's page reads a note in the tenant's own words and says yes or no to exact times, and plain code picks the earliest visit within the owner's limit, the deadline, a valid license and the tenant's yes. You compare the city's words with what the contractor read them as, confirm in the contractor's own window and get a receipt that anyone can check.

The site: https://mendby.pages.dev

![The first screen: a real order of the city, the three contractors and the tenant's door that it goes to, and the button that runs it](docs/first-screen.jpg)

**How well does it read?** Of 300 city orders, drawn at random from the 63,700 that a visit could be planned for on December 26, 2026, the assistants on the three contractors' sites put **278** on the right line of all three price lists. Plain word matching did it for **215**. The answer key, with the right lines of every order, was written before any run; the assistants ran on Qwen3.8 Flash, each question asked once. The orders, the answer key, every answer and the script are in [`data/readings/`](data/readings/README.md).

**And a tenant's note?** 120 notes in six languages, written for this test: the door answers were right for **595 of 600** times. They are not from real tenants. Plain word matching, which knows only English words, was right for 325. This is the [second set](data/door-notes-2/rules.md). The [first](data/door-notes/rules.md) missed the mark that was set before any note was written: it had 586 right, but 11 times a yes to a shut door, and no more than 6 are allowed. After it the page's code and the instructions to its model were corrected, and new schedules and new notes were written; the second set has 4 such yeses.

**And a command hidden in an order?** In 19 live runs of the first step no price, kind of work or date changed; in 2 of them one contractor gave no price. The texts and every run are in [`data/injected-orders/`](data/injected-orders/README.md).

![The end of a live run: booked, with the owner's limit, the contractor and the tenant's door ticked, and the count of what has left the page](docs/booked.jpg)

- **See it in about two minutes.** **Run this order live** on the first screen takes one real order of the city to the three contractors' sites and the tenant's page, on the site's trial model and with no API key of yours. The page asks the contractors, and then the tenant's page once an offer fits; with a limit typed for you, which you can change, you press **Allow** for the three contractors and for the tenant's page, answer for the tenant, say how long a visit may take, and book, or stop before that. On a computer Allow opens the tenant's own window, and **Book this visit** the contractor's; on a phone a card does. The list **What has left this page** names each request, the site it went to and what came back, and ends with `Not sent to any site: your limit.`
- **Why an AI model.** The city and every contractor name the same work in words of their own ([one order and three price lists](parties/README.md#an-order-and-three-price-lists)). The assistant on each contractor's own site reads the city's order and chooses the line of that contractor's list, or declines. The contractor's server puts its price on that line and signs it for that very order; a request with no city order gets a price with no signature. The tenant's page has a model write the tenant's note down as a timetable; the tenant says whether that is right, and code answers each time by it.
- **Real:** the violations, their deadlines and statuses, and the city's register of contractor licenses, from a dated copy of NYC Open Data. **Sample:** the three contractors, the tenant and their licenses, until real contractors connect their sites ([how a contractor connects](parties/README.md#connect-a-contractor)). **Recorded:** a run of the example order with test prices and hours, not those of the sites online; answers of December 31, 2026. It plays on the same screen, marked Recording, when you press a link to it or when the trial model's share for the day is used up; no model is asked and nothing is sent.
- **Each side answers for itself.** The owner, the contractors and the tenant each keep their private terms on their own side. The tenant's words go to the tenant's page and its model alone: the owner gets a signed yes or no and how long a visit may take. Offers are sealed: nobody haggles, and what moves is the time. Mendby sends a contractor the address and the apartment only when it is booked; the city's orders are public, though, and [most of them lead to one building](docs/limits.md). No site is asked before the visitor presses Allow, and code checks every price, license and date (`accord/`).
- **The AI model is the visitor's:** any provider with an OpenAI-compatible API, and the API key goes from their browser straight to it. The site online also pays for a small trial model, and the tenant's page always reads notes on one of its own.
- **What it does not do:** a signature is a site's key, not a person; an assistant can read an order or a note wrong; one visit is booked, not a second one; the samples keep no bookings. [All of it, in full](docs/limits.md).
- **A contractor?** On [the page for your own price list](https://mendby.pages.dev/price-list.html) an assistant reads a real city order into the lines you type, or declines it, and the page saves them as a `party.json` for the contractor template.
- **Yours to take,** under the MIT License: the [contractor template](parties/README.md#connect-a-contractor), the [Accord kit](kit/README.md) and the [300 orders](data/readings/README.md) with their answer key.
- It is an agent site of the [Open Agentic Web](https://github.com/cognizant-ai-labs/agentic-web): an agent manifest, a network of agents that runs in the visitor's browser, linked partner sites, and one read that any other agent site may call (`open_violations`).

## Run it in five minutes

You need Node 20.17 or later and nothing else.

```shell
git clone https://github.com/works-on-my-box/mendby
cd mendby
node site/build.mjs --out dist/site --runtime runtime --copy-url https://mendby-data.pages.dev/
node parties/build.mjs --out dist/parties --runtime runtime
```

The five sites run at five addresses. Start each in a terminal of its own, or end each command with `&` (`kill %1 %2 %3 %4 %5` stops them):

```shell
node parties/serve.mjs dist/site --port 18080
node parties/serve.mjs dist/parties/larkspur --port 18081
node parties/serve.mjs dist/parties/thriftwell --port 18082
node parties/serve.mjs dist/parties/tenant-door --host ::1 --port 18083
node parties/serve.mjs dist/parties/tamarack --port 18084
```

Open http://127.0.0.1:18080/ (not `localhost`: the party sites answer this address only). Press one of the example addresses, then **Plan the repair** under a violation. For the three steps, connect an AI provider or paste an API key, and type your limit. With neither, the button on the first screen says **Watch the recorded run**: it goes through the same steps on the answers of December 31, 2026.

## What is where

- [`docs/`](docs/limits.md): [what it does not do](docs/limits.md), [the counts again, and the tests](docs/checks.md) (`npm test`), [your own copy of the city's data](docs/city-data.md), [put it online](docs/put-online.md).
- [`site/`](site/README.md): the main site, the board and the three steps, the page for a contractor's own price list, the trial model.
- [`parties/`](parties/README.md): the sample contractors' and the tenant's sites, their build and the local server, and how to connect another contractor.
- [`kit/`](kit/README.md): the Accord kit: its sample party runs in fifteen minutes, and it checks a receipt. A contractor's site [takes more](parties/README.md#connect-a-contractor).
- `accord/`: the solver, the receipts and the check of the signatures on them. `copy/`: the dated copy. `data/`: the dictionaries, the recorded example run, the 300 orders and the two sets of door notes, each with an answer key. `scenario/`: the runs in a browser.
- `runtime/`: the browser runtime of the agentic-web repository; [site/README.md](site/README.md) says which version and what is changed.

## License

Made by Oleg Naryzhnykh. [MIT](LICENSE), except:

- `runtime/`, from the [agentic-web repository](https://github.com/cognizant-ai-labs/agentic-web), under the [Apache License 2.0](runtime/LICENSE.txt). Its `generated/agent-runner.bundle.js` holds OpenAI's client (Apache 2.0), LangChain, LangSmith and Zod (MIT) and smaller libraries (MIT, ISC, BSD): [each by name](docs/licenses.md).
- the typeface Overpass, under the [SIL Open Font License](site/public/fonts/OFL-Overpass.txt).
- the violations ([wvxf-dwi5](https://data.cityofnewyork.us/d/wvxf-dwi5)) and the contractor licenses ([w7w3-xahh](https://data.cityofnewyork.us/d/w7w3-xahh)), public data of the City of New York, which says: “[There are no restrictions on the use of Open Data](https://www.nyc.gov/opendata/get-started/FAQs).” Its address service, NYC GeoSearch, names no terms.

The AI services have [terms of their own](docs/licenses.md#the-services). Mendby is not affiliated with the City of New York, HPD or DCWP, and nothing here is legal advice.

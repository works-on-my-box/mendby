# Counted again, and the tests

Every command runs in the root of the repository.

## The 300 orders, counted again

[`data/readings/`](../data/readings/README.md) has the 300 orders, the rules that the answer key is marked by, the answer key, every answer of the assistants and the result. The history of the repository shows what came first: the price lists, then the orders and the rules, then the answer key, then a run.

```shell
node scenario/readings.mjs                              # 215 of 300 by word matching, and 278 by the assistants' recorded answers
OPENROUTER_API_KEY=... node scenario/readings.mjs       # the three assistants asked again: 900 model calls or a few more, about $0.30
```

An order counts only when its line is right on all three price lists. Without the answer key, or once a price list has changed, the script counts nothing.

## The tenant's notes, counted again

The [first set](../data/door-notes/rules.md) of 120 notes has the rules, and the mark that was set before any note was written: at least 570 of the 600 answers right and no more than 6 of them a yes to a shut door. It did not reach it. The [second set](../data/door-notes-2/rules.md), new schedules and new notes after the page was corrected, is the one whose number is given out.

```shell
node scenario/door-notes.mjs --data data/door-notes-2       # 325 of 600 by plain English words, and 595 by the page's recorded answers
node scenario/door-notes.mjs                                # the first set: 311, and 586 with 11 times a yes to a shut door
OPENROUTER_API_KEY=... node scenario/door-notes.mjs --data data/door-notes-2    # the page asked again: 120 model calls, about $0.02
```

## Tests

```shell
npm test
npm run scenario
```

`npm test` skips the tests that read the city's data without `dist/copy`, and those of `copy/` without Python. `npm run scenario` plays the three steps and the cases around them in a headless Chromium against a scripted model. It needs `dist/copy`, `playwright-core` and a Chromium (see [site/README.md](../site/README.md), "Run locally"), and the five ports of [the local run](../README.md#run-it-in-five-minutes), so stop the servers first.

`node scenario/any-site.mjs` plays the page that asks a site on no list against sites that mean harm: one tries to move the page or to open a window from its frame, one offers an action that orders something, others want their own code, another server or an endless run. Its last cases are of the check that the page offers before a request, with a stand-in for Agent Customs: nothing goes out before Allow, the address goes alone, and an answer that is late, long, HTML or no verdict at all is text or a line that says so. It takes about a minute and ports of its own, and needs no `dist/copy`.

The checks of the [agentic-web repository](https://github.com/cognizant-ai-labs/agentic-web) run against the running site. From a clone of it, with Node 22 or later and Chrome:

```shell
node conformance/check_site.mjs http://127.0.0.1:18080/ --local-site --scripted-only
```

Its `build_network.mjs --check`, on the built files, warns twice, and both are expected. `No "cruse" block.`: the board draws the offers, the consent cards and the receipt, so the assistant generates no forms. `partner_rules differs from templates/network.hocon.`: the template's agent reads a partner's link with an action of the page, while the two agents here that ask the partners have no such action, so that they cannot read the owner's limit; the links stand in their rules.

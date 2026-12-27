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

The checks of the [agentic-web repository](https://github.com/cognizant-ai-labs/agentic-web) run against the running site. From a clone of it, with Node 22 or later and Chrome:

```shell
node conformance/check_site.mjs http://127.0.0.1:18080/ --local-site --scripted-only
```

Its `build_network.mjs --check`, on the built files, warns `No "cruse" block.` That is expected: the board draws the offers, the consent cards and the receipt, so the assistant generates no forms.

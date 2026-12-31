# 300 city orders, read into three price lists

How often does an order of the city end up on the right line of a contractor's price list? Here are 300 orders drawn at random, the key with the right lines, and the rules it is marked by. [`scenario/readings.mjs`](../../scenario/readings.mjs) counts two readers on them: plain word matching, and the assistants on the three sample contractors' sites. An order counts only when the line is right on all three price lists.

```shell
node scenario/readings.mjs                              # word matching
OPENROUTER_API_KEY=... node scenario/readings.mjs       # the assistants too: 900 model calls or a few more, about $0.30
```

| Dec 26, 2026, New York time | All three price lists right | Larkspur | Tamarack | Thriftwell |
|---|---|---|---|---|
| Word matching | **215** of 300 | 269 | 259 | 229 |
| The three assistants, on `qwen/qwen3.8-flash` | **278** of 300 | 287 | 295 | 290 |

One run, each question asked once. The assistants alone got 73 orders right, word matching alone got 10. Of the 22 orders the assistants got wrong, 8 are about fire-retardant material on a wall or a ceiling: the key counts it as plaster or drywall, and at least one assistant turned it down. That is the strict reading of an order that names a property and not the material, on which the rules are silent; by the softer one, under which a contractor whose note names plaster and drywall may turn it down, it would be 282 of 300 ([what the rules do not say](rules.md#two-things-these-rules-do-not-say)). 254 of the 300 orders differ in their words; counted once each, it is 171 against 233.

| File | What it is |
|---|---|
| `sample-300.json` | The orders, in the order they were drawn. |
| `rules.md` | How the key is marked. |
| `key-300.json` | The right lines of every order. |
| `result.json` | Both counts and every wrong answer. |
| `answers.jsonl` | Every answer of the assistants. |

The files come in this order, each in a commit of its own time: the price lists, the sample and the rules, the key, a run. The script runs nothing before there is a key, word matching neither, and nothing when the sample or a price list has changed since the key was written.

## The sample

Drawn from every violation of the dated copy that a visit could be planned for on the copy's day, each with the same chance, by a seed that is in the script and in the file. Left out is only a violation whose text gives no order of its own (`withoutOrderOfTheirOwn`): the contractors get "General repair in an apartment" for it. An order may be there twice in the same words, as the city writes many alike.

`drawnFrom` is how many there were, and `drawnFromSha256` is the hash of them all, a line `<id><tab><order>` each, sorted by the violation's number. `node scenario/readings.mjs --draw` on the same copy draws the same 300 and says so.

```json
{ "id": "<the violation's number>", "borough": "BRONX", "correctBy": "2027-02-05", "order": "<the city's order as the contractors get it>" }
```

## The key

```json
{ "id": "<the violation's number>", "larkspur": ["floors_tiles"], "tamarack": ["flooring", "walls_ceilings"], "thriftwell": ["decline"], "differ": ["tamarack"], "why": ["..."] }
```

- For each contractor, a list of the lines that are right, by their codes in its `party.json`. Mostly one; any of them counts. Never empty.
- `decline` is an answer too: the job is on none of the lines. Each contractor has a word of its own for that (`decline` in its `party.json`); here it is the same word for all three.
- `why` is there where the answer is not plain, and always where more than one line is right.
- The key joins two markings, each made from the rules alone. `differ` names the price lists on which they gave different answers: there, the answers of both are right. At the top, `pairs` and `differ` count them.
- `sampleSha256` and `priceListsSha256` tie the key to the sample and to the names and notes of the price lists as they were when it was written.

A marking has the same rows, without `differ` and with `why` as one text, in `{ "orders": [...] }`. `node scenario/readings.mjs --join <marking> <marking>` checks both against the sample and writes the key.

## How an answer counts

The assistants are asked as in step 1 on the board, by the site's own code; the script's head says how. An answer that names no line of the price list, another borough or another date counts as the site counts it: no offer, so not right. When the provider refuses a call or its answer breaks off, that is no answer: the pair is asked again.

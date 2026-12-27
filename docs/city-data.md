# Your own copy of the city's data

Every command runs in the root of the repository.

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

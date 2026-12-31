# Put it online

Every command runs in the root of the repository.

Six projects on Cloudflare Pages, on the free plan. The commands use [wrangler](https://developers.cloudflare.com/workers/wrangler/), which needs Node 22 or later and your Cloudflare login. Use project names of your own, and the addresses that wrangler prints for them, in every command below. Put your own `name`, `repoUrl`, `contact` and `email` into `site.config.json` first: the pages show them. (The tests expect the name Mendby.)

1. **Create the projects**, one per site:

   ```shell
   for project in mendby mendby-data sample-larkspur sample-tamarack sample-thriftwell sample-tenant-door; do
     npx wrangler pages project create "$project" --production-branch main --compatibility-date 2026-10-01
   done
   ```

   Leave Web Analytics off: the about page says that the site has no analytics service.

2. **The dated copy**, built as in [Your own copy of the city's data](city-data.md), with the full copy next to it for those who rebuild it. Its `_headers` file lets the site read it from another address:

   ```shell
   cp dist/full-copy.json.gz dist/copy/
   npx wrangler pages deploy dist/copy --project-name mendby-data --branch main
   ```

   `.github/workflows/dated-copy.yml` then keeps it fresh: it looks for new data several times a day, builds, checks and deploys a new copy, and leaves the old one online when a check fails. In the repository's settings for Actions it needs the variables `COPY_PROJECT` (`mendby-data`) and `COPY_URL` (`https://mendby-data.pages.dev`) and the secrets `CLOUDFLARE_API_TOKEN` (permission: Cloudflare Pages, edit) and `CLOUDFLARE_ACCOUNT_ID`. The first run is by hand, on the Actions page.

3. **The party sites.** Their prices, calendars and door times in this repository are examples that anyone can read. Copy the file with the terms in each `parties/sites/<id>/private/` (`terms.json` or `door.json`) to a folder outside the repository, as `<folder>/<id>/`, and change every price, the working hours, the door times and the days off. Do not copy `key.json`: make each site's own signing key with `node parties/make-key.mjs ../mendby-private/<id>`. The example run is signed with the keys of our sites: record it again with `--party-keys` ([site/README.md](../site/README.md)), or its receipt does not check out on your copy. Give the folder as `--private`; the build names what is still as in the examples. `--callers` lists the sites that may ask the tenant's page and open a contractor's booking window, the main site first:

   ```shell
   node parties/build.mjs --out dist/online-parties --runtime runtime \
     --callers https://mendby.pages.dev --private ../mendby-private
   (cd dist/online-parties/larkspur && npx wrangler pages deploy public --project-name sample-larkspur --branch main)
   (cd dist/online-parties/tamarack && npx wrangler pages deploy public --project-name sample-tamarack --branch main)
   (cd dist/online-parties/thriftwell && npx wrangler pages deploy public --project-name sample-thriftwell --branch main)
   (cd dist/online-parties/tenant-door && npx wrangler pages deploy public --project-name sample-tenant-door --branch main)
   ```

   Deploy from inside each site's folder: `functions/` next to `public/` is its server side.

   The tenant's page reads notes with an API key of its own: `npx wrangler pages secret put SITE_MODEL_KEY --project-name sample-tenant-door`, before its deploy. Without one it opens only its example notes, by a recorded reading. A limit for each visitor needs a small database here, too: see "Build, run, test" in [parties/README.md](../parties/README.md#build-run-test).

4. **The main site**, with the addresses of the copy and of the party sites:

   ```shell
   node site/build.mjs --out dist/online --runtime runtime --copy-url https://mendby-data.pages.dev/ \
     --partners larkspur=https://sample-larkspur.pages.dev,tamarack=https://sample-tamarack.pages.dev,thriftwell=https://sample-thriftwell.pages.dev,tenant-door=https://sample-tenant-door.pages.dev \
     --site-model https://mendby.pages.dev/api/model
   npx wrangler pages secret put SITE_MODEL_KEY --project-name mendby
   (cd dist/online && npx wrangler pages deploy public --project-name mendby --branch main)
   ```

   `--site-model` is the trial model for visitors with no provider of their own. `SITE_MODEL_KEY` is an OpenRouter API key that pays for it: give that API key a daily limit of its own, which caps the spend. Leave out both, and the site runs on the visitor's own provider only. A limit for each visitor, and a count of visits, need a small database: see "The trial model" in [site/README.md](../site/README.md).

5. **A site that is on no list**, for the page [Ask any contractor's site](https://mendby.pages.dev/any-site), and a second key for it. `parties/outside/build.mjs` makes the site from the contractor template, with a signing key of its own; keep that `key.json` (`<folder>/clone/parties/sites/fernhill/private/`) outside the repository and give its folder as `--key` in later builds:

   ```shell
   npx wrangler pages project create sample-fernhill --production-branch main --compatibility-date 2026-10-01
   node parties/outside/build.mjs dist/outside --callers https://mendby.pages.dev --tenant https://sample-tenant-door.pages.dev
   (cd dist/outside/fernhill && npx wrangler pages deploy public --project-name sample-fernhill --branch main)
   npx wrangler pages secret put OUTSIDE_MODEL_KEY --project-name mendby
   ```

   `OUTSIDE_MODEL_KEY` is a second OpenRouter API key with a small daily limit of its own: it pays for the assistants of outside sites when a visitor has no provider, and never for the site's own. A secret works from the next deploy of the main site on. Without it that page asks visitors for their own provider. With another address of the sample, build the main site with `--outside-sample https://<address>`.

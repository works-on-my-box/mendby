# Licenses and terms

Mendby is under the [MIT License](../LICENSE). This page names what is not its own: the parts of this repository that other people made, the city's data and the services that the site uses. The terms linked here are as they stood on January 1, 2027.

## In this repository

| What | Where | License |
|---|---|---|
| The browser runtime of the [agentic-web repository](https://github.com/cognizant-ai-labs/agentic-web) | `runtime/` | [Apache License 2.0](../runtime/LICENSE.txt); [site/README.md](../site/README.md) says which version and what is changed |
| The typefaces [Overpass and Overpass Mono](https://github.com/RedHatOfficial/Overpass) | `site/public/fonts/`, `parties/templates/shared/public/fonts/` | [SIL Open Font License 1.1](../site/public/fonts/OFL-Overpass.txt), next to the files in both folders |
| The city's records in the 300 orders, in the orders with planted commands and in the recorded run | `data/readings/`, `data/injected-orders/`, `data/example-run.json` | the city's data, [below](#the-citys-data) |
| What the city means by each status of a violation, in its own words | `data/status-map.json` | quoted from HPD's [Violation Status glossary](https://www.nyc.gov/assets/hpd/downloads/pdfs/services/hpdonline-violation-statuses-glossary.pdf), file of June 25, 2025; a page of the city and not Open Data, under the [terms of use of nyc.gov](https://www.nyc.gov/main/terms-of-use) |

### The libraries in `runtime/generated/agent-runner.bundle.js`

This file came with the runtime as it is, already built, and the agentic-web repository has no list of what is in it. The main site never loads it, and the contractors' and the tenant's sites only when `?runner=langchain` is put in their address.

The list below was made by building `runtime/langchain-runner.mjs` again from the npm packages of November 9, 2026. The versions of openai, langsmith, zod and js-sha256 stand in the file itself and are the same there. Of the others the file does not say the version, so none is given.

| Library | License | Copyright |
|---|---|---|
| [openai](https://github.com/openai/openai-node) 7.53.0 | Apache License 2.0 | OpenAI |
| [@langchain/core and @langchain/openai](https://github.com/langchain-ai/langchainjs) | MIT | LangChain, Inc. |
| [langsmith](https://github.com/langchain-ai/langsmith-sdk) 0.11.8 | MIT | 2026 langChain |
| [zod](https://github.com/colinhacks/zod) 4.6.7 | MIT | 2025 Colin McDonnell |
| [@cfworker/json-schema](https://github.com/cfworker/cfworker) | MIT | 2020 Jeremy Danyow |
| [js-tiktoken](https://github.com/dqbd/tiktoken) | MIT | 2022 OpenAI, Shantanu Jain |
| [base64-js](https://github.com/beatgammit/base64-js) | MIT | 2014 Jameson Little |
| [eventemitter3](https://github.com/primus/eventemitter3) | MIT | 2014 Arnout Kazemier |
| [p-queue](https://github.com/sindresorhus/p-queue), [p-timeout](https://github.com/sindresorhus/p-timeout), [p-finally](https://github.com/sindresorhus/p-finally) | MIT | Sindre Sorhus |

Some of these packages have copies of other libraries in them:

| Library | License | Copyright |
|---|---|---|
| [fast-json-patch](https://github.com/Starcounter-Jack/JSON-Patch) | MIT | 2013, 2014, 2020 Joachim Wester |
| [js-sha256](https://github.com/emn178/js-sha256) 0.11.1 | MIT | 2014-2025 Chen, Yi-Cyuan |
| [uuid](https://github.com/uuidjs/uuid) | MIT | 2010-2020 Robert Kieffer and other contributors |
| [p-retry](https://github.com/sindresorhus/p-retry), [is-network-error](https://github.com/sindresorhus/is-network-error) | MIT | Sindre Sorhus |
| [fast-safe-stringify](https://github.com/davidmarkclements/fast-safe-stringify) | MIT | 2016 David Mark Clements; 2017 David Mark Clements and Matteo Collina; 2018 David Mark Clements, Matteo Collina and Ruben Bridgewater |
| [partial-json-parser](https://github.com/promplate/partial-json-parser-js) | MIT | 2023 Promplate Dev Team |
| [zod-to-json-schema](https://github.com/StefanTerdell/zod-to-json-schema) | ISC | 2020 Stefan Terdell |
| [sax](https://github.com/isaacs/sax-js) | ISC; its `String.fromCodePoint` MIT | 2010-2023 Isaac Z. Schlueter and Contributors; 2010-2023 Mathias Bynens |
| [qs](https://github.com/puruvj/neoqs), as changed by neoqs | BSD 3-Clause | 2014 Nathan LaFreniere and other contributors |
| xxhash, as in langsmith | BSD 2-Clause | 2019 i404788 |

The texts of these licenses are [at the end of this page](#the-texts).

## The city's data

- **Violations** ([wvxf-dwi5](https://data.cityofnewyork.us/d/wvxf-dwi5)) and **contractor licenses** ([w7w3-xahh](https://data.cityofnewyork.us/d/w7w3-xahh)) are public data of the City of New York, from NYC Open Data. The city answers the question about restrictions so: “Open Data belongs to all New Yorkers. There are no restrictions on the use of Open Data.” ([its answers](https://www.nyc.gov/opendata/get-started/FAQs)). What is on the city's pages comes “as is”, without warranties ([terms of use](https://www.nyc.gov/main/terms-of-use)).
- **The dated copy** is open in turn: [your own copy](city-data.md) says how to make it and where its rows are.
- **NYC GeoSearch**, the address service of the Department of City Planning, is asked only when a visitor presses the button for it. [Its pages](https://geosearch.planninglabs.nyc/docs/) name no terms of use.

## The services

| Service | What for | Terms |
|---|---|---|
| Otari, by Mozilla AI | the visitor's own AI account | [Terms of Service](https://otari.ai/terms) |
| OpenRouter | the visitor's own AI account, and the site's trial model | [Terms of Service](https://openrouter.ai/terms) |
| Qwen3.8 Flash, run by Alibaba Cloud and reached through OpenRouter | the trial model and the tenant's page | [Product Terms of Service](https://www.alibabacloud.com/help/en/legal/latest/alibaba-cloud-international-website-product-terms-of-service-v-3-8-0), 4.48 |
| Cloudflare | the hosting | [Self-Serve Subscription Agreement](https://www.cloudflare.com/terms/) |

Any other AI provider that a visitor connects works under that visitor's agreement with it.

## The texts

The Apache License 2.0 is in [runtime/LICENSE.txt](../runtime/LICENSE.txt). The others, each for the copyright holders named above:

**MIT**

> Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

**ISC**

> Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby granted, provided that the above copyright notice and this permission notice appear in all copies.
>
> THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.

**BSD 2-Clause**, and **BSD 3-Clause** with the third condition

> Redistribution and use in source and binary forms, with or without modification, are permitted provided that the following conditions are met:
>
> 1. Redistributions of source code must retain the above copyright notice, this list of conditions and the following disclaimer.
> 2. Redistributions in binary form must reproduce the above copyright notice, this list of conditions and the following disclaimer in the documentation and/or other materials provided with the distribution.
> 3. (BSD 3-Clause only) Neither the name of the copyright holder nor the names of its contributors may be used to endorse or promote products derived from this software without specific prior written permission.
>
> THIS SOFTWARE IS PROVIDED BY THE COPYRIGHT HOLDERS AND CONTRIBUTORS "AS IS" AND ANY EXPRESS OR IMPLIED WARRANTIES, INCLUDING, BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS FOR A PARTICULAR PURPOSE ARE DISCLAIMED. IN NO EVENT SHALL THE COPYRIGHT HOLDER OR CONTRIBUTORS BE LIABLE FOR ANY DIRECT, INDIRECT, INCIDENTAL, SPECIAL, EXEMPLARY, OR CONSEQUENTIAL DAMAGES (INCLUDING, BUT NOT LIMITED TO, PROCUREMENT OF SUBSTITUTE GOODS OR SERVICES; LOSS OF USE, DATA, OR PROFITS; OR BUSINESS INTERRUPTION) HOWEVER CAUSED AND ON ANY THEORY OF LIABILITY, WHETHER IN CONTRACT, STRICT LIABILITY, OR TORT (INCLUDING NEGLIGENCE OR OTHERWISE) ARISING IN ANY WAY OUT OF THE USE OF THIS SOFTWARE, EVEN IF ADVISED OF THE POSSIBILITY OF SUCH DAMAGE.

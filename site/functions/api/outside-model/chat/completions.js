// POST /api/outside-model/chat/completions: a model call of the assistant of a site that is not on the list, which runs on the page
// any-site.html (OUTSIDE in ../../../../lib/site-model.js). site-model.json is written by site/build.mjs --site-model.
import site from "../../../../lib/site-model.json" with { type: "json" };
import { chat, OUTSIDE } from "../../../../lib/site-model.js";

export const onRequest = ({ request, env }) => chat(request, env, site, { route: OUTSIDE });

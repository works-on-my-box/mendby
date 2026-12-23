// POST /api/model/chat/completions: a model call of the site's assistant on the trial model
// (../../../../lib/site-model.js). site-model.json is written by site/build.mjs --site-model.
import site from "../../../../lib/site-model.json" with { type: "json" };
import { chat } from "../../../../lib/site-model.js";

export const onRequest = ({ request, env }) => chat(request, env, site);

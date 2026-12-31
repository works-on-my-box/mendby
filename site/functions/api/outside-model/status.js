// GET /api/outside-model/status -> { state: "on" | "used-up" | "off", model }: whether the trial model for the assistants of sites
// that are not on the list can answer this visitor now (OUTSIDE in ../../../lib/site-model.js).
import { OUTSIDE, status } from "../../../lib/site-model.js";

export const onRequestGet = ({ request, env }) => status(env, { request, route: OUTSIDE });

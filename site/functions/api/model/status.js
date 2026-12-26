// GET /api/model/status -> { state: "on" | "used-up" | "off", model }: whether the trial model
// can answer this visitor now (../../../lib/site-model.js).
import { status } from "../../../lib/site-model.js";

export const onRequestGet = ({ request, env }) => status(env, { request });

// POST /api/visits?what=opened | planned | booked | checked: adds one to the day's number
// (../../lib/counts.js).
import { visit } from "../../lib/counts.js";

export const onRequestPost = ({ request, env }) => visit(request, env);

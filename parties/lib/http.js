// What every party function shares: read a small JSON body, answer JSON that is never cached.
// The answers carry no CORS header: only the party's own pages and frames read them. A body must
// come as application/json: a browser sends that type to another site only after asking its
// server, which these sites never allow, so a page of another site cannot post here from a
// visitor's browser, not even blindly. A program can: these functions have no sign-in. A contractor's
// answer is what it says to anyone; the tenant's page answers only about times in a contractor's
// signed list that comes with the request (tenant.js).

import { todayIn } from "./dates.js";

const MAX_BODY = 4096;
const JSON_TYPE = /^application\/json\s*(;|$)/i;

export function json(value, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" },
  });
}

// A Pages Functions handler for POST: work(input, today) gives the answer.
export function post(work) {
  return async ({ request }) => {
    if (!JSON_TYPE.test(request.headers.get("content-type") ?? "")) return json({ ok: false, reason: "Send JSON." }, 415);
    const text = await request.text();
    if (text.length > MAX_BODY) return json({ ok: false, reason: "The request is too large." }, 413);
    let input;
    try {
      input = JSON.parse(text || "{}");
    } catch {
      return json({ ok: false, reason: "The body is not JSON." }, 400);
    }
    return json(await work(input, todayIn()));
  };
}

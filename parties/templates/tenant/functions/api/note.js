// POST /api/note { note } -> the note as a timetable, each row with its place in the note, and the same rows signed by this
// page, to be sent back with /api/answer (../../lib/read-note.js). Only this page's own pages may ask. Nothing is kept.
import party from "../../party.json" with { type: "json" };
import key from "../../private/key.json" with { type: "json" };
import examples from "../../examples.json" with { type: "json" };
import { overLimit, ownPage } from "../../lib/counts.js";
import { json, post } from "../../lib/http.js";
import { askModel, readNote } from "../../lib/read-note.js";
import { MODEL, UPSTREAM } from "../../lib/site-model.js";

export const onRequestPost = ({ request, env }) => {
  if (!ownPage(request)) return json({ ok: false, reason: "Only this site's own page has its notes read." }, 403);
  const call = (messages) => askModel(messages, env, { model: MODEL, upstream: UPSTREAM, over: () => overLimit(request, env, Date.now()) });
  return post((input, today) => readNote(input, today, { party, key, examples, call }))({ request });
};

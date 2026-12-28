// POST /api/answer { windows: ["YYYY-MM-DDTHH:MM", ...], offered: [{ statement, sig }, ...] } -> yes or
// no for each window, the answer line and its signature. offered: contractors' signed lists of the
// times they offered today; every window has to be in one of them, or there is no answer. reading: the visitor's
// note as this site read it today (note.js), from the page's own window; without it the door times answer. longest: with a
// reading, the hours of the longest visit that the visitor has chosen there.
import party from "../../party.json" with { type: "json" };
import known from "../../known-parties.json" with { type: "json" };
import door from "../../private/door.json" with { type: "json" };
import key from "../../private/key.json" with { type: "json" };
import { answerWithLine } from "../../lib/tenant.js";
import { post } from "../../lib/http.js";

export const onRequestPost = post((input, today) => answerWithLine(input, party, door, known, today, key));

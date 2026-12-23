// A tenant's answer as one line of text, so it can pass through a chat unchanged, with a
// checksum that the tenant's server computes, the same way as an offer line (offer-line.js):
//
//   door=tenant-door; answers=2026-12-08T13:00=no,2026-12-09T09:00=yes,2026-12-09T13:00=yes; sum=1a2b3c4d
//
// door is the id of the tenant's page; answers are 1 to 8 exact windows in the order they were
// asked, each once, with yes or no. Whoever receives the line computes the checksum again and
// refuses a line in which a time or an answer was changed on the way. The checksum is not a
// signature: it does not prove who gave the answers. The signature comes next to the line, not in
// it: the tenant's server signs answerStatement() below (sign.js).

import { checksum } from "./offer-line.js";

const ANSWER = "\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}=(?:yes|no)";
const FIELDS = `door=([a-z0-9-]{1,32}); answers=(${ANSWER}(?:,${ANSWER}){0,7})`;
const LINE = new RegExp(`(${FIELDS}); sum=([0-9a-f]{8})`);

// answers: [{ window, answer: "yes" | "no" }]
export async function formatAnswerLine(door, answers) {
  const once = new Map(answers.map((a) => [a.window, a.answer]));
  const body = `door=${door}; answers=${[...once].map(([window, answer]) => `${window}=${answer}`).join(",")}`;
  if (!new RegExp(`^${FIELDS}$`).test(body)) throw new TypeError(`This answer cannot be written as a line: ${body}`);
  return `${body}; sum=${await checksum(body)}`;
}

// Finds the first answer line in a text (an agent's reply, say) and checks its checksum. A
// window that is in the line twice comes back twice: the reader refuses it.
export async function readAnswerLine(text) {
  const match = LINE.exec(String(text ?? ""));
  if (!match) return { ok: false, changed: false, reason: "No answer line found." };
  const [, body, door, answers, sum] = match;
  if (await checksum(body) !== sum) {
    return { ok: false, changed: true, reason: "The checksum does not match: the line was changed after the tenant's server wrote it." };
  }
  return {
    ok: true,
    line: `${body}; sum=${sum}`,
    door,
    answers: answers.split(",").map((a) => ({ window: a.slice(0, 16), answer: a.slice(17) })),
  };
}

// What a tenant's page signs for its answers (accord/signed.js): its terms as a deal takes them
// and the day it answered. With no validUntil the statement holds on that day only. The site that
// asked builds the same from the answer line.
// party: { id, sample? }.
export function answerStatement(party, answers, day) {
  return { format: "accord-signed/1", party: party.id, ...(party.sample ? { sample: true } : {}), day,
    terms: [{ kind: "access", answers: Object.fromEntries(answers.map((a) => [a.window, a.answer])) }] };
}

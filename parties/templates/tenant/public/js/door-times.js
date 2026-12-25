// Asks this page's own server for yes or no on exact visit windows. The door times stay on
// the server; the browser only ever sees the answers for the windows it names, and only for times
// in the contractors' signed lists that come with them (offered).
export const MAX_WINDOWS = {{maxWindows}};

const API = new URL("../api/", import.meta.url);

export const ANSWER_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["windows"],
  properties: {
    windows: {
      type: "array",
      minItems: 1,
      maxItems: MAX_WINDOWS,
      items: { type: "string", minLength: 16, maxLength: 16 },
      description: "Proposed visit start times, YYYY-MM-DDTHH:MM, New York time, from today to {{horizonDays}} days ahead.",
    },
    offered: {
      type: "array",
      maxItems: {{maxLists}},
      items: {
        type: "object",
        additionalProperties: false,
        required: ["statement", "sig"],
        properties: { statement: { type: "string", maxLength: {{maxStatement}} }, sig: { type: "string", maxLength: 86 } },
      },
      description: "Contractors' signed lists of the times they offered. The code of the repair site that asks adds them: leave this out.",
    },
  },
};

// The runtime gives the model no date, so a visitor's "Tuesday 09:00" became a window in some
// other year and the server refused it. Today and the coming week in New York, as the server
// counts them, are worked out here when the page loads and named in the tool's description.
const TODAY = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
const WEEK = Array.from({ length: 8 }, (_, i) => {
  const date = new Date(Date.parse(`${TODAY}T00:00:00Z`) + i * 86_400_000);
  return `${date.toLocaleDateString("en-US", { timeZone: "UTC", weekday: "short" })} ${date.toISOString().slice(0, 10)}`;
});

export const ANSWER_DESCRIPTION = `Answer yes or no for each proposed repair visit window: can someone open the apartment door then. With the answers it says the longest visit, in hours, that a yes covers (maxHours). Only times that a contractor has offered are answered. At most {{maxWindows}} exact windows per call, from today to {{horizonDays}} days ahead. Today in New York is ${WEEK[0]}; the coming week: ${WEEK.slice(1).join(", ")}. Changes nothing.`;

export async function answerWindows(input) {
  const response = await fetch(new URL("answer", API), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  if (!response.ok) throw new Error(`The tenant's server answered ${response.status}.`);
  return response.json();
}

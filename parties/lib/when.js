// Dates and visit times as people read them, for every page of the sites: "Dec 23" in this
// year, "Dec 23, 2026" in another year or where the year is always named (the contractor's
// window, a receipt), "Mon Dec 7, 1 PM" for a visit time. The data and the messages between
// sites keep their ISO dates; only what a page shows is written this way.
//
//   today: "YYYY-MM-DD", the date whose year needs no mention; year: true names the year always.

const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// "1 PM", with a no-break space so that a line never ends between the hour and PM.
const hour = (h, m) => `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;

// "2026-12-23" -> "Dec 23" (this year) or "Dec 23, 2026".
export function day(date, { today = null, year = false } = {}) {
  const [y, m, d] = String(date).slice(0, 10).split("-").map(Number);
  const named = year || !today || String(today).slice(0, 4) !== String(y);
  return `${MONTHS[m - 1]} ${d}${named ? `, ${y}` : ""}`;
}

// "2026-12-07T13:00" -> "Mon Dec 7, 1 PM", or "Mon Dec 7, 2026, 1 PM".
export function time(window, options = {}) {
  const date = String(window).slice(0, 10);
  const [h, m] = String(window).slice(11, 16).split(":").map(Number);
  return `${DAYS[new Date(`${date}T00:00:00Z`).getUTCDay()]} ${day(date, options)}, ${hour(h, m)}`;
}

// A visit of so many hours, "Mon Dec 7, 1 PM to 3 PM"; its end has a date only when that is another day.
export function timeRange(window, hours, options = {}) {
  const end = new Date(Date.parse(`${window}:00Z`) + hours * 3_600_000).toISOString().slice(0, 16);
  const until = time(end, options);
  return `${time(window, options)} to ${end.slice(0, 10) === String(window).slice(0, 10) ? until.split(", ").at(-1) : until}`;
}

// "1 hour", "2 hours".
export const hoursLong = (hours) => `${hours} hour${hours === 1 ? "" : "s"}`;

// Every ISO date and visit time in a text, in words; one that no calendar has stays as it is.
export function inWords(text, options = {}) {
  return String(text ?? "").replace(/\b\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?\b/g,
    (found, at) => (Number.isNaN(Date.parse(found)) ? found : at ? time(found, options) : day(found, options)));
}

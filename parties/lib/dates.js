// Calendar dates as "YYYY-MM-DD" strings and visit windows as "YYYY-MM-DDTHH:MM" (local time
// where the visit happens). Plain string arithmetic in UTC, so the server's own time zone
// never shifts a day.

export const NEW_YORK = "America/New_York";
export const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const DAY_MS = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const WINDOW = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;

// Today's date in a time zone (New York unless told otherwise).
export function todayIn(timeZone = NEW_YORK, now = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

// A day of the calendar: "2026-02-30" and "2026-13-01" are not.
export function isDate(s) {
  if (typeof s !== "string" || !DATE.test(s)) return false;
  const at = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().slice(0, 10) === s;
}

export function isWindow(s) {
  return typeof s === "string" && WINDOW.test(s) && isDate(s.slice(0, 10))
    && Number(s.slice(11, 13)) < 24 && Number(s.slice(14, 16)) < 60;
}

// Days since 1970-01-01, and back.
export function dayNumber(date) {
  return Math.round(Date.parse(`${date}T00:00:00Z`) / DAY_MS);
}

export function fromDayNumber(n) {
  return new Date(n * DAY_MS).toISOString().slice(0, 10);
}

export function addDays(date, days) {
  return fromDayNumber(dayNumber(date) + days);
}

export function daysBetween(from, to) {
  return dayNumber(to) - dayNumber(from);
}

export function dayName(date) {
  return DAY_NAMES[new Date(`${date}T00:00:00Z`).getUTCDay()];
}

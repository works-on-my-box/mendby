// The example note in the window that a repair site opens (bridge/note-window.js), written for the times that the site is about to ask
// about: it rules out the days of the offer with the earliest time and leaves every other day open, so that whoever confirms it sees the
// visit move to another offer. The site names the times in the window's address after the #, which no browser sends to a server, the times
// of each offer apart and the offer with the earliest time first: "#asked=2026-12-29T13:00,2026-12-30T09:00;2027-01-02T09:00". That
// chooses the example and nothing else: what is answered are the times that come with the site's request. The same module runs in Node for
// the tests.

const TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const MOST_DAYS = 3; // more of them are not a note that somebody would write

// The days, Sunday first, and the note about up to MOST_DAYS of them, as each language writes them. The page's model has read every one of
// these the way it is meant.
const listed = (names, and) => (names.length > 1 ? `${names.slice(0, -1).join(", ")} ${and} ${names.at(-1)}` : names[0]);
const NOTES = {
  en: { days: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], note: (days) => `Not on ${listed(days, "or")}, nobody is home. Any other day is fine.` },
  es: { days: ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"], note: (days) => `${listed(days.map((day, i) => `${i ? "el" : "El"} ${day}`), "y")} no${days.length > 2 ? "" : ", no"} hay nadie en casa. Cualquier otro día está bien.` },
  zh: { days: ["星期日", "星期一", "星期二", "星期三", "星期四", "星期五", "星期六"], note: (days) => `${days.length > 2 ? `${days.join("、")}都` : days.join("和")}不行，家里没人。其他日子都可以。` },
};

const dayOf = (time) => new Date(`${time.slice(0, 10)}T00:00:00Z`).getUTCDay();

// The times of each offer, out of the address; [] when it names none, or anything that is no time.
function groupsIn(hash) {
  const asked = /^#asked=(.+)$/.exec(hash)?.[1].split(";").map((group) => group.split(",")) ?? [];
  return asked.flat().every((time) => TIME.test(time) && !Number.isNaN(Date.parse(time))) ? asked : [];
}

// examples: the page's own example notes, [{ name, lang, note }]. The same list with the note that rules out the days of the first offer, in
// each language; the list itself when no such note can move the visit: with one offer, with no time of another one on another day, and
// with more days to rule out than MOST_DAYS.
export function examplesFor(hash, examples) {
  const [first = [], ...others] = groupsIn(hash);
  const days = [...new Set(first.map(dayOf))];
  if (!days.length || days.length > MOST_DAYS || !others.flat().some((time) => !days.includes(dayOf(time)))) return examples;
  return examples.map((example) => {
    const words = NOTES[example.lang];
    return words ? { ...example, note: words.note(days.map((day) => words.days[day])) } : example;
  });
}

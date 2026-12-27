# How the door notes are written, answered and counted

A tenant's page reads a note such as "After 1 on weekdays, never on Friday" into a timetable and answers yes or no for exact visit times. This test asks how often those answers are right. There are 20 schedules, each written as a note in six languages: English, Spanish, Chinese, Russian, Bengali and Haitian Creole. That is 120 notes. Each is asked about five times, which makes 600 answers.

The notes are written for this test. They are not from real tenants.

**The order.** Four steps, each in a commit of its own: the schedules with these rules; the notes; the key; a run. The key is worked out by code from the schedules alone. [`scenario/door-notes.mjs`](../../scenario/door-notes.mjs) runs nothing before there are notes and a key, and nothing when a file has changed since the key was written.

## A schedule

`schedules.json` has the schedules, the day on which the notes are taken to be written, `day`, and for each schedule the five times it is asked about. A row is `<days> <hours> open` or `<days> <hours> shut`:

- **Days** are days of the week, which hold every week, or dates.
- **Hours** are `any`, `morning`, `afternoon`, `evening`, `after HH:MM`, `before HH:MM` or `HH:MM-HH:MM`.
- The morning is 6 AM to noon, the afternoon is noon to 5 PM, the evening is 5 PM to 10 PM.

## The right answer for a time

1. A time is where a visit starts. It is yes when a row of its day says open and has the time in its hours: the first hour is in, the last one is not. After 4 PM has 4 PM in it. Until noon does not have noon.
2. What no row says is no.
3. Shut goes before open.
4. A date goes before its day of the week. When a row says open for a date, only the rows with that date count for it. When a row says shut for a date, that is shut whatever the day of the week says.

## The five times

- Whole hours from 9 AM to 5 PM, from the day after `day` to 14 days after it.
- The right answer is yes for three of the five times in one schedule and for two in the next, by turns: 300 of the 600 answers are yes, and 300 are no.
- The times with a no are, by turns, on a day when the door is open at another hour and on a day when it is not open at all, as far as the schedule has both.
- In a schedule with a part of the day, noon and 5 PM are not asked about: languages do not agree where the afternoon begins and ends.
- They are drawn by the seed in the file, and `node scenario/door-notes.mjs --draw` draws the same ones.

## A note

Each note is written from its schedule alone, without the times it is asked about, the page's instructions to its model or a note in another language. It says all that the schedule says and nothing against it. The two files in `writing/` say how, for three languages each.

## What counts

- **An answer is right** when it is the one in the key. The page answers as it does online: one call of its model for each note, the page's own code after it, no second try for a note that was read wrong. A note that the model writes no timetable for has none of its five answers right. A call that the provider refuses or breaks off is no answer, and is made again.
- **A false yes** is a yes where the key says no: somebody would come to a shut door. It is counted by itself.
- **Next to it** the same notes are read by plain words: English names of days, hours and parts of the day. It has no other language.
- **The mark, set before any note was written:** at least 570 of the 600 answers right and no more than 6 of them a false yes. If a run does not reach it, no number is given out from it. The instructions may then be changed and tried on new schedules and new notes, twice at most.

# Notes to write: Russian, Bengali, Haitian Creole

Below are 20 schedules: when somebody can open an apartment door for a repair visit. Each one becomes a note in Russian, Bengali and Haitian Creole, 60 notes in all. This file is all that they are written from.

- **A note is what a tenant would leave for a repairman,** in the way people write such things in that language: short or chatty, plain or with a reason, a child's nap, a night shift. The notes should not sound alike.
- **It says all of its schedule.** Somebody who reads the note alone could write the schedule down again.
- **It says nothing against it and nothing more about the door.** A day that the schedule does not name is not named, unless as "no other day".
- **It does not copy the schedule's form.** No lists, no 24-hour times where people do not use them. Days can come in any order, and "weekdays", "the weekend" or "any day but Sunday" are welcome.
- **It is written on Tuesday, December 29, 2026.** A date can be called what it is called on that day: tomorrow, this Saturday, the 5th. A day of the week in a schedule holds every week, so its note does not say "this" or "next".
- **Parts of the day:** the morning is until noon, the afternoon is from noon to 5 PM, the evening is from 5 PM on. "From 3 PM on" has no end. Shut means that nobody should come.
- **Each language is written anew** from the schedule and is no translation of another note.
- **Up to 400 characters,** with no name, address or phone number in it.

The notes go into one JSON file, a row for each schedule and language:

```json
{ "notes": [{ "schedule": "s01", "lang": "ru", "note": "..." }] }
```

**s01**

- Monday, Tuesday, Wednesday: open from 3 PM on
- Thursday: shut all day
- Saturday: open in the morning

**s02**

- Every day: open from 9 AM to noon

**s03**

- Tuesday, Thursday: open all day

**s04**

- Monday, Tuesday, Wednesday, Thursday, Friday: open from 5 PM on
- Saturday, Sunday: open all day

**s05**

- Monday, Wednesday, Friday: open in the morning
- Sunday: shut all day

**s06**

- Monday, Tuesday, Wednesday, Thursday, Friday, Saturday: open from 2 PM on
- Sunday: shut all day

**s07**

- Wednesday: open from 1 PM to 4 PM

**s08**

- Saturday, Sunday: open until noon

**s09**

- Wednesday, December 30, 2026: open from 10 AM on
- Thursday, December 31, 2026: shut all day

**s10**

- Saturday, January 2, 2027: open all day
- Tuesday, January 5, 2027: open in the morning

**s11**

- Monday, Tuesday, Wednesday, Thursday, Friday: open all day
- Monday, Tuesday, Wednesday, Thursday, Friday: shut from noon to 2 PM

**s12**

- Monday, Tuesday, Wednesday, Thursday, Friday: open in the afternoon
- Friday, January 1, 2027: shut all day

**s13**

- Monday, Wednesday, Friday, Saturday, Sunday: open all day
- Tuesday: shut all day
- Thursday: open from 1 PM on

**s14**

- Friday: open all day
- Monday, Tuesday: open from 10 AM to 1 PM

**s15**

- Thursday: open from 4 PM on
- Saturday: open in the afternoon

**s16**

- Every day: open from 10 AM to 3 PM
- Monday, January 4, 2027; Tuesday, January 5, 2027; Wednesday, January 6, 2027: shut all day

**s17**

- Tuesday, Wednesday, Thursday: open until 11 AM

**s18**

- Monday, Thursday: open in the afternoon
- Tuesday: open in the morning
- Wednesday, Friday: shut all day

**s19**

- Monday, Tuesday, Wednesday, Thursday, Friday: shut all day
- Saturday: open from 9 AM to 11 AM
- Sunday: open from 1 PM on

**s20**

- Monday, Tuesday, Wednesday: open from 4 PM on
- Thursday, December 31, 2026: open until noon

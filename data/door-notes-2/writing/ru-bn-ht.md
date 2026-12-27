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
{ "notes": [{ "schedule": "t01", "lang": "ru", "note": "..." }] }
```

**t01**

- Tuesday, Friday: open in the morning
- Wednesday: open from 1 PM on
- Monday: shut all day

**t02**

- Monday, Tuesday, Wednesday, Thursday, Friday: open from 10 AM to 2 PM

**t03**

- Monday, Wednesday, Saturday: open all day

**t04**

- Monday, Wednesday, Friday: open from 4 PM on
- Tuesday, Saturday: open all day

**t05**

- Wednesday, Thursday, Saturday, Sunday: open in the afternoon
- Friday: shut all day

**t06**

- Monday, Tuesday, Thursday, Friday: open from 11 AM on
- Wednesday: shut all day

**t07**

- Tuesday, Saturday: open from 11 AM to 4 PM

**t08**

- Monday, Wednesday, Thursday, Sunday: open until 1 PM

**t09**

- Thursday, January 7, 2027; Friday, January 8, 2027: open all day
- Saturday, January 9, 2027: shut all day

**t10**

- Wednesday, January 6, 2027: open from 11 AM on
- Monday, January 11, 2027: open in the morning

**t11**

- Monday, Thursday, Saturday, Sunday: open all day
- Monday, Thursday, Saturday, Sunday: shut from 10 AM to 1 PM

**t12**

- Monday, Tuesday, Wednesday, Thursday: open in the morning
- Tuesday, January 5, 2027: shut all day

**t13**

- Monday, Tuesday, Wednesday, Thursday: open all day
- Friday: open in the morning
- Saturday, Sunday: shut all day

**t14**

- Wednesday, Thursday: open from 9 AM to noon
- Saturday: open from 2 PM on

**t15**

- Tuesday: open from 2 PM to 5 PM
- Sunday: open from 10 AM to noon

**t16**

- Every day: open from 1 PM on
- Saturday, January 9, 2027; Sunday, January 10, 2027: shut all day

**t17**

- Monday, Tuesday, Wednesday, Thursday, Friday: open until 10 AM

**t18**

- Wednesday, Friday: open in the afternoon
- Monday: open all day
- Tuesday, Thursday: shut all day

**t19**

- Monday: open from 11 AM to 3 PM
- Thursday: open from 10 AM on
- Friday, Saturday, Sunday: shut all day

**t20**

- Tuesday, Thursday, Sunday: open from 2 PM on
- Monday, January 11, 2027: open until 11 AM

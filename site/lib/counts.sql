-- The tables of the site's counters (counts.js), for the D1 database bound to the site as COUNTS.
-- A day is a day of UTC, 2027-01-11: the trial model's allowance begins again at midnight UTC too.

-- The random number that a day's visitor codes are worked out with. Deleted with them.
CREATE TABLE IF NOT EXISTS salts (day TEXT PRIMARY KEY, salt TEXT NOT NULL) WITHOUT ROWID;

-- The trial model's calls of one visitor on one day: how many, and how many in the minute of the last one.
CREATE TABLE IF NOT EXISTS trial_calls (
  day TEXT NOT NULL,
  visitor TEXT NOT NULL,
  calls INTEGER NOT NULL,
  minute INTEGER NOT NULL,
  in_minute INTEGER NOT NULL,
  PRIMARY KEY (day, visitor)
) WITHOUT ROWID;

-- How many times a day something was done on the site, by nobody in particular. Kept.
CREATE TABLE IF NOT EXISTS visits (
  day TEXT NOT NULL,
  what TEXT NOT NULL,
  times INTEGER NOT NULL,
  PRIMARY KEY (day, what)
) WITHOUT ROWID;

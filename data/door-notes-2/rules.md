# The second set of door notes

The [first set](../door-notes/rules.md) was run once, on December 27, 2026, and did not reach its mark: 586 of the 600 answers were right, which is enough, but 11 were a false yes, and no more than 6 are allowed. Most of the 11 had one cause. A note such as "any time, but on Thursdays from 1" was read as two rows, and the wider one opened the door on Thursday morning.

Two things were changed after that run:

- the page's code: when two open rows name one day and the hours of one are all in the other's, the row that is said of that day more closely counts;
- the instructions to the model: three sentences, about a limit that comes after a general word, about "any day but", and about "until" a date.

A set that has been used to correct the page says nothing about the page any more. So this one is new: 20 other schedules and 120 other notes, and the page's code and instructions stay as they are from the first commit of these files on. **The rules, the order of the four steps and the mark are those of the first set:** at least 570 of the 600 answers right and no more than 6 of them a false yes. The number that is given out is the one from this set. If it does not reach the mark either, there is one more try at most, on a third set.

The notes are written for this test. They are not from real tenants.

`node scenario/door-notes.mjs --data data/door-notes-2` counts the recorded answers again.

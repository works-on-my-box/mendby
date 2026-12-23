// Text for a terminal. A receipt, a deal and a party's answer are somebody else's text: a control
// character in them would clear the screen or move the cursor, a character that sets the direction
// of writing would turn a line around, and either could put another verdict where the real one is.
// The site's board quotes a partner's words through it too (site/public/js/repair.js).
const UNSAFE = /[\p{Cc}\p{Bidi_Control}]/gu;

// One line to print: each such character as U+FFFD, the sign for one that cannot be shown.
export const plain = (text) => String(text).replace(UNSAFE, "\ufffd");

// JSON to print: each such character as JSON itself escapes it, so that it reads back the same.
export const plainJson = (json) => json.replace(UNSAFE, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

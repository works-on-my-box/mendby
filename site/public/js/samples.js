// Who of a repair's sides is made up, and how the page says so. While all of them are, one line stands over their cards and no name has
// a tag of its own, on the first screen (site/lib/film.mjs) and on the board (board.js). With one real company among them that line would
// call it a sample: there is none then, and each sample has its tag again.
export const isSample = (name) => /^Sample\b/.test(String(name));
export const SAMPLES = "Sample contractors and tenant";
export const samplesHint = (site) => `Sample sites in ${site}'s partner sandbox, not real companies and not a real household`;
// partners: as in js/site-config.js.
export const allSamples = (partners) => partners.every((p) => p.sample && isSample(p.name) && !p.demoBooking);

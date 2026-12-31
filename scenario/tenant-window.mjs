// The tenant's own window in the cases that are about something else. In step 2 the press of Allow opens it, or a card does (Board.openTenant,
// Board.tenantCard): bySampleHours, a script of every page, gives the page no such window and presses the way without one on the card, and
// step 2 goes as it did before there was one, with the same request to the tenant's page and the same answer. exampleRows: how a scripted
// model reads the example note there. noteIn: what a visitor does in that window, for a run that is recorded. The window itself is in tenant-note.mjs.
export const bySampleHours = () => {
  if (self !== top) return;
  // A page of a run that goes through the window sets this.
  window.throughTenantWindow = false;
  const open = window.open.bind(window);
  window.open = (url, ...more) => (!window.throughTenantWindow && new URL(url, location.href).port === "18083" ? null : open(url, ...more));
  const look = () => { if (!window.throughTenantWindow) document.querySelector("#board .window-card[data-door] [data-sample-hours]")?.click(); };
  addEventListener("DOMContentLoaded", () => new MutationObserver(look).observe(document.body, { childList: true, subtree: true }));
};

// What a model makes of the example note that the tenant's page writes for the times it is about to be asked about
// (parties/templates/tenant/public/js/example-for.js), for a scripted one: its rows; null for any other note.
const DAYS = { Mon: /Monday|lunes|星期一/, Tue: /Tuesday|martes|星期二/, Wed: /Wednesday|miércoles|星期三/, Thu: /Thursday|jueves|星期四/, Fri: /Friday|viernes|星期五/, Sat: /Saturday|sábado|星期六/, Sun: /Sunday|domingo|星期日/ };
export function exampleRows(note) {
  const [, shut, open] = /^(Not on .+, nobody is home)\. (Any other day is fine)\.$|^(El .+ no(?:, no)? hay nadie en casa)\. (Cualquier otro día está bien)\.$|^(.+不行，家里没人)。(其他日子都可以)。$/.exec(note)?.filter(Boolean) ?? [];
  if (!shut) return null;
  const named = Object.keys(DAYS).filter((day) => DAYS[day].test(shut));
  return [{ quote: shut, days: named, when: "any", open: false }, { quote: open, days: Object.keys(DAYS).filter((day) => !named.includes(day)), when: "any", open: true }];
}

// The note that is in the window is read and confirmed, with the longest visit it is for, hours: no length is chosen there before it is pressed.
// -> { note, lang, hours, rows }, what data/example-run.json keeps of it as door. One that the
// model makes nothing of gives way there to the page's own first note: what is confirmed is the one that has been read.
export async function noteIn(popup, hours = 4) {
  const field = popup.locator(".note-window textarea");
  await field.waitFor();
  const lang = await field.getAttribute("lang");
  const answers = [];
  popup.on("response", (response) => { if (response.url().endsWith("/api/note")) answers.push(response.json()); });
  await popup.getByRole("button", { name: "Read my note", exact: true }).click();
  await popup.locator(".door-note li").first().waitFor();
  const [note, { rows }] = [await popup.locator(".door-note .sheet").textContent(), (await Promise.all(answers)).at(-1)];
  await popup.getByRole("button", { name: `Up to ${hours} hour${hours === 1 ? "" : "s"}`, exact: true }).click();
  await popup.getByRole("button", { name: "That's right", exact: true }).click();
  return { note, lang, hours, rows: rows.map(({ days, when, open, at }) => ({ days, when, open, at })) };
}

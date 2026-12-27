// The tenant's own window in the cases that are about something else. In step 2 the press of Allow opens it, or a card does (Board.openTenant,
// Board.tenantCard): bySampleHours, a script of every page, gives the page no such window and presses the way without one on the card, and
// step 2 goes as it did before there was one, with the same request to the tenant's page and the same answer. noteIn: what a visitor does
// in that window, for a run that is recorded. The window itself is in tenant-note.mjs.
export const bySampleHours = () => {
  if (self !== top) return;
  // A page of a run that goes through the window sets this.
  window.throughTenantWindow = false;
  const open = window.open.bind(window);
  window.open = (url, ...more) => (!window.throughTenantWindow && new URL(url, location.href).port === "18083" ? null : open(url, ...more));
  const look = () => { if (!window.throughTenantWindow) document.querySelector("#board .window-card[data-door] [data-sample-hours]")?.click(); };
  addEventListener("DOMContentLoaded", () => new MutationObserver(look).observe(document.body, { childList: true, subtree: true }));
};

// The note that is in the window is read and confirmed. -> { note, lang, rows }, what data/example-run.json keeps of it as door.
export async function noteIn(popup) {
  const field = popup.locator(".note-window textarea");
  await field.waitFor();
  const [note, lang] = [await field.inputValue(), await field.getAttribute("lang")];
  const read = popup.waitForResponse((response) => response.url().endsWith("/api/note"));
  await popup.getByRole("button", { name: "Read my note", exact: true }).click();
  const { rows } = await (await read).json();
  await popup.getByRole("button", { name: "That's right", exact: true }).click();
  return { note, lang, rows: rows.map(({ days, when, open, at }) => ({ days, when, open, at })) };
}

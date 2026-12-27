// The visitor's press on Plan the repair under a violation. With a repair planned the list is folded to its violation,
// and the link over it opens all of it; of another long list the page shows the first ten, and the rest once Show all is pressed.
export async function planButton(page, id, options = {}) {
  const button = page.locator(`button[data-plan="${id}"]`);
  await button.waitFor({ state: "attached", ...options });
  if (await page.locator('body[data-plan="on"]').count()) await page.click("#plan-list");
  if (!await button.isVisible()) await page.click("#show-all");
  return button;
}
export const pressPlan = async (page, id, options = {}) => (await planButton(page, id, options)).click(options);

// An example of the day, by its number: on the first screen, and, once an address has its answer and the first screen is folded,
// among the ones that the page offers under an address it does not find.
export async function pressExample(page, i) {
  const button = page.locator("#examples button").nth(i);
  await button.waitFor({ state: "attached" });
  if (await button.isVisible()) return button.click();
  await page.fill("#q", "1 Nowhere St, Bronx");
  await page.click('#search button[type="submit"]');
  await page.locator(`#answer button[data-example="${i}"]`).click();
}

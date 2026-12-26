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

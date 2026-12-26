// The cases building-…: what the list of a building says of itself and keeps. A violation with no apartment is headed by its place in the
// building, and with a name for its job by that name (building-places); the kinds of work that no contractor here does have no visit
// (building-specialists); the address stays after a search, and the building comes into sight (building-address); the owner has the job to
// send to a contractor of their own (building-job). No model and no other site is asked. The buildings are looked for in the copy itself.
import { byHand, plain } from "./by-hand.mjs";
import { inCopy } from "./in-copy.mjs";
import { shortDate } from "../site/public/js/nyc-copy.js";

const at = (v) => v.apartment?.trim() ?? "";
const show = async (page, text) => {
  await page.evaluate(() => { delete document.body.dataset.answered; });
  await page.fill("#q", text);
  await page.click('#search button[type="submit"]');
  await page.waitForSelector("body[data-answered]");
  await page.waitForTimeout(150);
};
// Each violation of the list as it is headed, whether a visit can be planned for it, and why not.
const rows = async (page) => {
  if (await page.locator("#show-all").count()) await page.click("#show-all");
  return Object.fromEntries((await page.evaluate(() => [...document.querySelectorAll("#answer [data-violation]")].map((li) => [li.dataset.violation, { title: (li.querySelector(".v-title") ?? li.querySelector(".apt"))?.textContent ?? "",
    plan: Boolean(li.querySelector("button[data-plan]")), reason: li.querySelector(".reason")?.textContent.replace(/\s+/g, " ").trim() ?? "", job: Boolean(li.querySelector("[data-job]")) }]))));
};

export function buildingCases(h) {
  const { MAIN, copy, BROWSER } = h;
  const { made } = byHand(h);
  const listed = (run) => made((open) => run((options) => open(null, { own: false, width: 1366, height: 768, ...options }).then(({ page }) => page)));
  const find = (what, is) => inCopy(copy, what, (row) => row.violations >= 1 && row.violations <= 200, (b) => b.violations.some(is));
  const cases = {};

  // Where the work is, by the city's own text and the record's story; no list says "Whole building". And the jobs with a name of their own.
  cases["building-places"] = listed(async (open) => {
    const page = await open();
    const out = [];
    const hall = (story) => (v) => !at(v) && /\bPUBLIC HALL\b/.test(v.text) && !/PUBLIC HALL(WAY)?S? STAIR/.test(v.text) && Number(v.story) === story;
    for (const [what, is, heading] of [
      ["public hall of a 3rd story", hall(3), / · Public hall, 3rd story$/], ["public hall of a 1st story", hall(1), / · Public hall, 1st story$/],
      ["cellar and no hall", (v) => !at(v) && /\bCELLAR\b/.test(v.text) && !/HALL|ENTRANCE/.test(v.text), / · Cellar$/],
      ["smoke or carbon monoxide detector", (v) => v.work.type === "general_repair" && /\bSMOKE DETECT|\bCARBON MONOXIDE/.test(v.text), /^Smoke and CO detectors · /],
      ["window guard", (v) => v.work.type === "general_repair" && /\bWINDOW GUARD/.test(v.text) && !/SMOKE DETECT|CARBON MONOXIDE/.test(v.text), /^Window guards · /],
      ["self-closing door", (v) => v.work.type === "general_repair" && /\bSELF-CLOSING/.test(v.text) && !/SMOKE DETECT|CARBON MONOXIDE|WINDOW GUARD/.test(v.text), /^Self-closing door( · |$)/],
    ]) {
      const b = await find(what, (v) => is(v) && Boolean(v.work.type) && !v.unnamedApartment);
      await show(page, b.label);
      const seen = await rows(page);
      const own = b.violations.filter((v) => is(v) && Boolean(v.work.type) && !v.unnamedApartment);
      const whole = Object.values(seen).filter((r) => /Whole building/i.test(r.title)).length;
      out.push([`${what}, ${b.label}: ${seen[own[0].id].title}`, own.every((v) => heading.test(seen[v.id].title)) && !whole]);
    }
    return out;
  });

  // Five kinds of work that a home improvement contractor does not do: said so, with no visit to plan and no job to send on.
  cases["building-specialists"] = listed(async (open) => {
    const page = await open();
    const out = [];
    for (const label of ["Fire escape", "Sprinkler system", "Intercom or bells", "Steam or boiler", "Refrigerator or stove"]) {
      const is = (v) => v.work.label === label && !v.reported && !/order to vacate/.test(v.plan.reason);
      const b = await find(`violation of the kind "${label}"`, is);
      await show(page, b.label);
      const seen = await rows(page);
      const own = b.violations.filter(is).map((v) => seen[v.id]);
      out.push([`${b.label}: ${own[0].title}; ${own[0].reason}`, own.every((r) => r.title.startsWith(label) && !r.plan && !r.job && r.reason.startsWith(`${label}: needs a different kind of specialist; no visit is planned here.`))]);
    }
    return out;
  });

  // The typed address is the page's own after Show: loaded again, the page is on the same building and apartment. The building comes into
  // sight, and on a phone the keyboard goes. A repair on the board keeps the address that opens it.
  cases["building-address"] = listed(async (open) => {
    const out = [];
    const two = (b) => new Set(b.violations.map(at).filter((a) => /^\d{1,2}[A-Z]$/.test(a))).size > 1 && b.violations.some((v) => v.plan.offered && /^\d{1,2}[A-Z]$/.test(at(v)));
    const b = await inCopy(copy, "building with violations in two apartments", (row) => row.violations >= 4 && row.violations <= 60, two);
    const apartment = at(b.violations.find((v) => v.plan.offered && /^\d{1,2}[A-Z]$/.test(at(v))));
    const typed = b.label.replace(",", ` Apt ${apartment},`);
    const phone = { hasTouch: true, ...(BROWSER === "firefox" ? {} : { isMobile: true }) };
    for (const [width, height, device] of [[1366, 768, {}], [390, 844, phone], [390, 664, phone]]) {
      const page = await open({ width, height, device });
      await show(page, typed);
      const top = await page.evaluate(() => Math.round(document.querySelector("#answer h2").getBoundingClientRect().top));
      const coarse = await page.evaluate(() => matchMedia("(pointer: coarse)").matches);
      out.push([`${width} × ${height}: the building's name at ${top} px`, top >= 0 && top <= height / 2 && (!coarse || await page.evaluate(() => document.activeElement.id !== "q"))]);
      const url = new URL(page.url());
      await page.reload();
      await page.waitForSelector("#answer [data-building]");
      const back = await page.evaluate(() => ({ building: document.querySelector("#answer [data-building]").dataset.building, apartment: document.querySelector("#your-apartment").value, field: document.querySelector("#q").value }));
      out.push([`its address is ${url.search}, and loaded again it is on ${JSON.stringify(back)}`, url.searchParams.get("q") === typed && !url.searchParams.has("plan") && back.building === b.id && back.apartment === apartment && back.field === typed]);
    }
    const page = await open();
    await show(page, b.label);
    if (await page.locator("#show-all").count()) await page.click("#show-all");
    await page.locator("#answer button[data-plan]").first().click();
    await page.waitForSelector("#board:not([hidden])");
    const planned = page.url();
    await show(page, "350 5th Ave, Manhattan");
    out.push([`with a repair on the board the address stays its (${new URL(page.url()).search})`, page.url() === planned && /plan=\d+/.test(planned)]);
    return out;
  });

  // The owner's own contractor gets the same job: the place, the order, the city's two dates and the license. Only where a visit can be planned.
  cases["building-job"] = listed(async (open) => {
    const b = await inCopy(copy, "building with a visit to plan and a violation with none", (row) => row.violations >= 2 && row.violations <= 60, (x) => x.violations.some((v) => v.plan.offered && at(v) && v.certifyBy) && x.violations.some((v) => !v.plan.offered));
    const page = await open({ init: [() => {
      window.sent = [];
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text) => { window.sent.push(text); } } });
    }, null] });
    await show(page, b.label);
    const seen = await rows(page);
    const v = b.violations.find((x) => x.plan.offered && at(x) && x.certifyBy);
    const line = page.locator(`[data-violation="${v.id}"] .v-tenant`).last();
    const before = plain(await line.textContent());
    await page.click(`[data-violation="${v.id}"] [data-job]`);
    await line.getByText("Copied. Paste it into a message to your contractor.").waitFor();
    const [text, link] = (await page.evaluate(() => window.sent[0])).split("\n");
    const today = copy.today();
    return [
      [`under each violation a visit can be planned for, and under no other`, b.violations.every((x) => seen[x.id].job === x.plan.offered)],
      [`the button: ${before}`, before === "Owner? Copy this job for your contractor"],
      [`the text: ${text}`, text.startsWith(`A repair job at ${b.label}, `) && text.includes(`: New York City housing violation ${v.id}, class ${v.class} (${v.classWord}). The city's order: “`)
        && text.endsWith(`”. The city's date to correct it is ${shortDate(v.correctBy, today)}. The last day to report the correction to the city is ${shortDate(v.certifyBy, today)}. A home improvement contractor license (DCWP) is needed.`)],
      [`the link: ${link}`, link === `${MAIN}/?${new URLSearchParams({ q: b.label, plan: v.id })}`],
    ];
  });
  return cases;
}

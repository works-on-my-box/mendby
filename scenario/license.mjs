// The cases license-…: the page that checks a contractor license (license.html), from the foot of the first page, on a computer and on a phone.
// On the build with no trial model and in a browser with no key: what it says is the copy's own answer, and nobody but this site is asked.
import { byHand, plain } from "./by-hand.mjs";
import { textColours } from "./contrast.mjs";

export function licenseCases(h) {
  const { MAIN, BROWSER, copy } = h;
  const { made } = byHand(h);
  const phone = { hasTouch: true, ...(BROWSER === "firefox" ? {} : { isMobile: true }) };
  const cases = {};

  for (const [width, height, device] of [[1280, 800, {}], [390, 844, phone]]) {
    cases[`license-${width}`] = made(async (open) => {
      const today = copy.today();
      const { rows } = await copy.get("licenses/7.json");
      const good = rows.find(([, , status, until]) => status === "Active" && until > today);
      const old = rows.find(([, , status, until]) => status === "Expired" && until < today);
      const { context, page } = await open(null, { own: false, width, height, device });
      await page.click(".site-foot a:text-is('Check a contractor license')");
      await page.waitForSelector("body[data-ready] #license-form");
      const first = await page.evaluate(() => ({ h1: document.querySelector("h1").textContent, day: document.querySelector("#license-day").value, said: document.querySelector("#license").textContent, button: Math.round(document.querySelector("#license-form button").getBoundingClientRect().bottom) }));
      const hints = (await textColours(page)).filter((x) => x.ratio < x.need || (x.what === "placeholder" && !x.text));
      const sent = [];
      context.on("request", (q) => sent.push(q.url().replace(MAIN, "")));
      const check = async (number, { day = today, enter = false } = {}) => {
        await page.evaluate(() => { document.querySelector("#license").textContent = ""; });
        await page.fill("#license-number", number);
        await page.fill("#license-day", day);
        await (enter ? page.press("#license-number", "Enter") : page.click("#license-form button"));
        await page.waitForFunction(() => document.querySelector("#license").textContent, null, { timeout: 10_000 });
        return page.textContent("#license");
      };
      const asked = [["in force today", good[0], {}], ["the same, by its digits alone and Enter", good[0].match(/\d+/)[0], { enter: true }], ["the same, on a day after it", good[0], { day: "2099-01-02" }], ["expired", old[0], {}], ["a number that no license has", "9999997", {}], ["no number", "", {}], ["with no day: today", good[0], { day: "" }]];
      const answers = [];
      for (const [what, number, how] of asked) answers.push([what, await check(number, how), (await copy.license(number, how.day || today)).text]);
      const said = Object.fromEntries(answers);
      const colours = (await textColours(page)).filter((x) => x.ratio < x.need);
      const seen = await page.evaluate(() => ({ wide: document.documentElement.scrollWidth - innerWidth, low: [...document.querySelectorAll("main button, main input")].filter((el) => el.getBoundingClientRect().height < (innerWidth < 1024 ? 43.5 : 39.5)).map((el) => el.id || el.textContent),
        role: document.querySelector("#license").getAttribute("role"), named: [...document.querySelectorAll("main input")].map((el) => el.labels[0]?.textContent.trim()) }));
      const read = [...sent];
      await page.route("**/licenses/*.json", (route) => route.abort());
      const lost = await check(good[0]);
      return [
        [`the page from the first one's foot: ${new URL(page.url()).pathname}, “${first.h1}”, for ${first.day}`, /^\/license(?:\.html)?$/.test(new URL(page.url()).pathname) && first.h1 === "Check a contractor license" && first.day === today && first.said === "" && first.button <= height],
        ...answers.map(([what, text, own]) => [`${what}: ${plain(text)}`, text === own && !/visit/.test(text)]),
        [`of a day after its last one: ${said["the same, on a day after it"]}`, /: not valid on Jan 2, 2099 \(expires [A-Z][a-z]{2} \d{1,2}, \d{4}, before that day\)\.$/.test(plain(said["the same, on a day after it"]))],
        ["in force, not in force, not there and no number are four answers", / valid on /.test(said["in force today"]) && !/ not valid on /.test(said["in force today"]) && / not valid on /.test(said.expired) && / not valid on /.test(said["the same, on a day after it"])
          && said["the same, by its digits alone and Enter"] === said["in force today"] && said["with no day: today"] === said["in force today"] && /^No license 9999997 in the copy of the city register/.test(said["a number that no license has"]) && said["no number"] === "That is not a license number."],
        [`only the copy's file by the number's last digit was read, once for each number: ${read.length} × ${[...new Set(read)].join()}`, read.every((url) => url === "/copy/licenses/7.json") && read.length === asked.length - 1],
        [`a copy that does not load: ${lost}`, lost === "The copy of the city register did not load. Press Check again."],
        [`the fields have names (${seen.named.join(", ")}), the answer is read out (${seen.role}), nothing is too low to press (${seen.low.join()}) or wider than the window (${seen.wide})`, seen.named.join() === "DCWP license number,on" && seen.role === "status" && !seen.low.length && seen.wide <= 0],
        [`every text stands out from what is behind it (${[...hints, ...colours].map((x) => `${x.text} ${x.ratio}`).join("; ")})`, !hints.length && !colours.length],
      ];
    });
  }
  return cases;
}

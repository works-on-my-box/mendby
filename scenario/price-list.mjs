// The cases price-list…: the page of a visitor's own price list (price-list.html). One press is one call of the model, with the contractor
// template's own rules, and no contractor's site is asked (price-list); what is typed stays text, a list that is not in order is said
// before anything is sent, and the page works by keyboard and on a phone (price-list-typed); the order of the page's address
// (price-list-order); a provider that refuses or does not answer (price-list-refused); the site's trial model, with a call refused, lost
// and out of its day's share (price-list-trial).
import { readFile } from "node:fs/promises";
import { byHand, plain } from "./by-hand.mjs";
import { textColours } from "./contrast.mjs";

const BOARD_ORDER = "REPLACE WITH NEW THE MISSING OR DEFECTIVE STOVE KNOBS; HOOKS (2) & SHELVES + BRACKETS, 100% IN THE KITCHEN";
const WHERE = "Nothing here is signed or sent to a contractor. The text goes to the AI provider you connected, as on the main page.";
const LINES = ["Kitchens and baths", "Doors and windows", "Walls and ceilings"];

export function priceListCases(h) {
  const { MAIN, ORIGINS, BROWSER, router } = h;
  const { made } = byHand(h);
  const phone = { hasTouch: true, ...(BROWSER === "firefox" ? {} : { isMobile: true }) };
  const cases = {};

  // The page in a browser whose visitor has a provider (own), or none; at: what comes after its address.
  const opened = (run, options) => made((open) => run(async ({ at = "", ...more } = {}) => {
    const { context, page } = await open(null, more);
    const sent = [];
    context.on("request", (q) => { if (Object.values(ORIGINS).some((site) => q.url().startsWith(site))) sent.push(q.url()); });
    await page.goto(`${MAIN}/price-list.html${at}`);
    await page.waitForSelector("body[data-ready]");
    return { context, page, sent };
  }), options);
  const type = async (page, i, { name, covers, usd }) => {
    const row = page.locator("#pl-lines li").nth(i);
    if (name !== undefined) await row.locator("[name=name]").fill(name);
    if (covers !== undefined) await row.locator("[name=covers]").fill(covers);
    if (usd !== undefined) await row.locator("[name=usd]").fill(usd);
  };
  const press = async (page) => {
    await page.click("#pl-read");
    return answered(page);
  };
  const answered = async (page) => {
    await page.waitForSelector('#pl-read:not([aria-disabled="true"])', { timeout: 30_000 });
    await page.waitForSelector("#pl-answer[data-tone]:not([data-tone=''], [data-tone=wait])");
    return look(page);
  };
  const look = async (page) => {
    const seen = await page.evaluate(() => {
      const text = (selector) => document.querySelector(selector).textContent;
      return { answer: text("#pl-answer"), tone: document.querySelector("#pl-answer").dataset.tone, link: document.querySelector("#pl-answer a")?.getAttribute("href") ?? null, runs: text("#pl-runs"), where: text("#pl-where"), note: text("#pl-order-note"), state: document.body.dataset.key,
        names: [...document.querySelectorAll("#pl-lines [name=name]")].map((el) => el.value), read: [...document.querySelectorAll("#pl-lines li")].findIndex((li) => "read" in li.dataset),
        orders: [...document.querySelectorAll("[name=order]")].map((el) => el.value), order: document.querySelector("[name=order]:checked").value, labels: [...document.querySelectorAll("#pl-order-list label")].map((el) => el.textContent),
        wrong: document.querySelectorAll("[aria-invalid]").length, focus: document.activeElement.getAttribute("aria-label") ?? document.activeElement.id, wide: document.documentElement.scrollWidth - innerWidth };
    });
    return { ...seen, answer: plain(seen.answer), runs: plain(seen.runs) };
  };
  const calls = async () => (await (await fetch(router.url.replace(/v1$/, "calls"))).json());
  const since = async (n) => (await calls()).slice(n);

  cases["price-list"] = opened(async (open) => {
    const { page, sent } = await open();
    const first = await look(page);
    const n = (await calls()).length;
    // The scripted model knows "Cabinets" by its code; none of the lines that the page begins with.
    const no = await press(page);
    await type(page, 0, { name: "Cabinets" });
    const gone = await look(page);
    const yes = await press(page);
    const asked = await since(n);
    await page.locator("[name=order]").nth(4).check();
    const other = await look(page);
    // The second line, at its own price, after a row left blank between the two.
    await page.click("#pl-add");
    await type(page, 1, { name: "", covers: "", usd: "" });
    await type(page, 3, { name: "Doors", covers: "every kind", usd: "140" });
    await page.locator("[name=order]").nth(2).check();
    const second = await press(page);
    await type(page, 1, { name: "Doors and windows", covers: "none", usd: "140" });
    await page.locator("#pl-lines button").nth(3).click();
    // The file: the list as typed, a name for each line, and no price.
    const [file] = await Promise.all([page.waitForEvent("download"), page.click("#pl-save")]);
    const party = JSON.parse(await readFile(await file.path(), "utf8"));
    // The lines are there after a visit to the main page, where a provider is connected, and back.
    await page.goto(`${MAIN}/`);
    await page.goto(`${MAIN}/price-list.html`);
    await page.waitForSelector("body[data-ready]");
    const back = await look(page);
    return [
      [`three lines to begin with (${first.names.join(", ")}), five orders, the first one chosen, and what the assistant runs on: ${first.runs}`, first.names.join() === LINES.join() && first.orders.length === 5 && first.order === first.orders[0] && first.state === "own" && first.answer === ""],
      [`an order on none of the lines: ${no.answer}`, no.answer === "Declined: none of your lines covers this order." && no.tone === "no" && no.read === -1],
      ["a line changed: the answer is gone", gone.answer === ""],
      [`an order on the first line: ${yes.answer}`, yes.answer === "Read as “Cabinets”: $180." && yes.tone === "yes" && yes.read === 0 && yes.focus === "pl-read"],
      [`each press was one call of the model (${asked.map((c) => c.agent).join()})`, asked.length === 2 && asked.every((c) => c.agent === "contractor" && c.messages === 2 && c.results.length === 0)],
      [`with the board's sentence and the city's order in it: ${asked[1]?.asked}`, /^Sealed offer in [A-Z ]+, correct by \d{4}-\d\d-\d\d, for this city order: SECURE THE LOOSE UPPER CABINET AT EAST WALL IN THE KITCHEN$/.test(asked[1]?.asked)],
      [`no contractor's site was asked (${sent.length}): ${yes.where}`, !sent.length && yes.where === WHERE],
      ["another order: the answer is gone", other.answer === "" && other.order === other.orders[4]],
      [`an order on the last of the lines, with a row left blank before it: ${second.answer} (row ${second.read + 1})`, second.answer === "Read as “Doors”: $140." && second.read === 3],
      [`${file.suggestedFilename()}: ${Object.values(party.tradeNames).join(", ")}; no price in it`, file.suggestedFilename() === "party.json" && party.role === "contractor" && party.trades.join() === "cabinets,doors_and_windows,walls_and_ceilings"
        && Object.values(party.tradeNames).join() === "Cabinets,Doors and windows,Walls and ceilings" && !/180|usd|price/i.test(JSON.stringify(party))],
      [`the lines are there after the main page and back: ${back.names.join(", ")}`, back.names[0] === "Cabinets" && back.names.length === 3],
    ];
  });

  cases["price-list-typed"] = opened(async (open) => {
    const { page } = await open({ width: 390, height: 844, device: phone });
    await page.evaluate(() => { window.hit = 0; });
    const n = (await calls()).length;
    const tag = '<img src=x onerror="window.hit=1">';
    await type(page, 0, { name: tag, covers: `<script>window.hit=1</script>\ncabinets`, usd: "" });
    const noPrice = await press(page);
    await page.locator("[name=usd]").first().pressSequentially("1e");
    const odd = await press(page);
    await type(page, 0, { name: "Cabinets <b>$5</b>", usd: "75.5" });
    const none = await since(n);
    await press(page);
    await type(page, 0, { name: "Cabinets" });
    // By keyboard alone: Enter in a field sends the list, Add a line leads into the new line, Remove into the next one.
    await page.locator("[name=name]").first().press("Enter");
    const read = await answered(page);
    await page.focus("#pl-add");
    for (let i = 3; i < 8; i++) { await page.focus("#pl-add"); await page.keyboard.press("Enter"); }
    const full = { ...await look(page), more: await page.isDisabled("#pl-add") };
    await page.locator("#pl-lines button").nth(7).press("Enter");
    const less = { ...await look(page), more: await page.isDisabled("#pl-add") };
    const long = await page.locator("[name=covers]").first().getAttribute("maxlength");
    const hit = await page.evaluate(() => ({ hit: window.hit, images: document.querySelectorAll("main img, main script, main b").length }));
    const low = (await textColours(page)).filter((x) => !x.disabled && x.ratio < x.need);
    const small = await page.$$eval("main button, main input:not([type=radio]), main textarea, #pl-order-list label, main .button-link", (els) => els.filter((el) => el.getClientRects().length && el.getBoundingClientRect().height < 43.5).map((el) => el.id || el.textContent || el.name));
    const unnamed = await page.$$eval("main input, main textarea, main button", (els) => els.filter((el) => !(el.getAttribute("aria-label") || el.closest("label")?.textContent.trim() || el.textContent.trim())).length);
    return [
      [`a line with no price: ${noPrice.answer}`, noPrice.answer === "Line 1: the price is a number of dollars, such as 180." && noPrice.wrong === 1 && noPrice.focus === "Price, USD, line 1"],
      [`a price that is no number: ${odd.answer}`, odd.answer === "Line 1: the price is a number of dollars, such as 180."],
      [`nothing went to the model for either (${none.length})`, none.length === 0],
      [`Enter in a field sends the list: ${read.answer} The focus is on ${read.focus}`, read.answer === "Read as “Cabinets”: $75.50." && read.focus === "pl-read"],
      [`eight lines and no more (${full.names.length}, ${full.focus}); one removed (${less.names.length}, ${less.focus})`, full.names.length === 8 && full.more && less.names.length === 7 && !less.more && less.focus === "Name, line 7"],
      [`HTML typed into the fields is text (${JSON.stringify(hit)})`, hit.hit === 0 && hit.images === 0],
      [`a field takes no more than its length (${long})`, long === "200"],
      [`390 px: nothing is wider than the phone (${full.wide}), every control is 44 px high (${small.join(", ")}) and named (${unnamed})`, full.wide <= 0 && !small.length && !unnamed],
      [`contrast (${low.map((x) => `${x.text}: ${x.ratio}`).join(", ")})`, !low.length],
    ];
  });

  cases["price-list-order"] = opened(async (open) => {
    const { page } = await open({ at: `#order=${encodeURIComponent(BOARD_ORDER)}`, width: 1440 });
    const given = await look(page);
    const n = (await calls()).length;
    await press(page);
    const [asked] = await since(n);
    const known = given.orders[2];
    const go = async (order) => {
      await page.evaluate((to) => { location.hash = to; }, order);
      await page.waitForTimeout(150);
      return look(page);
    };
    const same = await go(`#order=${encodeURIComponent(known)}`);
    const bad = [];
    for (const odd of ["<img src=x onerror=alert(1)>", "please call 555-0100", "A".repeat(301), "", "%E0%A4%A"]) bad.push(await go(`#order=${odd.startsWith("%") ? odd : encodeURIComponent(odd)}`));
    return [
      [`the order of the address is first and chosen: ${given.labels[0]}`, given.orders.length === 6 && given.order === BOARD_ORDER && given.labels[0] === `“${BOARD_ORDER}” the order this page was opened with`],
      [`and it is what the model gets: ${asked?.asked.split("city order: ")[1]}`, asked?.asked.endsWith(`for this city order: ${BOARD_ORDER}`)],
      ["one of the five is not there twice", same.orders.length === 5 && same.order === known],
      [`what is no order of the city is left out: ${bad[0].note}`, bad.every((x) => x.orders.length === 5 && x.order === x.orders[0] && x.note === "This page's address has an order that cannot be read: it is left out.")],
    ];
  });

  // The visitor's own provider refuses, is out of reach, stops in the middle and gives no answer at all: each has its words, and the list
  // and the button are there for the next press.
  cases["price-list-refused"] = opened(async (open) => {
    const { page } = await open();
    const first = await look(page);
    await type(page, 0, { name: "Cabinets" });
    const kinds = ["minute", "spent", "lost", "length", "hang"];
    await router.control({ scenario: "price-list-refused-own", tag: "own list", fail: { "own list": Object.fromEntries(kinds.map((kind, i) => [i + 1, kind])) } });
    const said = {};
    for (const kind of kinds.slice(0, -1)) said[kind] = await press(page);
    await page.clock.install();
    await page.click("#pl-read");
    await page.waitForSelector('#pl-answer[data-tone="wait"]');
    const during = await page.evaluate(() => ({ off: ["#pl-list", "#pl-orders"].every((id) => document.querySelector(id).disabled), button: document.querySelector("#pl-read").getAttribute("aria-disabled") }));
    await page.locator("#pl-read").press("Enter");
    await page.waitForTimeout(500); // time enough for a second call, were there one
    await page.clock.fastForward(91_000);
    said.hang = await answered(page);
    const after = await press(page);
    const made = (await calls()).filter((c) => c.scenario === "price-list-refused-own").length;
    return [
      [`whose model it is: ${first.runs}`, /^The assistant runs on your own AI provider: 127\.0\.0\.1:\d+\.$/.test(first.runs) && first.where === WHERE],
      [`a limit of the minute: ${said.minute.answer}`, said.minute.answer === "Your AI provider limits requests per minute. Press the button again in 7 s."],
      [`no money left: ${said.spent.answer}`, said.spent.answer.startsWith("Your AI provider asks for payment before it runs scripted-1. It said: “") && said.spent.link === "./#assistant"],
      [`an answer that the page may not read: ${said.lost.answer}`, said.lost.answer === "No answer from your AI provider reached this page. Check the key and the provider's URL in AI model settings on the main page."],
      [`an answer cut off: ${said.length.answer}`, said.length.answer === "The answer from your AI provider was cut off at its length limit. Press the button again, or switch the connection in AI model settings on the main page."],
      [`none in 90 seconds: ${said.hang.answer}`, said.hang.answer.startsWith("Your AI provider did not finish within the 90 seconds each message gets. ")],
      [`while it reads, the list, the order and a second press wait (${during.off}, ${during.button}): one call for each press that counts (${made})`, during.off && during.button === "true" && made === kinds.length + 1],
      [`the next press: ${after.answer}`, after.answer === "Read as “Cabinets”: $180."],
    ];
  }, { allowed: (text) => /due to access control checks\.$/.test(text) }); // WebKit's own line for the answer with no CORS header

  cases["price-list-trial"] = opened(async (open) => {
    const { page } = await open({ own: false });
    const first = await look(page);
    await type(page, 0, { name: "Cabinets" });
    const n = (await calls()).length;
    const yes = await press(page);
    const [asked] = await since(n);
    const refused = {};
    const kinds = ["busy", "error", "stream-error", "cut", "spent"];
    await router.control({ scenario: "price-list-refused", tag: "own list", fail: { "own list": Object.fromEntries(kinds.map((kind, i) => [i + 1, kind])) } });
    for (const kind of kinds) refused[kind] = await press(page);
    const after = (await calls()).length;
    // Nothing can answer today: the page says so, and the next press asks the site again.
    await page.route("**/api/model/status", (route) => route.fulfill({ json: { state: "used-up", limit: "visitor", model: "Qwen3.8 Flash" } }));
    const spent = await press(page);
    return [
      [`with no provider connected: ${first.runs}`, first.state === "trial" && first.runs === "Trial model on: Qwen3.8 Flash, paid for by Mendby. Use your own AI provider"],
      [`where the text goes: ${first.where}`, first.where === "Nothing here is signed or sent to a contractor. The text goes through Mendby's server to its trial model, as on the main page."],
      [`${yes.answer} In one call of the site's model, ${asked?.model}, with its limit of the answer's length (${asked?.maxTokens})`, yes.answer === "Read as “Cabinets”: $180." && asked?.model === "qwen/qwen3.8-flash" && asked.maxTokens === 2048 && (await since(n)).length === 1 + kinds.length],
      ...["busy", "error", "stream-error"].map((kind) => [`${kind}: ${refused[kind].answer}`, refused[kind].answer === "The trial model is busy right now. Press the button again in a minute, or connect your own AI provider in AI model settings on the main page." && refused[kind].link === "./#assistant"]),
      [`an answer that broke off: ${refused.cut.answer}`, /^(The answer from the trial model broke off before it was complete|No answer from the trial model reached this page)\. Press the button again, or connect /.test(refused.cut.answer)],
      [`the day's allowance used up: ${refused.spent.answer} ${refused.spent.runs}`, refused.spent.answer.startsWith("The trial allowance for today ran out. ") && refused.spent.state === "needed" && refused.spent.runs === "Today's trial allowance is used up. The trial allowance comes back at 7 PM New York time. Connect your AI provider on the main page"],
      [`the visitor's own share used up: ${spent.answer}`, spent.answer === "This internet address has used its share of the trial model for today. The trial allowance comes back at 7 PM New York time. Connect your AI provider in AI model settings on the main page, then press the button again." && (await calls()).length === after],
    ];
  }, { site: "trial" });

  return cases;
}

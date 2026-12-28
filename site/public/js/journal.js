// The list "What has left this page" next to the board (#journal): a line for every request that went to a partner's site and what came
// back of it, and under them what has not been sent. It is made of the board's events only (board-sent and board-back in board.js):
// what went is told in the words of the consent card (consentWords in board-words.js), so that the two never differ. A change of the
// owner's limit while offers are in has a line too (board-limit), which says that it went to no site. The last three lines are in
// sight, the earlier ones folded over them. A recorded run sends nothing and has a list of its own, without the time. The same module
// runs in Node for the tests.
import { doorBy, limitLineWords, NOTE_MOVED } from "./board-words.js";

const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
// "10:14:07", by the visitor's clock.
const clock = (at) => at.toLocaleTimeString("en-GB");
const IN_SIGHT = 3;

export const countWords = (n) => (n ? plural(n, "request") : "nothing yet");

// What came back, in a few words (detail: of board-back). An answer of the open chat stays in the chat.
export function backWords({ kind, usd, answers, code, signed, why }) {
  return { offer: `${signed ? "signed offer" : "offer"}, $${usd}`, declined: "declined", answers: `${(answers ?? []).join(", ")}${signed ? ", signed" : ""}`,
    booked: `booked, ${code}`, chat: "an answer, in the chat" }[kind] ?? (why ? "nothing the board could take" : "no answer");
}

// What has not been sent, as long as that is so. entries: every live request of this page. The address, the apartment and the name go
// with step 3 alone, and only once the contractor's window opens. Of a text of the open chat nobody can say what it tells in words of
// its own: from then on nothing is said here.
export function footWords(entries, { whole = false } = {}) {
  if (entries.some((entry) => !entry.step)) return "";
  const limit = "Not sent to any site: your limit.";
  if (entries.some((entry) => entry.step === 3 && entry.opened !== false)) return limit;
  return `Not sent so far: ${["your address", ...(whole ? [] : ["your apartment"]), "your name"].join(", ")}. ${limit}`;
}

export const Journal = {
  entries: [],            // { id, party, host, step, says, live, at, plan, back, kind, opened, by, moved }, as they went out; moved: the tenant's note changed the visit
  recorded: [],           // the same of the recorded run that plays
  limits: [],             // the changes of the limit: { from, to, at, live, plan, after }, after: how many requests had gone by then

  sent(detail, { plan = 0, at = new Date() } = {}) {
    this[detail.live ? "entries" : "recorded"].push({ ...detail, at, plan, back: "", kind: "" });
  },

  // says: what did go, when it was less than the card said: the contractor's window was never opened.
  back(detail) {
    const entry = [...this.entries, ...this.recorded].findLast((one) => one.id === detail.id);
    if (entry) Object.assign(entry, { back: backWords(detail), kind: detail.kind, opened: detail.opened ?? null, by: detail.by ?? "", moved: Boolean(detail.moved), says: detail.says || entry.says });
  },

  // Changes with no request between them, as a slider makes them, are one: from the first to the last, and none when that is where it was.
  limit({ from, to, at, live }, { plan = 0 } = {}) {
    const after = this[live ? "entries" : "recorded"].length;
    const last = this.limits.at(-1);
    const same = last?.plan === plan && last.live === live && last.after === after;
    if (same) this.limits.pop();
    const first = same ? last.from : from;
    if (first !== to) this.limits.push({ from: first, to, at, live, plan, after });
  },

  // The lines of one repair, in the order in which they came.
  lines(plan, live) {
    const all = this[live ? "entries" : "recorded"];
    const limits = this.limits.filter((change) => change.plan === plan && change.live === live);
    return [...all.flatMap((entry, i) => [...limits.filter(({ after }) => after === i), entry]), ...limits.filter(({ after }) => after === all.length)].filter((entry) => entry.plan === plan);
  },
};

if (typeof document !== "undefined") {
  const { Board } = await import("./board.js");
  const { repair } = await import("./page.js");
  const el = document.querySelector("#journal");
  const recording = () => Boolean(Board.example?.on);

  // "10:14:07 · to sample-larkspur.pages.dev: the order, Bronx, the deadline → signed offer, $204"
  const row = (entry) => {
    const { party, host, step, says, live, at, back, kind } = entry;
    const li = Object.assign(document.createElement("li"), { className: "j-line" });
    const put = (tag, text) => {
      const el = Object.assign(document.createElement(tag), { textContent: text });
      li.append(el);
      return el;
    };
    if (live) {
      put("time", clock(at));
      li.append(" · ");
    }
    if (!host) {
      li.dataset.kind = "limit";
      put("span", limitLineWords(entry));
      return li;
    }
    Object.assign(li.dataset, { to: party, ...(step ? { of: String(step) } : {}), ...(kind ? { kind } : {}) });
    put("b", `to ${host}:`);
    li.append(" ");
    put("span", says);
    if (back) {
      li.append(" → ");
      Object.assign(put("em", back).dataset, ["declined", "failed"].includes(kind) ? { back: "no" } : {});
    }
    if (doorBy(entry.by)) {
      li.append(" ");
      put("span", `${doorBy(entry.by)}${entry.moved ? ` ${NOTE_MOVED}` : ""}`).className = "j-by";
    }
    return li;
  };

  // Drawn only when it says something else than it does.
  let drawn = "";
  const draw = () => {
    const { plans, violation } = repair;
    const all = recording() ? Journal.recorded : Journal.entries;
    const lines = Journal.lines(plans, !recording());
    const mine = all.filter((entry) => entry.plan === plans);
    const before = all.length - mine.length;
    // The answers on the board came before the page was loaded again, and so did their requests: this list has none of them.
    const lost = !recording() && Board.loadedAgain && !all.length && (repair.offers.size > 0 || repair.rejected.size > 0);
    const count = lost ? "since the page was loaded again: nothing yet" : countWords(mine.length);
    // Until the first request has gone the board and the card say that none has.
    const foot = lost || !all.length ? "" : footWords(all, { whole: Boolean(violation) && !repair.doorNeeded });
    const now = JSON.stringify([plans, count, before, foot, lines]);
    if (now === drawn) return;
    drawn = now;
    el.querySelector(".j-count").textContent = count;
    const earlier = [...(before ? [Object.assign(document.createElement("li"), { className: "j-before", textContent: `For the repair planned before: ${countWords(before)}.` })] : []), ...lines.slice(0, -IN_SIGHT).map(row)];
    el.querySelector("#all-messages").hidden = !earlier.length;
    el.querySelector(".j-earlier").replaceChildren(...earlier);
    el.querySelector(".j-lines").replaceChildren(...lines.slice(-IN_SIGHT).map(row));
    el.querySelector(".j-foot").textContent = foot;
    el.querySelector(".j-foot").hidden = !foot;
  };

  if (el) {
    document.addEventListener("board-sent", ({ detail }) => { Journal.sent(detail, { plan: repair.plans }); draw(); });
    document.addEventListener("board-back", ({ detail }) => { Journal.back(detail); draw(); });
    document.addEventListener("board-limit", ({ detail }) => { Journal.limit(detail, { plan: repair.plans }); draw(); });
    document.addEventListener("example-start", () => {
      Journal.recorded = [];
      Journal.limits = Journal.limits.filter((change) => change.live);
      draw();
    });
    document.addEventListener("example-end", draw);
    document.addEventListener("board-drawn", draw);
    draw();
  }
}

// A stand-in for the city's open data portal, for checks of copy/build_copy.py without it: the
// two datasets the script asks for, with the queries it sends ($select as a list of columns, $where
// as a correct-by cutoff, $limit and $offset, count(*)), the dataset's date in the portal's header,
// and refusals on demand. Like the portal it leaves a row's empty fields out. It also serves
// /meta.json, the copy "online now", for --previous.
//
//   const portal = await startPortal({ rows, licenses, modified });
//   portal.answers.push(503, "cut")   the next answers: an HTTP code, "cut" (a body cut short),
//                                     or null for a proper one; then proper answers again
//   portal.always = 503               every answer, until it is null again
//   portal.unknown = ["ordernumber"]  columns it does not have: a query that names one is refused
//   portal.meta = { ... }             what /meta.json answers (null: 404)
//   portal.requests                   { path, params, agent, code } of every request

import http from "node:http";

const DATASETS = { "/wvxf-dwi5.json": "rows", "/w7w3-xahh.json": "licenses" };
const due = (row) => row.newcorrectbydate ?? row.originalcorrectbydate;

export async function startPortal({ rows, licenses, modified }) {
  const portal = { rows, licenses, modified, answers: [], always: null, unknown: [], meta: null, requests: [] };
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://local");
    const params = Object.fromEntries(url.searchParams);
    const send = (code, body, headers = {}) => {
      portal.requests.push({ path: url.pathname, params, agent: req.headers["user-agent"], code });
      res.writeHead(code, { "Content-Type": "application/json", ...headers }).end(body);
    };
    if (url.pathname === "/meta.json") return portal.meta ? send(200, JSON.stringify(portal.meta)) : send(404, "Not found");
    const answer = portal.always ?? portal.answers.shift() ?? null;
    if (typeof answer === "number") return send(answer, "Service unavailable");
    let list = portal[DATASETS[url.pathname]];
    if (!list) return send(404, "Not found");
    const cutoff = /newcorrectbydate >= '([^']+)'/.exec(params.$where ?? "")?.[1];
    if (cutoff) list = list.filter((row) => due(row) >= cutoff);
    const headers = { "X-SODA2-Truth-Last-Modified": portal.modified };
    if (params.$select?.startsWith("count(*)")) return send(200, JSON.stringify([{ n: String(list.length) }]), headers);
    const columns = params.$select?.split(",");
    const none = columns?.find((column) => portal.unknown.includes(column));
    if (none) {
      return send(400, JSON.stringify({ message: `Query coordinator error: query.soql.no-such-column; No such column: ${none}`, errorCode: "query.soql.no-such-column" }));
    }
    const from = Number(params.$offset ?? 0);
    const given = (row) => Object.fromEntries(Object.entries(row).filter(([column, value]) => value && (!columns || columns.includes(column))));
    const body = JSON.stringify(list.slice(from, from + Number(params.$limit ?? 1000)).map(given));
    return send(200, answer === "cut" ? body.slice(0, -20) : body, headers);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  portal.origin = `http://127.0.0.1:${server.address().port}`;
  portal.close = () => new Promise((resolve) => server.close(resolve));
  return portal;
}

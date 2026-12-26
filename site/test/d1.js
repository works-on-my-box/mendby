// A D1 database for the tests: the binding's prepare, bind, first, all, run and batch over Node's own
// SQLite in memory, with the tables of lib/counts.sql. Every question is answered a turn later, as over
// a network, so two calls at once come between each other's questions.
import { readFile } from "node:fs/promises";

// Node 22.13 or later has it; without it the tests on the counters are skipped.
const sqlite = await import("node:sqlite").catch(() => null);
export const NO_SQLITE = sqlite ? false : "needs node:sqlite (Node 22.13 or later)";

export async function openD1({ tables = true } = {}) {
  const db = new sqlite.DatabaseSync(":memory:");
  if (tables) db.exec(await readFile(new URL("../lib/counts.sql", import.meta.url), "utf8"));
  const turn = () => new Promise((resolve) => setImmediate(resolve));
  const d1 = { asked: 0, trouble: null }; // trouble: called before every question, to fail or to hang
  const ask = async (work) => {
    d1.asked += 1;
    await d1.trouble?.();
    await turn();
    return work();
  };
  const statement = (sql, values = []) => {
    const rows = () => db.prepare(sql).all(...values).map((row) => ({ ...row }));
    return {
      rows,
      bind: (...given) => statement(sql, given),
      first: () => ask(() => rows()[0] ?? null),
      all: () => ask(() => ({ success: true, results: rows() })),
      run: () => ask(() => ({ success: true, results: rows() })),
    };
  };
  d1.prepare = (sql) => statement(sql);
  d1.batch = (statements) => ask(() => {
    db.exec("BEGIN");
    const results = statements.map((s) => ({ success: true, results: s.rows() }));
    db.exec("COMMIT");
    return results;
  });
  d1.read = (sql, ...values) => statement(sql, values).rows(); // for the test itself
  return d1;
}

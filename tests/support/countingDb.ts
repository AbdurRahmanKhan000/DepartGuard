import type { Db } from "@/data/db";

/** Wraps a database so that a test can count the queries a piece of work sends (defect D-05). */
export function countingDb(db: Db): { db: Db; count: () => number; reset: () => void } {
  let n = 0;
  const wrap = (d: Db): Db => ({
    kind: d.kind,
    query: (sql: string, params?: unknown[]) => { n++; return d.query(sql, params); },
    exec: (sql: string) => { n++; return d.exec(sql); },
    tx: (fn: (tx: Db) => Promise<unknown>) => d.tx((t) => fn(wrap(t))),
    close: () => d.close(),
  }) as Db;
  return { db: wrap(db), count: () => n, reset: () => { n = 0; } };
}

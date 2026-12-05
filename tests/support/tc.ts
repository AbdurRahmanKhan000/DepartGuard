import { it } from "vitest";
import { writeCase, type CaseMeta } from "./caseLog";

type Recorder = { actual: (text: string) => void };

/** Declares one logged test case (see caseLog.ts). `t.actual()` records what was observed. */
export function tc(meta: CaseMeta, fn: (t: Recorder) => Promise<void> | void, timeout?: number) {
  it(`${meta.id} ${meta.title}`, async () => {
    let actual = "";
    const started = Date.now();
    const file = meta.level === "NFR" ? "nfr" : meta.level.toLowerCase();
    try {
      await fn({ actual: (text) => { actual = text; } });
      writeCase(file, { ...meta, actual: actual || "As expected.", result: "Pass", ms: Date.now() - started, ranAt: new Date().toISOString() });
    } catch (err) {
      const message = String((err as Error).message ?? err).split("\n").slice(0, 6).join(" ").slice(0, 600);
      writeCase(file, { ...meta, actual: (actual ? actual + " | " : "") + message, result: "Fail", ms: Date.now() - started, ranAt: new Date().toISOString() });
      throw err;
    }
  }, timeout);
}

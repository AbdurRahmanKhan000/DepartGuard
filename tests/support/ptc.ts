import { test, type Page } from "@playwright/test";
import { writeCase, type CaseMeta } from "./caseLog";

type Recorder = { actual: (text: string) => void };

/** One logged system-level test case (see caseLog.ts). */
export function ptc(meta: CaseMeta, fn: (ctx: { page: Page; t: Recorder }) => Promise<void>, file?: string) {
  test(`${meta.id} ${meta.title}`, async ({ page }) => {
    let actual = "";
    const started = Date.now();
    const out = file ?? (meta.level === "Release" ? "release" : meta.level === "NFR" ? "nfr-system" : "system");
    try {
      await fn({ page, t: { actual: (text) => { actual = text; } } });
      writeCase(out, { ...meta, actual: actual || "As expected.", result: "Pass", ms: Date.now() - started, ranAt: new Date().toISOString() });
    } catch (err) {
      const message = String((err as Error).message ?? err).replace(/\u001b\[[0-9;]*m/g, "").split("\n").slice(0, 8).join(" ").slice(0, 700);
      writeCase(out, { ...meta, actual: (actual ? actual + " | " : "") + message, result: "Fail", ms: Date.now() - started, ranAt: new Date().toISOString() });
      throw err;
    }
  });
}

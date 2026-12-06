/**
 * How much of a Bureau list is stored (fix round after the live test, problem 2).
 *
 * The Bureau's own page states the total of its list. A stored list is "complete" only when that
 * total is known AND the number of stored records is at least the stored percentage of it.
 * While a list is not complete, "not found on the list" proves nothing: the agent or the
 * permission may be on a page that has not been uploaded. Pure: no database, no web code, no AI.
 */

/** The figures the stored data gives for one list. */
export type CoverageFigures = {
  /** Records of the list held in the system. */
  stored: number;
  /** The total the Bureau's page states, from the page with the newest collection date; null when no stored page stated one. */
  statedTotal: number | null;
  /** Stored setting coverage.complete_percent. */
  completePercent: number;
};

export type Coverage = CoverageFigures & {
  /** True only when the total is known and enough of it is stored. */
  complete: boolean;
};

/**
 * Null when the figures were not given at all. That is the case only for the answers kept with a case
 * saved before this change (NFR-18): such a case is worked out again by the rule of its day.
 */
export function coverageOf(f: Partial<CoverageFigures> | null | undefined): Coverage | null {
  if (!f || typeof f.stored !== "number") return null;
  const statedTotal = typeof f.statedTotal === "number" && f.statedTotal > 0 ? f.statedTotal : null;
  const percent = typeof f.completePercent === "number" && Number.isFinite(f.completePercent) ? f.completePercent : 100;
  // Whole-number comparison, so that 5,356 of 5,357 at 100 per cent is never rounded up to complete.
  const complete = statedTotal !== null && f.stored * 100 >= statedTotal * percent;
  return { stored: f.stored, statedTotal, completePercent: percent, complete };
}

/** True when "not found" on this list must not be read as "does not exist". */
export const notComplete = (c: Coverage | null | undefined): c is Coverage => !!c && !c.complete;

const n = (v: number) => v.toLocaleString("en");

/** "1%", "less than 1%", "99%": always rounded down, so an incomplete list never reads as 100%. */
export function percentText(stored: number, total: number): string {
  if (stored >= total) return "100%";
  const p = Math.floor((stored * 100) / total);
  return p < 1 && stored > 0 ? "less than 1%" : `${p}%`;
}

const NOUN = { licence_list: { one: "licence", many: "licences", list: "list of licensed overseas employment promoters" }, foreign_jobs: { one: "job line", many: "job lines", list: "list of approved foreign jobs" } } as const;
type ListName = keyof typeof NOUN;

/** For the worker: "This system holds 50 of the 5,357 licences on the Bureau's list ..." */
export function holdsText(source: ListName, c: Coverage): string {
  const w = NOUN[source];
  const stored = `${n(c.stored)} ${c.stored === 1 ? w.one : w.many}`;
  return c.statedTotal === null
    ? `This system holds ${stored} and does not know how many the Bureau's ${w.list} has in all`
    : `This system holds ${n(c.stored)} of the ${n(c.statedTotal)} ${w.many} on the Bureau's ${w.list}`;
}

/** For the admin's "Import records" page. */
export function adminCoverageText(source: ListName, c: Coverage): string {
  const name = source === "licence_list" ? "Licence list" : "Foreign jobs list";
  if (c.statedTotal === null) return `${name}: ${n(c.stored)} stored; the Bureau's total is not known. Upload a saved page of this list again to learn it.`;
  const share = `${name}: ${n(c.stored)} of ${n(c.statedTotal)} stored (${percentText(c.stored, c.statedTotal)})`;
  if (c.complete) return `${share}. Complete.`;
  const needed = c.completePercent === 100 ? "" : ` It counts as complete at ${c.completePercent}%.`;
  return `${share}. Not complete: until the other pages are uploaded, a check says "could not be confirmed" for what it does not find on this list.${needed}`;
}

export const COVERAGE_NOTICE_CODE = "coverage.licence_list_incomplete";

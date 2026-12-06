/** FR-17, FR-18, NFR-11, NFR-19: data date for each source, age warnings, stored-copy statement. */
import { daysBetween, formatDate } from "@/domain/dates";
import { coverageOf } from "../coverage";
import { SOURCE_LABELS, STORED_COPY_STATEMENT, type CheckFilter, type SourceDate } from "../types";

export const OLD_AFTER_DAYS = 14;
export const VERY_OLD_AFTER_DAYS = 30;

export function describeSource(source: string, collectionDate: string, today: string): SourceDate {
  const ageDays = daysBetween(collectionDate, today);
  const warning = ageDays > VERY_OLD_AFTER_DAYS ? "very_old" : ageDays > OLD_AFTER_DAYS ? "old" : "none";
  const label = SOURCE_LABELS[source] ?? source;
  const message =
    warning === "very_old"
      ? `Strong warning: this list was collected ${ageDays} days ago, on ${formatDate(collectionDate)}. That is more than ${VERY_OLD_AFTER_DAYS} days. ${source === "foreign_jobs" ? "A permission may have been granted, used up or withdrawn since then." : "A licence may have been suspended, cancelled or renewed since then."} Confirm with the Bureau before you rely on this result.`
      : warning === "old"
        ? `Warning: this list was collected ${ageDays} days ago, on ${formatDate(collectionDate)}. That is more than ${OLD_AFTER_DAYS} days. Something may have changed since then.`
        : null;
  return { source, label, collectionDate, ageDays, warning, message };
}

export const dataDateFilter: CheckFilter = {
  name: "data date",
  requirements: ["FR-17", "FR-18", "NFR-11", "NFR-19"],
  async apply(ctx) {
    ctx.result.statement = STORED_COPY_STATEMENT;
    const all = await ctx.data.sourceDates();
    // FR-76, NFR-11: a direct offer is not checked against the Bureau's lists, so no list is "used" for it.
    if (ctx.offer.offerType === "direct") return;
    const dates = all.filter((d) => d.source === "licence_list" || d.source === "foreign_jobs");
    if (!dates.some((d) => d.source === "licence_list")) {
      ctx.result.ran = false;
      ctx.result.notRunReason =
        "The check cannot run yet because no official data has been loaded into the system. Please try again after the Bureau's licence list has been loaded.";
      ctx.stop = true;
      return;
    }
    // Problem 2: how much of each list is stored travels with the list's date.
    ctx.result.sources = dates.map((d) => ({ ...describeSource(d.source, d.collectionDate, ctx.today), coverage: coverageOf(d) }));
  },
};

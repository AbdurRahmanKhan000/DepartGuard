/**
 * The checking engine. Pipe-and-filter: an offer goes down a fixed line of filters,
 * each making one check and adding its findings. Facade: `runCheck` is the single way in.
 *
 * Standing design rule: written rules and stored records decide. There is no AI in this
 * engine, and the same offer against the same data always gives the same findings (NFR-05).
 *
 * Increment 1 reports findings only. The three-level verdict is added in Increment 2.
 */
import { todayInPakistan, type IsoDate } from "@/domain/dates";
import type { Offer } from "@/domain/types";
import { closestMatchesFilter } from "./filters/closestMatches";
import { copycatFilter } from "./filters/copycat";
import { dataDateFilter } from "./filters/dataDate";
import { detailsComparisonFilter } from "./filters/detailsComparison";
import { exactNumberFilter } from "./filters/exactNumber";
import { licenceStatusFilter } from "./filters/licenceStatus";
import { STORED_COPY_STATEMENT, type CheckContext, type CheckFilter, type CheckResult, type OfficialData } from "./types";

/** The line of filters, in order. A later increment adds its filters here. */
export const INCREMENT_1_PIPELINE: readonly CheckFilter[] = [
  dataDateFilter, //          FR-17, FR-18
  exactNumberFilter, //       FR-12
  closestMatchesFilter, //    FR-13
  copycatFilter, //           FR-14
  licenceStatusFilter, //     FR-15
  detailsComparisonFilter, // FR-16
];

export async function runCheck(
  offer: Offer,
  data: OfficialData,
  today: IsoDate = todayInPakistan(),
  pipeline: readonly CheckFilter[] = INCREMENT_1_PIPELINE,
): Promise<CheckResult> {
  const ctx: CheckContext = {
    offer, today, data, stop: false,
    scratch: { numberEntered: false, nameCandidates: [] },
    result: { ran: true, notRunReason: null, checkedOn: today, offer, matched: null, closest: [], findings: [], sources: [], statement: STORED_COPY_STATEMENT },
  };
  for (const filter of pipeline) {
    await filter.apply(ctx);
    if (ctx.stop) break;
  }
  return ctx.result;
}

export type { CheckResult, Finding, OfficialData } from "./types";

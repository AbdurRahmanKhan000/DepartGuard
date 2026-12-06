/**
 * The checking engine. Pipe-and-filter: an offer goes down a fixed line of filters,
 * each making one check and adding its findings. Facade: `runCheck` is the single way in.
 *
 * Standing design rule: written rules and stored records decide. There is no AI in this
 * engine, and the same offer against the same data always gives the same findings (NFR-05).
 *
 * Increment 1 made the agent checks. Increment 2 adds the permission checks, the money checks
 * and the three-level verdict with its reasons. Increment 3 adds the wording check.
 */
import { todayInPakistan, type IsoDate } from "@/domain/dates";
import type { Offer } from "@/domain/types";
import { closestMatchesFilter } from "./filters/closestMatches";
import { copycatFilter } from "./filters/copycat";
import { dataDateFilter } from "./filters/dataDate";
import { detailsComparisonFilter } from "./filters/detailsComparison";
import { exactNumberFilter } from "./filters/exactNumber";
import { agentOutcomeFilter } from "./filters/agentOutcome";
import { agentOnly, directOfferFilter } from "./filters/directOffer";
import { guidanceFilter } from "./filters/guidance";
import { licenceStatusFilter } from "./filters/licenceStatus";
import { moneyFilter } from "./filters/money";
import { permissionFilter } from "./filters/permission";
import { verdictFilter } from "./filters/verdict";
import { wordingFilter } from "./filters/wording";
import { STORED_COPY_STATEMENT, type CheckContext, type CheckFilter, type CheckResult, type OfficialData } from "./types";

/** The line of filters, in order. A later increment adds its filters here. */
export const CHECK_PIPELINE: readonly CheckFilter[] = [
  dataDateFilter, //                       FR-17, FR-18
  directOfferFilter, //                    FR-76
  agentOnly(exactNumberFilter), //         FR-12
  agentOnly(closestMatchesFilter), //      FR-13
  agentOnly(copycatFilter), //             FR-14
  agentOnly(licenceStatusFilter), //       FR-15
  agentOnly(detailsComparisonFilter), //   FR-16
  agentOnly(agentOutcomeFilter), //        FR-28 (no licence found)
  agentOnly(permissionFilter), //          FR-21, FR-22, FR-23
  moneyFilter, //                          FR-24 to FR-27
  wordingFilter, //                        FR-39
  verdictFilter, //                        FR-28 to FR-31, FR-77
  guidanceFilter, //                       FR-32, FR-33
];

/** The name the line had in Increment 1, kept for the tests written then. */
export const INCREMENT_1_PIPELINE = CHECK_PIPELINE;

export async function runCheck(
  offer: Offer,
  data: OfficialData,
  today: IsoDate = todayInPakistan(),
  pipeline: readonly CheckFilter[] = CHECK_PIPELINE,
): Promise<CheckResult> {
  const ctx: CheckContext = {
    offer, today, data, stop: false,
    scratch: { numberEntered: false, nameCandidates: [] },
    result: { ran: true, notRunReason: null, checkedOn: today, offer, matched: null, closest: [], findings: [], sources: [], statement: STORED_COPY_STATEMENT,
      verdict: null, flags: [], notMade: [], notice: null, permission: [], legalFees: null, guidance: { questions: [], documents: [] }, offices: { district: offer.district, forDistrict: null, all: [] },
    },
  };
  for (const filter of pipeline) {
    await filter.apply(ctx);
    if (ctx.stop) break;
  }
  return ctx.result;
}

export { COVERAGE_NOTICE_CODE, coverageOf, type Coverage } from "./coverage";
export type { CheckNotMade, CheckResult, Finding, Flag, Notice, OfficialData, Verdict, VerdictLevel } from "./types";

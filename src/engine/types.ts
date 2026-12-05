/** Types of the checking engine. The engine has no database, no web framework and no AI inside it. */
import type { IsoDate } from "@/domain/dates";
import type { Zone } from "@/domain/licenceNumber";
import type { Licence, Offer } from "@/domain/types";

/**
 * What the engine needs from the stored official data. The engine depends on this
 * interface only (GRASP: Indirection, Protected Variations); the database sits behind it.
 */
export interface OfficialData {
  zones(): Promise<Zone[]>;
  licencesByNumber(number: number, zoneCode: string | null): Promise<Licence[]>;
  nearestByName(normalisedName: string): Promise<Licence[]>;
  sourceDates(): Promise<{ source: string; collectionDate: IsoDate }[]>;
}

export type FindingKind =
  | "matches" //      the entered detail agrees with the official record
  | "attention" //    something the worker should look at
  | "information" //  a plain fact
  | "not_checked"; // a check that could not be made because a detail was not given

export type Fact = { label: string; entered?: string; official?: string };

export type Finding = {
  code: string; //        stable name used by tests, for example "copycat.possible"
  requirement: string; // the requirement the finding comes from, for example "FR-14"
  kind: FindingKind;
  title: string;
  detail: string;
  facts?: Fact[];
};

export type ClosestMatch = { licence: Licence; score: number; nameClose: boolean; cityMatches: boolean | null };

export type SourceDate = {
  source: string;
  label: string;
  collectionDate: IsoDate;
  ageDays: number;
  warning: "none" | "old" | "very_old";
  message: string | null;
};

export type CheckResult = {
  /** False when the check could not run at all (no official data in the system yet). */
  ran: boolean;
  notRunReason: string | null;
  checkedOn: IsoDate;
  offer: Offer;
  matched: { licence: Licence; by: "number" | "name" } | null;
  closest: ClosestMatch[];
  findings: Finding[];
  sources: SourceDate[];
  /** FR-18 and NFR-19: the stored-copy statement naming the Bureau. */
  statement: string;
};

/** What travels down the pipe from one filter to the next. */
export type CheckContext = {
  readonly offer: Offer;
  readonly today: IsoDate;
  readonly data: OfficialData;
  result: CheckResult;
  /** Set by a filter to stop the pipe (for example when there is no official data). */
  stop: boolean;
  /** Working values handed from one filter to a later one. */
  scratch: { numberEntered: boolean; nameCandidates: ClosestMatch[] };
};

/** One check. Strategy pattern: every filter has this same shape and can be tested alone. */
export interface CheckFilter {
  readonly name: string;
  readonly requirements: string[];
  apply(ctx: CheckContext): Promise<void>;
}

export const STORED_COPY_STATEMENT =
  "This result is based on a stored copy of the public lists of the Bureau of Emigration and Overseas Employment. It is not a live link to the Bureau, so a change the Bureau made after the date shown will not appear here.";

export const SOURCE_LABELS: Record<string, string> = {
  licence_list: "Bureau list of licensed overseas employment promoters",
};

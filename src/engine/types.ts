/** Types of the checking engine. The engine has no database, no web framework and no AI inside it. */
import type { IsoDate } from "@/domain/dates";
import type { Zone } from "@/domain/licenceNumber";
import type { WarningPhrase } from "@/domain/wording";
import type { Coverage, CoverageFigures } from "./coverage";
import type { ForeignJob, GuidanceItem, LegalFee, LegalFeeKind, Licence, Offer, ProtectorOffice, VerdictSettings } from "@/domain/types";

/**
 * What the engine needs from the stored official data. The engine depends on this
 * interface only (GRASP: Indirection, Protected Variations); the database sits behind it.
 */
export interface OfficialData {
  zones(): Promise<Zone[]>;
  licencesByNumber(number: number, zoneCode: string | null): Promise<Licence[]>;
  nearestByName(normalisedName: string): Promise<Licence[]>;
  /**
   * FR-17: the newest collection date of each list. Fix round, problem 2: with it, how much of the list is stored.
   * The three coverage figures are left out only by answers kept with a case saved before that change.
   */
  sourceDates(): Promise<({ source: string; collectionDate: IsoDate } & Partial<CoverageFigures>)[]>;
  // Increment 2
  /** FR-21: the job lines stored under this permission number (none when it is not on the list). */
  permissionLines(permissionNumber: string): Promise<ForeignJob[]>;
  /** FR-24: the legal fee items, stored settings. */
  legalFees(): Promise<LegalFee[]>;
  /** FR-28, FR-29: the weight of each flag and the point totals, stored settings. */
  verdictSettings(): Promise<VerdictSettings>;
  /** FR-23: other ways of writing a country ("ksa" for "saudi arabia"), small letters. */
  countryAliases(): Promise<{ alias: string; country: string }[]>;
  /** FR-32: the questions to ask and the documents to demand. */
  guidance(): Promise<GuidanceItem[]>;
  /** FR-33: the office that serves the district (null when not known) and the whole office list. */
  protectorOffices(district: string | null): Promise<{ forDistrict: ProtectorOffice | null; all: ProtectorOffice[] }>;
  // Increment 3
  /** FR-39: the stored warning phrases that are switched on. */
  warningPhrases(): Promise<WarningPhrase[]>;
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
  /** FR-30: the official record or the stored setting the finding rests on, with its date. */
  basis?: string;
};

export type VerdictLevel = "danger" | "caution" | "no_red_flags";

/** FR-28, FR-29: the three-level verdict and how it was reached. */
export type Verdict = {
  level: VerdictLevel;
  /** "Danger", "Caution" or "No red flags found". */
  label: string;
  /** "hard_rule": one flag alone gave Danger. "points": the point total decided. "none": no flag was raised. */
  decidedBy: "hard_rule" | "points" | "none";
  points: number;
  dangerPoints: number;
  summary: string;
};

/** One reason for the verdict (FR-30): a raised flag, its weight and what it rests on. */
export type Flag = { code: string; requirement: string; title: string; detail: string; basis: string; points: number; hardRule: boolean };

/** A plain statement shown at the top of the result, next to the verdict. It carries no points. */
export type Notice = { code: string; requirement: string; title: string; detail: string };

export type CheckNotMade = { code: string; requirement: string; title: string; detail: string };

export type LegalFeeSummary = { kind: LegalFeeKind; items: LegalFee[]; total: number; lastConfirmed: IsoDate };

export type ClosestMatch = { licence: Licence; score: number; nameClose: boolean; cityMatches: boolean | null };

export type SourceDate = {
  source: string;
  label: string;
  collectionDate: IsoDate;
  ageDays: number;
  warning: "none" | "old" | "very_old";
  message: string | null;
  /** How much of the list is stored (problem 2). Null or absent when the figures were not recorded (a case saved before the change). */
  coverage?: Coverage | null;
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
  // Increment 2
  /** Null when the check did not run. */
  verdict: Verdict | null;
  /** FR-30: the reasons for the verdict, heaviest first. Empty when no flag was raised. */
  flags: Flag[];
  /** FR-77: the checks that were not made because a detail was not given. */
  notMade: CheckNotMade[];
  /**
   * A plain statement shown at the top of the result. FR-76: agent details typed on a direct offer were not checked.
   * Fix round, problem 2: no licence was matched and the stored licence list is not complete. Null otherwise.
   */
  notice: Notice | null;
  /** FR-21: the job lines of the permission number entered, when it is on the list. */
  permission: ForeignJob[];
  /** FR-24, FR-25: the legal fees for this kind of offer. */
  legalFees: LegalFeeSummary | null;
  /** FR-32 */
  guidance: { questions: string[]; documents: string[] };
  /** FR-33 */
  offices: { district: string | null; forDistrict: ProtectorOffice | null; all: ProtectorOffice[] };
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
  scratch: { numberEntered: boolean; nameCandidates: ClosestMatch[]; /** FR-12: set when the number entered is stored under another zone only; a sentence saying where. */ numberElsewhere?: string };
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
  foreign_jobs: "Bureau list of approved foreign jobs",
};

export const VERDICT_LABELS: Record<VerdictLevel, string> = { danger: "Danger", caution: "Caution", no_red_flags: "No red flags found" };

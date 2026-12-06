import type { IsoDate } from "@/domain/dates";
import type { BranchOffice, LicenceStatus } from "@/domain/types";

/** One licence row read from an official page, before it is stored. */
export type LicenceRow = {
  position: number; // place on the page, starting at 1
  licenceNumber: number;
  zoneCode: string;
  title: string | null;
  proprietor: string | null;
  status: LicenceStatus;
  expiryDate: IsoDate | null;
  headOfficeAddress: string | null;
  headOfficeCity: string | null;
  phones: string[];
  branches: BranchOffice[];
};

/** One approved foreign job row read from an official page, before it is stored (FR-19). */
export type ForeignJobRow = {
  position: number;
  permissionNumber: string;
  /** The Bureau's own number of the job line, taken from the row's link; null when the row has none. */
  jobNumber: string | null;
  jobTitle: string | null;
  jobsAvailable: number | null;
  jobsTotal: number | null;
  salaryText: string | null;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  placeOfDuty: string | null;
  country: string | null;
  grantDate: IsoDate | null;
  oepLicenceNumber: number | null;
  oepZoneName: string | null;
  oepName: string | null;
};

export type RejectedRow = { position: number; reason: string; rowText: string };

export type PageReadResult<Row = LicenceRow> =
  | { recognised: true; rows: Row[]; rejected: RejectedRow[]; /** The total the page states for its whole list; null or absent when the page does not state one. */ statedTotal?: number | null }
  | { recognised: false; reason: string; /** True when the file is this reader's kind of page but cannot be used (a column missing, no rows). */ ownPage?: boolean };

export type OfficialSource = "licence_list" | "foreign_jobs";

/** How an import is recorded: under one of the Bureau's lists, or as a file that no page reader knew (problem 5c). */
export type RecordedSource = OfficialSource | "not_recognised";

/**
 * Adapter interface: one implementation for each kind of official page.
 * Increment 1 has the licence list, Increment 2 the foreign jobs page; the complaints
 * page is added in Increment 4. The import service does not know any page's layout.
 */
export interface OfficialPageReader<Row = LicenceRow, Source extends OfficialSource = "licence_list"> {
  readonly source: Source;
  readonly sourceLabel: string;
  read(file: { name: string; bytes: Uint8Array }): PageReadResult<Row>;
}

export type LicenceListReader = OfficialPageReader<LicenceRow, "licence_list">;
export type ForeignJobsReader = OfficialPageReader<ForeignJobRow, "foreign_jobs">;

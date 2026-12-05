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

export type RejectedRow = { position: number; reason: string; rowText: string };

export type PageReadResult =
  | { recognised: true; rows: LicenceRow[]; rejected: RejectedRow[] }
  | { recognised: false; reason: string };

/**
 * Adapter interface: one implementation for each kind of official page.
 * Increment 1 has the licence list; the foreign jobs and complaints pages
 * are added in Increments 2 and 4 without touching the import service.
 */
export interface OfficialPageReader {
  readonly source: "licence_list";
  readonly sourceLabel: string;
  read(file: { name: string; bytes: Uint8Array }): PageReadResult;
}

/** The words of the problem domain, shared by every layer. No behaviour here. */
import type { IsoDate } from "./dates";

export const LICENCE_STATUSES = ["Valid", "Expired", "Suspended", "Cancelled", "Surrendered", "Invalid"] as const;
export type LicenceStatus = (typeof LICENCE_STATUSES)[number];

export type BranchOffice = { address: string; city: string | null; phones: string[] };

/** One Bureau licence record (FR-01). A field the Bureau left empty is null ("not given"). */
export type Licence = {
  id: number;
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
  collectionDate: IsoDate;
};

export const ROLES = ["worker", "returnee", "moderator", "analyst", "admin"] as const;
export type Role = (typeof ROLES)[number];

export const ROLE_LABELS: Record<Role | "visitor", string> = {
  visitor: "Visitor",
  worker: "Worker / family",
  returnee: "Returnee / mentor",
  moderator: "Moderator",
  analyst: "Analyst",
  admin: "Admin",
};

export const PAYMENT_ROUTES = [
  { value: "company_account", label: "Bank account in the company's name" },
  { value: "personal_account", label: "Personal bank account" },
  { value: "mobile_wallet", label: "Mobile wallet (JazzCash, Easypaisa or similar)" },
  { value: "cash_receipt", label: "Cash with a receipt" },
  { value: "cash_no_receipt", label: "Cash without a receipt" },
  { value: "other", label: "Other" },
] as const;
export type PaymentRoute = (typeof PAYMENT_ROUTES)[number]["value"];

export type OfferType = "agent" | "direct";

/** An offer as entered (FR-11, FR-74). A field that was not entered is null. */
export type Offer = {
  agentName: string | null;
  licenceNumber: string | null;
  phone: string | null;
  officeCity: string | null;
  destinationCountry: string | null;
  jobTitle: string | null;
  promisedSalary: number | null;
  amountAsked: number | null;
  paymentRoute: PaymentRoute | null;
  permissionNumber: string | null;
  offerType: OfferType;
  district: string | null;
  offerText: string | null;
};

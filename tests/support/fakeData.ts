import { trigramSimilarity } from "@/domain/similarity";
import { normaliseName } from "@/domain/text";
import fs from "node:fs";
import path from "node:path";
import type { ForeignJob, GuidanceItem, LegalFee, LegalFeeKind, Licence, Offer, ProtectorOffice, ScoringRule, VerdictSettings } from "@/domain/types";
import type { OfficialData } from "@/engine/types";
import type { WarningPhrase } from "@/domain/wording";
import { SHIPPED_PHRASES } from "./phrases";

export const ZONES = [
  { code: "RWP", name: "Rawalpindi" }, { code: "LHR", name: "Lahore" }, { code: "KAR", name: "Karachi" },
  { code: "PWR", name: "Peshawar" }, { code: "SKT", name: "Sialkot" }, { code: "GRT", name: "Gujrat" },
];

let nextId = 1;
export function licence(over: Partial<Licence> = {}): Licence {
  return {
    id: nextId++, licenceNumber: 9001, zoneCode: "PWR", title: "Zarfin Gulf Overseas Services", proprietor: "Arlen Dovik",
    status: "Valid", expiryDate: "2027-12-31", headOfficeAddress: "Office 4, Pearl Plaza, Sample Street 2, Peshawar, Khyber Pakhtunkhwa",
    headOfficeCity: "Peshawar", phones: ["091-9000111", "03990000222"], branches: [], collectionDate: "2026-12-01", ...over,
  };
}

// The starting settings are read from the migration file that ships them, so the unit tests
// of the engine use the very values the system starts with (NFR-17).
const SETTINGS_SQL = fs.readFileSync(path.join(__dirname, "..", "..", "db", "migrations", "0004_increment_2_settings.sql"), "utf8");
const block = (table: string) => { const m = new RegExp(`insert into ${table} \\([^)]*\\) values([\\s\\S]*?);\\n`).exec(SETTINGS_SQL); if (!m) throw new Error(`no starting values for ${table}`); return m[1]; };
const tuples = (table: string): string[][] =>
  [...block(table).matchAll(/\(((?:'(?:[^']|'')*'|[^()'])*)\)/g)].map((m) => [...m[1].matchAll(/'((?:[^']|'')*)'|([^,\s][^,]*)/g)].map((v) => (v[1] !== undefined ? v[1].replace(/''/g, "'") : v[2].trim())));

export const SHIPPED_FEES: LegalFee[] = tuples("legal_fee").map((t) => ({ kind: t[0] as LegalFeeKind, code: t[1], label: t[2], amount: Number(t[3]), lastConfirmed: t[5] }));
export const SHIPPED_RULES: ScoringRule[] = tuples("scoring_rule").map((t) => ({ flagCode: t[0], points: Number(t[2]), hardRule: t[3] === "true" }));
const setting = (key: string) => Number(tuples("check_setting").find((t) => t[0] === key)![1]);
export const SHIPPED_SETTINGS: VerdictSettings = { rules: SHIPPED_RULES, dangerPoints: setting("verdict.danger_points"), unlistedFlagPoints: setting("verdict.unlisted_flag_points"), salaryTolerancePercent: setting("salary.tolerance_percent") };
export const SHIPPED_GUIDANCE: GuidanceItem[] = tuples("guidance_item").map((t) => ({ kind: t[0] as GuidanceItem["kind"], appliesTo: t[1] as GuidanceItem["appliesTo"], text: t[3] }));
export const SHIPPED_OFFICES: ProtectorOffice[] = tuples("protector_office").map((t) => { const v = (i: number) => (t[i] === "null" ? null : t[i]); return { name: t[0], city: t[1], address: v(2), phone: v(3), email: v(4), note: v(5) }; });
export const SHIPPED_ALIASES = tuples("country_alias").map((t) => ({ alias: t[0], country: t[1] }));

// Fix round after the live test: the scoring rows and the setting that migration 0007 adds, read from that file (NFR-17).
const FIX_SQL = fs.readFileSync(path.join(__dirname, "..", "..", "db", "migrations", "0007_fix_live_coverage.sql"), "utf8");
export const FIX_LIVE_RULES: ScoringRule[] = [...FIX_SQL.slice(FIX_SQL.indexOf("insert into scoring_rule")).matchAll(/\('([a-z_.]+)',\s*'(?:[^']|'')*',\s*(\d+),\s*(true|false)\)/g)].map((m) => ({ flagCode: m[1], points: Number(m[2]), hardRule: m[3] === "true" }));
export const SHIPPED_COMPLETE_PERCENT = Number(/\('coverage\.complete_percent',\s*(\d+)/.exec(FIX_SQL)![1]);
/** The settings as they are after migration 0007. */
export const SETTINGS_AFTER_FIX: VerdictSettings = { ...SHIPPED_SETTINGS, rules: [...SHIPPED_RULES, ...FIX_LIVE_RULES] };
/** One list's date with how much of it is stored (problem 2). `total` null = the Bureau's total is not known. */
export const sourceWithCoverage = (source: "licence_list" | "foreign_jobs", stored: number, total: number | null, completePercent = SHIPPED_COMPLETE_PERCENT, collectionDate = "2026-12-01") =>
  ({ source, collectionDate, stored, statedTotal: total, completePercent });

let nextJobId = 1;
export function job(over: Partial<ForeignJob> = {}): ForeignJob {
  return {
    id: nextJobId++, permissionNumber: "5550001", jobTitle: "TRUCK DRIVER", jobsAvailable: 2, jobsTotal: 5, salaryText: "1500 Rial (SAR)", salaryMin: 1500, salaryMax: 1500,
    salaryCurrency: "Rial (SAR)", placeOfDuty: "Riyadh, Saudi Arabia", country: "Saudi Arabia", grantDate: "2026-11-20", oepLicenceNumber: 9001, oepZoneName: "Peshawar",
    oepZoneCode: "PWR", oepName: "Zarfin Gulf Overseas Services", collectionDate: "2026-12-01", ...over,
  };
}

export type FakeExtras = { jobs?: ForeignJob[]; fees?: LegalFee[]; settings?: VerdictSettings; guidance?: GuidanceItem[]; offices?: ProtectorOffice[]; officeByDistrict?: Record<string, string>; phrases?: WarningPhrase[] };

export const BOTH_SOURCES = [{ source: "licence_list", collectionDate: "2026-12-01" }, { source: "foreign_jobs", collectionDate: "2026-12-01" }];

/** Official data held in memory, for testing the engine without any database. */
export function fakeData(licences: Licence[], sourceDates: Awaited<ReturnType<OfficialData["sourceDates"]>> = [{ source: "licence_list", collectionDate: "2026-12-01" }], extras: FakeExtras = {}): OfficialData {
  const offices = extras.offices ?? SHIPPED_OFFICES;
  const byDistrict = extras.officeByDistrict ?? { Peshawar: "Peshawar", Lahore: "Lahore", Islamabad: "Rawalpindi" };
  return {
    permissionLines: async (number) => (extras.jobs ?? []).filter((j) => j.permissionNumber === number),
    legalFees: async () => extras.fees ?? SHIPPED_FEES,
    verdictSettings: async () => extras.settings ?? SHIPPED_SETTINGS,
    countryAliases: async () => SHIPPED_ALIASES,
    guidance: async () => extras.guidance ?? SHIPPED_GUIDANCE,
    protectorOffices: async (district) => ({ forDistrict: (district && offices.find((o) => o.city === byDistrict[district])) || null, all: offices }),
    zones: async () => ZONES,
    licencesByNumber: async (number, zone) => licences.filter((l) => l.licenceNumber === number && (!zone || l.zoneCode === zone)),
    nearestByName: async (name) =>
      licences
        .map((l) => ({ l, s: Math.max(trigramSimilarity(name, normaliseName(l.title)), trigramSimilarity(name, normaliseName(l.proprietor))) }))
        .filter((x) => x.s > 0.15)
        .sort((a, b) => b.s - a.s || a.l.licenceNumber - b.l.licenceNumber)
        .slice(0, 40)
        .map((x) => x.l),
    sourceDates: async () => sourceDates,
    warningPhrases: async () => extras.phrases ?? SHIPPED_PHRASES, // Increment 3: the list as shipped, unless a test gives its own
  };
}

export function offer(over: Partial<Offer> = {}): Offer {
  return {
    agentName: null, licenceNumber: null, phone: null, officeCity: null, destinationCountry: null, jobTitle: null,
    promisedSalary: null, amountAsked: null, paymentRoute: null, permissionNumber: null, offerType: "agent", district: null, offerText: null, ...over,
  };
}

export const TODAY = "2026-12-05";

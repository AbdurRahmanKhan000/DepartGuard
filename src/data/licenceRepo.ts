/** Stored licence records (FR-01). All SQL about licences lives here. */
import type { Db } from "./db";
import type { BranchOffice, Licence, LicenceStatus } from "@/domain/types";
import type { Zone } from "@/domain/licenceNumber";

type LicenceDbRow = {
  id: number;
  licence_number: number;
  zone_code: string;
  title: string | null;
  proprietor: string | null;
  status: LicenceStatus;
  expiry_date: string | null;
  head_office_address: string | null;
  head_office_city: string | null;
  phones: string[] | string;
  collection_date: string;
  score?: number;
};

const COLUMNS = `l.id, l.licence_number, l.zone_code, l.title, l.proprietor, l.status,
  to_char(l.expiry_date, 'YYYY-MM-DD') as expiry_date, l.head_office_address, l.head_office_city,
  l.phones, to_char(l.collection_date, 'YYYY-MM-DD') as collection_date`;

const asArray = (v: unknown): string[] => (typeof v === "string" ? JSON.parse(v) : (v as string[])) ?? [];

function toLicence(r: LicenceDbRow, branches: BranchOffice[]): Licence {
  return {
    id: r.id,
    licenceNumber: r.licence_number,
    zoneCode: r.zone_code,
    title: r.title,
    proprietor: r.proprietor,
    status: r.status,
    expiryDate: r.expiry_date,
    headOfficeAddress: r.head_office_address,
    headOfficeCity: r.head_office_city,
    phones: asArray(r.phones),
    branches,
    collectionDate: r.collection_date,
  };
}

async function withBranches(db: Db, rows: LicenceDbRow[]): Promise<Licence[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const placeholders = ids.map((_, i) => `$${i + 1}`).join(",");
  const branchRows = await db.query<{ licence_id: number; address: string; city: string | null; phones: unknown }>(
    `select licence_id, address, city, phones from branch_office where licence_id in (${placeholders}) order by licence_id, position`,
    ids,
  );
  const byLicence = new Map<number, BranchOffice[]>();
  for (const b of branchRows) {
    const list = byLicence.get(b.licence_id) ?? [];
    list.push({ address: b.address, city: b.city, phones: asArray(b.phones) });
    byLicence.set(b.licence_id, list);
  }
  return rows.map((r) => toLicence(r, byLicence.get(r.id) ?? []));
}

export async function listZones(db: Db): Promise<Zone[]> {
  return db.query<Zone>("select code, name from zone order by code");
}

/** FR-12: licences with exactly this number; with the zone too when it is given. */
export async function findByNumber(db: Db, number: number, zoneCode: string | null): Promise<Licence[]> {
  const rows = zoneCode
    ? await db.query<LicenceDbRow>(`select ${COLUMNS} from licence l where l.licence_number = $1 and l.zone_code = $2`, [number, zoneCode])
    : await db.query<LicenceDbRow>(`select ${COLUMNS} from licence l where l.licence_number = $1 order by l.zone_code`, [number]);
  return withBranches(db, rows);
}

/** FR-13: the licences whose title or proprietor name is nearest to the given (normalised) name. */
export async function findNearestByName(db: Db, nameNorm: string, limit = 40): Promise<Licence[]> {
  if (!nameNorm) return [];
  const rows = await db.query<LicenceDbRow>(
    `select ${COLUMNS}, greatest(similarity(l.title_norm, $1), similarity(l.proprietor_norm, $1)) as score
       from licence l
      where similarity(l.title_norm, $1) > 0.15 or similarity(l.proprietor_norm, $1) > 0.15
      order by score desc, l.licence_number asc, l.zone_code asc
      limit ${Number(limit)}`,
    [nameNorm],
  );
  return withBranches(db, rows);
}

export async function getById(db: Db, id: number): Promise<Licence | null> {
  const rows = await db.query<LicenceDbRow>(`select ${COLUMNS} from licence l where l.id = $1`, [id]);
  return (await withBranches(db, rows))[0] ?? null;
}

export async function countLicences(db: Db): Promise<number> {
  return (await db.query<{ n: number }>("select count(*)::int as n from licence"))[0].n;
}

export type LicenceHistoryEntry = { changedAt: string; importId: number | null; previous: Record<string, unknown> };

export async function historyOf(db: Db, licenceId: number): Promise<LicenceHistoryEntry[]> {
  const rows = await db.query<{ changed_at: string; import_id: number | null; previous: unknown }>(
    `select to_char(changed_at at time zone 'Asia/Karachi', 'YYYY-MM-DD HH24:MI') as changed_at, import_id, previous
       from licence_history where licence_id = $1 order by id`,
    [licenceId],
  );
  return rows.map((r) => ({
    changedAt: r.changed_at,
    importId: r.import_id,
    previous: typeof r.previous === "string" ? JSON.parse(r.previous) : (r.previous as Record<string, unknown>),
  }));
}

/** The stated total of a list: from the accepted page with the newest collection date that states one; ties go to the newest import. */
const statedTotalOf = (source: string) =>
  `(select t.stated_total from import_record t where t.source = ${source} and t.outcome = 'accepted' and t.stated_total is not null order by t.collection_date desc, t.id desc limit 1)`;
const COMPLETE_PERCENT = "(select s.value from check_setting s where s.key = 'coverage.complete_percent')";
const percent = (v: unknown) => (v === null || v === undefined || !Number.isFinite(Number(v)) ? 100 : Number(v));
const total = (v: unknown) => (v === null || v === undefined ? null : Number(v));

export type SourceDateRow = { source: string; collectionDate: string; stored: number; statedTotal: number | null; completePercent: number };

/**
 * FR-17: the newest collection date of each official source that has data in the system.
 * Fix round, problem 2: the same one query also brings how much of each list is stored (the number of
 * stored records, the total the Bureau's page stated, and the stored percentage that counts as complete),
 * so a check sends no more queries than before.
 */
export async function newestCollectionDates(db: Db): Promise<SourceDateRow[]> {
  const rows = await db.query<{ source: string; collection_date: string; stored: number | null; stated_total: number | null; complete_percent: string | number | null }>(
    `select r.source, to_char(max(r.collection_date), 'YYYY-MM-DD') as collection_date,
            case r.source when 'licence_list' then (select count(*)::int from licence) when 'foreign_jobs' then (select count(*)::int from foreign_job) end as stored,
            ${statedTotalOf("r.source")} as stated_total,
            ${COMPLETE_PERCENT} as complete_percent
       from import_record r where r.outcome = 'accepted' and r.source in ('licence_list', 'foreign_jobs') group by r.source
      order by case r.source when 'licence_list' then 0 else 1 end, r.source`,
  );
  return rows.map((r) => ({ source: r.source, collectionDate: r.collection_date, stored: Number(r.stored ?? 0), statedTotal: total(r.stated_total), completePercent: percent(r.complete_percent) }));
}

/** How much of each of the two lists is stored, whether or not anything was imported (for the admin's page). One query. */
export async function coverageFigures(db: Db): Promise<{ source: "licence_list" | "foreign_jobs"; stored: number; statedTotal: number | null; completePercent: number }[]> {
  const rows = await db.query<{ source: "licence_list" | "foreign_jobs"; stored: number; stated_total: number | null; complete_percent: string | number | null }>(
    `select 'licence_list' as source, (select count(*)::int from licence) as stored, ${statedTotalOf("'licence_list'")} as stated_total, ${COMPLETE_PERCENT} as complete_percent
     union all
     select 'foreign_jobs', (select count(*)::int from foreign_job), ${statedTotalOf("'foreign_jobs'")}, ${COMPLETE_PERCENT}`,
  );
  return rows.map((r) => ({ source: r.source, stored: Number(r.stored), statedTotal: total(r.stated_total), completePercent: percent(r.complete_percent) }));
}

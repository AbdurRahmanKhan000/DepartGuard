/** Stored approved foreign jobs (FR-19). All SQL about them lives here. */
import type { Db } from "./db";
import type { ForeignJob } from "@/domain/types";

type Row = {
  id: number; permission_number: string; job_title: string | null; jobs_available: number | null; jobs_total: number | null;
  salary_text: string | null; salary_min: string | number | null; salary_max: string | number | null; salary_currency: string | null;
  place_of_duty: string | null; country: string | null; grant_date: string | null; oep_licence_number: number | null;
  oep_zone_name: string | null; oep_zone_code: string | null; oep_name: string | null; collection_date: string;
};

const n = (v: string | number | null) => (v === null ? null : Number(v));

const toJob = (r: Row): ForeignJob => ({
  id: r.id, permissionNumber: r.permission_number, jobTitle: r.job_title, jobsAvailable: r.jobs_available, jobsTotal: r.jobs_total,
  salaryText: r.salary_text, salaryMin: n(r.salary_min), salaryMax: n(r.salary_max), salaryCurrency: r.salary_currency,
  placeOfDuty: r.place_of_duty, country: r.country, grantDate: r.grant_date, oepLicenceNumber: r.oep_licence_number,
  oepZoneName: r.oep_zone_name, oepZoneCode: r.oep_zone_code, oepName: r.oep_name, collectionDate: r.collection_date,
});

/**
 * FR-21: the job lines stored under a permission number.
 * The zone code is looked up from the zone's city name each time, so a zone name added to the
 * zone table later is used at once, with no new import.
 */
export async function findByPermission(db: Db, permissionNumber: string): Promise<ForeignJob[]> {
  const rows = await db.query<Row>(
    `select f.id, f.permission_number, f.job_title, f.jobs_available, f.jobs_total, f.salary_text, f.salary_min, f.salary_max, f.salary_currency,
            f.place_of_duty, f.country, to_char(f.grant_date, 'YYYY-MM-DD') as grant_date, f.oep_licence_number, f.oep_zone_name,
            (select z.code from zone z where lower(z.name) = lower(f.oep_zone_name) order by z.code limit 1) as oep_zone_code,
            f.oep_name, to_char(f.collection_date, 'YYYY-MM-DD') as collection_date
       from foreign_job f where f.permission_number = $1 order by f.id`,
    [permissionNumber],
  );
  return rows.map(toJob);
}

export async function countForeignJobs(db: Db): Promise<number> {
  return (await db.query<{ n: number }>("select count(*)::int as n from foreign_job"))[0].n;
}

export type ForeignJobHistoryEntry = { changedAt: string; importId: number | null; previous: Record<string, unknown> };

export async function jobHistoryOf(db: Db, foreignJobId: number): Promise<ForeignJobHistoryEntry[]> {
  const rows = await db.query<{ changed_at: string; import_id: number | null; previous: unknown }>(
    `select to_char(changed_at at time zone 'Asia/Karachi', 'YYYY-MM-DD HH24:MI') as changed_at, import_id, previous
       from foreign_job_history where foreign_job_id = $1 order by id`,
    [foreignJobId],
  );
  return rows.map((r) => ({ changedAt: r.changed_at, importId: r.import_id, previous: typeof r.previous === "string" ? JSON.parse(r.previous) : (r.previous as Record<string, unknown>) }));
}

/** Zone names on the foreign jobs list that have no code in the zone table yet (an open item for the admin). */
export async function zoneNamesWithoutCode(db: Db): Promise<{ zoneName: string; jobs: number }[]> {
  const rows = await db.query<{ zone_name: string; jobs: number }>(
    `select f.oep_zone_name as zone_name, count(*)::int as jobs
       from foreign_job f
      where f.oep_zone_name is not null and not exists (select 1 from zone z where lower(z.name) = lower(f.oep_zone_name))
      group by f.oep_zone_name order by jobs desc, f.oep_zone_name`,
  );
  return rows.map((r) => ({ zoneName: r.zone_name, jobs: r.jobs }));
}

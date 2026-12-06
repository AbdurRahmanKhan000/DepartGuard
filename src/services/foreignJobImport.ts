/**
 * Stores the rows of one foreign jobs page (FR-19, FR-20, FR-75).
 * Every page is stored with a small, fixed number of queries, whatever the number of rows,
 * because the Bureau's list runs to hundreds of pages.
 */
import type { Db } from "@/data/db";
import { normaliseCity, normaliseName } from "@/domain/text";
import type { ForeignJobRow } from "@/importer/types";

export type JobPageWork = {
  importId: number;
  collectionDate: string;
  counts: { rowsAdded: number; rowsUpdated: number; rowsUnchanged: number };
  rejected: { position: number; reason: string; rowText: string }[];
};

type StoredJob = {
  id: number; permission_number: string; job_key: string; job_title: string | null; jobs_available: number | null; jobs_total: number | null;
  salary_text: string | null; place_of_duty: string | null; grant_date: string | null;
  oep_licence_number: number | null; oep_zone_name: string | null; oep_name: string | null; collection_date: string;
};

/** The Bureau's job number when the row has one; otherwise the job title and place stand in for it. */
export const jobKeyOf = (row: ForeignJobRow) => row.jobNumber ?? `${normaliseName(row.jobTitle)}|${normaliseCity(row.placeOfDuty)}`;

const comparable = (v: { jobTitle: string | null; jobsAvailable: number | null; jobsTotal: number | null; salaryText: string | null; placeOfDuty: string | null; grantDate: string | null; oepLicenceNumber: number | null; oepZoneName: string | null; oepName: string | null }) =>
  JSON.stringify([v.jobTitle, v.jobsAvailable, v.jobsTotal, v.salaryText, v.placeOfDuty, v.grantDate, v.oepLicenceNumber, v.oepZoneName, v.oepName]);

const values = (row: ForeignJobRow) => ({
  permission_number: row.permissionNumber, job_key: jobKeyOf(row), job_title: row.jobTitle, job_title_norm: normaliseName(row.jobTitle),
  jobs_available: row.jobsAvailable, jobs_total: row.jobsTotal, salary_text: row.salaryText, salary_min: row.salaryMin, salary_max: row.salaryMax,
  salary_currency: row.salaryCurrency, place_of_duty: row.placeOfDuty, country: row.country, country_norm: normaliseCity(row.country),
  grant_date: row.grantDate, oep_licence_number: row.oepLicenceNumber, oep_zone_name: row.oepZoneName, oep_name: row.oepName,
});

const RECORD = `permission_number text, job_key text, job_title text, job_title_norm text, jobs_available int, jobs_total int,
  salary_text text, salary_min numeric, salary_max numeric, salary_currency text, place_of_duty text, country text, country_norm text,
  grant_date text, oep_licence_number int, oep_zone_name text, oep_name text`;

export async function storeForeignJobsPage(tx: Db, pageRows: ForeignJobRow[], work: JobPageWork): Promise<void> {
  // The same job line twice on one page: the later row is the one kept, and the earlier one is reported.
  const byKey = new Map<string, ForeignJobRow>();
  for (const row of pageRows) {
    const k = `${row.permissionNumber}/${jobKeyOf(row)}`;
    const earlier = byKey.get(k);
    if (earlier) work.rejected.push({ position: earlier.position, reason: `Permission ${row.permissionNumber} with the same job appears again lower on this page (row ${row.position}); the later row was used.`, rowText: "" });
    byKey.set(k, row);
  }
  const rows = [...byKey.values()];
  if (rows.length === 0) return;

  const stored = new Map<string, StoredJob>();
  const found = await tx.query<StoredJob>(
    `select id, permission_number, job_key, job_title, jobs_available, jobs_total, salary_text, place_of_duty,
            to_char(grant_date, 'YYYY-MM-DD') as grant_date, oep_licence_number, oep_zone_name, oep_name,
            to_char(collection_date, 'YYYY-MM-DD') as collection_date
       from foreign_job where permission_number in (select x from jsonb_array_elements_text($1::jsonb) as t(x))`,
    [JSON.stringify([...new Set(rows.map((r) => r.permissionNumber))])],
  );
  for (const s of found) stored.set(`${s.permission_number}/${s.job_key}`, s);

  const adds: ForeignJobRow[] = [];
  const updates: { existing: StoredJob; row: ForeignJobRow }[] = [];
  const unchanged: number[] = [];
  for (const row of rows) {
    const existing = stored.get(`${row.permissionNumber}/${jobKeyOf(row)}`);
    if (!existing) { adds.push(row); continue; }
    const same = comparable(row) === comparable({
      jobTitle: existing.job_title, jobsAvailable: existing.jobs_available, jobsTotal: existing.jobs_total, salaryText: existing.salary_text, placeOfDuty: existing.place_of_duty,
      grantDate: existing.grant_date, oepLicenceNumber: existing.oep_licence_number, oepZoneName: existing.oep_zone_name, oepName: existing.oep_name,
    });
    if (same) unchanged.push(existing.id); // FR-75: no second record, nothing changes
    else if (work.collectionDate < existing.collection_date) {
      work.rejected.push({ position: row.position, reason: `The stored record of permission ${row.permissionNumber} comes from pages saved later (${existing.collection_date}), so this older row was not applied.`, rowText: "" });
    } else updates.push({ existing, row });
  }

  if (adds.length > 0) {
    await tx.query(
      `insert into foreign_job (permission_number, job_key, job_title, job_title_norm, jobs_available, jobs_total, salary_text, salary_min, salary_max,
                                salary_currency, place_of_duty, country, country_norm, grant_date, oep_licence_number, oep_zone_name, oep_name,
                                collection_date, first_import_id, last_import_id)
       select x.permission_number, x.job_key, x.job_title, x.job_title_norm, x.jobs_available, x.jobs_total, x.salary_text, x.salary_min, x.salary_max,
              x.salary_currency, x.place_of_duty, x.country, x.country_norm, x.grant_date::date, x.oep_licence_number, x.oep_zone_name, x.oep_name,
              $2::date, $3, $3
         from jsonb_to_recordset($1::jsonb) as x(${RECORD})`,
      [JSON.stringify(adds.map(values)), work.collectionDate, work.importId],
    ); // FR-19
  }
  if (updates.length > 0) {
    await tx.query(
      `insert into foreign_job_history (foreign_job_id, import_id, previous)
       select x.id, $2, x.previous from jsonb_to_recordset($1::jsonb) as x(id int, previous jsonb) order by x.id`,
      [JSON.stringify(updates.map((u) => ({
        id: u.existing.id,
        previous: {
          jobTitle: u.existing.job_title, jobsAvailable: u.existing.jobs_available, jobsTotal: u.existing.jobs_total, salary: u.existing.salary_text, placeOfDuty: u.existing.place_of_duty,
          grantDate: u.existing.grant_date, licenceNumber: u.existing.oep_licence_number, zone: u.existing.oep_zone_name, licenceHolder: u.existing.oep_name, collectionDate: u.existing.collection_date,
        },
      }))), work.importId],
    ); // FR-75
    await tx.query(
      `update foreign_job f set job_title = x.job_title, job_title_norm = x.job_title_norm, jobs_available = x.jobs_available, jobs_total = x.jobs_total,
              salary_text = x.salary_text, salary_min = x.salary_min, salary_max = x.salary_max, salary_currency = x.salary_currency,
              place_of_duty = x.place_of_duty, country = x.country, country_norm = x.country_norm, grant_date = x.grant_date::date,
              oep_licence_number = x.oep_licence_number, oep_zone_name = x.oep_zone_name, oep_name = x.oep_name,
              collection_date = $2::date, last_import_id = $3, updated_at = now()
         from jsonb_to_recordset($1::jsonb) as x(id int, ${RECORD})
        where f.id = x.id`,
      [JSON.stringify(updates.map((u) => ({ id: u.existing.id, ...values(u.row) }))), work.collectionDate, work.importId],
    );
  }
  if (unchanged.length > 0) {
    await tx.query(
      `update foreign_job set last_import_id = $1, collection_date = greatest(collection_date, $2::date)
        where id in (select x::int from jsonb_array_elements_text($3::jsonb) as t(x))`,
      [work.importId, work.collectionDate, JSON.stringify(unchanged)],
    );
  }
  work.counts.rowsAdded += adds.length;
  work.counts.rowsUpdated += updates.length;
  work.counts.rowsUnchanged += unchanged.length;
}

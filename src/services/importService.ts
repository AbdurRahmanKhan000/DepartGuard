/**
 * Import of official page files (FR-02 to FR-07). Application layer:
 * it owns the order of the work and uses a page reader (adapter) and the database.
 */
import { randomUUID } from "node:crypto";
import type { Db } from "@/data/db";
import { isValidIsoDate, todayInPakistan, type IsoDate } from "@/domain/dates";
import { normaliseName } from "@/domain/text";
import { licenceListPageReader } from "@/importer/licenceListPage";
import { foreignJobsPageReader } from "@/importer/foreignJobsPage";
import type { ForeignJobRow, LicenceListReader, LicenceRow, PageReadResult, RecordedSource } from "@/importer/types";
import { storeForeignJobsPage } from "./foreignJobImport";
import { requireAccess, type Actor } from "./access";
import { coverageFigures } from "@/data/licenceRepo";
import { adminCoverageText, coverageOf, type Coverage } from "@/engine/coverage";

export type ImportFile = { name: string; bytes: Uint8Array };

export type FileSummary = {
  importId: number;
  fileName: string;
  /** Which of the Bureau's lists the file was read as. A file that no page reader knew is "not_recognised" (problem 5c). */
  source: RecordedSource;
  /** The total the page states for its whole list ("... of the total 5357 licences"); null when it states none or the file was rejected. */
  statedTotal: number | null;
  outcome: "accepted" | "rejected";
  reason: string | null;
  rowsRead: number;
  rowsAdded: number;
  rowsUpdated: number;
  rowsUnchanged: number;
  rowsRejected: number;
  rejectedRows: { position: number; reason: string }[];
};

export type ImportResult = { uploadId: string; collectionDate: IsoDate; files: FileSummary[] };

export class ImportRefused extends Error {}

export type ImportRequest = {
  actor: { id: number; signInName: string; role: Actor };
  files: ImportFile[];
  collectionDate: string;
  /** Lets a large upload sent in several parts stay one upload (FR-02). */
  uploadId?: string;
  today?: IsoDate;
  /** Reads licence list pages; the default is the reader of the Bureau's page. */
  reader?: LicenceListReader;
};

type Stored = {
  id: number;
  title: string | null;
  proprietor: string | null;
  status: string;
  expiry_date: string | null;
  head_office_address: string | null;
  head_office_city: string | null;
  phones: unknown;
  collection_date: string;
  branches: unknown;
};

const j = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);

/** The values of a record that the Bureau's page carries, in one comparable form. */
function comparable(v: {
  title: string | null; proprietor: string | null; status: string; expiryDate: string | null;
  headOfficeAddress: string | null; phones: unknown; branches: unknown;
}) {
  // Branch offices are put in a fixed field order: the database returns the fields of a
  // stored branch in its own order, which must not be mistaken for a change.
  const branches = (v.branches as { address: string; city: string | null; phones: string[] }[]).map((b) => [b.address, b.city ?? null, b.phones]);
  return JSON.stringify([v.title, v.proprietor, v.status, v.expiryDate, v.headOfficeAddress, v.phones, branches]);
}

export async function importOfficialFiles(db: Db, req: ImportRequest): Promise<ImportResult> {
  requireAccess(req.actor.role, "import.upload");
  const today = req.today ?? todayInPakistan();
  if (req.files.length === 0) throw new ImportRefused("Choose at least one saved page file to upload.");
  if (!isValidIsoDate(req.collectionDate)) throw new ImportRefused("Enter the date on which the pages were saved.");
  if (req.collectionDate > today) throw new ImportRefused("The date on which the pages were saved cannot be later than today.");

  const reader = req.reader ?? licenceListPageReader;
  const uploadId = req.uploadId && /^[\w-]{8,64}$/.test(req.uploadId) ? req.uploadId : randomUUID();
  const files: FileSummary[] = [];
  // One file after another; a problem in one file never stops the others (FR-02).
  for (const file of req.files) {
    files.push(await importOneFile(db, reader, file, req, uploadId));
  }
  return { uploadId, collectionDate: req.collectionDate, files };
}

type Recognised =
  | { source: "licence_list"; page: Extract<PageReadResult<LicenceRow>, { recognised: true }> }
  | { source: "foreign_jobs"; page: Extract<PageReadResult<ForeignJobRow>, { recognised: true }> }
  | { source: RecordedSource; page: null; reason: string };

/** Finds out which of the Bureau's lists a file is a page of (FR-02, FR-20): the admin does not have to say. */
function recognise(reader: LicenceListReader, file: ImportFile): Recognised {
  const asLicences = reader.read(file);
  if (asLicences.recognised) return { source: "licence_list", page: asLicences };
  if (asLicences.ownPage) return { source: "licence_list", page: null, reason: asLicences.reason };
  const asJobs = foreignJobsPageReader.read(file);
  if (asJobs.recognised) return { source: "foreign_jobs", page: asJobs };
  if (asJobs.ownPage) return { source: "foreign_jobs", page: null, reason: asJobs.reason };
  const reason = asLicences.reason.startsWith("No licence table found") ? `${asLicences.reason} No foreign jobs table was found either.` : asLicences.reason;
  // Neither reader knew the file, so its kind is not known. It is not recorded under either list (problem 5c).
  return { source: "not_recognised", page: null, reason };
}

async function importOneFile(db: Db, reader: LicenceListReader, file: ImportFile, req: ImportRequest, uploadId: string): Promise<FileSummary> {
  const fileName = (file.name || "unnamed file").slice(0, 200);
  const known = recognise(reader, file);
  const base = { fileName, source: known.source, statedTotal: null as number | null, rowsRead: 0, rowsAdded: 0, rowsUpdated: 0, rowsUnchanged: 0, rowsRejected: 0, rejectedRows: [] as { position: number; reason: string }[] };

  const recordRejection = async (reason: string): Promise<FileSummary> => {
    const [rec] = await db.query<{ id: number }>(
      `insert into import_record (upload_id, source, collection_date, file_name, admin_id, admin_name, outcome, reject_reason)
       values ($1, $2, $3, $4, $5, $6, 'rejected', $7) returning id`,
      [uploadId, known.source, req.collectionDate, fileName, req.actor.id, req.actor.signInName, reason],
    );
    return { ...base, importId: rec.id, outcome: "rejected", reason };
  };

  if (known.page === null) return recordRejection(known.reason); // FR-07: nothing from the file is stored

  // Problem 2: the total the page states for its whole list is kept with the import record. Never a guess: null when not stated.
  const stated = known.page.statedTotal;
  const statedTotal = typeof stated === "number" && Number.isInteger(stated) && stated > 0 ? stated : null;
  try {
    return await db.tx(async (tx) => {
      const [rec] = await tx.query<{ id: number }>(
        `insert into import_record (upload_id, source, collection_date, file_name, admin_id, admin_name, outcome, stated_total)
         values ($1, $2, $3, $4, $5, $6, 'accepted', $7) returning id`,
        [uploadId, known.source, req.collectionDate, fileName, req.actor.id, req.actor.signInName, statedTotal],
      );
      const importId = rec.id;
      const out: FileSummary = { ...base, importId, outcome: "accepted", reason: null, statedTotal, rowsRead: known.page.rows.length }; // rows read well; damaged rows are counted under rejected (FR-03)
      const rejected: { position: number; reason: string; rowText: string }[] = [...known.page.rejected];
      const unchangedIds: number[] = [];
      if (known.source === "foreign_jobs") {
        await storeForeignJobsPage(tx, known.page.rows, { importId, collectionDate: req.collectionDate, counts: out, rejected }); // FR-20
      } else {
        await storeLicencePage(tx, known.page.rows, { importId, collectionDate: req.collectionDate, stored: new Map(), zones: new Set(), out, rejected, unchangedIds });
      }
      if (unchangedIds.length > 0) {
        await tx.query(
          `update licence set last_import_id = $1, collection_date = greatest(collection_date, $2::date)
            where id in (select x::int from jsonb_array_elements_text($3::jsonb) as t(x))`,
          [importId, req.collectionDate, JSON.stringify(unchangedIds)],
        );
      }
      if (rejected.length > 0) {
        await tx.query(
          `insert into import_rejected_row (import_id, position, reason, row_text)
           select $1, x.position, x.reason, x.row_text
             from jsonb_to_recordset($2::jsonb) as x(position int, reason text, row_text text) order by x.position`,
          [importId, JSON.stringify(rejected.map((r) => ({ position: r.position, reason: r.reason, row_text: r.rowText })))],
        );
      }
      out.rowsRejected = rejected.length;
      out.rejectedRows = rejected.map((r) => ({ position: r.position, reason: r.reason })).sort((a, b) => a.position - b.position);
      await tx.query(
        "update import_record set rows_read = $2, rows_added = $3, rows_updated = $4, rows_unchanged = $5, rows_rejected = $6 where id = $1",
        [importId, out.rowsRead, out.rowsAdded, out.rowsUpdated, out.rowsUnchanged, out.rowsRejected],
      );
      return out;
    });
  } catch {
    // The whole file was undone by the transaction; say so in its record.
    return recordRejection("The file could not be stored because of a system fault. Nothing from it was kept. Please try it again.");
  }
}

/** Stores the rows of one licence list page (FR-01, FR-03 to FR-05). */
async function storeLicencePage(tx: Db, rows: LicenceRow[], work: RowWork) {
  // Stored records for the licence numbers on this page, fetched in one query.
  const { stored, zones } = work;
  const numbers = [...new Set(rows.map((r) => r.licenceNumber))];
  if (numbers.length > 0) {
    const rows = await tx.query<Stored & { licence_number: number; zone_code: string }>(
      `select l.id, l.licence_number, l.zone_code, l.title, l.proprietor, l.status,
              to_char(l.expiry_date, 'YYYY-MM-DD') as expiry_date, l.head_office_address, l.head_office_city, l.phones,
              to_char(l.collection_date, 'YYYY-MM-DD') as collection_date,
              coalesce((select jsonb_agg(jsonb_build_object('address', b.address, 'city', b.city, 'phones', b.phones) order by b.position)
                          from branch_office b where b.licence_id = l.id), '[]'::jsonb) as branches
         from licence l where l.licence_number in (${numbers.map((_, i) => `$${i + 1}`).join(",")})`,
      numbers,
    );
    for (const r of rows) stored.set(`${r.licence_number}/${r.zone_code}`, r);
  }

  for (const z of await tx.query<{ code: string }>("select code from zone")) zones.add(z.code);

  // The whole page is stored with a few queries (one for all new licences, one for all
  // changed ones, and so on) instead of several queries for every row. If that fails, or
  // the page holds the same licence twice, the rows are stored one at a time, so that one
  // bad row is rejected alone and the others are kept (FR-03, FR-05 error case).
  const keys = rows.map((r) => `${r.licenceNumber}/${r.zoneCode}`);
  let batched = false;
  if (new Set(keys).size === keys.length) {
    try {
      await tx.exec("savepoint licence_page");
      await storePageInBatches(tx, rows, work);
      await tx.exec("release savepoint licence_page");
      batched = true;
    } catch {
      await tx.exec("rollback to savepoint licence_page");
    }
  }
  if (!batched) await storeRowByRow(tx, rows, work);
}

type RowWork = {
  importId: number;
  collectionDate: string;
  stored: Map<string, Stored>;
  zones: Set<string>;
  out: FileSummary;
  rejected: { position: number; reason: string; rowText: string }[];
  unchangedIds: number[];
};

type RowDecision = "add" | "unchanged" | "older" | "update";

/** What is to be done with one row, given the record already stored for its licence number (FR-04, FR-05). */
function decide(row: LicenceRow, existing: Stored | undefined, collectionDate: string): RowDecision {
  if (!existing) return "add";
  const same = comparable(row) === comparable({
    title: existing.title, proprietor: existing.proprietor, status: existing.status, expiryDate: existing.expiry_date,
    headOfficeAddress: existing.head_office_address, phones: j(existing.phones), branches: j(existing.branches),
  });
  if (same) return "unchanged"; // FR-04: no second record; FR-05: nothing differs, nothing changes
  return collectionDate < existing.collection_date ? "older" : "update";
}

const olderReason = (k: string, existing: Stored) =>
  `The stored record of licence ${k} comes from pages saved later (${existing.collection_date}), so this older row was not applied.`;

const previousValues = (existing: Stored) => ({
  title: existing.title, proprietor: existing.proprietor, status: existing.status, expiryDate: existing.expiry_date,
  headOfficeAddress: existing.head_office_address, headOfficeCity: existing.head_office_city,
  phones: j(existing.phones), branches: j(existing.branches), collectionDate: existing.collection_date,
});

const licenceValues = (row: LicenceRow) => ({
  licence_number: row.licenceNumber, zone_code: row.zoneCode, title: row.title, title_norm: normaliseName(row.title),
  proprietor: row.proprietor, proprietor_norm: normaliseName(row.proprietor), status: row.status, expiry_date: row.expiryDate,
  head_office_address: row.headOfficeAddress, head_office_city: row.headOfficeCity, phones: row.phones,
});

const LICENCE_RECORD = `licence_number int, zone_code text, title text, title_norm text, proprietor text, proprietor_norm text,
  status text, expiry_date text, head_office_address text, head_office_city text, phones jsonb`;

/**
 * Stores every row of one page with a fixed, small number of queries, whatever the number of rows.
 * Nothing in `work` is touched until every query has succeeded, so the caller can fall back to
 * storeRowByRow after a failure.
 */
async function storePageInBatches(tx: Db, rows: LicenceRow[], work: RowWork) {
  const adds: LicenceRow[] = [];
  const updates: { existing: Stored; row: LicenceRow }[] = [];
  const unchanged: number[] = [];
  const older: { position: number; reason: string; rowText: string }[] = [];
  for (const row of rows) {
    const k = `${row.licenceNumber}/${row.zoneCode}`;
    const existing = work.stored.get(k);
    const what = decide(row, existing, work.collectionDate);
    if (what === "add") adds.push(row);
    else if (what === "unchanged") unchanged.push(existing!.id);
    else if (what === "older") older.push({ position: row.position, reason: olderReason(k, existing!), rowText: "" });
    else updates.push({ existing: existing!, row });
  }

  const newZones = [...new Set(rows.map((r) => r.zoneCode).filter((z) => !work.zones.has(z)))];
  if (newZones.length > 0) {
    await tx.query("insert into zone (code) select x from jsonb_array_elements_text($1::jsonb) as t(x) on conflict (code) do nothing", [JSON.stringify(newZones)]);
  }

  const branchRows: { licence_id: number; position: number; address: string; city: string | null; phones: string[] }[] = [];
  const addBranches = (licenceId: number, row: LicenceRow) =>
    row.branches.forEach((b, i) => branchRows.push({ licence_id: licenceId, position: i + 1, address: b.address, city: b.city, phones: b.phones }));

  const newIds = new Map<string, number>();
  if (adds.length > 0) {
    const inserted = await tx.query<{ id: number; licence_number: number; zone_code: string }>(
      `insert into licence (licence_number, zone_code, title, title_norm, proprietor, proprietor_norm, status, expiry_date,
                            head_office_address, head_office_city, phones, collection_date, first_import_id, last_import_id)
       select x.licence_number, x.zone_code, x.title, x.title_norm, x.proprietor, x.proprietor_norm, x.status, x.expiry_date::date,
              x.head_office_address, x.head_office_city, x.phones, $2::date, $3, $3
         from jsonb_to_recordset($1::jsonb) as x(${LICENCE_RECORD})
       returning id, licence_number, zone_code`,
      [JSON.stringify(adds.map(licenceValues)), work.collectionDate, work.importId],
    ); // FR-01
    for (const r of inserted) newIds.set(`${r.licence_number}/${r.zone_code}`, r.id);
    for (const row of adds) {
      const id = newIds.get(`${row.licenceNumber}/${row.zoneCode}`);
      if (id === undefined) throw new Error("a new licence was not stored");
      addBranches(id, row);
    }
  }

  if (updates.length > 0) {
    const ids = JSON.stringify(updates.map((u) => u.existing.id));
    await tx.query(
      `insert into licence_history (licence_id, import_id, previous)
       select x.licence_id, $2, x.previous from jsonb_to_recordset($1::jsonb) as x(licence_id int, previous jsonb) order by x.licence_id`,
      [JSON.stringify(updates.map((u) => ({ licence_id: u.existing.id, previous: previousValues(u.existing) }))), work.importId],
    ); // FR-05
    await tx.query(
      `update licence l set title = x.title, title_norm = x.title_norm, proprietor = x.proprietor, proprietor_norm = x.proprietor_norm,
              status = x.status, expiry_date = x.expiry_date::date, head_office_address = x.head_office_address,
              head_office_city = x.head_office_city, phones = x.phones, collection_date = $2::date, last_import_id = $3, updated_at = now()
         from jsonb_to_recordset($1::jsonb) as x(id int, ${LICENCE_RECORD})
        where l.id = x.id`,
      [JSON.stringify(updates.map((u) => ({ id: u.existing.id, ...licenceValues(u.row) }))), work.collectionDate, work.importId],
    );
    await tx.query("delete from branch_office where licence_id in (select x::int from jsonb_array_elements_text($1::jsonb) as t(x))", [ids]);
    for (const u of updates) addBranches(u.existing.id, u.row);
  }

  if (branchRows.length > 0) {
    await tx.query(
      `insert into branch_office (licence_id, position, address, city, phones)
       select x.licence_id, x.position, x.address, x.city, x.phones
         from jsonb_to_recordset($1::jsonb) as x(licence_id int, position int, address text, city text, phones jsonb)
        order by x.licence_id, x.position`,
      [JSON.stringify(branchRows)],
    );
  }

  // Every query succeeded: the page's counts are now final.
  for (const z of newZones) work.zones.add(z);
  for (const row of adds) work.stored.set(`${row.licenceNumber}/${row.zoneCode}`, toStored(newIds.get(`${row.licenceNumber}/${row.zoneCode}`)!, row, work.collectionDate));
  for (const u of updates) work.stored.set(`${u.row.licenceNumber}/${u.row.zoneCode}`, toStored(u.existing.id, u.row, work.collectionDate));
  work.out.rowsAdded += adds.length;
  work.out.rowsUpdated += updates.length;
  work.out.rowsUnchanged += unchanged.length;
  work.unchangedIds.push(...unchanged);
  work.rejected.push(...older);
}

/** Stores the rows one at a time, each inside its own savepoint, so that a row that cannot be stored is rejected alone. */
async function storeRowByRow(tx: Db, rows: LicenceRow[], work: RowWork) {
  const { stored, zones, out, rejected, unchangedIds, importId, collectionDate } = work;
  for (const row of rows) {
    const k = `${row.licenceNumber}/${row.zoneCode}`;
    const existing = stored.get(k);
    try {
      await tx.exec("savepoint licence_row");
      if (!zones.has(row.zoneCode)) {
        await tx.query("insert into zone (code) values ($1) on conflict (code) do nothing", [row.zoneCode]);
        zones.add(row.zoneCode);
      }
      const what = decide(row, existing, collectionDate);
      if (what === "add") {
        const id = await insertLicence(tx, row, importId, collectionDate); // FR-01
        stored.set(k, toStored(id, row, collectionDate));
        out.rowsAdded++;
      } else if (what === "unchanged") {
        unchangedIds.push(existing!.id);
        out.rowsUnchanged++;
      } else if (what === "older") {
        rejected.push({ position: row.position, reason: olderReason(k, existing!), rowText: "" });
      } else {
        await updateLicence(tx, existing!, row, importId, collectionDate); // FR-05
        stored.set(k, toStored(existing!.id, row, collectionDate));
        out.rowsUpdated++;
      }
      await tx.exec("release savepoint licence_row");
    } catch (err) {
      // FR-05 error case: the stored record is left as it was and the row is counted as rejected.
      await tx.exec("rollback to savepoint licence_row");
      rejected.push({ position: row.position, reason: "The row could not be stored.", rowText: String((err as Error).message).slice(0, 200) });
    }
  }
}

function toStored(id: number, row: LicenceRow, collectionDate: string): Stored {
  return {
    id, title: row.title, proprietor: row.proprietor, status: row.status, expiry_date: row.expiryDate,
    head_office_address: row.headOfficeAddress, head_office_city: row.headOfficeCity, phones: row.phones,
    collection_date: collectionDate, branches: row.branches,
  };
}

async function insertBranches(tx: Db, licenceId: number, row: LicenceRow) {
  for (let i = 0; i < row.branches.length; i++) {
    const b = row.branches[i];
    await tx.query("insert into branch_office (licence_id, position, address, city, phones) values ($1, $2, $3, $4, $5::jsonb)", [licenceId, i + 1, b.address, b.city, JSON.stringify(b.phones)]);
  }
}

async function insertLicence(tx: Db, row: LicenceRow, importId: number, collectionDate: string): Promise<number> {
  const [rec] = await tx.query<{ id: number }>(
    `insert into licence (licence_number, zone_code, title, title_norm, proprietor, proprietor_norm, status, expiry_date,
                          head_office_address, head_office_city, phones, collection_date, first_import_id, last_import_id)
     values ($1, $2, $3, $4, $5, $6, $7, $8::date, $9, $10, $11::jsonb, $12::date, $13, $13) returning id`,
    [row.licenceNumber, row.zoneCode, row.title, normaliseName(row.title), row.proprietor, normaliseName(row.proprietor), row.status,
     row.expiryDate, row.headOfficeAddress, row.headOfficeCity, JSON.stringify(row.phones), collectionDate, importId],
  );
  await insertBranches(tx, rec.id, row);
  return rec.id;
}

async function updateLicence(tx: Db, existing: Stored, row: LicenceRow, importId: number, collectionDate: string) {
  const previous = previousValues(existing);
  await tx.query("insert into licence_history (licence_id, import_id, previous) values ($1, $2, $3::jsonb)", [existing.id, importId, JSON.stringify(previous)]);
  await tx.query(
    `update licence set title = $2, title_norm = $3, proprietor = $4, proprietor_norm = $5, status = $6, expiry_date = $7::date,
            head_office_address = $8, head_office_city = $9, phones = $10::jsonb, collection_date = $11::date,
            last_import_id = $12, updated_at = now()
      where id = $1`,
    [existing.id, row.title, normaliseName(row.title), row.proprietor, normaliseName(row.proprietor), row.status, row.expiryDate,
     row.headOfficeAddress, row.headOfficeCity, JSON.stringify(row.phones), collectionDate, importId],
  );
  await tx.query("delete from branch_office where licence_id = $1", [existing.id]);
  await insertBranches(tx, existing.id, row);
}

// Reading import records (FR-06) ------------------------------------------------

export type ImportRecordView = {
  id: number; uploadId: string; source: string; /** the total the page stated for its whole list, or null */ statedTotal: number | null; importedAt: string; collectionDate: string; fileName: string;
  adminName: string; outcome: "accepted" | "rejected"; rejectReason: string | null;
  rowsRead: number; rowsAdded: number; rowsUpdated: number; rowsUnchanged: number; rowsRejected: number;
  rejectedRows: { position: number; reason: string }[];
};

export async function listImportRecords(db: Db, actor: Actor, limit = 300): Promise<ImportRecordView[]> {
  requireAccess(actor, "import.read");
  const rows = await db.query<Record<string, never>>(
    `select r.id, r.upload_id, r.source, to_char(r.imported_at at time zone 'Asia/Karachi', 'YYYY-MM-DD HH24:MI') as imported_at,
            to_char(r.collection_date, 'YYYY-MM-DD') as collection_date, r.file_name, r.admin_name, r.outcome, r.reject_reason,
            r.rows_read, r.rows_added, r.rows_updated, r.rows_unchanged, r.rows_rejected, r.stated_total,
            coalesce((select jsonb_agg(jsonb_build_object('position', x.position, 'reason', x.reason) order by x.position)
                        from import_rejected_row x where x.import_id = r.id), '[]'::jsonb) as rejected_rows
       from import_record r order by r.id desc limit ${Number(limit)}`,
  );
  return rows.map((r: Record<string, unknown>) => ({
    id: r.id as number, uploadId: r.upload_id as string, source: r.source as string, statedTotal: r.stated_total === null || r.stated_total === undefined ? null : Number(r.stated_total), importedAt: r.imported_at as string,
    collectionDate: r.collection_date as string, fileName: r.file_name as string, adminName: r.admin_name as string,
    outcome: r.outcome as "accepted" | "rejected", rejectReason: r.reject_reason as string | null,
    rowsRead: r.rows_read as number, rowsAdded: r.rows_added as number, rowsUpdated: r.rows_updated as number,
    rowsUnchanged: r.rows_unchanged as number, rowsRejected: r.rows_rejected as number,
    rejectedRows: j(r.rejected_rows) as { position: number; reason: string }[],
  }));
}

/** How an import record's list is named on the admin screens (problem 5c). */
export const RECORD_SOURCE_LABELS: Record<string, string> = { licence_list: "Licence list", foreign_jobs: "Foreign jobs", not_recognised: "Not recognised" };

// How much of each Bureau list is stored (fix round, problem 2) -----------------------------

export type ListCoverageView = { source: "licence_list" | "foreign_jobs"; coverage: Coverage; text: string };

/** The coverage of both lists for the admin's "Import records" page. A list with nothing imported is shown too. */
export async function listCoverage(db: Db, actor: Actor): Promise<ListCoverageView[]> {
  requireAccess(actor, "import.read");
  const rows = await coverageFigures(db);
  return (["licence_list", "foreign_jobs"] as const).map((source) => {
    const coverage = coverageOf(rows.find((r) => r.source === source) ?? { stored: 0, statedTotal: null, completePercent: rows[0]?.completePercent ?? 100 })!;
    return { source, coverage, text: adminCoverageText(source, coverage) };
  });
}

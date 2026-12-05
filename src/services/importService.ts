/**
 * Import of official page files (FR-02 to FR-07). Application layer:
 * it owns the order of the work and uses a page reader (adapter) and the database.
 */
import { randomUUID } from "node:crypto";
import type { Db } from "@/data/db";
import { isValidIsoDate, todayInPakistan, type IsoDate } from "@/domain/dates";
import { normaliseName } from "@/domain/text";
import { licenceListPageReader } from "@/importer/licenceListPage";
import type { LicenceRow, OfficialPageReader } from "@/importer/types";
import { requireAccess, type Actor } from "./access";

export type ImportFile = { name: string; bytes: Uint8Array };

export type FileSummary = {
  importId: number;
  fileName: string;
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
  reader?: OfficialPageReader;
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

async function importOneFile(db: Db, reader: OfficialPageReader, file: ImportFile, req: ImportRequest, uploadId: string): Promise<FileSummary> {
  const fileName = (file.name || "unnamed file").slice(0, 200);
  const base = { fileName, rowsRead: 0, rowsAdded: 0, rowsUpdated: 0, rowsUnchanged: 0, rowsRejected: 0, rejectedRows: [] as { position: number; reason: string }[] };

  const recordRejection = async (reason: string): Promise<FileSummary> => {
    const [rec] = await db.query<{ id: number }>(
      `insert into import_record (upload_id, source, collection_date, file_name, admin_id, admin_name, outcome, reject_reason)
       values ($1, $2, $3, $4, $5, $6, 'rejected', $7) returning id`,
      [uploadId, reader.source, req.collectionDate, fileName, req.actor.id, req.actor.signInName, reason],
    );
    return { ...base, importId: rec.id, outcome: "rejected", reason };
  };

  const page = reader.read(file);
  if (!page.recognised) return recordRejection(page.reason); // FR-07: nothing from the file is stored

  try {
    return await db.tx(async (tx) => {
      const [rec] = await tx.query<{ id: number }>(
        `insert into import_record (upload_id, source, collection_date, file_name, admin_id, admin_name, outcome)
         values ($1, $2, $3, $4, $5, $6, 'accepted') returning id`,
        [uploadId, reader.source, req.collectionDate, fileName, req.actor.id, req.actor.signInName],
      );
      const importId = rec.id;
      const out: FileSummary = { ...base, importId, outcome: "accepted", reason: null, rowsRead: page.rows.length }; // rows read well; damaged rows are counted under rejected (FR-03)
      const rejected: { position: number; reason: string; rowText: string }[] = [...page.rejected];

      // Stored records for the licence numbers on this page, fetched in one query.
      const stored = new Map<string, Stored>();
      const numbers = [...new Set(page.rows.map((r) => r.licenceNumber))];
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

      const zones = new Set((await tx.query<{ code: string }>("select code from zone")).map((z) => z.code));
      const unchangedIds: number[] = [];

      for (const row of page.rows) {
        const k = `${row.licenceNumber}/${row.zoneCode}`;
        const existing = stored.get(k);
        try {
          await tx.exec("savepoint licence_row");
          if (!zones.has(row.zoneCode)) {
            await tx.query("insert into zone (code) values ($1) on conflict (code) do nothing", [row.zoneCode]);
            zones.add(row.zoneCode);
          }
          if (!existing) {
            const id = await insertLicence(tx, row, importId, req.collectionDate); // FR-01
            stored.set(k, toStored(id, row, req.collectionDate));
            out.rowsAdded++;
          } else if (comparable(row) === comparable({
            title: existing.title, proprietor: existing.proprietor, status: existing.status, expiryDate: existing.expiry_date,
            headOfficeAddress: existing.head_office_address, phones: j(existing.phones), branches: j(existing.branches),
          })) {
            unchangedIds.push(existing.id); // FR-04: no second record; FR-05: nothing differs, nothing changes
            out.rowsUnchanged++;
          } else if (req.collectionDate < existing.collection_date) {
            rejected.push({
              position: row.position,
              reason: `The stored record of licence ${k} comes from pages saved later (${existing.collection_date}), so this older row was not applied.`,
              rowText: "",
            });
          } else {
            await updateLicence(tx, existing, row, importId, req.collectionDate); // FR-05
            stored.set(k, toStored(existing.id, row, req.collectionDate));
            out.rowsUpdated++;
          }
          await tx.exec("release savepoint licence_row");
        } catch (err) {
          // FR-05 error case: the stored record is left as it was and the row is counted as rejected.
          await tx.exec("rollback to savepoint licence_row");
          rejected.push({ position: row.position, reason: "The row could not be stored.", rowText: String((err as Error).message).slice(0, 200) });
        }
      }

      if (unchangedIds.length > 0) {
        await tx.query(
          `update licence set last_import_id = $1, collection_date = greatest(collection_date, $2::date)
            where id in (${unchangedIds.map((_, i) => `$${i + 3}`).join(",")})`,
          [importId, req.collectionDate, ...unchangedIds],
        );
      }
      for (const r of rejected) {
        await tx.query("insert into import_rejected_row (import_id, position, reason, row_text) values ($1, $2, $3, $4)", [importId, r.position, r.reason, r.rowText]);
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
  const previous = {
    title: existing.title, proprietor: existing.proprietor, status: existing.status, expiryDate: existing.expiry_date,
    headOfficeAddress: existing.head_office_address, headOfficeCity: existing.head_office_city,
    phones: j(existing.phones), branches: j(existing.branches), collectionDate: existing.collection_date,
  };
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
  id: number; uploadId: string; source: string; importedAt: string; collectionDate: string; fileName: string;
  adminName: string; outcome: "accepted" | "rejected"; rejectReason: string | null;
  rowsRead: number; rowsAdded: number; rowsUpdated: number; rowsUnchanged: number; rowsRejected: number;
  rejectedRows: { position: number; reason: string }[];
};

export async function listImportRecords(db: Db, actor: Actor, limit = 300): Promise<ImportRecordView[]> {
  requireAccess(actor, "import.read");
  const rows = await db.query<Record<string, never>>(
    `select r.id, r.upload_id, r.source, to_char(r.imported_at at time zone 'Asia/Karachi', 'YYYY-MM-DD HH24:MI') as imported_at,
            to_char(r.collection_date, 'YYYY-MM-DD') as collection_date, r.file_name, r.admin_name, r.outcome, r.reject_reason,
            r.rows_read, r.rows_added, r.rows_updated, r.rows_unchanged, r.rows_rejected,
            coalesce((select jsonb_agg(jsonb_build_object('position', x.position, 'reason', x.reason) order by x.position)
                        from import_rejected_row x where x.import_id = r.id), '[]'::jsonb) as rejected_rows
       from import_record r order by r.id desc limit ${Number(limit)}`,
  );
  return rows.map((r: Record<string, unknown>) => ({
    id: r.id as number, uploadId: r.upload_id as string, source: r.source as string, importedAt: r.imported_at as string,
    collectionDate: r.collection_date as string, fileName: r.file_name as string, adminName: r.admin_name as string,
    outcome: r.outcome as "accepted" | "rejected", rejectReason: r.reject_reason as string | null,
    rowsRead: r.rows_read as number, rowsAdded: r.rows_added as number, rowsUpdated: r.rows_updated as number,
    rowsUnchanged: r.rows_unchanged as number, rowsRejected: r.rows_rejected as number,
    rejectedRows: j(r.rejected_rows) as { position: number; reason: string }[],
  }));
}

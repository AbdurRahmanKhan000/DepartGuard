/**
 * Pictures of offers (FR-34 to FR-38, FR-78).
 *
 * Who owns a picture: the browser that sent it. The browser holds a random value in an http-only cookie;
 * the row keeps only the SHA-256 of that value. When the person was signed in, the row also keeps the
 * account, and then only that account can reach it. A person can list and remove their own pictures that
 * are not yet part of a saved case (fix round after the live test: without that, the limit on stored
 * pictures was a dead end). There is no function that lists other people's pictures, and no function
 * for an admin, a moderator or an analyst to see one (NFR-12, NFR-13).
 *
 * A picture of a check that was not saved as a case is removed when its keeping time is over (FR-78).
 * Every function takes the time "now" from its caller, so tests can move the clock.
 */
import { createHash, randomBytes } from "node:crypto";
import type { Db } from "@/data/db";
import { getNumberSettings } from "@/data/settingsRepo";
import { checkUpload, type PictureType, type UploadKind, type UploadProblem } from "@/domain/image";
import type { ReadFields } from "@/reader/answer";
import type { ReaderConfig } from "@/reader/config";
import { messageFor, readPicture } from "@/reader/read";
import type { ReadOutcome } from "@/reader/types";
import { requireAccess, type Actor } from "./access";

/** The person behind a request: the value of the browser's cookie (if any) and the signed-in account (if any). */
export type UploadOwner = { key: string | null; accountId: number | null };

export const UPLOAD_DEFAULTS = {
  "upload.max_bytes": 4194304, "upload.max_side_px": 1600, "upload.keep_hours": 24, "upload.max_per_owner": 6,
  "upload.total_max_bytes": 157286400, "reader.time_limit_ms": 12000,
};
export const uploadSettings = (db: Db) => getNumberSettings(db, UPLOAD_DEFAULTS);

/** Most pictures that one check can carry. */
export const MAX_UPLOADS_PER_CHECK = 3;
const READER_LOG_KEEP = 200;
/** The name of the list on the offer form. The refusal at the limit points to it. */
export const STORED_LIST_NAME = "Your stored pictures";

export const newOwnerKey = (): string => randomBytes(32).toString("base64url");
const newPublicId = (): string => randomBytes(18).toString("base64url");
export const hashOwnerKey = (key: string): string => createHash("sha256").update(key).digest("hex");
const ID_FORM = /^[A-Za-z0-9_-]{16,64}$/;

export type StoredUpload = { publicId: string; kind: UploadKind; type: PictureType; sizeBytes: number; width: number; height: number; expiresAt: string };
export type StoreResult = { ok: true; upload: StoredUpload } | { ok: false; problem: UploadProblem | "too_many" | "store_full" | "no_owner"; message: string; /** with "too_many": how many are stored */ stored?: number };

/** FR-78: removes the pictures whose keeping time is over and that are not part of a saved case. Gives the number removed. */
export async function removeExpiredUploads(db: Db, now: Date): Promise<number> {
  const rows = await db.query<{ id: number }>("delete from offer_upload where case_id is null and expires_at <= $1 returning id", [now.toISOString()]);
  return rows.length;
}

/** The part of a WHERE that says "this row is this person's". A row tied to an account is reached by that account only. */
function ownership(owner: UploadOwner, first: number): { sql: string; params: unknown[] } {
  return {
    sql: `((account_id is not null and account_id = $${first}) or (account_id is null and owner_key_hash = $${first + 1}))`,
    params: [owner.accountId ?? -1, owner.key ? hashOwnerKey(owner.key) : ""],
  };
}
const live = (n: number) => `(case_id is not null or expires_at > $${n})`;

/** FR-34: checks the file and stores it. Nothing is stored when the file is refused. */
export async function storeUpload(db: Db, actor: Actor, owner: UploadOwner, file: { bytes: Uint8Array; kind: unknown }, now: Date): Promise<StoreResult> {
  requireAccess(actor, "offer.upload");
  if (!owner.key) return { ok: false, problem: "no_owner", message: "The picture could not be kept for this browser. Allow cookies for this site and try again, or fill in the form yourself." };
  await removeExpiredUploads(db, now);
  const s = await uploadSettings(db);
  const checked = checkUpload(file.bytes, file.kind, { maxBytes: s["upload.max_bytes"], maxSidePx: s["upload.max_side_px"] });
  if (!checked.ok) return checked;
  const own = ownership(owner, 1);
  const [mine] = await db.query<{ n: number }>(`select count(*)::int as n from offer_upload where case_id is null and ${own.sql}`, own.params);
  if (mine.n >= s["upload.max_per_owner"]) return { ok: false, problem: "too_many", message: `You have ${mine.n} pictures stored already, which is the most allowed at one time. Remove one of them in the list "${STORED_LIST_NAME}" below, or fill in the form yourself.`, stored: mine.n } as StoreResult;
  const [all] = await db.query<{ total: string | number }>("select coalesce(sum(size_bytes), 0) as total from offer_upload where case_id is null");
  if (Number(all.total) + file.bytes.length > s["upload.total_max_bytes"]) return { ok: false, problem: "store_full", message: "Pictures cannot be uploaded at present, because the space for them is full. Fill in the form yourself. Try the upload again later." };
  const publicId = newPublicId();
  const expiresAt = new Date(now.getTime() + s["upload.keep_hours"] * 3600_000).toISOString();
  await db.query(
    `insert into offer_upload (public_id, owner_key_hash, account_id, kind, content_type, size_bytes, width_px, height_px, content, created_at, expires_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
    [publicId, hashOwnerKey(owner.key), owner.accountId, file.kind, checked.type, file.bytes.length, checked.width, checked.height, Buffer.from(file.bytes), now.toISOString(), expiresAt]);
  return { ok: true, upload: { publicId, kind: file.kind as UploadKind, type: checked.type, sizeBytes: file.bytes.length, width: checked.width, height: checked.height, expiresAt } };
}

type UploadRow = { public_id: string; kind: UploadKind; content_type: PictureType; size_bytes: number; width_px: number; height_px: number; content: Uint8Array; read_outcome: "filled" | "not_read"; confirmed_at: string | Date | null; case_id: number | null; expires_at: string | Date };

/** The picture itself, for its owner only. null for anyone else, for an unknown name, and once its keeping time is over. */
export async function getUpload(db: Db, owner: UploadOwner, publicId: string, now: Date): Promise<{ type: PictureType; bytes: Buffer; kind: UploadKind } | null> {
  if (!ID_FORM.test(publicId)) return null;
  const own = ownership(owner, 3);
  const [row] = await db.query<UploadRow>(`select content_type, content, kind from offer_upload where public_id = $1 and ${live(2)} and ${own.sql}`, [publicId, now.toISOString(), ...own.params]);
  return row ? { type: row.content_type, bytes: Buffer.from(row.content), kind: row.kind } : null;
}

/** The owner takes a picture away before the check. A picture that is part of a saved case is not removed here. */
export async function deleteUpload(db: Db, owner: UploadOwner, publicId: string): Promise<boolean> {
  if (!ID_FORM.test(publicId)) return false;
  const own = ownership(owner, 2);
  const rows = await db.query<{ id: number }>(`delete from offer_upload where public_id = $1 and case_id is null and ${own.sql} returning id`, [publicId, ...own.params]);
  return rows.length > 0;
}

export type OwnUpload = { publicId: string; kind: UploadKind; type: PictureType; sizeBytes: number; width: number; height: number; filled: boolean; confirmed: boolean; uploadedAt: string; removedAt: string };

/**
 * The person's own pictures that are stored and not part of a saved case, oldest first: the ones that count
 * towards the limit. Never the bytes, and never anyone else's: the same ownership rule as getUpload.
 */
export async function listOwnUploads(db: Db, actor: Actor, owner: UploadOwner, now: Date): Promise<OwnUpload[]> {
  requireAccess(actor, "offer.upload");
  if (!owner.key && owner.accountId === null) return [];
  const own = ownership(owner, 2);
  const rows = await db.query<UploadRow & { created_at: string | Date }>(
    `select public_id, kind, content_type, size_bytes, width_px, height_px, read_outcome, confirmed_at, created_at, expires_at from offer_upload where case_id is null and expires_at > $1 and ${own.sql} order by id`, [now.toISOString(), ...own.params]);
  return rows.map((r) => ({ publicId: r.public_id, kind: r.kind, type: r.content_type, sizeBytes: r.size_bytes, width: r.width_px, height: r.height_px, filled: r.read_outcome === "filled", confirmed: r.confirmed_at !== null, uploadedAt: new Date(r.created_at).toISOString(), removedAt: new Date(r.expires_at).toISOString() }));
}

/** The owner takes away every picture of theirs that is not part of a saved case. Gives the number removed. */
export async function deleteOwnUploads(db: Db, owner: UploadOwner): Promise<number> {
  if (!owner.key && owner.accountId === null) return 0;
  const own = ownership(owner, 1);
  const rows = await db.query<{ id: number }>(`delete from offer_upload where case_id is null and ${own.sql} returning id`, own.params);
  return rows.length;
}

/** What the admin's record of picture reading can hold: the outcome of a read, or an upload refused before any reading. */
export type LogOutcome = ReadOutcome | "refused_limit" | "refused_full";
export type ReaderLogRow = { happenedAt: string; provider: string; model: string; outcome: LogOutcome; message: string; tookMs: number };

async function logRead(db: Db, now: Date, r: { provider: string; model: string; outcome: LogOutcome; logMessage: string; tookMs: number }): Promise<void> {
  await db.query("insert into reader_log (happened_at, provider, model, outcome, message, took_ms) values ($1, $2, $3, $4, $5, $6)", [now.toISOString(), r.provider, r.model, r.outcome, r.logMessage.slice(0, 600), Math.round(r.tookMs)]);
  await db.query("delete from reader_log where id <= (select max(id) from reader_log) - $1", [READER_LOG_KEEP]);
}

/** FR-35: for the admin. What happened at the latest reads; never a picture, a person or the key. */
export async function listReaderLog(db: Db, actor: Actor, limit = 30): Promise<ReaderLogRow[]> {
  requireAccess(actor, "reader.log.read");
  const rows = await db.query<{ happened_at: string | Date; provider: string; model: string; outcome: LogOutcome; message: string; took_ms: number }>("select happened_at, provider, model, outcome, message, took_ms from reader_log order by id desc limit $1", [limit]);
  return rows.map((r) => ({ happenedAt: new Date(r.happened_at).toISOString(), provider: r.provider, model: r.model, outcome: r.outcome, message: r.message, tookMs: r.took_ms }));
}

export type UploadAndRead =
  | { ok: false; problem: string; message: string }
  | { ok: true; upload: StoredUpload; outcome: ReadOutcome; fields: ReadFields; message: string; tookMs: number };

/**
 * FR-34, FR-35, FR-38: stores the picture, has it read within the stored time limit, and says what came of it.
 * Whatever the reader does, the answer comes back as an outcome with a plain message; nothing is thrown.
 */
export async function uploadAndRead(db: Db, actor: Actor, owner: UploadOwner, file: { bytes: Uint8Array; kind: unknown }, config: ReaderConfig, now: Date, log: (line: string) => void = (l) => console.warn(l)): Promise<UploadAndRead> {
  const stored = await storeUpload(db, actor, owner, file, now);
  if (!stored.ok) {
    // Refused because of the state of the store, not because of the file: the admin's record says so.
    // The row holds no picture and nothing about the person. A refused file (size, type, damage) is not recorded.
    const refusal = stored.problem === "too_many"
      ? { outcome: "refused_limit" as const, logMessage: `Refused: ${stored.stored ?? "the allowed number of"} unsaved pictures already stored, which is the most one browser or account may have. The picture was not kept and was not sent to be read.` }
      : stored.problem === "store_full" ? { outcome: "refused_full" as const, logMessage: "Refused: the space for unsaved pictures is full. The picture was not kept and was not sent to be read." } : null;
    if (refusal) {
      try { await logRead(db, now, { ...refusal, provider: "not called", model: "", tookMs: 0 }); }
      catch (e) { log(`[picture reading] a refused upload could not be written to the log: ${String(e).slice(0, 200)}`); }
    }
    return { ok: false, problem: stored.problem, message: stored.message };
  }
  const s = await uploadSettings(db);
  const picture = { bytes: Buffer.from(file.bytes), type: stored.upload.type, kind: stored.upload.kind };
  const read = await readPicture(config.reader, picture, { timeLimitMs: s["reader.time_limit_ms"], notConfigured: config.problem ?? undefined });
  const logged = { ...read, provider: config.reader ? read.provider : config.keySet ? config.provider : "none", model: config.model };
  if (read.outcome !== "filled" && read.outcome !== "nothing_read") log(`[picture reading] ${read.outcome} (${logged.provider}${logged.model ? `, ${logged.model}` : ""}): ${read.logMessage}`);
  try {
    await logRead(db, now, logged);
    if (read.outcome === "filled") await db.query("update offer_upload set read_outcome = 'filled' where public_id = $1", [stored.upload.publicId]);
  } catch (e) { log(`[picture reading] the outcome could not be written to the log: ${String(e).slice(0, 200)}`); }
  return { ok: true, upload: stored.upload, outcome: read.outcome, fields: read.fields, message: messageFor(read.outcome), tookMs: read.tookMs };
}

export type AttachedUpload = { publicId: string; kind: UploadKind; filled: boolean; confirmed: boolean };

/** The pictures named by a form that really are this person's and are still kept. Names of other people's pictures are dropped without a word. */
export async function attachedUploads(db: Db, owner: UploadOwner, publicIds: string[], now: Date): Promise<AttachedUpload[]> {
  const ids = [...new Set(publicIds.filter((id) => ID_FORM.test(id)))].slice(0, MAX_UPLOADS_PER_CHECK * 4);
  if (ids.length === 0) return [];
  const own = ownership(owner, 3);
  const rows = await db.query<UploadRow>(`select public_id, kind, read_outcome, confirmed_at from offer_upload where public_id = any($1) and ${live(2)} and ${own.sql} order by id`, [ids, now.toISOString(), ...own.params]);
  return rows.map((r) => ({ publicId: r.public_id, kind: r.kind, filled: r.read_outcome === "filled", confirmed: r.confirmed_at !== null }));
}

export const CONFIRM_NEEDED = "Details in this form were read from your picture. Check every box against the picture, then tick the box to confirm. The check was not made.";

/**
 * FR-36: the server's own gate. A check that carries a picture whose details were put into the form is
 * refused until the person confirms. With the confirmation, the pictures are marked as confirmed.
 */
export async function confirmGate(db: Db, owner: UploadOwner, publicIds: string[], confirmed: boolean, now: Date): Promise<{ ok: true; uploads: AttachedUpload[] } | { ok: false; message: string; uploads: AttachedUpload[] }> {
  const uploads = await attachedUploads(db, owner, publicIds, now);
  const waiting = uploads.filter((u) => u.filled && !u.confirmed);
  if (waiting.length === 0) return { ok: true, uploads };
  if (!confirmed) return { ok: false, message: CONFIRM_NEEDED, uploads };
  await db.query("update offer_upload set confirmed_at = $2 where public_id = any($1) and confirmed_at is null", [waiting.map((u) => u.publicId), now.toISOString()]);
  return { ok: true, uploads: uploads.map((u) => ({ ...u, confirmed: u.confirmed || u.filled })) };
}

/**
 * For the saved cases of the second part of Increment 3: ties this person's pictures to a case, after which
 * they are no longer removed by the 24-hour rule. Gives the number of pictures tied.
 */
export async function attachUploadsToCase(db: Db, owner: UploadOwner, publicIds: string[], caseId: number, now: Date): Promise<number> {
  const ids = publicIds.filter((id) => ID_FORM.test(id));
  if (ids.length === 0) return 0;
  const own = ownership(owner, 4);
  const rows = await db.query<{ id: number }>(`update offer_upload set case_id = $1 where public_id = any($2) and case_id is null and expires_at > $3 and ${own.sql} returning id`, [caseId, ids, now.toISOString(), ...own.params]);
  return rows.length;
}

/**
 * Saved cases (FR-44, FR-45, FR-46) and what is made from a result on request: the complaint draft
 * (FR-41 to FR-43). A case belongs to one account and is reached only by that account (NFR-13):
 * every function here takes the signed-in account and uses its id in the query itself. There is no
 * function that lists or opens the cases of another account, for any role.
 *
 * A case keeps what is needed to show its result exactly as it was and to work it out again
 * (NFR-18): the offer as entered, the result, and every answer that the stored official data and
 * settings gave to that check. Checking a saved case again against newer data is Increment 4.
 */
import { createHash, randomBytes } from "node:crypto";
import type { Db } from "@/data/db";
import { getNumberSettings, listComplaintTemplates } from "@/data/settingsRepo";
import { buildDraft, type Draft } from "@/domain/complaint";
import { todayInPakistan, type IsoDate } from "@/domain/dates";
import type { PictureType, UploadKind } from "@/domain/image";
import type { Offer } from "@/domain/types";
import { runCheck, type CheckResult, type OfficialData, type VerdictLevel } from "@/engine";
import { AccessRefused, can, requireAccess, type Actor } from "./access";
import type { Account } from "./accountService";
import { buildEvidencePack, NO_PACK, PACK_DEFAULTS, packFileName, type PackPicture } from "@/evidence/pack";
import { checkOffer, officialDataForCheck } from "./checkService";
import { attachedUploads, attachUploadsToCase, getUpload, MAX_UPLOADS_PER_CHECK, removeExpiredUploads, type UploadOwner } from "./uploadService";

export const CASE_DEFAULTS = { "case.max_per_account": 100, "case.max_pictures": 3 };
const ID_FORM = /^[A-Za-z0-9_-]{16,64}$/;
const newPublicId = (): string => randomBytes(18).toString("base64url");

// NFR-18: the answers of the official data to one check -------------------------------------

/** One answer of the stored official data or settings to a check: which question, with what, and the answer. */
export type DataAnswer = { ask: keyof OfficialData; args: unknown[]; answer: unknown };

/** Passes every question on to `data` and keeps each answer. */
export function recordingData(data: OfficialData): { data: OfficialData; answers: () => DataAnswer[] } {
  const kept: DataAnswer[] = [];
  const wrap = <K extends keyof OfficialData>(ask: K) =>
    (async (...args: unknown[]) => {
      const answer = await (data[ask] as (...a: unknown[]) => Promise<unknown>)(...args);
      if (!kept.some((k) => k.ask === ask && JSON.stringify(k.args) === JSON.stringify(args))) kept.push({ ask, args, answer });
      return answer;
    }) as OfficialData[K];
  const names: (keyof OfficialData)[] = ["zones", "licencesByNumber", "nearestByName", "sourceDates", "permissionLines", "legalFees", "verdictSettings", "countryAliases", "guidance", "protectorOffices", "warningPhrases"];
  const out = {} as Record<string, unknown>;
  for (const n of names) out[n] = wrap(n);
  return { data: out as unknown as OfficialData, answers: () => JSON.parse(JSON.stringify(kept)) as DataAnswer[] };
}

/** Official data that answers only from kept answers. A question that was not asked at the time is an error. */
export function replayData(answers: DataAnswer[]): OfficialData {
  const answer = (ask: keyof OfficialData) => async (...args: unknown[]) => {
    const key = JSON.stringify(JSON.parse(JSON.stringify(args)));
    const hit = answers.find((a) => a.ask === ask && JSON.stringify(a.args) === key);
    if (!hit) throw new Error(`The stored case holds no answer for "${ask}" with ${key}.`);
    return JSON.parse(JSON.stringify(hit.answer));
  };
  const names: (keyof OfficialData)[] = ["zones", "licencesByNumber", "nearestByName", "sourceDates", "permissionLines", "legalFees", "verdictSettings", "countryAliases", "guidance", "protectorOffices", "warningPhrases"];
  const out = {} as Record<string, unknown>;
  for (const n of names) out[n] = answer(n);
  return out as unknown as OfficialData;
}

/** The same value whatever the order of its keys (the database does not keep the order of keys). */
export function canonical(value: unknown): string {
  const sort = (v: unknown): unknown =>
    Array.isArray(v) ? v.map(sort) : v && typeof v === "object" ? Object.fromEntries(Object.keys(v as object).sort().map((k) => [k, sort((v as Record<string, unknown>)[k])])) : v;
  return JSON.stringify(sort(JSON.parse(JSON.stringify(value))));
}

export const offerFingerprint = (offer: Offer): string => createHash("sha256").update(canonical(offer)).digest("hex");

// FR-44 Save a checked offer as a case ---------------------------------------------------------

export type SaveResult =
  | { ok: true; caseId: string; already: boolean; pictures: number; result: CheckResult }
  | { ok: false; problem: "sign_in" | "not_run" | "too_many"; message: string };

export const SIGN_IN_TO_SAVE = "Sign in to save this as a case.";

/**
 * Saves the offer as a case of this account. The check is made again here, at the moment of saving, so
 * that the case holds a result together with the very data it was made from; the check of the offer
 * form itself is not changed and stores nothing. The same offer saved twice on one day is one case.
 */
export async function saveCase(db: Db, actor: Actor, account: Account | null, offer: Offer, owner: UploadOwner, uploadIds: string[], now: Date, today: IsoDate = todayInPakistan(now)): Promise<SaveResult> {
  if (!account || !can(actor, "case.save")) return { ok: false, problem: "sign_in", message: SIGN_IN_TO_SAVE };
  await removeExpiredUploads(db, now).catch(() => 0); // FR-78: old pictures go whenever a case is saved, too
  const rec = recordingData(officialDataForCheck(db, offer));
  const result = await runCheck(offer, rec.data, today);
  if (!result.ran || !result.verdict) return { ok: false, problem: "not_run", message: "The check could not be made, so there is no result to save. Nothing was saved." };
  const limits = await getNumberSettings(db, CASE_DEFAULTS);
  const fingerprint = offerFingerprint(offer);
  return db.tx(async (tx) => {
    const [same] = await tx.query<{ id: number; public_id: string }>("select id, public_id from saved_case where account_id = $1 and fingerprint = $2 and check_date = $3", [account.id, fingerprint, today]);
    let id: number, publicId: string, already = false;
    if (same) {
      ({ id, public_id: publicId } = same);
      already = true;
    } else {
      const [{ n }] = await tx.query<{ n: number }>("select count(*)::int as n from saved_case where account_id = $1", [account.id]);
      if (n >= limits["case.max_per_account"]) return { ok: false, problem: "too_many", message: `You have ${n} saved cases, which is the most one account can hold. Delete a case you no longer need, then save this one.` } as SaveResult;
      publicId = newPublicId();
      const v = result.verdict!;
      [{ id }] = await tx.query<{ id: number }>(
        `insert into saved_case (public_id, account_id, saved_at, check_date, verdict_level, verdict_label, offer_type, agent_name, job_title, destination_country, fingerprint, offer, result, data_used)
         values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12::jsonb, $13::jsonb, $14::jsonb) returning id`,
        [publicId, account.id, now.toISOString(), today, v.level, v.label, offer.offerType, offer.agentName, offer.jobTitle, offer.destinationCountry, fingerprint, JSON.stringify(offer), JSON.stringify(result), JSON.stringify(rec.answers())]);
    }
    // The pictures of the check go with the case, up to the stored number; from now on they belong to the account.
    const [{ held }] = await tx.query<{ held: number }>("select count(*)::int as held from offer_upload where case_id = $1", [id]);
    const room = Math.max(0, limits["case.max_pictures"] - held);
    const pictures = room > 0 ? await attachUploadsToCase(tx, { key: owner.key, accountId: account.id }, [...new Set(uploadIds)].slice(0, room), id, now) : 0;
    await tx.query("update offer_upload set account_id = $2 where case_id = $1 and account_id is distinct from $2", [id, account.id]);
    return { ok: true, caseId: publicId, already, pictures, result } as SaveResult;
  });
}

// FR-45 The list of one's own cases, and one case -----------------------------------------------

export type CaseSummary = { caseId: string; savedAt: string; checkDate: IsoDate; verdictLevel: VerdictLevel; verdictLabel: string; offerType: "agent" | "direct"; agentName: string | null; jobTitle: string | null; country: string | null; pictures: number };

type SummaryRow = { public_id: string; saved_at: string | Date; check_date: string; verdict_level: VerdictLevel; verdict_label: string; offer_type: "agent" | "direct"; agent_name: string | null; job_title: string | null; destination_country: string | null; pictures: number };
const SUMMARY = `c.public_id, c.saved_at, to_char(c.check_date, 'YYYY-MM-DD') as check_date, c.verdict_level, c.verdict_label, c.offer_type, c.agent_name, c.job_title, c.destination_country,
                 (select count(*)::int from offer_upload u where u.case_id = c.id) as pictures`;
const toSummary = (r: SummaryRow): CaseSummary => ({ caseId: r.public_id, savedAt: new Date(r.saved_at).toISOString(), checkDate: r.check_date, verdictLevel: r.verdict_level, verdictLabel: r.verdict_label, offerType: r.offer_type, agentName: r.agent_name, jobTitle: r.job_title, country: r.destination_country, pictures: Number(r.pictures) });

/** The signed-in account's own cases, newest first. */
export async function listCases(db: Db, actor: Actor, account: Account | null): Promise<CaseSummary[]> {
  if (!account) throw new AccessRefused("case.own");
  requireAccess(actor, "case.own");
  const rows = await db.query<SummaryRow>(`select ${SUMMARY} from saved_case c where c.account_id = $1 order by c.saved_at desc, c.id desc`, [account.id]);
  return rows.map(toSummary);
}

export type CasePicture = { publicId: string; kind: UploadKind; type: PictureType; width: number; height: number; sizeBytes: number };
export type StoredCase = CaseSummary & { offer: Offer; result: CheckResult; dataUsed: DataAnswer[]; pictureList: CasePicture[] };

/** One case, for its owner only. null for anyone else and for a name that is not known: the two cannot be told apart. */
export async function getCase(db: Db, actor: Actor, account: Account | null, caseId: string): Promise<StoredCase | null> {
  if (!account || !can(actor, "case.own") || !ID_FORM.test(caseId)) return null;
  const [row] = await db.query<SummaryRow & { id: number; offer: Offer; result: CheckResult; data_used: DataAnswer[] }>(`select c.id, ${SUMMARY}, c.offer, c.result, c.data_used from saved_case c where c.public_id = $1 and c.account_id = $2`, [caseId, account.id]);
  if (!row) return null;
  const pictures = await db.query<{ public_id: string; kind: UploadKind; content_type: PictureType; width_px: number; height_px: number; size_bytes: number }>("select public_id, kind, content_type, width_px, height_px, size_bytes from offer_upload where case_id = $1 order by id", [row.id]);
  return { ...toSummary(row), offer: row.offer, result: row.result, dataUsed: row.data_used, pictureList: pictures.map((p) => ({ publicId: p.public_id, kind: p.kind, type: p.content_type, width: p.width_px, height: p.height_px, sizeBytes: p.size_bytes })) };
}

/** The bytes of the pictures of one's own case, for the evidence pack. */
export async function casePictureBytes(db: Db, account: Account, caseId: string): Promise<(CasePicture & { bytes: Buffer })[]> {
  if (!ID_FORM.test(caseId)) return [];
  const rows = await db.query<{ public_id: string; kind: UploadKind; content_type: PictureType; width_px: number; height_px: number; size_bytes: number; content: Uint8Array }>(
    `select u.public_id, u.kind, u.content_type, u.width_px, u.height_px, u.size_bytes, u.content from offer_upload u join saved_case c on c.id = u.case_id where c.public_id = $1 and c.account_id = $2 order by u.id`, [caseId, account.id]);
  return rows.map((p) => ({ publicId: p.public_id, kind: p.kind, type: p.content_type, width: p.width_px, height: p.height_px, sizeBytes: p.size_bytes, bytes: Buffer.from(p.content) }));
}

/** NFR-18: works the stored verdict out again from the stored offer and the stored answers, and says whether it is the same. */
export async function reproduceCase(stored: Pick<StoredCase, "offer" | "result" | "dataUsed" | "checkDate">): Promise<{ same: boolean; again: CheckResult }> {
  const again = await runCheck(stored.offer, replayData(stored.dataUsed), stored.checkDate);
  return { same: canonical(again) === canonical(stored.result), again };
}

// FR-46 Delete a case with its pictures ----------------------------------------------------------

/** Removes the case row and, with it, the rows and bytes of its pictures. Gives false when the case is not this account's. */
export async function deleteCase(db: Db, actor: Actor, account: Account | null, caseId: string): Promise<boolean> {
  if (!account) throw new AccessRefused("case.delete");
  requireAccess(actor, "case.delete");
  if (!ID_FORM.test(caseId)) return false;
  const rows = await db.query<{ id: number }>("delete from saved_case where public_id = $1 and account_id = $2 returning id", [caseId, account.id]);
  return rows.length > 0;
}

// FR-41 to FR-43 The complaint draft ---------------------------------------------------------------

/** The draft for a result, from the stored template rows. Made on request only; it is not part of the check. */
export async function draftFor(db: Db, actor: Actor, result: CheckResult, pictures: { kind: UploadKind }[], now: Date): Promise<Draft> {
  requireAccess(actor, "complaint.draft");
  return buildDraft(result, await listComplaintTemplates(db), { madeOn: todayInPakistan(now), pictures });
}

/** The draft for a check just made in this browser: the check is made again from the form's values. Stores nothing. */
export async function draftForCheck(db: Db, actor: Actor, offer: Offer, owner: UploadOwner, uploadIds: string[], now: Date, today: IsoDate = todayInPakistan(now)): Promise<Draft> {
  requireAccess(actor, "complaint.draft");
  const result = await checkOffer(db, actor, offer, today);
  const pictures = await attachedUploads(db, owner, uploadIds.slice(0, MAX_UPLOADS_PER_CHECK), now);
  return draftFor(db, actor, result, pictures.map((p) => ({ kind: p.kind })), now);
}

/** The draft for one's own saved case, from the stored result. null when the case is not this account's. */
export async function draftForCase(db: Db, actor: Actor, account: Account | null, caseId: string, now: Date): Promise<Draft | null> {
  const stored = await getCase(db, actor, account, caseId);
  return stored ? draftFor(db, actor, stored.result, stored.pictureList.map((p) => ({ kind: p.kind })), now) : null;
}

// FR-40 The evidence pack ----------------------------------------------------------------------------

export type Pack = { ok: true; bytes: Uint8Array; fileName: string } | { ok: false; message: string };

/** The pack of a check just made in this browser: the check is made again from the form's values; the pictures are this browser's own. Stores nothing. */
export async function packForCheck(db: Db, actor: Actor, offer: Offer, owner: UploadOwner, uploadIds: string[], now: Date, today: IsoDate = todayInPakistan(now)): Promise<Pack> {
  requireAccess(actor, "evidence.make");
  const result = await checkOffer(db, actor, offer, today);
  if (!result.ran || !result.verdict) return { ok: false, message: NO_PACK };
  const pictures: PackPicture[] = [];
  for (const id of [...new Set(uploadIds)].slice(0, MAX_UPLOADS_PER_CHECK)) {
    const p = await getUpload(db, owner, id, now); // the owner's own, and not past its keeping time; anything else is left out
    if (p) pictures.push({ kind: p.kind, bytes: p.bytes });
  }
  return { ok: true, bytes: await buildEvidencePack({ result, pictures, madeAt: now, maxBytes: (await getNumberSettings(db, PACK_DEFAULTS))["pack.max_bytes"] }), fileName: packFileName(result.checkedOn) };
}

/** The pack of one's own saved case, from the stored result and the stored pictures. null when the case is not this account's. */
export async function packForCase(db: Db, actor: Actor, account: Account | null, caseId: string, now: Date): Promise<Pack | null> {
  if (!can(actor, "evidence.make")) return null;
  const stored = await getCase(db, actor, account, caseId);
  if (!stored || !account) return null;
  const pictures = await casePictureBytes(db, account, caseId);
  return { ok: true, bytes: await buildEvidencePack({ result: stored.result, pictures: pictures.map((p) => ({ kind: p.kind, bytes: p.bytes })), madeAt: now, savedAt: stored.savedAt, maxBytes: (await getNumberSettings(db, PACK_DEFAULTS))["pack.max_bytes"] }), fileName: packFileName(stored.checkDate) };
}

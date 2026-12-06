/**
 * Receives one picture of an offer (FR-34), has it read (FR-35) and answers with the values for the form
 * or with a plain message (FR-38). Needs no account.
 *
 * GET lists the asker's OWN stored pictures that are not part of a saved case (by this browser's cookie and,
 * when signed in, the account), so that they can be used with a check or removed; DELETE removes all of them.
 * Nobody's pictures but the asker's own can be listed or removed here, for any role (NFR-12, NFR-13).
 */
import { NextResponse } from "next/server";
import { getDb } from "@/data/db";
import { readerFromEnv } from "@/reader/config";
import { AccessRefused } from "@/services/access";
import { getNumberSettings } from "@/data/settingsRepo";
import { PACK_DEFAULTS } from "@/evidence/pack";
import { deleteOwnUploads, listOwnUploads, MAX_UPLOADS_PER_CHECK, removeExpiredUploads, STORED_LIST_NAME, uploadAndRead, uploadSettings } from "@/services/uploadService";
import { pakistanTime } from "@/web/pakistanTime";
import { currentUploadOwner, fromThisSite } from "@/web/uploadOwner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const MANUAL = "Fill in the form yourself. What you have typed is still there.";

export async function POST(request: Request) {
  if (!fromThisSite(request)) return NextResponse.json({ ok: false, message: "Refused: the upload did not come from this site." }, { status: 403 });
  try {
    const db = await getDb();
    const limits = await uploadSettings(db);
    const stated = Number(request.headers.get("content-length") ?? "0");
    if (stated > limits["upload.max_bytes"] + 200_000) return NextResponse.json({ ok: false, problem: "too_large", message: `This picture is too large. The limit is ${Math.round(limits["upload.max_bytes"] / 1048576)} MB. Take a screenshot of it or choose a smaller picture, or fill in the form yourself.` }, { status: 400 });
    let form: FormData;
    try { form = await request.formData(); } catch { return NextResponse.json({ ok: false, problem: "unreadable", message: `The upload could not be received. Choose the picture again. ${MANUAL}` }, { status: 400 }); }
    const file = form.get("picture");
    if (!file || typeof file === "string") return NextResponse.json({ ok: false, problem: "empty", message: "No picture was sent. Choose a picture first, or fill in the form yourself." }, { status: 400 });
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { owner, actor } = await currentUploadOwner(true);
    const result = await uploadAndRead(db, actor, owner, { bytes, kind: form.get("kind") }, readerFromEnv(), new Date());
    if (!result.ok) return NextResponse.json({ ok: false, problem: result.problem, message: result.message }, { status: 400 });
    return NextResponse.json({ ok: true, upload: { publicId: result.upload.publicId, kind: result.upload.kind }, outcome: result.outcome, filled: result.outcome === "filled", fields: result.fields, message: result.message });
  } catch (err) {
    if (err instanceof AccessRefused) return NextResponse.json({ ok: false, message: err.message }, { status: 403 });
    console.error("upload of a picture failed", err);
    return NextResponse.json({ ok: false, problem: "fault", message: `The picture could not be taken in because of a fault in the system. ${MANUAL}` }, { status: 500 });
  }
}

const noStore = { "cache-control": "private, no-store" };

export async function GET() {
  try {
    const db = await getDb();
    const now = new Date();
    await removeExpiredUploads(db, now).catch((e) => console.error("removing old pictures failed", e)); // FR-78
    const { owner, actor } = await currentUploadOwner();
    const [uploads, limits, pack] = await Promise.all([listOwnUploads(db, actor, owner, now), uploadSettings(db), getNumberSettings(db, PACK_DEFAULTS)]);
    return NextResponse.json({
      ok: true, listName: STORED_LIST_NAME, maxStored: limits["upload.max_per_owner"], maxPerCheck: MAX_UPLOADS_PER_CHECK, keepHours: limits["upload.keep_hours"], shrinkAboveBytes: pack["pack.picture_target_bytes"],
      uploads: uploads.map((u) => ({ publicId: u.publicId, kind: u.kind, filled: u.filled, confirmed: u.confirmed, sizeBytes: u.sizeBytes, uploaded: pakistanTime(u.uploadedAt), removed: pakistanTime(u.removedAt) })),
    }, { headers: noStore });
  } catch (err) {
    if (err instanceof AccessRefused) return NextResponse.json({ ok: false, message: err.message }, { status: 403, headers: noStore });
    console.error("listing one's own pictures failed", err);
    return NextResponse.json({ ok: false, message: "Your stored pictures could not be listed because of a fault in the system." }, { status: 500, headers: noStore });
  }
}

export async function DELETE(request: Request) {
  if (!fromThisSite(request)) return NextResponse.json({ ok: false, message: "Refused." }, { status: 403, headers: noStore });
  try {
    const { owner } = await currentUploadOwner();
    return NextResponse.json({ ok: true, removed: await deleteOwnUploads(await getDb(), owner) }, { headers: noStore });
  } catch (err) {
    console.error("removing one's own pictures failed", err);
    return NextResponse.json({ ok: false, message: "The pictures could not be removed because of a fault in the system." }, { status: 500, headers: noStore });
  }
}

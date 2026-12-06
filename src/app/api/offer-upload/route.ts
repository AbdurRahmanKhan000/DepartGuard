/**
 * Receives one picture of an offer (FR-34), has it read (FR-35) and answers with the values for the form
 * or with a plain message (FR-38). Needs no account. There is no GET here: pictures cannot be listed.
 */
import { NextResponse } from "next/server";
import { getDb } from "@/data/db";
import { readerFromEnv } from "@/reader/config";
import { AccessRefused } from "@/services/access";
import { uploadAndRead, uploadSettings } from "@/services/uploadService";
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

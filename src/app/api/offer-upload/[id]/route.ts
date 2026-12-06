/**
 * One picture of an offer, for the browser (or the account) that uploaded it and for nobody else (NFR-13).
 * Anyone else, and any name that is not known, gets the same "not found".
 */
import { NextResponse } from "next/server";
import { getDb } from "@/data/db";
import { deleteUpload, getUpload } from "@/services/uploadService";
import { currentUploadOwner, fromThisSite } from "@/web/uploadOwner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const notFound = () => NextResponse.json({ message: "Not found." }, { status: 404, headers: { "cache-control": "no-store" } });

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { owner } = await currentUploadOwner();
  const picture = await getUpload(await getDb(), owner, id, new Date());
  if (!picture) return notFound();
  return new NextResponse(new Uint8Array(picture.bytes), {
    headers: { "content-type": picture.type, "content-length": String(picture.bytes.length), "cache-control": "private, no-store", "x-content-type-options": "nosniff", "content-disposition": "inline", "content-security-policy": "default-src 'none'; sandbox" },
  });
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!fromThisSite(request)) return NextResponse.json({ message: "Refused." }, { status: 403 });
  const { id } = await params;
  const { owner } = await currentUploadOwner();
  return (await deleteUpload(await getDb(), owner, id)) ? NextResponse.json({ ok: true }) : notFound();
}

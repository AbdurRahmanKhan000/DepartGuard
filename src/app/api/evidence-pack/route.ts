/**
 * The evidence pack (FR-40) of a check just made in this browser. The result's own hidden boxes send the
 * offer again; the check is made again and the PDF is made from it, with this browser's own pictures.
 * Nothing is stored and nothing is sent anywhere else. Needs no account.
 */
import { NextResponse } from "next/server";
import { getDb } from "@/data/db";
import { packForCheck } from "@/services/caseService";
import { OFFER_FORM_FIELDS, readOfferForm, type OfferFormInput } from "@/services/offerForm";
import { currentUploadOwner, fromThisSite } from "@/web/uploadOwner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

const plain = (message: string, status: number) => new NextResponse(message, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

export async function POST(request: Request) {
  if (!fromThisSite(request)) return plain("Refused: the request did not come from this site.", 403);
  let form: FormData;
  try { form = await request.formData(); } catch { return plain("The details of the offer could not be read. Go back, press \"Check this offer\" again, then ask for the pack again.", 400); }
  const values: OfferFormInput = {};
  for (const f of OFFER_FORM_FIELDS) { const v = form.get(f); values[f] = typeof v === "string" ? v : ""; }
  const read = readOfferForm(values);
  if (!read.ok) return plain("The details of the offer could not be read. Go back, press \"Check this offer\" again, then ask for the pack again.", 400);
  const { owner, actor } = await currentUploadOwner();
  const ids = form.getAll("uploadId").filter((v): v is string => typeof v === "string");
  const pack = await packForCheck(await getDb(), actor, read.offer, owner, ids, new Date());
  if (!pack.ok) return plain(pack.message, 409);
  return new NextResponse(Buffer.from(pack.bytes), {
    headers: { "content-type": "application/pdf", "content-length": String(pack.bytes.length), "content-disposition": `attachment; filename="${pack.fileName}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" },
  });
}

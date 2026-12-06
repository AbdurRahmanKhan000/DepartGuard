/**
 * The evidence pack (FR-40) of a saved case, for the account that owns the case and for nobody else
 * (NFR-13). Anyone else, and any name that is not known, gets the same "not found".
 */
import { NextResponse } from "next/server";
import { getDb } from "@/data/db";
import { packForCase } from "@/services/caseService";
import { currentActor } from "@/web/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { account, actor } = await currentActor();
  const pack = await packForCase(await getDb(), actor, account, id, new Date());
  if (!pack || !pack.ok) return NextResponse.json({ message: "Not found." }, { status: 404, headers: { "cache-control": "no-store" } });
  return new NextResponse(Buffer.from(pack.bytes), {
    headers: { "content-type": "application/pdf", "content-length": String(pack.bytes.length), "content-disposition": `attachment; filename="${pack.fileName}"`, "cache-control": "private, no-store", "x-content-type-options": "nosniff" },
  });
}

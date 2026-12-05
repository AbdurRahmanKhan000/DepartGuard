/** Receives uploaded official page files (FR-02). Admin only; the role is checked here on the server. */
import { NextResponse } from "next/server";
import { getDb } from "@/data/db";
import { AccessRefused, can } from "@/services/access";
import { importOfficialFiles, ImportRefused } from "@/services/importService";
import { currentActor } from "@/web/session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function POST(request: Request) {
  const { account, actor } = await currentActor();
  if (!account) return NextResponse.json({ message: "Sign in as an admin to upload official files." }, { status: 401 });
  if (!can(actor, "import.upload")) return NextResponse.json({ message: "Refused: only an admin can upload official files." }, { status: 403 });
  // A request that does not come from this site's own pages is refused.
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (origin && host && new URL(origin).host !== host) return NextResponse.json({ message: "Refused: the upload did not come from this site." }, { status: 403 });

  let form: FormData;
  try { form = await request.formData(); } catch { return NextResponse.json({ message: "The upload could not be read. Upload the files again." }, { status: 400 }); }
  const entries = form.getAll("files").filter((f): f is File => typeof f !== "string");
  const files = await Promise.all(entries.map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));
  const collectionDate = String(form.get("collectionDate") ?? "");
  const uploadId = String(form.get("uploadId") ?? "") || undefined;
  try {
    const result = await importOfficialFiles(await getDb(), { actor: { id: account.id, signInName: account.signInName, role: actor }, files, collectionDate, uploadId });
    return NextResponse.json(result);
  } catch (err) {
    if (err instanceof ImportRefused) return NextResponse.json({ message: err.message }, { status: 400 });
    if (err instanceof AccessRefused) return NextResponse.json({ message: "Refused: only an admin can upload official files." }, { status: 403 });
    console.error("import failed", err);
    return NextResponse.json({ message: "The import stopped because of a system fault. Files already listed as imported are kept. Upload the others again." }, { status: 500 });
  }
}

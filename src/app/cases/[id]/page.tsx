import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { CaseDraft } from "@/components/CaseDraft";
import { CheckResultView } from "@/components/CheckResultView";
import { getDb } from "@/data/db";
import { formatDate } from "@/domain/dates";
import { UPLOAD_KIND_LABELS } from "@/domain/image";
import { getCase } from "@/services/caseService";
import { deleteCaseAction } from "@/web/caseActions";
import { currentActor } from "@/web/session";

export const metadata: Metadata = { title: "Saved case" };
export const dynamic = "force-dynamic";

/** FR-45, FR-46: one saved case, shown from its stored record, for its owner only. */
export default async function CasePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | undefined>> }) {
  const { account, actor } = await currentActor();
  if (!account) redirect("/sign-in?need=1");
  const [{ id }, query] = await Promise.all([params, searchParams]);
  const c = await getCase(await getDb(), actor, account, id);
  if (!c) {
    // The same answer for a case of somebody else and for a name that does not exist (NFR-13).
    return (
      <div className="card max-w-xl" data-testid="case-missing">
        <h1 className="text-2xl font-bold">Case not found</h1>
        <p className="mt-2">There is no such case among your saved cases.</p>
        <p className="mt-3"><Link className="font-semibold underline" href="/cases">Back to my cases</Link></p>
      </div>
    );
  }
  const what = c.offerType === "direct" ? "Direct offer from the employer" : c.agentName ?? "Agent name not given";
  return (
    <div>
      <p className="text-sm"><Link className="font-semibold underline" href="/cases">My cases</Link></p>
      <h1 className="mt-1 wrap-anywhere text-2xl font-bold sm:text-3xl" dir="auto">Saved case: {what}</h1>
      <p className="mt-3 max-w-3xl rounded-lg border-2 border-slate-400 bg-slate-50 px-4 py-3" data-testid="stored-note" role="note">
        <span className="font-semibold">This is the result as it was on <span data-testid="stored-date">{formatDate(c.checkDate)}</span>, shown from the stored record.</span>{" "}
        It was not checked again. The Bureau&apos;s lists and the legal fees may have changed since that day. To see what the lists say now, check the offer again on the first page.
      </p>

      {query.delete ? (
        <div className="mt-4 max-w-xl rounded-lg border-2 border-red-300 bg-red-50 px-4 py-4" data-testid="delete-case-confirm" role="alertdialog" aria-labelledby="delete-heading">
          <h2 id="delete-heading" className="text-lg font-bold">Delete this case?</h2>
          <p className="mt-1">The case of {formatDate(c.checkDate)} ({what}) will be removed{c.pictureList.length > 0 ? `, together with its ${c.pictureList.length === 1 ? "picture" : `${c.pictureList.length} pictures`}` : ""}. This cannot be undone.</p>
          <form action={deleteCaseAction} className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input type="hidden" name="caseId" value={c.caseId} />
            <button type="submit" className="btn btn-delete" data-testid="delete-case-yes">Yes, delete this case</button>
            <Link href={`/cases/${c.caseId}`} className="btn btn-plain" data-testid="delete-case-no">No, keep it</Link>
          </form>
        </div>
      ) : (
        <div className="card mt-4 space-y-4" data-testid="case-actions">
          <h2 className="text-lg font-bold">Use this case</h2>
          <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap">
            <a href={`/api/cases/${c.caseId}/evidence-pack`} className="btn btn-plain" data-testid="get-pack">Download the evidence pack (PDF)</a>
            <Link href={`/cases/${c.caseId}?delete=1`} className="btn btn-plain" data-testid="delete-case">Delete this case</Link>
          </div>
          <p className="hint">The evidence pack is one PDF with the offer, the pictures, the official records used, the result and the dates. The complaint draft is a letter for you to correct and send yourself. DepartGuard sends nothing to anyone.</p>
          <CaseDraft caseId={c.caseId} />
        </div>
      )}

      {c.pictureList.length > 0 && (
        <div className="card mt-4" data-testid="case-pictures">
          <h2 className="text-lg font-bold">Pictures of this case ({c.pictureList.length})</h2>
          <ul className="mt-2 flex flex-wrap gap-3">
            {c.pictureList.map((p, i) => (
              <li key={p.publicId} className="text-sm">
                <a href={`/api/offer-upload/${p.publicId}`} target="_blank" rel="noreferrer" className="block rounded border border-slate-300 p-1">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/offer-upload/${p.publicId}`} alt={`Picture ${i + 1} of the case: ${UPLOAD_KIND_LABELS[p.kind]}`} width={160} height={160} className="h-40 w-40 object-contain" />
                </a>
                <span className="mt-1 block max-w-40">{UPLOAD_KIND_LABELS[p.kind]}</span>
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-4 min-w-0">
        <CheckResultView result={c.result} tookMs={null} saved />
      </div>
    </div>
  );
}

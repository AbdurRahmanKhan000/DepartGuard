import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { getDb } from "@/data/db";
import { formatDate } from "@/domain/dates";
import { listCases } from "@/services/caseService";
import { currentActor } from "@/web/session";

export const metadata: Metadata = { title: "My cases" };
export const dynamic = "force-dynamic";

const BADGE = { danger: "border-red-400 bg-red-50 text-red-950", caution: "border-amber-400 bg-amber-50 text-amber-950", no_red_flags: "border-slate-400 bg-slate-50 text-slate-900" } as const;

/** FR-45: the signed-in person's own saved cases, newest first. */
export default async function CasesPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { account, actor } = await currentActor();
  if (!account) redirect("/sign-in?need=1");
  const [cases, params] = await Promise.all([listCases(await getDb(), actor, account), searchParams]);
  return (
    <div>
      <h1 className="text-2xl font-bold sm:text-3xl">My cases</h1>
      <p className="mt-2 max-w-3xl text-slate-700">The offers you checked and saved. Only you can see them. Each case shows the result as it was on the day of its check.</p>
      {params.deleted && <p role="status" className="mt-4 rounded-lg border border-slate-300 bg-white px-4 py-3 font-semibold" data-testid="case-deleted">The case was deleted, with its pictures.</p>}
      {params["not-found"] && <p role="alert" className="mt-4 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3" data-testid="case-not-found">That case was not found among your cases. Nothing was deleted.</p>}
      {cases.length === 0 ? (
        <div className="card mt-4 max-w-xl" data-testid="no-cases">
          <p>You have no saved case yet.</p>
          <p className="mt-2">To save one, <Link className="font-semibold underline" href="/">check an offer</Link> and press &quot;Save this as a case&quot; under the result.</p>
        </div>
      ) : (
        <ol className="mt-4 space-y-3" data-testid="case-list" aria-label={`${cases.length} saved ${cases.length === 1 ? "case" : "cases"}, newest first`}>
          {cases.map((c) => (
            <li key={c.caseId} className="card" data-testid="case-item" data-verdict={c.verdictLevel}>
              <div className="flex flex-wrap items-start gap-x-4 gap-y-2">
                <span className={`rounded-lg border px-3 py-1 font-bold ${BADGE[c.verdictLevel]}`} data-testid="case-verdict">{c.verdictLabel}</span>
                <div className="order-last min-w-0 basis-full sm:order-none sm:flex-1 sm:basis-0">
                  <h2 className="wrap-anywhere text-lg font-bold" dir="auto">{c.offerType === "direct" ? "Direct offer from the employer" : c.agentName ?? "Agent name not given"}</h2>
                  <p className="wrap-anywhere text-slate-700" dir="auto">{c.jobTitle ?? "Job not given"}, {c.country ?? "country not given"}</p>
                  <p className="text-sm text-slate-600">Checked on <span data-testid="case-date">{formatDate(c.checkDate)}</span>{c.pictures > 0 ? `. ${c.pictures} ${c.pictures === 1 ? "picture" : "pictures"}.` : ". No picture."}</p>
                </div>
                <Link href={`/cases/${c.caseId}`} className="btn btn-plain ml-auto" data-testid="open-case">Open<span className="sr-only"> the case of {formatDate(c.checkDate)}: {c.agentName ?? c.jobTitle ?? "offer"}</span></Link>
              </div>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

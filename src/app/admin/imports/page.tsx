import type { Metadata } from "next";
import { getDb } from "@/data/db";
import { countForeignJobs } from "@/data/foreignJobRepo";
import { countLicences } from "@/data/licenceRepo";
import { formatDate } from "@/domain/dates";
import { listCoverage, listImportRecords, RECORD_SOURCE_LABELS } from "@/services/importService";
import { gate } from "@/web/adminGate";

export const metadata: Metadata = { title: "Import records" };
export const dynamic = "force-dynamic";

export default async function ImportsPage() {
  const g = await gate("import.read");
  if ("refused" in g) return g.refused;
  const db = await getDb();
  const [records, licences, jobs, coverage] = await Promise.all([listImportRecords(db, g.account.role), countLicences(db), countForeignJobs(db), listCoverage(db, g.account.role)]);
  return (
    <div>
      <h1 className="text-2xl font-bold">Import records</h1>
      <p className="mt-2 text-slate-700" data-testid="licence-count" data-count={licences}>{licences.toLocaleString("en")} licences and <span data-testid="job-count" data-count={jobs}>{jobs.toLocaleString("en")}</span> approved foreign job lines are stored. The newest {records.length} import records are shown, newest first.</p>
      <div className="card mt-4" data-testid="coverage-box">
        <h2 className="text-lg font-bold">How much of each Bureau list is stored</h2>
        <ul className="mt-2 list-disc space-y-1 pl-5">
          {coverage.map((c) => (
            <li key={c.source} className="wrap-anywhere" data-testid="list-coverage" data-source={c.source} data-stored={c.coverage.stored} data-total={c.coverage.statedTotal ?? ""} data-complete={c.coverage.complete ? "yes" : "no"}>{c.text}</li>
          ))}
        </ul>
        <p className="hint mt-2">The total is the one the Bureau&apos;s own page states (&quot;Showing 1 - 50 licences of the total …&quot;), taken from the page with the newest collection date.</p>
      </div>
      {records.length === 0 ? (
        <p className="card mt-4">Nothing has been imported yet.</p>
      ) : (
        <div className="card mt-4 overflow-x-auto">
          <table className="w-full min-w-[820px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-300 text-slate-700">
                <th scope="col" className="py-2 pr-3">Imported</th><th scope="col" className="py-2 pr-3">Official source</th><th scope="col" className="py-2 pr-3">Collection date</th><th scope="col" className="py-2 pr-3">File</th><th scope="col" className="py-2 pr-3">Admin</th><th scope="col" className="py-2 pr-3">Result</th><th scope="col" className="py-2 pr-3">Added</th><th scope="col" className="py-2 pr-3">Updated</th><th scope="col" className="py-2">Rejected</th>
              </tr>
            </thead>
            <tbody>
              {records.map((r) => (
                <tr key={r.id} className="border-b border-slate-200 align-top" data-testid="import-record" data-outcome={r.outcome}>
                  <td className="py-2 pr-3 whitespace-nowrap" data-imported={r.importedAt}>{formatDate(r.importedAt.slice(0, 10))}, {r.importedAt.slice(11)}</td>
                  <td className="py-2 pr-3"><span data-testid="record-source" data-source={r.source}>{RECORD_SOURCE_LABELS[r.source] ?? r.source}</span></td>
                  <td className="py-2 pr-3 whitespace-nowrap" data-collection={r.collectionDate}>{formatDate(r.collectionDate)}</td>
                  <td className="wrap-anywhere py-2 pr-3 font-medium">{r.fileName}</td>
                  <td className="wrap-anywhere py-2 pr-3">{r.adminName}</td>
                  <td className="py-2 pr-3">
                    {r.outcome === "accepted" ? "Imported" : <span className="font-semibold text-red-800">Rejected: {r.rejectReason}</span>}
                    {r.rejectedRows.length > 0 && <ul className="mt-1 list-disc pl-5 text-slate-700">{r.rejectedRows.map((x) => <li key={x.position}>Row {x.position}: {x.reason}</li>)}</ul>}
                  </td>
                  <td className="py-2 pr-3">{r.rowsAdded}</td><td className="py-2 pr-3">{r.rowsUpdated}</td><td className="py-2">{r.rowsRejected}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

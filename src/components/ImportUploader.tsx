"use client";
import Link from "next/link";
import { useState } from "react";

type FileSummary = { importId: number; fileName: string; source: string; statedTotal?: number | null; outcome: "accepted" | "rejected"; reason: string | null; rowsRead: number; rowsAdded: number; rowsUpdated: number; rowsUnchanged: number; rowsRejected: number; rejectedRows: { position: number; reason: string }[] };

/** Files are sent in parts of at most this many bytes, so that one action can carry the whole country's pages. */
const PART_BYTES = 3_500_000;

function parts(files: File[]): File[][] {
  const out: File[][] = [];
  let part: File[] = [];
  let size = 0;
  for (const f of files) {
    if (part.length > 0 && size + f.size > PART_BYTES) { out.push(part); part = []; size = 0; }
    part.push(f); size += f.size;
  }
  if (part.length > 0) out.push(part);
  return out;
}

export function ImportUploader({ today }: { today: string }) {
  const [files, setFiles] = useState<File[]>([]);
  const [date, setDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [summaries, setSummaries] = useState<FileSummary[] | null>(null);
  const [seconds, setSeconds] = useState<number | null>(null);

  async function upload(e: React.FormEvent) {
    e.preventDefault();
    setError(null); setSummaries(null); setSeconds(null);
    if (files.length === 0) { setError("Choose at least one saved page file to upload."); return; }
    if (!date) { setError("Enter the date on which the pages were saved."); return; }
    setBusy(true);
    const started = performance.now();
    const uploadId = crypto.randomUUID();
    const done: FileSummary[] = [];
    try {
      for (const part of parts(files)) {
        setProgress(`Importing ${done.length + 1} to ${done.length + part.length} of ${files.length} files…`);
        const body = new FormData();
        body.set("collectionDate", date);
        body.set("uploadId", uploadId);
        for (const f of part) body.append("files", f, f.name);
        const res = await fetch("/api/admin/import", { method: "POST", body });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.files) {
          setError((json?.message ?? "The upload did not go through. Check your connection and upload the files again.") + (done.length > 0 ? ` ${done.length} of ${files.length} files were handled before this; they are listed below. Upload the others again.` : ""));
          break;
        }
        done.push(...json.files);
        setSummaries([...done]);
      }
    } catch {
      setError("The upload did not go through. Check your connection and upload the files again." + (done.length > 0 ? ` ${done.length} of ${files.length} files were handled before this.` : ""));
    } finally {
      setSummaries(done.length > 0 ? [...done] : null);
      setSeconds(Math.round((performance.now() - started) / 100) / 10);
      setBusy(false); setProgress(null);
    }
  }

  const total = (k: "rowsRead" | "rowsAdded" | "rowsUpdated" | "rowsUnchanged" | "rowsRejected") => (summaries ?? []).reduce((n, s) => n + s[k], 0);
  const rejectedFiles = (summaries ?? []).filter((s) => s.outcome === "rejected").length;

  return (
    <div className="mt-5 space-y-5">
      <form onSubmit={upload} className="card max-w-2xl space-y-4" noValidate>
        <div>
          <label className="label" htmlFor="files">Saved page files</label>
          <input className="field" id="files" name="files" type="file" multiple accept=".html,.htm,text/html" onChange={(e) => setFiles(Array.from(e.target.files ?? []))} aria-describedby="files-hint" />
          <p className="hint" id="files-hint" data-testid="chosen">{files.length === 0 ? "No file chosen yet." : `${files.length} ${files.length === 1 ? "file" : "files"} chosen.`}</p>
        </div>
        <div>
          <label className="label" htmlFor="collectionDate">Date on which the pages were saved</label>
          <input className="field max-w-xs" id="collectionDate" name="collectionDate" type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
          <p className="hint">Today is filled in for you. Change it if you saved the pages on an earlier day.</p>
        </div>
        {error && <p role="alert" className="error" data-testid="upload-error">{error}</p>}
        <button type="submit" className="btn" disabled={busy}>{busy ? "Importing…" : "Upload and import"}</button>
        {progress && <p role="status" className="hint">{progress}</p>}
      </form>

      {summaries && (
        <section className="card" aria-labelledby="summary-heading" data-testid="import-summary">
          <h2 id="summary-heading" className="text-lg font-bold">Import summary</h2>
          <p className="mt-1" data-testid="import-totals" data-seconds={seconds ?? ""}>
            {summaries.length} {summaries.length === 1 ? "file" : "files"} handled{seconds !== null ? ` in ${seconds} seconds` : ""}: {summaries.length - rejectedFiles} imported, {rejectedFiles} rejected. Rows read {total("rowsRead")}, added {total("rowsAdded")}, updated {total("rowsUpdated")}, unchanged {total("rowsUnchanged")}, rejected {total("rowsRejected")}.
          </p>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full min-w-[720px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-slate-300 text-slate-700">
                  <th scope="col" className="py-2 pr-3">File</th><th scope="col" className="py-2 pr-3">List</th><th scope="col" className="py-2 pr-3">Result</th><th scope="col" className="py-2 pr-3">Read</th><th scope="col" className="py-2 pr-3">Added</th><th scope="col" className="py-2 pr-3">Updated</th><th scope="col" className="py-2 pr-3">Unchanged</th><th scope="col" className="py-2">Rejected</th>
                </tr>
              </thead>
              <tbody>
                {summaries.map((s) => (
                  <tr key={s.importId} className="border-b border-slate-200 align-top" data-testid="file-summary" data-outcome={s.outcome} data-source={s.source}>
                    <td className="wrap-anywhere py-2 pr-3 font-medium">{s.fileName}</td>
                    <td className="py-2 pr-3" data-testid="file-source">{s.source === "foreign_jobs" ? "Foreign jobs" : s.source === "licence_list" ? "Licence list" : "Not recognised"}</td>
                    <td className="py-2 pr-3">
                      {s.outcome === "accepted" ? <><span className="font-semibold text-emerald-800">Imported</span><span className="block text-slate-700" data-testid="file-stated-total" data-total={s.statedTotal ?? ""}>{s.statedTotal ? `The page states ${s.statedTotal.toLocaleString("en")} ${s.source === "foreign_jobs" ? "job lines" : "licences"} in the Bureau's whole list.` : "The page does not state the total of the Bureau's list."}</span></> : <span className="font-semibold text-red-800">Rejected: {s.reason} You can correct the file and upload it again.</span>}
                      {s.rejectedRows.length > 0 && (
                        <ul className="mt-1 list-disc pl-5 text-slate-700">
                          {s.rejectedRows.map((r) => <li key={r.position}>Row {r.position}: {r.reason}</li>)}
                        </ul>
                      )}
                    </td>
                    <td className="py-2 pr-3">{s.rowsRead}</td><td className="py-2 pr-3">{s.rowsAdded}</td><td className="py-2 pr-3">{s.rowsUpdated}</td><td className="py-2 pr-3">{s.rowsUnchanged}</td><td className="py-2">{s.rowsRejected}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-sm">How much of each list is now stored is shown on the import records page.</p>
          <p className="mt-1 text-sm"><Link className="font-semibold text-brand underline" href="/admin/imports">Open the import records</Link></p>
        </section>
      )}
    </div>
  );
}

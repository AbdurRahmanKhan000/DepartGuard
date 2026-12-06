import type { Metadata } from "next";
import { getDb } from "@/data/db";
import { readerFromEnv } from "@/reader/config";
import { listReaderLog, uploadSettings } from "@/services/uploadService";
import { gate } from "@/web/adminGate";

export const metadata: Metadata = { title: "Picture reading" };
export const dynamic = "force-dynamic";

const OUTCOMES: Record<string, string> = {
  filled: "Read", nothing_read: "Nothing could be read", not_configured: "Not set up", timeout: "Stopped at the time limit", service_error: "The service refused or failed", bad_answer: "Answer not in the fixed form",
  refused_limit: "Refused: picture limit reached", refused_full: "Refused: picture store full",
};

/** FR-35: for the admin. Says whether pictures can be read and what the reading service answered lately. Never shows the key, a picture or a person. */
export default async function ReaderPage() {
  const g = await gate("reader.log.read");
  if ("refused" in g) return g.refused;
  const db = await getDb();
  const config = readerFromEnv();
  const [log, limits] = await Promise.all([listReaderLog(db, g.account.role, 30), uploadSettings(db)]);
  return (
    <div>
      <h1 className="text-2xl font-bold">Picture reading</h1>
      <p className="mt-2 max-w-3xl text-slate-700">A worker can upload a picture of an offer. The picture is sent to an outside AI service, which copies what is written in it into the offer form. The worker then checks and confirms every box. The service never decides the result of a check.</p>
      <div className="card mt-4" data-testid="reader-state" data-ready={config.reader ? "yes" : "no"}>
        <h2 className="text-lg font-bold">State</h2>
        <dl className="mt-2 grid gap-x-4 gap-y-1 sm:grid-cols-[auto_1fr]">
          <dt className="font-semibold">Service (AI_PROVIDER)</dt><dd className="wrap-anywhere" data-testid="reader-provider">{config.provider}</dd>
          <dt className="font-semibold">Model (AI_MODEL)</dt><dd className="wrap-anywhere">{config.model || "none"}</dd>
          <dt className="font-semibold">Key (AI_API_KEY)</dt><dd data-testid="reader-key">{config.provider === "stub" ? "not needed for the stand-in used in tests" : config.keySet ? "set (the key itself is never shown)" : "not set"}</dd>
          <dt className="font-semibold">Time limit for one read</dt><dd>{(limits["reader.time_limit_ms"] / 1000).toLocaleString("en")} seconds</dd>
          <dt className="font-semibold">Pictures can be read</dt><dd className="font-semibold" data-testid="reader-ready">{config.reader ? "Yes" : "No"}</dd>
        </dl>
        {config.problem && <p role="status" className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2" data-testid="reader-problem">{config.problem} Until this is put right, workers are told that reading is not available and they fill in the form themselves.</p>}
        <p className="hint mt-3">These three values are set in the settings of the hosting service, not on this screen. After a change, deploy the site again.</p>
      </div>
      <h2 className="mt-6 text-lg font-bold">Latest reads and refusals</h2>
      <p className="hint mt-1 max-w-3xl">For a picture that was read, the record says how many of the 12 values the service returned. The worker is told something else: how many boxes of the form were filled in. The two numbers can differ, because a box the worker had filled in already is not overwritten. An upload refused because the person already had the most unsaved pictures allowed ({limits["upload.max_per_owner"]}), or because the space for unsaved pictures was full, is listed too; such a picture was not kept and not sent to the service.</p>
      {log.length === 0 ? (
        <p className="card mt-2">No picture has been sent to be read yet, and no upload has been refused at a limit.</p>
      ) : (
        <div className="card mt-2 overflow-x-auto">
          <table className="w-full min-w-[720px] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-slate-300 text-slate-700">
                <th scope="col" className="py-2 pr-3">Time (UTC)</th><th scope="col" className="py-2 pr-3">Service</th><th scope="col" className="py-2 pr-3">Outcome</th><th scope="col" className="py-2 pr-3">What happened</th><th scope="col" className="py-2">Seconds</th>
              </tr>
            </thead>
            <tbody>
              {log.map((r, i) => (
                <tr key={i} className="border-b border-slate-200 align-top" data-testid="reader-log-row" data-outcome={r.outcome}>
                  <td className="whitespace-nowrap py-2 pr-3">{r.happenedAt.slice(0, 10)} {r.happenedAt.slice(11, 19)}</td>
                  <td className="wrap-anywhere py-2 pr-3">{r.provider}{r.model ? `, ${r.model}` : ""}</td>
                  <td className="py-2 pr-3 font-semibold">{OUTCOMES[r.outcome] ?? r.outcome}</td>
                  <td className="wrap-anywhere py-2 pr-3">{r.message}</td>
                  <td className="py-2">{(r.tookMs / 1000).toFixed(1)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="hint mt-3">This record holds no picture and nothing about the person who uploaded it. Only the newest 200 rows are kept.</p>
    </div>
  );
}

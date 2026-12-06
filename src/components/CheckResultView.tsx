import { formatDate } from "@/domain/dates";
import { formatLicenceNumber } from "@/domain/licenceNumber";
import { PAYMENT_ROUTES, type ProtectorOffice } from "@/domain/types";
import type { CheckResult, Finding, VerdictLevel } from "@/engine";
import { holdsText } from "@/engine/coverage";

const KIND: Record<Finding["kind"], { label: string; box: string; badge: string }> = {
  attention: { label: "Look at this", box: "border-amber-300 bg-amber-50", badge: "bg-amber-200 text-amber-950" },
  matches: { label: "Matches", box: "border-emerald-300 bg-emerald-50", badge: "bg-emerald-200 text-emerald-950" },
  information: { label: "Found", box: "border-sky-300 bg-sky-50", badge: "bg-sky-200 text-sky-950" },
  not_checked: { label: "Not checked", box: "border-slate-300 bg-slate-50", badge: "bg-slate-200 text-slate-900" },
};

const VERDICT: Record<VerdictLevel, { box: string; mark: string; sign: string }> = {
  danger: { box: "border-red-400 bg-red-50 text-red-950", mark: "bg-red-700 text-white", sign: "!" },
  caution: { box: "border-amber-400 bg-amber-50 text-amber-950", mark: "bg-amber-500 text-amber-950", sign: "?" },
  no_red_flags: { box: "border-slate-400 bg-slate-50 text-slate-900", mark: "bg-slate-600 text-white", sign: "i" },
};

function Office({ office }: { office: ProtectorOffice }) {
  return (
    <div className="text-sm" data-testid="office">
      <p className="font-semibold">{office.name}</p>
      {office.address && <p className="wrap-anywhere">{office.address}</p>}
      {office.phone && <p className="wrap-anywhere">Telephone: {office.phone}</p>}
      {office.email && <p className="wrap-anywhere">E-mail: {office.email}</p>}
      {office.note && <p className="wrap-anywhere text-slate-700">{office.note}</p>}
    </div>
  );
}

/**
 * NFR-15: words quoted from the offer can be in Urdu script, inside an English sentence. Each quoted part is
 * set apart so that it reads right-to-left by itself and does not disturb the order of the words around it.
 */
function Quoted({ text }: { text: string }) {
  const parts = text.split(/("[^"]*")/);
  return <>{parts.map((p, i) => (i % 2 === 1 ? <bdi key={i}>{p}</bdi> : p))}</>;
}

const notGiven = (v: string | number | null | undefined) => (v === null || v === undefined || v === "" ? "not given" : String(v));

export function CheckResultView({ result, tookMs, saved = false }: { result: CheckResult; tookMs: number | null; /** shown from a saved case (FR-45) */ saved?: boolean }) {
  const o = result.offer;
  const route = PAYMENT_ROUTES.find((r) => r.value === o.paymentRoute)?.label;
  const offerRows: [string, string][] = [
    ["Agent or agency name", notGiven(o.agentName)], ["Licence number", notGiven(o.licenceNumber)], ["Agent's phone number", notGiven(o.phone)],
    ["City of the agent's office", notGiven(o.officeCity)], ["Country of the job", notGiven(o.destinationCountry)], ["Job title", notGiven(o.jobTitle)],
    ["Promised salary", o.promisedSalary === null ? "not given" : o.promisedSalary.toLocaleString("en")], ["Amount asked", o.amountAsked === null ? "not given" : o.amountAsked.toLocaleString("en")],
    ["How you are asked to pay", notGiven(route)], ["Permission number", notGiven(o.permissionNumber)],
    ["Kind of offer", o.offerType === "direct" ? "direct from the employer" : "through an agent"], ["Your district", notGiven(o.district)], ["Words of the offer", notGiven(o.offerText)],
  ];

  const v = result.verdict;
  const rupees = (n: number) => `Rs ${n.toLocaleString("en")}`;

  return (
    <section aria-labelledby="result-heading" className="space-y-4" data-testid="result" data-took-ms={tookMs ?? ""}>
      {!result.ran || !v ? (
        <div className="card">
          <h2 id="result-heading" className="text-xl font-bold">The check could not be made</h2>
          <p role="alert" className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2" data-testid="not-run">{result.notRunReason}</p>
        </div>
      ) : (
        <div className={`rounded-xl border-2 px-4 py-4 ${VERDICT[v.level].box}`} data-testid="verdict" data-level={v.level} data-points={v.points} data-decided-by={v.decidedBy} data-notice={result.notice?.code ?? ""}>
          <p className="text-sm font-semibold uppercase tracking-wide">Result of the checks</p>
          <h2 id="result-heading" className="mt-1 flex flex-wrap items-center gap-3 text-2xl font-extrabold">
            <span aria-hidden="true" className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-lg ${VERDICT[v.level].mark}`}>{VERDICT[v.level].sign}</span>
            <span data-testid="verdict-label">{v.label}</span>
          </h2>
          {result.notice && (
            <div role="alert" className="mt-3 rounded-lg border-2 border-amber-500 bg-amber-100 px-3 py-2 text-amber-950" data-testid={result.notice.code.startsWith("coverage.") ? "coverage-notice" : "direct-notice"} data-code={result.notice.code}>
              <p className="font-bold" data-testid={result.notice.code.startsWith("coverage.") ? "coverage-notice-title" : "direct-notice-title"}>{result.notice.title}</p>
              <p className="wrap-anywhere mt-1">{result.notice.detail}</p>
            </div>
          )}
          <p className="mt-2" data-testid="summary">{v.summary}</p>
        </div>
      )}

      {v && result.flags.length > 0 && (
        <div className="card" data-testid="reasons">
          <h3 className="text-lg font-bold">Why: {result.flags.length === 1 ? "the reason" : `the ${result.flags.length} reasons`}</h3>
          <ol className="mt-2 space-y-3">
            {result.flags.map((f, i) => (
              <li key={`${f.code}-${i}`} className="rounded-lg border border-slate-200 px-3 py-2" data-testid="reason" data-code={f.code} data-hard={f.hardRule ? "yes" : "no"} data-points={f.points}>
                <p className="font-bold">{i + 1}. <Quoted text={f.title} /></p>
                <p className="wrap-anywhere mt-1 text-[0.9375rem]"><Quoted text={f.detail} /></p>
                <p className="wrap-anywhere mt-1 text-sm text-slate-700"><span className="font-semibold">Based on:</span> <span data-testid="reason-basis">{f.basis}</span>.</p>
                <p className="mt-1 text-sm text-slate-700">{f.hardRule ? "This alone gives the result Danger." : `Weight: ${f.points} of the ${v.dangerPoints} points that give the result Danger.`}</p>
              </li>
            ))}
          </ol>
        </div>
      )}

      {v && result.notMade.length > 0 && (
        <div className="card" data-testid="not-made">
          <h3 className="text-lg font-bold">Checks that were not made</h3>
          <p className="hint">These checks need a detail that was not given. They are not counted for or against the offer.</p>
          <ul className="mt-2 space-y-2">
            {result.notMade.map((n, i) => (
              <li key={`${n.code}-${i}`} className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2" data-testid="not-made-item" data-code={n.code}>
                <p className="font-semibold">{n.title}</p>
                <p className="wrap-anywhere text-sm text-slate-700">{n.detail}</p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {v && result.legalFees && (
        <div className="card" data-testid="legal-fees">
          <h3 className="text-lg font-bold">The legal fees for {result.legalFees.kind === "direct" ? "a direct offer" : "an offer through an agent"}</h3>
          <table className="mt-2 w-full text-sm">
            <tbody>
              {result.legalFees.items.map((f) => (
                <tr key={f.code} className="border-b border-slate-200" data-testid="fee-item">
                  <th scope="row" className="py-1 pr-3 text-left font-normal">{f.label}</th>
                  <td className="py-1 text-right tabular-nums">{rupees(f.amount)}</td>
                </tr>
              ))}
              <tr>
                <th scope="row" className="py-1 pr-3 text-left font-bold">Total</th>
                <td className="py-1 text-right font-bold tabular-nums" data-testid="fee-total">{rupees(result.legalFees.total)}</td>
              </tr>
            </tbody>
          </table>
          <p className="hint mt-2">Last confirmed on <span data-testid="fee-confirmed" data-date={result.legalFees.lastConfirmed}>{formatDate(result.legalFees.lastConfirmed)}</span>. The air ticket, the medical test and the visa may be charged at their actual cost, each with a receipt. Nothing else may be charged.</p>
        </div>
      )}

      {v && (result.guidance.questions.length > 0 || result.guidance.documents.length > 0) && (
        <div className="card" data-testid="guidance">
          <h3 className="text-lg font-bold">Before you pay anything</h3>
          {result.guidance.questions.length > 0 && (
            <>
              <p className="mt-2 font-semibold">Ask these questions</p>
              <ul className="mt-1 list-disc space-y-1 pl-5">{result.guidance.questions.map((q) => <li key={q} data-testid="question">{q}</li>)}</ul>
            </>
          )}
          {result.guidance.documents.length > 0 && (
            <>
              <p className="mt-3 font-semibold">Demand these documents</p>
              <ul className="mt-1 list-disc space-y-1 pl-5">{result.guidance.documents.map((d) => <li key={d} data-testid="document">{d}</li>)}</ul>
            </>
          )}
        </div>
      )}

      {v && result.offices.all.length > 0 && (
        <div className="card" data-testid="offices">
          <h3 className="text-lg font-bold">Protector of Emigrants office</h3>
          {result.offices.forDistrict ? (
            <div data-testid="office-for-district">
              <p className="hint">The office for {result.offices.district}, where an offer can be checked in person.</p>
              <Office office={result.offices.forDistrict} />
            </div>
          ) : (
            <div data-testid="office-list">
              <p className="hint">{result.offices.district ? `The office for ${result.offices.district} is not recorded in this system yet.` : "You did not give your district."} These are all the offices; an offer can be checked in person at any of them.</p>
              <ul className="mt-2 divide-y divide-slate-200">{result.offices.all.map((o) => <li key={o.name} className="py-2"><Office office={o} /></li>)}</ul>
            </div>
          )}
        </div>
      )}

      <div className="card">
        <h3 className="text-lg font-bold">The official records used</h3>
        {result.ran && result.sources.length === 0 && <p className="hint" data-testid="no-sources">No official list was used for this check.</p>}
        <div className="mt-2 space-y-2" data-testid="data-dates">
          {result.sources.map((s) => (
            <div key={s.source} className="rounded-lg border border-slate-200 px-3 py-2 text-sm" data-source={s.source}>
              <p><span className="font-semibold">{s.label}:</span> collected on <span data-testid="collection-date" data-date={s.collectionDate}>{formatDate(s.collectionDate)}</span>.</p>
              {s.coverage && !s.coverage.complete && (s.source === "licence_list" || s.source === "foreign_jobs") && (
                <p className="wrap-anywhere mt-1" data-testid="coverage" data-stored={s.coverage.stored} data-total={s.coverage.statedTotal ?? ""}>{holdsText(s.source, s.coverage)}. Something that is not found here may still be on the Bureau&apos;s own list.</p>
              )}
              {s.message && <p role="alert" data-testid={s.warning === "very_old" ? "strong-warning" : "warning"} className={`mt-1 rounded px-2 py-1 font-semibold ${s.warning === "very_old" ? "bg-red-100 text-red-900" : "bg-amber-100 text-amber-950"}`}>{s.message}</p>}
            </div>
          ))}
        </div>
        <p className="mt-3 text-sm text-slate-700" data-testid="statement">{result.statement}</p>
      </div>

      {result.findings.length > 0 && <h3 className="px-1 text-lg font-bold">Every check, one by one</h3>}

      {result.findings.length > 0 && (
        <ol className="space-y-3" aria-label="Findings">
          {result.findings.map((f, i) => (
            <li key={`${f.code}-${i}`} className={`rounded-xl border px-4 py-3 ${KIND[f.kind].box}`} data-testid="finding" data-code={f.code} data-kind={f.kind}>
              <p className="flex flex-wrap items-center gap-2">
                <span className={`rounded px-2 py-0.5 text-xs font-bold uppercase tracking-wide ${KIND[f.kind].badge}`}>{KIND[f.kind].label}</span>
                <span className="font-bold"><Quoted text={f.title} /></span>
              </p>
              <p className="wrap-anywhere mt-1 text-[0.9375rem]"><Quoted text={f.detail} /></p>
              {f.basis && <p className="wrap-anywhere mt-1 text-sm text-slate-700">Based on: {f.basis}.</p>}
              {f.facts && f.facts.length > 0 && (
                <dl className="mt-2 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
                  {f.facts.map((fact) => (
                    <div key={fact.label} className="contents">
                      <dt className="font-semibold">{fact.label}</dt>
                      <dd className="wrap-anywhere">
                        {fact.entered !== undefined && <span>You entered: {fact.entered}. </span>}
                        {fact.official !== undefined && <span>Official record: {fact.official}.</span>}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </li>
          ))}
        </ol>
      )}

      {result.closest.length > 0 && (
        <div className="card" data-testid="closest">
          <h3 className="text-lg font-bold">Closest licensed names on the Bureau&apos;s list</h3>
          <p className="hint">Listed by how close the title or proprietor name is to the name you entered, then by city.</p>
          <ol className="mt-2 divide-y divide-slate-200">
            {result.closest.map((c) => (
              <li key={c.licence.id} className="py-2" data-testid="closest-item">
                <p className="wrap-anywhere font-semibold">{c.licence.title ?? "title not given"} <span className="font-normal text-slate-600">({formatLicenceNumber(c.licence.licenceNumber, c.licence.zoneCode)})</span></p>
                <p className="wrap-anywhere text-sm text-slate-700">
                  Proprietor: {c.licence.proprietor ?? "not given"}. Head office city: {c.licence.headOfficeCity ?? "not given"}. Status on the list: {c.licence.status}. Expiry date: {formatDate(c.licence.expiryDate)}.
                  {c.cityMatches === true && " The city you entered matches."}{c.cityMatches === false && " The city you entered does not match."}
                </p>
              </li>
            ))}
          </ol>
        </div>
      )}

      <div className="card" data-testid="offer-echo">
        <h3 className="text-lg font-bold">The offer as you entered it</h3>
        <dl className="mt-2 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
          {offerRows.map(([label, value]) => (
            <div key={label} className="contents">
              <dt className="font-semibold">{label}</dt>
              <dd className="wrap-anywhere whitespace-pre-wrap" data-field={label} dir="auto">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="hint mt-2" data-testid="saved-note">{saved ? "These are the details as they were entered when the case was saved." : "Nothing you entered here has been saved, unless you save it as a case."}</p>
      </div>
    </section>
  );
}

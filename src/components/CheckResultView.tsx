import { formatDate } from "@/domain/dates";
import { formatLicenceNumber } from "@/domain/licenceNumber";
import { PAYMENT_ROUTES } from "@/domain/types";
import type { CheckResult, Finding } from "@/engine";

const KIND: Record<Finding["kind"], { label: string; box: string; badge: string }> = {
  attention: { label: "Look at this", box: "border-amber-300 bg-amber-50", badge: "bg-amber-200 text-amber-950" },
  matches: { label: "Matches", box: "border-emerald-300 bg-emerald-50", badge: "bg-emerald-200 text-emerald-950" },
  information: { label: "Found", box: "border-sky-300 bg-sky-50", badge: "bg-sky-200 text-sky-950" },
  not_checked: { label: "Not checked", box: "border-slate-300 bg-slate-50", badge: "bg-slate-200 text-slate-900" },
};

const notGiven = (v: string | number | null | undefined) => (v === null || v === undefined || v === "" ? "not given" : String(v));

export function CheckResultView({ result, tookMs }: { result: CheckResult; tookMs: number | null }) {
  const o = result.offer;
  const route = PAYMENT_ROUTES.find((r) => r.value === o.paymentRoute)?.label;
  const attention = result.findings.filter((f) => f.kind === "attention").length;
  const offerRows: [string, string][] = [
    ["Agent or agency name", notGiven(o.agentName)], ["Licence number", notGiven(o.licenceNumber)], ["Agent's phone number", notGiven(o.phone)],
    ["City of the agent's office", notGiven(o.officeCity)], ["Country of the job", notGiven(o.destinationCountry)], ["Job title", notGiven(o.jobTitle)],
    ["Promised salary", o.promisedSalary === null ? "not given" : o.promisedSalary.toLocaleString("en")], ["Amount asked", o.amountAsked === null ? "not given" : o.amountAsked.toLocaleString("en")],
    ["How you are asked to pay", notGiven(route)], ["Permission number", notGiven(o.permissionNumber)],
    ["Kind of offer", o.offerType === "direct" ? "direct from the employer" : "through an agent"], ["Your district", notGiven(o.district)], ["Words of the offer", notGiven(o.offerText)],
  ];

  return (
    <section aria-labelledby="result-heading" className="space-y-4" data-testid="result" data-took-ms={tookMs ?? ""}>
      <div className="card">
        <h2 id="result-heading" className="text-xl font-bold">What was found</h2>
        {!result.ran ? (
          <p role="alert" className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2" data-testid="not-run">{result.notRunReason}</p>
        ) : (
          <p className="mt-1 text-slate-700" data-testid="summary">
            {attention === 0 ? "Nothing in these checks needs a second look." : `${attention} ${attention === 1 ? "finding needs" : "findings need"} a second look.`} These are findings only. This version does not give an overall verdict on the offer.
          </p>
        )}
        <div className="mt-3 space-y-2" data-testid="data-dates">
          {result.sources.map((s) => (
            <div key={s.source} className="rounded-lg border border-slate-200 px-3 py-2 text-sm">
              <p><span className="font-semibold">{s.label}:</span> collected on <span data-testid="collection-date" data-date={s.collectionDate}>{formatDate(s.collectionDate)}</span>.</p>
              {s.message && <p role="alert" data-testid={s.warning === "very_old" ? "strong-warning" : "warning"} className={`mt-1 rounded px-2 py-1 font-semibold ${s.warning === "very_old" ? "bg-red-100 text-red-900" : "bg-amber-100 text-amber-950"}`}>{s.message}</p>}
            </div>
          ))}
        </div>
        <p className="mt-3 text-sm text-slate-700" data-testid="statement">{result.statement}</p>
      </div>

      {result.findings.length > 0 && (
        <ol className="space-y-3" aria-label="Findings">
          {result.findings.map((f, i) => (
            <li key={`${f.code}-${i}`} className={`rounded-xl border px-4 py-3 ${KIND[f.kind].box}`} data-testid="finding" data-code={f.code} data-kind={f.kind}>
              <p className="flex flex-wrap items-center gap-2">
                <span className={`rounded px-2 py-0.5 text-xs font-bold uppercase tracking-wide ${KIND[f.kind].badge}`}>{KIND[f.kind].label}</span>
                <span className="font-bold">{f.title}</span>
              </p>
              <p className="wrap-anywhere mt-1 text-[0.9375rem]">{f.detail}</p>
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
              <dd className="wrap-anywhere whitespace-pre-wrap" data-field={label}>{value}</dd>
            </div>
          ))}
        </dl>
        <p className="hint mt-2">Nothing you entered here has been saved.</p>
      </div>
    </section>
  );
}

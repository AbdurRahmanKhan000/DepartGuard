"use client";
import { useActionState, useEffect, useRef } from "react";
import { PAYMENT_ROUTES } from "@/domain/types";
import { checkOfferAction, type CheckState } from "@/web/actions";
import { CheckResultView } from "./CheckResultView";

type Props = { districts: { name: string; province: string }[]; defaultDistrict: string };

const EMPTY: CheckState = { values: {}, errors: {}, result: null, tookMs: null };

export function OfferChecker({ districts, defaultDistrict }: Props) {
  const [state, action, pending] = useActionState(checkOfferAction, EMPTY);
  const resultRef = useRef<HTMLDivElement>(null);
  const errorRef = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (state.result) resultRef.current?.focus();
    else if (state.errors.form) errorRef.current?.focus();
  }, [state]);
  const v = state.values;
  const provinces = [...new Set(districts.map((d) => d.province))];

  return (
    <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <form action={action} className="card space-y-5 self-start" aria-label="Offer details" noValidate>
        <fieldset className="space-y-4">
          <legend className="text-lg font-bold">The agent</legend>
          <p className="hint" id="need-one">Give the agent&apos;s name or the licence number. One of the two is needed; give both if you have them. For an offer direct from the employer, with no agent, leave this part empty and choose &quot;Direct from the employer&quot; below.</p>
          {state.errors.form && <p ref={errorRef} tabIndex={-1} role="alert" className="error" data-testid="form-error">{state.errors.form}</p>}
          <div>
            <label className="label" htmlFor="agentName">Agent or agency name</label>
            <input className="field" id="agentName" name="agentName" defaultValue={v.agentName ?? ""} maxLength={200} autoComplete="off" aria-describedby="need-one" />
          </div>
          <div>
            <label className="label" htmlFor="licenceNumber">Licence number</label>
            <input className="field" id="licenceNumber" name="licenceNumber" defaultValue={v.licenceNumber ?? ""} maxLength={40} autoComplete="off" aria-describedby="licence-hint" />
            <p className="hint" id="licence-hint">A number and the letters of the Protector zone, for example 3555/RWP. Ask the agent for it.</p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="phone">Agent&apos;s phone number</label>
              <input className="field" id="phone" name="phone" defaultValue={v.phone ?? ""} maxLength={40} inputMode="tel" autoComplete="off" />
            </div>
            <div>
              <label className="label" htmlFor="officeCity">City of the agent&apos;s office</label>
              <input className="field" id="officeCity" name="officeCity" defaultValue={v.officeCity ?? ""} maxLength={80} autoComplete="off" />
            </div>
          </div>
        </fieldset>

        <fieldset className="space-y-4 border-t border-slate-200 pt-4">
          <legend className="text-lg font-bold">The job and the money</legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="destinationCountry">Country of the job</label>
              <input className="field" id="destinationCountry" name="destinationCountry" defaultValue={v.destinationCountry ?? ""} maxLength={80} autoComplete="off" />
            </div>
            <div>
              <label className="label" htmlFor="jobTitle">Job title</label>
              <input className="field" id="jobTitle" name="jobTitle" defaultValue={v.jobTitle ?? ""} maxLength={120} autoComplete="off" />
            </div>
            <div>
              <label className="label" htmlFor="promisedSalary">Promised salary (a month, in the money of the job)</label>
              <input className="field" id="promisedSalary" name="promisedSalary" defaultValue={v.promisedSalary ?? ""} maxLength={30} inputMode="decimal" autoComplete="off" aria-invalid={!!state.errors.promisedSalary} aria-describedby={state.errors.promisedSalary ? "salary-error" : undefined} />
              {state.errors.promisedSalary && <p className="error" id="salary-error" role="alert">{state.errors.promisedSalary}</p>}
            </div>
            <div>
              <label className="label" htmlFor="amountAsked">Amount you are asked to pay (rupees)</label>
              <input className="field" id="amountAsked" name="amountAsked" defaultValue={v.amountAsked ?? ""} maxLength={30} inputMode="decimal" autoComplete="off" aria-invalid={!!state.errors.amountAsked} aria-describedby={state.errors.amountAsked ? "amount-error" : undefined} />
              {state.errors.amountAsked && <p className="error" id="amount-error" role="alert">{state.errors.amountAsked}</p>}
            </div>
          </div>
          <div>
            <label className="label" htmlFor="paymentRoute">How you are asked to pay</label>
            {/* The key makes the box start again from the value that was sent: after a form is sent, the browser puts a choice box back to the choice it had when it was first shown. */}
            <select key={`route-${v.paymentRoute ?? ""}`} className="field" id="paymentRoute" name="paymentRoute" defaultValue={v.paymentRoute ?? ""}>
              <option value="">Not given</option>
              {PAYMENT_ROUTES.map((r) => <option key={r.value} value={r.value}>{r.label}</option>)}
            </select>
          </div>
        </fieldset>

        <fieldset className="space-y-4 border-t border-slate-200 pt-4">
          <legend className="text-lg font-bold">More about the offer</legend>
          <p className="hint">The permission number is the number the Bureau gives when it approves the jobs an agent is hiring for. Ask the agent for it before you pay anything.</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="permissionNumber">Permission number, if the agent gave one</label>
              <input className="field" id="permissionNumber" name="permissionNumber" defaultValue={v.permissionNumber ?? ""} maxLength={30} inputMode="numeric" autoComplete="off" />
            </div>
            <div>
              <label className="label" htmlFor="district">Your district</label>
              <select key={`district-${v.district ?? defaultDistrict}`} className="field" id="district" name="district" defaultValue={v.district ?? defaultDistrict}>
                <option value="">Not given</option>
                {provinces.map((p) => (
                  <optgroup key={p} label={p}>
                    {districts.filter((d) => d.province === p).map((d) => <option key={`${p}-${d.name}`} value={d.name}>{d.name}</option>)}
                  </optgroup>
                ))}
              </select>
            </div>
          </div>
          <fieldset>
            <legend className="label">Kind of offer</legend>
            <div className="flex flex-wrap gap-x-6 gap-y-2">
              <label className="flex items-center gap-2"><input key={`agent-${v.offerType ?? ""}`} type="radio" name="offerType" value="agent" defaultChecked={v.offerType !== "direct"} className="h-5 w-5" /> Through an agent</label>
              <label className="flex items-center gap-2"><input key={`direct-${v.offerType ?? ""}`} type="radio" name="offerType" value="direct" defaultChecked={v.offerType === "direct"} className="h-5 w-5" /> Direct from the employer</label>
            </div>
          </fieldset>
          <div>
            <label className="label" htmlFor="offerText">Words of the offer or message</label>
            <textarea className="field" id="offerText" name="offerText" rows={4} maxLength={5000} defaultValue={v.offerText ?? ""} aria-describedby="text-hint" />
            <p className="hint" id="text-hint">Paste the message or advertisement here. Leave out personal details such as your CNIC or passport number.</p>
          </div>
        </fieldset>

        <button type="submit" className="btn w-full sm:w-auto" disabled={pending}>{pending ? "Checking…" : "Check this offer"}</button>
      </form>

      <div ref={resultRef} tabIndex={-1} aria-live="polite" className="min-w-0 outline-none">
        {state.result ? (
          <CheckResultView result={state.result} tookMs={state.tookMs} />
        ) : (
          <div className="card text-slate-700">
            <h2 className="text-lg font-bold text-ink">What you will get</h2>
            <ul className="mt-2 list-disc space-y-1 pl-5">
              <li>Whether a licence with that number is on the Bureau&apos;s list, with its status and expiry date.</li>
              <li>Whether the name, phone number and office city you were given agree with the official record.</li>
              <li>The closest licensed names when there is no licence number, and a flag when a name looks like a copy of a licensed one.</li>
              <li>Whether the permission number is on the Bureau&apos;s list of approved foreign jobs, who holds it, and whether the country, job and salary you were promised agree with it.</li>
              <li>The legal fees, how much more than them you are being asked for, and whether the way of paying is a risky one.</li>
              <li>One result, Danger, Caution or No red flags found, with every reason, the checks that could not be made, questions to ask and documents to demand.</li>
              <li>The dates on which the Bureau&apos;s lists were collected.</li>
            </ul>
            <p className="mt-3">The result says only what these checks found in the stored official records. It is not a promise about the offer.</p>
          </div>
        )}
      </div>
    </div>
  );
}

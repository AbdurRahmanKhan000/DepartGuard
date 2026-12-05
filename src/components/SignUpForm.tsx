"use client";
import { useActionState } from "react";
import { signUpAction, type SignUpState } from "@/web/actions";

const EMPTY: SignUpState = { values: { signInName: "", districtId: "" }, errors: {} };

export function SignUpForm({ districts }: { districts: { id: number; name: string; province: string }[] }) {
  const [state, action, pending] = useActionState(signUpAction, EMPTY);
  const provinces = [...new Set(districts.map((d) => d.province))];
  return (
    <form action={action} className="card mt-4 max-w-md space-y-4" noValidate>
      <div>
        <label className="label" htmlFor="signInName">Email address or phone number</label>
        <input className="field" id="signInName" name="signInName" defaultValue={state.values.signInName} autoComplete="username" maxLength={120} aria-invalid={!!state.errors.signInName} aria-describedby="name-hint name-error" />
        <p className="hint" id="name-hint">You will sign in with this. Example: name@example.com or 0300 1234567.</p>
        {state.errors.signInName && <p className="error" id="name-error" role="alert">{state.errors.signInName}</p>}
      </div>
      <div>
        <label className="label" htmlFor="password">Password</label>
        <input className="field" id="password" name="password" type="password" autoComplete="new-password" maxLength={128} aria-invalid={!!state.errors.password} aria-describedby="password-hint password-error" />
        <p className="hint" id="password-hint">At least 8 characters.</p>
        {state.errors.password && <p className="error" id="password-error" role="alert">{state.errors.password}</p>}
      </div>
      <div>
        <label className="label" htmlFor="districtId">Your district</label>
        <select className="field" id="districtId" name="districtId" defaultValue={state.values.districtId} aria-invalid={!!state.errors.district} aria-describedby="district-error">
          <option value="">Choose your district</option>
          {provinces.map((p) => (
            <optgroup key={p} label={p}>
              {districts.filter((d) => d.province === p).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </optgroup>
          ))}
        </select>
        {state.errors.district && <p className="error" id="district-error" role="alert">{state.errors.district}</p>}
      </div>
      <button type="submit" className="btn w-full" disabled={pending}>{pending ? "Creating…" : "Create account"}</button>
    </form>
  );
}

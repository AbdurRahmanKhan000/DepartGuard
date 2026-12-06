"use client";
import { useActionState, useState } from "react";
import { signUpAction, type SignUpState } from "@/web/actions";

const EMPTY: SignUpState = { values: { signInName: "", districtId: "" }, errors: {}, round: 0 };
type Field = "signInName" | "password" | "district";

export function SignUpForm({ districts }: { districts: { id: number; name: string; province: string }[] }) {
  const [state, action, pending] = useActionState(signUpAction, EMPTY);
  const round = state.round ?? 0;
  // The fields changed since the last answer: the message under a changed field is taken away, because it
  // was about the old value. The next press of the button checks the new value.
  const [changed, setChanged] = useState<{ round: number; fields: Field[] }>({ round: 0, fields: [] });
  const touch = (f: Field) => setChanged((c) => (c.round === round ? (c.fields.includes(f) ? c : { round, fields: [...c.fields, f] }) : { round, fields: [f] }));
  const error = (f: Field) => (changed.round === round && changed.fields.includes(f) ? undefined : state.errors[f]);
  const provinces = [...new Set(districts.map((d) => d.province))];
  return (
    <form action={action} className="card mt-4 max-w-md space-y-4" noValidate data-round={round}>
      <div>
        <label className="label" htmlFor="signInName">Email address or phone number</label>
        <input key={`name-${round}`} className="field" id="signInName" name="signInName" defaultValue={state.values.signInName} onChange={() => touch("signInName")} autoComplete="username" maxLength={120} aria-invalid={!!error("signInName")} aria-describedby="name-hint name-error" />
        <p className="hint" id="name-hint">You will sign in with this. Example: name@example.com or 0300 1234567.</p>
        {error("signInName") && <p className="error" id="name-error" role="alert">{error("signInName")}</p>}
      </div>
      <div>
        <label className="label" htmlFor="password">Password</label>
        {/* The password is never sent back to the page: after a message it is typed again. */}
        <input key={`password-${round}`} className="field" id="password" name="password" type="password" onChange={() => touch("password")} autoComplete="new-password" maxLength={128} aria-invalid={!!error("password")} aria-describedby="password-hint password-error" />
        <p className="hint" id="password-hint">At least 8 characters.{round > 0 && " For your safety the password is not kept: type it again."}</p>
        {error("password") && <p className="error" id="password-error" role="alert">{error("password")}</p>}
      </div>
      <div>
        <label className="label" htmlFor="districtId">Your district</label>
        {/* The key makes the list show the chosen district again after an answer (the house fix of defect D-06). */}
        <select key={`district-${round}`} className="field" id="districtId" name="districtId" defaultValue={state.values.districtId} onChange={() => touch("district")} aria-invalid={!!error("district")} aria-describedby="district-error">
          <option value="">Choose your district</option>
          {provinces.map((p) => (
            <optgroup key={p} label={p}>
              {districts.filter((d) => d.province === p).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
            </optgroup>
          ))}
        </select>
        {error("district") && <p className="error" id="district-error" role="alert">{error("district")}</p>}
      </div>
      <button type="submit" className="btn w-full" disabled={pending}>{pending ? "Creating…" : "Create account"}</button>
    </form>
  );
}

"use client";
import { useActionState } from "react";
import { signInAction, type SignInState } from "@/web/actions";

export function SignInForm() {
  const [state, action, pending] = useActionState(signInAction, { signInName: "", message: null } as SignInState);
  return (
    <form action={action} className="card mt-4 max-w-md space-y-4" noValidate>
      {state.message && <p role="alert" className="error" data-testid="sign-in-error">{state.message}</p>}
      <div>
        <label className="label" htmlFor="signInName">Email address or phone number</label>
        <input className="field" id="signInName" name="signInName" defaultValue={state.signInName} autoComplete="username" maxLength={120} />
      </div>
      <div>
        <label className="label" htmlFor="password">Password</label>
        <input className="field" id="password" name="password" type="password" autoComplete="current-password" maxLength={128} />
      </div>
      <button type="submit" className="btn w-full" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}

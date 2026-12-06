"use client";
import { useActionState, useState } from "react";
import { signInAction, type SignInState } from "@/web/actions";

export function SignInForm() {
  const [state, action, pending] = useActionState(signInAction, { signInName: "", message: null, round: 0 } as SignInState);
  const round = state.round ?? 0;
  // The message is about the details that were sent: it is taken away as soon as either box is changed.
  const [changedAt, setChangedAt] = useState(-1);
  const message = changedAt === round ? null : state.message;
  return (
    <form action={action} className="card mt-4 max-w-md space-y-4" noValidate data-round={round}>
      {message && <p role="alert" className="error" data-testid="sign-in-error">{message}</p>}
      <div>
        <label className="label" htmlFor="signInName">Email address or phone number</label>
        <input key={`name-${round}`} className="field" id="signInName" name="signInName" defaultValue={state.signInName} onChange={() => setChangedAt(round)} autoComplete="username" maxLength={120} />
      </div>
      <div>
        <label className="label" htmlFor="password">Password</label>
        <input key={`password-${round}`} className="field" id="password" name="password" type="password" onChange={() => setChangedAt(round)} autoComplete="current-password" maxLength={128} />
      </div>
      <button type="submit" className="btn w-full" disabled={pending}>{pending ? "Signing in…" : "Sign in"}</button>
    </form>
  );
}

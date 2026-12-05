"use client";
import { useActionState } from "react";
import { ROLE_LABELS } from "@/domain/types";
import { roleAction, type RoleState } from "@/web/actions";

const EMPTY: RoleState = { signInName: "", account: null, message: null, ok: false };

export function RoleManager() {
  const [state, action, pending] = useActionState(roleAction, EMPTY);
  const a = state.account;
  const hasGivenRole = a && ["moderator", "analyst", "admin"].includes(a.role);
  return (
    <div className="mt-4 max-w-xl space-y-4">
      <form action={action} className="card space-y-3" noValidate>
        <input type="hidden" name="step" value="find" />
        <div>
          <label className="label" htmlFor="signInName">Sign-in name of the account</label>
          <input className="field" id="signInName" name="signInName" defaultValue={state.signInName} autoComplete="off" maxLength={120} />
          <p className="hint">The email address or phone number the person signs in with.</p>
        </div>
        <button type="submit" className="btn" disabled={pending}>Find account</button>
      </form>

      {state.message && <p role={state.ok ? "status" : "alert"} data-testid="role-message" className={`rounded-lg border px-4 py-3 ${state.ok ? "border-emerald-300 bg-emerald-50 text-emerald-900" : "border-red-300 bg-red-50 text-red-900"}`}>{state.message}</p>}

      {a && (
        <div className="card space-y-4" data-testid="account-card">
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
            <dt className="font-semibold">Sign-in name</dt><dd className="wrap-anywhere">{a.signInName}</dd>
            <dt className="font-semibold">Role</dt><dd data-testid="account-role">{ROLE_LABELS[a.role]}</dd>
            <dt className="font-semibold">Status</dt><dd>{a.status === "active" ? "Active" : "Suspended"}</dd>
          </dl>
          <form action={action} className="flex flex-wrap items-end gap-3">
            <input type="hidden" name="step" value="give" />
            <input type="hidden" name="signInName" value={a.signInName} />
            <div>
              <label className="label" htmlFor="role">Role to give</label>
              <select className="field" id="role" name="role" defaultValue="moderator">
                <option value="moderator">Moderator</option>
                <option value="analyst">Analyst</option>
                <option value="admin">Admin</option>
              </select>
            </div>
            <button type="submit" className="btn" disabled={pending}>Give role</button>
          </form>
          {hasGivenRole && (
            <form action={action}>
              <input type="hidden" name="step" value="take" />
              <input type="hidden" name="signInName" value={a.signInName} />
              <button type="submit" className="btn btn-plain" disabled={pending}>Take away the {ROLE_LABELS[a.role].toLowerCase()} role</button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

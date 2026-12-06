"use client";
import Link from "next/link";
import { useActionState } from "react";
import { deleteAccountAction, type DeleteAccountState } from "@/web/caseActions";

/** FR-79: the confirm step. The password is asked for again. */
export function DeleteAccountForm({ cases }: { cases: number }) {
  const [state, action, pending] = useActionState(deleteAccountAction, { message: null } as DeleteAccountState);
  return (
    <form action={action} className="mt-3 max-w-md space-y-4 rounded-lg border-2 border-red-300 bg-red-50 px-4 py-4" data-testid="delete-account-form" noValidate>
      <p className="font-semibold">This removes your account, your {cases} saved {cases === 1 ? "case" : "cases"} and every picture you uploaded, at once. It cannot be undone.</p>
      {state.message && <p role="alert" className="error" data-testid="delete-account-error">{state.message}</p>}
      <div>
        <label className="label" htmlFor="password">Type your password again to confirm</label>
        <input className="field" id="password" name="password" type="password" autoComplete="current-password" maxLength={128} />
      </div>
      <div className="flex flex-col gap-2 sm:flex-row">
        <button type="submit" className="btn btn-delete" disabled={pending} data-testid="delete-account-confirm">{pending ? "Deleting…" : "Delete my account for good"}</button>
        <Link href="/account" className="btn btn-plain" data-testid="delete-account-cancel">Keep my account</Link>
      </div>
    </form>
  );
}

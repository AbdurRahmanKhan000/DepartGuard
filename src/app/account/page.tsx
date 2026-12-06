import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { DeleteAccountForm } from "@/components/DeleteAccountForm";
import { getDb } from "@/data/db";
import { ROLE_LABELS } from "@/domain/types";
import { listCases } from "@/services/caseService";
import { currentActor } from "@/web/session";

export const metadata: Metadata = { title: "My account" };
export const dynamic = "force-dynamic";

/** The signed-in person's own account, and the way to delete it (FR-79). */
export default async function AccountPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const { account, actor } = await currentActor();
  if (!account) redirect("/sign-in?need=1");
  const [cases, params] = await Promise.all([listCases(await getDb(), actor, account), searchParams]);
  return (
    <div>
      <h1 className="text-2xl font-bold sm:text-3xl">My account</h1>
      <div className="card mt-4 max-w-xl">
        <dl className="grid gap-x-4 gap-y-1 sm:grid-cols-[auto_1fr]">
          <dt className="font-semibold">Sign-in name</dt><dd className="wrap-anywhere" data-testid="account-name">{account.signInName}</dd>
          <dt className="font-semibold">Role</dt><dd>{ROLE_LABELS[account.role]}</dd>
          <dt className="font-semibold">District</dt><dd>{account.districtName ?? "not given"}</dd>
          <dt className="font-semibold">Saved cases</dt><dd><Link className="underline" href="/cases" data-testid="account-cases">{cases.length}</Link></dd>
        </dl>
      </div>
      <div className="card mt-4 max-w-xl" data-testid="delete-account-part">
        <h2 className="text-lg font-bold">Delete my account</h2>
        <p className="mt-1">Deleting your account removes it at once, together with your saved cases and your pictures. Nothing that shows who you are is kept.</p>
        {account.role === "admin" && <p className="hint">If you uploaded Bureau pages, the records of those uploads stay, because they are records of official data, but your sign-in name is taken off them. The last admin account cannot be deleted.</p>}
        {params.delete ? <DeleteAccountForm cases={cases.length} /> : <p className="mt-3"><Link href="/account?delete=1" className="btn btn-plain" data-testid="delete-account">Delete my account</Link></p>}
      </div>
    </div>
  );
}

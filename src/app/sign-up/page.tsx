import type { Metadata } from "next";
import Link from "next/link";
import { getDb } from "@/data/db";
import { SignUpForm } from "@/components/SignUpForm";
import { listDistricts } from "@/services/accountService";

export const metadata: Metadata = { title: "Create an account" };
export const dynamic = "force-dynamic";

export default async function SignUpPage() {
  const districts = await listDistricts(await getDb());
  return (
    <div>
      <h1 className="text-2xl font-bold">Create an account</h1>
      <p className="mt-2 max-w-xl text-slate-700">You can check an offer without an account. An account will let you keep your checks and get alerts in later versions of DepartGuard.</p>
      <SignUpForm districts={districts} />
      <p className="mt-4 text-sm">Already have an account? <Link className="font-semibold text-brand underline" href="/sign-in">Sign in</Link></p>
    </div>
  );
}

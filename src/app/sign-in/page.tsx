import type { Metadata } from "next";
import Link from "next/link";
import { SignInForm } from "@/components/SignInForm";

export const metadata: Metadata = { title: "Sign in" };

export default async function SignInPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const params = await searchParams;
  return (
    <div>
      <h1 className="text-2xl font-bold">Sign in</h1>
      {params["signed-out"] && <p role="status" className="mt-3 max-w-md rounded-lg border border-slate-300 bg-white px-4 py-3">You have signed out.</p>}
      {params.need && <p role="status" className="mt-3 max-w-md rounded-lg border border-amber-300 bg-amber-50 px-4 py-3">Sign in to open that page.</p>}
      {params.save && <p role="status" className="mt-3 max-w-md rounded-lg border border-slate-300 bg-white px-4 py-3" data-testid="save-after-sign-in">Sign in to save the offer as a case. The details you entered are kept in this browser: after signing in, press &quot;Check this offer&quot; again, then &quot;Save this as a case&quot;. No account yet? Create one below; your details are kept as well.</p>}
      {params["account-deleted"] && <p role="status" className="mt-3 max-w-md rounded-lg border border-slate-300 bg-white px-4 py-3 font-semibold" data-testid="account-deleted">Your account has been deleted, together with your saved cases and your pictures. You are signed out.</p>}
      <SignInForm />
      <p className="mt-4 text-sm">No account yet? <Link className="font-semibold text-brand underline" href="/sign-up">Create an account</Link></p>
    </div>
  );
}

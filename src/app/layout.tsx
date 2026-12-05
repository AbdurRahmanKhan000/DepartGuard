import type { Metadata, Viewport } from "next";
import Link from "next/link";
import "./globals.css";
import { ROLE_LABELS } from "@/domain/types";
import { can } from "@/services/access";
import { signOutAction } from "@/web/actions";
import { currentActor } from "@/web/session";

export const metadata: Metadata = {
  title: { default: "DepartGuard: check an overseas job offer", template: "%s | DepartGuard" },
  description: "Check an overseas job offer against the Bureau of Emigration's list of licensed overseas employment promoters before you pay anyone.",
  authors: [{ name: "Abdur Rahman Khan" }],
};
export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const { account, actor } = await currentActor();
  const admin = can(actor, "import.upload");
  const link = "rounded px-2 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 hover:text-slate-950";
  return (
    <html lang="en" dir="ltr">
      <body className="min-h-screen font-sans antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">Skip to the main content</a>
        <header className="border-b border-slate-200 bg-white">
          <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-2">
            <Link href="/" className="flex items-center gap-2 py-1 text-lg font-bold text-brand">
              <svg aria-hidden="true" width="26" height="26" viewBox="0 0 24 24" fill="none"><path d="M12 2 4 5v6c0 5 3.4 9.4 8 11 4.6-1.6 8-6 8-11V5l-8-3Z" fill="#0b4f6c" /><path d="m8.5 12 2.5 2.5 4.5-5" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
              DepartGuard
            </Link>
            <nav aria-label="Main" className="flex flex-1 flex-wrap items-center gap-x-1">
              <Link href="/" className={link}>Check an offer</Link>
              {admin && <Link href="/admin/import" className={link}>Upload Bureau pages</Link>}
              {admin && <Link href="/admin/imports" className={link}>Import records</Link>}
              {admin && <Link href="/admin/accounts" className={link}>Roles</Link>}
            </nav>
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
              {account ? (
                <>
                  <span className="wrap-anywhere text-slate-600" data-testid="signed-in-as">{account.signInName} <span className="rounded bg-slate-100 px-1.5 py-0.5 text-xs font-semibold text-slate-700" data-testid="role-label">{ROLE_LABELS[account.role]}</span></span>
                  <form action={signOutAction}><button type="submit" className={link}>Sign out</button></form>
                </>
              ) : (
                <>
                  <Link href="/sign-in" className={link}>Sign in</Link>
                  <Link href="/sign-up" className={link}>Create an account</Link>
                </>
              )}
            </div>
          </div>
        </header>
        <main id="main" className="mx-auto max-w-5xl px-4 py-6">{children}</main>
        <footer className="mx-auto max-w-5xl px-4 pb-10 pt-4 text-sm text-slate-600">
          <p>DepartGuard works from a stored copy of the public lists of the Bureau of Emigration and Overseas Employment. It is not run by the Bureau and it is not a live link to the Bureau.</p>
          <p className="mt-1">Built by Abdur Rahman Khan.</p>
        </footer>
      </body>
    </html>
  );
}

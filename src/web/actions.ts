"use server";
/** Controllers of the web application (MVC): each reads a form, calls a service and returns what the screen shows. */
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getDb } from "@/data/db";
import type { CheckResult } from "@/engine";
import { AccessRefused } from "@/services/access";
import { changeRole, createAccount, findAccountForAdmin, GRANTABLE_ROLES, RoleChangeRefused, signIn, signOut, type AccountForAdmin, type GrantableRole } from "@/services/accountService";
import { checkOffer } from "@/services/checkService";
import { readOfferForm, type OfferFormErrors, type OfferFormInput } from "@/services/offerForm";
import { clearSessionCookie, currentActor, SESSION_COOKIE, setSessionCookie } from "./session";

const text = (form: FormData, name: string) => { const v = form.get(name); return typeof v === "string" ? v : ""; };

// FR-11, FR-74, FR-12 to FR-18 ---------------------------------------------------

export type CheckState = { values: OfferFormInput; errors: OfferFormErrors; result: CheckResult | null; tookMs: number | null };

const OFFER_FIELDS = ["agentName", "licenceNumber", "phone", "officeCity", "destinationCountry", "jobTitle", "promisedSalary", "amountAsked", "paymentRoute", "permissionNumber", "offerType", "district", "offerText"] as const;

export async function checkOfferAction(_prev: CheckState, form: FormData): Promise<CheckState> {
  const started = Date.now();
  const values: OfferFormInput = {};
  for (const f of OFFER_FIELDS) values[f] = text(form, f);
  const read = readOfferForm(values);
  if (!read.ok) return { values, errors: read.errors, result: null, tookMs: null };
  const { actor } = await currentActor();
  const result = await checkOffer(await getDb(), actor, read.offer);
  return { values, errors: {}, result, tookMs: Date.now() - started };
}

// FR-08 ----------------------------------------------------------------------------

export type SignUpState = { values: { signInName: string; districtId: string }; errors: { signInName?: string; password?: string; district?: string } };

export async function signUpAction(_prev: SignUpState, form: FormData): Promise<SignUpState> {
  const signInName = text(form, "signInName");
  const password = text(form, "password");
  const districtId = text(form, "districtId");
  const db = await getDb();
  const res = await createAccount(db, { signInName, password, districtId: /^\d+$/.test(districtId) ? Number(districtId) : null });
  if (!res.ok) return { values: { signInName, districtId }, errors: res.errors };
  const session = await signIn(db, signInName, password);
  if (session.ok) await setSessionCookie(session.token, session.expiresAt);
  redirect("/?welcome=1");
}

// FR-09 ----------------------------------------------------------------------------

export type SignInState = { signInName: string; message: string | null };

export async function signInAction(_prev: SignInState, form: FormData): Promise<SignInState> {
  const signInName = text(form, "signInName");
  const res = await signIn(await getDb(), signInName, text(form, "password"));
  if (!res.ok) return { signInName, message: res.message };
  await setSessionCookie(res.token, res.expiresAt);
  redirect("/");
}

export async function signOutAction(): Promise<void> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  await signOut(await getDb(), token);
  await clearSessionCookie();
  redirect("/sign-in?signed-out=1");
}

// FR-73 ----------------------------------------------------------------------------

export type RoleState = { signInName: string; account: AccountForAdmin | null; message: string | null; ok: boolean };

export async function roleAction(_prev: RoleState, form: FormData): Promise<RoleState> {
  const signInName = text(form, "signInName").trim();
  const step = text(form, "step"); // find | give | take
  const role = text(form, "role");
  const { actor } = await currentActor(); // the role is read again on the server for every request (FR-10)
  const db = await getDb();
  try {
    if (step === "find") {
      if (!signInName) return { signInName, account: null, message: "Enter the email address or phone number of the account.", ok: false };
      const account = await findAccountForAdmin(db, actor, signInName);
      return { signInName, account, message: account ? null : "No account was found with this sign-in name.", ok: !!account };
    }
    if (step === "give") {
      if (!GRANTABLE_ROLES.includes(role as GrantableRole)) return { signInName, account: await findAccountForAdmin(db, actor, signInName), message: "Choose the role to give.", ok: false };
      const account = await changeRole(db, actor, signInName, role as GrantableRole);
      return { signInName, account, message: `Done. ${account.signInName} now has the ${account.role} role.`, ok: true };
    }
    if (step === "take") {
      const account = await changeRole(db, actor, signInName, null);
      return { signInName, account, message: `Done. ${account.signInName} now has the worker / family role.`, ok: true };
    }
    return { signInName, account: null, message: null, ok: false };
  } catch (err) {
    if (err instanceof AccessRefused) return { signInName, account: null, message: "Refused: only an admin can give or take away roles.", ok: false };
    if (err instanceof RoleChangeRefused) {
      const account = await findAccountForAdmin(db, actor, signInName).catch(() => null);
      return { signInName, account, message: `Refused: ${err.message}`, ok: false };
    }
    throw err;
  }
}

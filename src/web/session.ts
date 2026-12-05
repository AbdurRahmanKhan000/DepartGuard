/** The signed-in account of the current request, read from the session cookie. Server only. */
import { cookies } from "next/headers";
import { getDb } from "@/data/db";
import { accountForToken, actorOf, type Account } from "@/services/accountService";
import type { Actor } from "@/services/access";

export const SESSION_COOKIE = "dg_session";

export async function currentAccount(): Promise<Account | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;
  return accountForToken(await getDb(), token);
}

export async function currentActor(): Promise<{ account: Account | null; actor: Actor }> {
  const account = await currentAccount();
  return { account, actor: actorOf(account) };
}

export async function setSessionCookie(token: string, expiresAt: Date) {
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" && process.env.DEPARTGUARD_INSECURE_COOKIE !== "1", path: "/", expires: expiresAt,
  });
}

export async function clearSessionCookie() {
  (await cookies()).delete(SESSION_COOKIE);
}

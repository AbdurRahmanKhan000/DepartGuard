/**
 * Who a request is, for pictures of offers (NFR-13): the value of this browser's own http-only cookie and,
 * when signed in, the account. The cookie's value is random and is never shown to scripts on the page.
 */
import { cookies } from "next/headers";
import type { Actor } from "@/services/access";
import { newOwnerKey, type UploadOwner } from "@/services/uploadService";
import { currentActor } from "./session";

export const UPLOAD_COOKIE = "dg_upload_key";
const THIRTY_DAYS = 30 * 24 * 3600;

/** The owner of this request. With `make`, a browser that has no cookie yet is given one (only a route or an action can do that). */
export async function currentUploadOwner(make = false): Promise<{ owner: UploadOwner; actor: Actor }> {
  const jar = await cookies();
  const { account, actor } = await currentActor();
  let key = jar.get(UPLOAD_COOKIE)?.value ?? null;
  if (key && !/^[A-Za-z0-9_-]{20,100}$/.test(key)) key = null;
  if (!key && make) {
    key = newOwnerKey();
    jar.set(UPLOAD_COOKIE, key, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" && process.env.DEPARTGUARD_INSECURE_COOKIE !== "1", path: "/", maxAge: THIRTY_DAYS });
  }
  return { owner: { key, accountId: account?.id ?? null }, actor };
}

/** A request that does not come from this site's own pages is refused. */
export function fromThisSite(request: Request): boolean {
  const origin = request.headers.get("origin");
  const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  if (!origin || !host) return true;
  try { return new URL(origin).host === host; } catch { return false; }
}

/**
 * Sign out (FR-09). A plain form on every page posts here, so that one press signs out whether or not the
 * page's scripts have loaded, and whatever copy of the page the browser is showing (fix round after the
 * live test, finding D-L9). In this order: the session is removed on the server, the cookie is cleared,
 * and the browser is sent to the sign-in page, which it loads afresh.
 * There is no GET: a link or a picture on another site cannot sign anyone out.
 */
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getDb } from "@/data/db";
import { signOut } from "@/services/accountService";
import { SESSION_COOKIE } from "@/web/session";
import { fromThisSite } from "@/web/uploadOwner";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!fromThisSite(request)) return new NextResponse("Refused: the request did not come from this site.", { status: 403, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  let removed = false;
  for (let attempt = 1; attempt <= 2 && !removed; attempt++) {
    try { await signOut(await getDb(), token); removed = true; }
    catch (err) { console.error(`sign-out: the session could not be removed (attempt ${attempt})`, err); }
  }
  // 303: the browser fetches the sign-in page with GET. A relative address keeps the host the browser used.
  const res = new NextResponse(null, { status: 303, headers: { location: removed ? "/sign-in?signed-out=1" : "/sign-in?signed-out=1&fault=1", "cache-control": "no-store" } });
  // The cookie is cleared even when the database could not be reached, so that this browser is signed out in any case.
  res.cookies.set(SESSION_COOKIE, "", { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production" && process.env.DEPARTGUARD_INSECURE_COOKIE !== "1", path: "/", maxAge: 0, expires: new Date(0) });
  return res;
}

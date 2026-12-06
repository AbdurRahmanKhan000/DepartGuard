/** Accounts, sessions and roles (FR-08, FR-09, FR-10, FR-73), and deleting one's own account (FR-79). */
import { createHash, randomBytes } from "node:crypto";
import type { Db } from "@/data/db";
import { parseSignInName, passwordProblem } from "@/domain/signInName";
import type { Role } from "@/domain/types";
import { hashPassword, verifyPassword } from "@/lib/password";
import { AccessRefused, requireAccess, type Actor } from "./access";

export type Account = {
  id: number;
  signInName: string; // the email address, or the phone number shown as 03xxxxxxxxx
  role: Role;
  status: "active" | "suspended";
  districtId: number;
  districtName: string;
};

export type District = { id: number; name: string; province: string };

type AccountRow = { id: number; email: string | null; phone: string | null; role: Role; status: "active" | "suspended"; district_id: number; district_name: string; password_hash?: string };

const SELECT = `select a.id, a.email, a.phone, a.role, a.status, a.district_id, d.name as district_name, a.password_hash
                  from account a join district d on d.id = a.district_id`;

const toAccount = (r: AccountRow): Account => ({
  id: r.id, signInName: r.email ?? `0${r.phone}`, role: r.role, status: r.status, districtId: r.district_id, districtName: r.district_name,
});

export async function listDistricts(db: Db): Promise<District[]> {
  return db.query<District>("select id, name, province from district order by province, name");
}

async function findRowBySignInName(db: Db, input: string): Promise<AccountRow | null> {
  const name = parseSignInName(input);
  if (!name) return null;
  const rows = await db.query<AccountRow>(`${SELECT} where a.${name.kind === "email" ? "email" : "phone"} = $1`, [name.value]);
  return rows[0] ?? null;
}

// FR-08 Create an account -------------------------------------------------------

export type SignUpInput = { signInName: string; password: string; districtId: number | null };
export type SignUpResult = { ok: true; account: Account } | { ok: false; errors: { signInName?: string; password?: string; district?: string } };

export async function createAccount(db: Db, input: SignUpInput, role: Role = "worker"): Promise<SignUpResult> {
  const errors: { signInName?: string; password?: string; district?: string } = {};
  const name = parseSignInName(input.signInName);
  if (!name) {
    errors.signInName = (input.signInName ?? "").trim() === ""
      ? "Enter your email address or phone number."
      : "This is not a well-formed email address or phone number. Example: name@example.com or 0300 1234567.";
  }
  const pw = passwordProblem(input.password);
  if (pw) errors.password = pw;
  const district = input.districtId == null ? [] : await db.query<{ id: number }>("select id from district where id = $1", [input.districtId]);
  if (district.length === 0) errors.district = "Choose your district from the list.";
  if (name && (await findRowBySignInName(db, input.signInName))) {
    errors.signInName = name.kind === "email" ? "An account with this email address already exists." : "An account with this phone number already exists.";
  }
  if (!name || Object.keys(errors).length > 0) return { ok: false, errors };

  const hash = await hashPassword(input.password);
  try {
    // FR-73: every new account gets the worker/family role. (The role argument is used only when the system is installed.)
    const [row] = await db.query<{ id: number }>(
      `insert into account (email, phone, password_hash, district_id, role) values ($1, $2, $3, $4, $5) returning id`,
      [name.kind === "email" ? name.value : null, name.kind === "phone" ? name.value : null, hash, input.districtId, role],
    );
    const account = await getAccount(db, row.id);
    return { ok: true, account: account! };
  } catch (err) {
    if (/unique|duplicate/i.test(String((err as Error).message))) {
      return { ok: false, errors: { signInName: "An account with this sign-in name already exists." } };
    }
    throw err;
  }
}

export async function getAccount(db: Db, id: number): Promise<Account | null> {
  const rows = await db.query<AccountRow>(`${SELECT} where a.id = $1`, [id]);
  return rows[0] ? toAccount(rows[0]) : null;
}

// FR-09 Sign in and sign out ------------------------------------------------------

export const SESSION_DAYS = 7;
export const SIGN_IN_FAILED = "The sign-in details are not right. Check them and try again.";

const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");

export type SignInResult = { ok: true; account: Account; token: string; expiresAt: Date } | { ok: false; message: string };

export async function signIn(db: Db, signInName: string, password: string, now: Date = new Date()): Promise<SignInResult> {
  const row = await findRowBySignInName(db, signInName);
  // The same work is done whether or not the account exists, and one message covers every failure.
  const hash = row?.password_hash ?? "scrypt$16384$8$1$AAAAAAAAAAAAAAAAAAAAAA==$" + "A".repeat(86) + "==";
  const passwordRight = await verifyPassword(password ?? "", hash);
  if (!row || !passwordRight || row.status !== "active") return { ok: false, message: SIGN_IN_FAILED };
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + SESSION_DAYS * 86_400_000);
  await db.query("insert into session (token_hash, account_id, expires_at) values ($1, $2, $3)", [hashToken(token), row.id, expiresAt.toISOString()]);
  return { ok: true, account: toAccount(row), token, expiresAt };
}

export async function signOut(db: Db, token: string | null | undefined): Promise<void> {
  if (!token) return;
  await db.query("delete from session where token_hash = $1", [hashToken(token)]);
}

/** The account a session cookie belongs to, or null (a visitor). Suspended accounts and old sessions give null. */
export async function accountForToken(db: Db, token: string | null | undefined, now: Date = new Date()): Promise<Account | null> {
  if (!token) return null;
  const rows = await db.query<AccountRow>(
    `${SELECT} join session s on s.account_id = a.id where s.token_hash = $1 and s.expires_at > $2 and a.status = 'active'`,
    [hashToken(token), now.toISOString()],
  );
  return rows[0] ? toAccount(rows[0]) : null;
}

export const actorOf = (account: Account | null): Actor => account?.role ?? "visitor";

// FR-73 Roles -----------------------------------------------------------------------

export const GRANTABLE_ROLES = ["moderator", "analyst", "admin"] as const;
export type GrantableRole = (typeof GRANTABLE_ROLES)[number];

/** What an admin may see of an account: sign-in name, role and status only (NFR-13). */
export type AccountForAdmin = { signInName: string; role: Role; status: "active" | "suspended" };

export class RoleChangeRefused extends Error {}

export async function findAccountForAdmin(db: Db, actor: Actor, signInName: string): Promise<AccountForAdmin | null> {
  requireAccess(actor, "roles.change");
  const row = await findRowBySignInName(db, signInName);
  return row ? { signInName: toAccount(row).signInName, role: row.role, status: row.status } : null;
}

/** Gives one of the three roles to an account, or (`role` = null) takes it away, returning the account to worker/family. */
export async function changeRole(db: Db, actor: Actor, signInName: string, role: GrantableRole | null): Promise<AccountForAdmin> {
  requireAccess(actor, "roles.change");
  if (role !== null && !GRANTABLE_ROLES.includes(role)) {
    throw new RoleChangeRefused("Only the moderator, analyst and admin roles can be given here.");
  }
  return db.tx(async (tx) => {
    const row = await findRowBySignInName(tx, signInName);
    if (!row) throw new RoleChangeRefused("No account was found with this sign-in name.");
    const target: Role = role ?? "worker";
    if (row.role === target) return { signInName: toAccount(row).signInName, role: row.role, status: row.status };
    if (role === null && !GRANTABLE_ROLES.includes(row.role as GrantableRole)) {
      throw new RoleChangeRefused("This account has no moderator, analyst or admin role to take away.");
    }
    if (row.role === "admin") {
      const [{ n }] = await tx.query<{ n: number }>("select count(*)::int as n from account where role = 'admin' and status = 'active'");
      if (n <= 1) throw new RoleChangeRefused("This is the last admin account. Give the admin role to another account first.");
    }
    await tx.query("update account set role = $2 where id = $1", [row.id, target]);
    return { signInName: toAccount(row).signInName, role: target, status: row.status };
  });
}

/** Sets up the first admin account when the system is installed (FR-73). Refuses when an admin already exists. */
export async function createFirstAdmin(db: Db, input: SignUpInput): Promise<SignUpResult> {
  const [{ n }] = await db.query<{ n: number }>("select count(*)::int as n from account where role = 'admin'");
  if (n > 0) return { ok: false, errors: { signInName: "An admin account already exists. Roles are now given by an admin inside the system." } };
  return createAccount(db, input, "admin");
}

// FR-79 Delete one's own account -------------------------------------------------------------------

export const DELETED_ADMIN_NAME = "a deleted admin account";
export type DeleteAccountResult = { ok: true; cases: number; pictures: number } | { ok: false; problem: "password" | "last_admin" | "gone"; message: string };

/**
 * Removes the account at once, with its sessions, its saved cases and every picture of the account
 * (NFR-13: nothing that identifies the person is left). The password is asked for again.
 * `browserKeyHash` names the pictures this browser uploaded while signed out; they are removed as well.
 * The records of the official files an admin imported stay, because they are records of official
 * data, but the admin's sign-in name on them is replaced by fixed words. The last admin account
 * cannot be deleted, by the same rule that keeps its role (FR-73).
 */
export async function deleteAccount(db: Db, actor: Actor, account: Account | null, password: string, browserKeyHash: string | null = null): Promise<DeleteAccountResult> {
  if (!account) throw new AccessRefused("account.delete");
  requireAccess(actor, "account.delete");
  return db.tx(async (tx) => {
    const [row] = await tx.query<{ id: number; role: Role; password_hash: string }>("select id, role, password_hash from account where id = $1", [account.id]);
    if (!row) return { ok: false, problem: "gone", message: "This account no longer exists." } as DeleteAccountResult;
    if (!(await verifyPassword(password ?? "", row.password_hash))) return { ok: false, problem: "password", message: "The password is not right. Nothing was deleted." } as DeleteAccountResult;
    if (row.role === "admin") {
      const [{ n }] = await tx.query<{ n: number }>("select count(*)::int as n from account where role = 'admin' and status = 'active'");
      if (n <= 1) return { ok: false, problem: "last_admin", message: "This is the last admin account, so it cannot be deleted. Give the admin role to another account first. Nothing was deleted." } as DeleteAccountResult;
    }
    const [{ cases }] = await tx.query<{ cases: number }>("select count(*)::int as cases from saved_case where account_id = $1", [row.id]);
    const [{ pictures }] = await tx.query<{ pictures: number }>("select count(*)::int as pictures from offer_upload where account_id = $1 or case_id in (select id from saved_case where account_id = $1)", [row.id]);
    await tx.query("update import_record set admin_name = $2 where admin_id = $1", [row.id, DELETED_ADMIN_NAME]);
    await tx.query("delete from session where account_id = $1", [row.id]);
    await tx.query("delete from saved_case where account_id = $1", [row.id]); // its pictures go with each case
    await tx.query("delete from offer_upload where account_id = $1", [row.id]);
    // Pictures this browser uploaded before signing in, not yet part of any case, go too.
    if (browserKeyHash) await tx.query("delete from offer_upload where account_id is null and case_id is null and owner_key_hash = $1", [browserKeyHash]);
    await tx.query("delete from account where id = $1", [row.id]);
    return { ok: true, cases, pictures } as DeleteAccountResult;
  });
}

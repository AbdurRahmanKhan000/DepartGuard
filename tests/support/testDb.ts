import { migrate, openPglite, type Db } from "@/data/db";
import { createAccount, type Account } from "@/services/accountService";
import type { Role } from "@/domain/types";

/** A fresh, empty, migrated database held in memory for one test file. */
export async function freshDb(): Promise<Db> {
  const db = await openPglite();
  await migrate(db);
  return db;
}

let counter = 0;

/** Makes an account with the given role directly (test set-up only). */
export async function makeAccount(db: Db, role: Role, signInName?: string): Promise<Account> {
  counter++;
  const [d] = await db.query<{ id: number }>("select id from district where name = 'Peshawar'");
  const res = await createAccount(db, { signInName: signInName ?? `${role}${counter}@example.test`, password: "test-password-1", districtId: d.id });
  if (!res.ok) throw new Error(JSON.stringify(res.errors));
  if (role !== "worker") await db.query("update account set role = $2 where id = $1", [res.account.id, role]);
  return { ...res.account, role };
}

export const asActor = (a: Account) => ({ id: a.id, signInName: a.signInName, role: a.role });

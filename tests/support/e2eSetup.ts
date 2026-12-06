/**
 * Prepares a new, empty database for the system tests, before the web server starts:
 * the first admin account (as at installation) and one returnee account. The returnee
 * role is given by a later increment (FR-55), so the role test needs one made here.
 */
import fs from "node:fs";
import { migrate, openPglite } from "../../src/data/db";
import { createAccount, createFirstAdmin } from "../../src/services/accountService";
import { E2E } from "./e2eAccounts";
import { treatListsAsComplete } from "./coverage";

async function main() {
  const dir = process.env.PGLITE_DATA_DIR!;
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const db = await openPglite(dir);
  await migrate(db);
  // Fix round, problem 2: the system tests of Increments 1 to 3 test the rule of a complete Bureau list (see ./coverage.ts).
  // A server started with E2E_LISTS=as_stated keeps the setting as shipped, for the cases about an incomplete list.
  if (process.env.E2E_LISTS !== "as_stated") await treatListsAsComplete(db);
  const [d] = await db.query<{ id: number }>("select id from district where name = 'Peshawar'");
  const admin = await createFirstAdmin(db, { signInName: E2E.admin.name, password: E2E.admin.password, districtId: d.id });
  if (!admin.ok) throw new Error(JSON.stringify(admin.errors));
  const returnee = await createAccount(db, { signInName: E2E.returnee.name, password: E2E.returnee.password, districtId: d.id });
  if (!returnee.ok) throw new Error(JSON.stringify(returnee.errors));
  await db.query("update account set role = 'returnee' where id = $1", [returnee.account.id]);
  await db.close();
  console.log("System test database ready.");
}
main().catch((err) => { console.error(err); process.exit(1); });

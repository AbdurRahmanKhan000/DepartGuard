/**
 * Loads SYNTHETIC demo data: invented agents on pages shaped like the Bureau's page.
 * For local trying-out only. Never run it on the real system.
 * Needs an admin account (npm run admin:create). Run: npm run db:seed-demo
 */
import "./loadEnv";
import { getDb, migrate } from "../src/data/db";
import { todayInPakistan } from "../src/domain/dates";
import { importOfficialFiles } from "../src/services/importService";
import { goodPage, specialPage } from "../tests/support/fixtureSet";

async function main() {
  const db = await getDb();
  await migrate(db);
  const [admin] = await db.query<{ id: number; email: string | null; phone: string | null }>("select id, email, phone from account where role = 'admin' order by id limit 1");
  if (!admin) { console.error("Create the admin account first: npm run admin:create"); await db.close(); process.exit(1); }
  const pages = Number(process.argv[2] ?? 5);
  const files = [specialPage(), ...Array.from({ length: pages }, (_, i) => goodPage(i + 1))];
  const res = await importOfficialFiles(db, { actor: { id: admin.id, signInName: admin.email ?? `0${admin.phone}`, role: "admin" }, files, collectionDate: todayInPakistan() });
  console.log(`Imported ${res.files.length} synthetic pages: ${res.files.reduce((n, f) => n + f.rowsAdded, 0)} licences added.`);
  await db.close();
}
main().catch((err) => { console.error(err); process.exit(1); });

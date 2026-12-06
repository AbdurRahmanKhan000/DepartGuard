/**
 * Sets up the first admin account when the system is installed (FR-73).
 * Reads ADMIN_SIGN_IN_NAME, ADMIN_PASSWORD and ADMIN_DISTRICT from the environment.
 * Run: npm run admin:create
 */
import "./loadEnv";
import { getDb, migrate } from "../src/data/db";
import { createFirstAdmin, listDistricts } from "../src/services/accountService";

async function main() {
  const signInName = process.env.ADMIN_SIGN_IN_NAME ?? "";
  const password = process.env.ADMIN_PASSWORD ?? "";
  const districtName = (process.env.ADMIN_DISTRICT ?? "").trim().toLowerCase();
  if (!signInName || !password || !districtName) {
    console.error("Set ADMIN_SIGN_IN_NAME, ADMIN_PASSWORD and ADMIN_DISTRICT first (see .env.example).");
    process.exit(1);
  }
  const db = await getDb();
  await migrate(db);
  const district = (await listDistricts(db)).find((d) => d.name.toLowerCase() === districtName);
  if (!district) { console.error(`No district named "${process.env.ADMIN_DISTRICT}" is in the district list.`); await db.close(); process.exit(1); }
  const res = await createFirstAdmin(db, { signInName, password, districtId: district.id });
  await db.close();
  if (!res.ok) { console.error(Object.values(res.errors).join(" ")); process.exit(1); }
  console.log(`Admin account created: ${res.account.signInName}`);
}
main().catch((err) => { console.error(err); process.exit(1); });

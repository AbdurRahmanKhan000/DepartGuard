/** Applies the SQL migrations in db/migrations to the database. Run: npm run db:migrate */
import "./loadEnv";
import { getDb, migrate } from "../src/data/db";

async function main() {
  const db = await getDb();
  const applied = await migrate(db);
  console.log(applied.length === 0 ? "The database is up to date." : `Applied: ${applied.join(", ")}`);
  await db.close();
}
main().catch((err) => { console.error(err); process.exit(1); });

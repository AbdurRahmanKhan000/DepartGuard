/**
 * FR-78: removes the uploaded pictures whose keeping time (24 hours to start with) is over and that are
 * not part of a saved case. The site also does this by itself whenever a picture is uploaded or an offer
 * is checked; this command is for a site that is quiet, or for a daily scheduled run.
 * Run: npm run uploads:clean
 */
import "./loadEnv";
import { getDb } from "../src/data/db";
import { removeExpiredUploads } from "../src/services/uploadService";

async function main() {
  const db = await getDb();
  const removed = await removeExpiredUploads(db, new Date());
  const [left] = await db.query<{ n: number }>("select count(*)::int as n from offer_upload where case_id is null");
  console.log(`Removed ${removed} ${removed === 1 ? "picture" : "pictures"} whose keeping time was over. Pictures still kept that are not in a saved case: ${left.n}.`);
  await db.close();
}
main().catch((err) => { console.error(err); process.exit(1); });

/**
 * Test set-up for "how much of each Bureau list is stored" (fix round after the live test, problem 2).
 *
 * The test pages state totals far above what a test imports (the fixture pages say "of the total 5500
 * licences" and "of the total 20000 records"), so by the stored rule a test database is NOT complete, and
 * "not found" is reported as "could not be confirmed".
 *
 * The cases written for Increments 1 to 3 test the rule of a COMPLETE list ("no licence found" is the hard
 * rule, "permission not found" weighs 40). Their set-up says so openly by calling treatListsAsComplete:
 * it sets the stored setting coverage.complete_percent to 0, so that every list whose total is known
 * counts as complete. Nothing else is changed: the totals read from the pages stay as the pages state them.
 * A list whose total is not known stays "not complete" even then.
 *
 * The cases of the fix round (ids with FL2) use the setting as shipped (100) through freshDb({ lists: "as_stated" }).
 */
import type { Db } from "@/data/db";

export async function treatListsAsComplete(db: Db): Promise<void> {
  const rows = await db.query<{ key: string }>("update check_setting set value = 0 where key = 'coverage.complete_percent' returning key");
  if (rows.length !== 1) throw new Error("the setting coverage.complete_percent is missing: was migration 0007 applied?");
}

/** Sets the share of a list that counts as complete (the stored setting), as an admin could in the database. */
export async function setCompletePercent(db: Db, percent: number): Promise<void> {
  await db.query("update check_setting set value = $1 where key = 'coverage.complete_percent'", [percent]);
}

/** Writes the synthetic fixture pages to tests/fixtures. Run: npm run fixtures:make */
import fs from "node:fs";
import path from "node:path";
import { damagedRowPage, goodPage, invalidFiles, specialPage, statusChangedPage } from "../tests/support/fixtureSet";
import { goodJobsPage, specialJobsPage } from "../tests/support/syntheticJobs";

const dir = path.join(process.cwd(), "tests", "fixtures");
fs.mkdirSync(path.join(dir, "invalid"), { recursive: true });
const write = (rel: string, bytes: Uint8Array) => fs.writeFileSync(path.join(dir, rel), bytes);

for (let n = 1; n <= 5; n++) { const f = goodPage(n); write(f.name, f.bytes); }
for (const f of [damagedRowPage(), statusChangedPage(), specialPage()]) write(f.name, f.bytes);
for (let n = 1; n <= 3; n++) { const f = goodJobsPage(n); write(f.name, f.bytes); }
{ const f = specialJobsPage(); write(f.name, f.bytes); }
let count = 0;
for (const { file } of invalidFiles()) {
  if (file.bytes.length > 1024 * 1024) continue; // the over-5-MB file is made by the tests when they run, not kept in the repository
  write(path.join("invalid", file.name), file.bytes); count++;
}
console.log(`Wrote 5 good licence pages, 3 special licence pages, 3 foreign jobs pages, 1 special foreign jobs page and ${count} invalid files to tests/fixtures.`);

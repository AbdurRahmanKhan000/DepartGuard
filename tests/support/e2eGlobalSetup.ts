import fs from "node:fs";
import path from "node:path";

/** Clears the system-test case logs and screenshots before a run, so a report never mixes two runs. */
export default function globalSetup() {
  const dir = path.join(process.cwd(), "reports", "cases");
  fs.mkdirSync(dir, { recursive: true });
  for (const f of ["system.jsonl", "release.jsonl", "nfr-system.jsonl"]) fs.rmSync(path.join(dir, f), { force: true });
  fs.rmSync(path.join(process.cwd(), "reports", "screenshots"), { recursive: true, force: true });
  fs.mkdirSync(path.join(process.cwd(), "reports", "screenshots"), { recursive: true });
}

import fs from "node:fs";
import path from "node:path";

/** Clears the case logs of the projects about to run, so a report never mixes two runs. */
export default function setup(project: { config?: { name?: string } } | unknown) {
  const dir = path.join(process.cwd(), "reports", "cases");
  fs.mkdirSync(dir, { recursive: true });
  const wanted = process.argv.filter((a, i, all) => all[i - 1] === "--project");
  const names = wanted.length ? wanted : ["unit", "component", "nfr"];
  for (const n of names) fs.rmSync(path.join(dir, `${n}.jsonl`), { force: true });
  void project;
}

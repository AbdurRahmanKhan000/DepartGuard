/**
 * Test case log. Every test case is written with its requirement, level and
 * design technique, and its observed result is appended to reports/cases/*.jsonl
 * when it runs. The test report is built from these files, so the report can
 * only show results that were really observed.
 */
import fs from "node:fs";
import path from "node:path";

export type Technique =
  | "Equivalence partitioning"
  | "Boundary value analysis"
  | "Decision table"
  | "State transition"
  | "Use-case / scenario"
  | "Requirements-based"
  | "Guideline-based"
  | "Performance measurement"
  | "Inspection";

export type Level = "Unit" | "Component" | "System" | "Release" | "NFR";

export type CaseMeta = {
  id: string;
  req: string[];
  level: Level;
  technique: Technique;
  title: string;
  input: string;
  expected: string;
};

export type CaseRecord = CaseMeta & { actual: string; result: "Pass" | "Fail"; ms: number; ranAt: string };

export const CASES_DIR = path.join(process.cwd(), "reports", "cases");

export function writeCase(file: string, record: CaseRecord) {
  fs.mkdirSync(CASES_DIR, { recursive: true });
  fs.appendFileSync(path.join(CASES_DIR, `${file}.jsonl`), JSON.stringify(record) + "\n");
}

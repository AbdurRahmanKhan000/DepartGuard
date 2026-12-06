import fs from "node:fs";
import path from "node:path";
import type { ComplaintTemplate } from "@/domain/complaint";

// The template rows are read from the migration file that ships them, so the tests use the very
// words the system starts with (NFR-17).
const SQL = fs.readFileSync(path.join(__dirname, "..", "..", "db", "migrations", "0006_increment_3_cases_evidence.sql"), "utf8");
/** The template rows as shipped: ('code', 'kind', 'title', 'description', 'body'). */
export const SHIPPED_TEMPLATES: ComplaintTemplate[] = [...SQL.slice(SQL.indexOf("insert into complaint_template")).matchAll(/\('((?:[^']|'')*)',\s*'((?:[^']|'')*)',\s*'((?:[^']|'')*)',\s*'((?:[^']|'')*)',\s*'((?:[^']|'')*)'\)/g)]
  .map((m) => { const v = (i: number) => m[i].replace(/''/g, "'"); return { code: v(1), kind: v(2) as ComplaintTemplate["kind"], title: v(3), body: v(5) }; });


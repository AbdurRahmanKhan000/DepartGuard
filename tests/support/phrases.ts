/**
 * The warning phrases and their weights exactly as the migration ships them, read from the SQL file,
 * so the unit tests of the wording check use the very values the system starts with (NFR-17).
 */
import fs from "node:fs";
import path from "node:path";
import type { ScoringRule } from "@/domain/types";
import type { PhraseCategory, PhraseLanguage, WarningPhrase } from "@/domain/wording";

const SQL = fs.readFileSync(path.join(__dirname, "..", "..", "db", "migrations", "0005_increment_3_uploads_wording.sql"), "utf8");

function tuples(table: string): string[][] {
  const m = new RegExp(`insert into ${table} \\([^)]*\\) values([\\s\\S]*?);\\n`).exec(SQL);
  if (!m) throw new Error(`no starting values for ${table}`);
  return [...m[1].matchAll(/\(((?:'(?:[^']|'')*'|[^()'])*)\)/g)].map((t) => [...t[1].matchAll(/'((?:[^']|'')*)'|([^,\s][^,]*)/g)].map((v) => (v[1] !== undefined ? v[1].replace(/''/g, "'") : v[2].trim())));
}

export const SHIPPED_PHRASES: WarningPhrase[] = tuples("warning_phrase").map((t, i) => ({ id: i + 1, phrase: t[0], language: t[1] as PhraseLanguage, category: t[2] as PhraseCategory, explanation: t[3] }));
export const SHIPPED_WORDING_RULES: ScoringRule[] = tuples("scoring_rule").map((t) => ({ flagCode: t[0], points: Number(t[2]), hardRule: t[3] === "true" }));
export const SHIPPED_UPLOAD_SETTINGS: Record<string, number> = Object.fromEntries(tuples("check_setting").map((t) => [t[0], Number(t[1])]));

let nextId = 1000;
export const phrase = (text: string, language: PhraseLanguage = "english", category: PhraseCategory = "promise", explanation = "Test explanation."): WarningPhrase => ({ id: nextId++, phrase: text, language, category, explanation });

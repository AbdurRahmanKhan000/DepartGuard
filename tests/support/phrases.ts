/**
 * The warning phrases and their weights exactly as the migration ships them, read from the SQL file,
 * so the unit tests of the wording check use the very values the system starts with (NFR-17).
 */
import fs from "node:fs";
import path from "node:path";
import type { ScoringRule } from "@/domain/types";
import type { PhraseCategory, PhraseLanguage, WarningPhrase, WordRule, WordRuleData, WordingSettings } from "@/domain/wording";

const read = (file: string) => fs.readFileSync(path.join(__dirname, "..", "..", "db", "migrations", file), "utf8");
const SQL = read("0005_increment_3_uploads_wording.sql");
/** The fix round after the live test: more phrases, and the stored word rules (table word_rule). */
const SQL_FIX = read("0008_fix_live_wording_matching.sql");

function tuples(table: string, sql = SQL): string[][] {
  const m = new RegExp(`insert into ${table} \\([^)]*\\) values([\\s\\S]*?);\\n`).exec(sql);
  if (!m) throw new Error(`no starting values for ${table}`);
  return [...m[1].matchAll(/\(((?:'(?:[^']|'')*'|[^()'])*)\)/g)].map((t) => [...t[1].matchAll(/'((?:[^']|'')*)'|([^,\s][^,]*)/g)].map((v) => (v[1] !== undefined ? v[1].replace(/''/g, "'") : v[2].trim())));
}

const asPhrase = (t: string[], i: number): WarningPhrase => ({ id: i + 1, phrase: t[0], language: t[1] as PhraseLanguage, category: t[2] as PhraseCategory, explanation: t[3] });

/** The 60 phrases of Increment 3, exactly as shipped then. */
export const PHRASES_OF_INCREMENT_3: WarningPhrase[] = tuples("warning_phrase").map(asPhrase);
/** The phrases added by the fix round, in the order of the migration file. */
export const PHRASES_OF_FIX_ROUND: WarningPhrase[] = tuples("warning_phrase", SQL_FIX).filter((t) => t.length === 4).map((t, i) => asPhrase(t, PHRASES_OF_INCREMENT_3.length + i));
/** Every phrase a freshly migrated system starts with, with the ids a fresh database gives them. */
export const SHIPPED_PHRASES: WarningPhrase[] = [...PHRASES_OF_INCREMENT_3, ...PHRASES_OF_FIX_ROUND];
export const SHIPPED_WORDING_RULES: ScoringRule[] = tuples("scoring_rule").map((t) => ({ flagCode: t[0], points: Number(t[2]), hardRule: t[3] === "true" }));
export const SHIPPED_UPLOAD_SETTINGS: Record<string, number> = Object.fromEntries(tuples("check_setting").map((t) => [t[0], Number(t[1])]));

/** The stored word rules as the migration ships them. */
export const SHIPPED_WORD_RULES: WordRule[] = tuples("word_rule", SQL_FIX).filter((t) => t.length === 5).map((t) => ({ kind: t[0], language: t[1], word: t[2], standsFor: t[3] === "null" ? null : t[3] }));
const fixSetting = (key: string) => Number(tuples("check_setting", SQL_FIX).find((t) => t[0] === key)![1]);
/** What the wording check uses besides the phrases, as shipped. */
export const SHIPPED_WORDING: WordingSettings = { rules: SHIPPED_WORD_RULES, negationWordsBefore: fixSetting("wording.negation_words_before"), negationWordsAfter: fixSetting("wording.negation_words_after") };
/** The same values in the form in which they travel with the settings of a check. */
export const SHIPPED_WORD_RULE_DATA: WordRuleData = { wordRules: SHIPPED_WORD_RULES, negationWordsBefore: SHIPPED_WORDING.negationWordsBefore, negationWordsAfter: SHIPPED_WORDING.negationWordsAfter };
export const SHIPPED_NAME_FORMS = SHIPPED_WORD_RULES.filter((r) => r.kind === "name_form");

let nextId = 1000;
export const phrase = (text: string, language: PhraseLanguage = "english", category: PhraseCategory = "promise", explanation = "Test explanation."): WarningPhrase => ({ id: nextId++, phrase: text, language, category, explanation });

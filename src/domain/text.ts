/** Small text helpers shared by the importer and the checks. Pure functions, no I/O. */

/** Trims, joins broken lines and collapses runs of spaces. Empty text becomes null ("not given"). */
export function clean(value: string | null | undefined): string | null {
  if (value == null) return null;
  const out = value.replace(/[\u00a0\s]+/g, " ").trim();
  return out === "" ? null : out;
}

const LEGAL_WORDS = new Set(["pvt", "private", "ltd", "limited", "smc", "regd", "registered"]);

/**
 * The form of an agency or person name used for comparing:
 * small letters, "&" read as "and", punctuation dropped, legal endings
 * such as "(Pvt) Ltd" dropped, single spaces.
 */
export function normaliseName(value: string | null | undefined): string {
  if (!value) return "";
  const words = value
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9\u0600-\u06ff]+/g, " ")
    .split(" ")
    .filter((w) => w !== "" && !LEGAL_WORDS.has(w));
  return words.join(" ");
}

/** The form of a city name used for comparing. */
export function normaliseCity(value: string | null | undefined): string {
  if (!value) return "";
  return value.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, " ").trim().replace(/\s+/g, " ");
}

/** True when `words` appears in `text` as whole words ("karachi" in "karachi south", not in "karachiwala"). */
export function containsWords(text: string, words: string): boolean {
  if (!text || !words) return false;
  return ` ${text} `.includes(` ${words} `);
}

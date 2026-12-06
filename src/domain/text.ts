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

/** One stored row of agency-name word forms (table word_rule, kind "name_form"): `word` counts as `standsFor`; an empty `standsFor` drops the word. */
export type NameWordForm = { word: string; standsFor: string | null };

/**
 * The word-form of a name already put through normaliseName(): every word that has a stored row is
 * replaced by the word it stands for ("agencies" -> "agency", "bros" -> "brother", "intl" -> "international"),
 * and words with an empty row are left out ("the"). Two names with the same word-form are taken as the
 * same name written in two ways (fix round after the live test, problem 4). With no rows the name is unchanged.
 */
export function nameWordForm(normalised: string, forms: readonly NameWordForm[]): string {
  if (!normalised || forms.length === 0) return normalised;
  const map = new Map<string, string>();
  for (const f of forms) { const w = normaliseName(f.word); if (w && !w.includes(" ")) map.set(w, normaliseName(f.standsFor)); }
  return normalised.split(" ").map((w) => (map.has(w) ? map.get(w)! : w)).filter((w) => w !== "").join(" ");
}

/**
 * The name with its short forms written out ("bros" -> "brother", "intl" -> "international"), used for a
 * second search of the list when the first search found no licence with the same name. Only words whose
 * stored form is longer by three letters or more are changed, so plurals do not start a second search.
 */
export function nameWithLongForms(normalised: string, forms: readonly NameWordForm[]): string {
  if (!normalised || forms.length === 0) return normalised;
  const map = new Map<string, string>();
  for (const f of forms) { const w = normaliseName(f.word); const to = normaliseName(f.standsFor); if (w && !w.includes(" ") && to.length >= w.length + 3) map.set(w, to); }
  return normalised.split(" ").map((w) => map.get(w) ?? w).join(" ");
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

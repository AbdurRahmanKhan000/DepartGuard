/**
 * Putting the words of an offer and a stored warning phrase into one plain form, and finding the
 * phrases in the words (FR-39). Pure functions, no I/O. Rules only: the same words always give
 * the same answer, and nothing here guesses.
 *
 * The plain form:
 *   - small letters; punctuation and line breaks become word breaks; a word is broken where a
 *     letter meets a digit ("100percent" = "100 percent");
 *   - "%", "٪", "percent", "per cent", "fisad" / "fi sad" / "feesad", "فیصد" / "فی صد" all become "percent";
 *     "hundred", "one hundred", "sau", "so", "سو", "ایک سو" in front of "percent" become "100";
 *   - digits written in Urdu or Arabic become 0-9;
 *   - Urdu: the small marks above and below letters (zer, zabar, pesh, tashdeed ...), the stretching
 *     line and the unseen joining marks are dropped; letters that are written in two ways are made the
 *     same (Arabic yeh and kaf as the Urdu ones, every form of he, alif with madda or hamza as alif,
 *     waw and yeh with hamza as waw and yeh).
 *
 * A phrase matches only as whole words, next to one another and in order: "no interview" is not in
 * "no interviewer" and not in "casino interview".
 *
 * Roman Urdu has no fixed spelling. For a phrase marked Roman Urdu, and only for those, each word is
 * compared in a looser form (see `looseRoman`); nothing else about the match changes.
 */

export type PhraseLanguage = "english" | "roman_urdu" | "urdu";
export type PhraseCategory = "promise" | "no_process" | "pressure" | "money_first";

/** One stored warning phrase (FR-39). */
export type WarningPhrase = { id: number; phrase: string; language: PhraseLanguage; category: PhraseCategory; explanation: string };

export type WordToken = { word: string; start: number; end: number };

const URDU_LETTER: Record<string, string> = {
  "ي": "ی", "ى": "ی", "ئ": "ی", "ك": "ک",
  "ه": "ہ", "ة": "ہ", "ۃ": "ہ", "ۂ": "ہ", "ۀ": "ہ",
  "أ": "ا", "إ": "ا", "ٱ": "ا", "آ": "ا", "ؤ": "و", "ۓ": "ے",
};

const DIGITS: Record<string, string> = {};
"٠١٢٣٤٥٦٧٨٩".split("").forEach((d, i) => { DIGITS[d] = String(i); });
"۰۱۲۳۴۵۶۷۸۹".split("").forEach((d, i) => { DIGITS[d] = String(i); });

const IS_LETTER = /\p{L}/u;
const IS_DIGIT = /\p{Nd}/u;
const IS_MARK = /\p{M}/u;
/** Dropped without breaking the word: the stretching line and the unseen joining and direction marks. */
const UNSEEN = /[\u0640\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff\u00ad]/;
const PERCENT_SIGN = /[%\u066a\ufe6a\uff05]/;

/** The words of a text in the plain form, each with the place it came from in the text. */
export function wordTokens(text: string | null | undefined): WordToken[] {
  if (!text) return [];
  const raw: (WordToken & { digits: boolean })[] = [];
  let current: (WordToken & { digits: boolean }) | null = null;
  const flush = () => { if (current) { raw.push(current); current = null; } };
  let index = 0;
  for (const char of text) {
    const start = index;
    index += char.length;
    if (UNSEEN.test(char) || IS_MARK.test(char)) { if (current) current.end = index; continue; }
    if (PERCENT_SIGN.test(char)) { flush(); raw.push({ word: "percent", start, end: index, digits: false }); continue; }
    let out = "";
    let digits = false;
    for (const c of char.normalize("NFKC").toLowerCase()) {
      if (IS_MARK.test(c) || UNSEEN.test(c)) continue;
      if (DIGITS[c] !== undefined) { out += DIGITS[c]; digits = true; }
      else if (IS_DIGIT.test(c)) { out += c; digits = true; }
      else if (IS_LETTER.test(c)) out += URDU_LETTER[c] ?? c;
      else { out = ""; break; } // a sign: a word break
    }
    if (out === "") { flush(); continue; }
    if (current && current.digits !== digits) flush(); // a letter next to a digit: two words
    if (!current) current = { word: "", start, end: index, digits };
    current.word += out;
    current.end = index;
  }
  flush();
  return joinPercent(raw.map(({ word, start, end }) => ({ word, start, end })));
}

const HUNDRED = new Set(["hundred", "sau", "so", "soo", "سو"]);
const ONE = new Set(["one", "a", "ek", "aik", "ایک"]);

/** The second pass: the ways of writing "percent" and "100 percent" are made one. */
function joinPercent(words: WordToken[]): WordToken[] {
  const out: WordToken[] = [];
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const next = words[i + 1];
    const loose = looseRoman(w.word);
    if (next && ((w.word === "per" && next.word === "cent") || (loose === "fi" && looseRoman(next.word) === "sad") || (w.word === "فی" && next.word === "صد"))) {
      out.push({ word: "percent", start: w.start, end: next.end });
      i++;
    } else if (loose === "fisad" || w.word === "فیصد" || w.word === "فیصدی") {
      out.push({ word: "percent", start: w.start, end: w.end });
    } else out.push(w);
  }
  const done: WordToken[] = [];
  for (let i = 0; i < out.length; i++) {
    const w = out[i];
    if (HUNDRED.has(w.word) && out[i + 1]?.word === "percent") {
      const before = done[done.length - 1];
      if (before && ONE.has(before.word)) { done.pop(); done.push({ word: "100", start: before.start, end: w.end }); }
      else done.push({ word: "100", start: w.start, end: w.end });
    } else done.push(w);
  }
  return done;
}

/** The plain form of a text as one line of words. */
export function normaliseWording(text: string | null | undefined): string {
  return wordTokens(text).map((t) => t.word).join(" ");
}

/**
 * The looser form of one Roman Urdu word, used only for phrases marked Roman Urdu.
 *   q = k, w = v, ph = f, c (not in "ch") = k; a letter written twice counts once;
 *   e and y = i, o = u; "ai" = i, "au" = u; an "n" after the last vowel of the word is dropped.
 * So nahi / nahin / nahee, pakka / paka / pacca, paise / paisay / pese, karein / karen / karain,
 * sau / so each come out the same. A word with any letter outside a-z is left as it is.
 */
export function looseRoman(word: string): string {
  if (!/^[a-z]+$/.test(word)) return word;
  let s = word.replace(/q/g, "k").replace(/w/g, "v").replace(/ph/g, "f").replace(/c(?!h)/g, "k");
  s = s.replace(/(.)\1+/g, "$1");
  s = s.replace(/[ey]/g, "i").replace(/o/g, "u");
  s = s.replace(/ai/g, "i").replace(/au/g, "u");
  s = s.replace(/(.)\1+/g, "$1");
  s = s.replace(/([aiu])n$/, "$1");
  return s;
}

export type PhraseMatch = {
  phrase: WarningPhrase;
  /** The words as the person wrote them, cut out of the text. */
  quote: string;
  /** How many times the phrase is in the text. */
  times: number;
};

/**
 * The stored phrases found in the text. Where one found phrase lies inside a longer found phrase
 * ("limited seats" inside "pay today, limited seats"), only the longer one is reported.
 * The answer is in the order in which the phrases first come in the text.
 */
export function findPhrases(text: string | null | undefined, phrases: readonly WarningPhrase[]): PhraseMatch[] {
  const words = wordTokens(text);
  if (words.length === 0 || !text) return [];
  const strict = words.map((w) => w.word);
  const loose = strict.map(looseRoman);
  type Hit = { phrase: WarningPhrase; from: number; to: number };
  const hits: Hit[] = [];
  for (const phrase of [...phrases].sort((a, b) => a.id - b.id)) {
    const roman = phrase.language === "roman_urdu";
    const want = wordTokens(phrase.phrase).map((w) => (roman ? looseRoman(w.word) : w.word));
    if (want.length === 0) continue;
    const have = roman ? loose : strict;
    for (let i = 0; i + want.length <= have.length; i++) {
      let same = true;
      for (let j = 0; j < want.length && same; j++) same = have[i + j] === want[j];
      if (same) hits.push({ phrase, from: i, to: i + want.length });
    }
  }
  hits.sort((a, b) => b.to - b.from - (a.to - a.from) || a.from - b.from || a.phrase.id - b.phrase.id);
  const kept: Hit[] = [];
  for (const h of hits) if (!kept.some((k) => k.from <= h.from && h.to <= k.to)) kept.push(h);
  kept.sort((a, b) => a.from - b.from);
  const byPhrase = new Map<number, PhraseMatch>();
  for (const h of kept) {
    const found = byPhrase.get(h.phrase.id);
    if (found) found.times++;
    else byPhrase.set(h.phrase.id, { phrase: h.phrase, quote: text.slice(words[h.from].start, words[h.to - 1].end).replace(/\s+/g, " ").trim(), times: 1 });
  }
  return [...byPhrase.values()];
}

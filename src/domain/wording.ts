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
 *
 * Fix round after the live test (problem 3). Three more things are applied, and every word they use is
 * a stored row of the table word_rule (NFR-16); the program holds no such word:
 *   - words counted as the same word ("garanti" = "guarantee", "پیسے" = "رقم"), applied to the phrase
 *     and to the words of the offer alike;
 *   - "{n}" inside a stored phrase stands for one number: digits, or a stored number word;
 *   - a phrase that is denied by the words around it ("there is no visa guarantee", "visa ki guarantee
 *     nahi hai") is not reported. See `examineWording` for the exact rule.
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
  const known = LOOSE_KNOWN.get(word);
  if (known !== undefined) return known;
  const loose = looseRomanOf(word);
  if (LOOSE_KNOWN.size >= 20_000) LOOSE_KNOWN.clear(); // kept small; the answer for a word never changes
  LOOSE_KNOWN.set(word, loose);
  return loose;
}
const LOOSE_KNOWN = new Map<string, string>();
function looseRomanOf(word: string): string {
  if (!/^[a-z]+$/.test(word)) return word;
  let s = word.replace(/q/g, "k").replace(/w/g, "v").replace(/ph/g, "f").replace(/c(?!h)/g, "k");
  s = s.replace(/(.)\1+/g, "$1");
  s = s.replace(/[ey]/g, "i").replace(/o/g, "u");
  s = s.replace(/ai/g, "i").replace(/au/g, "u");
  s = s.replace(/(.)\1+/g, "$1");
  s = s.replace(/([aiu])n$/, "$1");
  return s;
}

// Stored word rules (table word_rule) ---------------------------------------------------------

export type WordRuleKind =
  | "same_word" //        word counts as the word in standsFor (wording check)
  | "number_word" //      word is a number; "{n}" in a phrase accepts it
  | "negation_before" //  word(s) that deny a phrase when they stand before it
  | "negation_after" //   word(s) that deny a phrase when they stand after it
  | "list_word" //        "and": joins two phrases that share one denial; otherwise ends the search for a denial
  | "clause_break" //     a word that ends the part of the sentence ("but", "hai"): the search for a denial stops there
  | "condition_before" // "if", "agar": with it in front, a denial is a condition, not a denial
  | "condition_after" //  "to", "warna" right after a denial word: "nahi to" means "otherwise"
  | "name_form"; //       agency names (problem 4): word counts as standsFor; an empty standsFor drops the word

export type WordRule = { kind: WordRuleKind | string; language: PhraseLanguage | "any" | string; word: string; standsFor: string | null };

/** What the wording check uses besides the phrases. All of it is stored data. */
export type WordingSettings = {
  rules: readonly WordRule[];
  /** The most words that may stand between a denial word in front and the phrase. */
  negationWordsBefore: number;
  /** The most words that may stand between the phrase and a denial word after it. */
  negationWordsAfter: number;
};

/** The stored values that travel with the settings of a check (see settingsRepo.getVerdictSettings). */
export type WordRuleData = { wordRules?: WordRule[]; negationWordsBefore?: number; negationWordsAfter?: number };

/** No word rules: phrases are compared as they stand and nothing is taken as denied. */
export const NO_WORDING_SETTINGS: WordingSettings = { rules: [], negationWordsBefore: 0, negationWordsAfter: 0 };

export function wordingSettingsFrom(data: WordRuleData | null | undefined): WordingSettings {
  return { rules: data?.wordRules ?? [], negationWordsBefore: data?.negationWordsBefore ?? 0, negationWordsAfter: data?.negationWordsAfter ?? 0 };
}

type Denier = { words: string[]; reach: number };
type Lexicon = {
  strictSame: Map<string, string>;
  looseSame: Map<string, string>;
  numbers: Record<PhraseLanguage, Set<string>>;
  before: Denier[];
  after: Denier[];
  listWords: Set<string>;
  breaks: Set<string>;
  conditionBefore: Set<string>;
  conditionAfter: Set<string>;
};

const plainWords = (text: string) => wordTokens(text).map((t) => t.word);

/** The word rules made ready once for each stored list handed in (speed: NFR-01). The same rows always give the same result. */
const READY = new WeakMap<object, { before: number; after: number; lex: Lexicon }>();
function compile(settings: WordingSettings): Lexicon {
  const ready = READY.get(settings.rules);
  if (ready && ready.before === settings.negationWordsBefore && ready.after === settings.negationWordsAfter) return ready.lex;
  const lex = compileRules(settings);
  READY.set(settings.rules, { before: settings.negationWordsBefore, after: settings.negationWordsAfter, lex });
  return lex;
}
function compileRules(settings: WordingSettings): Lexicon {
  const lex: Lexicon = {
    strictSame: new Map(), looseSame: new Map(), numbers: { english: new Set(), roman_urdu: new Set(), urdu: new Set() },
    before: [], after: [], listWords: new Set(), breaks: new Set(), conditionBefore: new Set(), conditionAfter: new Set(),
  };
  for (const r of settings.rules) {
    const words = plainWords(r.word);
    if (words.length === 0) continue;
    if (r.kind === "same_word") {
      const to = plainWords(r.standsFor ?? "");
      if (words.length !== 1 || to.length !== 1) continue; // one word for one word only
      if (r.language === "roman_urdu") { if (looseRoman(words[0]) !== looseRoman(to[0])) lex.looseSame.set(looseRoman(words[0]), looseRoman(to[0])); }
      else if (words[0] !== to[0]) lex.strictSame.set(words[0], to[0]);
    } else if (r.kind === "number_word") {
      if (words.length !== 1) continue;
      if (r.language === "english" || r.language === "roman_urdu" || r.language === "urdu") lex.numbers[r.language].add(words[0]);
    } else if (r.kind === "negation_before" || r.kind === "negation_after") {
      const own = r.standsFor != null && /^\d+$/.test(r.standsFor.trim()) ? Number(r.standsFor.trim()) : null;
      const reach = own ?? (r.kind === "negation_before" ? settings.negationWordsBefore : settings.negationWordsAfter);
      (r.kind === "negation_before" ? lex.before : lex.after).push({ words, reach });
    } else if (words.length === 1) {
      if (r.kind === "list_word") lex.listWords.add(words[0]);
      else if (r.kind === "clause_break") lex.breaks.add(words[0]);
      else if (r.kind === "condition_before") lex.conditionBefore.add(words[0]);
      else if (r.kind === "condition_after") lex.conditionAfter.add(words[0]);
    }
  }
  return lex;
}

export type PhraseMatch = {
  phrase: WarningPhrase;
  /** The words as the person wrote them, cut out of the text. */
  quote: string;
  /** How many times the phrase is in the text. */
  times: number;
};

/** A stored phrase that is in the words but is denied there, so it is not reported as a warning sign. */
export type DeniedPhrase = { phrase: WarningPhrase; quote: string; deniedBy: string };

/** A sign that ends a part of a sentence. A single line break does not (a picture of an advertisement breaks lines anywhere). */
const PART_END = /[.,;:!?…|()[\]{}\u06d4\u060c\u061f\u061b\u2013\u2014]|\n\s*\n/;
/** How far a condition word ("if", "agar") is looked for in front of a phrase, in words. */
const CONDITION_REACH = 10;
const NUMBER = Symbol("number");
type Want = string | typeof NUMBER;

/** The words of a stored phrase; "{n}" becomes the place of a number. */
function phraseWords(phrase: WarningPhrase, lex: Lexicon): Want[] {
  const roman = phrase.language === "roman_urdu";
  const out: Want[] = [];
  phrase.phrase.split(/(\{n\})/i).forEach((part) => {
    if (/^\{n\}$/i.test(part)) { out.push(NUMBER); return; }
    for (const w of plainWords(part)) out.push(roman ? sameLoose(looseRoman(w), lex) : sameStrict(w, lex));
  });
  return out;
}
const sameStrict = (w: string, lex: Lexicon) => lex.strictSame.get(w) ?? w;
const sameLoose = (w: string, lex: Lexicon) => lex.looseSame.get(w) ?? w;

function isNumber(word: string, language: PhraseLanguage, lex: Lexicon): boolean {
  if (/^\d+$/.test(word)) return true;
  if (lex.numbers[language]?.has(word)) return true;
  return language === "roman_urdu" && lex.numbers.english.has(word); // Roman Urdu messages mix in English number words
}

/**
 * The stored phrases in the text: those to report (`found`) and those that are in the words but denied (`denied`).
 *
 * Finding. A phrase is found as whole words, next to one another and in order. Where one found phrase lies
 * inside a longer one, only the longer one is kept; where two phrases of the same kind share some of their
 * words ("only 3 seats" and "3 seats left"), only the longer (then the earlier) is kept, so the same words
 * are not counted twice.
 *
 * Denied. Parts of a sentence end at . , ; : ! ? ۔ ، ؟ brackets, long dashes and an empty line.
 * Words that belong to another found phrase are stepped over and are never read as a denial ("no interview,
 * visa guarantee": that "no" belongs to "no interview").
 *   - In front: a stored denial word ("no", "not", "never", "without", "bagair" ...) in the same part, with at
 *     most `negationWordsBefore` words between it and the phrase (a row may hold its own number), and no stored
 *     break word ("but", "hai" ...) between. "If" / "agar" in front of the phrase in that part makes it a
 *     condition, not a denial.
 *   - After: a stored denial word ("nahi", "نہیں", "is not" ...) in the same part with at most `negationWordsAfter`
 *     words between. If a stored word such as "to" / "warna" comes within two words after it ("nahi to" =
 *     otherwise), it is not a denial.
 *   - Joined: "no advance payment and token money", "advance aur token money nahi": two phrases joined by a
 *     stored list word ("and", "aur") share the denial of the one next to the denial word.
 * A phrase whose own words hold a denial word ("no interview", "interview nahi") is a phrase like any other.
 */
export function examineWording(text: string | null | undefined, phrases: readonly WarningPhrase[], settings: WordingSettings = NO_WORDING_SETTINGS): { found: PhraseMatch[]; denied: DeniedPhrase[] } {
  const words = wordTokens(text);
  if (words.length === 0 || !text) return { found: [], denied: [] };
  const lex = compile(settings);
  const strict = words.map((w) => w.word);
  const strictSame = strict.map((w) => sameStrict(w, lex));
  const looseSame = strict.map((w) => sameLoose(looseRoman(w), lex));
  const places = (list: string[]) => { const m = new Map<string, number[]>(); list.forEach((w, i) => { const at = m.get(w); if (at) at.push(i); else m.set(w, [i]); }); return m; };
  const placesStrict = places(strictSame), placesLoose = places(looseSame);
  type Hit = { phrase: WarningPhrase; from: number; to: number; denied: "before" | "after" | null; by: string };
  const hits: Hit[] = [];
  for (const phrase of [...phrases].sort((a, b) => a.id - b.id)) {
    const want = phraseWords(phrase, lex);
    if (want.length === 0 || want.every((w) => w === NUMBER)) continue;
    const roman = phrase.language === "roman_urdu";
    const have = roman ? looseSame : strictSame;
    // Only the places where the first plain word of the phrase stands are looked at (speed: NFR-01).
    const anchor = want.findIndex((w) => w !== NUMBER);
    for (const at of (roman ? placesLoose : placesStrict).get(want[anchor] as string) ?? []) {
      const i = at - anchor;
      if (i < 0 || i + want.length > have.length) continue;
      let same = true;
      for (let j = 0; j < want.length && same; j++) { const w = want[j]; same = w === NUMBER ? isNumber(strict[i + j], phrase.language, lex) : have[i + j] === w; }
      if (same) hits.push({ phrase, from: i, to: i + want.length, denied: null, by: "" });
    }
  }
  hits.sort((a, b) => b.to - b.from - (a.to - a.from) || a.from - b.from || a.phrase.id - b.phrase.id);
  const kept: Hit[] = [];
  for (const h of hits) {
    if (kept.some((k) => k.from <= h.from && h.to <= k.to)) continue; // inside a longer one
    if (kept.some((k) => k.phrase.category === h.phrase.category && h.from < k.to && k.from < h.to)) continue; // shares words with one of the same kind
    kept.push(h);
  }
  kept.sort((a, b) => a.from - b.from || a.to - b.to);

  const hasDeniers = lex.before.length > 0 || lex.after.length > 0;
  if (hasDeniers) {
    const owner: (Hit | null)[] = words.map(() => null);
    for (const h of kept) for (let i = h.from; i < h.to; i++) owner[i] = h;
    const partEnds = (left: number) => PART_END.test(text.slice(words[left].end, words[left + 1].start)); // between word `left` and the next
    const cut = (from: number, to: number) => text.slice(words[from].start, words[to - 1].end).replace(/\s+/g, " ").trim();
    const matchEndingAt = (d: Denier, end: number) => { const s = end - d.words.length + 1; if (s < 0) return false; for (let k = 0; k < d.words.length; k++) { if (owner[s + k] || strict[s + k] !== d.words[k] || (k > 0 && partEnds(s + k - 1))) return false; } return true; };
    const matchStartingAt = (d: Denier, start: number) => { if (start + d.words.length > strict.length) return false; for (let k = 0; k < d.words.length; k++) { if (owner[start + k] || strict[start + k] !== d.words[k] || (k > 0 && partEnds(start + k - 1))) return false; } return true; };
    const conditionInFront = (h: Hit) => { for (let i = h.from - 1, n = 0; i >= 0 && n < CONDITION_REACH; i--, n++) { if (partEnds(i)) return false; if (!owner[i] && lex.conditionBefore.has(strict[i])) return true; } return false; };
    const most = (list: Denier[]) => list.reduce((m, d) => Math.max(m, d.reach), 0);
    const mostBefore = most(lex.before), mostAfter = most(lex.after);

    for (const h of kept) {
      // In front of the phrase.
      let gap = 0;
      for (let i = h.from - 1; i >= 0 && gap <= mostBefore && !h.denied; i--) {
        if (partEnds(i)) break;
        if (owner[i]) continue; // words of another phrase: stepped over
        const d = lex.before.find((x) => gap <= x.reach && matchEndingAt(x, i));
        if (d) { if (!conditionInFront(h)) { h.denied = "before"; h.by = cut(i - d.words.length + 1, i + 1); } break; }
        if (lex.breaks.has(strict[i]) || lex.listWords.has(strict[i])) break;
        gap++;
      }
      if (h.denied) continue;
      // After the phrase.
      gap = 0;
      for (let j = h.to; j < strict.length && gap <= mostAfter; j++) {
        if (partEnds(j - 1)) break;
        if (owner[j]) continue;
        const d = lex.after.find((x) => gap <= x.reach && matchStartingAt(x, j));
        if (d) {
          const end = j + d.words.length; // first word after the denial
          let otherwise = false;
          for (let k = end; k < strict.length && k < end + 2 && !otherwise; k++) { if (partEnds(k - 1)) break; otherwise = lex.conditionAfter.has(strict[k]); }
          if (!otherwise && !conditionInFront(h)) { h.denied = "after"; h.by = cut(j, end); }
          break;
        }
        if (lex.breaks.has(strict[j]) || lex.listWords.has(strict[j])) break;
        gap++;
      }
    }
    // Two phrases joined by a list word share a denial.
    const joinedLeft = (h: Hit): Hit | null => { const i = h.from - 1; if (i < 1 || partEnds(i) || partEnds(i - 1) || owner[i] || !lex.listWords.has(strict[i])) return null; const o = owner[i - 1]; return o && o.to === i ? o : null; };
    for (const h of kept) { const left = joinedLeft(h); if (!h.denied && left?.denied === "before") { h.denied = "before"; h.by = left.by; } }
    for (const h of [...kept].reverse()) { if (h.denied) continue; const right = kept.find((r) => joinedLeft(r) === h); if (right?.denied === "after") { h.denied = "after"; h.by = right.by; } }
  }

  const byPhrase = new Map<number, PhraseMatch>();
  const denied: DeniedPhrase[] = [];
  for (const h of kept) {
    const quote = text.slice(words[h.from].start, words[h.to - 1].end).replace(/\s+/g, " ").trim();
    if (h.denied) { denied.push({ phrase: h.phrase, quote, deniedBy: h.by }); continue; }
    const found = byPhrase.get(h.phrase.id);
    if (found) found.times++;
    else byPhrase.set(h.phrase.id, { phrase: h.phrase, quote, times: 1 });
  }
  return { found: [...byPhrase.values()], denied };
}

/**
 * The stored phrases found in the text and not denied there, in the order in which they first come in the text.
 * Without `settings` the phrases are compared as they stand and nothing is taken as denied.
 */
export function findPhrases(text: string | null | undefined, phrases: readonly WarningPhrase[], settings: WordingSettings = NO_WORDING_SETTINGS): PhraseMatch[] {
  return examineWording(text, phrases, settings).found;
}

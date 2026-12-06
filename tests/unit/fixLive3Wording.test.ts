/**
 * Fix round after the live test of 6 December 2026, problem 3: warning wording (FR-39, NFR-16, NFR-20).
 *   - every wording the live test showed as missed is now found;
 *   - a phrase that the offer denies is not reported ("There is no visa guarantee from anyone");
 *   - other spellings, number words and the number mark {n} come from stored rows (table word_rule);
 *   - the 60 phrases of Increment 3 are found exactly as before;
 *   - ordinary, harmless sentences raise nothing.
 * The phrases, the word rules and the two reach settings are read from the migration files, so these
 * cases use the very values the system starts with.
 */
import { describe, expect } from "vitest";
import { runCheck } from "@/engine";
import type { VerdictSettings } from "@/domain/types";
import { examineWording, findPhrases, wordingSettingsFrom, type WordRule, type WordingSettings } from "@/domain/wording";
import { BOTH_SOURCES, fakeData, licence, offer, SHIPPED_SETTINGS, TODAY } from "../support/fakeData";
import { phrase, PHRASES_OF_FIX_ROUND, PHRASES_OF_INCREMENT_3, SHIPPED_PHRASES, SHIPPED_WORD_RULE_DATA, SHIPPED_WORD_RULES, SHIPPED_WORDING, SHIPPED_WORDING_RULES } from "../support/phrases";
import { tc } from "../support/tc";

const look = (text: string, list = SHIPPED_PHRASES, settings: WordingSettings = SHIPPED_WORDING) => examineWording(text, list, settings);
const found = (text: string, list = SHIPPED_PHRASES, settings: WordingSettings = SHIPPED_WORDING) => look(text, list, settings).found.map((m) => m.phrase.phrase);
const quotes = (text: string) => look(text).found.map((m) => m.quote);
const denied = (text: string) => look(text).denied.map((m) => m.phrase.phrase);
const show = (text: string) => { const r = look(text); return `found: ${r.found.map((m) => `"${m.quote}" (stored as "${m.phrase.phrase}", ${m.phrase.category})`).join("; ") || "none"}; denied: ${r.denied.map((d) => `"${d.quote}" by "${d.deniedBy}"`).join("; ") || "none"}`; };
const pad = (n: number) => String(n).padStart(2, "0");

describe("Fix round, problem 3: wordings the live test showed as missed (FR-39)", () => {
  // [words exactly as in the live-test record, the words that must be quoted back, kind of phrase]
  const MISSED: [string, string, string, string][] = [
    ["Roman Urdu, round 1 live and L3-W06", "Sirf 3 seats baqi hain", "Sirf 3 seats baqi", "pressure"],
    ["Roman Urdu, round 1 live and L3-W06", "aaj hi paise bhej do", "aaj hi paise", "pressure"],
    ["Roman Urdu spellings, L3-W07", "Wiza paka hai", "Wiza paka", "promise"],
    ["Roman Urdu spellings, L3-W07", "garanti hai", "garanti hai", "promise"],
    ["Roman Urdu spellings, L3-W07", "Intarview nahin hoga", "Intarview nahin", "no_process"],
    ["Roman Urdu spellings, L3-W07", "Jaldi karo", "Jaldi karo", "pressure"],
    ["Roman Urdu spellings, L3-W07", "seats khatam ho rahi hain", "seats khatam", "pressure"],
    ["Roman Urdu spellings, L3-W07 (was already found)", "Paisay pehlay bhejo", "Paisay pehlay", "money_first"],
    ["Roman Urdu spellings, L3-W07", "Advance dena hoga", "Advance dena", "money_first"],
    ["Urdu, L3-W10", "ویزا کنفرم ہے", "ویزا کنفرم ہے", "promise"],
    ["Urdu, L3-W10", "سو فیصد ضمانت", "سو فیصد ضمانت", "promise"],
    ["Urdu, L3-W10", "انٹرویو کی ضرورت نہیں", "انٹرویو کی ضرورت نہیں", "no_process"],
    ["Urdu, L3-W10", "صرف تین سیٹیں باقی ہیں", "صرف تین سیٹیں باقی", "pressure"],
    ["Urdu, L3-W10", "آج ہی پیسے بھیج دیں", "آج ہی پیسے", "pressure"],
    ["Urdu, L3-W10", "پہلے پیسے دیں", "پہلے پیسے", "money_first"],
    ["English, L3-W12", "Confirmed visa in 15 days", "Confirmed visa", "promise"],
    ["English, L3-W12", "Job is 100% confirmed", "100% confirmed", "promise"],
    ["English, L3-W12", "No experience needed, no test", "no test", "no_process"],
    ["English, L3-W12", "Hurry up, only 5 seats left", "only 5 seats left", "pressure"],
    ["English, L3-W12", "Deposit the amount now to book your seat", "Deposit the amount now", "pressure"],
    ["English, L3-W12", "Pay half now and half after visa", "half now and half after", "money_first"],
    ["English, task list", "only 5 seats left", "only 5 seats left", "pressure"],
  ];
  MISSED.forEach(([where, text, quote, category], i) => {
    tc({ id: `UT-FL3-${pad(i + 1)}`, req: ["FR-39"], level: "Unit", technique: "Requirements-based", title: `missed in the live test, now found: "${text}"`, input: `${where}: words "${text}", alone`, expected: `found; the worker is shown his own words "${quote}"; kind of phrase: ${category}` }, (t) => {
      const r = look(text);
      t.actual(show(text));
      expect(r.found.length).toBeGreaterThan(0);
      const hit = r.found.find((m) => m.quote === quote);
      expect(hit, `quote "${quote}"`).toBeTruthy();
      expect(hit!.phrase.category).toBe(category);
      expect(hit!.phrase.explanation.length).toBeGreaterThan(20);
    });
  });

  const WHOLE: [string, string, string, number][] = [
    ["UT-FL3-23", "the Roman Urdu chat of round 1 (L3-W05)", "Visa pakka hai 100% guarantee. Interview nahi hoga. Sirf 3 seats baqi hain, aaj hi paise bhej do. Pehle paise, phir visa", 6],
    ["UT-FL3-24", "the Roman Urdu spellings (L3-W07)", "Wiza paka hai, garanti hai. Intarview nahin hoga. Jaldi karo, seats khatam ho rahi hain. Paisay pehlay bhejo. Advance dena hoga.", 7],
    ["UT-FL3-25", "the Urdu wordings (L3-W10)", "ویزا کنفرم ہے، سو فیصد ضمانت۔ انٹرویو کی ضرورت نہیں۔ صرف تین سیٹیں باقی ہیں۔ آج ہی پیسے بھیج دیں۔ پہلے پیسے دیں۔", 6],
    ["UT-FL3-26", "the English wordings (L3-W12)", "Confirmed visa in 15 days. Job is 100% confirmed. No experience needed, no test. Hurry up, only 5 seats left. Deposit the amount now to book your seat. Pay half now and half after visa.", 6],
  ];
  for (const [id, name, text, sentences] of WHOLE) {
    tc({ id, req: ["FR-39"], level: "Unit", technique: "Use-case / scenario", title: `the whole text of the live test: ${name}`, input: `"${text}"`, expected: `at least ${sentences} findings (one for each sentence or more), nothing denied` }, (t) => {
      const r = look(text);
      t.actual(show(text));
      expect(r.found.length).toBeGreaterThanOrEqual(sentences);
      expect(r.denied).toEqual([]);
    });
  }
});

describe("Fix round, problem 3: a phrase that the offer denies is not reported (FR-39, NFR-20)", () => {
  tc({ id: "UT-FL3-27", req: ["FR-39"], level: "Unit", technique: "Requirements-based", title: "the false alarm of the live test (D-L13, L3-W14) is no longer raised", input: `"There is no visa guarantee from anyone; an interview is needed. Unlimited seats."`, expected: `nothing found; "visa guarantee" listed as denied by "no"; "Unlimited seats" still not taken for "limited seats"` }, (t) => {
    const text = "There is no visa guarantee from anyone; an interview is needed. Unlimited seats.";
    const r = look(text);
    t.actual(show(text));
    expect(r.found).toEqual([]);
    expect(r.denied.map((d) => [d.phrase.phrase, d.quote, d.deniedBy])).toEqual([["visa guarantee", "visa guarantee", "no"]]);
  });

  // Decision table: [title, text, phrases found, phrases denied]
  const TABLE: [string, string, string[], string[]][] = [
    ["English, each denial word in front", "We do not give any visa guarantee. We never promise a guaranteed job. Work without advance payment. We cannot give a job guarantee. Nobody can give a visa guarantee. We don't take token money. Beware of anyone who offers a 100% visa guarantee", [], ["visa guarantee", "guaranteed job", "advance payment", "job guarantee", "visa guarantee", "token money", "100% visa guarantee"]],
    ["a denial in one sentence does not reach the next", "no visa guarantee? we give 100% visa guarantee", ["100% visa guarantee"], ["visa guarantee"]],
    ["a comma ends the reach", "No fee, visa guarantee for all", ["visa guarantee"], []],
    ["a phrase whose own words hold the denial word is still found", "No interview. Interview nahi hoga. بغیر انٹرویو۔ Without medical.", ["no interview", "interview nahi", "بغیر انٹرویو", "without medical"], []],
    ["the \"no\" of one phrase does not deny the next phrase", "no interview visa guarantee", ["no interview", "visa guarantee"], []],
    ["a list of denied phrases joined by \"and\" / \"or\"", "We do not take advance payment and token money. No visa or job guarantee", [], ["advance payment", "token money", "job guarantee"]],
    ["\"and\" ends the reach when what stands before it is not a denied phrase", "no hidden charges and 100% visa guarantee", ["100% visa guarantee"], []],
    ["\"but\" ends the reach", "not cheap but visa guarantee", ["visa guarantee"], []],
    ["\"if\" makes a condition, not a denial", "If you do not pay today the seat goes to another person", ["pay today"], []],
    ["Roman Urdu, denial after the phrase", "Visa ki guarantee nahi hai. Advance payment nahin lete. Token money mat dein. Visa pakka nhi", [], ["visa ki guarantee", "advance payment", "token money", "visa pakka"]],
    ["Roman Urdu, \"koi ... nahi\"", "koi advance payment nahi, koi token money nahi", [], ["advance payment", "token money"]],
    ["Roman Urdu, \"bagair\" / \"bina\" in front", "bagair advance payment ke kaam, bina token money", [], ["advance payment", "token money"]],
    ["Roman Urdu, \"nahi to\" means otherwise: still found", "Jaldi karein nahi to seats khatam", ["jaldi karein", "seats khatam"], []],
    ["Roman Urdu, the statement ends at \"hai\": a later \"nahi\" does not deny it", "visa pakka hai fikar nahi karein", ["visa pakka"], []],
    ["Roman Urdu, the \"nahi\" of another phrase does not deny", "visa pakka interview nahi hoga", ["visa pakka", "interview nahi"], []],
    ["Roman Urdu, joined by \"aur\" with one denial after", "advance payment aur token money nahi lete", [], ["advance payment", "token money"]],
    ["Urdu, denial after the phrase", "ویزا کی گارنٹی نہیں ہے۔ ایڈوانس رقم نہیں لی جاتی۔ پہلے رقم مت دیں", [], ["ویزا کی گارنٹی", "ایڈوانس رقم", "پہلے رقم"]],
    ["Urdu, \"بغیر\" in front, and a phrase with its own denial", "بغیر ایڈوانس رقم کے۔ انٹرویو نہیں ہوگا", ["انٹرویو نہیں"], ["ایڈوانس رقم"]],
    ["Urdu, the statement ends at \"ہے\"", "ویزا پکا ہے فکر نہیں کریں", ["ویزا پکا"], []],
    ["English, denial after the phrase", "Advance payment is not required. Token money not needed.", [], ["advance payment", "token money"]],
  ];
  TABLE.forEach(([title, text, wantFound, wantDenied], i) => {
    tc({ id: `UT-FL3-${pad(28 + i)}`, req: ["FR-39"], level: "Unit", technique: "Decision table", title: `denial: ${title}`, input: `"${text}"`, expected: `found: ${wantFound.join(", ") || "none"}; denied: ${wantDenied.join(", ") || "none"}` }, (t) => {
      t.actual(show(text));
      expect(found(text)).toEqual(wantFound);
      expect(denied(text)).toEqual(wantDenied);
    });
  });

  tc({ id: "UT-FL3-48", req: ["FR-39", "NFR-16"], level: "Unit", technique: "Boundary value analysis", title: "the reach of a denial word in front is the stored number of words between", input: `stored reach ${SHIPPED_WORDING.negationWordsBefore}: "no" followed by 0, 1, ... 6 other words and then "visa guarantee"; the same with the reach set to 0 and to 2`, expected: `with the stored reach: denied up to ${SHIPPED_WORDING.negationWordsBefore} words between, found from ${SHIPPED_WORDING.negationWordsBefore + 1}; with reach 0: denied only with no word between; with reach 2: denied up to 2` }, (t) => {
    const filler = ["agent", "here", "ever", "gives", "any", "real"];
    const deniedUpTo = (settings: WordingSettings) => { let last = -1; for (let n = 0; n <= 6; n++) { const text = `no ${filler.slice(0, n).join(" ")} visa guarantee`; if (found(text, SHIPPED_PHRASES, settings).length === 0) last = n; else break; } return last; };
    const got = [deniedUpTo(SHIPPED_WORDING), deniedUpTo({ ...SHIPPED_WORDING, negationWordsBefore: 0 }), deniedUpTo({ ...SHIPPED_WORDING, negationWordsBefore: 2 })];
    t.actual(`denied up to ${got[0]} words between with the stored reach, up to ${got[1]} with reach 0, up to ${got[2]} with reach 2`);
    expect(got).toEqual([SHIPPED_WORDING.negationWordsBefore, 0, 2]);
    expect(found(`no ${filler.slice(0, SHIPPED_WORDING.negationWordsBefore + 1).join(" ")} visa guarantee`)).toEqual(["visa guarantee"]);
  });

  tc({ id: "UT-FL3-49", req: ["FR-39", "NFR-16"], level: "Unit", technique: "Boundary value analysis", title: "the reach of a denial word after the phrase, and a row with its own reach", input: `stored reach after ${SHIPPED_WORDING.negationWordsAfter}: "visa ki guarantee" + 0 to 4 words + "nahi"; and "na" (own reach 0) straight after and one word after`, expected: `"nahi": denied up to ${SHIPPED_WORDING.negationWordsAfter} words between, found from ${SHIPPED_WORDING.negationWordsAfter + 1}; "na": denied straight after, found with one word between` }, (t) => {
    const filler = ["hum", "kabhi", "bilkul", "yahan"];
    let last = -1;
    for (let n = 0; n <= 4; n++) { if (found(`visa ki guarantee ${filler.slice(0, n).join(" ")} nahi`).length === 0) last = n; else break; }
    const na = [found("visa ki guarantee na samjhein"), found("visa ki guarantee bilkul na samjhein")];
    t.actual(`"nahi" denies up to ${last} words between; "na" straight after: ${na[0].join(", ") || "denied"}; "na" one word after: ${na[1].join(", ") || "denied"}`);
    expect(last).toBe(SHIPPED_WORDING.negationWordsAfter);
    expect(na).toEqual([[], ["visa ki guarantee"]]);
  });

  tc({ id: "UT-FL3-50", req: ["FR-39", "NFR-16"], level: "Unit", technique: "Equivalence partitioning", title: "the denial words are stored rows: without the rows nothing is taken as denied; one row switched off stops only that word", input: `"There is no visa guarantee" and "We never give a visa guarantee" with (a) the shipped rows, (b) no rows at all, (c) the shipped rows without the row "no"`, expected: "(a) both denied; (b) both found; (c) the first found, the second denied" }, (t) => {
    const a = "There is no visa guarantee", b = "We never give a visa guarantee";
    const withoutNo: WordingSettings = { ...SHIPPED_WORDING, rules: SHIPPED_WORD_RULES.filter((r) => !(r.kind === "negation_before" && r.word === "no")) };
    const none: WordingSettings = { rules: [], negationWordsBefore: 4, negationWordsAfter: 2 };
    const got = [[found(a).length, found(b).length], [found(a, SHIPPED_PHRASES, none).length, found(b, SHIPPED_PHRASES, none).length], [found(a, SHIPPED_PHRASES, withoutNo).length, found(b, SHIPPED_PHRASES, withoutNo).length]];
    t.actual(`findings (first, second): shipped rows ${got[0]}; no rows ${got[1]}; without "no" ${got[2]}`);
    expect(got).toEqual([[0, 0], [1, 1], [1, 0]]);
  });

  tc({ id: "UT-FL3-51", req: ["FR-39"], level: "Unit", technique: "Boundary value analysis", title: "a line break inside a sentence does not end the reach; an empty line does", input: `"There is no\\nvisa guarantee" (a picture of an advertisement breaks lines anywhere) and "Fee: no\\n\\nvisa guarantee"`, expected: "first: denied; second: found" }, (t) => {
    const got = [found("There is no\nvisa guarantee"), found("Fee: no\n\nvisa guarantee")];
    t.actual(JSON.stringify(got));
    expect(got).toEqual([[], ["visa guarantee"]]);
  });
});

describe("Fix round, problem 3: the number mark {n}, stored number words and stored spellings (FR-39, NFR-16)", () => {
  const NUMBERS: [string, string, boolean][] = [
    ["Western digits", "only 5 seats left", true], ["two digits", "only 12 seats left", true], ["English number word", "only five seats left", true],
    ["English word ten (last stored)", "only ten seats left", true], ["eleven is not stored", "only eleven seats left", false], ["no number at all", "only seats left", false],
    ["a word that is not a number", "only good seats left", false],
    ["Roman Urdu with digits", "sirf 3 seats baqi hain", true], ["Roman Urdu number word", "sirf teen seats baqi hain", true], ["Roman Urdu, other spelling of the number", "sirf paanch seats baqi", true],
    ["Roman Urdu with an English number word", "sirf five seats baqi", true], ["Roman Urdu, Urdu digits", "sirf ۳ seats baqi", true],
    ["Urdu with a number word", "صرف تین سیٹیں باقی ہیں", true], ["Urdu with Urdu digits", "صرف ۳ سیٹیں باقی ہیں", true], ["Urdu with Arabic digits", "صرف ٣ سیٹیں باقی ہیں", true], ["Urdu with Western digits", "صرف 3 سیٹیں باقی", true],
    ["Urdu word ten", "صرف دس سیٹیں باقی", true], ["an English number word does not fill an Urdu phrase", "صرف five سیٹیں باقی", false],
    ["percent with a number", "50% advance", true], ["percent with another number", "Pay 30 percent advance", true],
  ];
  NUMBERS.forEach(([title, text, want], i) => {
    tc({ id: `UT-FL3-${pad(52 + i)}`, req: ["FR-39", "NFR-16"], level: "Unit", technique: i === 3 || i === 4 || i === 16 ? "Boundary value analysis" : "Equivalence partitioning", title: `number form: ${title}`, input: `"${text}"`, expected: want ? "found by a phrase with the number mark {n}" : "not found" }, (t) => {
      const r = look(text).found.filter((m) => m.phrase.phrase.includes("{n}"));
      t.actual(show(text));
      expect(r.length > 0).toBe(want);
    });
  });

  // One spelling family for each line: every spelling must give the same finding as the first.
  const FAMILIES: [string, string, string[]][] = [
    ["paise (money)", "aaj hi paise", ["aaj hi paise bhej do", "aaj hi paisay bhej do", "aaj hi pese bhej do", "aaj hi paisa bhej do", "aj hi paisey bhejo", "aaj hi raqam bhej dein", "aaj hi payment kar dein"]],
    ["pehle (first)", "pehle paise", ["pehle paise", "pehlay paisay", "pehly pese", "pahle paisa", "phle paise", "pehle payment"]],
    ["seats and baqi (left)", "sirf {n} seats baqi", ["sirf 3 seats baqi", "sirf 3 seat baqi", "sirf 3 seatein baqi", "sirf 3 seaten baki", "srf 3 seats baaqi", "siraf 3 seats baqee"]],
    ["jaldi (quickly)", "jaldi karein", ["jaldi karein", "jldi karein", "jaldee karen", "juldi karain", "jaldi kren"]],
    ["bhej (send)", "abhi paise bhej", ["abhi paise bhej do", "abhi paise bhejo", "abi paisay bhejen", "abhi paise bhaij dein", "abhi pese bhejein"]],
    ["guarantee", "visa ki guarantee", ["visa ki guarantee", "visa ki garanti", "visa ki guaranty", "wiza ki garantee", "viza ki gaurantee", "visa ki zamanat"]],
    ["visa and pakka (certain)", "visa pakka", ["visa pakka", "wiza paka", "viza pacca", "veeza pukka"]],
    ["interview and nahi (not)", "interview nahi", ["interview nahi", "intarview nahin", "intervew nahee", "interveiw nhi", "intrview nahe"]],
    ["medical", "bagair medical", ["bagair medical", "baghair medikal", "bagher madical"]],
    ["advance and karwain (deposit)", "advance jama karwain", ["advance jama karwain", "advanse jama karwaen", "edvance jamma karwayen", "advans jma krwain"]],
    ["akhri mauqa (last chance)", "akhri mauqa", ["akhri mauqa", "aakhri moka", "akhiri mauka", "aakhiri moqa"]],
    ["mehdood (limited)", "mehdood seats", ["mehdood seats", "mahdood seats", "mehdud seat"]],
    ["adhe (half)", "adhe paise pehle", ["adhe paise pehle", "aadhe paisay pehlay", "adha paisa pehle", "half payment pehle"]],
    ["English guarantee", "visa guarantee", ["visa guarantee", "visa guaranty", "viza garantee", "visa gaurantee", "visas guarentee"]],
    ["English seats", "limited seats", ["limited seats", "limited seat", "limited vacancies", "limited slots"]],
    ["Urdu guarantee", "ویزا کی گارنٹی", ["ویزا کی گارنٹی", "ویزا کی گارینٹی", "ویزہ کی ضمانت", "ویزے کی گارنٹی"]],
    ["Urdu money", "پہلے رقم", ["پہلے رقم", "پہلے پیسے", "پہلے پیسہ", "پہلے پیمنٹ"]],
    ["Urdu seats", "محدود سیٹیں", ["محدود سیٹیں", "محدود سیٹس", "محدود نشستیں"]],
    ["Urdu send", "ابھی رقم بھیج", ["ابھی رقم بھیج دیں", "ابھی پیسے بھیجیں", "ابھی رقم بھیجو", "ابھی پیسے بھجوائیں"]],
  ];
  FAMILIES.forEach(([family, stored, texts], i) => {
    tc({ id: `UT-FL3-${pad(72 + i)}`, req: ["FR-39", "NFR-16"], level: "Unit", technique: "Equivalence partitioning", title: `spellings of ${family} all give the stored phrase "${stored}"`, input: texts.map((x) => `"${x}"`).join(", "), expected: `each of the ${texts.length} found as "${stored}", quoted as written` }, (t) => {
      const got = texts.map((x) => look(x).found.map((m) => m.phrase.phrase));
      const missed = texts.filter((_, k) => !got[k].includes(stored));
      t.actual(`${texts.length - missed.length} of ${texts.length} found as "${stored}"${missed.length ? `; not found: ${missed.join(", ")}` : ""}`);
      expect(missed).toEqual([]);
      expect(look(texts[1]).found.find((m) => m.phrase.phrase === stored)!.quote.length).toBeGreaterThan(0);
    });
  });

  tc({ id: "UT-FL3-91", req: ["FR-39", "NFR-16"], level: "Unit", technique: "Equivalence partitioning", title: "the spellings are stored rows: without the rows only the stored spelling is found", input: `"wiza paka hai, garanti hai" and "صرف تین سیٹیں باقی، پہلے پیسے" with the shipped rows and with no rows`, expected: "with the rows: 4 findings; with no rows: none" }, (t) => {
    const texts = ["wiza paka hai, garanti hai", "صرف تین سیٹیں باقی، پہلے پیسے"];
    const withRows = texts.map((x) => found(x).length), without = texts.map((x) => findPhrases(x, SHIPPED_PHRASES).length);
    t.actual(`with the rows: ${withRows}; without: ${without}`);
    expect(withRows).toEqual([2, 2]);
    expect(without).toEqual([0, 0]);
  });

  tc({ id: "UT-FL3-92", req: ["FR-39", "NFR-16"], level: "Unit", technique: "Equivalence partitioning", title: "a new phrase with the number mark and a new spelling row work with no change to the program", input: `a phrase "visa in {n} days" given to the check, and a row: "dino" counts as "days"; words "Visa in 7 days", "visa in seven dino", "visa in days"`, expected: "the first two found, the third not" }, (t) => {
    const list = [phrase("visa in {n} days", "english", "promise")];
    const rules: WordRule[] = [...SHIPPED_WORD_RULES, { kind: "same_word", language: "english", word: "dino", standsFor: "days" }];
    const s: WordingSettings = { ...SHIPPED_WORDING, rules };
    const got = ["Visa in 7 days", "visa in seven dino", "visa in days"].map((x) => look(x, list, s).found.map((m) => m.quote));
    t.actual(JSON.stringify(got));
    expect(got).toEqual([["Visa in 7 days"], ["visa in seven dino"], []]);
  });

  tc({ id: "UT-FL3-93", req: ["FR-39"], level: "Unit", technique: "Equivalence partitioning", title: "Urdu and Arabic letter forms, joiners, small marks and the stretching line in the new phrases", input: "the new Urdu phrases typed with Arabic yeh and kaf, with a zero-width joiner inside a word, with zer/zabar marks, with the stretching line, and with Arabic-Indic digits", expected: "all found" }, (t) => {
    const texts = ["صرف تين سيٹيں باقي ہيں", "آج ہی پیس\u200dے بھیج دیں", "وِیزا کَنفرم ہے", "ویزا کنفـــرم ہے", "انٹرويو كي ضرورت نہيں", "صرف ٣ سیٹیں باقی", "آج\u200c ہی رقم بھیج دیں"];
    const got = texts.map((x) => found(x).length);
    t.actual(texts.map((x, i) => `${JSON.stringify(x)}: ${got[i]}`).join("; "));
    expect(got.every((n) => n >= 1)).toBe(true);
  });

  tc({ id: "UT-FL3-94", req: ["FR-39"], level: "Unit", technique: "Decision table", title: "two stored phrases of the same kind that share words are reported once; of different kinds, both", input: `"only 5 seats left" (holds "only {n} seats left" and "{n} seats left"), "pay half now and half after visa" (holds "pay half now" and "half now and half after"), "pay today, limited seats", "advance payment today only"`, expected: "one finding, one finding, one finding (the longer phrase), two findings (money first and hurry)" }, (t) => {
    const got = ["only 5 seats left", "pay half now and half after visa", "pay today, limited seats", "advance payment today only"].map((x) => quotes(x));
    t.actual(JSON.stringify(got));
    expect(got.map((g) => g.length)).toEqual([1, 1, 1, 2]);
    expect(got[2]).toEqual(["pay today, limited seats"]);
  });
});

describe("Fix round, problem 3: nothing that was found is lost, and harmless words raise nothing (FR-39, NFR-17)", () => {
  tc({ id: "UT-FL3-95", req: ["FR-39", "NFR-17"], level: "Unit", technique: "Requirements-based", title: "all 60 phrases of Increment 3 are still found, each alone and each inside a sentence", input: `each of the ${PHRASES_OF_INCREMENT_3.length} phrases of migration 0005 (a) alone and (b) inside "Hello dear, <phrase> thank you", against the whole list of ${SHIPPED_PHRASES.length} with the stored word rules`, expected: `${PHRASES_OF_INCREMENT_3.length} of ${PHRASES_OF_INCREMENT_3.length} found both ways, each with its own kind of phrase and quoted as written` }, (t) => {
    const lost: string[] = [];
    for (const p of PHRASES_OF_INCREMENT_3) {
      for (const text of [p.phrase, `Hello dear, ${p.phrase} thank you`]) {
        const r = look(text).found;
        if (!(r.length === 1 && r[0].phrase.category === p.category && r[0].quote === p.phrase)) lost.push(`${p.phrase} -> ${r.map((m) => m.phrase.phrase).join("+") || "nothing"}`);
      }
    }
    t.actual(`${PHRASES_OF_INCREMENT_3.length} phrases, ${PHRASES_OF_INCREMENT_3.length * 2} texts; not found as before: ${lost.join("; ") || "none"}`);
    expect(PHRASES_OF_INCREMENT_3.length).toBe(60);
    expect(lost).toEqual([]);
  });

  tc({ id: "UT-FL3-96", req: ["FR-39", "NFR-17"], level: "Unit", technique: "Requirements-based", title: "every added phrase is found when written as stored", input: `each of the ${PHRASES_OF_FIX_ROUND.length} phrases added by migration 0008, written alone ({n} written as 3)`, expected: "every one found, with its own kind" }, (t) => {
    const lost = PHRASES_OF_FIX_ROUND.filter((p) => !look(p.phrase.replace(/\{n\}/g, "3")).found.some((m) => m.phrase.category === p.category)).map((p) => p.phrase);
    t.actual(`${PHRASES_OF_FIX_ROUND.length - lost.length} of ${PHRASES_OF_FIX_ROUND.length} found; not found: ${lost.join(", ") || "none"}`);
    expect(lost).toEqual([]);
  });

  const HARMLESS: string[] = [
    // English
    "Interview will be held on Monday at our office.",
    "Visa fee is paid by the employer.",
    "Medical test at an approved centre is required.",
    "Bring your passport, CNIC and experience certificates.",
    "The company needs 20 drivers and 10 cooks for Riyadh.",
    "Salary 1500 Riyal with free food and accommodation.",
    "Payment only into the company bank account, against a receipt.",
    "Fees as per Bureau rules. Permission number 4768808.",
    "We are a licensed overseas employment promoter, licence 0008 / RWP.",
    "There is no visa guarantee from anyone.",
    "We do not ask for any advance payment or token money.",
    "No agent can promise a job; the employer decides after the interview.",
    "Trade test and interview are required for every candidate.",
    "Contract is for two years; ticket is provided by the company.",
    "Only 20 seats are approved by the Bureau for this demand.",
    "Pay after your visa is stamped and you have seen the permission number.",
    "Pay the first instalment after the visa, into the company account.",
    "We will book your seat on the flight after the interview.",
    "Do not pay now; pay only against a receipt.",
    "Your visa will be confirmed by the embassy after the medical.",
    // Roman Urdu
    "Interview Monday ko hamare office mein hoga.",
    "Medical approved centre se hoga.",
    "Fees Bureau ke rules ke mutabiq, sirf company ke bank account mein.",
    "Visa ki koi guarantee nahi hoti, employer faisla karta hai.",
    "Koi advance payment nahi li jati.",
    "Pehle permission number check karein, phir fees jama karwain.",
    "Passport aur shanakhti card sath layein.",
    "Company ko 20 driver aur 10 cook chahiye.",
    "Tankhwah 1500 riyal, khana aur rihaish company ki taraf se.",
    "Raseed zaroor lein aur licence number check karein.",
    "Visa lagne ke baad ticket company degi.",
    // Urdu
    "انٹرویو پیر کو ہمارے دفتر میں ہوگا۔",
    "میڈیکل منظور شدہ سینٹر سے ہوگا۔",
    "فیس بیورو کے قواعد کے مطابق صرف کمپنی کے بینک اکاؤنٹ میں جمع ہوگی۔",
    "ویزا کی کوئی گارنٹی نہیں ہوتی۔",
    "کوئی ایڈوانس رقم نہیں لی جاتی۔",
    "پاسپورٹ اور شناختی کارڈ ساتھ لائیں۔",
    "کمپنی کو بیس ڈرائیور اور دس باورچی درکار ہیں۔",
    "تنخواہ 1500 ریال، کھانا اور رہائش کمپنی کی طرف سے۔",
    "رسید ضرور لیں اور لائسنس نمبر چیک کریں۔",
    "پہلے اجازت نامہ نمبر چیک کریں پھر فیس جمع کروائیں۔",
    "ٹریڈ ٹیسٹ اور انٹرویو ہر امیدوار کے لیے ضروری ہیں۔",
  ];
  tc({ id: "UT-FL3-97", req: ["FR-39", "NFR-20"], level: "Unit", technique: "Equivalence partitioning", title: "ordinary, harmless offer sentences raise no warning", input: `${HARMLESS.length} sentences (20 English, 11 Roman Urdu, 11 Urdu) such as "Interview will be held on Monday", "Visa fee is paid by the employer", "Medical test at an approved centre", each checked alone against the ${SHIPPED_PHRASES.length} phrases with the stored word rules`, expected: "0 of them flagged" }, (t) => {
    const flagged = HARMLESS.filter((x) => found(x).length > 0).map((x) => `${x} -> ${found(x).join("+")}`);
    t.actual(`${flagged.length} of ${HARMLESS.length} flagged${flagged.length ? `: ${flagged.join(" | ")}` : ""}`);
    expect(HARMLESS.length).toBeGreaterThanOrEqual(30);
    expect(flagged).toEqual([]);
  });

  tc({ id: "UT-FL3-98", req: ["FR-39", "NFR-05"], level: "Unit", technique: "Requirements-based", title: "the same words always give the same answer, whatever the order of the stored rows", input: "one text in three scripts with found and denied phrases, examined 50 times, the phrases and the word rules in stored order and in reverse order by turns", expected: "50 of 50 answers equal" }, (t) => {
    const text = "100% visa guarantee, sirf 3 seats baqi hain. There is no advance payment. آج ہی پیسے بھیج دیں۔ Token money nahi lete.";
    const first = JSON.stringify(look(text));
    let equal = 0;
    for (let i = 0; i < 50; i++) if (JSON.stringify(look(text, i % 2 ? [...SHIPPED_PHRASES].reverse() : SHIPPED_PHRASES, i % 2 ? { ...SHIPPED_WORDING, rules: [...SHIPPED_WORD_RULES].reverse() } : SHIPPED_WORDING)) === first) equal++;
    t.actual(`${equal} of 50 equal; ${show(text)}`);
    expect(equal).toBe(50);
    expect(look(text).found.length).toBe(3);
    expect(look(text).denied.length).toBe(2);
  });

  tc({ id: "UT-FL3-99", req: ["FR-39", "NFR-17"], level: "Unit", technique: "Inspection", title: "the added rows as shipped", input: "the rows of warning_phrase and word_rule in migration 0008", expected: "every added phrase has words and one of the four stored explanations; no phrase is written twice in its plain form within one language (old and new together); every same-word row is one word for one word; every row's own reach is a whole number; no explanation uses the words safe, guarantee, fraud, scam, criminal, cheat, fake or genuine" }, (t) => {
    const explanations = new Set(PHRASES_OF_INCREMENT_3.map((p) => p.explanation));
    const strange = PHRASES_OF_FIX_ROUND.filter((p) => !explanations.has(p.explanation) || /\b(safe|safely|guarantee\w*|fraud\w*|scam\w*|criminal\w*|cheat\w*|fake\w*|genuine)\b/i.test(p.explanation)).map((p) => p.phrase);
    const seen = new Set<string>(), twice: string[] = [];
    for (const p of SHIPPED_PHRASES) { const k = `${p.language}:${p.phrase.toLowerCase().replace(/\s+/g, " ")}`; if (seen.has(k)) twice.push(p.phrase); seen.add(k); }
    const badSame = SHIPPED_WORD_RULES.filter((r) => r.kind === "same_word" && (/\s/.test(r.word.trim()) || !r.standsFor || /\s/.test(r.standsFor.trim()))).map((r) => r.word);
    const badReach = SHIPPED_WORD_RULES.filter((r) => r.kind.startsWith("negation_") && r.standsFor !== null && !/^\d+$/.test(r.standsFor)).map((r) => r.word);
    const kinds: Record<string, number> = {};
    for (const r of SHIPPED_WORD_RULES) kinds[r.kind] = (kinds[r.kind] ?? 0) + 1;
    t.actual(`${PHRASES_OF_FIX_ROUND.length} added phrases, ${SHIPPED_WORD_RULES.length} word rules ${JSON.stringify(kinds)}; other explanation: ${strange.join(", ") || "none"}; written twice: ${twice.join(", ") || "none"}; same-word rows not one for one: ${badSame.join(", ") || "none"}; reach not a number: ${badReach.join(", ") || "none"}`);
    expect([strange, twice, badSame, badReach]).toEqual([[], [], [], []]);
  });
});

describe("Fix round, problem 3: the wording check of the engine with the stored word rules (FR-39, FR-28 to FR-30)", () => {
  const SETTINGS = { ...SHIPPED_SETTINGS, rules: [...SHIPPED_SETTINGS.rules, ...SHIPPED_WORDING_RULES], ...SHIPPED_WORD_RULE_DATA } as VerdictSettings;
  const data = fakeData([licence({ id: 1 })], BOTH_SOURCES, { settings: SETTINGS });
  const DIRECT = { offerType: "direct" as const, destinationCountry: "Qatar", jobTitle: "Cook", amountAsked: 9200, paymentRoute: "company_account" as const, district: "Peshawar" };
  const check = (offerText: string) => runCheck(offer({ ...DIRECT, offerText }), data, TODAY);
  const points = (code: string) => SHIPPED_WORDING_RULES.find((r) => r.flagCode === code)!.points;

  tc({ id: "UT-FL3-100", req: ["FR-39", "FR-29", "FR-30"], level: "Unit", technique: "Use-case / scenario", title: "the two wordings missed live are now reasons of the verdict, with the worker's own words and the stored explanation", input: `a direct offer that agrees with the rules in every other detail; words "Sirf 3 seats baqi hain, aaj hi paise bhej do"`, expected: `Caution by points: two reasons "The words of the offer hurry you" quoting "Sirf 3 seats baqi" and "aaj hi paise", ${points("wording.pressure")} points each; each reason names the stored phrase and gives its explanation` }, async (t) => {
    const r = await check("Sirf 3 seats baqi hain, aaj hi paise bhej do");
    t.actual(`${r.verdict?.label} (${r.verdict?.points} points, decided by ${r.verdict?.decidedBy}); reasons: ${r.flags.map((f) => `${f.title} [${f.points}]`).join("; ")}`);
    expect(r.verdict).toMatchObject({ level: "caution", decidedBy: "points", points: 2 * points("wording.pressure") });
    expect(r.flags.map((f) => f.title)).toEqual([`The words of the offer hurry you: "Sirf 3 seats baqi"`, `The words of the offer hurry you: "aaj hi paise"`]);
    expect(r.flags[0].detail).toContain(`"sirf {n} seats baqi"`);
    expect(r.flags[0].detail).toContain("Hurrying you to pay leaves you no time");
  });

  tc({ id: "UT-FL3-101", req: ["FR-39", "FR-28", "NFR-20"], level: "Unit", technique: "Use-case / scenario", title: "a denied phrase raises no flag and no points; it is named as information", input: `the same direct offer; words "There is no visa guarantee from anyone; an interview is needed."`, expected: `"No red flags found", 0 points, no reason; findings: one information "a warning phrase is in the words, but the offer says no to it" quoting "visa guarantee", and the statement that none was found; no finding of the kind attention from the wording check` }, async (t) => {
    const r = await check("There is no visa guarantee from anyone; an interview is needed.");
    const w = r.findings.filter((f) => f.code.startsWith("wording."));
    t.actual(`${r.verdict?.label} (${r.verdict?.points} points); wording findings: ${w.map((f) => `${f.code} [${f.kind}] ${f.title}`).join(" | ")}`);
    expect(r.verdict).toMatchObject({ level: "no_red_flags", points: 0 });
    expect(r.flags).toEqual([]);
    expect(w.map((f) => [f.code, f.kind])).toEqual([["wording.denied", "information"], ["wording.none_found", "information"]]);
    expect(w[0].detail).toContain(`"visa guarantee"`);
    expect(w.map((f) => f.title + f.detail).join(" ").replace(/"[^"]*"/g, "")).not.toMatch(/\b(safe|safely|fraud\w*|scam\w*|criminal\w*|cheat\w*|fake\w*|genuine)\b/i);
  });

  tc({ id: "UT-FL3-102", req: ["FR-39", "FR-28"], level: "Unit", technique: "Decision table", title: "one phrase denied and one promised in the same words: only the promised one counts", input: `words "no visa guarantee? we give 100% visa guarantee"`, expected: `Caution, ${points("wording.promise")} points, one reason quoting "100% visa guarantee"; the denied one named as information` }, async (t) => {
    const r = await check("no visa guarantee? we give 100% visa guarantee");
    t.actual(`${r.verdict?.label} (${r.verdict?.points} points); reasons: ${r.flags.map((f) => f.title).join("; ")}; codes: ${r.findings.filter((f) => f.code.startsWith("wording.")).map((f) => f.code).join(", ")}`);
    expect(r.verdict).toMatchObject({ level: "caution", points: points("wording.promise") });
    expect(r.flags.map((f) => f.title)).toEqual([`The words of the offer promise a visa or a job: "100% visa guarantee"`]);
    expect(r.findings.filter((f) => f.code.startsWith("wording.")).map((f) => f.code)).toEqual(["wording.denied", "wording.promise"]);
  });

  tc({ id: "UT-FL3-103", req: ["FR-39", "NFR-18"], level: "Unit", technique: "Equivalence partitioning", title: "settings that hold no word rules (a case saved before this change) are checked as before", input: `words "There is no visa guarantee" and "Sirf 3 seats baqi hain" with stored settings that hold no word rules and the 60 phrases of Increment 3`, expected: "first: flagged as before (one promise reason); second: nothing found; no error" }, async (t) => {
    const old = fakeData([licence({ id: 1 })], BOTH_SOURCES, { settings: { ...SHIPPED_SETTINGS, rules: [...SHIPPED_SETTINGS.rules, ...SHIPPED_WORDING_RULES] }, phrases: PHRASES_OF_INCREMENT_3 });
    const a = await runCheck(offer({ ...DIRECT, offerText: "There is no visa guarantee" }), old, TODAY);
    const b = await runCheck(offer({ ...DIRECT, offerText: "Sirf 3 seats baqi hain" }), old, TODAY);
    t.actual(`first: ${a.flags.map((f) => f.code).join(", ")}; second: ${b.findings.filter((f) => f.code.startsWith("wording.")).map((f) => f.code).join(", ")}`);
    expect(a.flags.map((f) => f.code)).toEqual(["wording.promise"]);
    expect(b.findings.filter((f) => f.code.startsWith("wording.")).map((f) => f.code)).toEqual(["wording.none_found"]);
    expect(wordingSettingsFrom(undefined).rules).toEqual([]);
  });
});

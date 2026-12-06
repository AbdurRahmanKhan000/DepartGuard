/**
 * FR-39 and FR-37: the plain form of the words of an offer, and finding stored warning phrases in them.
 * Equivalence partitioning over the ways of writing, boundary cases at word edges, a decision table for
 * a phrase lying inside another.
 */
import { describe, expect } from "vitest";
import { findPhrases, looseRoman, normaliseWording, wordTokens } from "@/domain/wording";
import { phrase, SHIPPED_PHRASES } from "../support/phrases";
import { tc } from "../support/tc";

const found = (text: string, list = SHIPPED_PHRASES) => findPhrases(text, list).map((m) => m.phrase.phrase);

describe("Plain form of the words of an offer (FR-39, FR-37)", () => {
  const same: [string, string, string[], string][] = [
    ["UT-WD-01", "capital letters, extra spaces, line breaks and punctuation", ["100% Visa Guarantee", "  100 %   VISA\nGUARANTEE!!! ", "100%-visa-guarantee.", "“100% visa guarantee”"], "100 percent visa guarantee"],
    ["UT-WD-02", "the ways of writing percent in English", ["100%", "100 percent", "100 per cent", "100percent", "100 PERCENT", "100 ％"], "100 percent"],
    ["UT-WD-03", "one hundred written in words in front of percent", ["hundred percent", "one hundred percent", "a hundred per cent", "100%"], "100 percent"],
    ["UT-WD-04", "percent in Roman Urdu", ["100 fisad", "100 fi sad", "100 feesad", "sau fisad", "so fisad", "100 fisadd"], "100 percent"],
    ["UT-WD-05", "percent in Urdu script", ["سو فیصد", "100 فیصد", "۱۰۰ فیصد", "١٠٠٪", "سو فی صد", "ایک سو فیصد", "100 فیصدی"], "100 percent"],
    ["UT-WD-06", "Urdu written with small marks (zer, zabar, pesh, tashdeed) and with the stretching line", ["پکا ویزا", "پَکّا وِیزا", "پکـــا ویزا", "پکا\u200cویزا".replace("\u200c", " ")], "پکا ویزا"],
    ["UT-WD-07", "Urdu letters typed on an Arabic keyboard (yeh, kaf, he)", ["ویزا کی گارنٹی", "ويزا كي گارنٹي", "ویزا کی گارنٹی۔"], "ویزا کی گارنٹی"],
    ["UT-WD-08", "alif with madda and the forms of he", ["آخری موقع", "اخری موقع", "آخرى موقع"], "اخری موقع"],
  ];
  for (const [id, title, inputs, plain] of same) {
    tc({ id, req: ["FR-39", "FR-37"], level: "Unit", technique: "Equivalence partitioning", title, input: inputs.map((x) => JSON.stringify(x)).join(", "), expected: `every one comes out as "${plain}"` }, (t) => {
      const got = inputs.map(normaliseWording);
      t.actual([...new Set(got)].join(" | "));
      for (const g of got) expect(g).toBe(plain);
    });
  }

  tc({ id: "UT-WD-09", req: ["FR-39"], level: "Unit", technique: "Boundary value analysis", title: "empty, blank and sign-only texts have no words", input: `null, "", "   ", "!!! ... ---", "\\n\\n"`, expected: "no word in any of them" }, (t) => {
    const got = [null, "", "   ", "!!! ... ---", "\n\n"].map((x) => wordTokens(x).length);
    t.actual(got.join(", "));
    expect(got).toEqual([0, 0, 0, 0, 0]);
  });

  tc({ id: "UT-WD-10", req: ["FR-39"], level: "Unit", technique: "Boundary value analysis", title: "\"hundred\", \"so\" and \"sau\" are changed to 100 only in front of percent", input: `"so many seats", "sau rupay", "hundred jobs", "so percent"`, expected: `"so many seats", "sau rupay", "hundred jobs" unchanged; "so percent" becomes "100 percent"` }, (t) => {
    const got = ["so many seats", "sau rupay", "hundred jobs", "so percent"].map(normaliseWording);
    t.actual(got.join(" | "));
    expect(got).toEqual(["so many seats", "sau rupay", "hundred jobs", "100 percent"]);
  });

  tc({ id: "UT-WD-11", req: ["FR-39"], level: "Unit", technique: "Requirements-based", title: "each word keeps the place it came from, so the person's own words can be quoted", input: `"Hurry!!  PAY   today, Limited seats."`, expected: `the words pay, today, limited, seats with their places; cutting the text from the first to the last gives "PAY   today, Limited seats"` }, (t) => {
    const text = "Hurry!!  PAY   today, Limited seats.";
    const w = wordTokens(text);
    const cut = text.slice(w[1].start, w[4].end);
    t.actual(`${w.map((x) => x.word).join(" ")} | "${cut}"`);
    expect(w.map((x) => x.word)).toEqual(["hurry", "pay", "today", "limited", "seats"]);
    expect(cut).toBe("PAY   today, Limited seats");
  });

  const loose: [string, string[], string][] = [
    ["UT-WD-12", ["nahi", "nahin", "nahee", "naheen"], "nahi"],
    ["UT-WD-13", ["pakka", "paka", "pacca", "pakkaa", "paqqa"], "paka"],
    ["UT-WD-14", ["paise", "paisay", "pese", "paisy", "pesay"], "pisi"],
    ["UT-WD-15", ["karein", "karen", "karain", "kareen"], "kari"],
    ["UT-WD-16", ["garanti", "garantee", "garanty", "garantie"], "garanti"],
  ];
  for (const [id, inputs, out] of loose) {
    tc({ id, req: ["FR-39", "FR-37"], level: "Unit", technique: "Equivalence partitioning", title: `Roman Urdu spellings of one word: ${inputs.join(", ")}`, input: inputs.join(", "), expected: `the looser form of every one is "${out}"` }, (t) => {
      const got = inputs.map(looseRoman);
      t.actual([...new Set(got)].join(" | "));
      for (const g of got) expect(g).toBe(out);
    });
  }
  tc({ id: "UT-WD-17", req: ["FR-39"], level: "Unit", technique: "Boundary value analysis", title: "the looser form leaves Urdu script, digits and mixed words alone, and keeps different words different", input: `"ویزا", "100", "visa2", and the pairs visa / vasa, seat / set, pehle / pahle`, expected: "the first three unchanged; each pair stays two different words" }, (t) => {
    const got = ["ویزا", "100", "visa2"].map(looseRoman);
    const pairs = [["visa", "vasa"], ["seat", "set"], ["pehle", "pahle"]].map(([a, b]) => looseRoman(a) !== looseRoman(b));
    t.actual(`${got.join(", ")}; pairs kept apart: ${pairs.join(", ")}`);
    expect(got).toEqual(["ویزا", "100", "visa2"]);
    expect(pairs).toEqual([true, true, true]);
  });
});

describe("Finding stored warning phrases in the words of an offer (FR-39)", () => {
  const examples: [string, string, string, string][] = [
    ["UT-WD-20", "the first example of FR-39", "Dubai job, 100% visa guarantee for all", "100% visa guarantee"],
    ["UT-WD-21", "the second example of FR-39", "Direct visa. No interview. Fly in 10 days.", "no interview"],
    ["UT-WD-22", "the third example of FR-39", "Book now: pay today, limited seats!", "pay today, limited seats"],
    ["UT-WD-23", "the first example written another way", "Visa 100 PERCENT VISA GUARANTEE", "100% visa guarantee"],
    ["UT-WD-24", "Roman Urdu", "Bhai visa pakka hai, fikar na karein", "visa pakka"],
    ["UT-WD-25", "Roman Urdu in another spelling", "interview nahin hoga, seedha visa", "interview nahi"],
    ["UT-WD-26", "Urdu script", "دبئی میں نوکری، ویزا کی گارنٹی ہے", "ویزا کی گارنٹی"],
    ["UT-WD-27", "Urdu script with the number in words", "سو فیصد ویزا گارنٹی، آج ہی رابطہ کریں", "100% ویزا گارنٹی"],
    ["UT-WD-28", "Urdu script with small marks and Arabic-keyboard letters", "بغير اِنٹرويو کے ويزا", "بغیر انٹرویو"],
  ];
  for (const [id, title, text, want] of examples) {
    tc({ id, req: ["FR-39", "FR-37"], level: "Unit", technique: "Equivalence partitioning", title: `found: ${title}`, input: `the stored starting list (${SHIPPED_PHRASES.length} phrases); words of the offer: "${text}"`, expected: `the phrase "${want}" is found` }, (t) => {
      const got = found(text);
      t.actual(got.join(" | ") || "nothing found");
      expect(got).toContain(want);
    });
  }

  const edges: [string, string, string, string[]][] = [
    ["UT-WD-30", "a phrase inside a longer word does not match (end of word)", "There is no interviewer in the office", []],
    ["UT-WD-31", "a phrase inside a longer word does not match (start of word)", "The casino interview was held on Monday", []],
    ["UT-WD-32", "the words of a phrase with another word between them do not match", "no long interview", []],
    ["UT-WD-33", "the words of a phrase in another order do not match", "interview no", []],
    ["UT-WD-34", "a phrase at the very start and at the very end of the text matches", "no interview", ["no interview"]],
    ["UT-WD-35", "a phrase split over two lines or by punctuation matches", "limited\nseats", ["limited seats"]],
    ["UT-WD-36", "an ordinary offer has no stored phrase", "Driver needed in Riyadh. Salary 1500 SAR. Interview on Monday at the agency office. Medical test after selection.", []],
    ["UT-WD-37", "Urdu: a phrase inside a longer word does not match", "انٹرویو نہیںں", []],
  ];
  for (const [id, title, text, want] of edges) {
    tc({ id, req: ["FR-39"], level: "Unit", technique: "Boundary value analysis", title, input: `words of the offer: ${JSON.stringify(text)}`, expected: want.length ? `found: ${want.join(", ")}` : "nothing found" }, (t) => {
      const got = found(text);
      t.actual(got.join(" | ") || "nothing found");
      expect(got).toEqual(want);
    });
  }

  // Decision table: a short phrase and a longer phrase that holds it.
  const inside: [string, string, string, string[]][] = [
    ["UT-WD-40", "only the short phrase is in the text", "limited seats only", ["limited seats"]],
    ["UT-WD-41", "the long phrase is in the text: the short ones inside it are not reported again", "pay today, limited seats", ["pay today, limited seats"]],
    ["UT-WD-42", "the long phrase and, elsewhere, the short one", "Pay today, limited seats. Really, limited seats!", ["pay today, limited seats", "limited seats"]],
    ["UT-WD-43", "two short phrases that are not next to each other", "limited seats, so pay today", ["limited seats", "pay today"]],
  ];
  for (const [id, title, text, want] of inside) {
    tc({ id, req: ["FR-39"], level: "Unit", technique: "Decision table", title, input: `words of the offer: "${text}"`, expected: `found, in the order of the text: ${want.join(" | ")}` }, (t) => {
      const got = found(text);
      t.actual(got.join(" | "));
      expect(got).toEqual(want);
    });
  }

  tc({ id: "UT-WD-44", req: ["FR-39"], level: "Unit", technique: "Requirements-based", title: "the person's own words are quoted, and a phrase said twice is counted", input: `"NO   Interview needed!! I repeat: no-interview."`, expected: `one match for "no interview", quote "NO Interview", said 2 times` }, (t) => {
    const got = findPhrases("NO   Interview needed!! I repeat: no-interview.", SHIPPED_PHRASES);
    t.actual(got.map((m) => `${m.phrase.phrase}: "${m.quote}" x${m.times}`).join(" | "));
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ quote: "NO Interview", times: 2 });
  });

  tc({ id: "UT-WD-45", req: ["FR-39", "FR-37"], level: "Unit", technique: "Decision table", title: "the looser Roman Urdu comparison is used for Roman Urdu phrases only", input: `phrases "visa paka" (Roman Urdu) and "sit down" (English); texts "visa pakka" and "seat down"`, expected: `"visa pakka" matches the Roman Urdu phrase; "seat down" does not match the English phrase` }, (t) => {
    const list = [phrase("visa paka", "roman_urdu"), phrase("sit down", "english")];
    const got = [found("visa pakka", list), found("seat down", list)];
    t.actual(JSON.stringify(got));
    expect(got).toEqual([["visa paka"], []]);
  });

  tc({ id: "UT-WD-46", req: ["FR-39"], level: "Unit", technique: "Boundary value analysis", title: "an empty list, an empty text and a phrase with no words in it", input: `(a) text with phrases, empty list; (b) empty text, full list; (c) a stored phrase "!!!"`, expected: "nothing found in any of the three, and no error" }, (t) => {
    const got = [findPhrases("100% visa guarantee", []), findPhrases("", SHIPPED_PHRASES), findPhrases(null, SHIPPED_PHRASES), findPhrases("!!! hello", [phrase("!!!")])].map((x) => x.length);
    t.actual(got.join(", "));
    expect(got).toEqual([0, 0, 0, 0]);
  });

  tc({ id: "UT-WD-47", req: ["FR-39", "NFR-05"], level: "Unit", technique: "Requirements-based", title: "the same words always give the same answer", input: "one text with five phrases in three scripts, compared 50 times, with the stored list in two different orders", expected: "50 equal answers" }, (t) => {
    const text = "100% visa guarantee, no interview. Visa pakka hai. ویزا کی گارنٹی. جلدی کریں، محدود سیٹیں";
    const first = JSON.stringify(findPhrases(text, SHIPPED_PHRASES));
    let equal = 0;
    for (let i = 0; i < 50; i++) if (JSON.stringify(findPhrases(text, i % 2 ? [...SHIPPED_PHRASES].reverse() : SHIPPED_PHRASES)) === first) equal++;
    t.actual(`${equal} of 50 equal; found ${findPhrases(text, SHIPPED_PHRASES).length} phrases`);
    expect(equal).toBe(50);
    expect(findPhrases(text, SHIPPED_PHRASES).length).toBeGreaterThanOrEqual(5);
  });

  tc({ id: "UT-WD-48", req: ["FR-39", "NFR-17"], level: "Unit", technique: "Inspection", title: "the starting list as shipped", input: "the rows of warning_phrase in migration 0005", expected: "the three examples of FR-39 are in it; every row has words in its plain form and an explanation; the three scripts are all present; no row is written twice in its plain form within one language; no explanation uses the words safe, guarantee, fraud, scam, criminal, cheat, fake or genuine" }, (t) => {
    const byLang = { english: 0, roman_urdu: 0, urdu: 0 };
    const seen = new Set<string>();
    const twice: string[] = [];
    for (const p of SHIPPED_PHRASES) {
      byLang[p.language]++;
      expect(wordTokens(p.phrase).length).toBeGreaterThan(0);
      expect(p.explanation.length).toBeGreaterThan(20);
      expect(p.explanation).not.toMatch(/\b(safe|safely|guarantee\w*|fraud\w*|scam\w*|criminal\w*|cheat\w*|fake\w*|genuine)\b/i);
      const key = `${p.language}:${p.language === "roman_urdu" ? wordTokens(p.phrase).map((w) => looseRoman(w.word)).join(" ") : normaliseWording(p.phrase)}`;
      if (seen.has(key)) twice.push(p.phrase);
      seen.add(key);
    }
    t.actual(`${SHIPPED_PHRASES.length} phrases: English ${byLang.english}, Roman Urdu ${byLang.roman_urdu}, Urdu ${byLang.urdu}; written twice: ${twice.join(", ") || "none"}`);
    for (const ex of ["100% visa guarantee", "no interview", "pay today, limited seats"]) expect(SHIPPED_PHRASES.map((p) => p.phrase)).toContain(ex);
    expect(Object.values(byLang).every((n) => n >= 10)).toBe(true);
    expect(twice).toEqual([]);
  });
});

/**
 * FR-39: warning phrases in the words of the offer.
 *
 * The words (typed, or read from a picture and confirmed by the person) are compared by rule with the
 * stored list of warning phrases. No AI is used. Each phrase found is one finding of the kind
 * "attention", so it becomes a reason for the verdict with the weight stored for its kind of phrase
 * (FR-28 to FR-30). The check is made for an offer through an agent and for a direct offer alike.
 *
 * A finding says what words were found and why such wording is a warning sign. It says nothing about
 * who wrote the words (NFR-20).
 *
 * Fix round after the live test: the stored word rules (other spellings, number words, denial words)
 * come with the stored settings of the check. A phrase that the offer itself denies ("there is no visa
 * guarantee") is not a warning sign: it raises no flag and carries no points. It is named in the plain
 * statement that no warning phrase was found, so the worker can see that the words were read.
 */
import { examineWording, wordTokens, wordingSettingsFrom, type PhraseCategory, type WordRuleData } from "@/domain/wording";
import type { CheckFilter, Finding } from "../types";

const TITLES: Record<PhraseCategory, string> = {
  promise: "The words of the offer promise a visa or a job",
  no_process: "The words of the offer say that a normal step is not needed",
  pressure: "The words of the offer hurry you",
  money_first: "The words of the offer ask for money first",
};

export const wordingFilter: CheckFilter = {
  name: "wording",
  requirements: ["FR-39"],
  async apply(ctx) {
    const push = (f: Finding) => ctx.result.findings.push(f);
    const text = ctx.offer.offerText;
    if (!text || wordTokens(text).length === 0) {
      push({ code: "wording.text_not_given", requirement: "FR-39", kind: "not_checked", title: "Words of the offer: not given", detail: "No words of the offer or message were entered, so they were not compared with the stored list of warning phrases." });
      return;
    }
    const phrases = await ctx.data.warningPhrases();
    if (phrases.length === 0) {
      push({ code: "wording.no_list", requirement: "FR-39", kind: "not_checked", title: "Words of the offer: not checked", detail: "No warning phrase is stored in the system at present, so the words of the offer were not compared with the list. No list was given to compare them with." });
      return;
    }
    const basis = `Stored list of warning phrases of this system (${phrases.length} phrases)`;
    const stored = (await ctx.data.verdictSettings()) as WordRuleData;
    const { found: matches, denied } = examineWording(text, phrases, wordingSettingsFrom(stored));
    if (denied.length > 0) {
      const unique = [...new Set(denied.map((d) => `"${d.quote}"`))];
      const quotes = unique.join(", ");
      push({
        code: "wording.denied", requirement: "FR-39", kind: "information", basis,
        title: `Words of the offer: ${unique.length === 1 ? "a warning phrase is in the words, but the offer says no to it" : "warning phrases are in the words, but the offer says no to them"}`,
        detail: `The offer has the words ${quotes}, but the words next to ${unique.length === 1 ? "this phrase" : "these phrases"} say that it is not offered (words such as "no", "not" or "nahi"). So ${unique.length === 1 ? "it is" : "they are"} not counted as a warning sign, and no points are given. Read the sentence yourself to make sure that is what it means.`,
      });
    }
    if (matches.length === 0) {
      push({
        code: "wording.none_found", requirement: "FR-39", kind: "information", basis,
        title: "Words of the offer: none of the stored warning phrases was found",
        detail: `The words of the offer were compared with the ${phrases.length} stored warning phrases, and none of them is in the words${denied.length > 0 ? " as a promise or a demand" : ""}. This says only that these phrases were not found. Read the offer with care all the same.`,
      });
      return;
    }
    for (const m of matches) {
      push({
        code: `wording.${m.phrase.category}`, requirement: "FR-39", kind: "attention", basis,
        title: `${TITLES[m.phrase.category] ?? "The words of the offer hold a warning phrase"}: "${m.quote}"`,
        detail:
          `The offer says "${m.quote}"${m.times > 1 ? ` (${m.times} times)` : ""}. This is on the stored list of warning phrases as "${m.phrase.phrase}". ${m.phrase.explanation} ` +
          "This finding is about the wording only. It does not say who wrote the words or why.",
      });
    }
  },
};

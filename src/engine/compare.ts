/** Comparing entered details with a licence record. Shared by the copycat and mismatch filters. */
import { phoneMatches } from "@/domain/phone";
import { nameCloseness, type Closeness } from "@/domain/similarity";
import { containsWords, nameWordForm, normaliseCity, normaliseName, type NameWordForm } from "@/domain/text";
import type { Licence } from "@/domain/types";
import type { WordRuleData } from "@/domain/wording";
import type { OfficialData } from "./types";

export function allPhones(licence: Licence): string[] {
  return [...licence.phones, ...licence.branches.flatMap((b) => b.phones)];
}

export function licencePhoneMatches(entered: string, licence: Licence): boolean {
  return phoneMatches(entered, allPhones(licence));
}

/** Cities on the record: the head office city and every branch city. */
export function licenceCities(licence: Licence): string[] {
  const cities = [licence.headOfficeCity, ...licence.branches.map((b) => b.city)].filter((c): c is string => !!c);
  return [...new Set(cities)];
}

/**
 * True when the entered city is the head office city or a branch city.
 * "Karachi" agrees with the Bureau's "Karachi South". Where the Bureau's address
 * has no separate city, the address text itself is searched for the city name.
 */
export function licenceCityMatches(entered: string, licence: Licence): boolean {
  const e = normaliseCity(entered);
  if (!e) return false;
  const offices = [
    { city: licence.headOfficeCity, address: licence.headOfficeAddress },
    ...licence.branches.map((b) => ({ city: b.city, address: b.address })),
  ];
  for (const office of offices) {
    const city = normaliseCity(office.city);
    if (city) {
      if (city === e || containsWords(city, e) || containsWords(e, city)) return true;
    } else if (office.address && containsWords(normaliseCity(office.address), e)) {
      return true;
    }
  }
  return false;
}

/**
 * How near the entered name is to the licence title (and, when asked, the proprietor name).
 *
 * `forms` are the stored word forms of agency names. Two names that differ only in such forms
 * ("Mumtaz Agency" / "Mumtaz Agencies", "Khan Bros" / "Khan Brothers", "&" / "and", "Ltd" / "Limited")
 * are the same name: exact, score 1. Every other pair is compared as before, on the names as written,
 * so the rule for a close name (FR-13, FR-14, NFR-06) is unchanged.
 */
export function licenceNameCloseness(entered: string, licence: Licence, withProprietor: boolean, forms: readonly NameWordForm[] = []): Closeness {
  const e = normaliseName(entered);
  const one = (official: string | null): Closeness => {
    const o = normaliseName(official);
    if (forms.length > 0 && e && o && e !== o) {
      const ef = nameWordForm(e, forms);
      if (ef !== "" && ef === nameWordForm(o, forms)) return { close: true, exact: true, score: 1, edits: 0 };
    }
    return nameCloseness(e, o);
  };
  const title = one(licence.title);
  if (!withProprietor) return title;
  const proprietor = one(licence.proprietor);
  return proprietor.score > title.score ? proprietor : title;
}

/** The stored word forms of agency names. They come with the stored settings of the check; none when the settings hold none. */
export async function nameWordForms(data: OfficialData): Promise<NameWordForm[]> {
  const stored = (await data.verdictSettings()) as WordRuleData;
  return (stored.wordRules ?? []).filter((r) => r.kind === "name_form").map((r) => ({ word: r.word, standsFor: r.standsFor }));
}

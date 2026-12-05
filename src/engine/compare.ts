/** Comparing entered details with a licence record. Shared by the copycat and mismatch filters. */
import { phoneMatches } from "@/domain/phone";
import { nameCloseness, type Closeness } from "@/domain/similarity";
import { containsWords, normaliseCity, normaliseName } from "@/domain/text";
import type { Licence } from "@/domain/types";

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

/** How near the entered name is to the licence title (and, when asked, the proprietor name). */
export function licenceNameCloseness(entered: string, licence: Licence, withProprietor: boolean): Closeness {
  const e = normaliseName(entered);
  const title = nameCloseness(e, normaliseName(licence.title));
  if (!withProprietor) return title;
  const proprietor = nameCloseness(e, normaliseName(licence.proprietor));
  return proprietor.score > title.score ? proprietor : title;
}

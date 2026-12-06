/**
 * Licence numbers. The Bureau's licence list writes "0001 / RWP"; its foreign jobs
 * page writes "680/Rawalpindi"; people also type "3555-RWP", "3555 rwp" or just "3555".
 * Some advertisements print the zone first: "GRT 5", "PWR / 9921", "Rawalpindi/680".
 * All of these are read into the same pair: the number without leading zeros and the zone code.
 */

export type Zone = { code: string; name: string | null };

export type ParsedLicenceNumber = {
  number: number;
  /** Zone code in capitals, or null when no zone was written. */
  zoneCode: string | null;
  /** Zone text that was written but is not a known code or city name. */
  unknownZone: string | null;
};

const MAX_LICENCE_NUMBER = 999_999;

/** Words that people put in front of a licence number: "OEPL", "Licence No.", "Lic #". */
const LEAD = String.raw`(?:(?:oepl?|licen[cs]e|lic|number|no|#)[\s.:#]*)*`;
const BETWEEN = String.raw`\s*[\/\\\-,.\s]*\s*`;
/** Number first, the way the Bureau writes it: "0680 / RWP", "680/Rawalpindi", "3555". */
const NUMBER_FIRST = new RegExp(`^${LEAD}0*(\\d{1,7})${BETWEEN}([a-z][a-z .]*)?$`);
/** Zone first, the way some advertisements print it: "GRT 5", "PWR/9921", "Rawalpindi/680", "GRT5". */
const ZONE_FIRST = new RegExp(`^${LEAD}([a-z][a-z .]*?)${BETWEEN}0*(\\d{1,7})$`);

const zoneOf = (zoneText: string, zones: Zone[]) => zones.find((z) => z.code.toLowerCase() === zoneText || (z.name ?? "").toLowerCase() === zoneText);
const inRange = (number: number) => Number.isInteger(number) && number >= 1 && number <= MAX_LICENCE_NUMBER;

export function parseLicenceNumber(input: string | null | undefined, zones: Zone[]): ParsedLicenceNumber | null {
  if (!input) return null;
  const text = input.trim().toLowerCase();
  const m = NUMBER_FIRST.exec(text);
  if (m) {
    const number = Number(m[1]);
    if (!inRange(number)) return null;
    const zoneText = (m[2] ?? "").replace(/[ .]+/g, " ").trim();
    if (zoneText === "") return { number, zoneCode: null, unknownZone: null };
    const zone = zoneOf(zoneText, zones);
    if (zone) return { number, zoneCode: zone.code, unknownZone: null };
    return { number, zoneCode: null, unknownZone: zoneText };
  }
  // Zone first (fix round after the live test, problem 4). Read only when the letters are a zone code or
  // zone city that is stored: letters that are not a known zone are not guessed at ("abc/123" stays unread).
  const z = ZONE_FIRST.exec(text);
  if (!z) return null;
  const zone = zoneOf(z[1].replace(/[ .]+/g, " ").trim(), zones);
  const number = Number(z[2]);
  if (!zone || !inRange(number)) return null;
  return { number, zoneCode: zone.code, unknownZone: null };
}

/** The Bureau's own way of writing a licence number: "0680 / RWP". */
export function formatLicenceNumber(number: number, zoneCode: string): string {
  return `${String(number).padStart(4, "0")} / ${zoneCode}`;
}

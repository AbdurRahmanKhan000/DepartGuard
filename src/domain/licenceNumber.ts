/**
 * Licence numbers. The Bureau's licence list writes "0001 / RWP"; its foreign jobs
 * page writes "680/Rawalpindi"; people also type "3555-RWP", "3555 rwp" or just "3555".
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

export function parseLicenceNumber(input: string | null | undefined, zones: Zone[]): ParsedLicenceNumber | null {
  if (!input) return null;
  const text = input.trim().toLowerCase();
  const m = /^(?:oepl?|licen[cs]e|no\.?|#|\s)*0*(\d{1,7})\s*[\/\\\-,.\s]*\s*([a-z][a-z .]*)?$/.exec(text);
  if (!m) return null;
  const number = Number(m[1]);
  if (!Number.isInteger(number) || number < 1 || number > MAX_LICENCE_NUMBER) return null;
  const zoneText = (m[2] ?? "").replace(/[ .]+/g, " ").trim();
  if (zoneText === "") return { number, zoneCode: null, unknownZone: null };
  const zone = zones.find((z) => z.code.toLowerCase() === zoneText || (z.name ?? "").toLowerCase() === zoneText);
  if (zone) return { number, zoneCode: zone.code, unknownZone: null };
  return { number, zoneCode: null, unknownZone: zoneText };
}

/** The Bureau's own way of writing a licence number: "0680 / RWP". */
export function formatLicenceNumber(number: number, zoneCode: string): string {
  return `${String(number).padStart(4, "0")} / ${zoneCode}`;
}

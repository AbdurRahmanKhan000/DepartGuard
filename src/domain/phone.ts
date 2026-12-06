/** Phone number comparing (FR-16): spaces, dashes and the country code are ignored. */

/** Digits of a phone number without the country code (92) or the leading zero. */
export function normalisePhone(value: string | null | undefined): string {
  if (!value) return "";
  let d = value.replace(/\D+/g, "");
  if (d.startsWith("0092")) d = d.slice(4);
  else if (d.startsWith("92") && d.length >= 11) d = d.slice(2);
  if (d.startsWith("0")) d = d.replace(/^0+/, "");
  return d;
}

/**
 * Every form in which one stored phone entry may be written by a caller.
 * The Bureau sometimes joins two numbers with a dash ("218321-216298"), so the
 * two halves are also offered when both are long enough to be numbers themselves.
 */
export function phoneForms(stored: string): string[] {
  const forms = new Set<string>();
  const whole = normalisePhone(stored);
  if (whole) forms.add(whole);
  const parts = stored.split(/[-/]/).map((p) => p.replace(/\D+/g, ""));
  if (parts.length > 1 && parts.every((p) => p.length >= 5)) {
    for (const p of parts) forms.add(normalisePhone(p));
  }
  return [...forms].filter(Boolean);
}

/** Shortest number of digits that may be compared by its ending (a number given without its area code). */
const MIN_TAIL = 7;

/** True when the entered phone is one of the stored phone numbers. */
export function phoneMatches(entered: string, storedPhones: string[]): boolean {
  const e = normalisePhone(entered);
  if (!e) return false;
  const turned = turnedMobile(entered);
  for (const stored of storedPhones) {
    for (const s of phoneForms(stored)) {
      if (s === e) return true;
      if (s.length >= MIN_TAIL && e.length > s.length && e.endsWith(s)) return true;
      if (e.length >= MIN_TAIL && s.length > e.length && s.endsWith(e)) return true;
      if (turned && s === turned) return true; // the whole mobile number, nothing shorter
    }
  }
  return false;
}

/**
 * A Pakistani mobile number printed with its two groups the other way round, as a line of an Urdu
 * advertisement can show it: "5550177 0300" for 0300 5550177 (fix round after the live test).
 * Read only when the text is exactly seven digits, a space or dash, then a four-digit mobile code "03xx".
 * The result is compared as a whole number only. Anything else gives null.
 */
export function turnedMobile(value: string | null | undefined): string | null {
  const m = /^\s*(\d{7})[\s-]+(03\d{2})\s*$/.exec(value ?? "");
  return m ? normalisePhone(m[2] + m[1]) : null;
}

/** A sign-in name is an email address or a phone number (FR-08). */
import { normalisePhone } from "./phone";

export type SignInName = { kind: "email"; value: string } | { kind: "phone"; value: string };

const EMAIL = /^[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)+$/;

/** Reads what a person typed. Returns null when it is neither a well-formed email address nor a phone number. */
export function parseSignInName(input: string | null | undefined): SignInName | null {
  const text = (input ?? "").trim();
  if (text === "") return null;
  if (text.includes("@")) {
    const email = text.toLowerCase();
    return EMAIL.test(email) && email.length <= 254 ? { kind: "email", value: email } : null;
  }
  if (!/^[+\d][\d\s()-]*$/.test(text)) return null;
  const phone = normalisePhone(text);
  // Pakistani numbers without the country code or leading zero: 9 to 10 digits.
  return phone.length >= 9 && phone.length <= 10 ? { kind: "phone", value: phone } : null;
}

/** The password rule (proposed; open issue 7): 8 to 128 characters and not only spaces. */
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 128;

export function passwordProblem(password: string | null | undefined): string | null {
  const p = password ?? "";
  if (p.length < PASSWORD_MIN) return `The password must be at least ${PASSWORD_MIN} characters long.`;
  if (p.length > PASSWORD_MAX) return `The password must be at most ${PASSWORD_MAX} characters long.`;
  if (p.trim() === "") return "The password cannot be only spaces.";
  return null;
}

/** Reading and checking the offer form (FR-11, FR-74). Pure: used by the screen and by tests. */
import { clean } from "@/domain/text";
import { PAYMENT_ROUTES, type Offer, type OfferType, type PaymentRoute } from "@/domain/types";

export type OfferFormInput = Partial<Record<
  "agentName" | "licenceNumber" | "phone" | "officeCity" | "destinationCountry" | "jobTitle" | "promisedSalary" |
  "amountAsked" | "paymentRoute" | "permissionNumber" | "offerType" | "district" | "offerText", string | null | undefined>>;

export type OfferFormErrors = Partial<Record<"form" | "promisedSalary" | "amountAsked", string>>;

/** The boxes of the offer form, in the order of the screen. */
export const OFFER_FORM_FIELDS = ["agentName", "licenceNumber", "phone", "officeCity", "destinationCountry", "jobTitle", "promisedSalary", "amountAsked", "paymentRoute", "permissionNumber", "offerType", "district", "offerText"] as const;

export const MAX_FIELD = 200;
export const MAX_OFFER_TEXT = 5000;
export const MAX_AMOUNT = 1_000_000_000;

/** Reads an amount such as "600,000", "Rs 600000" or "2500 SAR". null = not given; undefined = not a number. */
export function readAmount(value: string | null | undefined): number | null | undefined {
  const text = clean(value);
  if (!text) return null;
  const stripped = text.replace(/^(rs\.?|pkr|sar|aed|qar|omr|kwd|bhd|usd)\s*/i, "").replace(/\s*(rs\.?|pkr|sar|aed|qar|omr|kwd|bhd|usd|rupees|riyal|riyals|dirham|dirhams)$/i, "").replace(/[,\s]/g, "").replace(/\/-$/, "");
  if (!/^\d+(\.\d{1,2})?$/.test(stripped)) return undefined;
  const n = Number(stripped);
  return n > MAX_AMOUNT ? undefined : n;
}

const short = (v: string | null | undefined) => clean(v)?.slice(0, MAX_FIELD) ?? null;

export function readOfferForm(input: OfferFormInput): { ok: true; offer: Offer } | { ok: false; errors: OfferFormErrors } {
  const errors: OfferFormErrors = {};
  const agentName = short(input.agentName);
  const licenceNumber = short(input.licenceNumber);
  const direct = input.offerType === "direct";
  // FR-76: a direct offer has no agent, so neither the name nor the licence number is asked of it.
  if (!direct && !agentName && !licenceNumber) errors.form = "Enter the agent's name or the licence number. At least one of the two is needed to check an offer made through an agent.";
  const promisedSalary = readAmount(input.promisedSalary);
  if (promisedSalary === undefined) errors.promisedSalary = "Enter the promised salary as a number, for example 2500.";
  const amountAsked = readAmount(input.amountAsked);
  if (amountAsked === undefined) errors.amountAsked = "Enter the amount asked as a number, for example 600000.";
  if (Object.keys(errors).length > 0) return { ok: false, errors };

  const route = PAYMENT_ROUTES.find((r) => r.value === input.paymentRoute)?.value as PaymentRoute | undefined;
  const offerType: OfferType = input.offerType === "direct" ? "direct" : "agent"; // "through an agent" when not chosen
  return {
    ok: true,
    offer: {
      agentName, licenceNumber,
      phone: short(input.phone),
      officeCity: short(input.officeCity),
      destinationCountry: short(input.destinationCountry),
      jobTitle: short(input.jobTitle),
      promisedSalary: promisedSalary ?? null,
      amountAsked: amountAsked ?? null,
      paymentRoute: route ?? null,
      permissionNumber: short(input.permissionNumber),
      offerType,
      district: short(input.district),
      offerText: clean(input.offerText)?.slice(0, MAX_OFFER_TEXT) ?? null,
    },
  };
}

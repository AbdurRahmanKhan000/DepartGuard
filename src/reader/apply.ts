/**
 * FR-35, FR-36: putting the values read from a picture into the offer form, and what the person is told.
 * Pure: used by the offer form in the browser and by tests.
 *
 * A box the person has filled in is never overwritten. The kind of offer is a choice, not a text box: it
 * is changed only when the person has not chosen it by hand and the picture says something else.
 * The person's own district is never taken from a picture.
 */
import type { OfferFormInput } from "@/services/offerForm";
import { READ_FIELDS, type ReadField } from "./answer";

export type AppliedRead = { values: OfferFormInput; /** boxes filled by this read */ filled: ReadField[]; /** values read but not put in */ kept: ReadField[] };

export function applyRead(typed: OfferFormInput, fields: Partial<Record<string, string>>, typeTouched: boolean): AppliedRead {
  const values: OfferFormInput = { ...typed };
  const filled: ReadField[] = [], kept: ReadField[] = [];
  for (const f of READ_FIELDS) {
    const value = fields[f];
    if (typeof value !== "string" || value === "") continue;
    if (f === "offerType") {
      if (!typeTouched && value !== (values.offerType || "agent")) { values.offerType = value; filled.push(f); } else kept.push(f);
      continue;
    }
    if (!(values[f] ?? "").trim()) { values[f] = value; filled.push(f); } else kept.push(f);
  }
  return { values, filled, kept };
}

const NEXT = "Check every box against your picture and correct anything that is wrong. Then tick the box at the end of the form to confirm.";

/** What the person is told after a read that gave values: how many boxes were filled in the form, and how many values were not put in. */
export function readMessage(filled: number, kept: number): string {
  if (filled === 0) return "The picture was read, but every box it could fill already had your own words or the same choice, so nothing was changed. Check the form, then tick the box at the end of the form to confirm.";
  const first = `The picture was read and ${filled} ${filled === 1 ? "box was" : "boxes were"} filled in.`;
  const second = kept === 0 ? "" : ` ${kept} more ${kept === 1 ? "value was" : "values were"} read but not put in, because ${kept === 1 ? "that box" : "those boxes"} already had your own words or the same choice.`;
  return `${first}${second} ${NEXT}`;
}

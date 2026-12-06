/**
 * FR-12: find a licence record by its exact licence number.
 *
 * A number that is not found (fix round after the live test, problem 2):
 *   stored licence list complete      -> "No licence found with this number"        (number.not_found)
 *   stored licence list not complete  -> "This licence number could not be confirmed" (number.not_confirmed):
 *                                        the licence may be on a page that has not been uploaded.
 * When the check then reports that no licence was found for the agent, that one reason carries the number
 * too and this finding is taken out again (problem 5d; see agentOutcome.ts).
 */
import { formatDate } from "@/domain/dates";
import { formatLicenceNumber, parseLicenceNumber } from "@/domain/licenceNumber";
import { holdsText, notComplete } from "../coverage";
import type { CheckFilter } from "../types";

export const exactNumberFilter: CheckFilter = {
  name: "exact licence number",
  requirements: ["FR-12"],
  async apply(ctx) {
    const entered = ctx.offer.licenceNumber;
    if (!entered) {
      ctx.result.findings.push({
        code: "number.not_given", requirement: "FR-12", kind: "not_checked",
        title: "Licence number: not given",
        detail: "No licence number was entered, so the licence could not be looked up by its number. Ask the agent for the licence number. A licensed agent can give it at once.",
      });
      return;
    }
    ctx.scratch.numberEntered = true;
    const parsed = parseLicenceNumber(entered, await ctx.data.zones());
    if (!parsed) {
      ctx.result.findings.push({
        code: "number.unreadable", requirement: "FR-12", kind: "attention",
        title: "The licence number could not be read",
        detail: `"${entered}" is not written like a Bureau licence number. A licence number is a number followed by the letters of the Protector zone, for example 3555/RWP.`,
        facts: [{ label: "Licence number", entered }],
      });
      return;
    }
    const found = await ctx.data.licencesByNumber(parsed.number, parsed.zoneCode);
    if (found.length === 1) {
      const licence = found[0];
      ctx.result.matched = { licence, by: "number" };
      ctx.result.findings.push({
        code: "number.found", requirement: "FR-12", kind: "information",
        title: "A licence with this number is on the Bureau's list",
        detail: `Licence ${formatLicenceNumber(licence.licenceNumber, licence.zoneCode)} is recorded in the name "${licence.title ?? "not given"}". The details below come from that record.` +
          (parsed.unknownZone ? ` The zone "${parsed.unknownZone}" you wrote was not recognised, so the licence was found by its number alone.` : ""),
        facts: [{ label: "Licence number", entered, official: formatLicenceNumber(licence.licenceNumber, licence.zoneCode) }],
      });
      return;
    }
    if (found.length > 1) {
      ctx.result.findings.push({
        code: "number.several", requirement: "FR-12", kind: "attention",
        title: "More than one licence has this number",
        detail: `The number ${parsed.number} is on the Bureau's list under more than one zone: ${found.map((l) => formatLicenceNumber(l.licenceNumber, l.zoneCode)).join(", ")}. Enter the number with its zone letters, as the agent writes it.`,
        facts: [{ label: "Licence number", entered }],
      });
      return;
    }
    // Not found. If the zone was given, say whether the number exists under another zone.
    const elsewhere = parsed.zoneCode ? await ctx.data.licencesByNumber(parsed.number, null) : [];
    if (elsewhere.length > 0) {
      ctx.scratch.numberElsewhere = `The number ${parsed.number} is on the list under a different zone: ${elsewhere.map((l) => `${formatLicenceNumber(l.licenceNumber, l.zoneCode)} (${l.title ?? "title not given"})`).join(", ")}.`;
    }
    const source = ctx.result.sources.find((s) => s.source === "licence_list");
    if (source && notComplete(source.coverage)) {
      ctx.result.findings.push({
        code: "number.not_confirmed", requirement: "FR-12", kind: "attention",
        title: "This licence number could not be confirmed",
        basis: `${source.label}, collected on ${formatDate(source.collectionDate)}, of which only a part is stored`,
        detail:
          `The licence number "${entered}" is not among the licences this system holds. ${holdsText("licence_list", source.coverage)}, so a licence that is not among them may still exist.` +
          (ctx.scratch.numberElsewhere ? ` ${ctx.scratch.numberElsewhere}` : "") +
          " Check that the number was copied correctly, ask the agent to show the licence itself, and check the number with the Bureau or at a Protector of Emigrants office.",
        facts: [{ label: "Licence number", entered, official: "not among the stored licences" }],
      });
      return;
    }
    ctx.result.findings.push({
      code: "number.not_found", requirement: "FR-12", kind: "attention",
      title: "No licence found with this number",
      detail:
        `The licence number "${entered}" is not on the stored copy of the Bureau's list of licensed overseas employment promoters.` +
        (ctx.scratch.numberElsewhere ? ` ${ctx.scratch.numberElsewhere}` : "") +
        " Check that the number was copied correctly, and ask the agent to show the licence itself.",
      facts: [{ label: "Licence number", entered, official: "not on the list" }],
    });
  },
};

/**
 * FR-28 (first hard rule): an offer made through an agent for which no licence was found.
 *
 *   licence matched (by number or by name)                          -> nothing added here
 *   "possible copycat" already raised                               -> nothing added (that flag is itself a hard rule)
 *   a similar licensed name exists but nothing ties the offer to it -> nothing added ("not confirmed" is a weighted flag)
 *   number unreadable or under several zones, and no name entered   -> nothing added (the search could not be made)
 *   anything else with no licence matched:
 *       stored licence list complete      -> "No licence was found for this agent"         (agent.no_licence, hard rule)
 *       stored licence list not complete  -> "This agent's licence could not be confirmed" (agent.licence_not_confirmed, weighted)
 *
 * Fix round after the live test of 6 December 2026:
 *   Problem 2. "Not in the stored copy" is "not licensed" only when the stored copy is the whole list. While the
 *     list is not complete (or its total is not known) the agent may be on a page that was not uploaded, so the
 *     finding says only that the licence could not be confirmed, and says how much of the list is stored. The
 *     same is said at the top of the result (a notice), whenever no licence was matched on an incomplete list.
 *     On an incomplete list "no similar name on the list" rests on the same absence, so it is part of this one
 *     reason and not a second one; the nearest stored names are still shown.
 *   Problem 5d. One fact, one reason: "No licence found with this number" is not kept beside this finding.
 *     The number searched for, and the note that it exists under another zone, are carried in this one finding.
 */
import { formatDate } from "@/domain/dates";
import { COVERAGE_NOTICE_CODE, holdsText, notComplete } from "../coverage";
import type { CheckFilter, Fact } from "../types";

/** Findings that only say "not on the stored list". On an incomplete list they are folded into the one "could not be confirmed" reason. */
const ABSENT_NAME = ["closest.none", "closest.listed"];
const ABSENT_NUMBER = ["number.not_found", "number.not_confirmed"];

export const agentOutcomeFilter: CheckFilter = {
  name: "no licence found",
  requirements: ["FR-28"],
  async apply(ctx) {
    if (ctx.result.matched) return;
    const source = ctx.result.sources.find((s) => s.source === "licence_list");
    const partial = source && notComplete(source.coverage) ? source.coverage : null;
    if (partial) {
      // Problem 2: said plainly at the top of the result, whatever else was found.
      ctx.result.notice = {
        code: COVERAGE_NOTICE_CODE, requirement: "FR-28",
        title: "The stored licence list is not complete",
        detail: `${holdsText("licence_list", partial)}. No licence was matched to this offer, but an agent who is not among the stored licences may still be licensed. This result cannot tell you whether this agent holds a licence. Check the licence with the Bureau or at a Protector of Emigrants office.`,
      };
    }
    const has = (code: string) => ctx.result.findings.some((f) => f.code === code);
    if (has("copycat.possible") || has("copycat.not_confirmed")) return;
    if ((has("number.unreadable") || has("number.several")) && !ctx.offer.agentName) return;
    const tried = [
      ctx.offer.licenceNumber ? `the licence number "${ctx.offer.licenceNumber}"` : null,
      ctx.offer.agentName ? `the name "${ctx.offer.agentName}"` : null,
    ].filter(Boolean).join(" and ");

    // Problem 5d: the number finding says the same fact; its place, its facts and its note go into this finding.
    const numberAt = ctx.result.findings.findIndex((f) => ABSENT_NUMBER.includes(f.code));
    const facts: Fact[] = numberAt >= 0 ? ctx.result.findings[numberAt].facts ?? [] : [];
    const numberNotes = numberAt >= 0 ? `${ctx.scratch.numberElsewhere ? ` ${ctx.scratch.numberElsewhere}` : ""} Check that the number was copied correctly.` : "";
    const hadNames = has("closest.listed");
    ctx.result.findings = ctx.result.findings.filter((f, i) => i !== numberAt && !(partial && ABSENT_NAME.includes(f.code)));
    const put = (f: (typeof ctx.result.findings)[number]) => {
      if (numberAt >= 0) ctx.result.findings.splice(numberAt, 0, f); // where the number finding stood
      else ctx.result.findings.push(f);
    };

    if (partial && source) {
      put({
        code: "agent.licence_not_confirmed", requirement: "FR-28", kind: "attention",
        title: "This agent's licence could not be confirmed",
        basis: `${source.label}, collected on ${formatDate(source.collectionDate)}, of which only a part is stored`,
        detail:
          `The licences this system holds were searched for ${tried}, and no licence was found among them. ` +
          `${holdsText("licence_list", partial)}, so an agent who is not among them may still be licensed.${numberNotes}` +
          (hadNames ? " The nearest names among the stored licences are shown below." : "") +
          " Ask the agent for the licence number and to show the licence itself, and check it with the Bureau or at a Protector of Emigrants office before you pay anything or hand over your passport.",
        ...(facts.length > 0 ? { facts: facts.map((f) => ({ ...f, official: "not among the stored licences" })) } : {}),
      });
      return;
    }
    put({
      code: "agent.no_licence", requirement: "FR-28", kind: "attention",
      title: "No licence was found for this agent",
      detail:
        `The stored copy of the Bureau's list of licensed overseas employment promoters was searched for ${tried}, and no licence was found.${numberNotes} ` +
        "Only a licensed overseas employment promoter may recruit for a job abroad. Do not pay or hand over your passport until the agent shows a licence that you have checked with the Bureau or the Protector of Emigrants.",
      ...(facts.length > 0 ? { facts } : {}),
    });
  },
};

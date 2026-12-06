/**
 * FR-28 (first hard rule): an offer made through an agent for which no licence was found.
 *
 *   licence matched (by number or by name)                          -> nothing added here
 *   "possible copycat" already raised                               -> nothing added (that flag is itself a hard rule)
 *   a similar licensed name exists but nothing ties the offer to it -> nothing added ("not confirmed" is a weighted flag)
 *   number unreadable or under several zones, and no name entered   -> nothing added (the search could not be made)
 *   anything else with no licence matched                           -> "No licence found for this agent"
 */
import type { CheckFilter } from "../types";

export const agentOutcomeFilter: CheckFilter = {
  name: "no licence found",
  requirements: ["FR-28"],
  async apply(ctx) {
    if (ctx.result.matched) return;
    const has = (code: string) => ctx.result.findings.some((f) => f.code === code);
    if (has("copycat.possible") || has("copycat.not_confirmed")) return;
    if ((has("number.unreadable") || has("number.several")) && !ctx.offer.agentName) return;
    const tried = [
      ctx.offer.licenceNumber ? `the licence number "${ctx.offer.licenceNumber}"` : null,
      ctx.offer.agentName ? `the name "${ctx.offer.agentName}"` : null,
    ].filter(Boolean).join(" and ");
    ctx.result.findings.push({
      code: "agent.no_licence", requirement: "FR-28", kind: "attention",
      title: "No licence was found for this agent",
      detail:
        `The stored copy of the Bureau's list of licensed overseas employment promoters was searched for ${tried}, and no licence was found. ` +
        "Only a licensed overseas employment promoter may recruit for a job abroad. Do not pay or hand over your passport until the agent shows a licence that you have checked with the Bureau or the Protector of Emigrants.",
    });
  },
};

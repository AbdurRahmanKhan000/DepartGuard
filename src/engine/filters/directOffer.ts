/** FR-76: the agent checks and the permission checks apply only to an offer made through an agent. */
import type { CheckFilter } from "../types";

export const directOfferFilter: CheckFilter = {
  name: "direct offer",
  requirements: ["FR-76"],
  async apply(ctx) {
    if (ctx.offer.offerType !== "direct") return;
    ctx.result.findings.push({
      code: "direct.agent_checks_not_applied", requirement: "FR-76", kind: "information",
      title: "Direct offer: the agent and permission checks were not applied",
      detail:
        "You said this offer comes straight from the employer, with no agent in between. The licence checks and the permission check apply only to offers made through an agent, so they were not applied. The money checks below were made. " +
        "If any person or office in Pakistan is arranging this job for you or asking you for money, treat the offer as one made through an agent and check it again that way.",
    });
  },
};

/** Wraps a filter so that it runs only for an offer made through an agent. */
export function agentOnly(filter: CheckFilter): CheckFilter {
  return { name: filter.name, requirements: filter.requirements, apply: async (ctx) => { if (ctx.offer.offerType !== "direct") await filter.apply(ctx); } };
}

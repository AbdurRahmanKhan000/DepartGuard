/** FR-76: the agent checks and the permission checks apply only to an offer made through an agent. */
import type { Offer } from "@/domain/types";
import type { CheckFilter, Notice } from "../types";

/** Code of the notice, and of its finding, raised when agent details were typed on a direct offer (defect D-12). */
export const DIRECT_NOTICE_CODE = "direct.details_not_checked";

const typed = (v: string | null) => v !== null && v.trim() !== "";

/** The details that belong to an agent and were typed, in the words used on the screen. */
export function typedAgentDetails(offer: Offer): string[] {
  const out: string[] = [];
  if (typed(offer.agentName)) out.push("agent name");
  if (typed(offer.licenceNumber)) out.push("licence number");
  if (typed(offer.permissionNumber)) out.push("permission number");
  return out;
}

const list = (words: string[]) => (words.length <= 1 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`);
const withArticle = (word: string) => `${/^[aeiou]/.test(word) ? "an" : "a"} ${word}`;

/**
 * Defect D-12. FR-76 leaves the agent and permission checks out of a direct offer. When the person
 * typed an agent name, a licence number or a permission number all the same, the result must not pass
 * over them in silence: this notice is shown next to the verdict. It does not change the verdict.
 */
export function directOfferNotice(offer: Offer): Notice | null {
  if (offer.offerType !== "direct") return null;
  const words = typedAgentDetails(offer);
  if (words.length === 0) return null;
  return {
    code: DIRECT_NOTICE_CODE, requirement: "FR-76",
    title: `Not checked: the ${list(words)} you typed`,
    detail:
      `You typed ${list(words.map(withArticle))}, but you marked this offer as direct from the employer, so ${words.length === 1 ? "that detail was" : "those details were"} not checked against the Bureau's lists. ` +
      `If any person or office in Pakistan is arranging this job for you or asking you for money, check the offer again and choose "Through an agent".`,
  };
}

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
    const notice = directOfferNotice(ctx.offer);
    if (notice) {
      ctx.result.notice = notice;
      ctx.result.findings.push({ code: notice.code, requirement: notice.requirement, kind: "information", title: notice.title, detail: notice.detail, basis: "The details you entered" });
    }
  },
};

/** Wraps a filter so that it runs only for an offer made through an agent. */
export function agentOnly(filter: CheckFilter): CheckFilter {
  return { name: filter.name, requirements: filter.requirements, apply: async (ctx) => { if (ctx.offer.offerType !== "direct") await filter.apply(ctx); } };
}

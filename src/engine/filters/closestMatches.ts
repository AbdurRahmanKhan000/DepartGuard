/** FR-13: list the closest licensed matches by title, proprietor name and city. */
import { normaliseName } from "@/domain/text";
import { licenceCityMatches, licenceNameCloseness } from "../compare";
import type { CheckFilter, ClosestMatch } from "../types";

/** Design values (open issue 14). */
export const CLOSEST_LIST_LENGTH = 5;
export const MIN_LISTED_SCORE = 0.35;
const CITY_BONUS = 0.05;

export const closestMatchesFilter: CheckFilter = {
  name: "closest licensed matches",
  requirements: ["FR-13"],
  async apply(ctx) {
    if (ctx.result.matched) return; // found by its exact number: FR-13 is not needed
    const name = ctx.offer.agentName;
    if (!name) {
      ctx.result.findings.push({
        code: "name.not_given", requirement: "FR-13", kind: "not_checked",
        title: "Agent name: not given",
        detail: "No agent name was entered, so the list could not be searched for similar licensed names.",
      });
      return;
    }
    const candidates = await ctx.data.nearestByName(normaliseName(name));
    const ranked: ClosestMatch[] = candidates
      .map((licence) => {
        const closeness = licenceNameCloseness(name, licence, true);
        const titleCloseness = licenceNameCloseness(name, licence, false);
        const cityMatches = ctx.offer.officeCity ? licenceCityMatches(ctx.offer.officeCity, licence) : null;
        return { licence, score: closeness.score, nameClose: titleCloseness.close, cityMatches };
      })
      .filter((m) => m.nameClose || m.score >= MIN_LISTED_SCORE)
      .sort(
        (a, b) =>
          b.score + (b.cityMatches ? CITY_BONUS : 0) - (a.score + (a.cityMatches ? CITY_BONUS : 0)) ||
          a.licence.licenceNumber - b.licence.licenceNumber ||
          a.licence.zoneCode.localeCompare(b.licence.zoneCode),
      );
    ctx.scratch.nameCandidates = ranked;
    ctx.result.closest = ranked.slice(0, CLOSEST_LIST_LENGTH);
    if (ranked.length === 0) {
      ctx.result.findings.push({
        code: "closest.none", requirement: "FR-13", kind: "attention",
        title: "No licensed agent with a similar name was found",
        detail: `Nothing on the stored copy of the Bureau's list has a name close to "${name}". Only licensed overseas employment promoters may recruit for jobs abroad. Ask the agent for the licence number and check again with it.`,
        facts: [{ label: "Agent name", entered: name, official: "no similar name on the list" }],
      });
    }
  },
};

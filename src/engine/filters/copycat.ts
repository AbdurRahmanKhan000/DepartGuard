/**
 * FR-14: possible copycat.
 * Applies only when the offer is not tied to a licence by its exact number.
 *   name close to a licensed title + an entered phone or city that does not match  -> "possible copycat"
 *   name close + every entered phone/city matches (at least one entered)            -> licence matched by name
 *   name close + neither phone nor city entered                                     -> not confirmed
 */
import { formatLicenceNumber } from "@/domain/licenceNumber";
import { licenceCities, licenceCityMatches, licencePhoneMatches } from "../compare";
import type { CheckFilter, Fact } from "../types";

export const copycatFilter: CheckFilter = {
  name: "possible copycat",
  requirements: ["FR-14"],
  async apply(ctx) {
    if (ctx.result.matched?.by === "number") return;
    const { agentName, phone, officeCity } = ctx.offer;
    if (!agentName) return;
    const close = ctx.scratch.nameCandidates.filter((c) => c.nameClose);
    if (close.length === 0) {
      if (ctx.scratch.nameCandidates.length > 0) {
        ctx.result.findings.push({
          code: "closest.listed", requirement: "FR-13", kind: "attention",
          title: "No licence matched; the closest licensed names are listed",
          detail: `No licensed title is close enough to "${agentName}" to be taken as the same name. The nearest names on the Bureau's list are shown below. Ask the agent for the licence number and check again with it.`,
        });
      }
      return;
    }

    if (!phone && !officeCity) {
      const nearest = close[0].licence;
      ctx.result.findings.push({
        code: "copycat.not_confirmed", requirement: "FR-14", kind: "attention",
        title: "Not confirmed: a similar licensed name exists, but there is nothing to tie this offer to it",
        detail: `The name "${agentName}" is close to the licensed title "${nearest.title}" (${formatLicenceNumber(nearest.licenceNumber, nearest.zoneCode)}). No phone number or office city was entered, so it cannot be told whether this offer comes from that licence holder. Ask the agent for the licence number and check again with it.`,
        facts: [
          { label: "Agent name", entered: agentName, official: nearest.title ?? "not given" },
          { label: "Phone", entered: "not given" },
          { label: "Office city", entered: "not given" },
        ],
      });
      return;
    }

    const judged = close.map((c) => {
      const phoneOk = phone ? licencePhoneMatches(phone, c.licence) : null;
      const cityOk = officeCity ? licenceCityMatches(officeCity, c.licence) : null;
      return { ...c, phoneOk, cityOk, allMatch: phoneOk !== false && cityOk !== false };
    });

    const agreeing = judged.filter((c) => c.allMatch);
    if (agreeing.length > 0) {
      const best = agreeing[0];
      ctx.result.matched = { licence: best.licence, by: "name" };
      const others = agreeing.length - 1;
      ctx.result.findings.push({
        code: "name.matched", requirement: "FR-14", kind: "information",
        title: "Licence matched by name, not by number",
        detail:
          `The name and the ${[phone ? "phone number" : null, officeCity ? "office city" : null].filter(Boolean).join(" and ")} you entered agree with licence ${formatLicenceNumber(best.licence.licenceNumber, best.licence.zoneCode)}, "${best.licence.title}". ` +
          "This match rests on the name, because no licence number tied the offer to the licence. Ask the agent for the licence number to make sure." +
          (others > 0 ? ` ${others} other licence${others > 1 ? "s" : ""} with a similar name also agree with what you entered; the licence number would settle which one it is.` : ""),
      });
      return;
    }

    const nearest = judged[0];
    const facts: Fact[] = [{ label: "Agent name", entered: agentName, official: nearest.licence.title ?? "not given" }];
    const wrong: string[] = [];
    if (phone) {
      facts.push({ label: "Phone", entered: phone, official: nearest.phoneOk ? "matches the official record" : nearest.licence.phones.join(", ") || "no phone on the official record" });
      if (!nearest.phoneOk) wrong.push("the phone number");
    } else facts.push({ label: "Phone", entered: "not given" });
    if (officeCity) {
      facts.push({ label: "Office city", entered: officeCity, official: nearest.cityOk ? "matches the official record" : licenceCities(nearest.licence).join(", ") || "no city on the official record" });
      if (!nearest.cityOk) wrong.push("the office city");
    } else facts.push({ label: "Office city", entered: "not given" });

    ctx.result.findings.push({
      code: "copycat.possible", requirement: "FR-14", kind: "attention",
      title: "Possible copycat of a licensed name",
      detail:
        `The name "${agentName}" closely resembles the licensed title "${nearest.licence.title}" (${formatLicenceNumber(nearest.licence.licenceNumber, nearest.licence.zoneCode)}), but ${wrong.join(" and ")} you entered ${wrong.length > 1 ? "do" : "does"} not match that licence's official record. ` +
        "Some people use a name close to a licensed agency's name. This does not prove anything about the person who made the offer. Ask for the licence number, and contact the licensed agency on the phone number in the official record to ask whether the offer is theirs.",
      facts,
    });
  },
};

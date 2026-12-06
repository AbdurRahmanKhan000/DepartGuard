/** FR-16: compare the entered agent name, phone number and office city with the matched licence's official record. */
import { licenceCities, licenceCityMatches, licenceNameCloseness, licencePhoneMatches, allPhones, nameWordForms } from "../compare";
import type { CheckFilter, Finding } from "../types";

export const detailsComparisonFilter: CheckFilter = {
  name: "comparison with the official record",
  requirements: ["FR-16"],
  async apply(ctx) {
    const matched = ctx.result.matched;
    if (!matched) return; // nothing to compare with
    const l = matched.licence;
    const { agentName, phone, officeCity } = ctx.offer;
    const push = (f: Omit<Finding, "requirement">) => ctx.result.findings.push({ ...f, requirement: "FR-16" });

    // Agent name against the licence title and the proprietor name.
    const officialNames = [l.title, l.proprietor].filter(Boolean).join(" / ") || "not given";
    if (!agentName) {
      push({ code: "compare.name.not_checked", kind: "not_checked", title: "Agent name: not checked", detail: "No agent name was entered, so it was not compared with the official record.", facts: [{ label: "Agent name", entered: "not given", official: officialNames }] });
    } else if (licenceNameCloseness(agentName, l, true, await nameWordForms(ctx.data)).close) {
      push({ code: "compare.name.matches", kind: "matches", title: "Agent name: matches the official record", detail: `The name you entered agrees with the licence title or the proprietor name on the official record.`, facts: [{ label: "Agent name", entered: agentName, official: officialNames }] });
    } else {
      push({ code: "compare.name.mismatch", kind: "attention", title: "Agent name: does not match the official record", detail: `The name you entered is different from the licence title and the proprietor name recorded for this licence. A licence number can be borrowed or copied; ask the agent why the name differs.`, facts: [{ label: "Agent name", entered: agentName, official: officialNames }] });
    }

    // Phone against every phone number on the record.
    const officialPhones = allPhones(l).join(", ") || "no phone on the official record";
    if (!phone) {
      push({ code: "compare.phone.not_checked", kind: "not_checked", title: "Phone number: not checked", detail: "No phone number was entered, so it was not compared with the official record.", facts: [{ label: "Phone", entered: "not given", official: officialPhones }] });
    } else if (licencePhoneMatches(phone, l)) {
      push({ code: "compare.phone.matches", kind: "matches", title: "Phone number: matches the official record", detail: "The phone number you entered is one of the numbers on the official record.", facts: [{ label: "Phone", entered: phone, official: officialPhones }] });
    } else {
      push({ code: "compare.phone.mismatch", kind: "attention", title: "Phone number: does not match the official record", detail: "The phone number you entered is not among the numbers on the official record of this licence. Agents do change numbers, so call a number from the official record to confirm the offer.", facts: [{ label: "Phone", entered: phone, official: officialPhones }] });
    }

    // Office city against the head office city and every branch city.
    const officialCities = licenceCities(l).join(", ") || "no city on the official record";
    if (!officeCity) {
      push({ code: "compare.city.not_checked", kind: "not_checked", title: "Office city: not checked", detail: "No office city was entered, so it was not compared with the official record.", facts: [{ label: "Office city", entered: "not given", official: officialCities }] });
    } else if (licenceCityMatches(officeCity, l)) {
      push({ code: "compare.city.matches", kind: "matches", title: "Office city: matches the official record", detail: "The city you entered is the head office city or a branch city on the official record.", facts: [{ label: "Office city", entered: officeCity, official: officialCities }] });
    } else {
      push({ code: "compare.city.mismatch", kind: "attention", title: "Office city: does not match the official record", detail: "The city you entered is not the head office city or a branch city on the official record of this licence. A licensed agent may work only from its registered offices.", facts: [{ label: "Office city", entered: officeCity, official: officialCities }] });
    }
  },
};

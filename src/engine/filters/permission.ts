/**
 * FR-21, FR-22, FR-23: the permission number.
 *   FR-21  is the permission number on the stored foreign jobs list?
 *   FR-22  does the permission belong to the licence matched for the agent?
 *   FR-23  do the promised country, job title and salary agree with the permission record?
 * Runs only for an offer made through an agent (FR-76).
 */
import { formatDate } from "@/domain/dates";
import { formatLicenceNumber } from "@/domain/licenceNumber";
import { nameCloseness } from "@/domain/similarity";
import { containsWords, normaliseCity, normaliseName } from "@/domain/text";
import type { ForeignJob, Licence } from "@/domain/types";
import { holdsText, notComplete } from "../coverage";
import type { CheckContext, CheckFilter, Finding } from "../types";

/** "4768808", "No. 4768808" or "4768 808" give "4768808"; anything that is not 4 to 12 digits gives null. */
export function readPermissionNumber(entered: string): string | null {
  const digits = entered.replace(/^(permission|perm\.?|no\.?|number|#|:|\s)+/gi, "").replace(/[\s-]/g, "");
  return /^\d{4,12}$/.test(digits) ? digits : null;
}

/** FR-22: true when the job line names the given licence as its holder. */
export function heldBy(line: ForeignJob, licence: Licence): boolean {
  if (line.oepLicenceNumber !== licence.licenceNumber) return false;
  if (line.oepZoneCode) return line.oepZoneCode === licence.zoneCode;
  // The zone is written as a city name whose code the system does not know yet:
  // the licence is tied by its number together with the holder's name.
  return nameCloseness(normaliseName(line.oepName), normaliseName(licence.title)).close;
}

export function sameCountry(entered: string, line: ForeignJob, aliases: { alias: string; country: string }[]): boolean {
  const e = normaliseCity(entered);
  const official = normaliseCity(line.country);
  if (!e || !official) return false;
  if (e === official || containsWords(official, e) || containsWords(e, official)) return true;
  if (aliases.some((a) => a.alias === e && a.country === official)) return true;
  // A city of the job entered in place of the country ("Riyadh") agrees with "Riyadh, Saudi Arabia".
  return containsWords(normaliseCity(line.placeOfDuty), e);
}

export function sameJobTitle(entered: string, line: ForeignJob): boolean {
  const e = normaliseName(entered);
  const official = normaliseName(line.jobTitle);
  if (!e || !official) return false;
  return e === official || containsWords(official, e) || containsWords(e, official) || nameCloseness(e, official).close;
}

const holderText = (l: ForeignJob) =>
  l.oepLicenceNumber === null ? "not given" : `${l.oepLicenceNumber}/${l.oepZoneName ?? "zone not given"}${l.oepName ? `, ${l.oepName}` : ""}`;

export const permissionFilter: CheckFilter = {
  name: "permission",
  requirements: ["FR-21", "FR-22", "FR-23"],
  async apply(ctx: CheckContext) {
    const push = (f: Finding) => ctx.result.findings.push(f);
    const source = ctx.result.sources.find((s) => s.source === "foreign_jobs");
    const entered = ctx.offer.permissionNumber;
    if (!entered) {
      push({
        code: "permission.not_given", requirement: "FR-21", kind: "not_checked",
        title: "Permission number: not given",
        detail: "No permission number was entered, so the job could not be looked up on the Bureau's list of approved foreign jobs, and the promised country, job and salary could not be compared with it. A licensed agent must hold the Bureau's permission for a job before recruiting for it. Ask the agent for the permission number.",
      });
      return;
    }
    if (!source) {
      push({
        code: "permission.no_data", requirement: "FR-21", kind: "not_checked",
        title: "Permission number: not checked",
        detail: "The Bureau's list of approved foreign jobs has not been loaded into the system yet, so the permission number could not be looked up.",
      });
      return;
    }
    const basis = `${source.label}, collected on ${formatDate(source.collectionDate)}`;
    const number = readPermissionNumber(entered);
    if (!number) {
      push({
        code: "permission.unreadable", requirement: "FR-21", kind: "attention", basis,
        title: "The permission number could not be read",
        detail: `"${entered}" is not written like a Bureau permission number, which is a number only, for example 4768808. Ask the agent to show the permission itself.`,
        facts: [{ label: "Permission number", entered }],
      });
      return;
    }
    const lines = await ctx.data.permissionLines(number);
    if (lines.length === 0 && notComplete(source.coverage)) {
      // Fix round, problem 2: the stored jobs list is not the whole list, so "not found" proves nothing.
      push({
        code: "permission.not_confirmed", requirement: "FR-21", kind: "attention",
        basis: `${basis}, of which only a part is stored`,
        title: "This permission number could not be confirmed",
        detail: `Permission number ${number} is not among the job lines this system holds. ${holdsText("foreign_jobs", source.coverage)}, so a permission that is not among them may still exist. Check that the number was copied correctly, ask the agent to show the permission itself, and check it with the Bureau or at a Protector of Emigrants office.`,
        facts: [{ label: "Permission number", entered, official: "not among the stored job lines" }],
      });
      return;
    }
    if (lines.length === 0) {
      push({
        code: "permission.not_found", requirement: "FR-21", kind: "attention", basis,
        title: "No permission found with this number",
        detail: `Permission number ${number} is not on the stored copy of the Bureau's list of approved foreign jobs, which was collected on ${formatDate(source.collectionDate)}. A permission granted after that date, or one whose jobs have all been filled, may not be on the stored copy. Check that the number was copied correctly and ask the agent to show the permission itself.`,
        facts: [{ label: "Permission number", entered, official: "not on the list" }],
      });
      return;
    }
    ctx.result.permission = lines;
    const first = lines[0];
    push({
      code: "permission.found", requirement: "FR-21", kind: "information", basis,
      title: "A permission with this number is on the Bureau's list",
      detail: `Permission ${number} was granted on ${formatDate(first.grantDate)} to ${holderText(first)}. It covers ${lines.length === 1 ? "this job" : `these ${lines.length} jobs`}: ${lines.map((l) => `${l.jobTitle ?? "job title not given"} (${l.salaryText ?? "salary not given"}; ${l.placeOfDuty ?? "place not given"})`).join("; ")}.`,
      facts: [{ label: "Permission number", entered, official: number }],
    });

    // FR-22 ---------------------------------------------------------------------------
    const matched = ctx.result.matched?.licence ?? null;
    if (!matched) {
      push({
        code: "permission.holder_not_checked", requirement: "FR-22", kind: "not_checked",
        title: "Holder of the permission: not checked",
        detail: `No licence was matched for the agent, so it could not be checked whether the permission belongs to the agent's licence. The list names ${holderText(first)} as its holder.`,
      });
    } else {
      const licenceText = `${formatLicenceNumber(matched.licenceNumber, matched.zoneCode)}, ${matched.title ?? "title not given"}`;
      const facts = [{ label: "Holder of the permission", entered: licenceText, official: holderText(first) }];
      if (lines.some((l) => heldBy(l, matched))) {
        const byName = lines.find((l) => heldBy(l, matched))!.oepZoneCode === null;
        push({
          code: "permission.holder_matches", requirement: "FR-22", kind: "matches", basis,
          title: "The permission belongs to the agent's licence",
          detail: `The Bureau's list names licence ${holderText(first)} as the holder of this permission, which is the licence matched for the agent.` +
            (byName ? ` The zone "${first.oepZoneName}" has no zone code in the system yet, so the two were tied by the licence number together with the holder's name.` : ""),
          facts,
        });
      } else {
        push({
          code: "permission.other_licence", requirement: "FR-22", kind: "attention", basis,
          title: "The permission belongs to a different licence",
          detail: `The Bureau's list names ${holderText(first)} as the holder of permission ${number}. The licence matched for the agent is ${licenceText}. A permission may be used only by the licence it was granted to. Ask the agent why the permission is in another name.`,
          facts,
        });
      }
    }

    // FR-23 ---------------------------------------------------------------------------
    const { destinationCountry, jobTitle, promisedSalary } = ctx.offer;
    const aliases = destinationCountry ? await ctx.data.countryAliases() : [];
    const countries = [...new Set(lines.map((l) => l.country).filter(Boolean))].join(", ") || "not given";
    if (!destinationCountry) {
      push({ code: "permission.country_not_checked", requirement: "FR-23", kind: "not_checked", title: "Country of the job: not checked", detail: "No country was entered, so it was not compared with the permission record.", facts: [{ label: "Country", entered: "not given", official: countries }] });
    } else if (lines.some((l) => sameCountry(destinationCountry, l, aliases))) {
      push({ code: "permission.country_matches", requirement: "FR-23", kind: "matches", basis, title: "Country of the job: matches the permission", detail: "The country you were promised is the country on the permission record.", facts: [{ label: "Country", entered: destinationCountry, official: countries }] });
    } else {
      push({ code: "permission.country_differs", requirement: "FR-23", kind: "attention", basis, title: "Country of the job: differs from the permission", detail: `You were promised a job in ${destinationCountry}. The permission is for ${countries}. A permission is valid only for the country it names.`, facts: [{ label: "Country", entered: destinationCountry, official: countries }] });
    }

    const titles = lines.map((l) => l.jobTitle ?? "not given").join("; ");
    const titleLines = jobTitle ? lines.filter((l) => sameJobTitle(jobTitle, l)) : [];
    if (!jobTitle) {
      push({ code: "permission.job_not_checked", requirement: "FR-23", kind: "not_checked", title: "Job title: not checked", detail: "No job title was entered, so it was not compared with the permission record.", facts: [{ label: "Job title", entered: "not given", official: titles }] });
    } else if (titleLines.length > 0) {
      push({ code: "permission.job_matches", requirement: "FR-23", kind: "matches", basis, title: "Job title: matches the permission", detail: "The job you were promised is a job on the permission record.", facts: [{ label: "Job title", entered: jobTitle, official: titles }] });
    } else {
      push({ code: "permission.job_differs", requirement: "FR-23", kind: "attention", basis, title: "Job title: differs from the permission", detail: `You were promised the job "${jobTitle}". The permission is for: ${titles}. The words may only be written differently, so ask the agent which job on the permission is yours and make sure the contract names the same job.`, facts: [{ label: "Job title", entered: jobTitle, official: titles }] });
    }

    const salaryLines = (titleLines.length > 0 ? titleLines : lines).filter((l) => l.salaryMin !== null && l.salaryMax !== null);
    const salaries = [...new Set((titleLines.length > 0 ? titleLines : lines).map((l) => l.salaryText ?? "not given"))].join("; ");
    if (promisedSalary === null) {
      push({ code: "permission.salary_not_checked", requirement: "FR-23", kind: "not_checked", title: "Salary: not checked", detail: "No promised salary was entered, so it was not compared with the permission record.", facts: [{ label: "Salary a month", entered: "not given", official: salaries }] });
    } else if (salaryLines.length === 0) {
      push({ code: "permission.salary_not_on_record", requirement: "FR-23", kind: "not_checked", title: "Salary: not checked", detail: "The permission record gives no salary, so the promised salary could not be compared with it.", facts: [{ label: "Salary a month", entered: promisedSalary.toLocaleString("en"), official: "not given" }] });
    } else {
      const tolerance = (await ctx.data.verdictSettings()).salaryTolerancePercent / 100;
      const min = Math.min(...salaryLines.map((l) => l.salaryMin!));
      const max = Math.max(...salaryLines.map((l) => l.salaryMax!));
      const facts = [{ label: "Salary a month", entered: promisedSalary.toLocaleString("en"), official: salaries }];
      const currency = salaryLines[0].salaryCurrency ? ` The permission gives the salary in ${salaryLines[0].salaryCurrency}; the comparison is right only if the salary you entered is in the same money.` : "";
      if (promisedSalary >= min * (1 - tolerance) && promisedSalary <= max * (1 + tolerance)) {
        push({ code: "permission.salary_matches", requirement: "FR-23", kind: "matches", basis, title: "Salary: matches the permission", detail: `The salary you were promised agrees with the permission record.${currency}`, facts });
      } else {
        const higher = promisedSalary > max;
        push({
          code: "permission.salary_differs", requirement: "FR-23", kind: "attention", basis,
          title: "Salary: differs from the permission",
          detail: `You were promised ${promisedSalary.toLocaleString("en")} a month. The permission record says ${salaries}. ` +
            (higher ? "The promise is higher than the salary the Bureau approved. The salary in the approved contract is the one the employer has to pay." : "The promise is lower than the salary the Bureau approved. Ask why, and make sure the contract carries the approved salary.") + currency,
          facts,
        });
      }
    }
  },
};

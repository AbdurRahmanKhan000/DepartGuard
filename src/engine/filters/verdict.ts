/**
 * FR-28 to FR-31 and FR-77: the verdict.
 *
 *   any flag that is a hard rule                 -> "Danger"
 *   no flag at all                               -> "No red flags found"
 *   flags, point total >= the Danger point total -> "Danger"
 *   flags, point total below it                  -> "Caution"
 *
 * A flag is every finding of the kind "attention". Its weight, and whether it is a hard rule,
 * come from the stored scoring rules; nothing is weighed in program code.
 * The words "safe" and "guaranteed" are never used (FR-31).
 */
import { formatDate } from "@/domain/dates";
import type { VerdictSettings } from "@/domain/types";
import { VERDICT_LABELS, type CheckFilter, type CheckResult, type Finding, type Flag, type Verdict } from "../types";

export function decideVerdict(flags: Pick<Flag, "points" | "hardRule">[], dangerPoints: number): Pick<Verdict, "level" | "decidedBy" | "points"> {
  const points = flags.reduce((n, f) => n + f.points, 0);
  if (flags.some((f) => f.hardRule)) return { level: "danger", decidedBy: "hard_rule", points };
  if (flags.length === 0) return { level: "no_red_flags", decidedBy: "none", points: 0 };
  return { level: points >= dangerPoints ? "danger" : "caution", decidedBy: "points", points };
}

function basisOf(f: Finding, result: CheckResult): string {
  if (f.basis) return f.basis;
  const source = result.sources.find((s) => s.source === (f.code.startsWith("permission.") ? "foreign_jobs" : "licence_list"));
  return source ? `${source.label}, collected on ${formatDate(source.collectionDate)}` : "The details you entered";
}

export function toFlags(result: CheckResult, settings: VerdictSettings): Flag[] {
  const rules = new Map(settings.rules.map((r) => [r.flagCode, r]));
  return result.findings
    .filter((f) => f.kind === "attention")
    .map((f) => {
      const rule = rules.get(f.code);
      return { code: f.code, requirement: f.requirement, title: f.title, detail: f.detail, basis: basisOf(f, result), points: rule ? rule.points : settings.unlistedFlagPoints, hardRule: rule ? rule.hardRule : false };
    })
    .sort((a, b) => Number(b.hardRule) - Number(a.hardRule) || b.points - a.points);
}

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const verdictFilter: CheckFilter = {
  name: "verdict",
  requirements: ["FR-28", "FR-29", "FR-30", "FR-31", "FR-77"],
  async apply(ctx) {
    const result = ctx.result;
    const settings = await ctx.data.verdictSettings();
    result.flags = toFlags(result, settings);
    result.notMade = result.findings.filter((f) => f.kind === "not_checked").map((f) => ({ code: f.code, requirement: f.requirement, title: f.title, detail: f.detail })); // FR-77
    const decided = decideVerdict(result.flags, settings.dangerPoints);
    const notMade = result.notMade.length > 0 ? ` ${count(result.notMade.length, "check was", "checks were")} not made because a detail was not given; they are listed below.` : "";
    const hard = result.flags.filter((f) => f.hardRule);
    const summary =
      decided.level === "danger" && decided.decidedBy === "hard_rule"
        ? `${count(hard.length, "check", "checks")} found something that is a reason on its own not to go ahead: ${hard.map((f) => f.title.toLowerCase()).join("; ")}. Do not pay anything and do not hand over your passport until this has been cleared up with the Protector of Emigrants.${notMade}`
        : decided.level === "danger"
          ? `${count(result.flags.length, "red flag was", "red flags were")} raised, and together they are heavy enough for the highest warning. Do not pay anything and do not hand over your passport until each one has been cleared up.${notMade}`
          : decided.level === "caution"
            ? `${count(result.flags.length, "red flag was", "red flags were")} raised. Clear ${result.flags.length === 1 ? "it" : "each one"} up before you pay anything or hand over your passport.${notMade}`
            : `The checks that could be made raised no red flag. This says only what these checks found in the stored official records; it is not a promise about the offer.${notMade} Ask the questions and demand the documents listed below before you pay.`;
    result.verdict = { ...decided, label: VERDICT_LABELS[decided.level], dangerPoints: settings.dangerPoints, summary };
  },
};

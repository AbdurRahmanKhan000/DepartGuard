/**
 * Fix round after the live test of 6 December 2026, at unit level (no database):
 *   problem 2  — an incomplete stored list must not turn "not found" into "Danger";
 *   problem 5d — one fact is one reason ("no licence found" and "no licence found with this number").
 * The scoring rows and the setting are read from migration 0007, so the cases use the values the system ships (NFR-17).
 */
import { describe, expect } from "vitest";
import * as cheerio from "cheerio";
import { decideRoute, licenceOutcome } from "@/domain/complaint";
import type { Offer } from "@/domain/types";
import { runCheck, type CheckResult } from "@/engine";
import { adminCoverageText, COVERAGE_NOTICE_CODE, coverageOf, holdsText, percentText } from "@/engine/coverage";
import { foreignJobsPageReader } from "@/importer/foreignJobsPage";
import { licenceListPageReader } from "@/importer/licenceListPage";
import { readStatedTotal } from "@/importer/statedTotal";
import { fakeData, FIX_LIVE_RULES, job, licence, offer, SETTINGS_AFTER_FIX, SHIPPED_COMPLETE_PERCENT, sourceWithCoverage } from "../support/fakeData";
import { goodPage } from "../support/fixtureSet";
import { goodJobsPage, renderJobRow, renderJobsPage, syntheticJob } from "../support/syntheticJobs";
import { bytes, renderPage, renderRow, syntheticLicence } from "../support/syntheticPages";
import { tc } from "../support/tc";

const TODAY = "2026-12-06";
const D = SETTINGS_AFTER_FIX.dangerPoints;
const FORBIDDEN = /\b(safe|safely|guarantee\w*|fraud\w*|scam\w*|criminal\w*|cheat\w*|fake\w*|illegal\w*|guilty)\b|undefined|\bnull\b|NaN/i;
const ownWords = (s: string) => s.replace(/"[^"]*"/g, '""');

// ---- Reading the stated total -------------------------------------------------------------
const file = (name: string, html: string) => ({ name, bytes: bytes(html) });
const licenceTotal = (html: string) => { const r = licenceListPageReader.read(file("p.html", html)); return r.recognised ? r.statedTotal : `not recognised: ${r.reason}`; };
const jobsTotal = (html: string) => { const r = foreignJobsPageReader.read(file("j.html", html)); return r.recognised ? r.statedTotal : `not recognised: ${r.reason}`; };
const licenceRows = [1, 2, 3].map((n) => renderRow(syntheticLicence(n)));
const jobRows = [1, 2, 3].map((n) => renderJobRow(syntheticJob(n)));
const LICENCE_LINE = /<p><strong>Showing[^<]*<\/strong><\/p>/;
const JOBS_LINE = /<p>Showing[^<]*<\/p>/;
/** The line as the Bureau's foreign jobs page prints it: broken over three lines, with a thousands comma. */
const BUREAU_JOBS_LINE = "<p><strong>Showing 1\n                    - 50 records of the\n                    total 19,763 records</strong></p>";
const BUREAU_LICENCE_LINE = "<p><strong>Showing 1 - 50 licences of the total 5357 licences.</strong></p>";

describe("FL2: the total that a saved Bureau page states (problem 2a)", () => {
  tc({ id: "UT-FL2-01", req: ["FR-01", "FR-03"], level: "Unit", technique: "Equivalence partitioning", title: "licence page: the line as the Bureau prints it", input: `a licence page with "${BUREAU_LICENCE_LINE.replace(/<[^>]+>/g, "")}" above and below the table`, expected: "stated total 5357" }, (t) => {
    const html = renderPage(licenceRows).replace(LICENCE_LINE, BUREAU_LICENCE_LINE).replace("</body>", `${BUREAU_LICENCE_LINE}</body>`);
    const got = licenceTotal(html);
    t.actual(`stated total ${got}`);
    expect(got).toBe(5357);
  });
  tc({ id: "UT-FL2-02", req: ["FR-19", "FR-20"], level: "Unit", technique: "Equivalence partitioning", title: "foreign jobs page: the line broken over three lines, with a thousands comma", input: `a jobs page with "Showing 1 / - 50 records of the / total 19,763 records" (three lines) above and below the table`, expected: "stated total 19763" }, (t) => {
    const html = renderJobsPage(jobRows).replace(JOBS_LINE, BUREAU_JOBS_LINE).replace("</body>", `${BUREAU_JOBS_LINE}</body>`);
    const got = jobsTotal(html);
    t.actual(`stated total ${got}`);
    expect(got).toBe(19763);
  });
  tc({ id: "UT-FL2-03", req: ["FR-01", "FR-19"], level: "Unit", technique: "Equivalence partitioning", title: "the test pages of the repository state their totals", input: "licence-list-page-001.html (says 5500) and foreign-jobs-page-0001.html (says 20000)", expected: "5500 and 20000; the rows are read as before (50 and 50)" }, (t) => {
    const a = licenceListPageReader.read(goodPage(1));
    const b = foreignJobsPageReader.read(goodJobsPage(1));
    if (!a.recognised || !b.recognised) throw new Error("page not recognised");
    t.actual(`licence page: total ${a.statedTotal}, ${a.rows.length} rows; jobs page: total ${b.statedTotal}, ${b.rows.length} rows`);
    expect([a.statedTotal, a.rows.length, b.statedTotal, b.rows.length]).toEqual([5500, 50, 20000, 50]);
  });
  tc({ id: "UT-FL2-04", req: ["FR-01", "FR-19"], level: "Unit", technique: "Equivalence partitioning", title: "a page without the line gives no total, never a guess", input: "a licence page and a jobs page of 3 rows each with the \"Showing ...\" line taken out", expected: "stated total null for both; the 3 rows are still read" }, (t) => {
    const a = licenceListPageReader.read(file("a.html", renderPage(licenceRows).replace(LICENCE_LINE, "")));
    const b = foreignJobsPageReader.read(file("b.html", renderJobsPage(jobRows).replace(JOBS_LINE, "")));
    if (!a.recognised || !b.recognised) throw new Error("page not recognised");
    t.actual(`licence page: total ${a.statedTotal}, ${a.rows.length} rows; jobs page: total ${b.statedTotal}, ${b.rows.length} rows`);
    expect([a.statedTotal, a.rows.length, b.statedTotal, b.rows.length]).toEqual([null, 3, null, 3]);
  });
  const odd: [string, string, number | null][] = [
    ["two lines that state different totals", `${BUREAU_LICENCE_LINE}<p>Showing 1 - 50 licences of the total 5400 licences.</p>`, null],
    ["the same total twice", `${BUREAU_LICENCE_LINE}${BUREAU_LICENCE_LINE}`, 5357],
    ["total 0", "<p>Showing 1 - 50 licences of the total 0 licences.</p>", null],
    ["a total that is not a number", "<p>Showing 1 - 50 licences of the total many licences.</p>", null],
    ["the line of the other list (records, on a licence page)", "<p>Showing 1 - 50 records of the total 19,763 records</p>", null],
    ["the line only inside a script", "<script>var s = 'Showing 1 - 50 licences of the total 9999 licences.';</script>", null],
    ["a total with thousands commas: 1,234,567", "<p>Showing 51 - 100 licences of the total 1,234,567 licences.</p>", 1234567],
    ["a number with a comma in the wrong place: 53,57", "<p>Showing 1 - 50 licences of the total 53,57 licences.</p>", null],
    ["capital letters and extra spaces", "<p>SHOWING   1 -   50   LICENCES OF THE TOTAL   5357   LICENCES</p>", 5357],
  ];
  odd.forEach(([title, lineHtml, want], i) => {
    tc({ id: `UT-FL2-${String(5 + i).padStart(2, "0")}`, req: ["FR-01", "FR-03"], level: "Unit", technique: i < 6 ? "Guideline-based" : "Boundary value analysis", title: `stated total: ${title}`, input: lineHtml.replace(/</g, "‹").slice(0, 200), expected: `stated total ${want}` }, (t) => {
      const got = readStatedTotal(cheerio.load(`<html><body>${lineHtml}\n<table><tr><td>x</td></tr></table></body></html>`), "licences");
      t.actual(`stated total ${got}`);
      expect(got).toBe(want);
    });
  });
});

// ---- Coverage -----------------------------------------------------------------------------
describe("FL2: when a stored list counts as complete (problem 2b)", () => {
  const rows: [string, number, number | null, number, boolean][] = [
    ["one fewer than the total", 5356, 5357, 100, false],
    ["exactly the total", 5357, 5357, 100, true],
    ["more than the total (the Bureau removed some since)", 5360, 5357, 100, true],
    ["one page of 107 (the owner's database on 6 December 2026)", 50, 5357, 100, false],
    ["total not known", 5357, null, 100, false],
    ["total not known, nothing required (0%)", 50, null, 0, false],
    ["setting 95%: one below 95% of 5,357 (5,089 needed)", 5089, 5357, 95, false],
    ["setting 95%: exactly at 95% of 5,357 rounded up (5,090)", 5090, 5357, 95, true],
    ["setting 95% of 200: 189", 189, 200, 95, false],
    ["setting 95% of 200: 190", 190, 200, 95, true],
    ["setting 0%: any list whose total is known", 1, 5357, 0, true],
  ];
  rows.forEach(([title, stored, total, percent, want], i) => {
    tc({ id: `UT-FL2-${20 + i}`, req: ["FR-28", "NFR-17"], level: "Unit", technique: "Boundary value analysis", title: `coverage: ${title}`, input: `stored ${stored}, stated total ${total}, coverage.complete_percent ${percent}`, expected: want ? "complete" : "not complete" }, (t) => {
      const c = coverageOf({ stored, statedTotal: total, completePercent: percent })!;
      t.actual(`${c.complete ? "complete" : "not complete"}; admin text: ${adminCoverageText("licence_list", c)}`);
      expect(c.complete).toBe(want);
    });
  });
  tc({ id: "UT-FL2-31", req: ["NFR-18"], level: "Unit", technique: "Equivalence partitioning", title: "figures not given at all (an answer kept with a case saved before this change) give no coverage", input: "a source date with no stored count, as cases saved before migration 0007 hold", expected: "coverage null: the case is worked out again by the rule of its day" }, (t) => {
    const got = [coverageOf({}), coverageOf(null), coverageOf({ statedTotal: 5357, completePercent: 100 })];
    t.actual(JSON.stringify(got));
    expect(got).toEqual([null, null, null]);
  });
  tc({ id: "UT-FL2-32", req: ["FR-28", "FR-06"], level: "Unit", technique: "Boundary value analysis", title: "the words for the worker and for the admin; a share is never rounded up to 100%", input: "50 of 5,357; 5,356 of 5,357; 1 of 5,357; 50 with no total; 5,357 of 5,357; 1 job line with no total", expected: "\"1%\" is not shown for 50 of 5,357 as more than it is (0.93% is \"less than 1%\"); 5,356 of 5,357 is \"99%\"; unknown total is said plainly; complete says \"Complete\"" }, (t) => {
    const c = (stored: number, total: number | null) => coverageOf({ stored, statedTotal: total, completePercent: 100 })!;
    const texts = [holdsText("licence_list", c(50, 5357)), holdsText("licence_list", c(50, null)), holdsText("foreign_jobs", c(50, 19763)), holdsText("foreign_jobs", c(1, null)), adminCoverageText("licence_list", c(50, 5357)), adminCoverageText("licence_list", c(5356, 5357)), adminCoverageText("licence_list", c(50, null)), adminCoverageText("licence_list", c(5357, 5357)), adminCoverageText("foreign_jobs", c(50, 19763))];
    t.actual(texts.join(" | "));
    expect(texts[0]).toBe("This system holds 50 of the 5,357 licences on the Bureau's list of licensed overseas employment promoters");
    expect(texts[1]).toBe("This system holds 50 licences and does not know how many the Bureau's list of licensed overseas employment promoters has in all");
    expect(texts[2]).toBe("This system holds 50 of the 19,763 job lines on the Bureau's list of approved foreign jobs");
    expect(texts[3]).toContain("holds 1 job line and does not know");
    expect(texts[4]).toMatch(/^Licence list: 50 of 5,357 stored \(less than 1%\)\. Not complete/);
    expect(texts[5]).toMatch(/^Licence list: 5,356 of 5,357 stored \(99%\)\. Not complete/);
    expect(texts[6]).toBe("Licence list: 50 stored; the Bureau's total is not known. Upload a saved page of this list again to learn it.");
    expect(texts[7]).toBe("Licence list: 5,357 of 5,357 stored (100%). Complete.");
    expect(texts[8]).toMatch(/^Foreign jobs list: 50 of 19,763 stored \(less than 1%\)\. Not complete/);
    expect([percentText(1, 5357), percentText(54, 5357), percentText(5357, 5357), percentText(0, 5357)]).toEqual(["less than 1%", "1%", "100%", "0%"]);
    for (const x of texts) expect(x).not.toMatch(FORBIDDEN);
  });
  tc({ id: "UT-FL2-33", req: ["NFR-17"], level: "Unit", technique: "Inspection", title: "the weights and the percentage are stored rows of migration 0007, none a hard rule", input: "db/migrations/0007_fix_live_coverage.sql", expected: "agent.licence_not_confirmed 30, number.not_confirmed 10, permission.not_confirmed 15, all weighted; coverage.complete_percent 100; the two absence weights that can meet (30 + 15) stay below the Danger total of 50" }, (t) => {
    t.actual(`${FIX_LIVE_RULES.map((r) => `${r.flagCode} ${r.points}${r.hardRule ? " hard" : ""}`).join(", ")}; complete_percent ${SHIPPED_COMPLETE_PERCENT}; Danger at ${D}`);
    expect(FIX_LIVE_RULES).toEqual([{ flagCode: "agent.licence_not_confirmed", points: 30, hardRule: false }, { flagCode: "number.not_confirmed", points: 10, hardRule: false }, { flagCode: "permission.not_confirmed", points: 15, hardRule: false }]);
    expect(SHIPPED_COMPLETE_PERCENT).toBe(100);
    expect(30 + 15).toBeLessThan(D);
    expect(10 + 15).toBeLessThan(D);
  });
});

// ---- The check: decision tables -------------------------------------------------------------
const ZARFIN = licence({ id: 1, licenceNumber: 41, zoneCode: "PWR", title: "Zarfin Gulf Overseas Services", proprietor: "Arlen Dovik", headOfficeCity: "Peshawar", phones: ["091-9000111"] });
const MELORIA = licence({ id: 2, licenceNumber: 77, zoneCode: "LHR", title: "Meloria Star Manpower Bureau", proprietor: "Bevin Halberd", headOfficeCity: "Lahore", phones: ["042-9000333"] });
const GIVEN_UP = licence({ id: 3, licenceNumber: 503, zoneCode: "LHR", title: "Brindle Coast Services", proprietor: "Corin Morvane", status: "Surrendered" });
const LAPSED = licence({ id: 4, licenceNumber: 90, zoneCode: "RWP", title: "Ostrel Lane Overseas", proprietor: "Dastan Quenby", status: "Valid", expiryDate: "2026-11-30" });
const LICENCES = [ZARFIN, MELORIA, GIVEN_UP, LAPSED];
const JOBS = [job({ permissionNumber: "5550001", oepLicenceNumber: 41, oepZoneCode: "PWR", oepName: "Zarfin Gulf Overseas Services" })];

type State = "before the fix (no figures)" | "complete" | "incomplete" | "total unknown";
const STATES: State[] = ["before the fix (no figures)", "complete", "incomplete", "total unknown"];
const sources = (licences: State, jobs: State = licences) => {
  const one = (source: "licence_list" | "foreign_jobs", s: State) =>
    s === "before the fix (no figures)" ? { source, collectionDate: "2026-12-01" }
    : s === "complete" ? sourceWithCoverage(source, 4, 4)
    : s === "incomplete" ? sourceWithCoverage(source, 50, source === "licence_list" ? 5357 : 19763)
    : sourceWithCoverage(source, 50, null);
  return [one("licence_list", licences), one("foreign_jobs", jobs)];
};
const check = (o: Partial<Offer>, licences: State, jobs: State = licences): Promise<CheckResult> =>
  runCheck(offer(o), fakeData(LICENCES, sources(licences, jobs), { jobs: JOBS, settings: SETTINGS_AFTER_FIX }), TODAY);
const flags = (r: CheckResult) => r.flags.map((f) => `${f.code}${f.hardRule ? " (hard)" : ` ${f.points}`}`).join(", ");
const say = (r: CheckResult) => `${r.verdict!.label}, ${r.verdict!.points} points, by ${r.verdict!.decidedBy}: ${flags(r) || "no reason"}${r.notice ? ` | notice "${r.notice.title}"` : ""}`;

/**
 * The decision table of problems 2 and 5d. Written here by hand from the ordered behaviour, so that the
 * program is checked against the table and not against itself.
 * Each row: [what was entered, offer, reasons with a COMPLETE list, reasons with an INCOMPLETE list].
 * Reasons are "code points" or "code (hard)"; the verdict follows: hard -> Danger; 50 points or more -> Danger; else Caution.
 */
const TABLE: [string, Partial<Offer>, string[], string[]][] = [
  ["licence number only, not stored", { licenceNumber: "0006 / GRT" }, ["agent.no_licence (hard)"], ["agent.licence_not_confirmed 30"]],
  ["name only, no similar stored name", { agentName: "Qqqq Wwww Zzzz" }, ["agent.no_licence (hard)", "closest.none 20"], ["agent.licence_not_confirmed 30"]],
  ["name only, some stored names are near but none is close", { agentName: "Zarfin Overseas" }, ["agent.no_licence (hard)", "closest.listed 20"], ["agent.licence_not_confirmed 30"]],
  ["number not stored and name with no similar stored name (the DMK shape)", { licenceNumber: "3358/KAR", agentName: "Qqqq Wwww Zzzz" }, ["agent.no_licence (hard)", "closest.none 20"], ["agent.licence_not_confirmed 30"]],
  ["number that cannot be read, and a name with no similar stored name", { licenceNumber: "PWR-forty-one", agentName: "Qqqq Wwww Zzzz" }, ["agent.no_licence (hard)", "number.unreadable 30", "closest.none 20"], ["agent.licence_not_confirmed 30", "number.unreadable 30"]],
  ["number not stored; name close to a stored title; no phone or city", { licenceNumber: "9999/LHR", agentName: "Zarfin Gulf Overseas Servces" }, ["copycat.not_confirmed 30", "number.not_found 30"], ["copycat.not_confirmed 30", "number.not_confirmed 10"]],
  ["name close to a stored title, phone and city that do not match it (possible copycat)", { agentName: "Zarfin Gulf Overseas Servces", phone: "0300-5550000", officeCity: "Quetta" }, ["copycat.possible (hard)"], ["copycat.possible (hard)"]],
  ["number not stored; name close to a stored title with a wrong phone (possible copycat)", { licenceNumber: "9999/LHR", agentName: "Zarfin Gulf Overseas Servces", phone: "0300-5550000" }, ["copycat.possible (hard)", "number.not_found 30"], ["copycat.possible (hard)", "number.not_confirmed 10"]],
  ["stored licence marked Surrendered", { licenceNumber: "503/LHR" }, ["status.surrendered (hard)"], ["status.surrendered (hard)"]],
  ["stored licence marked Valid, expiry date passed", { licenceNumber: "90/RWP" }, ["status.valid_but_expired (hard)"], ["status.valid_but_expired (hard)"]],
  ["stored Valid licence found by its number", { licenceNumber: "41/PWR" }, [], []],
];
const verdictOf = (reasons: string[]) => {
  if (reasons.length === 0) return "No red flags found";
  if (reasons.some((r) => r.endsWith("(hard)"))) return "Danger";
  return reasons.reduce((n, r) => n + Number(r.split(" ")[1]), 0) >= D ? "Danger" : "Caution";
};

describe("FL2 / FL5d: reasons and verdict by what was entered and how much of the licence list is stored (decision table)", () => {
  TABLE.forEach(([title, o, whenComplete, whenPartial], i) => {
    STATES.forEach((state, j) => {
      const want = state === "incomplete" || state === "total unknown" ? whenPartial : whenComplete;
      const partial = want === whenPartial;
      const noticeWanted = partial && !/found by its number|Surrendered|expiry date passed/.test(title);
      tc({ id: `UT-FL2-D${String(i + 1).padStart(2, "0")}${"abcd"[j]}`, req: ["FR-28", "FR-29", "FR-12", "FR-13"], level: "Unit", technique: "Decision table", title: `${title}; licence list: ${state}`, input: `${JSON.stringify(o)}; licence list ${state === "complete" ? "4 of 4 stored" : state === "incomplete" ? "50 of 5,357 stored" : state === "total unknown" ? "50 stored, total not known" : "date only, as before the fix"}`, expected: `${verdictOf(want)}: ${want.join(", ") || "no reason"}; notice at the top: ${noticeWanted ? "yes" : "no"}` }, async (t) => {
        const r = await check({ ...o, permissionNumber: "5550001" }, state, "complete");
        const got = r.flags.filter((f) => !f.code.startsWith("permission.") && !f.code.startsWith("money.")).map((f) => `${f.code}${f.hardRule ? " (hard)" : ` ${f.points}`}`);
        t.actual(say(r));
        expect(got.sort()).toEqual([...want].sort());
        expect(r.verdict!.label).toBe(verdictOf(r.flags.map((f) => `${f.code}${f.hardRule ? " (hard)" : ` ${f.points}`}`)));
        expect(r.notice?.code ?? null).toBe(noticeWanted ? COVERAGE_NOTICE_CODE : null);
        // Problem 5d: the same fact is never two reasons.
        if (got.some((g) => g.startsWith("agent."))) expect(got.filter((g) => g.startsWith("number.not_"))).toHaveLength(0);
        // Problem 2e: absence alone never reaches Danger on an incomplete list.
        if (partial && !got.some((g) => g.endsWith("(hard)") || g.startsWith("number.unreadable"))) expect(r.verdict!.level).not.toBe("danger");
      });
    });
  });
});

describe("FL5d: one reason says both things (problem 5d)", () => {
  tc({ id: "UT-FL5d-01", req: ["FR-12", "FR-28", "FR-30"], level: "Unit", technique: "Requirements-based", title: "licence number only, complete list: one reason, naming the number", input: `licence number "0006 / GRT" only; complete licence list`, expected: `one reason "No licence was found for this agent" (hard rule) whose words name the number "0006 / GRT"; no reason "No licence found with this number"; Danger by the hard rule with 100 points (before the fix: 2 reasons, 130 points, the same verdict)` }, async (t) => {
    const r = await check({ licenceNumber: "0006 / GRT" }, "complete");
    t.actual(`${say(r)} | ${r.flags[0].title}: ${r.flags[0].detail}`);
    expect(r.flags.map((f) => f.code)).toEqual(["agent.no_licence"]);
    expect(r.flags[0].title).toBe("No licence was found for this agent");
    expect(r.flags[0].detail).toContain(`was searched for the licence number "0006 / GRT", and no licence was found.`);
    expect(r.flags[0].detail).toContain("Check that the number was copied correctly.");
    expect(r.verdict).toMatchObject({ level: "danger", decidedBy: "hard_rule", points: 100 });
    expect(r.findings.filter((f) => f.code.startsWith("number."))).toHaveLength(0);
    expect(r.findings[0]).toMatchObject({ code: "agent.no_licence", facts: [{ label: "Licence number", entered: "0006 / GRT", official: "not on the list" }] });
  });
  tc({ id: "UT-FL5d-02", req: ["FR-12"], level: "Unit", technique: "Equivalence partitioning", title: "the note \"the number exists under another zone\" is kept in the one reason", input: `licence number "77/KAR" (77 is stored under LHR only); complete list, then incomplete list`, expected: "both results have one agent reason, and it says that 77 is on the list under 0077 / LHR (Meloria Star Manpower Bureau)" }, async (t) => {
    const a = await check({ licenceNumber: "77/KAR" }, "complete");
    const b = await check({ licenceNumber: "77/KAR" }, "incomplete");
    t.actual(`${a.flags[0].code}: ${a.flags[0].detail} || ${b.flags[0].code}: ${b.flags[0].detail}`);
    for (const r of [a, b]) { expect(r.flags).toHaveLength(1); expect(r.flags[0].detail).toContain("The number 77 is on the list under a different zone: 0077 / LHR (Meloria Star Manpower Bureau)."); }
  });
  tc({ id: "UT-FL5d-03", req: ["FR-12", "FR-29"], level: "Unit", technique: "Equivalence partitioning", title: "where the hard rule is not raised, \"No licence found with this number\" stays a reason of its own with its 30 points", input: `licence number "9999/LHR", name "Zarfin Gulf Overseas Servces" (close to a stored title), no phone or city; complete list`, expected: "two reasons: not confirmed (30) and no licence found with this number (30); 60 points, Danger by points, as before the fix" }, async (t) => {
    const r = await check({ licenceNumber: "9999/LHR", agentName: "Zarfin Gulf Overseas Servces" }, "complete");
    t.actual(say(r));
    expect(r.flags.map((f) => [f.code, f.points]).sort()).toEqual([["copycat.not_confirmed", 30], ["number.not_found", 30]]);
    expect(r.verdict).toMatchObject({ level: "danger", decidedBy: "points", points: 60 });
  });
});

describe("FL2: what the worker is told when the licence list is not complete (problem 2c)", () => {
  tc({ id: "UT-FL2-40", req: ["FR-28", "FR-30", "NFR-20"], level: "Unit", technique: "Requirements-based", title: "the reason and the notice say N of M, that the agent may still be licensed, and what to do", input: `name "DMK Consultancy International", licence "3358/KAR"; licence list 50 of 5,357 stored`, expected: `Caution, 30 points; one reason "This agent's licence could not be confirmed" naming "50 of the 5,357 licences"; the same at the top as a notice; no word that accuses` }, async (t) => {
    const r = await check({ agentName: "DMK Consultancy International", licenceNumber: "3358/KAR" }, "incomplete");
    const f = r.flags[0];
    t.actual(`${say(r)} | reason: ${f.detail} | based on: ${f.basis} | notice: ${r.notice?.detail} | summary: ${r.verdict!.summary}`);
    expect(r.verdict).toMatchObject({ level: "caution", decidedBy: "points", points: 30 });
    expect(r.flags.map((x) => x.code)).toEqual(["agent.licence_not_confirmed"]);
    expect(f.title).toBe("This agent's licence could not be confirmed");
    expect(f.detail).toContain(`searched for the licence number "3358/KAR" and the name "DMK Consultancy International"`);
    expect(f.detail).toContain("This system holds 50 of the 5,357 licences on the Bureau's list of licensed overseas employment promoters, so an agent who is not among them may still be licensed.");
    expect(f.detail).toContain("check it with the Bureau or at a Protector of Emigrants office");
    expect(f.basis).toContain("of which only a part is stored");
    expect(r.notice).toMatchObject({ code: COVERAGE_NOTICE_CODE, title: "The stored licence list is not complete" });
    expect(r.notice!.detail).toContain("This system holds 50 of the 5,357 licences");
    expect(r.notice!.detail).toContain("may still be licensed");
    for (const x of [f.title, f.detail, r.notice!.title, r.notice!.detail, r.verdict!.summary]) expect(ownWords(x)).not.toMatch(FORBIDDEN);
    expect(r.sources.find((s) => s.source === "licence_list")!.coverage).toEqual({ stored: 50, statedTotal: 5357, completePercent: 100, complete: false });
  });
  tc({ id: "UT-FL2-41", req: ["FR-28"], level: "Unit", technique: "Equivalence partitioning", title: "total not known: said plainly, with no invented number", input: `licence "0006 / GRT"; 50 licences stored, the Bureau's total not known`, expected: `Caution; the reason and the notice say "holds 50 licences and does not know how many the Bureau's list ... has in all"; no "of the"` }, async (t) => {
    const r = await check({ licenceNumber: "0006 / GRT" }, "total unknown");
    t.actual(`${say(r)} | ${r.flags[0].detail} | ${r.notice?.detail}`);
    expect(r.verdict!.level).toBe("caution");
    for (const x of [r.flags[0].detail, r.notice!.detail]) { expect(x).toContain("This system holds 50 licences and does not know how many the Bureau's list of licensed overseas employment promoters has in all"); expect(x).not.toMatch(/\d of the \d/); }
  });
  tc({ id: "UT-FL2-42", req: ["FR-28", "FR-15"], level: "Unit", technique: "Equivalence partitioning", title: "a licence that IS matched gets no notice, complete or not", input: "licence 41/PWR (stored, Valid) and 503/LHR (stored, Surrendered), with the list 50 of 5,357", expected: "no notice for either; Surrendered is still Danger by the hard rule" }, async (t) => {
    const a = await check({ licenceNumber: "41/PWR", permissionNumber: "5550001" }, "incomplete", "complete");
    const b = await check({ licenceNumber: "503/LHR" }, "incomplete");
    t.actual(`${say(a)} || ${say(b)}`);
    expect([a.notice, b.notice]).toEqual([null, null]);
    expect(b.verdict).toMatchObject({ level: "danger", decidedBy: "hard_rule" });
  });
  tc({ id: "UT-FL2-43", req: ["FR-76"], level: "Unit", technique: "Equivalence partitioning", title: "a direct offer is not touched: no list is used, so no coverage notice", input: "direct offer, no agent details; licence list 50 of 5,357", expected: "no notice; no list used" }, async (t) => {
    const r = await check({ offerType: "direct", amountAsked: 9200, paymentRoute: "company_account" }, "incomplete");
    t.actual(`${say(r)}; lists used ${r.sources.length}`);
    expect(r.notice).toBeNull();
    expect(r.sources).toHaveLength(0);
  });
});

describe("FL2: the permission number when the jobs list is not complete (problem 2d)", () => {
  const MATCHED: Partial<Offer> = { licenceNumber: "41/PWR", permissionNumber: "5559999" };
  const rows: [State, string, number][] = [["before the fix (no figures)", "permission.not_found", 40], ["complete", "permission.not_found", 40], ["incomplete", "permission.not_confirmed", 15], ["total unknown", "permission.not_confirmed", 15]];
  rows.forEach(([state, code, points], i) => {
    tc({ id: `UT-FL2-5${i}`, req: ["FR-21", "FR-29"], level: "Unit", technique: "Decision table", title: `permission number not stored; jobs list: ${state}`, input: `licence 41/PWR (stored, Valid), permission 5559999 (not stored); jobs list ${state}; licence list complete`, expected: `Caution with the one reason ${code} (${points} points)` }, async (t) => {
      const r = await check(MATCHED, "complete", state);
      const f = r.flags.find((x) => x.code.startsWith("permission."))!;
      t.actual(`${say(r)} | ${f.title}: ${f.detail} | based on: ${f.basis}`);
      expect(r.flags.filter((x) => x.code.startsWith("permission.")).map((x) => [x.code, x.points, x.hardRule])).toEqual([[code, points, false]]);
      expect(r.verdict!.level).toBe("caution");
      if (code === "permission.not_confirmed") {
        expect(f.title).toBe("This permission number could not be confirmed");
        expect(f.detail).toContain(state === "incomplete" ? "This system holds 50 of the 19,763 job lines on the Bureau's list of approved foreign jobs" : "This system holds 50 job lines and does not know how many the Bureau's list of approved foreign jobs has in all");
        expect(f.detail).toContain("may still exist");
        expect(ownWords(f.detail)).not.toMatch(FORBIDDEN);
      } else expect(f.title).toBe("No permission found with this number");
    });
  });
  tc({ id: "UT-FL2-54", req: ["FR-28", "FR-29"], level: "Unit", technique: "Boundary value analysis", title: "both lists incomplete, neither the agent nor the permission found: still below Danger", input: `name "DMK Consultancy International", licence "3358/KAR", permission 5559999, Rs 22,200 into the company's bank account; both lists incomplete`, expected: "Caution with 45 points (30 + 15), below the 50 that give Danger" }, async (t) => {
    const r = await check({ agentName: "DMK Consultancy International", licenceNumber: "3358/KAR", permissionNumber: "5559999", amountAsked: 22200, paymentRoute: "company_account" }, "incomplete");
    t.actual(say(r));
    expect(r.flags.map((f) => [f.code, f.points]).sort()).toEqual([["agent.licence_not_confirmed", 30], ["permission.not_confirmed", 15]]);
    expect(r.verdict).toMatchObject({ level: "caution", points: 45 });
  });
  tc({ id: "UT-FL2-55", req: ["FR-29"], level: "Unit", technique: "Boundary value analysis", title: "an incomplete list does not hide a real red flag: the points still add up to Danger", input: `the same offer with Rs 500,000 asked into a mobile wallet; both lists incomplete`, expected: "Danger by points: 30 + 15 + over the legal fees 30 + risky way of paying 25 = 100" }, async (t) => {
    const r = await check({ agentName: "DMK Consultancy International", licenceNumber: "3358/KAR", permissionNumber: "5559999", amountAsked: 500000, paymentRoute: "mobile_wallet" }, "incomplete");
    t.actual(say(r));
    expect(r.verdict).toMatchObject({ level: "danger", decidedBy: "points", points: 100 });
  });
});

describe("FL2: which complaint draft is offered (problem 2f)", () => {
  const rows: [State, string, string, string][] = [["complete", "no_licence", "fia", "fia_unlicensed"], ["before the fix (no figures)", "no_licence", "fia", "fia_unlicensed"], ["incomplete", "not_confirmed", "none", "none.list_incomplete"], ["total unknown", "not_confirmed", "none", "none.list_incomplete"]];
  rows.forEach(([state, outcome, route, template], i) => {
    tc({ id: `UT-FL2-6${i}`, req: ["FR-41"], level: "Unit", technique: "Decision table", title: `no licence found; licence list: ${state}`, input: `licence "0006 / GRT" only; licence list ${state}`, expected: route === "fia" ? "the FIA draft, as before" : "no draft; the explanation that the stored licence list is not complete" }, async (t) => {
      const r = await check({ licenceNumber: "0006 / GRT" }, state);
      const got = decideRoute("agent", licenceOutcome(r), r.verdict!.level);
      t.actual(`${r.verdict!.label}; outcome ${licenceOutcome(r)}; route ${got.route}; template ${got.template}`);
      expect([licenceOutcome(r), got.route, got.template, got.note]).toEqual([outcome, route, template, null]);
    });
  });
  tc({ id: "UT-FL2-64", req: ["FR-41", "FR-42"], level: "Unit", technique: "Decision table", title: "the other draft routes are not changed by an incomplete list", input: "possible copycat; Surrendered licence; Valid licence with a permission that could not be confirmed — all with both lists incomplete", expected: "copycat: FIA draft with its note; Surrendered: Bureau draft with its note; Valid + Caution: Bureau draft" }, async (t) => {
    const a = await check({ agentName: "Zarfin Gulf Overseas Servces", phone: "0300-5550000", officeCity: "Quetta" }, "incomplete");
    const b = await check({ licenceNumber: "503/LHR" }, "incomplete");
    const c = await check({ licenceNumber: "41/PWR", permissionNumber: "5559999" }, "incomplete");
    const got = [a, b, c].map((r) => decideRoute("agent", licenceOutcome(r), r.verdict!.level));
    t.actual(got.map((g) => `${g.route}/${g.template}/${g.note}`).join(" | "));
    expect(got).toEqual([{ route: "fia", template: "fia_unlicensed", note: "note.copycat" }, { route: "bureau", template: "bureau_licensed", note: "note.licence_not_valid" }, { route: "bureau", template: "bureau_licensed", note: null }]);
  });
});

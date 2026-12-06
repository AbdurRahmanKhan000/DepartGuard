/**
 * FR-39: the wording check of the engine. The stored warning phrases are compared with the words of the
 * offer by rule; every phrase found is a reason for the verdict through the stored weights (FR-28 to FR-30).
 */
import { describe, expect } from "vitest";
import { CHECK_PIPELINE, runCheck } from "@/engine";
import { wordingFilter } from "@/engine/filters/wording";
import type { Offer, VerdictSettings } from "@/domain/types";
import { BOTH_SOURCES, fakeData, job, licence, offer, SHIPPED_SETTINGS, TODAY } from "../support/fakeData";
import { phrase, SHIPPED_PHRASES, SHIPPED_WORDING_RULES } from "../support/phrases";
import { tc } from "../support/tc";

const LICENCE = licence({ id: 1 });
const JOBS = [job()];
const SETTINGS: VerdictSettings = { ...SHIPPED_SETTINGS, rules: [...SHIPPED_SETTINGS.rules, ...SHIPPED_WORDING_RULES] };
const data = (over: { phrases?: typeof SHIPPED_PHRASES; settings?: VerdictSettings } = {}) => fakeData([LICENCE], BOTH_SOURCES, { jobs: JOBS, settings: over.settings ?? SETTINGS, phrases: over.phrases ?? SHIPPED_PHRASES });
const CLEAN: Partial<Offer> = { licenceNumber: "9001/PWR", agentName: "Zarfin Gulf Overseas Services", phone: "091-9000111", officeCity: "Peshawar", destinationCountry: "Saudi Arabia", jobTitle: "Truck Driver", promisedSalary: 1500, amountAsked: 22200, paymentRoute: "company_account", permissionNumber: "5550001", district: "Peshawar" };
const DIRECT: Partial<Offer> = { offerType: "direct", destinationCountry: "Qatar", jobTitle: "Cook", amountAsked: 9200, paymentRoute: "company_account", district: "Peshawar" };
const check = (o: Partial<Offer>, d = data()) => runCheck(offer(o), d, TODAY);
const wording = (r: { findings: { code: string }[] }) => r.findings.filter((f) => f.code.startsWith("wording.")).map((f) => f.code);
const points = (code: string) => SHIPPED_WORDING_RULES.find((r) => r.flagCode === code)!.points;
const FORBIDDEN = /\b(safe|safely|guarantee\w*|fraud\w*|scam\w*|criminal\w*|cheat\w*|fake\w*|genuine)\b/i;
/** The system's own words: the text with the person's quoted words and the quoted stored phrase taken out. */
const ownWords = (s: string) => s.replace(/"[^"]*"/g, '""');

describe("Wording check (FR-39)", () => {
  tc({ id: "UT-WF-01", req: ["FR-39"], level: "Unit", technique: "Requirements-based", title: "the wording check is one filter of the line, placed before the verdict", input: "the line of filters of the engine", expected: "a filter named \"wording\" for FR-39, after the money check and before the verdict" }, (t) => {
    const names = CHECK_PIPELINE.map((f) => f.name);
    t.actual(names.join(" > "));
    expect(wordingFilter.requirements).toEqual(["FR-39"]);
    expect(names.indexOf("wording")).toBeGreaterThan(names.indexOf("money"));
    expect(names.indexOf("wording")).toBeLessThan(names.indexOf("verdict"));
  });

  // Decision table: kind of offer x what the words of the offer hold.
  const TEXTS: [string, string | null, string[]][] = [
    ["no words given", null, ["wording.text_not_given"]],
    ["words with no stored phrase", "Driver needed in Riyadh. Interview on Monday.", ["wording.none_found"]],
    ["one stored phrase", "Driver needed. 100% visa guarantee.", ["wording.promise"]],
    ["the three examples of FR-39", "100% visa guarantee, no interview, pay today, limited seats", ["wording.promise", "wording.no_process", "wording.pressure"]],
  ];
  let id = 2;
  for (const kind of ["agent", "direct"] as const) {
    for (const [name, text, want] of TEXTS) {
      tc({ id: `UT-WF-${String(id++).padStart(2, "0")}`, req: ["FR-39", ...(kind === "direct" ? ["FR-76"] : [])], level: "Unit", technique: "Decision table", title: `${kind === "agent" ? "offer through an agent" : "direct offer"}, ${name}`, input: `an offer that agrees with the records in every other detail, kind: ${kind}; words of the offer: ${JSON.stringify(text)}`, expected: `wording findings: ${want.join(", ")}; ${want[0].startsWith("wording.text") || want[0] === "wording.none_found" ? `"No red flags found"` : `"Caution", with one reason for each phrase`}` }, async (t) => {
        const r = await check({ ...(kind === "agent" ? CLEAN : DIRECT), offerText: text });
        t.actual(`${wording(r).join(", ")}; ${r.verdict?.label} (${r.verdict?.points} points); reasons: ${r.flags.map((f) => f.code).join(", ") || "none"}; not made: ${r.notMade.map((n) => n.code).join(", ") || "none"}`);
        expect(wording(r)).toEqual(want);
        if (text === null) {
          expect(r.verdict?.level).toBe("no_red_flags");
          expect(r.notMade.map((n) => n.code)).toEqual(["wording.text_not_given"]);
        } else if (want[0] === "wording.none_found") {
          expect(r.verdict?.level).toBe("no_red_flags");
          expect(r.notMade).toEqual([]);
          expect(r.findings.find((f) => f.code === "wording.none_found")?.kind).toBe("information");
        } else {
          expect(r.verdict).toMatchObject({ level: "caution", decidedBy: "points", points: want.reduce((n, c) => n + points(c), 0) });
          expect(r.flags.map((f) => f.code)).toEqual([...want].sort((a, b) => points(b) - points(a)));
        }
      });
    }
  }

  tc({ id: "UT-WF-10", req: ["FR-39", "FR-30", "NFR-20"], level: "Unit", technique: "Requirements-based", title: "a wording finding quotes the person's words, says why, names its basis, and blames nobody", input: `clean offer; words: "Brother, VISA   PAKKA hai. Jaldi karein!"`, expected: `two findings; each quotes the words as written ("VISA PAKKA", "Jaldi karein"), names the stored phrase, gives the stored explanation, has the basis "Stored list of warning phrases of this system", and says it is about the wording only; the system's own words hold none of: safe, guarantee, fraud, scam, criminal, cheat, fake, genuine` }, async (t) => {
    const r = await check({ ...CLEAN, offerText: "Brother, VISA   PAKKA hai. Jaldi karein!" });
    const fs = r.findings.filter((f) => f.code.startsWith("wording."));
    t.actual(fs.map((f) => `${f.code}: ${f.title} | ${f.detail} | basis: ${f.basis}`).join(" || "));
    expect(fs.map((f) => f.code)).toEqual(["wording.promise", "wording.pressure"]);
    expect(fs[0].title).toContain(`"VISA PAKKA"`);
    expect(fs[1].title).toContain(`"Jaldi karein"`);
    for (const f of fs) {
      expect(f.kind).toBe("attention");
      expect(f.requirement).toBe("FR-39");
      expect(f.basis).toMatch(/^Stored list of warning phrases of this system/);
      expect(f.detail).toContain("about the wording only");
      expect(FORBIDDEN.test(ownWords(`${f.title} ${f.detail} ${f.basis}`))).toBe(false);
    }
    expect(fs[0].detail).toContain(SHIPPED_PHRASES.find((p) => p.phrase === "visa pakka")!.explanation);
    expect(r.flags.find((f) => f.code === "wording.promise")?.basis).toMatch(/^Stored list of warning phrases/);
  });

  tc({ id: "UT-WF-11", req: ["FR-39", "FR-37"], level: "Unit", technique: "Equivalence partitioning", title: "Urdu script, Roman Urdu and English in one offer", input: `clean offer; words: "ویزا کی گارنٹی ہے۔ Interview nahi hoga. Limited seats."`, expected: "three findings, one for each script, each quoting the words in their own script" }, async (t) => {
    const r = await check({ ...CLEAN, offerText: "ویزا کی گارنٹی ہے۔ Interview nahi hoga. Limited seats." });
    const fs = r.findings.filter((f) => f.code.startsWith("wording."));
    t.actual(fs.map((f) => f.title).join(" | "));
    expect(fs.map((f) => f.code)).toEqual(["wording.promise", "wording.no_process", "wording.pressure"]);
    expect(fs[0].title).toContain("ویزا کی گارنٹی");
    expect(fs[1].title).toContain("Interview nahi");
    expect(fs[2].title).toContain("Limited seats");
  });

  // Boundary of the stored Danger total (50 points to start with).
  const D = SETTINGS.dangerPoints;
  const all4 = "100% visa guarantee. No interview. Limited seats. Advance payment.";
  const sum4 = points("wording.promise") + points("wording.no_process") + points("wording.pressure") + points("wording.money_first");
  tc({ id: "UT-WF-12", req: ["FR-39", "FR-28", "FR-29"], level: "Unit", technique: "Boundary value analysis", title: "wording flags are weighed like every other flag: below the Danger total, at it, and with another flag", input: `(a) three phrases; (b) one phrase of each of the four kinds (${sum4} points; the Danger total is ${D}); (c) one phrase and money asked before a permission number`, expected: `(a) Caution; (b) ${sum4 >= D ? "Danger, decided by points" : "Caution"}; (c) the points of both flags are added; no wording flag is a hard rule` }, async (t) => {
    const a = await check({ ...CLEAN, offerText: "100% visa guarantee, no interview, limited seats" });
    const b = await check({ ...CLEAN, offerText: all4 });
    const c = await check({ ...CLEAN, permissionNumber: null, offerText: "pay today" });
    t.actual(`(a) ${a.verdict?.label} ${a.verdict?.points}; (b) ${b.verdict?.label} ${b.verdict?.points}, decided by ${b.verdict?.decidedBy}; (c) ${c.verdict?.label} ${c.verdict?.points}: ${c.flags.map((f) => `${f.code} ${f.points}`).join(", ")}`);
    expect(a.verdict).toMatchObject({ level: "caution", points: 35 });
    expect(b.verdict).toMatchObject({ level: sum4 >= D ? "danger" : "caution", decidedBy: "points", points: sum4 });
    expect(c.flags.map((f) => f.code).sort()).toEqual(["money.before_permission", "wording.pressure"]);
    expect(c.verdict?.points).toBe(25 + points("wording.pressure"));
    for (const r of [a, b, c]) expect(r.flags.filter((f) => f.code.startsWith("wording.")).every((f) => !f.hardRule)).toBe(true);
    expect(SHIPPED_WORDING_RULES.every((r) => !r.hardRule && r.points > 0 && r.points < D)).toBe(true);
  });

  tc({ id: "UT-WF-13", req: ["FR-39", "FR-29", "NFR-17"], level: "Unit", technique: "Boundary value analysis", title: "the weights are read from the stored settings, not from the program", input: `words "100% visa guarantee"; (a) the weight of wording.promise set to ${D - 1}; (b) set to ${D}; (c) its row taken away`, expected: `(a) Caution with ${D - 1} points; (b) Danger by points; (c) Caution with the stored points for a flag that has no row (${SETTINGS.unlistedFlagPoints})` }, async (t) => {
    const withPromise = (p: number | null): VerdictSettings => ({ ...SETTINGS, rules: [...SETTINGS.rules.filter((r) => r.flagCode !== "wording.promise"), ...(p === null ? [] : [{ flagCode: "wording.promise", points: p, hardRule: false }])] });
    const got = [];
    for (const p of [D - 1, D, null]) got.push((await check({ ...CLEAN, offerText: "100% visa guarantee" }, data({ settings: withPromise(p) }))).verdict!);
    t.actual(got.map((v) => `${v.label} ${v.points}`).join(" | "));
    expect(got.map((v) => [v.level, v.points])).toEqual([["caution", D - 1], ["danger", D], ["caution", SETTINGS.unlistedFlagPoints]]);
  });

  tc({ id: "UT-WF-14", req: ["FR-39", "NFR-16"], level: "Unit", technique: "State transition", title: "the result follows the stored list: a phrase added, then taken away", input: `words "work permit in 7 days"; the list (a) as shipped, (b) with the phrase "permit in 7 days" added, (c) as shipped again`, expected: "(a) no phrase found; (b) one finding quoting \"permit in 7 days\"; (c) no phrase found" }, async (t) => {
    const text = "Get your work permit in 7 days";
    const got = [];
    for (const list of [SHIPPED_PHRASES, [...SHIPPED_PHRASES, phrase("permit in 7 days", "english", "promise")], SHIPPED_PHRASES]) got.push(wording(await check({ ...CLEAN, offerText: text }, data({ phrases: list }))).join(","));
    t.actual(got.join(" | "));
    expect(got).toEqual(["wording.none_found", "wording.promise", "wording.none_found"]);
  });

  tc({ id: "UT-WF-15", req: ["FR-39", "FR-77"], level: "Unit", technique: "Equivalence partitioning", title: "words given but no phrase stored: the check is listed as not made, never as passed", input: "words \"100% visa guarantee\"; an empty list of warning phrases", expected: "\"wording.no_list\" under the checks that were not made; no wording flag; the verdict is not changed by it" }, async (t) => {
    const r = await check({ ...CLEAN, offerText: "100% visa guarantee" }, data({ phrases: [] }));
    t.actual(`${wording(r).join(", ")}; not made: ${r.notMade.map((n) => n.code).join(", ")}; ${r.verdict?.label}`);
    expect(wording(r)).toEqual(["wording.no_list"]);
    expect(r.notMade.map((n) => n.code)).toEqual(["wording.no_list"]);
    expect(r.verdict?.level).toBe("no_red_flags");
  });

  tc({ id: "UT-WF-16", req: ["FR-39"], level: "Unit", technique: "Boundary value analysis", title: "words that are only signs or spaces count as not given", input: `words "  !!! ... "`, expected: "\"wording.text_not_given\" under the checks that were not made" }, async (t) => {
    const r = await check({ ...CLEAN, offerText: "  !!! ... " });
    t.actual(wording(r).join(", "));
    expect(wording(r)).toEqual(["wording.text_not_given"]);
  });

  tc({ id: "UT-WF-17", req: ["FR-39", "FR-31"], level: "Unit", technique: "Requirements-based", title: "a wording flag alone never gives \"No red flags found\"", input: `the clean offer through an agent and the clean direct offer, each with every one of the ${SHIPPED_PHRASES.length} stored phrases as the only words of the offer (a phrase with the number mark {n} is written with the number 3)`, expected: `${SHIPPED_PHRASES.length * 2} results, every one "Caution" with exactly one wording reason; none "No red flags found"` }, async (t) => {
    const labels: Record<string, number> = {};
    const wrong: string[] = [];
    for (const p of SHIPPED_PHRASES) for (const base of [CLEAN, DIRECT]) {
      const r = await check({ ...base, offerText: p.phrase.replace(/\{n\}/g, "3") }); // fix round: "{n}" in a stored phrase stands for a number, so a number is written in its place
      labels[r.verdict!.label] = (labels[r.verdict!.label] ?? 0) + 1;
      if (r.verdict!.level !== "caution" || r.flags.length !== 1 || r.flags[0].code !== `wording.${p.category}`) wrong.push(p.phrase);
    }
    t.actual(`${JSON.stringify(labels)}; phrases with another outcome: ${wrong.join(", ") || "none"}`);
    expect(wrong).toEqual([]);
    expect(labels).toEqual({ Caution: SHIPPED_PHRASES.length * 2 });
  });

  tc({ id: "UT-WF-18", req: ["FR-39"], level: "Unit", technique: "Requirements-based", title: "the same phrase said several times is one finding that says how many times", input: `words "No interview! no interview!! NO INTERVIEW"`, expected: "one finding, saying 3 times; one reason; the points of one flag" }, async (t) => {
    const r = await check({ ...CLEAN, offerText: "No interview! no interview!! NO INTERVIEW" });
    const fs = r.findings.filter((f) => f.code.startsWith("wording."));
    t.actual(`${fs.length} finding: ${fs[0]?.detail}`);
    expect(fs).toHaveLength(1);
    expect(fs[0].detail).toContain("3 times");
    expect(r.verdict?.points).toBe(points("wording.no_process"));
  });
});

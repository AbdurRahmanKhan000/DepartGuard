/**
 * Fix round after the live test of 6 December 2026, problem 4: strict matching.
 *   (a) agency names that differ only in a word form ("Mumtaz Agency" / "Mumtaz Agencies") are one name
 *       (FR-13, FR-14, FR-16); the word forms are stored rows (table word_rule, kind name_form);
 *   (b) a licence number printed with the zone first ("GRT 5", "PWR / 9921") is read (FR-12);
 *   and a mobile number printed with its two groups the other way round ("5550177 0300") is compared.
 */
import { describe, expect } from "vitest";
import { runCheck } from "@/engine";
import { licenceNameCloseness } from "@/engine/compare";
import type { VerdictSettings } from "@/domain/types";
import { parseLicenceNumber } from "@/domain/licenceNumber";
import { phoneMatches, turnedMobile } from "@/domain/phone";
import { nameWithLongForms, nameWordForm, normaliseName } from "@/domain/text";
import { fakeData, licence, offer, SETTINGS_AFTER_FIX, sourceWithCoverage, TODAY, ZONES } from "../support/fakeData";
import { SHIPPED_NAME_FORMS, SHIPPED_WORD_RULE_DATA } from "../support/phrases";
import { tc } from "../support/tc";

const show = (v: unknown) => JSON.stringify(v);
const pad = (n: number) => String(n).padStart(2, "0");

describe("Fix round, problem 4(b): licence numbers written with the zone first (FR-12)", () => {
  // [what was written, number, zone, where it comes from]
  const READ: [string, number, string, string][] = [
    ["GRT 5", 5, "GRT", "live test L1-N05: was \"could not be read\""],
    ["GRT/5", 5, "GRT", "zone, slash, number"],
    ["GRT-5", 5, "GRT", "zone, dash, number"],
    ["GRT5", 5, "GRT", "zone and number with nothing between"],
    ["PWR/9921", 9921, "PWR", "as the picture of the Urdu advertisement was read"],
    ["PWR / 9921", 9921, "PWR", "as the Urdu advertisement prints it"],
    ["RWP-0008", 8, "RWP", "zone first with leading zeros"],
    ["RWP 0008", 8, "RWP", "zone first with a space"],
    ["Rawalpindi/680", 680, "RWP", "zone city first"],
    ["Lic No. 0008/RWP", 8, "RWP", "words in front, number first"],
    ["0008-RWP", 8, "RWP", "number first with a dash (read before the change too)"],
    ["0008 RWP", 8, "RWP", "number first with a space (read before the change too)"],
    ["8 / rwp", 8, "RWP", "number first, small letters (read before the change too)"],
    ["Licence No: PWR/9921", 9921, "PWR", "words in front, zone first"],
    ["OEPL GRT-0005", 5, "GRT", "\"OEPL\" in front, zone first"],
    ["  pwr . 9921 ", 9921, "PWR", "spaces around, a dot between"],
    ["gujrat 5", 5, "GRT", "zone city first in small letters"],
    ["Licence # 5/GRT", 5, "GRT", "\"Licence #\" in front"],
  ];
  READ.forEach(([input, number, zone, why], i) => {
    tc({ id: `UT-FL4-${pad(i + 1)}`, req: ["FR-12"], level: "Unit", technique: "Equivalence partitioning", title: `read: "${input.trim()}" (${why})`, input: `"${input}"`, expected: `number ${number}, zone ${zone}` }, (t) => {
      const got = parseLicenceNumber(input, ZONES);
      t.actual(show(got));
      expect(got).toEqual({ number, zoneCode: zone, unknownZone: null });
    });
  });

  const BOUNDS: [string, number | null, string][] = [
    ["GRT 1", 1, "lowest licence number"],
    ["GRT 0001", 1, "lowest number with leading zeros"],
    ["GRT 0", null, "zero, below the lowest"],
    ["GRT 0000", null, "zeros only"],
    ["GRT 99999", 99999, "five digits"],
    ["GRT 999999", 999999, "largest accepted number"],
    ["GRT 0999999", 999999, "largest accepted number with a leading zero"],
    ["GRT 1000000", null, "one above the largest accepted number"],
    ["GRT 12345678", null, "eight digits, too long"],
  ];
  BOUNDS.forEach(([input, number, why], i) => {
    tc({ id: `UT-FL4-${pad(19 + i)}`, req: ["FR-12"], level: "Unit", technique: "Boundary value analysis", title: `zone first, ${why}: "${input}"`, input: `"${input}"`, expected: number === null ? "not read (null)" : `number ${number}, zone GRT` }, (t) => {
      const got = parseLicenceNumber(input, ZONES);
      t.actual(show(got));
      if (number === null) expect(got).toBeNull();
      else expect(got).toEqual({ number, zoneCode: "GRT", unknownZone: null });
    });
  });

  const REFUSED: [string, string][] = [
    ["abc/123", "letters in front that are not a stored zone: never guessed"],
    ["Multan 680", "a city in front that is not a stored zone"],
    ["XYZ 5", "an unknown code in front"],
    ["GRT 5 6", "two numbers"],
    ["GRT 5 / 9921", "two numbers with a zone"],
    ["5 GRT 6", "a number on both sides"],
    ["GRT 5 PWR", "a zone on both sides"],
    ["GRT PWR 5", "two zones in front"],
    ["GRT", "no digits"],
    ["GRT five", "the number in words"],
    ["GRT 5a", "a letter joined to the number"],
    ["GRT +5", "a sign in front of the number"],
    ["0300 5550177", "a phone number"],
  ];
  REFUSED.forEach(([input, why], i) => {
    tc({ id: `UT-FL4-${pad(28 + i)}`, req: ["FR-12"], level: "Unit", technique: "Equivalence partitioning", title: `not read: ${why}`, input: `"${input}"`, expected: "not read as a licence number with a zone (null)" }, (t) => {
      const got = parseLicenceNumber(input, ZONES);
      t.actual(show(got));
      expect(got).toBeNull();
    });
  });

  tc({ id: "UT-FL4-41", req: ["FR-12"], level: "Unit", technique: "Equivalence partitioning", title: "every form read before the change is read the same way; an unknown zone after the number is still kept as written", input: `"0001 / RWP", "680/Rawalpindi", "3555-pwr", "3555", "OEPL 0680/LHR", "21 sialkot", "680/Multan"`, expected: "the same seven answers as before the change; \"680/Multan\" keeps number 680 with the unknown zone \"multan\"" }, (t) => {
    const got = ["0001 / RWP", "680/Rawalpindi", "3555-pwr", "3555", "OEPL 0680/LHR", "21 sialkot", "680/Multan"].map((x) => { const p = parseLicenceNumber(x, ZONES); return p ? `${p.number}/${p.zoneCode ?? (p.unknownZone ? `?${p.unknownZone}` : "-")}` : "null"; });
    t.actual(got.join(", "));
    expect(got).toEqual(["1/RWP", "680/RWP", "3555/PWR", "3555/-", "680/LHR", "21/SKT", "680/?multan"]);
  });

  tc({ id: "UT-FL4-42", req: ["FR-12", "NFR-17"], level: "Unit", technique: "Equivalence partitioning", title: "the zone in front is read only from the stored zones", input: `"MUL 680" with the stored zones, and with a zone MUL (Multan) added to the stored zones`, expected: "not read; then number 680, zone MUL" }, (t) => {
    const got = [parseLicenceNumber("MUL 680", ZONES), parseLicenceNumber("MUL 680", [...ZONES, { code: "MUL", name: "Multan" }])];
    t.actual(show(got));
    expect(got).toEqual([null, { number: 680, zoneCode: "MUL", unknownZone: null }]);
  });
});

describe("Fix round, problem 4(a): word forms of agency names (FR-13, FR-14, FR-16, NFR-16)", () => {
  const form = (name: string) => nameWordForm(normaliseName(name), SHIPPED_NAME_FORMS);
  // Each line: names that must all be one name.
  const SAME: [string, string[]][] = [
    ["agency / agencies", ["Mumtaz Agency", "Mumtaz Agencies", "MUMTAZ AGENCIES."]],
    ["promoter / promoters / promotors", ["Zarfin Employment Promoter", "Zarfin Employment Promoters", "Zarfin Employment Promotors"]],
    ["service / services", ["Tavrik Overseas Service", "Tavrik Overseas Services"]],
    ["enterprise / enterprises", ["Brimal Enterprise", "Brimal Enterprises"]],
    ["recruiter / recruiters / recruiting / recruitment", ["Kelvara Recruiter", "Kelvara Recruiters", "Kelvara Recruiting", "Kelvara Recruitment"]],
    ["consultant / consultants / consultancy", ["Dovrin Consultant", "Dovrin Consultants", "Dovrin Consultancy"]],
    ["associate / associates", ["Halvex Associate", "Halvex Associates"]],
    ["brother / brothers / bros", ["Jorimar Brother", "Jorimar Brothers", "Jorimar Bros", "Jorimar Bros."]],
    ["trader / traders", ["Pelund Trader", "Pelund Traders"]],
    ["international / intl", ["Rasketh International", "Rasketh Intl", "Rasketh Intl."]],
    ["corporation / corp", ["Yomira Corporation", "Yomira Corp", "Yomira Corp."]],
    ["company / co", ["Calvose Trading Company", "Calvose Trading Co", "Calvose Trading Co."]],
    ["& / and", ["Drennick & Sons", "Drennick and Sons", "Drennick And Son", "Drennick&Sons"]],
    ["Pvt / Private / Ltd / Limited / (Pvt) Ltd / SMC", ["Elfora Manpower", "Elfora Manpower (Pvt) Ltd", "Elfora Manpower Pvt. Ltd.", "Elfora Manpower Private Limited", "Elfora Manpower (SMC-Pvt) Ltd", "Elfora Manpower Limited", "Elfora Manpower (Private) Limited"]],
    ["dots, commas, brackets, extra spaces, capitals", ["Fenwald Trade Links", "FENWALD   TRADE  LINKS", "Fenwald, Trade Links.", "(Fenwald) Trade-Links", "Messrs Fenwald Trade Link", "The Fenwald Trade Links"]],
  ];
  SAME.forEach(([family, names], i) => {
    tc({ id: `UT-FL4-${pad(43 + i)}`, req: ["FR-13", "FR-14"], level: "Unit", technique: "Equivalence partitioning", title: `one name: ${family}`, input: names.map((n) => `"${n}"`).join(", "), expected: `all ${names.length} have the same word form, and each is the same name (exact, not only close) as a licence titled "${names[0]}"` }, (t) => {
      const forms = names.map(form);
      const l = licence({ title: names[0] });
      const exact = names.map((n) => licenceNameCloseness(n, l, false, SHIPPED_NAME_FORMS).exact);
      t.actual(`word forms: ${[...new Set(forms)].map((f) => `"${f}"`).join(", ")}; same name as the licence: ${exact.filter(Boolean).length} of ${names.length}`);
      expect(new Set(forms).size).toBe(1);
      expect(forms[0]).not.toBe("");
      expect(exact.every(Boolean)).toBe(true);
    });
  });

  tc({ id: "UT-FL4-58", req: ["FR-14", "NFR-06"], level: "Unit", technique: "Equivalence partitioning", title: "names that differ in more than a word form are not made one name; the rule for a close name is as it was", input: `licence "Mumtaz Agencies" against: "Mumtaz Agensy" (a letter changed), "Mumtaz Agencie" (a letter dropped), "Mumtaz Agencies International" (a word added), "Mumtaz" (a word dropped), "Mumtaz Travels" (another word), "Mumtaz Agencys"`, expected: "none is the same name (exact); each gets exactly the answer the old comparison gives for the names as written" }, (t) => {
    const l = licence({ title: "Mumtaz Agencies" });
    const names = ["Mumtaz Agensy", "Mumtaz Agencie", "Mumtaz Agencies International", "Mumtaz", "Mumtaz Travels", "Mumtaz Agencys"];
    const now = names.map((n) => licenceNameCloseness(n, l, false, SHIPPED_NAME_FORMS));
    const old = names.map((n) => licenceNameCloseness(n, l, false));
    t.actual(names.map((n, i) => `${n}: ${now[i].exact ? "same name" : now[i].close ? "close" : "not close"}`).join("; "));
    expect(now.map((c) => c.exact)).toEqual(names.map(() => false));
    expect(now).toEqual(old);
  });

  tc({ id: "UT-FL4-59", req: ["FR-14", "NFR-16"], level: "Unit", technique: "Equivalence partitioning", title: "the word forms are stored rows: with no rows, and with the row for \"agencies\" taken out, the two names are not one name; a new row works with no change to the program", input: `"Mumtaz Agency" against the licence "Mumtaz Agencies" with (a) the stored rows, (b) no rows, (c) the stored rows without "agencies"; and "Mumtaz Agy" with a new row: "agy" counts as "agency"`, expected: "(a) same name; (b) and (c) not the same name; with the new row: same name" }, (t) => {
    const l = licence({ title: "Mumtaz Agencies" });
    const got = [
      licenceNameCloseness("Mumtaz Agency", l, false, SHIPPED_NAME_FORMS).exact,
      licenceNameCloseness("Mumtaz Agency", l, false, []).exact,
      licenceNameCloseness("Mumtaz Agency", l, false, SHIPPED_NAME_FORMS.filter((r) => r.word !== "agencies")).exact,
      licenceNameCloseness("Mumtaz Agy", l, false, [...SHIPPED_NAME_FORMS, { word: "agy", standsFor: "agency" }]).exact,
    ];
    t.actual(show(got));
    expect(got).toEqual([true, false, false, true]);
  });

  tc({ id: "UT-FL4-60", req: ["FR-13"], level: "Unit", technique: "Boundary value analysis", title: "a name made only of words that are left out is not taken as the same name as anything", input: `"Pvt Ltd" and "The Limited" against the licences "Private Limited" and "Mumtaz Agencies"; and an empty name`, expected: "no pair is the same name" }, (t) => {
    const got = ["Pvt Ltd", "The Limited", ""].flatMap((n) => ["Private Limited", "Mumtaz Agencies"].map((title) => licenceNameCloseness(n, licence({ title }), false, SHIPPED_NAME_FORMS).exact));
    t.actual(show(got));
    expect(got.some(Boolean)).toBe(false);
  });

  tc({ id: "UT-FL4-61", req: ["FR-13"], level: "Unit", technique: "Equivalence partitioning", title: "short forms written out for the second search of the list", input: `"khan bros", "rasketh intl", "yomira corp", "calvose trading co", "mumtaz agency"`, expected: `"khan brother", "rasketh international", "yomira corporation", "calvose trading company"; "mumtaz agency" unchanged (nothing to write out)` }, (t) => {
    const got = ["khan bros", "rasketh intl", "yomira corp", "calvose trading co", "mumtaz agency"].map((n) => nameWithLongForms(n, SHIPPED_NAME_FORMS));
    t.actual(show(got));
    expect(got).toEqual(["khan brother", "rasketh international", "yomira corporation", "calvose trading company", "mumtaz agency"]);
  });
});

describe("Fix round, problem 4(a): the check of an offer with a name in another word form (FR-13, FR-14, FR-16, FR-28)", () => {
  const WITH_FORMS = { ...SETTINGS_AFTER_FIX, ...SHIPPED_WORD_RULE_DATA } as VerdictSettings;
  const mumtaz = () => licence({ licenceNumber: 8, zoneCode: "RWP", title: "Mumtaz Agencies", proprietor: "Test Proprietor One", headOfficeCity: "Rawalpindi", headOfficeAddress: "Office 1, Sample Road, Rawalpindi, Punjab", phones: ["051-5550100"] });
  const others = () => [licence({ licenceNumber: 9, zoneCode: "RWP", title: "Mumtaz Travels International", proprietor: "Test Proprietor Two" }), licence({ licenceNumber: 10, zoneCode: "LHR", title: "Mehran Agencies", proprietor: "Test Proprietor Three" })];
  const COMPLETE = [sourceWithCoverage("licence_list", 5357, 5357)];
  const data = (settings: VerdictSettings = WITH_FORMS) => fakeData([mumtaz(), ...others()], COMPLETE, { settings });
  const codes = (r: { findings: { code: string }[] }) => r.findings.map((f) => f.code);
  const agentCodes = (r: { findings: { code: string }[] }) => codes(r).filter((c) => /^(closest|copycat|name|agent|number|compare\.name)\./.test(c) && c !== "number.not_given");

  tc({ id: "UT-FL4-62", req: ["FR-13", "FR-14", "FR-28"], level: "Unit", technique: "Use-case / scenario", title: "live test D-L11: \"Mumtaz Agency\" alone, licence list complete", input: `agent name "Mumtaz Agency", nothing else; stored: 0008 / RWP "Mumtaz Agencies" (Valid) and two other licences; the stored licence list counted as complete`, expected: `the same answer as for the exact title "Mumtaz Agencies" alone: Caution, "Not confirmed: a similar licensed name exists ..." naming 0008 / RWP; no "No licence was found", no "closest names are listed", not Danger` }, async (t) => {
    const r = await runCheck(offer({ agentName: "Mumtaz Agency" }), data(), TODAY);
    const exact = await runCheck(offer({ agentName: "Mumtaz Agencies" }), data(), TODAY);
    t.actual(`"Mumtaz Agency": ${r.verdict?.label}; ${agentCodes(r).join(", ")}; first listed: ${r.closest[0]?.licence.title}. Exact title: ${exact.verdict?.label}; ${agentCodes(exact).join(", ")}`);
    expect(agentCodes(r)).toEqual(["copycat.not_confirmed"]);
    expect(r.verdict?.level).toBe("caution");
    expect(r.closest[0].licence.title).toBe("Mumtaz Agencies");
    expect(r.findings.find((f) => f.code === "copycat.not_confirmed")!.detail).toContain("0008 / RWP");
    expect(agentCodes(exact)).toEqual(agentCodes(r));
    expect(exact.verdict?.level).toBe(r.verdict?.level);
    expect(exact.verdict?.points).toBe(r.verdict?.points);
  });

  tc({ id: "UT-FL4-63", req: ["FR-13", "FR-14"], level: "Unit", technique: "Equivalence partitioning", title: "the same offer with stored settings that hold no word forms gives the old answer (what the live test saw)", input: `agent name "Mumtaz Agency" alone; the same licences; settings without word forms`, expected: `"No licence matched; the closest licensed names are listed" and "No licence was found for this agent": Danger` }, async (t) => {
    const r = await runCheck(offer({ agentName: "Mumtaz Agency" }), data(SETTINGS_AFTER_FIX), TODAY);
    t.actual(`${r.verdict?.label}; ${agentCodes(r).join(", ")}`);
    expect(agentCodes(r)).toEqual(["closest.listed", "agent.no_licence"]);
    expect(r.verdict?.level).toBe("danger");
  });

  // Decision table: what else was entered with the name in another word form.
  const TABLE: [string, Parameters<typeof offer>[0], string[], string | null][] = [
    ["its own office city", { agentName: "Mumtaz Agency", officeCity: "Rawalpindi" }, ["name.matched", "compare.name.matches"], "name"],
    ["its own phone", { agentName: "Mumtaz Agency", phone: "051 5550100" }, ["name.matched", "compare.name.matches"], "name"],
    ["its own phone and city", { agentName: "Messrs Mumtaz Agency (Pvt) Ltd.", phone: "0515550100", officeCity: "Rawalpindi" }, ["name.matched", "compare.name.matches"], "name"],
    ["a city that is not the licence's", { agentName: "Mumtaz Agency", officeCity: "Quetta" }, ["copycat.possible"], null],
    ["a phone that is not the licence's", { agentName: "Mumtaz Agency", phone: "0300-5550000" }, ["copycat.possible"], null],
    ["its licence number", { agentName: "Mumtaz Agency", licenceNumber: "0008/RWP" }, ["number.found", "compare.name.matches"], "number"],
    ["its licence number written zone first", { agentName: "Mumtaz Agency", licenceNumber: "RWP 0008" }, ["number.found", "compare.name.matches"], "number"],
    ["the licence number of another licence", { agentName: "Mumtaz Agency", licenceNumber: "0010/LHR" }, ["number.found", "compare.name.mismatch"], "number"],
  ];
  TABLE.forEach(([what, o, want, by], i) => {
    tc({ id: `UT-FL4-${pad(64 + i)}`, req: ["FR-14", "FR-16"], level: "Unit", technique: "Decision table", title: `"Mumtaz Agency" entered with ${what}`, input: show(o), expected: `${want.join(", ")}${by ? `; matched by ${by}` : "; no licence matched"}; never "No licence was found"` }, async (t) => {
      const r = await runCheck(offer(o), data(), TODAY);
      t.actual(`${r.verdict?.label}; ${agentCodes(r).join(", ")}; matched by ${r.matched?.by ?? "nothing"}`);
      expect(agentCodes(r)).toEqual(want);
      expect(r.matched?.by ?? null).toBe(by);
    });
  });

  tc({ id: "UT-FL4-72", req: ["FR-13", "FR-14"], level: "Unit", technique: "Equivalence partitioning", title: "a short form far from the full word is found by the second search", input: `stored title "Quendale Brothers International Corporation"; entered "Quendale Bros Intl Corp" with the licence's city; the list search (as the stored list answers) asked once with the name as written and once with the short forms written out`, expected: "matched by name; the second search was made once, with \"quendale brother international corporation\"" }, async (t) => {
    const l = licence({ licenceNumber: 77, zoneCode: "LHR", title: "Quendale Brothers International Corporation", proprietor: "Test Proprietor Four", headOfficeCity: "Lahore" });
    const asked: string[] = [];
    const base = fakeData([l, ...others()], COMPLETE, { settings: WITH_FORMS });
    // The list answers only a search that holds the full word, as a search by likeness can for a long title.
    const d = { ...base, nearestByName: async (name: string) => { asked.push(name); return name.includes("international") ? [l] : []; } };
    const r = await runCheck(offer({ agentName: "Quendale Bros Intl Corp", officeCity: "Lahore" }), d, TODAY);
    t.actual(`searches: ${show(asked)}; ${agentCodes(r).join(", ")}`);
    expect(asked).toEqual(["quendale bros intl corp", "quendale brother international corporation"]);
    expect(agentCodes(r)).toEqual(["name.matched", "compare.name.matches"]);
  });

  tc({ id: "UT-FL4-73", req: ["FR-13", "NFR-01"], level: "Unit", technique: "Equivalence partitioning", title: "no second search when it is not needed", input: `(a) "Mumtaz Agency" (no short form to write out); (b) "Mumtaz Bros" where the first search already returned a licence with the same name; (c) a name with no word forms`, expected: "one search of the list each" }, async (t) => {
    const count = async (name: string, list: ReturnType<typeof licence>[]) => { let n = 0; const base = fakeData(list, COMPLETE, { settings: WITH_FORMS }); await runCheck(offer({ agentName: name }), { ...base, nearestByName: async (x: string) => { n++; return base.nearestByName(x); } }, TODAY); return n; };
    const got = [await count("Mumtaz Agency", [mumtaz()]), await count("Mumtaz Bros", [licence({ title: "Mumtaz Brothers" })]), await count("Zarfin Gulf Overseas", [licence()])];
    t.actual(show(got));
    expect(got).toEqual([1, 1, 1]);
  });

  tc({ id: "UT-FL4-74", req: ["FR-14", "NFR-06"], level: "Unit", technique: "Decision table", title: "a letter changed is still a possible copy; a word form changed is not", input: `licence "Mumtaz Agencies" (Rawalpindi, 051-5550100); entered with the phone 0300-5550000 and the city Quetta: "Mumtaz Agenciez"; entered with the licence's own phone and city: "Mumtaz Agency", "Mumtaz Agenciez"`, expected: "first: possible copycat; second: matched by name, no copycat; third: matched by name (close name with the licence's own details, as before)" }, async (t) => {
    const a = await runCheck(offer({ agentName: "Mumtaz Agenciez", phone: "0300-5550000", officeCity: "Quetta" }), data(), TODAY);
    const b = await runCheck(offer({ agentName: "Mumtaz Agency", phone: "051-5550100", officeCity: "Rawalpindi" }), data(), TODAY);
    const c = await runCheck(offer({ agentName: "Mumtaz Agenciez", phone: "051-5550100", officeCity: "Rawalpindi" }), data(), TODAY);
    t.actual([a, b, c].map((r) => agentCodes(r).join(", ")).join(" | "));
    expect([a, b, c].map(agentCodes)).toEqual([["copycat.possible"], ["name.matched", "compare.name.matches"], ["name.matched", "compare.name.matches"]]);
  });
});

describe("Fix round, problem 4: a mobile number printed with its two groups the other way round (FR-16)", () => {
  const STORED = ["0300-5550177", "051-5550100"];
  // [entered, read as, matches the stored numbers]
  const TABLE: [string, string | null, boolean, string][] = [
    ["5550177 0300", "3005550177", true, "as the Urdu advertisement of the live test prints it"],
    ["5550177-0300", "3005550177", true, "with a dash"],
    ["  5550177   0300 ", "3005550177", true, "with more spaces"],
    ["5550178 0300", "3005550178", false, "another number: never a match"],
    ["5550177 0301", "3015550177", false, "another mobile code: never a match"],
    ["5550177 0400", null, false, "the last group is not a mobile code 03xx"],
    ["5550177 300", null, false, "the last group has three digits"],
    ["5550177 03000", null, false, "the last group has five digits"],
    ["555017 0300", null, false, "the first group has six digits"],
    ["55501777 0300", null, false, "the first group has eight digits"],
    ["55501770300", null, false, "nothing between the groups"],
    ["5550177 0300 1", null, false, "a third group"],
    ["0300 5550177", null, true, "the usual order: compared as before"],
    ["5550100 0351", "3515550100", false, "the turned form of a land-line number is not a match"],
  ];
  TABLE.forEach(([entered, read, match, why], i) => {
    tc({ id: `UT-FL4-${pad(75 + i)}`, req: ["FR-16"], level: "Unit", technique: i >= 5 && i <= 9 ? "Boundary value analysis" : "Equivalence partitioning", title: `turned mobile number: ${why}`, input: `entered "${entered}"; stored phones ${STORED.join(" and ")}`, expected: `${read ? `read as 0${read}` : "not read as a turned number"}; ${match ? "matches" : "does not match"} the stored phones` }, (t) => {
      const got = [turnedMobile(entered), phoneMatches(entered, STORED)];
      t.actual(show(got));
      expect(got).toEqual([read, match]);
    });
  });

  tc({ id: "UT-FL4-89", req: ["FR-16"], level: "Unit", technique: "Equivalence partitioning", title: "the turned form is compared as a whole number only, never by its last digits", input: `entered "5550177 0300"; stored (a) "5550177" (seven digits only), (b) "0092 300 5550177", (c) "+92-300-5550177", (d) "0321-5550177"`, expected: "(a) as before the change (the entered digits end with nothing stored: no match by the turned form); (d) no match; (b) and (c) match only if the stored number, read the usual way, is the whole number 0300 5550177" }, (t) => {
    const got = [["5550177"], ["0092 300 5550177"], ["+92-300-5550177"], ["0321-5550177"]].map((s) => phoneMatches("5550177 0300", s));
    const usual = [["5550177"], ["0092 300 5550177"], ["+92-300-5550177"], ["0321-5550177"]].map((s) => phoneMatches("0300 5550177", s));
    t.actual(`turned: ${show(got)}; the same number in the usual order: ${show(usual)}`);
    expect(got[3]).toBe(false);
    expect(got[0]).toBe(false);
    // The turned form never matches where the usual order of the same number does not.
    got.forEach((g, i) => { if (g) expect(usual[i]).toBe(true); });
  });
});

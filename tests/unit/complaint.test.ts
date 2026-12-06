/**
 * FR-41, FR-42, FR-43 at unit level: which complaint draft is offered (a decision table) and what the
 * draft holds. The drafts are filled templates; the template rows are read from the migration file
 * that ships them, so these tests use the very words the system starts with (NFR-17). No AI anywhere.
 */
import { describe, expect } from "vitest";
import { buildDraft, decideRoute, draftFileName, licenceOutcome, type ComplaintTemplate, type LicenceOutcome } from "@/domain/complaint";
import type { Licence, Offer } from "@/domain/types";
import { runCheck, type CheckResult, type VerdictLevel } from "@/engine";
import { BOTH_SOURCES, fakeData, job, licence, offer } from "../support/fakeData";
import { SHIPPED_TEMPLATES } from "../support/templates";
import { tc } from "../support/tc";

const TODAY = "2026-12-06";
const VALID = licence({ licenceNumber: 9001, zoneCode: "PWR", title: "Zarfin Gulf Overseas Services", status: "Valid", expiryDate: "2027-12-31", headOfficeCity: "Peshawar", phones: ["091-9000111"] });
const LICENCES: Licence[] = [
  VALID,
  licence({ licenceNumber: 9002, title: "Marwen Horizon Recruiters", status: "Suspended" }),
  licence({ licenceNumber: 9003, title: "Tolvin Bridge Manpower", status: "Cancelled" }),
  licence({ licenceNumber: 9004, title: "Quenby Star Overseas", status: "Expired", expiryDate: "2025-01-31" }),
  licence({ licenceNumber: 9005, title: "Brindle Coast Services", status: "Surrendered" }),
  licence({ licenceNumber: 9006, title: "Yarrow Field Promoters", status: "Invalid" }),
  licence({ licenceNumber: 9007, title: "Ostrel Lane Overseas", status: "Valid", expiryDate: "2026-11-30" }),
  licence({ licenceNumber: 9001, zoneCode: "LHR", title: "Pellam Gate Recruiters" }),
];
const JOBS = [job({ permissionNumber: "5550001", oepLicenceNumber: 9001 })];
const check = (o: Partial<Offer>): Promise<CheckResult> => runCheck(offer(o), fakeData(LICENCES, BOTH_SOURCES, { jobs: JOBS }), TODAY);
const CLEAN: Partial<Offer> = { agentName: "Zarfin Gulf Overseas Services", licenceNumber: "9001/PWR", phone: "091-9000111", officeCity: "Peshawar", destinationCountry: "Saudi Arabia", jobTitle: "Truck Driver", promisedSalary: 1500, amountAsked: 22200, paymentRoute: "company_account", permissionNumber: "5550001", district: "Peshawar", offerText: "Truck drivers needed. Interview on Monday." };
const draftOf = (r: CheckResult, pictures: { kind: "advertisement" | "chat_screenshot" | "contract_photo" }[] = []) => buildDraft(r, SHIPPED_TEMPLATES, { madeOn: TODAY, pictures });
/** Words the system itself must never use; words quoted from the offer ("...") are the person's own and are taken out first. */
const FORBIDDEN = /\b(safe|safely|guarantee\w*|fraud\w*|scam\w*|criminal\w*|cheat\w*|offence\w*|offense\w*|illegal\w*|guilty|genuine|fake)\b/i;
const ownWords = (s: string) => s.replace(/"[^"]*"/g, '""');

describe("Which complaint draft is offered: the decision table (FR-41, FR-42)", () => {
  const OUTCOMES: LicenceOutcome[] = ["no_licence", "copycat", "licensed_valid", "licensed_not_valid", "not_determined"];
  const LEVELS: VerdictLevel[] = ["no_red_flags", "caution", "danger"];
  // kind of offer x licence outcome x verdict -> draft. Typed in here on its own, so the code is checked against the table and not against itself.
  const TABLE: Record<string, [string, string, string]> = {
    "agent|no_licence":         ["fia", "fia", "fia"],
    "agent|copycat":            ["fia", "fia", "fia"],
    "agent|licensed_valid":     ["none", "bureau", "bureau"],
    "agent|licensed_not_valid": ["none", "bureau", "bureau"],
    "agent|not_determined":     ["none", "none", "none"],
    "direct|direct":            ["none", "none", "none"],
  };
  let n = 0;
  for (const [key, cells] of Object.entries(TABLE)) {
    const [type, outcome] = key.split("|") as ["agent" | "direct", LicenceOutcome];
    LEVELS.forEach((level, i) => {
      n++;
      tc({ id: `UT-CD-${String(n).padStart(2, "0")}`, req: cells[i] === "fia" ? ["FR-41"] : cells[i] === "bureau" ? ["FR-42"] : ["FR-41", "FR-42"], level: "Unit", technique: "Decision table", title: `${type} offer, licence outcome "${outcome}", verdict ${level}: ${cells[i] === "none" ? "no draft" : `draft to the ${cells[i] === "fia" ? "FIA" : "Bureau / Protector"}`}`, input: `kind of offer ${type}; licence outcome ${outcome}; verdict ${level}`, expected: cells[i] === "none" ? "no draft, with an explanation in plain words" : `route ${cells[i]}` }, (t) => {
        const d = decideRoute(type, outcome, level);
        t.actual(`route ${d.route}; template ${d.template}; note ${d.note ?? "none"}`);
        expect(d.route).toBe(cells[i]);
        expect(SHIPPED_TEMPLATES.find((x) => x.code === d.template)?.kind).toBe(d.route === "none" ? "explanation" : "draft");
        if (d.note) expect(SHIPPED_TEMPLATES.some((x) => x.code === d.note)).toBe(true);
      });
    });
  }
  tc({ id: "UT-CD-19", req: ["FR-41", "FR-42"], level: "Unit", technique: "Decision table", title: "the table is complete: every kind of offer, licence outcome and verdict gives exactly one answer, and a direct offer never gets a draft", input: `2 kinds of offer x ${OUTCOMES.length + 1} licence outcomes x 3 verdicts, and a check that could not be made`, expected: "36 combinations, each with one of fia / bureau / none; all 18 of a direct offer are none; a check that did not run is none" }, (t) => {
    const got: string[] = [];
    for (const type of ["agent", "direct"] as const) for (const o of [...OUTCOMES, "direct" as LicenceOutcome]) for (const l of LEVELS) got.push(`${type}|${o}|${l}=${decideRoute(type, o, l).route}`);
    const direct = got.filter((g) => g.startsWith("direct|"));
    t.actual(`${got.length} combinations; direct: ${direct.filter((g) => g.endsWith("=none")).length} of ${direct.length} none; not run: ${decideRoute("agent", "no_licence", null).route}`);
    expect(got).toHaveLength(36);
    expect(got.every((g) => /=(fia|bureau|none)$/.test(g))).toBe(true);
    expect(direct.every((g) => g.endsWith("=none"))).toBe(true);
    expect(decideRoute("agent", "no_licence", null)).toMatchObject({ route: "none", template: "none.not_run" });
  });

  const REAL: [string, Partial<Offer>, LicenceOutcome, string][] = [
    ["a licence number that is not on the list", { agentName: "Nobody Known Travels", licenceNumber: "4444/PWR" }, "no_licence", "fia"],
    ["a name with no licence number and nothing like it on the list", { agentName: "Xyqq Wvvz Kjjh" }, "no_licence", "fia"],
    ["a name close to a licensed title, with a phone number that does not match", { agentName: "Zarfin Gulf Overseas Service", phone: "0300-1111111" }, "copycat", "fia"],
    ["a name close to a licensed title, with no phone or city", { agentName: "Zarfin Gulf Overseas Service" }, "not_determined", "none"],
    ["a licence number that cannot be read, and no name", { licenceNumber: "abc" }, "not_determined", "none"],
    ["a licence number found under two zones, and no name", { licenceNumber: "9001" }, "not_determined", "none"],
    ["a Valid licence, every detail agreeing, legal amount", CLEAN, "licensed_valid", "none"],
    ["a Valid licence, amount far above the legal fees", { ...CLEAN, amountAsked: 600000 }, "licensed_valid", "bureau"],
    ["a Suspended licence", { licenceNumber: "9002/PWR" }, "licensed_not_valid", "bureau"],
    ["a Cancelled licence", { licenceNumber: "9003/PWR" }, "licensed_not_valid", "bureau"],
    ["an Expired licence", { licenceNumber: "9004/PWR" }, "licensed_not_valid", "bureau"],
    ["a Surrendered licence", { licenceNumber: "9005/PWR" }, "licensed_not_valid", "bureau"],
    ["an Invalid licence", { licenceNumber: "9006/PWR" }, "licensed_not_valid", "bureau"],
    ["a licence marked Valid whose expiry date has passed", { licenceNumber: "9007/PWR" }, "licensed_not_valid", "bureau"],
    ["a direct offer with warning phrases", { offerType: "direct", destinationCountry: "Qatar", offerText: "100% visa guarantee, pay today" }, "direct", "none"],
  ];
  REAL.forEach(([name, o, outcome, route], i) => {
    tc({ id: `UT-CD-${20 + i}`, req: route === "fia" ? ["FR-41"] : route === "bureau" ? ["FR-42"] : ["FR-41", "FR-42"], level: "Unit", technique: "Equivalence partitioning", title: `a real check through the engine: ${name}`, input: JSON.stringify(o), expected: `licence outcome "${outcome}"; ${route === "none" ? "no draft, with an explanation" : `a draft to the ${route === "fia" ? "FIA" : "Bureau"}`}` }, async (t) => {
      const r = await check(o);
      const d = draftOf(r);
      t.actual(`verdict ${r.verdict?.label}; licence outcome ${licenceOutcome(r)}; route ${d.route}; title "${d.title}"${d.text ? `; draft of ${d.text.length} letters` : `; explanation: "${d.explanation}"`}`);
      expect(licenceOutcome(r)).toBe(outcome);
      expect(d.route).toBe(route);
      if (route === "none") { expect(d.text).toBeNull(); expect((d.explanation ?? "").length).toBeGreaterThan(40); }
      else expect(d.text).toMatch(route === "fia" ? /^To: The Federal Investigation Agency \(FIA\)$/m : /^To: The Bureau of Emigration and Overseas Employment$/m);
    });
  });
});

describe("What a complaint draft holds (FR-41, FR-42, FR-43, NFR-19, NFR-20)", () => {
  const DANGER: Partial<Offer> = { agentName: "Nobody Known Travels", licenceNumber: "4444/PWR", phone: "0300-1234567", officeCity: "Peshawar", destinationCountry: "Saudi Arabia", jobTitle: "Truck Driver", promisedSalary: 1500, amountAsked: 350000, paymentRoute: "cash_no_receipt", district: "Peshawar", offerText: "Truck drivers needed. 100% visa guarantee. No interview. جلدی کریں" };

  tc({ id: "UT-DF-01", req: ["FR-41", "NFR-19", "NFR-20"], level: "Unit", technique: "Requirements-based", title: "the FIA draft: addressed to the FIA, with the facts found, the list and its date beside them, the money against the legal fees, the warning words quoted, and the evidence listed", input: `${JSON.stringify(DANGER)}; 2 pictures (an advertisement, a screenshot of a chat); made on ${TODAY}`, expected: "addressed to the FIA with helpline 1991 and complaint.fia.gov.pk and no postal address; names the agent as entered; states \"No licence was found for this agent\" with the Bureau's list and its collection date; Rs 350,000 asked against Rs 22,200 with the date the fees were last confirmed; each warning phrase quoted; the evidence pack and the 2 pictures listed; no place holder left unfilled" }, async (t) => {
    const r = await check(DANGER);
    const d = draftOf(r, [{ kind: "advertisement" }, { kind: "chat_screenshot" }]);
    const text = d.text!;
    t.actual(`title "${d.title}"; ${text.split("\n").length} lines; first lines: ${text.split("\n").slice(0, 6).join(" / ")}`);
    expect(d.route).toBe("fia");
    expect(text).toMatch(/^To: The Federal Investigation Agency \(FIA\)$/m);
    expect(text).toContain("FIA helpline: 1991");
    expect(text).toContain("complaint.fia.gov.pk");
    expect(text).toContain('"Nobody Known Travels"');
    expect(text).toContain("No licence was found for this agent");
    expect(text).toContain("Bureau list of licensed overseas employment promoters: collected on 1 December 2026");
    expect(text).toContain("checked on 6 December 2026");
    expect(text).toContain("Rs 350,000");
    expect(text).toContain("Rs 22,200");
    expect(text).toMatch(/last confirmed on \d+ \w+ 20\d\d/);
    for (const q of ['"100% visa guarantee"', '"No interview"', '"جلدی کریں"']) expect(text).toContain(q);
    expect(text).toContain("Cash without a receipt");
    expect(text).toContain("The evidence pack (PDF) of this check");
    expect(text).toContain("2 pictures of the offer (Advertisement; Screenshot of a chat or message)");
    expect(text).not.toMatch(/\{\{|\}\}/);
    expect(text).not.toMatch(/undefined|null|NaN/);
  });

  tc({ id: "UT-DF-02", req: ["FR-42", "NFR-19"], level: "Unit", technique: "Requirements-based", title: "the Bureau draft: addressed to the Bureau through the Protector office of the worker's district, with that office's stored address, and the matched licence record", input: "a Valid licence 9001/PWR, every detail agreeing, Rs 600,000 asked in cash without a receipt; district Peshawar", expected: "\"To: The Bureau of Emigration and Overseas Employment\", \"Through: Protector of Emigrants, Peshawar\" with the address stored for that office; the licence number, title, status and expiry date of the matched record; the reasons with the list and its date" }, async (t) => {
    const r = await check({ ...CLEAN, amountAsked: 600000, paymentRoute: "cash_no_receipt" });
    const d = draftOf(r);
    const text = d.text!;
    const office = r.offices.forDistrict!;
    t.actual(`verdict ${r.verdict?.label}; addressed: ${text.split("\n").filter((l) => /^(To|Through):/.test(l)).join(" / ")}; office address in the draft: ${text.includes(office.address!)}`);
    expect(d.route).toBe("bureau");
    expect(office.name).toBe("Protector of Emigrants, Peshawar");
    expect(text).toContain("To: The Bureau of Emigration and Overseas Employment\nThrough: Protector of Emigrants, Peshawar\n" + office.address);
    expect(text).toContain("9001/PWR");
    expect(text).toContain("Status on the Bureau's list: Valid");
    expect(text).toContain("Expiry date: 31 December 2027");
    expect(text).toContain("more than the legal fees");
    expect(text).not.toMatch(/\{\{|\}\}/);
    expect(d.note).toBeNull();
  });

  tc({ id: "UT-DF-03", req: ["FR-42"], level: "Unit", technique: "Equivalence partitioning", title: "the Bureau draft when the district is not given, and when the district has no office recorded: addressed to the Bureau generally, and the draft says so", input: "the same offer with (a) no district; (b) district \"Chiniot\", which the stored office list does not map", expected: "both: no \"Through:\" line with an office; a marked blank asking the worker to write the Protector office, with the reason" }, async (t) => {
    const a = draftOf(await check({ ...CLEAN, amountAsked: 600000, district: null })).text!;
    const b = draftOf(await check({ ...CLEAN, amountAsked: 600000, district: "Chiniot" })).text!;
    const line = (s: string) => s.split("\n").find((l) => l.startsWith("[WRITE THE PROTECTOR")) ?? "";
    t.actual(`(a) ${line(a)} | (b) ${line(b)}`);
    expect(a).not.toMatch(/^Through: Protector/m);
    expect(b).not.toMatch(/^Through: Protector/m);
    expect(line(a)).toMatch(/You did not give your district/);
    expect(line(b)).toMatch(/The office for Chiniot is not recorded in this system/);
  });

  tc({ id: "UT-DF-04", req: ["FR-42", "FR-41"], level: "Unit", technique: "Requirements-based", title: "a licence that is not valid, and a possible copycat: the draft comes with a note that says why it goes where it goes", input: "(a) Suspended licence 9002/PWR; (b) a name close to a licensed title with a phone number that does not match", expected: "(a) Bureau draft with the note that the route for a licence that is not valid is not yet confirmed and that the FIA helpline is 1991; (b) FIA draft with the note that the offer is not tied to any licence; the draft itself does not say who made the offer" }, async (t) => {
    const a = draftOf(await check({ licenceNumber: "9002/PWR" }));
    const b = draftOf(await check({ agentName: "Zarfin Gulf Overseas Service", phone: "0300-1111111" }));
    t.actual(`(a) ${a.route}: "${a.note}" | (b) ${b.route}: "${b.note}"`);
    expect(a.route).toBe("bureau");
    expect(a.note).toMatch(/not yet confirmed in this system/);
    expect(a.note).toContain("1991");
    expect(a.text).toContain("Licence status: Suspended");
    expect(b.route).toBe("fia");
    expect(b.note).toMatch(/not tied to any licence/);
    expect(b.text).toContain("Possible copycat of a licensed name");
  });

  tc({ id: "UT-DF-05", req: ["FR-41", "FR-42", "NFR-13"], level: "Unit", technique: "Inspection", title: "the draft leaves marked blanks for the worker's own name, CNIC, address, phone and signature, and tells the worker to read and correct it; the system fills in nothing about the worker", input: "the FIA draft and the Bureau draft", expected: "both hold [YOUR FULL NAME], [YOUR CNIC NUMBER], [YOUR ADDRESS], [YOUR PHONE NUMBER], a signature line, and a first line that says to read, correct and fill in before sending, and that DepartGuard has sent nothing" }, async (t) => {
    const drafts = [draftOf(await check(DANGER)).text!, draftOf(await check({ ...CLEAN, amountAsked: 600000 })).text!];
    const blanks = ["[YOUR FULL NAME]", "[YOUR CNIC NUMBER]", "[YOUR ADDRESS]", "[YOUR PHONE NUMBER]", "Signature: ____________________"];
    t.actual(drafts.map((d) => `${blanks.filter((b) => d.includes(b)).length} of ${blanks.length} blanks; first line: "${d.split("\n")[0]}"`).join(" | "));
    for (const d of drafts) {
      for (const b of blanks) expect(d).toContain(b);
      expect(d.split("\n")[0]).toMatch(/Read it, correct it and fill in every blank/);
      expect(d).toContain("DepartGuard has sent nothing to anyone");
      expect(d).toContain("not an official document");
    }
  });

  tc({ id: "UT-DF-06", req: ["NFR-20", "FR-41", "FR-42"], level: "Unit", technique: "Inspection", title: "no draft, note or explanation says that anyone committed an offence, and none cites a law, a section or a penalty", input: `every shipped template row (${SHIPPED_TEMPLATES.length}) and the drafts made for 8 different checks; words quoted from the offer are left out of the scan`, expected: "none of: safe, guarantee, fraud, scam, criminal, cheat, offence, illegal, guilty, genuine, fake; no \"section\", \"Ordinance\", \"Act\", \"punish\", \"penalty\", \"imprison\", \"fine of\"" }, async (t) => {
    const offers: Partial<Offer>[] = [DANGER, { ...CLEAN, amountAsked: 600000 }, { licenceNumber: "9002/PWR" }, { licenceNumber: "9003/PWR" }, { licenceNumber: "9007/PWR" }, { agentName: "Zarfin Gulf Overseas Service", phone: "0300-1111111" }, { agentName: "Xyqq Wvvz Kjjh", offerText: "visa pakka, pehle paise" }, { offerType: "direct", offerText: "last chance" }];
    const texts = SHIPPED_TEMPLATES.map((x) => `${x.title}\n${x.body}`);
    for (const o of offers) { const d = draftOf(await check(o)); texts.push([d.title, d.text ?? "", d.explanation ?? "", d.note ?? ""].join("\n")); }
    const LAW = /\b(section \d|ordinance|punish\w*|penalt\w*|imprison\w*|fine of)\b|\bAct\b/;
    const bad = texts.map(ownWords).flatMap((x) => [x.match(FORBIDDEN)?.[0], x.match(LAW)?.[0]]).filter(Boolean);
    t.actual(`${texts.length} texts scanned; words found: ${bad.length === 0 ? "none" : bad.join(", ")}`);
    expect(bad).toEqual([]);
  });

  tc({ id: "UT-DF-07", req: ["FR-41", "FR-42"], level: "Unit", technique: "Inspection", title: "contact details in the drafts are only those on record in the project", input: "every shipped template row", expected: "the only phone number is the FIA helpline 1991; the only web address is complaint.fia.gov.pk; no e-mail address; no postal address of the FIA (the Protector's address is filled from the stored office list)" }, (t) => {
    const all = SHIPPED_TEMPLATES.map((x) => x.body).join("\n");
    const numbers = [...new Set(all.match(/\b\d{4,}\b/g) ?? [])];
    const sites = [...new Set(all.match(/\b[\w.-]+\.(?:pk|com|org|gov)\b[\w./-]*/g) ?? [])];
    t.actual(`numbers of 4 or more digits: ${numbers.join(", ")}; web addresses: ${sites.join(", ")}; e-mail addresses: ${(all.match(/\S+@\S+/g) ?? []).length}`);
    expect(numbers).toEqual(["1991"]);
    expect(sites).toEqual(["complaint.fia.gov.pk"]);
    expect(all).not.toMatch(/\S+@\S+/);
  });

  tc({ id: "UT-DF-08", req: ["FR-41", "NFR-16"], level: "Unit", technique: "Requirements-based", title: "the words of a draft are data: a changed template row changes the draft, with no change to the program", input: "the FIA template with its subject line reworded and one unknown place holder {{nonsense}} added", expected: "the draft carries the new wording; an unknown place holder is taken out, not printed" }, async (t) => {
    const changed = SHIPPED_TEMPLATES.map((x) => (x.code === "fia_unlicensed" ? { ...x, body: x.body.replace("Subject: Request to look into", "Subject: Kindly examine") + "\n{{nonsense}}" } : x));
    const d = buildDraft(await check(DANGER), changed, { madeOn: TODAY, pictures: [] });
    t.actual(d.text!.split("\n").find((l) => l.startsWith("Subject:")) ?? "");
    expect(d.text).toContain("Subject: Kindly examine an offer of a job abroad");
    expect(d.text).not.toMatch(/\{\{|nonsense/);
  });

  tc({ id: "UT-DF-09", req: ["FR-43"], level: "Unit", technique: "Equivalence partitioning", title: "the name of the downloaded file", input: `route fia and bureau, made on ${TODAY}; route none`, expected: "departguard-complaint-draft-fia-2026-12-06.txt, departguard-complaint-draft-bureau-2026-12-06.txt; none for no draft" }, async (t) => {
    const got = [draftFileName("fia", TODAY), draftFileName("bureau", TODAY), draftOf(await check(CLEAN)).fileName];
    t.actual(got.join(", "));
    expect(got).toEqual(["departguard-complaint-draft-fia-2026-12-06.txt", "departguard-complaint-draft-bureau-2026-12-06.txt", null]);
  });

  tc({ id: "UT-DF-10", req: ["FR-41", "FR-42"], level: "Unit", technique: "Requirements-based", title: "a draft is the same every time for the same result (no AI, no chance)", input: "the same check result, the draft built 5 times", expected: "5 identical texts" }, async (t) => {
    const r = await check(DANGER);
    const texts = new Set(Array.from({ length: 5 }, () => draftOf(r, [{ kind: "contract_photo" }]).text));
    t.actual(`${texts.size} different text(s)`);
    expect(texts.size).toBe(1);
  });
});

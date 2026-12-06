import { describe, expect } from "vitest";
import { runCheck } from "@/engine";
import { summariseFees, RISKY_ROUTES } from "@/engine/filters/money";
import { heldBy, readPermissionNumber, sameCountry, sameJobTitle } from "@/engine/filters/permission";
import { decideVerdict } from "@/engine/filters/verdict";
import { PAYMENT_ROUTES, type Offer, type PaymentRoute } from "@/domain/types";
import { BOTH_SOURCES, fakeData, job, licence, offer, SHIPPED_ALIASES, SHIPPED_FEES, SHIPPED_GUIDANCE, SHIPPED_OFFICES, SHIPPED_RULES, SHIPPED_SETTINGS, TODAY, type FakeExtras } from "../support/fakeData";
import { tc } from "../support/tc";

const zarfin = licence({ id: 1, licenceNumber: 41, zoneCode: "PWR", title: "Zarfin Gulf Overseas Services", proprietor: "Arlen Dovik", headOfficeCity: "Peshawar", phones: ["091-9000111"], branches: [] });
const meloria = licence({ id: 2, licenceNumber: 77, zoneCode: "LHR", title: "Meloria Star Manpower Bureau", proprietor: "Bevin Halberd", headOfficeCity: "Lahore", phones: ["042-9000333"] });
const twin = licence({ id: 3, licenceNumber: 41, zoneCode: "KAR", title: "Tavrik Bridge Recruiting Agency", proprietor: null, headOfficeCity: "Karachi South", phones: [] });
const stale = licence({ id: 4, licenceNumber: 90, zoneCode: "RWP", title: "Quendale Crescent International", proprietor: "Dastan Quenby", headOfficeCity: "Rawalpindi", phones: ["051-9000555"], status: "Valid", expiryDate: "2026-12-04" });
const byStatus = (["Expired", "Suspended", "Cancelled", "Surrendered", "Invalid"] as const).map((status, i) =>
  licence({ id: 10 + i, licenceNumber: 500 + i, zoneCode: "LHR", title: `Orvista ${status} Trade Links`, proprietor: null, headOfficeCity: "Lahore", phones: [], status, expiryDate: "2030-12-31" }));
const LICENCES = [zarfin, meloria, twin, stale, ...byStatus];

const JOBS = [
  job({ permissionNumber: "5550001", jobTitle: "TRUCK DRIVER", salaryText: "1500 Rial (SAR)", salaryMin: 1500, salaryMax: 1500, oepLicenceNumber: 41, oepZoneName: "Peshawar", oepZoneCode: "PWR", oepName: "Zarfin Gulf Overseas Services" }),
  job({ permissionNumber: "5550002", jobTitle: "Electrician", salaryText: "1200 - 1500 Rial (SAR)", salaryMin: 1200, salaryMax: 1500, oepLicenceNumber: 77, oepZoneName: "Lahore", oepZoneCode: "LHR", oepName: "Meloria Star Manpower Bureau" }),
  // one permission, two job lines
  job({ permissionNumber: "5550003", jobTitle: "MASON", salaryText: "1800 Dirham (AED)", salaryMin: 1800, salaryMax: 1800, salaryCurrency: "Dirham (AED)", placeOfDuty: "Dubai, United Arab Emirates", country: "United Arab Emirates", oepLicenceNumber: 41, oepZoneName: "Peshawar", oepZoneCode: "PWR" }),
  job({ permissionNumber: "5550003", jobTitle: "Carpenter", salaryText: "2000 Dirham (AED)", salaryMin: 2000, salaryMax: 2000, salaryCurrency: "Dirham (AED)", placeOfDuty: "Dubai, United Arab Emirates", country: "United Arab Emirates", oepLicenceNumber: 41, oepZoneName: "Peshawar", oepZoneCode: "PWR" }),
  // zone written as a city whose code is not known
  job({ permissionNumber: "5550005", oepLicenceNumber: 41, oepZoneName: "Malakand", oepZoneCode: null, oepName: "Zarfin Gulf Overseas Services" }),
  job({ permissionNumber: "5550006", oepLicenceNumber: 41, oepZoneName: "Malakand", oepZoneCode: null, oepName: "Some Other Agency Altogether" }),
  job({ permissionNumber: "5550007", salaryText: null, salaryMin: null, salaryMax: null, salaryCurrency: null }),
  ...byStatus.map((l, i) => job({ permissionNumber: String(5550100 + i), oepLicenceNumber: l.licenceNumber, oepZoneName: "Lahore", oepZoneCode: "LHR", oepName: l.title })),
  job({ permissionNumber: "5550200", oepLicenceNumber: 90, oepZoneName: "Rawalpindi", oepZoneCode: "RWP", oepName: stale.title }),
];
const data = (extras: FakeExtras = {}, sources = BOTH_SOURCES) => fakeData(LICENCES, sources, { jobs: JOBS, ...extras });
const AGENT_TOTAL = SHIPPED_FEES.filter((f) => f.kind === "agent").reduce((n, f) => n + f.amount, 0);
const DIRECT_TOTAL = SHIPPED_FEES.filter((f) => f.kind === "direct").reduce((n, f) => n + f.amount, 0);

/** An offer through an agent in which every detail agrees with the official records. */
const CLEAN: Partial<Offer> = {
  licenceNumber: "41/PWR", agentName: "Zarfin Gulf Overseas Services", phone: "091-9000111", officeCity: "Peshawar", destinationCountry: "Saudi Arabia", jobTitle: "Truck Driver",
  promisedSalary: 1500, amountAsked: AGENT_TOTAL, paymentRoute: "company_account", permissionNumber: "5550001", district: "Peshawar",
};
const check = (o: Partial<Offer>, d = data(), today = TODAY) => runCheck(offer({ ...CLEAN, ...o }), d, today);
const codes = (r: { findings: { code: string }[] }) => r.findings.map((f) => f.code);
const flagCodes = (r: { flags: { code: string }[] }) => r.flags.map((f) => f.code);
const say = (r: Awaited<ReturnType<typeof check>>) => `${r.verdict?.label} (${r.verdict?.decidedBy}, ${r.verdict?.points} points); flags: ${r.flags.map((f) => `${f.code}=${f.hardRule ? "hard" : f.points}`).join(", ") || "none"}`;

describe("Direct offers (FR-76)", () => {
  tc({ id: "UT-DR-01", req: ["FR-76"], level: "Unit", technique: "Equivalence partitioning", title: "an offer through an agent gets the agent checks and the permission checks", input: "the clean offer, kind: through an agent", expected: "findings of the licence number, status, comparison and permission checks; no statement about checks not applied" }, async (t) => {
    const r = await check({});
    t.actual(codes(r).join(", "));
    expect(codes(r)).toEqual(expect.arrayContaining(["number.found", "status.valid", "compare.name.matches", "permission.found", "permission.holder_matches"]));
    expect(codes(r)).not.toContain("direct.agent_checks_not_applied");
  });
  tc({ id: "UT-DR-02", req: ["FR-76"], level: "Unit", technique: "Equivalence partitioning", title: "a direct offer skips the agent checks and the permission checks and says so", input: "the same details, kind: direct from the employer (a licence number of an Expired licence and an unknown permission number are entered)", expected: "statement that the agent and permission checks were not applied; no licence, copycat, status, comparison or permission finding; the money checks are made" }, async (t) => {
    const r = await check({ offerType: "direct", licenceNumber: "500/LHR", permissionNumber: "5559999", amountAsked: DIRECT_TOTAL });
    t.actual(`${codes(r).join(", ")} | ${say(r)}`);
    expect(codes(r)[0]).toBe("direct.agent_checks_not_applied");
    expect(r.findings[0].detail).toContain("were not applied");
    expect(codes(r).filter((c) => /^(number|closest|name|copycat|status|compare|agent|permission)\./.test(c))).toEqual([]);
    expect(codes(r)).toEqual(expect.arrayContaining(["money.legal_total", "money.within_legal_total", "money.route_ok"]));
    expect(r.matched).toBeNull();
    expect(r.verdict?.level).toBe("no_red_flags");
  });
  tc({ id: "UT-DR-03", req: ["FR-76", "FR-17", "NFR-11"], level: "Unit", technique: "Equivalence partitioning", title: "a direct offer runs with no official list loaded and shows no list date", input: "a direct offer; no import has been made", expected: "the check runs; no source date is listed, because no official list was used" }, async (t) => {
    const r = await check({ offerType: "direct", amountAsked: 5000 }, data({}, []));
    t.actual(`ran ${r.ran}; sources ${r.sources.length}; ${say(r)}`);
    expect(r.ran).toBe(true);
    expect(r.sources).toEqual([]);
  });
  tc({ id: "UT-DR-04", req: ["FR-76", "FR-17"], level: "Unit", technique: "Equivalence partitioning", title: "an offer through an agent still cannot be checked before the licence list is loaded", input: "an offer through an agent; only the foreign jobs list has been imported", expected: "the check does not run and says why; no verdict" }, async (t) => {
    const r = await check({}, data({}, [{ source: "foreign_jobs", collectionDate: "2026-12-01" }]));
    t.actual(`ran ${r.ran}; ${r.notRunReason}; verdict ${r.verdict}`);
    expect(r.ran).toBe(false);
    expect(r.verdict).toBeNull();
  });
});

describe("Permission number (FR-21, FR-22, FR-23)", () => {
  const numbers: [string, string, string | null, string][] = [
    ["UT-PM-01", "5550001", "5550001", "seven digits"], ["UT-PM-02", " No. 5550 001 ", "5550001", "with No. and spaces"],
    ["UT-PM-03", "1234", "1234", "four digits (shortest accepted)"], ["UT-PM-04", "123", null, "three digits (one below the shortest)"],
    ["UT-PM-05", "123456789012", "123456789012", "twelve digits (longest accepted)"], ["UT-PM-06", "1234567890123", null, "thirteen digits (one above the longest)"],
    ["UT-PM-07", "55A0001", null, "a letter among the digits"],
  ];
  for (const [id, input, expected, why] of numbers) {
    tc({ id, req: ["FR-21"], level: "Unit", technique: id <= "UT-PM-02" || id === "UT-PM-07" ? "Equivalence partitioning" : "Boundary value analysis", title: `reading the permission number: ${why}`, input: `"${input}"`, expected: expected ?? "not a permission number" }, (t) => {
      const got = readPermissionNumber(input);
      t.actual(String(got));
      expect(got).toBe(expected);
    });
  }
  tc({ id: "UT-PM-08", req: ["FR-21"], level: "Unit", technique: "Equivalence partitioning", title: "permission number on the list", input: "permission 5550001", expected: "found; its job, salary, place, grant date and holder are reported; the reason names the foreign jobs list and its date" }, async (t) => {
    const r = await check({});
    const f = r.findings.find((x) => x.code === "permission.found")!;
    t.actual(`${f.title}: ${f.detail} | basis: ${f.basis}`);
    expect(f.detail).toContain("TRUCK DRIVER");
    expect(f.detail).toContain("20 November 2026");
    expect(f.basis).toBe("Bureau list of approved foreign jobs, collected on 1 December 2026");
    expect(r.permission).toHaveLength(1);
  });
  tc({ id: "UT-PM-09", req: ["FR-21"], level: "Unit", technique: "Equivalence partitioning", title: "permission number not on the list", input: "permission 5559999", expected: `flag "No permission found with this number", naming the list and its collection date; no comparison findings` }, async (t) => {
    const r = await check({ permissionNumber: "5559999" });
    const f = r.findings.find((x) => x.code === "permission.not_found")!;
    t.actual(`${f.title}: ${f.detail}`);
    expect(f.kind).toBe("attention");
    expect(f.detail).toContain("1 December 2026");
    expect(codes(r).filter((c) => c.startsWith("permission."))).toEqual(["permission.not_found"]);
  });
  tc({ id: "UT-PM-10", req: ["FR-21", "FR-77"], level: "Unit", technique: "Equivalence partitioning", title: "permission number not given", input: "no permission number", expected: "listed as a check not made, with what to ask the agent; not counted as found or not found" }, async (t) => {
    const r = await check({ permissionNumber: null, amountAsked: null });
    t.actual(`${codes(r).filter((c) => c.startsWith("permission.")).join(", ")}; not made: ${r.notMade.map((n) => n.code).join(", ")}`);
    expect(codes(r).filter((c) => c.startsWith("permission."))).toEqual(["permission.not_given"]);
    expect(r.notMade.map((n) => n.code)).toContain("permission.not_given");
  });
  tc({ id: "UT-PM-11", req: ["FR-21"], level: "Unit", technique: "Equivalence partitioning", title: "permission number that cannot be read", input: `permission "ABC-12"`, expected: `flag "The permission number could not be read"` }, async (t) => {
    const r = await check({ permissionNumber: "ABC-12" });
    t.actual(say(r));
    expect(flagCodes(r)).toEqual(["permission.unreadable"]);
  });
  tc({ id: "UT-PM-12", req: ["FR-21", "FR-77"], level: "Unit", technique: "Equivalence partitioning", title: "the foreign jobs list has not been loaded", input: "permission 5550001; only the licence list has been imported", expected: "the permission check is listed as not made; no flag for it" }, async (t) => {
    const r = await check({}, data({}, [{ source: "licence_list", collectionDate: "2026-12-01" }]));
    t.actual(`${codes(r).filter((c) => c.startsWith("permission.")).join(", ")}; ${say(r)}`);
    expect(codes(r).filter((c) => c.startsWith("permission."))).toEqual(["permission.no_data"]);
    expect(r.verdict?.level).toBe("no_red_flags");
  });

  // FR-22: decision table
  const holders: [string, Partial<Offer>, string, string][] = [
    ["UT-PM-13", { permissionNumber: "5550001" }, "permission.holder_matches", "licence matched; permission held by the same number and zone"],
    ["UT-PM-14", { permissionNumber: "5550002" }, "permission.other_licence", "licence matched; permission held by another licence number"],
    ["UT-PM-15", { licenceNumber: "41/KAR", agentName: null, phone: null, officeCity: null, permissionNumber: "5550001" }, "permission.other_licence", "licence matched; same number but another zone"],
    ["UT-PM-16", { permissionNumber: "5550005" }, "permission.holder_matches", "zone name with no code; number and holder name agree"],
    ["UT-PM-17", { permissionNumber: "5550006" }, "permission.other_licence", "zone name with no code; number agrees, holder name does not"],
    ["UT-PM-18", { licenceNumber: "9999/LHR", agentName: "Qqqq Wwww Zzzz", phone: null, officeCity: null, permissionNumber: "5550001" }, "permission.holder_not_checked", "no licence matched for the agent"],
  ];
  for (const [id, o, expected, why] of holders) {
    tc({ id, req: ["FR-22"], level: "Unit", technique: "Decision table", title: `holder of the permission: ${why}`, input: JSON.stringify(o), expected }, async (t) => {
      const r = await check(o);
      const got = codes(r).filter((c) => c.startsWith("permission.holder") || c === "permission.other_licence");
      t.actual(`${got.join(", ")}: ${r.findings.find((f) => f.code === got[0])?.detail}`);
      expect(got).toEqual([expected]);
    });
  }
  tc({ id: "UT-PM-19", req: ["FR-22"], level: "Unit", technique: "Equivalence partitioning", title: "heldBy: the rule itself", input: "job line 41/Peshawar(PWR) against licences 41/PWR, 41/KAR and 77/LHR", expected: "true, false, false" }, (t) => {
    const got = [heldBy(JOBS[0], zarfin), heldBy(JOBS[0], twin), heldBy(JOBS[0], meloria)];
    t.actual(JSON.stringify(got));
    expect(got).toEqual([true, false, false]);
  });

  // FR-23
  const countries: [string, string, boolean, string][] = [
    ["UT-PM-20", "Saudi Arabia", true, "the same"], ["UT-PM-21", "saudi arabia ", true, "small letters and a space"], ["UT-PM-22", "KSA", true, "a stored other name (KSA)"],
    ["UT-PM-23", "Saudi", true, "part of the name"], ["UT-PM-24", "Riyadh", true, "the city of the job in place of the country"], ["UT-PM-25", "Qatar", false, "another country"],
    ["UT-PM-26", "Dubai", false, "a city of another country"],
  ];
  for (const [id, entered, same, why] of countries) {
    tc({ id, req: ["FR-23"], level: "Unit", technique: "Equivalence partitioning", title: `country: ${why}`, input: `promised "${entered}"; permission for "Riyadh, Saudi Arabia"`, expected: same ? "matches" : "reported as a difference" }, async (t) => {
      const r = await check({ destinationCountry: entered });
      const got = codes(r).find((c) => c.startsWith("permission.country"));
      t.actual(`${got}; rule alone: ${sameCountry(entered, JOBS[0], SHIPPED_ALIASES)}`);
      expect(got).toBe(same ? "permission.country_matches" : "permission.country_differs");
    });
  }
  const titles: [string, string, boolean, string][] = [
    ["UT-PM-27", "TRUCK DRIVER", true, "the same"], ["UT-PM-28", "truck driver", true, "small letters"], ["UT-PM-29", "Driver", true, "one word of the title"],
    ["UT-PM-30", "Truck Drivr", true, "one letter missing"], ["UT-PM-31", "Heavy Truck Driver", true, "the title with a word added"], ["UT-PM-32", "Nurse", false, "another job"],
  ];
  for (const [id, entered, same, why] of titles) {
    tc({ id, req: ["FR-23"], level: "Unit", technique: "Equivalence partitioning", title: `job title: ${why}`, input: `promised "${entered}"; permission for "TRUCK DRIVER"`, expected: same ? "matches" : "reported as a difference" }, async (t) => {
      const r = await check({ jobTitle: entered });
      const got = codes(r).find((c) => c.startsWith("permission.job"));
      t.actual(`${got}; rule alone: ${sameJobTitle(entered, JOBS[0])}`);
      expect(got).toBe(same ? "permission.job_matches" : "permission.job_differs");
    });
  }
  const salaries: [string, string, number, boolean, string][] = [
    ["UT-PM-33", "5550001", 1500, true, "equal to the permission salary"], ["UT-PM-34", "5550001", 1501, false, "one above it"], ["UT-PM-35", "5550001", 1499, false, "one below it"],
    ["UT-PM-36", "5550002", 1200, true, "lowest of the range 1200 - 1500"], ["UT-PM-37", "5550002", 1500, true, "highest of the range"],
    ["UT-PM-38", "5550002", 1199, false, "one below the range"], ["UT-PM-39", "5550002", 1501, false, "one above the range"],
  ];
  for (const [id, permission, promised, same, why] of salaries) {
    tc({ id, req: ["FR-23"], level: "Unit", technique: "Boundary value analysis", title: `salary: ${why}`, input: `promised ${promised}; permission ${permission}`, expected: same ? "matches" : "reported as a difference, saying whether the promise is higher or lower" }, async (t) => {
      const r = await check({ permissionNumber: permission, promisedSalary: promised, jobTitle: null, licenceNumber: permission === "5550002" ? "77/LHR" : "41/PWR", agentName: null, phone: null, officeCity: null });
      const f = r.findings.find((x) => x.code.startsWith("permission.salary"))!;
      t.actual(`${f.code}: ${f.detail}`);
      expect(f.code).toBe(same ? "permission.salary_matches" : "permission.salary_differs");
      if (!same) expect(f.detail).toContain(promised > 1500 ? "higher" : "lower");
    });
  }
  tc({ id: "UT-PM-40", req: ["FR-23"], level: "Unit", technique: "Boundary value analysis", title: "salary tolerance is a stored setting", input: "promised 1575 against 1500, with the tolerance setting at 0 percent and then at 5 percent", expected: "0 percent: a difference; 5 percent: matches (1575 is exactly 5 percent above)" }, async (t) => {
    const strict = await check({ promisedSalary: 1575 });
    const loose = await check({ promisedSalary: 1575 }, data({ settings: { ...SHIPPED_SETTINGS, salaryTolerancePercent: 5 } }));
    const got = [strict, loose].map((r) => codes(r).find((c) => c.startsWith("permission.salary")));
    t.actual(got.join(", "));
    expect(got).toEqual(["permission.salary_differs", "permission.salary_matches"]);
  });
  tc({ id: "UT-PM-41", req: ["FR-23"], level: "Unit", technique: "Equivalence partitioning", title: "a permission with two job lines: each promise is compared with the line of the promised job", input: "permission 5550003 (MASON 1800 AED; Carpenter 2000 AED, Dubai); promised Carpenter, 2000, UAE", expected: "country, job and salary all match (salary compared with the Carpenter line, not the Mason line)" }, async (t) => {
    const r = await check({ permissionNumber: "5550003", jobTitle: "Carpenter", promisedSalary: 2000, destinationCountry: "UAE" });
    const got = codes(r).filter((c) => /permission\.(country|job|salary)/.test(c));
    t.actual(`${got.join(", ")}; lines ${r.permission.length}`);
    expect(got).toEqual(["permission.country_matches", "permission.job_matches", "permission.salary_matches"]);
    expect(r.permission).toHaveLength(2);
  });
  tc({ id: "UT-PM-42", req: ["FR-23", "FR-77"], level: "Unit", technique: "Equivalence partitioning", title: "country, job title and salary not entered", input: "permission 5550001; country, job title and salary left empty", expected: "three checks listed as not made; no difference reported" }, async (t) => {
    const r = await check({ destinationCountry: null, jobTitle: null, promisedSalary: null });
    const got = codes(r).filter((c) => /permission\.(country|job|salary)/.test(c));
    t.actual(`${got.join(", ")}; ${say(r)}`);
    expect(got).toEqual(["permission.country_not_checked", "permission.job_not_checked", "permission.salary_not_checked"]);
    expect(r.notMade.map((n) => n.code)).toEqual(expect.arrayContaining(got));
    expect(r.verdict?.level).toBe("no_red_flags");
  });
  tc({ id: "UT-PM-43", req: ["FR-23", "FR-77"], level: "Unit", technique: "Equivalence partitioning", title: "the permission record itself has no salary", input: "permission 5550007 (salary empty on the list); promised 1500", expected: "salary listed as not checked; no flag" }, async (t) => {
    const r = await check({ permissionNumber: "5550007", licenceNumber: null, agentName: "Zarfin Gulf Overseas Services" });
    t.actual(codes(r).filter((c) => c.startsWith("permission.salary")).join(", "));
    expect(codes(r)).toContain("permission.salary_not_on_record");
    expect(flagCodes(r)).not.toContain("permission.salary_differs");
  });
});

describe("Money (FR-24 to FR-27)", () => {
  tc({ id: "UT-MN-01", req: ["FR-24"], level: "Unit", technique: "Requirements-based", title: "the starting settings hold the six legal fee items, each with a last-confirmed date", input: "the starting values that ship with the system", expected: "agent service charge, processing charge, welfare fund, insurance, registration and OEC fee are all present; every row has a date; totals 22,200 (agent), 13,200 (agent, processing only), 9,200 (direct)" }, (t) => {
    const items = [...new Set(SHIPPED_FEES.map((f) => f.code))].sort();
    const totals = (["agent", "agent_processing", "direct"] as const).map((k) => summariseFees(SHIPPED_FEES, k)!.total);
    t.actual(`${items.join(", ")}; totals ${totals.join(", ")}; dates ${[...new Set(SHIPPED_FEES.map((f) => f.lastConfirmed))].join(", ")}`);
    expect(items).toEqual(["insurance", "oec_fee", "processing_charge", "registration", "service_charge", "welfare_fund"]);
    expect(totals).toEqual([22200, 13200, 9200]);
    expect(SHIPPED_FEES.every((f) => /^\d{4}-\d{2}-\d{2}$/.test(f.lastConfirmed))).toBe(true);
  });
  tc({ id: "UT-MN-02", req: ["FR-24", "FR-30"], level: "Unit", technique: "Requirements-based", title: "every result shows the legal fee items, their total and the last-confirmed date", input: "the clean offer", expected: "a finding listing the five items of an agent offer, the total Rs 22,200 and the date 6 December 2026" }, async (t) => {
    const r = await check({});
    const f = r.findings.find((x) => x.code === "money.legal_total")!;
    t.actual(`${f.title} | ${f.facts?.map((x) => `${x.label} ${x.official}`).join("; ")} | ${f.basis}`);
    expect(f.title).toContain("Rs 22,200");
    expect(f.facts).toHaveLength(5);
    expect(f.basis).toBe("Legal fee settings of this system, last confirmed on 6 December 2026");
    expect(r.legalFees).toMatchObject({ kind: "agent", total: 22200, lastConfirmed: "2026-12-06" });
  });
  tc({ id: "UT-MN-03", req: ["FR-24", "FR-25"], level: "Unit", technique: "Equivalence partitioning", title: "the amounts are not in the program: changed settings change the result", input: "amount asked 22,200 through an agent; then the same with the service charge setting changed from 15,000 to 10,000 and confirmed on 1 January 2027", expected: "first within the legal fees; then Rs 5,000 more than the legal fees, with the new total 17,200 and the new date" }, async (t) => {
    const before = await check({});
    const fees = SHIPPED_FEES.map((f) => (f.kind === "agent" && f.code === "service_charge" ? { ...f, amount: 10000, lastConfirmed: "2027-01-01" } : { ...f, lastConfirmed: "2027-01-01" }));
    const after = await check({}, data({ fees }));
    const f = after.findings.find((x) => x.code === "money.over_legal_total")!;
    t.actual(`before: ${codes(before).filter((c) => c.startsWith("money.")).join(", ")}; after: ${f.title} | ${f.basis}`);
    expect(codes(before)).toContain("money.within_legal_total");
    expect(f.title).toBe("The amount asked is Rs 5,000 more than the legal fees");
    expect(f.detail).toContain("Rs 17,200");
    expect(f.basis).toContain("1 January 2027");
  });

  const amounts: [string, "agent" | "direct", number, string, string][] = [
    ["UT-MN-04", "agent", AGENT_TOTAL - 1, "money.within_legal_total", "one rupee below the agent total"],
    ["UT-MN-05", "agent", AGENT_TOTAL, "money.within_legal_total", "exactly the agent total"],
    ["UT-MN-06", "agent", AGENT_TOTAL + 1, "money.over_legal_total", "one rupee above the agent total"],
    ["UT-MN-07", "agent", 600000, "money.over_legal_total", "far above the agent total"],
    ["UT-MN-08", "agent", 0, "money.within_legal_total", "nothing asked"],
    ["UT-MN-09", "direct", DIRECT_TOTAL, "money.within_legal_total", "exactly the direct total"],
    ["UT-MN-10", "direct", DIRECT_TOTAL + 1, "money.over_legal_total", "one rupee above the direct total"],
    ["UT-MN-11", "direct", AGENT_TOTAL, "money.over_legal_total", "the agent total asked on a direct offer"],
  ];
  for (const [id, kind, amount, expected, why] of amounts) {
    tc({ id, req: ["FR-25"], level: "Unit", technique: "Boundary value analysis", title: `amount asked: ${why}`, input: `Rs ${amount.toLocaleString("en")}, offer ${kind === "agent" ? "through an agent" : "direct"}`, expected: expected === "money.over_legal_total" ? `the excess of Rs ${(amount - (kind === "agent" ? AGENT_TOTAL : DIRECT_TOTAL)).toLocaleString("en")} is reported, with the statement about actual costs and receipts` : "within the legal fees, with the statement about actual costs and receipts" }, async (t) => {
      const r = await check({ offerType: kind, amountAsked: amount });
      const f = r.findings.find((x) => x.code === "money.over_legal_total" || x.code === "money.within_legal_total")!;
      t.actual(`${f.code}: ${f.title}`);
      expect(f.code).toBe(expected);
      expect(f.detail).toContain("the air ticket, the medical test and the visa");
      expect(f.detail).toContain("with a receipt");
      if (expected === "money.over_legal_total") expect(f.title).toContain(`Rs ${(amount - (kind === "agent" ? AGENT_TOTAL : DIRECT_TOTAL)).toLocaleString("en")} more`);
    });
  }
  tc({ id: "UT-MN-12", req: ["FR-25", "FR-77"], level: "Unit", technique: "Equivalence partitioning", title: "amount not given", input: "amount left empty", expected: "listed as a check not made; the legal fees are still shown" }, async (t) => {
    const r = await check({ amountAsked: null });
    t.actual(codes(r).filter((c) => c.startsWith("money.")).join(", "));
    expect(codes(r)).toEqual(expect.arrayContaining(["money.legal_total", "money.amount_not_given"]));
    expect(r.notMade.map((n) => n.code)).toContain("money.amount_not_given");
  });
  tc({ id: "UT-MN-13", req: ["FR-25"], level: "Unit", technique: "Equivalence partitioning", title: "an agent offer is told the lower total for processing only", input: "Rs 20,000 through an agent", expected: "within the legal fees; the result also states the Rs 13,200 total that applies when the agent only processes the papers" }, async (t) => {
    const r = await check({ amountAsked: 20000 });
    const f = r.findings.find((x) => x.code === "money.legal_total")!;
    t.actual(f.detail);
    expect(f.detail).toContain("Rs 13,200");
  });

  // FR-26: every payment route
  for (const [i, route] of PAYMENT_ROUTES.entries()) {
    const risky = RISKY_ROUTES.includes(route.value);
    tc({ id: `UT-MN-${14 + i}`, req: ["FR-26"], level: "Unit", technique: "Equivalence partitioning", title: `way of paying: ${route.label}`, input: route.label, expected: risky ? "flagged" : route.value === "other" ? "reported, not flagged" : "not flagged" }, async (t) => {
      const r = await check({ paymentRoute: route.value as PaymentRoute });
      const got = codes(r).find((c) => c.startsWith("money.route") || c === "money.risky_route");
      t.actual(`${got}; ${say(r)}`);
      expect(got).toBe(risky ? "money.risky_route" : route.value === "other" ? "money.route_other" : "money.route_ok");
      expect(flagCodes(r).includes("money.risky_route")).toBe(risky);
    });
  }
  tc({ id: "UT-MN-20", req: ["FR-26", "FR-77"], level: "Unit", technique: "Equivalence partitioning", title: "way of paying not given", input: "left at Not given", expected: "listed as a check not made; no flag" }, async (t) => {
    const r = await check({ paymentRoute: null });
    t.actual(`${codes(r).filter((c) => c.startsWith("money.")).join(", ")}`);
    expect(r.notMade.map((n) => n.code)).toContain("money.route_not_given");
    expect(flagCodes(r)).toEqual([]);
  });

  // FR-27: decision table (kind of offer x amount x permission number)
  const before: [string, Partial<Offer>, boolean, string][] = [
    ["UT-MN-21", { amountAsked: 10000, permissionNumber: null }, true, "agent, money asked, no permission number"],
    ["UT-MN-22", { amountAsked: 10000, permissionNumber: "5550001" }, false, "agent, money asked, permission number given"],
    ["UT-MN-23", { amountAsked: null, permissionNumber: null }, false, "agent, no amount entered, no permission number"],
    ["UT-MN-24", { amountAsked: 0, permissionNumber: null }, false, "agent, amount 0, no permission number"],
    ["UT-MN-25", { amountAsked: 1, permissionNumber: null }, true, "agent, amount 1 (smallest demand), no permission number"],
    ["UT-MN-26", { offerType: "direct", amountAsked: 5000, permissionNumber: null }, false, "direct, money asked, no permission number"],
  ];
  for (const [id, o, flagged, why] of before) {
    tc({ id, req: ["FR-27"], level: "Unit", technique: "Decision table", title: `money before a permission number: ${why}`, input: JSON.stringify(o), expected: flagged ? "flagged" : "not flagged" }, async (t) => {
      const r = await check(o);
      t.actual(say(r));
      expect(flagCodes(r).includes("money.before_permission")).toBe(flagged);
    });
  }
});

describe("Verdict (FR-28 to FR-31, FR-77)", () => {
  // The rule itself: decision table and boundary values on the point total.
  const D = SHIPPED_SETTINGS.dangerPoints;
  const table: [string, { points: number; hardRule: boolean }[], string, string, string][] = [
    ["UT-VD-01", [], "no_red_flags", "none", "no flag"],
    ["UT-VD-02", [{ points: 1, hardRule: false }], "caution", "points", "one flag of 1 point"],
    ["UT-VD-03", [{ points: D - 1, hardRule: false }], "caution", "points", "points one below the Danger total"],
    ["UT-VD-04", [{ points: D, hardRule: false }], "danger", "points", "points exactly the Danger total"],
    ["UT-VD-05", [{ points: D - 20, hardRule: false }, { points: 20, hardRule: false }], "danger", "points", "two flags that add up to the Danger total"],
    ["UT-VD-06", [{ points: 0, hardRule: false }], "caution", "points", "a flag of 0 points is still a flag"],
    ["UT-VD-07", [{ points: 0, hardRule: true }], "danger", "hard_rule", "a hard rule with 0 points"],
    ["UT-VD-08", [{ points: 5, hardRule: false }, { points: 100, hardRule: true }], "danger", "hard_rule", "a hard rule together with a light flag"],
  ];
  for (const [id, flags, level, by, why] of table) {
    tc({ id, req: ["FR-28", "FR-29"], level: "Unit", technique: id === "UT-VD-03" || id === "UT-VD-04" || id === "UT-VD-02" ? "Boundary value analysis" : "Decision table", title: `verdict rule: ${why}`, input: `${JSON.stringify(flags)}; Danger total ${D}`, expected: `${level}, decided by ${by}` }, (t) => {
      const v = decideVerdict(flags, D);
      t.actual(`${v.level}, decided by ${v.decidedBy}, ${v.points} points`);
      expect([v.level, v.decidedBy]).toEqual([level, by]);
    });
  }

  tc({ id: "UT-VD-09", req: ["FR-29", "FR-32"], level: "Unit", technique: "Use-case / scenario", title: "an offer in which every detail agrees with the official records", input: "the clean offer: licence 41/PWR Valid, name, phone and city agree, permission 5550001 held by 41/PWR, country, job and salary agree, Rs 22,200 to the company's bank account", expected: `"No red flags found"; no reason listed; no check not made except the wording check, because no words of the offer were given (Increment 3, FR-39); questions and documents shown` }, async (t) => {
    const r = await check({});
    t.actual(`${say(r)}; not made ${r.notMade.length}; ${r.verdict?.summary}`);
    expect(r.verdict).toMatchObject({ level: "no_red_flags", label: "No red flags found", decidedBy: "none", points: 0 });
    expect(r.flags).toEqual([]);
    expect(r.notMade.map((n) => n.code)).toEqual(["wording.text_not_given"]); // was [] until Increment 3 added the wording check
    expect(r.guidance.questions.length).toBeGreaterThan(0);
  });

  // NFR-17: one scenario for every scoring rule that ships with the system.
  const SCENARIOS: Record<string, Partial<Offer>> = {
    "agent.no_licence": { licenceNumber: "9999/LHR", agentName: "Qqqq Wwww Zzzz", phone: null, officeCity: null, permissionNumber: null, amountAsked: null },
    "status.expired": { licenceNumber: "500/LHR", agentName: null, phone: null, officeCity: null, permissionNumber: "5550100" },
    "status.suspended": { licenceNumber: "501/LHR", agentName: null, phone: null, officeCity: null, permissionNumber: "5550101" },
    "status.cancelled": { licenceNumber: "502/LHR", agentName: null, phone: null, officeCity: null, permissionNumber: "5550102" },
    "status.surrendered": { licenceNumber: "503/LHR", agentName: null, phone: null, officeCity: null, permissionNumber: "5550103" },
    "status.invalid": { licenceNumber: "504/LHR", agentName: null, phone: null, officeCity: null, permissionNumber: "5550104" },
    "status.valid_but_expired": { licenceNumber: "90/RWP", agentName: null, phone: null, officeCity: null, permissionNumber: "5550200" },
    "copycat.possible": { licenceNumber: null, agentName: "Zarfin Gulf Overseas Servces", phone: "0300-5550000", officeCity: "Quetta" },
    "copycat.not_confirmed": { licenceNumber: null, agentName: "Zarfin Gulf Overseas Servces", phone: null, officeCity: null },
    "number.unreadable": { licenceNumber: "PWR-forty-one" },
    "number.several": { licenceNumber: "41", agentName: null, phone: null, officeCity: null },
    // Fix round, problem 5d: with no name, the number is carried by the one reason "No licence was found for this agent".
    // "No licence found with this number" stays a reason of its own where that hard rule is not raised, as here (a similar licensed name).
    "number.not_found": { licenceNumber: "9999/LHR", agentName: "Zarfin Gulf Overseas Servces", phone: null, officeCity: null },
    "closest.listed": { licenceNumber: null, agentName: "Zarfin Overseas", phone: null, officeCity: null },
    "closest.none": { licenceNumber: null, agentName: "Qqqq Wwww Zzzz", phone: null, officeCity: null },
    "compare.name.mismatch": { agentName: "Completely Different Agency" },
    "compare.phone.mismatch": { phone: "0300-5550000" },
    "compare.city.mismatch": { officeCity: "Quetta" },
    "permission.unreadable": { permissionNumber: "ABC-12" },
    "permission.not_found": { permissionNumber: "5559999" },
    "permission.other_licence": { permissionNumber: "5550002", jobTitle: null, promisedSalary: null },
    "permission.country_differs": { destinationCountry: "Qatar" },
    "permission.job_differs": { jobTitle: "Nurse" },
    "permission.salary_differs": { promisedSalary: 2500 },
    "money.over_legal_total": { amountAsked: AGENT_TOTAL + 1 },
    "money.risky_route": { paymentRoute: "mobile_wallet" },
    "money.before_permission": { permissionNumber: null },
  };
  tc({ id: "UT-VD-10", req: ["NFR-17"], level: "Unit", technique: "Inspection", title: "every scoring rule that ships with the system has a test scenario, and every scenario has a rule", input: "the flag codes in the starting settings and the scenarios of this test file", expected: "the two lists are the same" }, (t) => {
    const rules = SHIPPED_RULES.map((r) => r.flagCode).sort();
    t.actual(`${rules.length} rules, ${Object.keys(SCENARIOS).length} scenarios`);
    expect(Object.keys(SCENARIOS).sort()).toEqual(rules);
  });
  SHIPPED_RULES.forEach((rule, i) => {
    const scenario = SCENARIOS[rule.flagCode] ?? {};
    tc({ id: `UT-SR-${String(i + 1).padStart(2, "0")}`, req: ["NFR-17", rule.hardRule ? "FR-28" : "FR-29", "FR-30"], level: "Unit", technique: "Decision table", title: `scoring rule ${rule.flagCode} (${rule.hardRule ? "hard rule" : `${rule.points} points`})`, input: `the clean offer changed by ${JSON.stringify(scenario)}`, expected: rule.hardRule ? `the flag is raised and alone gives "Danger"; its reason names what it rests on` : `the flag is raised with ${rule.points} points and they are in the point total; its reason names what it rests on` }, async (t) => {
      const r = await check(scenario);
      const flag = r.flags.find((f) => f.code === rule.flagCode);
      t.actual(`${say(r)} | basis: ${flag?.basis}`);
      expect(flag, `flag ${rule.flagCode} was not raised; raised: ${flagCodes(r).join(", ")}`).toBeDefined();
      expect(flag!.hardRule).toBe(rule.hardRule);
      expect(flag!.points).toBe(rule.points);
      expect(flag!.basis.length).toBeGreaterThan(10);
      expect(flag!.detail.length).toBeGreaterThan(40);
      expect(r.verdict!.points).toBe(r.flags.reduce((n, f) => n + f.points, 0));
      if (rule.hardRule) expect(r.verdict).toMatchObject({ level: "danger", decidedBy: "hard_rule" });
      else if (!r.flags.some((f) => f.hardRule)) expect(r.verdict!.level).toBe(r.verdict!.points >= D ? "danger" : "caution");
    });
  });

  // FR-28: the "no licence found" hard rule, decision table.
  const outcomes: [string, Partial<Offer>, boolean, string][] = [
    ["UT-AO-01", {}, false, "licence matched by number"],
    ["UT-AO-02", { licenceNumber: null }, false, "no number; name, phone and city match a licence (matched by name)"],
    ["UT-AO-03", { licenceNumber: "9999/LHR", agentName: null, phone: null, officeCity: null }, true, "number not on the list, no name"],
    ["UT-AO-04", { licenceNumber: "9999/LHR", agentName: "Qqqq Wwww Zzzz", phone: null, officeCity: null }, true, "number not on the list, name close to nothing"],
    ["UT-AO-05", { licenceNumber: null, agentName: "Qqqq Wwww Zzzz", phone: null, officeCity: null }, true, "no number, name close to nothing"],
    ["UT-AO-06", { licenceNumber: null, agentName: "Zarfin Gulf Overseas Servces", phone: null, officeCity: null }, false, "no number, name close, nothing to tie it (not confirmed: a weighted flag)"],
    ["UT-AO-07", { licenceNumber: null, agentName: "Zarfin Gulf Overseas Servces", phone: "0300-5550000", officeCity: null }, false, "possible copycat (its own hard rule)"],
    ["UT-AO-08", { licenceNumber: "41", agentName: null, phone: null, officeCity: null }, false, "number under two zones, no name (the search could not be made)"],
    ["UT-AO-09", { licenceNumber: "forty-one", agentName: null, phone: null, officeCity: null }, false, "number unreadable, no name (the search could not be made)"],
    ["UT-AO-10", { licenceNumber: "forty-one", agentName: "Qqqq Wwww Zzzz", phone: null, officeCity: null }, true, "number unreadable, name close to nothing"],
    ["UT-AO-11", { offerType: "direct", licenceNumber: "9999/LHR", agentName: "Qqqq Wwww Zzzz" }, false, "direct offer"],
  ];
  for (const [id, o, raised, why] of outcomes) {
    tc({ id, req: ["FR-28"], level: "Unit", technique: "Decision table", title: `"no licence found": ${why}`, input: JSON.stringify(o), expected: raised ? `"No licence was found for this agent" is raised and the verdict is Danger` : `"No licence was found for this agent" is not raised` }, async (t) => {
      const r = await check({ permissionNumber: null, amountAsked: null, ...o });
      t.actual(say(r));
      expect(flagCodes(r).includes("agent.no_licence")).toBe(raised);
      if (raised) expect(r.verdict).toMatchObject({ level: "danger", decidedBy: "hard_rule" });
    });
  }

  tc({ id: "UT-VD-11", req: ["FR-29"], level: "Unit", technique: "Boundary value analysis", title: "weighted flags add up: 25 + 15 stays Caution, 25 + 30 reaches Danger", input: "mobile wallet + salary differs (25 + 15 = 40); mobile wallet + amount over the legal total (25 + 30 = 55); Danger total 50", expected: "Caution with 40 points; Danger with 55 points, decided by points" }, async (t) => {
    const a = await check({ paymentRoute: "mobile_wallet", promisedSalary: 2500 });
    const b = await check({ paymentRoute: "mobile_wallet", amountAsked: 600000 });
    t.actual(`${say(a)} || ${say(b)}`);
    expect(a.verdict).toMatchObject({ level: "caution", points: 40, decidedBy: "points" });
    expect(b.verdict).toMatchObject({ level: "danger", points: 55, decidedBy: "points" });
  });
  tc({ id: "UT-VD-12", req: ["FR-29"], level: "Unit", technique: "Equivalence partitioning", title: "weights and the Danger total are stored settings: changing them changes the verdict", input: "mobile wallet only (25 points, Danger total 50); then the Danger total set to 25; then the rule set to 5 points and total 50; then the rule made a hard rule", expected: "Caution; Danger by points; Caution with 5 points; Danger by hard rule" }, async (t) => {
    const withRule = (points: number, hardRule: boolean, dangerPoints: number) => data({ settings: { ...SHIPPED_SETTINGS, dangerPoints, rules: SHIPPED_RULES.map((r) => (r.flagCode === "money.risky_route" ? { ...r, points, hardRule } : r)) } });
    const got = [];
    for (const d of [data(), withRule(25, false, 25), withRule(5, false, 50), withRule(5, true, 50)]) got.push(await check({ paymentRoute: "mobile_wallet" }, d));
    t.actual(got.map(say).join(" || "));
    expect(got.map((r) => [r.verdict!.level, r.verdict!.decidedBy, r.verdict!.points])).toEqual([["caution", "points", 25], ["danger", "points", 25], ["caution", "points", 5], ["danger", "hard_rule", 5]]);
  });
  tc({ id: "UT-VD-13", req: ["FR-29"], level: "Unit", technique: "Equivalence partitioning", title: "a flag with no stored rule is never lost: it still prevents \"No red flags found\"", input: "mobile wallet, with the rule for it removed from the settings", expected: "Caution, with the points of the setting for unlisted flags (10)" }, async (t) => {
    const r = await check({ paymentRoute: "mobile_wallet" }, data({ settings: { ...SHIPPED_SETTINGS, rules: SHIPPED_RULES.filter((x) => x.flagCode !== "money.risky_route") } }));
    t.actual(say(r));
    expect(r.verdict).toMatchObject({ level: "caution", points: 10 });
  });
  tc({ id: "UT-VD-14", req: ["FR-30"], level: "Unit", technique: "Requirements-based", title: "every reason is in plain words and names the official record or the setting it rests on, with its date", input: "an offer with five flags: licence 500/LHR Expired, permission of another licence, another country, Rs 600,000, cash without a receipt", expected: "five reasons, the hard rule first; licence reasons name the licence list and its date, permission reasons the foreign jobs list and its date, the money reason the legal fee settings and their last-confirmed date" }, async (t) => {
    const r = await check({ licenceNumber: "500/LHR", agentName: null, phone: null, officeCity: null, permissionNumber: "5550001", destinationCountry: "Qatar", amountAsked: 600000, paymentRoute: "cash_no_receipt" });
    t.actual(r.flags.map((f) => `${f.code} [${f.basis}]`).join(" | "));
    expect(flagCodes(r)).toEqual(["status.expired", "permission.other_licence", "permission.country_differs", "money.over_legal_total", "money.risky_route"]);
    const basis = Object.fromEntries(r.flags.map((f) => [f.code, f.basis]));
    expect(basis["status.expired"]).toBe("Bureau list of licensed overseas employment promoters, collected on 1 December 2026");
    expect(basis["permission.other_licence"]).toBe("Bureau list of approved foreign jobs, collected on 1 December 2026");
    expect(basis["money.over_legal_total"]).toBe("Legal fee settings of this system, last confirmed on 6 December 2026");
    for (const f of r.flags) { expect(f.title).not.toMatch(/[_{}]|undefined|null/); expect(f.detail).not.toMatch(/undefined|null|\{|\}/); }
  });
  tc({ id: "UT-VD-15", req: ["FR-31", "NFR-20"], level: "Unit", technique: "Inspection", title: "no result of any kind uses the words safe or guaranteed, or calls anyone a criminal", input: `every scenario of this file (27 offers) and the clean offer, through an agent and direct: every title, detail, reason, summary, question and document of the results`, expected: `0 results containing "safe", "guarantee", "fraud", "scam", "criminal", "cheat" or "fake"` }, async (t) => {
    const offers = [{}, { offerType: "direct" as const }, ...Object.values(SCENARIOS), ...Object.values(SCENARIOS).map((s) => ({ ...s, offerType: "direct" as const }))];
    let words = 0;
    const bad: string[] = [];
    for (const o of offers) {
      const r = await check(o);
      const text = [r.verdict?.label, r.verdict?.summary, r.statement, ...r.findings.flatMap((f) => [f.title, f.detail, f.basis ?? ""]), ...r.flags.flatMap((f) => [f.title, f.detail, f.basis]), ...r.notMade.flatMap((n) => [n.title, n.detail]), ...r.guidance.questions, ...r.guidance.documents, ...r.sources.map((s) => s.message ?? "")].join(" ");
      words += text.split(/\s+/).length;
      const m = /\b(safe|safely|guarantee\w*|fraud\w*|scam\w*|criminal\w*|cheat\w*|fake\w*)\b/i.exec(text);
      if (m) bad.push(`${JSON.stringify(o)}: ${m[0]}`);
    }
    t.actual(`${offers.length} results, about ${words} words read; results with a forbidden word: ${bad.length}${bad.length ? ` (${bad.slice(0, 3).join("; ")})` : ""}`);
    expect(bad).toEqual([]);
  });
  tc({ id: "UT-VD-16", req: ["FR-31"], level: "Unit", technique: "Inspection", title: "the three verdict labels are exactly the three in the requirement", input: "the verdicts of a clean offer, a one-flag offer and a hard-rule offer", expected: `"No red flags found", "Caution", "Danger"` }, async (t) => {
    const got = [await check({}), await check({ paymentRoute: "mobile_wallet" }), await check(SCENARIOS["status.cancelled"])].map((r) => r.verdict!.label);
    t.actual(JSON.stringify(got));
    expect(got).toEqual(["No red flags found", "Caution", "Danger"]);
  });
  tc({ id: "UT-VD-17", req: ["FR-77"], level: "Unit", technique: "Equivalence partitioning", title: "an offer with only the licence number: every check that could not be made is listed", input: "licence number 41/PWR only; every other field empty", expected: "not made: agent name, phone and office city comparisons, permission number, amount asked, way of paying, and (from Increment 3) the words of the offer (7 checks), each saying which detail was missing; the summary says how many" }, async (t) => {
    const r = await runCheck(offer({ licenceNumber: "41/PWR" }), data(), TODAY);
    t.actual(`${r.notMade.map((n) => n.code).join(", ")} | ${r.verdict?.summary}`);
    expect(r.notMade.map((n) => n.code)).toEqual(["compare.name.not_checked", "compare.phone.not_checked", "compare.city.not_checked", "permission.not_given", "money.amount_not_given", "money.route_not_given", "wording.text_not_given"]);
    for (const n of r.notMade) expect(n.detail).toMatch(/not (entered|given|say)|No /i);
    expect(r.verdict?.level).toBe("no_red_flags");
    expect(r.verdict?.summary).toContain("7 checks were not made");
  });
  tc({ id: "UT-VD-18", req: ["FR-77", "FR-29"], level: "Unit", technique: "Equivalence partitioning", title: "a check not made is never counted as a flag", input: "the offer of UT-VD-17", expected: "0 flags, 0 points" }, async (t) => {
    const r = await runCheck(offer({ licenceNumber: "41/PWR" }), data(), TODAY);
    t.actual(say(r));
    expect([r.flags.length, r.verdict?.points]).toEqual([0, 0]);
  });
  tc({ id: "UT-VD-19", req: ["FR-28", "FR-29", "NFR-05"], level: "Unit", technique: "Requirements-based", title: "the same offer against the same data gives the same verdict and the same reasons", input: "the five-flag offer of UT-VD-14, checked 25 times", expected: "25 results equal to the first in verdict, points, reasons and their order" }, async (t) => {
    const o = { licenceNumber: "500/LHR", agentName: null, phone: null, officeCity: null, destinationCountry: "Qatar", amountAsked: 600000, paymentRoute: "cash_no_receipt" as const };
    const first = JSON.stringify(await check(o));
    let same = 0;
    for (let i = 0; i < 25; i++) if (JSON.stringify(await check(o)) === first) same++;
    t.actual(`${same} of 25 equal to the first`);
    expect(same).toBe(25);
  });
});

describe("Questions, documents and Protector office (FR-32, FR-33)", () => {
  tc({ id: "UT-GD-01", req: ["FR-32"], level: "Unit", technique: "Decision table", title: "questions and documents come with every verdict", input: "a No red flags found result, a Caution result and a Danger result (through an agent)", expected: "each has the same 6 questions for the agent and 5 documents from the stored list" }, async (t) => {
    const rs = [await check({}), await check({ paymentRoute: "mobile_wallet" }), await check({ licenceNumber: "502/LHR", agentName: null, phone: null, officeCity: null })];
    t.actual(rs.map((r) => `${r.verdict?.label}: ${r.guidance.questions.length} questions, ${r.guidance.documents.length} documents`).join("; "));
    const agentQuestions = SHIPPED_GUIDANCE.filter((g) => g.kind === "question" && g.appliesTo !== "direct").map((g) => g.text);
    for (const r of rs) { expect(r.guidance.questions).toEqual(agentQuestions); expect(r.guidance.documents).toHaveLength(5); }
    expect(rs.map((r) => r.verdict?.level)).toEqual(["no_red_flags", "caution", "danger"]);
  });
  tc({ id: "UT-GD-02", req: ["FR-32", "FR-76"], level: "Unit", technique: "Equivalence partitioning", title: "a direct offer gets the questions and documents for a direct offer", input: "a direct offer", expected: "3 questions; no question about the agent's licence; documents do not include the agent's licence or the permission" }, async (t) => {
    const r = await check({ offerType: "direct", amountAsked: 5000 });
    t.actual(`${r.guidance.questions.length} questions, ${r.guidance.documents.length} documents: ${r.guidance.documents.join(" | ")}`);
    expect(r.guidance.questions).toHaveLength(3);
    expect(r.guidance.questions.join(" ")).not.toContain("licence number");
    expect(r.guidance.documents.join(" ")).not.toContain("agent's licence");
  });
  tc({ id: "UT-GD-03", req: ["FR-33"], level: "Unit", technique: "Equivalence partitioning", title: "a district with a known office", input: "district Peshawar", expected: "Protector of Emigrants, Peshawar is named as the office for the district, with its address and telephone numbers" }, async (t) => {
    const r = await check({ district: "Peshawar" });
    t.actual(`${r.offices.forDistrict?.name}; ${r.offices.all.length} offices in the list`);
    expect(r.offices.forDistrict?.name).toBe("Protector of Emigrants, Peshawar");
    expect(r.offices.forDistrict?.address).toContain("Peshawar");
    expect(r.offices.forDistrict?.phone).toContain("+92-91-");
  });
  tc({ id: "UT-GD-04", req: ["FR-33"], level: "Unit", technique: "Equivalence partitioning", title: "a district whose office is not known yet", input: "district Chiniot (not named in any office's area on the Bureau's page)", expected: "no single office is named; the whole stored list of offices is given" }, async (t) => {
    const r = await check({ district: "Chiniot" });
    t.actual(`${r.offices.forDistrict}; ${r.offices.all.map((o) => o.city).join(", ")}`);
    expect(r.offices.forDistrict).toBeNull();
    expect(r.offices.all).toHaveLength(SHIPPED_OFFICES.length);
  });
  tc({ id: "UT-GD-05", req: ["FR-33", "FR-77"], level: "Unit", technique: "Equivalence partitioning", title: "district not given", input: "no district", expected: "no single office; the whole list" }, async (t) => {
    const r = await check({ district: null });
    t.actual(`${r.offices.forDistrict}; ${r.offices.all.length}`);
    expect(r.offices.forDistrict).toBeNull();
    expect(r.offices.all.length).toBe(13);
  });
});

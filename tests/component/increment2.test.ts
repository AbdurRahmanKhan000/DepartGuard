import { beforeAll, describe, expect } from "vitest";
import type { Db } from "@/data/db";
import { countForeignJobs, findByPermission, jobHistoryOf, zoneNamesWithoutCode } from "@/data/foreignJobRepo";
import { countLicences, newestCollectionDates } from "@/data/licenceRepo";
import type { Offer } from "@/domain/types";
import { checkOffer } from "@/services/checkService";
import { importOfficialFiles, listImportRecords } from "@/services/importService";
import type { Account } from "@/services/accountService";
import { goodPage, specialPage } from "../support/fixtureSet";
import { goodJobsPage, JOB_COLUMNS, renderJobRow, renderJobsPage, SPECIAL_JOBS, specialJobsPage, syntheticJob } from "../support/syntheticJobs";
import { bytes } from "../support/syntheticPages";
import { offer } from "../support/fakeData";
import { countingDb } from "../support/countingDb";
import { asActor, freshDb, makeAccount } from "../support/testDb";
import { tc } from "../support/tc";

const TODAY = "2026-12-05";
let db: Db;
let admin: Account;
const upload = (files: { name: string; bytes: Uint8Array }[], collectionDate = "2026-12-01", d = db, a = admin) =>
  importOfficialFiles(d, { actor: asActor(a), files, collectionDate, today: TODAY });
const counts = async (d: Db) => (await d.query<Record<string, number>>("select (select count(*)::int from foreign_job) as jobs, (select count(*)::int from foreign_job_history) as history"))[0];
const line = (f: { fileName: string; source: string; outcome: string; rowsRead: number; rowsAdded: number; rowsUpdated: number; rowsUnchanged: number; rowsRejected: number }) =>
  `${f.fileName} [${f.source}] ${f.outcome}: read ${f.rowsRead}, added ${f.rowsAdded}, updated ${f.rowsUpdated}, unchanged ${f.rowsUnchanged}, rejected ${f.rowsRejected}`;

describe("Migrations and starting settings of Increment 2", () => {
  tc({ id: "CT-MG-01", req: ["FR-19", "FR-24", "FR-29", "FR-33", "NFR-17"], level: "Component", technique: "Requirements-based", title: "migrations 0003 and 0004 apply on top of 0001 and 0002 and load the starting settings", input: "an empty database; all four migration files run in order", expected: "the new tables exist; 14 legal fee rows, 26 scoring rules, 3 check settings, 13 Protector offices; no foreign job yet (the rows that migrations 0005 and 0006 of Increment 3 add for wording, uploads, reading and saved cases, and the three scoring rows and one setting that migration 0007 of the fix round adds for an incomplete list, and the two settings wording.negation_words_before / _after that migration 0008 of the fix round adds for the wording check, are left out of the count)" }, async (t) => {
    const d = await freshDb();
    const [r] = await d.query<Record<string, number>>(
      `select (select count(*)::int from legal_fee) as fees, (select count(*)::int from scoring_rule where flag_code not like 'wording.%' and flag_code not in ('agent.licence_not_confirmed', 'number.not_confirmed', 'permission.not_confirmed')) as rules, (select count(*)::int from check_setting where key not like 'upload.%' and key not like 'reader.%' and key not like 'case.%' and key not like 'coverage.%' and key not like 'pack.%' and key not like 'wording.%') as settings,
              (select count(*)::int from protector_office) as offices, (select count(*)::int from guidance_item) as guidance, (select count(*)::int from country_alias) as aliases,
              (select count(*)::int from foreign_job) as jobs, (select count(*)::int from district_protector_office) as mapped, (select count(*)::int from district) as districts`);
    t.actual(JSON.stringify(r));
    expect(r).toMatchObject({ fees: 14, rules: 26, settings: 3, offices: 13, jobs: 0 });
    expect(r.guidance).toBeGreaterThan(0);
    await d.close();
  });
  tc({ id: "CT-MG-02", req: ["FR-33"], level: "Component", technique: "Inspection", title: "every district is tied to one office, except the nine the Bureau's page does not name", input: "the district list and the office areas loaded by the migrations", expected: "no district tied to two offices; the districts with no office are exactly Chiniot, Hub, Keamari, Kolai Palas, Kot Addu, Murree, Nankana Sahib, Talagang and Taunsa" }, async (t) => {
    const d = await freshDb();
    const none = (await d.query<{ name: string }>("select d.name from district d where not exists (select 1 from district_protector_office m where m.district_id = d.id) order by d.name")).map((x) => x.name);
    const per = await d.query<{ office: string; n: number }>("select o.name as office, count(*)::int as n from district_protector_office m join protector_office o on o.id = m.office_id group by o.name order by o.name");
    t.actual(`without an office: ${none.join(", ")}; districts per office: ${per.map((p) => `${p.office.replace("Protector of Emigrants, ", "")} ${p.n}`).join(", ")}`);
    expect(none).toEqual(["Chiniot", "Hub", "Keamari", "Kolai Palas", "Kot Addu", "Murree", "Nankana Sahib", "Talagang", "Taunsa"]);
    expect(per).toHaveLength(13);
    await d.close();
  });
});

describe("Import of foreign jobs pages (FR-19, FR-20, FR-75)", () => {
  beforeAll(async () => { db = await freshDb(); admin = await makeAccount(db, "admin", "admin@example.test"); });

  tc({ id: "CT-FJ-01", req: ["FR-19"], level: "Component", technique: "Use-case / scenario", title: "first import of foreign jobs pages stores every job line with every field", input: "foreign-jobs-special-cases.html (6 rows) and foreign-jobs-page-0001.html (50 rows), collection date 1 December 2026", expected: "6 and 50 added; permission 7700001 stored with job title, counts, salary, place, country, grant date, licence number, zone name and holder name" }, async (t) => {
    const res = await upload([specialJobsPage(), goodJobsPage(1)]);
    const [j] = await findByPermission(db, "7700001");
    t.actual(`${res.files.map(line).join("; ")}; stored: ${JSON.stringify(j)}`);
    expect(res.files.map((f) => [f.source, f.outcome, f.rowsRead, f.rowsAdded, f.rowsRejected])).toEqual([["foreign_jobs", "accepted", 6, 6, 0], ["foreign_jobs", "accepted", 50, 50, 0]]);
    expect(j).toMatchObject({ permissionNumber: "7700001", jobTitle: "TRUCK DRIVER", jobsAvailable: 2, jobsTotal: 5, salaryText: "1500 Rial (SAR)", salaryMin: 1500, salaryMax: 1500, salaryCurrency: "Rial (SAR)", placeOfDuty: "Riyadh, Saudi Arabia", country: "Saudi Arabia", grantDate: "2026-11-20", oepLicenceNumber: 9001, oepZoneName: "Peshawar", oepZoneCode: "PWR", oepName: "Northgate Falcon Overseas Services", collectionDate: "2026-12-01" });
    expect(await countForeignJobs(db)).toBe(56);
  });
  tc({ id: "CT-FJ-02", req: ["FR-19"], level: "Component", technique: "Equivalence partitioning", title: "empty cells are stored as not given", input: "permission 7700006 (salary, place, grant date and holder empty on the page)", expected: "stored with those fields empty" }, async (t) => {
    const [j] = await findByPermission(db, "7700006");
    t.actual(JSON.stringify(j));
    expect(j).toMatchObject({ jobTitle: "CLEANER", salaryText: null, salaryMin: null, placeOfDuty: null, country: null, grantDate: null, oepLicenceNumber: null, oepName: null });
  });
  tc({ id: "CT-FJ-03", req: ["FR-19", "FR-75"], level: "Component", technique: "Equivalence partitioning", title: "a permission with two job lines is kept as two lines under one permission number", input: "permission 7700003 (MASON and Carpenter)", expected: "two stored lines, both under 7700003" }, async (t) => {
    const lines = await findByPermission(db, "7700003");
    t.actual(lines.map((l) => `${l.jobTitle} ${l.salaryText}`).join("; "));
    expect(lines.map((l) => l.jobTitle)).toEqual(["MASON", "Carpenter"]);
  });
  tc({ id: "CT-FJ-04", req: ["FR-75"], level: "Component", technique: "State transition", title: "the same page a second time adds no second record", input: "foreign-jobs-page-0001.html again", expected: "50 read, 0 added, 0 updated, 50 unchanged; the numbers of stored job lines and history rows do not change" }, async (t) => {
    const before = await counts(db);
    const f = (await upload([goodJobsPage(1)])).files[0];
    const after = await counts(db);
    t.actual(`${line(f)}; before ${JSON.stringify(before)}; after ${JSON.stringify(after)}`);
    expect([f.rowsRead, f.rowsAdded, f.rowsUpdated, f.rowsUnchanged, f.rowsRejected]).toEqual([50, 0, 0, 50, 0]);
    expect(after).toEqual(before);
  });
  tc({ id: "CT-FJ-05", req: ["FR-75"], level: "Component", technique: "State transition", title: "a changed job line updates the one record and keeps the old values", input: "the special page saved on 3 December 2026 with permission 7700001 now 1 / 5 available and salary 1400 Rial (SAR)", expected: "1 updated, 5 unchanged, 0 added; the record shows the new values and the new date; one history row holds the old values (2 available, 1500 Rial (SAR), 1 December 2026)" }, async (t) => {
    const f = (await upload([specialJobsPage((j) => (j.permission === "7700001" ? { ...j, available: 1, salary: "1400 Rial (SAR)" } : j))], "2026-12-03")).files[0];
    const [j] = await findByPermission(db, "7700001");
    const history = await jobHistoryOf(db, j.id);
    t.actual(`${line(f)}; now ${j.jobsAvailable} / ${j.jobsTotal}, ${j.salaryText}, ${j.collectionDate}; history ${JSON.stringify(history.map((h) => h.previous))}`);
    expect([f.rowsAdded, f.rowsUpdated, f.rowsUnchanged]).toEqual([0, 1, 5]);
    expect(j).toMatchObject({ jobsAvailable: 1, salaryText: "1400 Rial (SAR)", salaryMin: 1400, collectionDate: "2026-12-03" });
    expect(history).toHaveLength(1);
    expect(history[0].previous).toMatchObject({ jobsAvailable: 2, salary: "1500 Rial (SAR)", collectionDate: "2026-12-01" });
    expect((await findByPermission(db, "7700001")).length).toBe(1);
  });
  tc({ id: "CT-FJ-06", req: ["FR-75"], level: "Component", technique: "State transition", title: "a page saved earlier than the stored record does not overwrite it", input: "the special page as first saved (7700001 with 2 / 5 and 1500), given the collection date 30 November 2026", expected: "the row is reported as not applied; the stored record keeps 1 / 5, 1400 and 3 December 2026; no new history row" }, async (t) => {
    const before = await counts(db);
    const f = (await upload([specialJobsPage()], "2026-11-30")).files[0];
    const [j] = await findByPermission(db, "7700001");
    t.actual(`${line(f)}; ${f.rejectedRows.map((r) => r.reason).join(" | ")}; stored ${j.jobsAvailable} / ${j.jobsTotal}, ${j.salaryText}, ${j.collectionDate}`);
    expect(f.rowsUpdated).toBe(0);
    expect(f.rejectedRows[0].reason).toContain("saved later");
    expect(j).toMatchObject({ jobsAvailable: 1, salaryText: "1400 Rial (SAR)", collectionDate: "2026-12-03" });
    expect(await counts(db)).toEqual(before);
  });
  tc({ id: "CT-FJ-07", req: ["FR-75"], level: "Component", technique: "Equivalence partitioning", title: "the same job line twice on one page is stored once", input: "a page of three rows in which the row of permission 5990001 appears twice, the second with 3 jobs available in place of 2", expected: "2 added; the earlier row is reported; the stored record has the later row's value" }, async (t) => {
    const a = { ...syntheticJob(1), permission: "5990001", jobNumber: "6990001", available: 2, total: 9 };
    const page = { name: "twice.html", bytes: bytes(renderJobsPage([a, { ...syntheticJob(2), permission: "5990002", jobNumber: "6990002" }, { ...a, available: 3 }].map(renderJobRow))) };
    const f = (await upload([page])).files[0];
    const lines = await findByPermission(db, "5990001");
    t.actual(`${line(f)}; ${f.rejectedRows.map((r) => `row ${r.position}: ${r.reason}`).join(" | ")}; stored lines ${lines.length}, available ${lines[0].jobsAvailable}`);
    expect(f.rowsAdded).toBe(2);
    expect(f.rejectedRows).toHaveLength(1);
    expect(lines).toHaveLength(1);
    expect(lines[0].jobsAvailable).toBe(3);
  });
  tc({ id: "CT-FJ-08", req: ["FR-20", "FR-02", "FR-07"], level: "Component", technique: "Use-case / scenario", title: "licence pages and foreign jobs pages in one upload: each file is recognised by its table", input: "one upload of licence-list-special-cases.html, foreign-jobs-page-0002.html, licence-list-page-001.html and a text file, collection date 2 December 2026", expected: "licence list: 8 and 50 added; foreign jobs: 50 added; the text file rejected with its reason and recorded as not recognised, under neither list (fix round, problem 5c); the others are not stopped by it" }, async (t) => {
    const res = await upload([specialPage(), goodJobsPage(2), goodPage(1), { name: "notes.txt", bytes: new TextEncoder().encode("hello") }], "2026-12-02");
    t.actual(res.files.map((f) => `${line(f)}${f.reason ? ` (${f.reason})` : ""}`).join("; "));
    expect(res.files.map((f) => [f.source, f.outcome, f.rowsAdded])).toEqual([["licence_list", "accepted", 8], ["foreign_jobs", "accepted", 50], ["licence_list", "accepted", 50], ["not_recognised", "rejected", 0]]);
    expect(await countLicences(db)).toBe(58);
  });
  tc({ id: "CT-FJ-09", req: ["FR-20", "FR-06"], level: "Component", technique: "Requirements-based", title: "each foreign jobs import is recorded with its source, collection date, file and admin, and each source has its own newest date", input: "the import records after the uploads above", expected: "records of the foreign jobs pages carry the source foreign_jobs, the collection date entered, the file name and admin@example.test; newest dates: licence list 2 December 2026, foreign jobs 3 December 2026" }, async (t) => {
    const records = (await listImportRecords(db, "admin")).filter((r) => r.source === "foreign_jobs");
    const dates = await newestCollectionDates(db);
    t.actual(`${records.length} foreign jobs records, e.g. ${JSON.stringify({ file: records[0].fileName, date: records[0].collectionDate, admin: records[0].adminName, outcome: records[0].outcome })}; newest dates ${JSON.stringify(dates)}`);
    expect(records.length).toBe(7);
    for (const r of records) { expect(r.adminName).toBe("admin@example.test"); expect(r.collectionDate).toMatch(/^2026-1[12]-\d\d$/); expect(r.fileName).toMatch(/\.html$/); }
    expect(Object.fromEntries(dates.map((d) => [d.source, d.collectionDate]))).toEqual({ licence_list: "2026-12-02", foreign_jobs: "2026-12-03" });
  });
  tc({ id: "CT-FJ-10", req: ["FR-20", "FR-07"], level: "Component", technique: "Equivalence partitioning", title: "a foreign jobs page with a column missing is rejected whole", input: "a page whose table has no Permission No. column", expected: "rejected as a foreign jobs page, the reason names the missing column, nothing stored" }, async (t) => {
    const before = await counts(db);
    const page = { name: "no-permission-column.html", bytes: bytes(renderJobsPage([renderJobRow(syntheticJob(900))], { columns: JOB_COLUMNS.filter((c) => c !== "Permission No.") })) };
    const f = (await upload([page])).files[0];
    t.actual(`${line(f)}: ${f.reason}`);
    expect([f.source, f.outcome]).toEqual(["foreign_jobs", "rejected"]);
    expect(f.reason).toContain("Permission No.");
    expect(await counts(db)).toEqual(before);
  });
  tc({ id: "CT-FJ-11", req: ["FR-20", "FR-10"], level: "Component", technique: "Decision table", title: "only an admin may import foreign jobs pages", input: "the same page uploaded as worker, returnee, moderator and analyst", expected: "refused four times; nothing stored" }, async (t) => {
    const before = await counts(db);
    let refused = 0;
    for (const role of ["worker", "returnee", "moderator", "analyst"] as const) {
      const a = await makeAccount(db, role);
      await importOfficialFiles(db, { actor: asActor(a), files: [goodJobsPage(3)], collectionDate: "2026-12-01", today: TODAY }).catch(() => { refused++; });
    }
    t.actual(`${refused} of 4 refused; stored job lines unchanged: ${JSON.stringify(await counts(db)) === JSON.stringify(before)}`);
    expect(refused).toBe(4);
    expect(await counts(db)).toEqual(before);
  });
  tc({ id: "CT-FJ-12", req: ["FR-19", "NFR-10"], level: "Component", technique: "Boundary value analysis", title: "a foreign jobs page is stored with a small number of queries that does not grow with its rows", input: "a new 50-row page, the same page again, the page with one row changed, a 5-row page and a 1-row page; queries counted", expected: "each at most 12 queries; 50 rows and 1 row differ by at most 1" }, async (t) => {
    const d = await freshDb();
    const a = await makeAccount(d, "admin");
    const c = countingDb(d);
    const run = async (file: { name: string; bytes: Uint8Array }, date = "2026-12-01") => { c.reset(); const res = await importOfficialFiles(c.db, { actor: asActor(a), files: [file], collectionDate: date, today: TODAY }); return { queries: c.count(), f: res.files[0] }; };
    const few = (n: number, from: number) => ({ name: `few-${n}.html`, bytes: bytes(renderJobsPage(Array.from({ length: n }, (_, i) => renderJobRow(syntheticJob(from + i))))) });
    const first = await run(goodJobsPage(1));
    const again = await run(goodJobsPage(1));
    let n = 0;
    const changed = await run({ name: "changed.html", bytes: bytes(renderJobsPage(Array.from({ length: 50 }, (_, i) => syntheticJob(1 + i)).map((j) => (n++ === 0 ? { ...j, available: j.available + 1, total: j.total + 1 } : j)).map(renderJobRow))) }, "2026-12-02");
    const five = await run(few(5, 7001));
    const one = await run(few(1, 7101));
    t.actual(`50 new rows: ${first.queries} queries; same page again: ${again.queries}; one row changed: ${changed.queries}; 5 new rows: ${five.queries}; 1 new row: ${one.queries}. Counts: ${[first, again, changed].map((x) => `+${x.f.rowsAdded} ~${x.f.rowsUpdated} =${x.f.rowsUnchanged}`).join(", ")}`);
    expect([first.f.rowsAdded, again.f.rowsUnchanged, changed.f.rowsUpdated, changed.f.rowsUnchanged]).toEqual([50, 50, 1, 49]);
    for (const x of [first, again, changed, five, one]) expect(x.queries).toBeLessThanOrEqual(12);
    expect(Math.abs(first.queries - one.queries)).toBeLessThanOrEqual(1);
    await d.close();
  });
  tc({ id: "CT-FJ-13", req: ["FR-22"], level: "Component", technique: "Requirements-based", title: "zone names on the foreign jobs list that have no zone code are listed for the admin", input: "the stored job lines (one is held by 9007/Malakand)", expected: "Malakand is listed with 1 job line; Peshawar and Lahore are not" }, async (t) => {
    const list = await zoneNamesWithoutCode(db);
    t.actual(JSON.stringify(list));
    expect(list).toEqual([{ zoneName: "Malakand", jobs: 1 }]);
  });
});

describe("Check of an offer with permission, money and verdict, through the database (FR-21 to FR-33, FR-76, FR-77)", () => {
  let d: Db;
  const CLEAN: Partial<Offer> = { licenceNumber: "9001/PWR", agentName: "Northgate Falcon Overseas Services", phone: "091-9000111", officeCity: "Peshawar", destinationCountry: "Saudi Arabia", jobTitle: "Truck Driver", promisedSalary: 1500, amountAsked: 22200, paymentRoute: "company_account", permissionNumber: "7700001", district: "Peshawar" };
  const check = (o: Partial<Offer> = {}, database = d) => checkOffer(database, "visitor", offer({ ...CLEAN, ...o }), TODAY);
  const say = (r: Awaited<ReturnType<typeof check>>) => `${r.verdict?.label} (${r.verdict?.decidedBy}, ${r.verdict?.points} points); flags: ${r.flags.map((f) => f.code).join(", ") || "none"}`;
  beforeAll(async () => {
    d = await freshDb();
    const a = await makeAccount(d, "admin");
    await importOfficialFiles(d, { actor: asActor(a), files: [specialPage(), goodPage(1), specialJobsPage(), goodJobsPage(1)], collectionDate: "2026-12-01", today: TODAY });
  });

  tc({ id: "CT-V2-01", req: ["FR-21", "FR-22", "FR-23", "FR-25", "FR-29", "FR-30"], level: "Component", technique: "Use-case / scenario", title: "an offer that agrees with the stored records in every detail", input: "licence 9001/PWR with its name, phone and city; permission 7700001; Saudi Arabia, Truck Driver, 1500; Rs 22,200 to the company's bank account; district Peshawar", expected: `"No red flags found"; no check not made except the wording check, as no words of the offer are given (Increment 3, FR-39); both lists named with the date 1 December 2026; legal fees Rs 22,200 last confirmed 6 December 2026` }, async (t) => {
    const r = await check();
    t.actual(`${say(r)}; not made ${r.notMade.length}; sources ${r.sources.map((s) => `${s.source} ${s.collectionDate}`).join(", ")}; fees ${r.legalFees?.total} confirmed ${r.legalFees?.lastConfirmed}`);
    expect(r.verdict).toMatchObject({ level: "no_red_flags", label: "No red flags found", points: 0 });
    expect(r.notMade.map((n) => n.code)).toEqual(["wording.text_not_given"]); // was [] until Increment 3 added the wording check (FR-39); no words of the offer are given here
    expect(r.sources.map((s) => [s.source, s.collectionDate])).toEqual([["licence_list", "2026-12-01"], ["foreign_jobs", "2026-12-01"]]);
    expect(r.legalFees).toMatchObject({ total: 22200, lastConfirmed: "2026-12-06" });
  });
  tc({ id: "CT-V2-02", req: ["FR-22", "FR-28"], level: "Component", technique: "Decision table", title: "a permission held by another licence, whose own licence is Expired", input: "the clean offer with permission 7700003 (held by 9002/Lahore) and then the offer of licence 9002/LHR itself with that permission", expected: "first: flag that the permission belongs to another licence; second: holder matches, but Danger because licence 9002/LHR is Expired" }, async (t) => {
    const a = await check({ permissionNumber: "7700003", destinationCountry: "UAE", jobTitle: "Mason", promisedSalary: 1800 });
    const b = await check({ licenceNumber: "9002/LHR", agentName: null, phone: null, officeCity: null, permissionNumber: "7700003", destinationCountry: "UAE", jobTitle: "Mason", promisedSalary: 1800 });
    t.actual(`${say(a)} || ${say(b)}`);
    expect(a.flags.map((f) => f.code)).toEqual(["permission.other_licence"]);
    expect(b.findings.map((f) => f.code)).toContain("permission.holder_matches");
    expect(b.verdict).toMatchObject({ level: "danger", decidedBy: "hard_rule" });
  });
  tc({ id: "CT-V2-03", req: ["FR-22"], level: "Component", technique: "State transition", title: "a zone name with no code is tied by licence number and holder name; once a code is stored for the name, the code decides, with no new import", input: "licence 9007/PWR with permission 7700005 (held by 9007/Malakand, Stonebridge Cedar Employment Promoters); then a zone row is stored for the name Malakand with a code invented for this test (ZZT)", expected: "before: holder matches, and the result says the zone has no code yet; after: the permission is reported as held by another licence (9007/ZZT is not 9007/PWR)" }, async (t) => {
    const o = { licenceNumber: "9007/PWR", agentName: null, phone: null, officeCity: null, permissionNumber: "7700005", destinationCountry: "Qatar", jobTitle: "Cook", promisedSalary: 1100 };
    const before = await check(o);
    await d.query("insert into zone (code, name) values ('ZZT', 'Malakand')");
    const after = await check(o);
    await d.query("delete from zone where code = 'ZZT'");
    const pick = (r: typeof before) => r.findings.find((f) => f.code === "permission.holder_matches" || f.code === "permission.other_licence")!;
    t.actual(`before: ${pick(before).code}: ${pick(before).detail} || after: ${pick(after).code}`);
    expect(pick(before).code).toBe("permission.holder_matches");
    expect(pick(before).detail).toContain("has no zone code in the system yet");
    expect(pick(after).code).toBe("permission.other_licence");
  });
  tc({ id: "CT-V2-04", req: ["FR-24", "FR-25"], level: "Component", technique: "State transition", title: "the legal fees are stored settings: changing a stored amount changes the result, with no change to the program", input: "the clean offer (Rs 22,200); then the stored service charge is changed from 15,000 to 12,000 and confirmed on 1 February 2027; then changed back", expected: "within the legal fees; then Rs 3,000 more than the legal fees of Rs 19,200, and Caution; the date shown stays 6 December 2026, the oldest confirmation among the items; then within the legal fees again" }, async (t) => {
    const a = await check();
    await d.query("update legal_fee set amount = 12000, last_confirmed = '2027-02-01' where offer_kind = 'agent' and item_code = 'service_charge'");
    const b = await check();
    await d.query("update legal_fee set amount = 15000, last_confirmed = '2026-12-06' where offer_kind = 'agent' and item_code = 'service_charge'");
    const c = await check();
    const f = b.findings.find((x) => x.code === "money.over_legal_total")!;
    t.actual(`${say(a)} || ${say(b)}: ${f.title}; total ${b.legalFees?.total}, confirmed ${b.legalFees?.lastConfirmed} || ${say(c)}`);
    expect(a.verdict?.level).toBe("no_red_flags");
    expect(f.title).toBe("The amount asked is Rs 3,000 more than the legal fees");
    expect(b.legalFees).toMatchObject({ total: 19200, lastConfirmed: "2026-12-06" });
    expect(b.verdict?.level).toBe("caution");
    expect(c.verdict?.level).toBe("no_red_flags");
  });
  tc({ id: "CT-V2-05", req: ["FR-28", "FR-29", "NFR-17"], level: "Component", technique: "State transition", title: "weights, hard rules and the Danger total are stored settings: changing them changes the verdict", input: "the clean offer paid to a mobile wallet (25 points). Then, in the database: the Danger total set to 25; then back to 50 and the rule's points set to 60; then the rule made a hard rule; then all put back", expected: "Caution (25); Danger by points (25); Danger by points (60); Danger by hard rule; Caution (25) again" }, async (t) => {
    const o = { paymentRoute: "mobile_wallet" as const };
    const got = [await check(o)];
    await d.query("update check_setting set value = '25' where key = 'verdict.danger_points'"); got.push(await check(o));
    await d.query("update check_setting set value = '50' where key = 'verdict.danger_points'");
    await d.query("update scoring_rule set points = 60 where flag_code = 'money.risky_route'"); got.push(await check(o));
    await d.query("update scoring_rule set hard_rule = true where flag_code = 'money.risky_route'"); got.push(await check(o));
    await d.query("update scoring_rule set points = 25, hard_rule = false where flag_code = 'money.risky_route'"); got.push(await check(o));
    t.actual(got.map(say).join(" || "));
    expect(got.map((r) => [r.verdict!.level, r.verdict!.decidedBy, r.verdict!.points])).toEqual([["caution", "points", 25], ["danger", "points", 25], ["danger", "points", 60], ["danger", "hard_rule", 60], ["caution", "points", 25]]);
  });
  tc({ id: "CT-V2-06", req: ["FR-76", "FR-17"], level: "Component", technique: "Equivalence partitioning", title: "a direct offer is checked in a database with no official list at all", input: "an empty database (settings only); a direct offer asking Rs 9,200 by bank account to the company, and one asking Rs 9,201", expected: "both run; no list date is shown; the first has no red flag, the second is Caution with the excess of Rs 1 over the direct total of Rs 9,200" }, async (t) => {
    const empty = await freshDb();
    const a = await check({ offerType: "direct", amountAsked: 9200 }, empty);
    const b = await check({ offerType: "direct", amountAsked: 9201 }, empty);
    t.actual(`${say(a)}; sources ${a.sources.length} || ${say(b)}: ${b.flags[0]?.title}`);
    expect([a.ran, a.sources.length, a.verdict?.level]).toEqual([true, 0, "no_red_flags"]);
    expect(b.flags[0].title).toBe("The amount asked is Rs 1 more than the legal fees");
    await empty.close();
  });
  const offices: [string, string | null][] = [["Peshawar", "Peshawar"], ["Swat", "Malakand"], ["Gwadar", "Karachi"], ["Islamabad", "Islamabad"], ["Bhimber", "Gujrat"], ["Muzaffarabad", "Rawalpindi"], ["Quetta", "Quetta"], ["Upper Kohistan", "Abbottabad"], ["Rahim Yar Khan", "DG Khan"], ["Chiniot", null]];
  tc({ id: "CT-V2-07", req: ["FR-33"], level: "Component", technique: "Equivalence partitioning", title: "the Protector office for the user's district comes from the stored office areas", input: offices.map((o) => o[0]).join(", "), expected: offices.map(([dist, o]) => `${dist}: ${o ?? "no single office, the whole list of 13"}`).join("; ") }, async (t) => {
    const got: [string, string | null][] = [];
    let listed = 0;
    for (const [district] of offices) { const r = await check({ district }); got.push([district, r.offices.forDistrict?.name.replace("Protector of Emigrants, ", "") ?? null]); listed = r.offices.all.length; }
    const pesh = (await check()).offices.forDistrict;
    t.actual(`${got.map(([a, b]) => `${a}: ${b}`).join("; ")}; offices in the list ${listed}; Peshawar office: ${pesh?.address}; ${pesh?.phone}`);
    expect(got).toEqual(offices);
    expect(listed).toBe(13);
    expect(pesh?.address).toBe("Canal Road, Sikandar Town, Opposite Gulbahar Police Station, GT Road, Peshawar");
  });
  tc({ id: "CT-V2-08", req: ["FR-11", "NFR-18"], level: "Component", technique: "Requirements-based", title: "a check with permission, money and verdict stores nothing", input: "five checks; row counts of every table before and after", expected: "no table has a different number of rows" }, async (t) => {
    const tables = (await d.query<{ t: string }>("select table_name as t from information_schema.tables where table_schema = 'public' order by 1")).map((x) => x.t);
    const snap = async () => { const out: Record<string, number> = {}; for (const name of tables) out[name] = (await d.query<{ n: number }>(`select count(*)::int as n from "${name}"`))[0].n; return JSON.stringify(out); };
    const before = await snap();
    for (const o of [{}, { paymentRoute: "cash_no_receipt" as const }, { permissionNumber: "1" }, { offerType: "direct" as const }, { licenceNumber: "9004/RWP" }]) await check(o);
    const after = await snap();
    t.actual(`${tables.length} tables counted; equal before and after: ${before === after}`);
    expect(after).toBe(before);
  });
});

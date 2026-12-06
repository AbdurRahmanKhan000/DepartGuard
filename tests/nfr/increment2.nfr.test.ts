/**
 * Measured checks of the non-functional requirements that Increment 2 touches (NFR-01, 05, 09, 10, 11),
 * at the level of the services and the database, and local-only checks against the pages the
 * project owner saved from the Bureau's website (never kept in the repository).
 */
import * as cheerio from "cheerio";
import fs from "node:fs";
import { beforeAll, describe, expect } from "vitest";
import type { Db } from "@/data/db";
import { countForeignJobs, findByPermission, zoneNamesWithoutCode } from "@/data/foreignJobRepo";
import { countLicences } from "@/data/licenceRepo";
import { foreignJobsPageReader } from "@/importer/foreignJobsPage";
import type { ForeignJobRow } from "@/importer/types";
import { checkOffer } from "@/services/checkService";
import { importOfficialFiles } from "@/services/importService";
import type { Account } from "@/services/accountService";
import { goodPage } from "../support/fixtureSet";
import { goodJobsPage, jobsOnPage } from "../support/syntheticJobs";
import { syntheticLicence } from "../support/syntheticPages";
import { offer } from "../support/fakeData";
import { countingDb } from "../support/countingDb";
import { asActor, freshDb, makeAccount } from "../support/testDb";
import { tc } from "../support/tc";

const TODAY = "2026-12-05";
let db: Db;
let admin: Account;
const percentile = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];

describe("Non-functional requirements measured (Increment 2)", () => {
  beforeAll(async () => { db = await freshDb(); admin = await makeAccount(db, "admin"); });

  tc({ id: "NT2-10", req: ["NFR-10", "FR-20"], level: "NFR", technique: "Performance measurement", title: "import of 400 foreign jobs page files in one action", input: "400 synthetic foreign jobs pages of 50 job lines each (20,000 lines, about the size of the Bureau's whole list), one upload call, empty database", expected: "400 files imported, 20,000 lines added, within 5 minutes; a small fixed number of queries for each file" }, async (t) => {
    const files = Array.from({ length: 400 }, (_, i) => goodJobsPage(i + 1));
    const c = countingDb(db);
    const started = performance.now();
    const res = await importOfficialFiles(c.db, { actor: asActor(admin), files, collectionDate: "2026-12-01", today: TODAY });
    const seconds = (performance.now() - started) / 1000;
    const added = res.files.reduce((n, f) => n + f.rowsAdded, 0);
    t.actual(`${res.files.filter((f) => f.outcome === "accepted").length} files imported, ${added} lines added in ${seconds.toFixed(1)} seconds (${(seconds * 1000 / 400).toFixed(0)} ms a file); ${c.count()} queries in all, ${(c.count() / 400).toFixed(1)} a file`);
    expect(added).toBe(20000);
    expect(seconds).toBeLessThan(300);
    expect(c.count() / 400).toBeLessThanOrEqual(12);
  });
  tc({ id: "NT2-10b", req: ["NFR-10", "FR-75"], level: "NFR", technique: "Performance measurement", title: "a full refresh: the same 400 files uploaded again", input: "the same 400 files, database already holding them, collection date one day later", expected: "0 added, 0 updated, 20,000 unchanged, within 5 minutes" }, async (t) => {
    const files = Array.from({ length: 400 }, (_, i) => goodJobsPage(i + 1));
    const started = performance.now();
    const res = await importOfficialFiles(db, { actor: asActor(admin), files, collectionDate: "2026-12-02", today: TODAY });
    const seconds = (performance.now() - started) / 1000;
    const sum = (k: "rowsAdded" | "rowsUpdated" | "rowsUnchanged") => res.files.reduce((n, f) => n + f[k], 0);
    t.actual(`added ${sum("rowsAdded")}, updated ${sum("rowsUpdated")}, unchanged ${sum("rowsUnchanged")} in ${seconds.toFixed(1)} seconds; ${await countForeignJobs(db)} lines stored`);
    expect([sum("rowsAdded"), sum("rowsUpdated"), sum("rowsUnchanged")]).toEqual([0, 0, 20000]);
    expect(seconds).toBeLessThan(300);
  });
  tc({ id: "NT2-09", req: ["NFR-09", "NFR-01"], level: "NFR", technique: "Performance measurement", title: "100 full checks with 6,000 licences and 100,000 foreign job lines stored", input: "120 licence pages imported (6,000 licences); 80,000 more job lines put straight into the table by one statement, to reach 100,000; then 100 checks on typed details, each with licence number, name, phone, city, permission number, country, job, salary, amount and way of paying: 25 that agree with the records, 25 with another agent's permission, 25 with a permission number not on the list and Rs 600,000 in cash, 25 by an unlisted name with no permission number", expected: "at least 95 of the 100 return within 3 seconds; every one gives a verdict" }, async (t) => {
    await importOfficialFiles(db, { actor: asActor(admin), files: Array.from({ length: 120 }, (_, i) => goodPage(i + 1)), collectionDate: "2026-12-02", today: TODAY });
    await db.query(
      `insert into foreign_job (permission_number, job_key, job_title, job_title_norm, jobs_available, jobs_total, salary_text, salary_min, salary_max, salary_currency, place_of_duty, country, country_norm, grant_date, oep_licence_number, oep_zone_name, oep_name, collection_date)
       select (8000000 + g)::text, (9000000 + g)::text, 'FILLER JOB ' || g, 'filler job ' || g, 1, 1, '1000 Rial (SAR)', 1000, 1000, 'Rial (SAR)', 'Riyadh, Saudi Arabia', 'Saudi Arabia', 'saudi arabia', date '2026-11-01', 1 + (g % 5500), 'Lahore', 'Filler Agency ' || g, date '2026-12-02'
         from generate_series(1, 80000) g`);
    const [licences, jobs] = [await countLicences(db), await countForeignJobs(db)];
    const pick = Array.from({ length: 25 }, (_, i) => jobsOnPage(1 + i * 15)[i * 2]);
    const full = pick.map((j) => {
      const number = Number(j.holder.split("/")[0]);
      const l = syntheticLicence(number);
      const salary = Number(j.salary.split(" ")[0]);
      return { j, l, o: { licenceNumber: `${l.number}/${l.zone}`, agentName: l.title, phone: l.phones[0] ?? null, officeCity: l.city || null, permissionNumber: j.permission, destinationCountry: j.place.split(", ")[1], jobTitle: j.title, promisedSalary: salary, amountAsked: 22200, paymentRoute: "company_account" as const, district: "Peshawar" } };
    });
    const offers = [
      ...full.map((x) => offer(x.o)),
      ...full.map((x, i) => offer({ ...x.o, permissionNumber: full[(i + 7) % 25].j.permission })),
      ...full.map((x, i) => offer({ ...x.o, permissionNumber: String(4000000 + i), amountAsked: 600000, paymentRoute: "cash_no_receipt" })),
      ...full.map((_, i) => offer({ agentName: `Unlisted Venture Number ${i} Holdings`, phone: "0300-5550000", officeCity: "Quetta", amountAsked: 150000, paymentRoute: "mobile_wallet", destinationCountry: "Qatar" })),
    ];
    const times: number[] = [];
    const verdicts: Record<string, number> = {};
    for (const o of offers) {
      const started = performance.now();
      const r = await checkOffer(db, "visitor", o, TODAY);
      times.push(performance.now() - started);
      expect(r.verdict).not.toBeNull();
      verdicts[r.verdict!.label] = (verdicts[r.verdict!.label] ?? 0) + 1;
    }
    const sorted = [...times].sort((a, b) => a - b);
    const within = times.filter((x) => x <= 3000).length;
    t.actual(`${licences} licences and ${jobs} job lines stored; ${within} of 100 within 3 seconds; fastest ${sorted[0].toFixed(0)} ms, middle ${percentile(sorted, 50).toFixed(0)} ms, 95th ${percentile(sorted, 95).toFixed(0)} ms, slowest ${sorted[99].toFixed(0)} ms; verdicts ${JSON.stringify(verdicts)}`);
    expect(licences).toBeGreaterThanOrEqual(6000);
    expect(jobs).toBeGreaterThanOrEqual(100000);
    expect(within).toBeGreaterThanOrEqual(95);
  });
  tc({ id: "NT2-05", req: ["NFR-05", "FR-28", "FR-29", "FR-30"], level: "NFR", technique: "Requirements-based", title: "the same offer checked 100 times against the same stored data gives the same verdict and reasons", input: "an offer with five flags (name off by one letter, wrong phone, permission of another licence, Rs 600,000, cash without a receipt), against the 6,000 licences and 100,000 job lines; 100 checks", expected: "the same verdict, points, reasons in the same order, checks not made and findings 100 times" }, async (t) => {
    const j = jobsOnPage(3)[4];
    const l = syntheticLicence(Number(jobsOnPage(9)[11].holder.split("/")[0]));
    const o = offer({ licenceNumber: `${l.number}/${l.zone}`, agentName: l.title.replace(/e/, "a"), phone: "0300-5550000", officeCity: l.city || null, permissionNumber: j.permission, amountAsked: 600000, paymentRoute: "cash_no_receipt" });
    const first = await checkOffer(db, "visitor", o, TODAY);
    const key = JSON.stringify(first);
    let same = 0;
    for (let i = 0; i < 100; i++) if (JSON.stringify(await checkOffer(db, "visitor", o, TODAY)) === key) same++;
    t.actual(`${same} of 100 equal to the first; verdict ${first.verdict?.label}, ${first.verdict?.points} points, reasons: ${first.flags.map((f) => f.code).join(", ")}`);
    expect(same).toBe(100);
    expect(first.flags.length).toBeGreaterThanOrEqual(3);
  });
  tc({ id: "NT2-11", req: ["NFR-11", "FR-17"], level: "NFR", technique: "Boundary value analysis", title: "each official list carries its own date and its own age warning", input: "licence list collected 2 December 2026 and foreign jobs list collected 2 December 2026, checked on 16 December (14 days), 17 December (15 days), 1 January 2027 (30 days) and 2 January 2027 (31 days); then a licence page imported on 2 January 2027 and checked that day", expected: "14 days: no warning; 15 and 30 days: a warning on both lists; 31 days: a strong warning on both; after the new licence page: no warning on the licence list, strong warning still on the foreign jobs list" }, async (t) => {
    const o = offer({ licenceNumber: "1/" + syntheticLicence(1).zone, permissionNumber: jobsOnPage(1)[0].permission });
    const at = async (day: string) => (await checkOffer(db, "visitor", o, day)).sources.map((s) => `${s.source}:${s.ageDays}:${s.warning}`).join(" ");
    const got = [await at("2026-12-16"), await at("2026-12-17"), await at("2027-01-01"), await at("2027-01-02")];
    await importOfficialFiles(db, { actor: asActor(admin), files: [goodPage(1)], collectionDate: "2027-01-02", today: "2027-01-02" });
    got.push(await at("2027-01-02"));
    t.actual(got.join(" | "));
    expect(got).toEqual([
      "licence_list:14:none foreign_jobs:14:none", "licence_list:15:old foreign_jobs:15:old", "licence_list:30:old foreign_jobs:30:old",
      "licence_list:31:very_old foreign_jobs:31:very_old", "licence_list:0:none foreign_jobs:31:very_old",
    ]);
  });
});

const realJobs = process.env.REAL_JOBS_SAMPLE_PATH;
describe.skipIf(!realJobs || !fs.existsSync(realJobs ?? ""))("Owner's saved Bureau foreign jobs page (local only)", () => {
  let real: Db;
  let a: Account;
  let rows: ForeignJobRow[] = [];
  let rejected = 0;
  let bytes: Uint8Array;
  beforeAll(async () => {
    real = await freshDb();
    a = await makeAccount(real, "admin");
    bytes = new Uint8Array(fs.readFileSync(realJobs!));
    const page = foreignJobsPageReader.read({ name: "saved-jobs-page.html", bytes });
    if (page.recognised) { rows = page.rows; rejected = page.rejected.length; }
  });
  tc({ id: "NT2-R1", req: ["FR-19", "FR-20"], level: "NFR", technique: "Requirements-based", title: "the owner's saved foreign jobs page is read and stored", input: "the saved foreign jobs page the owner sent (50 rows); not kept in the repository", expected: "recognised as a foreign jobs page; 50 rows read, 0 rejected, 50 job lines stored; every row has a permission number of 7 digits, a job number, a salary read as numbers, a country, a grant date, and a licence number with a zone name" }, async (t) => {
    const res = await importOfficialFiles(real, { actor: asActor(a), files: [{ name: "saved-jobs-page.html", bytes }], collectionDate: TODAY, today: TODAY });
    const f = res.files[0];
    const complete = rows.filter((r) => /^\d{7}$/.test(r.permissionNumber) && r.jobNumber && r.salaryMin !== null && r.country && r.grantDate && r.oepLicenceNumber && r.oepZoneName && r.oepName).length;
    const money = [...new Set(rows.map((r) => r.salaryCurrency))];
    t.actual(`[${f.source}] ${f.outcome}: read ${f.rowsRead}, added ${f.rowsAdded}, rejected ${f.rowsRejected}; reader rejected ${rejected}; ${complete} of ${rows.length} rows complete; ${new Set(rows.map((r) => r.permissionNumber)).size} different permission numbers; money written as: ${money.join(", ")}; ${await countForeignJobs(real)} lines stored`);
    expect([f.source, f.outcome, f.rowsRead, f.rowsAdded, f.rowsRejected]).toEqual(["foreign_jobs", "accepted", 50, 50, 0]);
    expect(complete).toBe(50);
  });
  tc({ id: "NT2-R2", req: ["FR-75"], level: "NFR", technique: "State transition", title: "the owner's page a second time adds nothing", input: "the same file again", expected: "0 added, 0 updated, 50 unchanged" }, async (t) => {
    const f = (await importOfficialFiles(real, { actor: asActor(a), files: [{ name: "saved-jobs-page.html", bytes }], collectionDate: TODAY, today: TODAY })).files[0];
    t.actual(`added ${f.rowsAdded}, updated ${f.rowsUpdated}, unchanged ${f.rowsUnchanged}`);
    expect([f.rowsAdded, f.rowsUpdated, f.rowsUnchanged]).toEqual([0, 0, 50]);
  });
  tc({ id: "NT2-R3", req: ["FR-22"], level: "NFR", technique: "Requirements-based", title: "zone names on the owner's page and which of them have a zone code in the system", input: "the 50 stored job lines of the saved page", expected: "the zone names are counted; names with no code are listed (an open item), none is given an invented code" }, async (t) => {
    const all = await real.query<{ z: string; n: number; code: string | null }>("select f.oep_zone_name as z, count(*)::int as n, (select code from zone where lower(name) = lower(f.oep_zone_name)) as code from foreign_job f group by 1 order by 2 desc, 1");
    const without = await zoneNamesWithoutCode(real);
    t.actual(`${all.map((x) => `${x.z} ${x.n} (${x.code ?? "no code"})`).join(", ")}; with no code: ${without.map((w) => w.zoneName).join(", ") || "none"}`);
    expect(all.reduce((n, x) => n + x.n, 0)).toBe(50);
    expect(without.map((w) => w.zoneName).sort()).toEqual(all.filter((x) => !x.code).map((x) => x.z).sort());
  });
  tc({ id: "NT2-R4", req: ["FR-21", "FR-23"], level: "NFR", technique: "Requirements-based", title: "every permission number of the owner's page is found again in the stored lines with its own job, country and salary", input: "50 look-ups of the stored job lines, one for each row's permission number", expected: "50 of 50 found; for each, a stored line has the row's job title, country and salary" }, async (t) => {
    let found = 0;
    for (const r of rows) {
      const lines = await findByPermission(real, r.permissionNumber);
      if (lines.some((l) => l.jobTitle === r.jobTitle && l.country === r.country && l.salaryMin === r.salaryMin)) found++;
    }
    t.actual(`${found} of ${rows.length} found with their own job title, country and salary`);
    expect(found).toBe(50);
  });
});

const realFees = process.env.REAL_FEES_SAMPLE_PATH;
describe.skipIf(!realFees || !fs.existsSync(realFees ?? ""))("Owner's saved Bureau fee page (local only)", () => {
  tc({ id: "NT2-R5", req: ["FR-24"], level: "NFR", technique: "Inspection", title: "the starting legal fee settings equal the figures on the Bureau's fee page", input: "the saved Emigrant Fee Structure page the owner sent (not kept in the repository) and the legal_fee rows loaded by migration 0004", expected: "through an agent: 15000 (6000 for processing cases), 4000, 2500, 500, 200, total 22,200; direct: 4000, 2500, 2500, 200, total 9200; the stored amounts and totals are the same" }, async (t) => {
    const $ = cheerio.load(fs.readFileSync(realFees!, "utf8"));
    const tables = $("table").toArray().map((tb) => $(tb).find("tr").toArray().map((tr) => $(tr).children("th,td").toArray().map((c) => $(c).text().replace(/\s+/g, " ").trim())));
    const num = (s: string) => Number(s.replace(/,/g, "").match(/\d+/)![0]);
    const agent = tables.find((x) => x[0]?.[0] === "OEP Service Charges")!;
    const direct = tables.find((x) => x[0]?.[0] === "Welfare Fund (OPF)")!;
    const processing = num(agent[1][0].replace(/^Rs\. \d+/, ""));
    const d = await freshDb();
    const stored = await d.query<{ offer_kind: string; item_code: string; amount: number }>("select offer_kind, item_code, amount from legal_fee order by offer_kind, position");
    const of = (kind: string) => stored.filter((s) => s.offer_kind === kind).map((s) => s.amount);
    t.actual(`page, through an agent: ${agent[0].join(" | ")} = ${agent[1].join(" | ")}; page, direct: ${direct[0].join(" | ")} = ${direct[1].join(" | ")}; stored agent ${of("agent").join(", ")}; stored processing ${of("agent_processing").join(", ")}; stored direct ${of("direct").join(", ")}`);
    expect(of("agent")).toEqual(agent[1].slice(0, 5).map(num));
    expect(of("agent").reduce((x, y) => x + y, 0)).toBe(num(agent[1][5]));
    expect(of("agent_processing")).toEqual([processing, ...agent[1].slice(1, 5).map(num)]);
    expect(of("direct")).toEqual(direct[1].slice(0, 4).map(num));
    expect(of("direct").reduce((x, y) => x + y, 0)).toBe(num(direct[1][4]));
    await d.close();
  });
});

const realOffices = process.env.REAL_OFFICES_SAMPLE_PATH;
describe.skipIf(!realOffices || !fs.existsSync(realOffices ?? ""))("Owner's saved Bureau offices page (local only)", () => {
  tc({ id: "NT2-R6", req: ["FR-33"], level: "NFR", technique: "Inspection", title: "the stored Protector offices equal the offices on the Bureau's page", input: "the saved Protectorate of Emigrant Offices page the owner sent (not kept in the repository) and the protector_office rows loaded by migration 0004", expected: "the page has 13 office headings and 13 offices are stored; every stored address, telephone number and e-mail address is found on the page as written" }, async (t) => {
    const $ = cheerio.load(fs.readFileSync(realOffices!, "utf8"));
    $("script,style").remove();
    const text = $("body").text().replace(/\s+/g, " ");
    const squeezed = text.replace(/\s*,\s*/g, ", ");
    const headings = (text.match(/Protector of Emigrants - /g) ?? []).length;
    const d = await freshDb();
    const stored = await d.query<{ name: string; address: string | null; phone: string | null; email: string | null }>("select name, address, phone, email from protector_office order by name");
    const missing: string[] = [];
    let checked = 0;
    for (const o of stored) {
      for (const v of [o.address, o.email, ...(o.phone ?? "").split(", ").filter(Boolean)]) {
        if (!v) continue;
        checked++;
        if (!text.includes(v) && !squeezed.includes(v)) missing.push(`${o.name}: ${v}`);
      }
    }
    t.actual(`${headings} office headings on the page; ${stored.length} offices stored; ${checked} stored values looked for on the page; not found: ${missing.length ? missing.join(" | ") : "none"}`);
    expect(headings).toBe(13);
    expect(stored).toHaveLength(13);
    expect(missing).toEqual([]);
    await d.close();
  });
});

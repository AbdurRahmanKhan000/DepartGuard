/**
 * Fix round after the live test of 6 December 2026, through the real database (PGlite):
 *   problem 2  — the Bureau's stated total is stored at import; an incomplete stored list no longer turns
 *                "not found" into Danger; the admin sees how much of each list is stored;
 *   problem 5c — a file whose kind cannot be known is recorded as "not recognised";
 *   problem 5d — one fact is one reason.
 * The database here is used as shipped (freshDb({ lists: "as_stated" })): complete only when the stored
 * records reach the total the page states. Every agent in the pages built here is invented, except in the
 * cases marked "owner's saved pages", which read the owner's own files through REAL_SAMPLE_PATH and
 * REAL_JOBS_SAMPLE_PATH and are skipped where those are not set.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeAll, describe, expect } from "vitest";
import { CheckResultView } from "@/components/CheckResultView";
import { migrate, migrationsDir, openPglite, type Db } from "@/data/db";
import { coverageFigures, newestCollectionDates } from "@/data/licenceRepo";
import type { Offer } from "@/domain/types";
import { COVERAGE_NOTICE_CODE, type CheckResult } from "@/engine";
import { draftForCheck, getCase, packForCheck, reproduceCase, saveCase } from "@/services/caseService";
import { checkOffer } from "@/services/checkService";
import { importOfficialFiles, listCoverage, listImportRecords, RECORD_SOURCE_LABELS, type ImportFile } from "@/services/importService";
import type { Account } from "@/services/accountService";
import { newOwnerKey } from "@/services/uploadService";
import { countingDb } from "../support/countingDb";
import { setCompletePercent, treatListsAsComplete } from "../support/coverage";
import { offer } from "../support/fakeData";
import { renderJobRow, renderJobsPage, type SyntheticJob } from "../support/syntheticJobs";
import { bytes, renderPage, renderRow, type SyntheticLicence } from "../support/syntheticPages";
import { asActor, freshDb, makeAccount } from "../support/testDb";
import { tc } from "../support/tc";

const TODAY = "2026-12-06";
const NOW = new Date("2026-12-06T08:00:00Z");
const FORBIDDEN = /\b(safe|safely|guarantee\w*|fraud\w*|scam\w*|criminal\w*|cheat\w*|fake\w*|illegal\w*|guilty)\b|undefined|\bnull\b|NaN/i;

// Invented agents. Numbers above 9,000 so that they cannot be mistaken for a real licence.
const lic = (number: number, zone: string, title: string, status = "Valid", expiry = "31/12/2028"): SyntheticLicence =>
  ({ number, zone, proprietor: "Arlen Dovik", title, status, expiry, address: `Office ${number % 90}, Sample Street 1, Peshawar, Khyber Pakhtunkhwa`, city: "Peshawar", phones: ["091-9000111"], branches: [] });
const L1 = lic(9101, "PWR", "Zarfin Gulf Overseas Services");
const L2 = lic(9102, "LHR", "Meloria Star Manpower Bureau");
const L3 = lic(9103, "LHR", "Brindle Coast Services", "Surrendered", "31/12/2020");
const L4 = lic(9104, "RWP", "Tavrik Bridge Recruiting Agency");
const L5 = lic(9105, "KAR", "Quendale Pearl International"); // the agent that is licensed but not in the first stored page
const jobLine = (permission: string, l: SyntheticLicence, city: string): SyntheticJob =>
  ({ permission, jobNumber: null, title: "TRUCK DRIVER", available: 5, total: 10, salary: "1500 Rial (SAR)", place: "Riyadh, Saudi Arabia", grant: "01/11/2026", holder: `${l.number}/${city} , ${l.title}` });
const J1 = jobLine("8800001", L1, "Peshawar");
const J5 = jobLine("8800005", L5, "Karachi"); // a stored job line that names the agent whose licence is not stored
const J2 = jobLine("8800002", L2, "Lahore");

const licPage = (name: string, ls: SyntheticLicence[], total?: number | null): ImportFile => {
  const html = renderPage(ls.map(renderRow), { total: total ?? undefined });
  return { name, bytes: bytes(total === null ? html.replace(/<p><strong>Showing[^<]*<\/strong><\/p>/, "") : html) };
};
const jobsPage = (name: string, js: SyntheticJob[], total?: number | null): ImportFile => {
  const html = renderJobsPage(js.map(renderJobRow), { total: total ?? undefined });
  return { name, bytes: bytes(total === null ? html.replace(/<p>Showing[^<]*<\/p>/, "") : html) };
};

let admin: Account;
const open = async (): Promise<Db> => { const d = await freshDb({ lists: "as_stated" }); admin = await makeAccount(d, "admin"); return d; };
const imp = (d: Db, files: ImportFile[], collectionDate = "2026-12-01") => importOfficialFiles(d, { actor: asActor(admin), files, collectionDate, today: TODAY });
const check = (d: Db, o: Partial<Offer>) => checkOffer(d, "visitor", offer(o), TODAY);
const flags = (r: CheckResult) => r.flags.map((f) => `${f.code}${f.hardRule ? " (hard)" : ` ${f.points}`}`);
const say = (r: CheckResult) => `${r.verdict!.label}, ${r.verdict!.points} points, by ${r.verdict!.decidedBy}: ${flags(r).join(", ") || "no reason"}${r.notice ? ` | notice "${r.notice.title}"` : ""}`;
const page = (r: CheckResult) => load(renderToStaticMarkup(createElement(CheckResultView, { result: r, tookMs: 1 })));
const cov = async (d: Db) => Object.fromEntries((await listCoverage(d, "admin")).map((c) => [c.source, c]));

/** The offer of the live test, with an invented agent in the place of the real one: licensed, permission on the stored jobs list, legal amount into the company's account. */
const GENUINE: Partial<Offer> = { agentName: "Quendale Pearl International", licenceNumber: "9105/Karachi", permissionNumber: "8800005", destinationCountry: "Saudi Arabia", jobTitle: "Truck Driver", amountAsked: 22200, paymentRoute: "company_account", district: "Peshawar" };

describe("FL2: the stated total is stored at import and gives the coverage (problem 2a, 2b, 2g)", () => {
  let d: Db;
  beforeAll(async () => { d = await open(); });
  afterAll(async () => { await d.close(); });

  tc({ id: "CT-FL2-01", req: ["FR-01", "FR-06", "FR-20"], level: "Component", technique: "Requirements-based", title: "the import stores the total each page states, on its import record and in the upload summary", input: "one upload: a licence page of 4 rows that says \"of the total 5 licences\" and a jobs page of 2 rows that says \"of the total 3 records\"", expected: "both accepted; stated totals 5 and 3 in the summary and on the import records; coverage 4 of 5 and 2 of 3, not complete" }, async (t) => {
    const res = await imp(d, [licPage("licences-1.html", [L1, L2, L3, L4], 5), jobsPage("jobs-1.html", [J1, J5], 3)]);
    const records = await listImportRecords(d, "admin");
    const c = await cov(d);
    t.actual(`${res.files.map((f) => `${f.fileName}: ${f.source} ${f.outcome}, stated total ${f.statedTotal}`).join("; ")} | records: ${records.map((r) => `${r.fileName} ${r.statedTotal}`).join(", ")} | ${c.licence_list.text} | ${c.foreign_jobs.text}`);
    expect(res.files.map((f) => [f.source, f.outcome, f.statedTotal])).toEqual([["licence_list", "accepted", 5], ["foreign_jobs", "accepted", 3]]);
    expect(records.map((r) => [r.fileName, r.statedTotal]).sort()).toEqual([["jobs-1.html", 3], ["licences-1.html", 5]]);
    expect(c.licence_list.coverage).toEqual({ stored: 4, statedTotal: 5, completePercent: 100, complete: false });
    expect(c.foreign_jobs.coverage).toEqual({ stored: 2, statedTotal: 3, completePercent: 100, complete: false });
    expect(c.licence_list.text).toBe(`Licence list: 4 of 5 stored (80%). Not complete: until the other pages are uploaded, a check says "could not be confirmed" for what it does not find on this list.`);
    expect(c.foreign_jobs.text).toMatch(/^Foreign jobs list: 2 of 3 stored \(66%\)\. Not complete/);
  });
  tc({ id: "CT-FL2-02", req: ["FR-28", "NFR-17"], level: "Component", technique: "Boundary value analysis", title: "boundary: one below the total, the total, above the total; and the stored percentage", input: "licence list 4 of 5 stored; setting 100, then 80, then 81; then the 5th licence imported (5 of 5); then the page states 4 while 5 are stored", expected: "100%: not complete; 80%: complete; 81%: not complete; 5 of 5 at 100%: complete; 5 stored of a stated 4: complete" }, async (t) => {
    const got: string[] = [];
    const step = async (label: string) => { const c = (await cov(d)).licence_list.coverage; got.push(`${label}: ${c.stored} of ${c.statedTotal} at ${c.completePercent}% ${c.complete ? "complete" : "not complete"}`); return c.complete; };
    const a = await step("as shipped");
    await setCompletePercent(d, 80); const b = await step("setting 80");
    await setCompletePercent(d, 81); const c = await step("setting 81");
    await setCompletePercent(d, 100);
    await imp(d, [licPage("licences-2.html", [L5], 5)], "2026-12-02"); const e = await step("fifth licence imported");
    await imp(d, [licPage("licences-3.html", [L1], 4)], "2026-12-03"); const f = await step("newest page states 4");
    t.actual(got.join(" | "));
    expect([a, b, c, e, f]).toEqual([false, true, false, true, true]);
  });
  tc({ id: "CT-FL2-03", req: ["FR-06", "FR-17"], level: "Component", technique: "Decision table", title: "which stated total counts: the page with the newest collection date; on the same date the newest import; a page without the line does not wipe a known total", input: "after the imports above (newest: 3 December, total 4): an older page (30 November) stating 9; a page of 3 December stating 6; a page of 4 December with no line", expected: "total stays 4 after the older page; becomes 6 after the same-day newer import; stays 6 after the page with no line, whose record holds no total" }, async (t) => {
    const total = async () => (await cov(d)).licence_list.coverage.statedTotal;
    await imp(d, [licPage("older.html", [L2], 9)], "2026-11-30"); const a = await total();
    await imp(d, [licPage("same-day.html", [L2], 6)], "2026-12-03"); const b = await total();
    const res = await imp(d, [licPage("no-line.html", [L2], null)], "2026-12-04"); const c = await total();
    const dates = await newestCollectionDates(d);
    t.actual(`after older page: ${a}; after same-day import: ${b}; after page with no line: ${c} (its summary total: ${res.files[0].statedTotal}); list date now ${dates.find((x) => x.source === "licence_list")?.collectionDate}`);
    expect([a, b, c, res.files[0].statedTotal, res.files[0].outcome]).toEqual([4, 6, 6, null, "accepted"]);
    expect(dates.find((x) => x.source === "licence_list")).toMatchObject({ collectionDate: "2026-12-04", stored: 5, statedTotal: 6, completePercent: 100 });
  });
});

describe("FL2: a check on lists that are not complete (problem 2c, 2d, 2e, 2f)", () => {
  let d: Db;
  beforeAll(async () => {
    d = await open();
    // The stored copy: 4 of 5 licences (L5 is on the Bureau's list but not in the stored page) and 2 of 3 job lines.
    await imp(d, [licPage("licences-1.html", [L1, L2, L3, L4], 5), jobsPage("jobs-1.html", [J1, J5], 3)]);
  });
  afterAll(async () => { await d.close(); });

  tc({ id: "CT-FL2-04", req: ["FR-28", "FR-29", "FR-30", "FR-21"], level: "Component", technique: "Use-case / scenario", title: "the live-test offer (invented agent): licensed agent whose licence is not in the stored page is NOT Danger, and is told N of M", input: `${JSON.stringify(GENUINE)}; stored: 4 of 5 licences (this agent's is the missing one), 2 of 3 job lines (one names this agent and this permission)`, expected: "Caution, never Danger; the one licence reason is \"This agent's licence could not be confirmed\" (30) saying \"4 of the 5 licences\"; the notice at the top says the same; no hard rule" }, async (t) => {
    const r = await check(d, GENUINE);
    const $ = page(r);
    const f = r.flags.find((x) => x.code === "agent.licence_not_confirmed");
    t.actual(`${say(r)} | reason: ${f?.detail} | notice on the page: ${$('[data-testid="verdict"] [data-testid="coverage-notice"]').text()} | records used: ${$('[data-testid="coverage"]').map((_, e) => $(e).text()).get().join(" / ")}`);
    expect(r.verdict!.level).toBe("caution");
    expect(r.flags.some((x) => x.hardRule)).toBe(false);
    expect(r.flags.filter((x) => x.code.startsWith("agent.") || x.code.startsWith("number.") || x.code.startsWith("closest.")).map((x) => [x.code, x.points])).toEqual([["agent.licence_not_confirmed", 30]]);
    expect(f!.detail).toContain("This system holds 4 of the 5 licences on the Bureau's list of licensed overseas employment promoters");
    expect(r.notice).toMatchObject({ code: COVERAGE_NOTICE_CODE, title: "The stored licence list is not complete" });
    expect($('[data-testid="verdict"] [data-testid="coverage-notice"]')).toHaveLength(1);
    expect($('[data-testid="coverage-notice-title"]').text()).toBe("The stored licence list is not complete");
    expect($('[data-testid="coverage-notice"]').text()).toContain("4 of the 5 licences");
    expect($('[data-testid="coverage"]')).toHaveLength(2);
    expect($('[data-testid="verdict"]').attr("data-level")).toBe("caution");
    expect($.root().text().replace(/"[^"]*"/g, "")).not.toMatch(FORBIDDEN);
  });
  tc({ id: "CT-FL2-05", req: ["FR-15", "FR-28"], level: "Component", technique: "Decision table", title: "hard rules that rest on a stored record are not weakened by an incomplete list", input: "Surrendered licence 9103/LHR; a name close to a stored title with another phone and city (possible copycat); both on the list of 4 of 5", expected: "both Danger by the hard rule; the Surrendered one has no notice (a licence was matched); the copycat one keeps its hard reason and carries the notice" }, async (t) => {
    const a = await check(d, { licenceNumber: "9103/LHR" });
    const b = await check(d, { agentName: "Zarfin Gulf Overseas Servces", phone: "0300-5550000", officeCity: "Quetta" });
    t.actual(`${say(a)} || ${say(b)}`);
    expect(a.verdict).toMatchObject({ level: "danger", decidedBy: "hard_rule" });
    expect(flags(a)).toContain("status.surrendered (hard)");
    expect(a.notice).toBeNull();
    expect(b.verdict).toMatchObject({ level: "danger", decidedBy: "hard_rule" });
    expect(flags(b)).toContain("copycat.possible (hard)");
    expect(b.notice?.code).toBe(COVERAGE_NOTICE_CODE);
  });
  tc({ id: "CT-FL2-06", req: ["FR-21", "FR-29"], level: "Component", technique: "Decision table", title: "permission number not stored: incomplete jobs list, then the same list taken as complete", input: "licence 9101/PWR (stored, Valid), permission 8809999 (not stored); jobs list 2 of 3; then coverage.complete_percent set to 0 (lists with a known total count as complete) and back", expected: "incomplete: \"This permission number could not be confirmed\" 15 points, saying \"2 of the 3 job lines\"; complete: \"No permission found with this number\" 40 points; both Caution" }, async (t) => {
    const o = { licenceNumber: "9101/PWR", permissionNumber: "8809999" };
    const a = await check(d, o);
    await treatListsAsComplete(d);
    const b = await check(d, o);
    await setCompletePercent(d, 100);
    const pa = a.flags.find((f) => f.code.startsWith("permission."))!; const pb = b.flags.find((f) => f.code.startsWith("permission."))!;
    t.actual(`${say(a)} | ${pa.title}: ${pa.detail} || ${say(b)} | ${pb.title}`);
    expect([pa.code, pa.points, pa.title]).toEqual(["permission.not_confirmed", 15, "This permission number could not be confirmed"]);
    expect(pa.detail).toContain("This system holds 2 of the 3 job lines on the Bureau's list of approved foreign jobs");
    expect([pb.code, pb.points, pb.title]).toEqual(["permission.not_found", 40, "No permission found with this number"]);
    expect([a.verdict!.level, b.verdict!.level]).toEqual(["caution", "caution"]);
  });
  tc({ id: "CT-FL5d-01", req: ["FR-12", "FR-28"], level: "Component", technique: "Decision table", title: "licence number only, not stored: one reason, on an incomplete list and on a complete one", input: "licence \"0006 / GRT\" only; list 4 of 5 (not complete), then the list taken as complete", expected: "not complete: one reason agent.licence_not_confirmed 30, Caution; complete: one reason agent.no_licence (hard), Danger, 100 points; neither has a second reason about the number; each names \"0006 / GRT\"" }, async (t) => {
    const a = await check(d, { licenceNumber: "0006 / GRT" });
    await treatListsAsComplete(d);
    const b = await check(d, { licenceNumber: "0006 / GRT" });
    await setCompletePercent(d, 100);
    t.actual(`${say(a)} || ${say(b)} | ${b.flags[0].detail}`);
    expect(flags(a)).toEqual(["agent.licence_not_confirmed 30"]);
    expect(flags(b)).toEqual(["agent.no_licence (hard)"]);
    expect([a.verdict!.level, b.verdict!.level, b.verdict!.points]).toEqual(["caution", "danger", 100]);
    for (const r of [a, b]) { expect(r.flags[0].detail).toContain(`"0006 / GRT"`); expect(page(r)('[data-testid="flag"]').length).toBeLessThanOrEqual(1); }
    expect(b.notice).toBeNull();
  });
  tc({ id: "CT-FL2-07", req: ["FR-41", "FR-42", "FR-43"], level: "Component", technique: "Decision table", title: "the complaint draft and the evidence pack on an incomplete list, and on a complete one", input: "the live-test offer (invented agent) with Rs 500,000 asked in cash without a receipt (Danger by points); list not complete, then taken as complete", expected: "not complete: no draft, with the explanation that the stored licence list is not complete; the pack is made; complete: the FIA draft, and its text names the finding \"No licence was found for this agent\" once" }, async (t) => {
    const o = offer({ ...GENUINE, permissionNumber: null, amountAsked: 500000, paymentRoute: "cash_no_receipt" });
    const own = { key: newOwnerKey(), accountId: null };
    const a = await draftForCheck(d, "visitor", o, own, [], NOW, TODAY);
    const packA = await packForCheck(d, "visitor", o, own, [], NOW, TODAY);
    await treatListsAsComplete(d);
    const b = await draftForCheck(d, "visitor", o, own, [], NOW, TODAY);
    const packB = await packForCheck(d, "visitor", o, own, [], NOW, TODAY);
    await setCompletePercent(d, 100);
    const textB = "text" in b && typeof b.text === "string" ? b.text : JSON.stringify(b);
    t.actual(`not complete: ${JSON.stringify(a).slice(0, 420)} | pack ${packA.ok ? `${packA.bytes.length} bytes` : packA.message} || complete: ${textB.slice(0, 200).replace(/\s+/g, " ")}... | pack ${packB.ok ? `${packB.bytes.length} bytes` : packB.message}`);
    expect(JSON.stringify(a)).toContain("does not hold the whole of the Bureau");
    expect(JSON.stringify(a)).not.toMatch(/Federal Investigation Agency \(FIA\)\\n|fia_unlicensed/);
    expect(JSON.stringify(b)).toMatch(/fia/i);
    expect((JSON.stringify(b).match(/No licence was found for this agent/g) ?? []).length).toBeGreaterThanOrEqual(1);
    expect(JSON.stringify(b)).not.toContain("No licence found with this number");
    expect([packA.ok, packB.ok]).toEqual([true, true]);
  });
  tc({ id: "CT-FL2-08", req: ["NFR-18", "FR-44"], level: "Component", technique: "Requirements-based", title: "a saved case keeps the coverage figures it was decided on, and gives the same verdict again after the list has grown", input: "the live-test offer (invented agent) saved while the list is 4 of 5; then the 5th licence imported (5 of 5, complete); the case worked out again from what it stored; the same offer checked afresh", expected: "the stored case: Caution, \"4 of the 5\", worked out again exactly the same; the fresh check: no \"could not be confirmed\" reason any more" }, async (t) => {
    const w = await makeAccount(d, "worker");
    const saved = await saveCase(d, "worker", w, offer(GENUINE), { key: newOwnerKey(), accountId: w.id }, [], NOW, TODAY);
    if (!saved.ok) throw new Error(JSON.stringify(saved));
    await imp(d, [licPage("licences-2.html", [L5], 5)], "2026-12-02");
    const stored = (await getCase(d, "worker", w, saved.caseId))!;
    const again = await reproduceCase(stored);
    const fresh = await check(d, GENUINE);
    const kept = stored.dataUsed.find((x) => x.ask === "sourceDates")!.answer as { source: string; stored: number; statedTotal: number }[];
    t.actual(`stored: ${say(stored.result)}; figures kept with the case: ${JSON.stringify(kept)}; worked out again the same: ${again.same} || fresh check now: ${say(fresh)}`);
    expect(again.same).toBe(true);
    expect(again.again.verdict!.level).toBe("caution");
    expect(kept.find((x) => x.source === "licence_list")).toMatchObject({ stored: 4, statedTotal: 5, completePercent: 100 });
    expect(flags(fresh).filter((x) => x.startsWith("agent."))).toEqual([]);
    expect(fresh.notice).toBeNull();
  });
  tc({ id: "CT-FL2-09", req: ["FR-28", "FR-07"], level: "Component", technique: "State transition", title: "importing the rest of the list brings the hard rule back", input: "after the list became complete above (5 of 5): licence \"0006 / GRT\" (on no page) checked", expected: "Danger by the hard rule \"No licence was found for this agent\"; no notice; the result does not speak of an incomplete list" }, async (t) => {
    const r = await check(d, { licenceNumber: "0006 / GRT" });
    const c = (await cov(d)).licence_list;
    t.actual(`${c.text} | ${say(r)}`);
    expect(c.coverage.complete).toBe(true);
    expect(flags(r)).toEqual(["agent.no_licence (hard)"]);
    expect(r.verdict).toMatchObject({ level: "danger", decidedBy: "hard_rule" });
    expect(r.notice).toBeNull();
    expect(page(r)('[data-testid="coverage-notice"]')).toHaveLength(0);
  });
});

describe("FL2: lists whose total is not known, and a database that had data before migration 0007 (problem 2b, 2j)", () => {
  tc({ id: "CT-FL2-10", req: ["FR-28", "NFR-13"], level: "Component", technique: "Requirements-based", title: "migration 0007 on a database that already holds licences, job lines and import records", input: "migrations 0001 to 0006 applied; 1 licence, 1 job line, 4 import records written as the earlier program wrote them (accepted licence page; accepted jobs page; rejected \"Wrong kind of file\" recorded under the licence list; rejected licence page with a column missing); then every later migration applied", expected: "0007 applies; nothing removed; stated total empty on all four records; only the \"Wrong kind of file\" record is relabelled not_recognised; coverage: 1 licence and 1 job line stored, total not known, not complete; a check for an unknown licence number gives Caution, not Danger, and says the total is not known" }, async (t) => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "a1-mig-"));
    const all = fs.readdirSync(migrationsDir()).filter((f) => f.endsWith(".sql")).sort();
    for (const f of all.filter((x) => x < "0007")) fs.copyFileSync(path.join(migrationsDir(), f), path.join(tmp, f));
    const d = await openPglite();
    const first = await migrate(d, tmp);
    await d.exec(`
      insert into import_record (upload_id, source, collection_date, file_name, admin_name, outcome, reject_reason, rows_read, rows_added) values
        ('u1', 'licence_list', '2026-12-01', 'licences.html', 'admin@example.test', 'accepted', null, 1, 1),
        ('u1', 'foreign_jobs', '2026-12-01', 'jobs.html', 'admin@example.test', 'accepted', null, 1, 1),
        ('u2', 'licence_list', '2026-12-06', 'notes.txt', 'admin@example.test', 'rejected', 'Wrong kind of file: this is not a saved web page. Save the Bureau page with Ctrl+S as "Webpage, HTML only" and upload that file.', 0, 0),
        ('u2', 'licence_list', '2026-12-06', 'missing-status-column.html', 'admin@example.test', 'rejected', 'Expected columns missing: Status.', 0, 0);
      insert into licence (licence_number, zone_code, title, title_norm, status, expiry_date, collection_date, first_import_id, last_import_id) values (9101, 'PWR', 'Zarfin Gulf Overseas Services', 'zarfin gulf overseas services', 'Valid', '2028-12-31', '2026-12-01', 1, 1);`);
    await d.exec("insert into foreign_job (permission_number, job_key, collection_date, first_import_id, last_import_id) values ('8800001', '8800001|test', '2026-12-01', 2, 2)");
    for (const f of all.filter((x) => x >= "0007")) fs.copyFileSync(path.join(migrationsDir(), f), path.join(tmp, f));
    const second = await migrate(d, tmp);
    const records = await d.query<{ file_name: string; source: string; stated_total: number | null }>("select file_name, source, stated_total from import_record order by id");
    const figures = await coverageFigures(d);
    const r = await checkOffer(d, "visitor", offer({ licenceNumber: "0006 / GRT" }), TODAY);
    const licences = (await d.query<{ n: number }>("select count(*)::int as n from licence"))[0].n;
    t.actual(`first ${first.length} migrations, then ${second.join(", ")}; licences ${licences}; records ${records.map((x) => `${x.file_name}: ${x.source}, total ${x.stated_total}`).join("; ")}; figures ${JSON.stringify(figures)}; check: ${say(r)} | ${r.flags[0]?.detail}`);
    expect(first).toHaveLength(6);
    expect(second[0]).toBe("0007_fix_live_coverage.sql");
    expect(licences).toBe(1);
    expect(records.map((x) => [x.file_name, x.source, x.stated_total])).toEqual([["licences.html", "licence_list", null], ["jobs.html", "foreign_jobs", null], ["notes.txt", "not_recognised", null], ["missing-status-column.html", "licence_list", null]]);
    expect(figures.find((f) => f.source === "licence_list")).toMatchObject({ stored: 1, statedTotal: null, completePercent: 100 });
    expect(figures.find((f) => f.source === "foreign_jobs")).toMatchObject({ stored: 1, statedTotal: null, completePercent: 100 });
    expect((await d.query<{ n: number }>("select count(*)::int as n from foreign_job"))[0].n).toBe(1);
    expect(r.verdict!.level).toBe("caution");
    expect(flags(r)).toEqual(["agent.licence_not_confirmed 30"]);
    expect(r.flags[0].detail).toContain("This system holds 1 licence and does not know how many the Bureau's list of licensed overseas employment promoters has in all");
    // Running the migrations again changes nothing.
    expect(await migrate(d, tmp)).toEqual([]);
    await d.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });
  tc({ id: "CT-FL2-11", req: ["FR-28", "FR-06"], level: "Component", technique: "State transition", title: "total not known becomes known by uploading any one page again", input: "a list imported from a page with no \"Showing ...\" line (2 licences); then one page with the line uploaded again (same 2 licences, total 2)", expected: "before: \"total is not known\", unknown licence number gives Caution; after: 2 of 2, complete, the same check gives Danger by the hard rule; even with the percentage at 0 an unknown total is not complete" }, async (t) => {
    const d = await open();
    await imp(d, [licPage("no-line.html", [L1, L2], null)]);
    const a = (await cov(d)).licence_list; const ra = await check(d, { licenceNumber: "0006 / GRT" });
    await treatListsAsComplete(d); const zero = (await cov(d)).licence_list.coverage.complete; await setCompletePercent(d, 100);
    await imp(d, [licPage("with-line.html", [L1, L2], 2)], "2026-12-02");
    const b = (await cov(d)).licence_list; const rb = await check(d, { licenceNumber: "0006 / GRT" });
    t.actual(`${a.text} -> ${say(ra)} | at 0%: ${zero ? "complete" : "not complete"} || ${b.text} -> ${say(rb)}`);
    expect(a.text).toBe("Licence list: 2 stored; the Bureau's total is not known. Upload a saved page of this list again to learn it.");
    expect([ra.verdict!.level, zero, b.coverage.complete, rb.verdict!.level, rb.verdict!.decidedBy]).toEqual(["caution", false, true, "danger", "hard_rule"]);
    await d.close();
  });
  tc({ id: "CT-FL2-12", req: ["FR-06"], level: "Component", technique: "Boundary value analysis", title: "nothing imported yet", input: "a fresh database; the admin's coverage; a check", expected: "both lists: 0 stored, total not known; the check is not run for lack of data, as before" }, async (t) => {
    const d = await open();
    const c = await cov(d);
    const r = await check(d, { licenceNumber: "0006 / GRT" });
    t.actual(`${c.licence_list.text} | ${c.foreign_jobs.text} | check ran: ${r.ran}`);
    expect(c.licence_list.coverage).toMatchObject({ stored: 0, statedTotal: null, complete: false });
    expect(c.foreign_jobs.text).toBe("Foreign jobs list: 0 stored; the Bureau's total is not known. Upload a saved page of this list again to learn it.");
    expect(r.ran).toBe(false);
    await d.close();
  });
  tc({ id: "CT-FL2-13", req: ["FR-10"], level: "Component", technique: "Decision table", title: "the coverage of the lists is for those who may read import records", input: "listCoverage asked as visitor, worker, returnee, moderator, analyst, admin", expected: "allowed for the same roles as the import records; refused for the others" }, async (t) => {
    const d = await open();
    const got: string[] = [];
    for (const role of ["visitor", "worker", "returnee", "moderator", "analyst", "admin"] as const) {
      const a = await listCoverage(d, role).then(() => "allowed", () => "refused");
      const b = await listImportRecords(d, role).then(() => "allowed", () => "refused");
      got.push(`${role}: ${a}`);
      expect(a).toBe(b);
    }
    t.actual(got.join(", "));
    expect(got).toContain("admin: allowed");
    expect(got).toContain("visitor: refused");
    await d.close();
  });
});

describe("FL2: database queries of one check (problem 2j)", () => {
  tc({ id: "NFR-FL2-01", req: ["NFR-01", "NFR-09"], level: "Component", technique: "Boundary value analysis", title: "the coverage figures cost no extra query", input: "queries counted for three offers on lists that are not complete: (a) every field, licence and permission stored; (b) licence number and permission number not stored, name given; (c) direct offer", expected: "the figures come with the first query of the check (the list dates): at most 14 for an offer through an agent and 7 for a direct one, the limits of case CT-DN-05" }, async (t) => {
    const d = await open();
    await imp(d, [licPage("licences-1.html", [L1, L2, L3, L4], 5), jobsPage("jobs-1.html", [J1, J5, J2], 4)]);
    const c = countingDb(d);
    const n: number[] = [];
    for (const o of [
      { licenceNumber: "9101/PWR", agentName: L1.title, phone: "091-9000111", officeCity: "Peshawar", destinationCountry: "Saudi Arabia", jobTitle: "Truck Driver", promisedSalary: 1500, amountAsked: 22200, paymentRoute: "company_account", permissionNumber: "8800001", district: "Peshawar" },
      { ...GENUINE, licenceNumber: "9199/KAR", permissionNumber: "8809999" },
      { offerType: "direct", destinationCountry: "Qatar", jobTitle: "Cook", amountAsked: 9200, paymentRoute: "company_account", district: "Peshawar" },
    ] as Partial<Offer>[]) { c.reset(); await checkOffer(c.db, "visitor", offer(o), TODAY); n.push(c.count()); }
    c.reset(); await newestCollectionDates(c.db); const dates = c.count();
    t.actual(`queries: (a) ${n[0]}, (b) ${n[1]}, (c) ${n[2]}; the list dates with the coverage figures: ${dates} query`);
    expect(dates).toBe(1);
    expect(n[0]).toBeLessThanOrEqual(14); expect(n[1]).toBeLessThanOrEqual(14); expect(n[2]).toBeLessThanOrEqual(7);
    await d.close();
  });
});

describe("FL5c: a file whose kind cannot be known (problem 5c)", () => {
  let d: Db;
  beforeAll(async () => { d = await open(); });
  afterAll(async () => { await d.close(); });
  const junk: ImportFile[] = [
    { name: "notes.txt", bytes: bytes("Licence list saved on Monday.\nCall the office about page 12.\n") },
    { name: "empty.html", bytes: new Uint8Array(0) },
    { name: "photo.png", bytes: new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) },
    { name: "news-site.html", bytes: bytes("<!DOCTYPE html><html><body><h1>Evening news</h1><p>Weather for tomorrow.</p></body></html>") },
  ];
  tc({ id: "CT-FL5c-01", req: ["FR-02", "FR-06"], level: "Component", technique: "Equivalence partitioning", title: "a text file, an empty file, a picture and a page of another website are recorded as \"Not recognised\"", input: "one upload of notes.txt, empty.html, photo.png, news-site.html", expected: "all four rejected with their reasons; the summary and the import records give the list as not_recognised, shown as \"Not recognised\"; none is recorded under the licence list" }, async (t) => {
    const res = await imp(d, junk);
    const records = await listImportRecords(d, "admin");
    t.actual(`${res.files.map((f) => `${f.fileName}: ${f.source}, ${f.outcome} (${f.reason})`).join("; ")} | shown as: ${[...new Set(records.map((r) => RECORD_SOURCE_LABELS[r.source]))].join(", ")}`);
    expect(res.files.map((f) => [f.source, f.outcome])).toEqual(junk.map(() => ["not_recognised", "rejected"]));
    for (const f of res.files) expect(f.reason).toBeTruthy();
    expect(records.map((r) => RECORD_SOURCE_LABELS[r.source])).toEqual(junk.map(() => "Not recognised"));
  });
  tc({ id: "CT-FL5c-02", req: ["FR-02", "FR-20"], level: "Component", technique: "Equivalence partitioning", title: "a page that IS known keeps its list when it is rejected", input: "a licence page with the Status column missing; a foreign jobs page with no rows", expected: "rejected and recorded under \"Licence list\" and \"Foreign jobs\"" }, async (t) => {
    const cols = ["Licence No.", "Proprietor Name", "Licence Title", "Expiry Date", "OEP Head Office", "Branch Office(s)"];
    const res = await imp(d, [{ name: "missing-status.html", bytes: bytes(renderPage([renderRow(L1)], { columns: cols })) }, { name: "jobs-no-rows.html", bytes: bytes(renderJobsPage([])) }]);
    t.actual(res.files.map((f) => `${f.fileName}: ${RECORD_SOURCE_LABELS[f.source]}, ${f.outcome} (${f.reason})`).join("; "));
    expect(res.files.map((f) => [RECORD_SOURCE_LABELS[f.source], f.outcome])).toEqual([["Licence list", "rejected"], ["Foreign jobs", "rejected"]]);
  });
  tc({ id: "CT-FL5c-03", req: ["FR-06", "FR-17"], level: "Component", technique: "Requirements-based", title: "records that are not recognised, and rejected pages, count for nothing in the coverage or the list dates", input: "the database after the two uploads above (6 rejected files, nothing accepted)", expected: "both lists: 0 stored, total not known; no list date" }, async (t) => {
    const c = await cov(d);
    const dates = await newestCollectionDates(d);
    t.actual(`${c.licence_list.text} | ${c.foreign_jobs.text} | list dates: ${dates.length}`);
    expect([c.licence_list.coverage.stored, c.licence_list.coverage.statedTotal, c.foreign_jobs.coverage.stored, c.foreign_jobs.coverage.statedTotal]).toEqual([0, null, 0, null]);
    expect(dates).toEqual([]);
  });
  tc({ id: "CT-FL5c-04", req: ["NFR-13"], level: "Component", technique: "Guideline-based", title: "the database accepts only the three known labels", input: "an import record written directly with the source \"unknown\"", expected: "refused by the database" }, async (t) => {
    const got = await d.exec("insert into import_record (upload_id, source, collection_date, file_name, admin_name, outcome) values ('x', 'unknown', '2026-12-06', 'x', 'x', 'rejected')").then(() => "accepted", () => "refused");
    t.actual(got);
    expect(got).toBe("refused");
  });
});

// The owner's own saved Bureau pages: read where they are, never copied into the project.
const realLicences = process.env.REAL_SAMPLE_PATH;
const realJobs = process.env.REAL_JOBS_SAMPLE_PATH;
describe.skipIf(!realLicences || !realJobs)("FL2: the owner's saved Bureau pages (run only where REAL_SAMPLE_PATH and REAL_JOBS_SAMPLE_PATH are set)", () => {
  let d: Db;
  beforeAll(async () => {
    d = await open();
    await imp(d, [{ name: "licences-real.html", bytes: new Uint8Array(fs.readFileSync(realLicences!)) }, { name: "jobs-real.html", bytes: new Uint8Array(fs.readFileSync(realJobs!)) }]);
  });
  afterAll(async () => { await d.close(); });
  tc({ id: "CT-FL2-20", req: ["FR-01", "FR-19", "FR-06"], level: "Component", technique: "Requirements-based", title: "owner's saved pages: the stated totals are read, with the thousands comma", input: "the owner's saved licence page and foreign jobs page, imported as they are", expected: "licence list: 50 of 5,357 stored, not complete; foreign jobs list: 50 of 19,763 stored, not complete" }, async (t) => {
    const c = await cov(d);
    t.actual(`${c.licence_list.text} | ${c.foreign_jobs.text}`);
    expect(c.licence_list.coverage).toMatchObject({ stored: 50, statedTotal: 5357, complete: false });
    expect(c.foreign_jobs.coverage).toMatchObject({ statedTotal: 19763, complete: false });
    expect(c.licence_list.text).toMatch(/^Licence list: 50 of 5,357 stored \(less than 1%\)\. Not complete/);
    expect(c.foreign_jobs.text).toMatch(/^Foreign jobs list: \d+ of 19,763 stored \(less than 1%\)\. Not complete/);
  });
  tc({ id: "CT-FL2-21", req: ["FR-28", "FR-29", "FR-30"], level: "Component", technique: "Use-case / scenario", title: "owner's saved pages: the offer of the live test (case A-08b) is no longer Danger", input: "agent \"DMK Consultancy International\", licence \"3358/Karachi\", permission 4769138, Rs 22,200 into the company's bank account; the two saved pages imported", expected: "not Danger; no hard rule; the reason \"This agent's licence could not be confirmed\" and the notice at the top say \"50 of the 5,357 licences\"" }, async (t) => {
    const r = await check(d, { agentName: "DMK Consultancy International", licenceNumber: "3358/Karachi", permissionNumber: "4769138", amountAsked: 22200, paymentRoute: "company_account", destinationCountry: "Saudi Arabia" });
    t.actual(`${say(r)} | ${r.notice?.detail}`);
    expect(r.verdict!.level).not.toBe("danger");
    expect(r.flags.some((f) => f.hardRule)).toBe(false);
    expect(r.flags.find((f) => f.code === "agent.licence_not_confirmed")!.detail).toContain("50 of the 5,357 licences");
    expect(r.notice!.detail).toContain("50 of the 5,357 licences");
  });
});

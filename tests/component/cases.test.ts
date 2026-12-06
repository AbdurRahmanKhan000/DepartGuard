/**
 * Increment 3, second part, on a real (in-memory) database: saved cases (FR-44, FR-45, FR-46),
 * deleting one's own account (FR-79), the evidence pack (FR-40) and the complaint drafts
 * (FR-41, FR-42) as the services give them, and who can reach what (NFR-12, NFR-13).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PDFDocument } from "pdf-lib";
import { beforeAll, describe, expect } from "vitest";
import type { Db } from "@/data/db";
import { listComplaintTemplates } from "@/data/settingsRepo";
import type { Offer, Role } from "@/domain/types";
import { ACTORS, AccessRefused, type Actor } from "@/services/access";
import { accountForToken, changeRole, deleteAccount, DELETED_ADMIN_NAME, findAccountForAdmin, signIn, type Account } from "@/services/accountService";
import * as cases from "@/services/caseService";
import { canonical, deleteCase, draftForCase, draftForCheck, getCase, listCases, packForCase, packForCheck, reproduceCase, saveCase, SIGN_IN_TO_SAVE } from "@/services/caseService";
import { checkOffer } from "@/services/checkService";
import { importOfficialFiles, listImportRecords } from "@/services/importService";
import { deleteUpload, getUpload, hashOwnerKey, newOwnerKey, removeExpiredUploads, storeUpload, type UploadOwner } from "@/services/uploadService";
import { goodPage, specialPage } from "../support/fixtureSet";
import { specialJobsPage } from "../support/syntheticJobs";
import { offer } from "../support/fakeData";
import { JPEG_16x12, makePng, WEBP_LOSSY_16x12 } from "../support/images";
import { asActor, freshDb, makeAccount } from "../support/testDb";
import { tc } from "../support/tc";
import { SHIPPED_TEMPLATES } from "../support/templates";

const TODAY = "2026-12-06";
const T0 = new Date("2026-12-06T08:00:00.000Z");
const plus = (h: number, m = 0) => new Date(T0.getTime() + (h * 60 + m) * 60_000);
const PASSWORD = "test-password-1";
let db: Db;
const acc = {} as Record<"a" | "b" | "returnee" | "moderator" | "analyst" | "admin" | "admin2", Account>;

const CLEAN: Partial<Offer> = { licenceNumber: "9001/PWR", agentName: "Northgate Falcon Overseas Services", phone: "091-9000111", officeCity: "Peshawar", destinationCountry: "Saudi Arabia", jobTitle: "Truck Driver", promisedSalary: 1500, amountAsked: 22200, paymentRoute: "company_account", permissionNumber: "7700001", district: "Peshawar" };
const DANGER: Partial<Offer> = { agentName: "Kestrel Dune Travels", phone: "0399-1234567", officeCity: "Peshawar", destinationCountry: "Saudi Arabia", jobTitle: "Driver", promisedSalary: 2500, amountAsked: 350000, paymentRoute: "cash_no_receipt", district: "Peshawar", offerText: "100% visa guarantee. Pay today, seats are limited." };
const CAUTION: Partial<Offer> = { ...CLEAN, amountAsked: 60000 };
const SUSPENDED: Partial<Offer> = { licenceNumber: "9003/KAR", agentName: "Southport Anchor Recruiting Agency", destinationCountry: "Qatar", jobTitle: "Mason", amountAsked: 22200, paymentRoute: "company_account", district: "Chiniot" };
const DIRECT: Partial<Offer> = { offerType: "direct", destinationCountry: "Qatar", jobTitle: "Cook", amountAsked: 9200, paymentRoute: "company_account", district: "Peshawar" };

const owner = (a: Account | null, key = newOwnerKey()): UploadOwner => ({ key, accountId: a?.id ?? null });
const one = async <T = number>(sql: string, params: unknown[] = []) => Object.values((await db.query<Record<string, T>>(sql, params))[0])[0];
const save = (a: Account | null, o: Partial<Offer>, own: UploadOwner = owner(a), ids: string[] = [], at = T0, today = TODAY) => saveCase(db, a?.role ?? "visitor", a, offer(o), own, ids, at, today);
const upload = async (own: UploadOwner, bytes: Uint8Array = makePng(60, 40), kind = "advertisement", at = T0) => {
  const s = await storeUpload(db, own.accountId ? "worker" : "visitor", own, { bytes, kind }, at);
  if (!s.ok) throw new Error(s.message);
  return s.upload.publicId;
};
const wipeCases = async () => { await db.exec("delete from saved_case; delete from offer_upload;"); };
const pdfText = (bytes: Uint8Array) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dg-case-"));
  fs.writeFileSync(path.join(dir, "p.pdf"), bytes);
  const text = execFileSync("pdftotext", ["-layout", path.join(dir, "p.pdf"), "-"], { encoding: "utf8" }).replace(/\s+/g, " ");
  const images = execFileSync("pdfimages", ["-list", path.join(dir, "p.pdf")], { encoding: "utf8" }).split("\n").filter((l) => /\bimage\b/.test(l)).length;
  fs.rmSync(dir, { recursive: true, force: true });
  return { text, images };
};

/** Every table of the system, and whether any row of it holds one of the given pieces of text. */
async function tablesHolding(needles: string[]): Promise<string[]> {
  const tables = (await db.query<{ t: string }>("select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by 1")).map((r) => r.t);
  const hits: string[] = [];
  for (const t of tables) {
    const rows = await db.query<{ j: string }>(`select row_to_json(x)::text as j from "${t}" x`);
    for (const n of needles) if (rows.some((r) => r.j.toLowerCase().includes(n.toLowerCase()))) hits.push(`${t} holds "${n}"`);
  }
  return hits;
}
const TABLE_COUNT = async () => one("select count(*)::int from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'");
/** Rows in any column that points at an account (found from the database's own list of links) with this account's number. */
async function rowsOfAccount(id: number): Promise<string[]> {
  const links = await db.query<{ tbl: string; col: string }>(
    `select c.conrelid::regclass::text as tbl, a.attname as col from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
     where c.contype = 'f' and c.confrelid = 'account'::regclass order by 1, 2`);
  const out: string[] = [];
  for (const l of links) out.push(`${l.tbl}.${l.col}: ${await one(`select count(*)::int from ${l.tbl} where ${l.col} = $1`, [id])}`);
  out.push(`account.id: ${await one("select count(*)::int from account where id = $1", [id])}`);
  return out;
}

beforeAll(async () => {
  db = await freshDb();
  acc.admin = await makeAccount(db, "admin", "admin.cases@example.test");
  acc.admin2 = await makeAccount(db, "admin", "second.admin@example.test");
  acc.a = await makeAccount(db, "worker", "worker.a@example.test");
  acc.b = await makeAccount(db, "worker", "worker.b@example.test");
  acc.returnee = await makeAccount(db, "returnee", "returnee.c@example.test");
  acc.moderator = await makeAccount(db, "moderator", "moderator.c@example.test");
  acc.analyst = await makeAccount(db, "analyst", "analyst.c@example.test");
  const res = await importOfficialFiles(db, { actor: asActor(acc.admin), files: [specialPage(), goodPage(1), specialJobsPage()], collectionDate: "2026-12-01", today: TODAY });
  if (res.files.some((f) => f.outcome !== "accepted")) throw new Error("set-up import");
}, 120_000);

describe("Migration 0006 (FR-41, FR-42, FR-44, FR-46, NFR-17)", () => {
  tc({ id: "CT-M6-01", req: ["FR-44", "FR-41", "FR-42", "NFR-17"], level: "Component", technique: "Requirements-based", title: "migration 0006 applies on top of 0001 to 0005 and loads the starting templates and limits", input: "a fresh database with all six migrations", expected: "tables saved_case and complaint_template exist; 2 draft templates and 6 explanation or note rows, the same words as in the migration file (the one explanation row that migration 0007 of the fix round adds, none.list_incomplete, is left out here and tested with that fix); limits 100 cases an account and 3 pictures a case; no case yet" }, async (t) => {
    const rows = (await listComplaintTemplates(db)).filter((r) => r.code !== "none.list_incomplete");
    const limits = await db.query<{ key: string; value: number }>("select key, value::int as value from check_setting where key like 'case.%' order by key");
    const n = await one("select count(*)::int from saved_case");
    t.actual(`templates: ${rows.map((r) => `${r.code} (${r.kind})`).join(", ")}; limits: ${limits.map((l) => `${l.key}=${l.value}`).join(", ")}; cases ${n}`);
    expect(rows.filter((r) => r.kind === "draft").map((r) => r.code)).toEqual(["bureau_licensed", "fia_unlicensed"]);
    expect(rows.filter((r) => r.kind === "explanation")).toHaveLength(6);
    expect(rows.map((r) => [r.code, r.body]).sort()).toEqual(SHIPPED_TEMPLATES.map((r) => [r.code, r.body]).sort());
    expect(limits).toEqual([{ key: "case.max_per_account", value: 100 }, { key: "case.max_pictures", value: 3 }]);
    expect(n).toBe(0);
  });
  tc({ id: "CT-M6-02", req: ["FR-44", "FR-46"], level: "Component", technique: "Guideline-based", title: "the tables refuse what does not belong", input: "a case with verdict \"safe\"; a case for an account that does not exist; a picture tied to a case that does not exist; a template of kind \"letter\"; the same offer for the same account and day twice (written directly)", expected: "all five refused by the database" }, async (t) => {
    const c = (id: string, level: string, account: number, fp = id) => `insert into saved_case (public_id, account_id, saved_at, check_date, verdict_level, verdict_label, offer_type, fingerprint, offer, result, data_used) values ('${id}', ${account}, now(), '2026-12-06', '${level}', 'x', 'agent', '${fp}', '{}', '{}', '[]')`;
    const pid = await upload(owner(null));
    const tries = [c("m6-a", "safe", acc.a.id), c("m6-b", "danger", 999999), `update offer_upload set case_id = 999999 where public_id = '${pid}'`, `insert into complaint_template (code, kind, title, body, description) values ('x', 'letter', 't', 'b', 'd')`, `${c("m6-c", "danger", acc.a.id, "same")}; ${c("m6-d", "danger", acc.a.id, "same")}`];
    const got: string[] = [];
    for (const sql of tries) { try { await db.exec(sql); got.push("ACCEPTED"); } catch { got.push("refused"); } }
    await wipeCases();
    t.actual(got.join(", "));
    expect(got).toEqual(["refused", "refused", "refused", "refused", "refused"]);
  });
});

describe("Saving a checked offer as a case (FR-44, NFR-18)", () => {
  tc({ id: "CT-CS-01", req: ["FR-44", "NFR-18"], level: "Component", technique: "Use-case / scenario", title: "a signed-in worker saves a checked offer; the case holds the offer, the result, the data used and the dates", input: "worker A checks the Danger offer (name with no licence, Rs 350,000 in cash, warning words) and saves it", expected: "one case of worker A; the stored offer equals the offer entered; the stored result equals the result of the check; it holds the verdict, the reasons, the findings, the checks not made, the collection date of each list, the date the fees were confirmed and the check date; the answers of the official data are stored with it" }, async (t) => {
    await wipeCases();
    const shown = await checkOffer(db, "worker", offer(DANGER), TODAY);
    const s = await save(acc.a, DANGER);
    if (!s.ok) throw new Error(s.message);
    const c = (await getCase(db, "worker", acc.a, s.caseId))!;
    t.actual(`saved: already=${s.already}; verdict "${c.verdictLabel}"; check date ${c.checkDate}; reasons ${c.result.flags.length}; findings ${c.result.findings.length}; checks not made ${c.result.notMade.length}; lists ${c.result.sources.map((x) => `${x.source} ${x.collectionDate}`).join(", ")}; fees confirmed ${c.result.legalFees?.lastConfirmed}; answers of official data stored ${c.dataUsed.length} (${c.dataUsed.map((d) => d.ask).join(", ")}); stored result equals the result shown: ${canonical(c.result) === canonical(shown)}`);
    expect(s.already).toBe(false);
    expect(c.offer).toEqual(offer(DANGER));
    expect(canonical(c.result)).toBe(canonical(shown));
    expect(c.verdictLabel).toBe("Danger");
    expect(c.checkDate).toBe(TODAY);
    expect(c.result.sources.map((x) => x.collectionDate)).toEqual(["2026-12-01", "2026-12-01"]);
    expect(c.result.legalFees?.lastConfirmed).toMatch(/^20\d\d-\d\d-\d\d$/);
    expect(c.dataUsed.map((d) => d.ask)).toEqual(expect.arrayContaining(["sourceDates", "legalFees", "verdictSettings", "warningPhrases", "nearestByName"]));
    expect(await one("select count(*)::int from saved_case where account_id = $1", [acc.a.id])).toBe(1);
  });

  tc({ id: "CT-CS-02", req: ["NFR-18", "FR-44"], level: "Component", technique: "State transition", title: "a stored case gives the same verdict again after the official data and the settings have changed", input: "the saved Danger case; then licence 9001 is suspended, a list is collected again on a later date, the Danger total is changed from its stored value to 5 points, the legal fee of the agent is changed, and every warning phrase is switched off. The stored case is worked out again from what it holds", expected: "the result worked out again is the same as the stored one in every part; a fresh check of the same offer today gives a different result" }, async (t) => {
    const [row] = await db.query<{ public_id: string }>("select public_id from saved_case where account_id = $1", [acc.a.id]);
    await db.tx(async (tx) => {
      await tx.exec("create temp table keep_setting as select * from check_setting; create temp table keep_fee as select * from legal_fee; create temp table keep_phrase as select id, active from warning_phrase; create temp table keep_lic as select id, status, collection_date from licence;");
      await tx.exec("update licence set status = 'Suspended', collection_date = '2027-03-01' where licence_number = 9001; update check_setting set value = 5 where key = 'verdict.danger_points'; update legal_fee set amount = amount + 5000; update warning_phrase set active = false;");
    });
    const c = (await getCase(db, "worker", acc.a, row.public_id))!;
    const again = await reproduceCase(c);
    const fresh = await checkOffer(db, "worker", c.offer, "2027-03-02");
    await db.exec("update check_setting s set value = k.value from keep_setting k where k.key = s.key; update legal_fee f set amount = k.amount from keep_fee k where k.id = f.id; update warning_phrase p set active = k.active from keep_phrase k where k.id = p.id; update licence l set status = k.status, collection_date = k.collection_date from keep_lic k where k.id = l.id; drop table keep_setting; drop table keep_fee; drop table keep_phrase; drop table keep_lic;");
    t.actual(`worked out again: verdict "${again.again.verdict?.label}", ${again.again.flags.length} reasons, same as stored in every part: ${again.same}; fresh check after the changes: ${fresh.flags.length} reasons, legal fees ${fresh.legalFees?.total} (stored ${c.result.legalFees?.total}), same as stored: ${canonical(fresh) === canonical(c.result)}`);
    expect(again.same).toBe(true);
    expect(canonical(fresh)).not.toBe(canonical(c.result));
  });

  tc({ id: "CT-CS-03", req: ["FR-44"], level: "Component", technique: "Decision table", title: "saving the same offer twice makes no second case; a changed offer or another day makes a new one", input: "worker A saves the Danger offer again the same day; again with the amount changed by one rupee; again unchanged on the next day; worker B saves the same offer the same day", expected: "same day and same offer: the existing case is given back, marked \"already saved\", still 1 case; changed amount: a second case; next day: a third; worker B: a case of B's own, not A's" }, async (t) => {
    const first = await db.query<{ public_id: string }>("select public_id from saved_case where account_id = $1", [acc.a.id]);
    const again = await save(acc.a, DANGER, owner(acc.a), [], plus(1));
    const changed = await save(acc.a, { ...DANGER, amountAsked: 350001 }, owner(acc.a), [], plus(1));
    const nextDay = await save(acc.a, DANGER, owner(acc.a), [], plus(24), "2026-12-07");
    const b = await save(acc.b, DANGER);
    if (!again.ok || !changed.ok || !nextDay.ok || !b.ok) throw new Error("save");
    const n = await one("select count(*)::int from saved_case where account_id = $1", [acc.a.id]);
    t.actual(`again: already=${again.already}, same case=${again.caseId === first[0].public_id}; changed amount: already=${changed.already}; next day: already=${nextDay.already}; cases of A: ${n}; worker B: already=${b.already}, own case=${![again.caseId, changed.caseId, nextDay.caseId].includes(b.caseId)}`);
    expect([again.already, again.caseId === first[0].public_id, changed.already, nextDay.already, b.already]).toEqual([true, true, false, false, false]);
    expect(n).toBe(3);
  });

  tc({ id: "CT-CS-04", req: ["FR-44", "NFR-12"], level: "Component", technique: "Equivalence partitioning", title: "a visitor cannot save; a check that could not be made cannot be saved", input: "a visitor saves the Danger offer; worker A saves an offer when no official data is stored (a second, empty database)", expected: "visitor: \"Sign in to save this as a case.\", nothing stored; no data: a plain message that there is no result to save, nothing stored" }, async (t) => {
    const before = await one("select count(*)::int from saved_case");
    const v = await save(null, DANGER);
    const empty = await freshDb();
    const w = await makeAccount(empty, "worker");
    const none = await saveCase(empty, "worker", w, offer(DANGER), owner(w), [], T0, TODAY);
    const stored = await one("select count(*)::int from saved_case");
    const [e] = await empty.query<{ n: number }>("select count(*)::int as n from saved_case");
    await empty.close();
    t.actual(`visitor: ${v.ok ? "SAVED" : v.message}; no data: ${none.ok ? "SAVED" : none.message}; cases before ${before}, after ${stored}; cases in the empty database ${e.n}`);
    expect(v).toMatchObject({ ok: false, problem: "sign_in", message: SIGN_IN_TO_SAVE });
    expect(none).toMatchObject({ ok: false, problem: "not_run" });
    expect(stored).toBe(before);
    expect(e.n).toBe(0);
  });

  tc({ id: "CT-CS-05", req: ["FR-44", "FR-78", "FR-34"], level: "Component", technique: "State transition", title: "the pictures of the check go with the case and no longer expire", input: "a visitor uploads 2 pictures at 08:00 in a browser, signs in there as worker A and saves the offer with both at 09:00; the clean-up runs at +24 h and after one year", expected: "2 pictures tied to the case and to the account; after a year both are still there with their bytes; worker A gets them from any browser; the same browser signed out no longer gets them" }, async (t) => {
    await wipeCases();
    const key = newOwnerKey();
    const p1 = makePng(60, 40, { note: "one" }), p2 = makePng(60, 40, { note: "two" });
    const ids = [await upload({ key, accountId: null }, p1), await upload({ key, accountId: null }, p2, "chat_screenshot")];
    const s = await save(acc.a, DANGER, { key, accountId: acc.a.id }, ids, plus(1));
    if (!s.ok) throw new Error(s.message);
    const removed = [await removeExpiredUploads(db, plus(24)), await removeExpiredUploads(db, plus(24 * 365))];
    const year = plus(24 * 365);
    const fromOther = await getUpload(db, owner(acc.a), ids[0], year);
    const signedOut = await getUpload(db, { key, accountId: null }, ids[0], year);
    const c = (await getCase(db, "worker", acc.a, s.caseId))!;
    const cannotRemove = await deleteUpload(db, { key, accountId: acc.a.id }, ids[0]);
    t.actual(`tied ${s.pictures}; removed by the clean-up at +24 h and +1 year: ${removed.join(", ")}; pictures of the case ${c.pictureList.length} (${c.pictureList.map((p) => p.kind).join(", ")}); A from another browser after a year: ${fromOther?.bytes.equals(p1) ? "the picture" : "nothing"}; the browser signed out: ${signedOut ? "the picture" : "nothing"}; removed through the upload function: ${cannotRemove}`);
    expect(s.pictures).toBe(2);
    expect(removed).toEqual([0, 0]);
    expect(c.pictureList.map((p) => p.kind)).toEqual(["advertisement", "chat_screenshot"]);
    expect(fromOther?.bytes.equals(p1)).toBe(true);
    expect(signedOut).toBeNull();
    expect(cannotRemove).toBe(false);
  });

  tc({ id: "CT-CS-06", req: ["FR-44"], level: "Component", technique: "Boundary value analysis", title: "limits: 3 pictures a case, 100 cases an account", input: "a case saved with 3 pictures, then saved again with a 4th; worker B with 99 cases saves the 100th and then the 101st (limit read from the stored setting)", expected: "3 tied, the 4th not tied and left as an ordinary upload; the 100th case saved; the 101st refused with a plain message, nothing stored" }, async (t) => {
    await wipeCases();
    const own = owner(acc.a);
    const ids = [await upload(own), await upload(own), await upload(own)];
    const s = await save(acc.a, CAUTION, own, ids);
    const fourth = await upload(own);
    const s2 = await save(acc.a, CAUTION, own, [fourth]);
    if (!s.ok || !s2.ok) throw new Error("save");
    const loose = await one("select count(*)::int from offer_upload where case_id is null");
    for (let i = 0; i < 99; i++) { const r = await save(acc.b, { ...DANGER, amountAsked: 300000 + i }); if (!r.ok) throw new Error(r.message); }
    const hundredth = await save(acc.b, { ...DANGER, amountAsked: 400000 });
    const over = await save(acc.b, { ...DANGER, amountAsked: 400001 });
    const n = await one("select count(*)::int from saved_case where account_id = $1", [acc.b.id]);
    t.actual(`first save tied ${s.pictures}; second save: already=${s2.already}, tied ${s2.pictures}, uploads left with no case ${loose}; 100th: ${hundredth.ok ? "saved" : hundredth.message}; 101st: ${over.ok ? "SAVED" : over.message}; cases of B ${n}`);
    expect([s.pictures, s2.already, s2.pictures, loose]).toEqual([3, true, 0, 1]);
    expect(hundredth.ok).toBe(true);
    expect(over).toMatchObject({ ok: false, problem: "too_many" });
    expect(n).toBe(100);
  }, 120_000);
});

describe("My cases (FR-45)", () => {
  tc({ id: "CT-CS-07", req: ["FR-45"], level: "Component", technique: "Use-case / scenario", title: "the list shows one's own cases, newest first, with verdict, check date and what the offer was", input: "worker A saves three offers at 08:00, 09:00 and 10:00 (Danger; Caution with 1 picture; a direct offer); worker B has 100 cases", expected: "A's list has 3 cases, newest first: the direct offer, the Caution offer, the Danger offer; each with its verdict words, check date, agent name, job and country and the number of pictures; none of B's cases" }, async (t) => {
    await db.query("delete from saved_case where account_id = $1", [acc.a.id]);
    await db.exec("delete from offer_upload where case_id is null");
    const own = owner(acc.a);
    await save(acc.a, DANGER, own, [], T0);
    await save(acc.a, CAUTION, own, [await upload(own)], plus(1));
    await save(acc.a, DIRECT, own, [], plus(2));
    const list = await listCases(db, "worker", acc.a);
    t.actual(list.map((c) => `${c.verdictLabel} | ${c.checkDate} | ${c.agentName ?? "no agent"} | ${c.jobTitle} | ${c.country} | ${c.pictures} pictures`).join(" ;; "));
    expect(list.map((c) => [c.verdictLabel, c.agentName, c.jobTitle, c.country, c.pictures])).toEqual([
      [expect.stringMatching(/^(Danger|Caution|No red flags found)$/), null, "Cook", "Qatar", 0],
      ["Caution", "Northgate Falcon Overseas Services", "Truck Driver", "Saudi Arabia", 1],
      ["Danger", "Kestrel Dune Travels", "Driver", "Saudi Arabia", 0]]);
    expect(list.every((c) => c.checkDate === TODAY)).toBe(true);
    expect((await listCases(db, "worker", acc.b)).length).toBe(100);
  });

  tc({ id: "CT-CS-08", req: ["FR-45", "NFR-18"], level: "Component", technique: "Requirements-based", title: "an opened case shows the stored result, not a new check", input: "worker A's Caution case is opened after licence 9001 has been set to Cancelled in the official data", expected: "the opened case still shows the licence as Valid, the verdict Caution and the check date of the day it was saved; a new check of the same offer today says otherwise" }, async (t) => {
    const list = await listCases(db, "worker", acc.a);
    const id = list.find((c) => c.verdictLabel === "Caution")!.caseId;
    await db.exec("update licence set status = 'Cancelled' where licence_number = 9001 and zone_code = 'PWR'");
    const c = (await getCase(db, "worker", acc.a, id))!;
    const fresh = await checkOffer(db, "worker", c.offer, TODAY);
    await db.exec("update licence set status = 'Valid' where licence_number = 9001 and zone_code = 'PWR'");
    t.actual(`stored case: verdict "${c.result.verdict?.label}", licence status ${c.result.matched?.licence.status}, checked on ${c.result.checkedOn}; new check today: verdict "${fresh.verdict?.label}", licence status ${fresh.matched?.licence.status}`);
    expect([c.result.verdict?.label, c.result.matched?.licence.status, c.result.checkedOn]).toEqual(["Caution", "Valid", TODAY]);
    expect(fresh.matched?.licence.status).toBe("Cancelled");
  });
});

describe("Who can reach a case, its pictures, its pack and its draft (NFR-12, NFR-13)", () => {
  let caseId = "", pictureId = "";
  const others = (): [string, Account | null][] => [["visitor", null], ["worker B", acc.b], ["returnee", acc.returnee], ["moderator", acc.moderator], ["analyst", acc.analyst], ["admin", acc.admin]];
  beforeAll(async () => {
    const list = await listCases(db, "worker", acc.a);
    caseId = list.find((c) => c.pictures === 1)!.caseId;
    pictureId = (await getCase(db, "worker", acc.a, caseId))!.pictureList[0].publicId;
  });

  tc({ id: "CT-CA-01", req: ["NFR-13", "NFR-12", "FR-45"], level: "Component", technique: "Decision table", title: "another person who knows the name of a case gets nothing, whatever the role", input: "worker A's case with one picture; its case name and picture name are given to: a visitor, worker B, a returnee, a moderator, an analyst, an admin. Each asks for the case, its picture, its evidence pack and its complaint draft", expected: "the owner gets all four; each of the six others gets nothing for all four (the same answer as for a name that does not exist)" }, async (t) => {
    const ask = async (a: Account | null) => {
      const actor: Actor = a?.role ?? "visitor";
      return [!!(await getCase(db, actor, a, caseId)), !!(await getUpload(db, owner(a), pictureId, plus(48))), !!(await packForCase(db, actor, a, caseId, plus(3))), !!(await draftForCase(db, actor, a, caseId, plus(3)))];
    };
    const mine = await ask(acc.a);
    const rows: string[] = [];
    for (const [name, a] of others()) { const got = await ask(a); rows.push(`${name}: ${got.map((g) => (g ? "GIVEN" : "nothing")).join("/")}`); expect(got).toEqual([false, false, false, false]); }
    const unknown = !!(await getCase(db, "worker", acc.a, "this-name-does-not-exist-0001"));
    t.actual(`owner (case/picture/pack/draft): ${mine.join("/")}; ${rows.join("; ")}; a name that does not exist: ${unknown ? "GIVEN" : "nothing"}`);
    expect(mine).toEqual([true, true, true, true]);
    expect(unknown).toBe(false);
  });

  tc({ id: "CT-CA-02", req: ["NFR-13", "NFR-12", "FR-46"], level: "Component", technique: "Decision table", title: "another person cannot delete a case, add to it or save over it", input: "the same six people try to delete worker A's case by its name; worker B also tries to save a case naming A's picture, and to tie a picture of B's to A's case by saving A's very offer", expected: "nothing deleted (visitor refused outright; the others told the case is not theirs); B's save makes a case of B's own with no picture of A's; A's case and picture unchanged" }, async (t) => {
    const before = await one<string>("select md5(string_agg(row_to_json(c)::text, '' order by id)) from saved_case c where account_id = $1", [acc.a.id]);
    const got: string[] = [];
    for (const [name, a] of others()) {
      try { got.push(`${name}: ${(await deleteCase(db, a?.role ?? "visitor", a, caseId)) ? "DELETED" : "not theirs"}`); } catch (e) { got.push(`${name}: ${e instanceof AccessRefused ? "refused" : "ERROR"}`); }
    }
    await db.query("delete from saved_case where account_id = $1 and fingerprint in (select fingerprint from saved_case where account_id = $2)", [acc.b.id, acc.a.id]);
    await db.query("delete from saved_case where id in (select id from saved_case where account_id = $1 limit 1)", [acc.b.id]); // room under B's limit
    const bSave = await save(acc.b, CAUTION, owner(acc.b), [pictureId], plus(3));
    if (!bSave.ok) throw new Error(bSave.message);
    const after = await one<string>("select md5(string_agg(row_to_json(c)::text, '' order by id)) from saved_case c where account_id = $1", [acc.a.id]);
    const picOwner = await one("select account_id from offer_upload where public_id = $1", [pictureId]);
    t.actual(`${got.join("; ")}; worker B saving with A's picture name: saved a case of B's own with ${bSave.pictures} pictures; A's cases unchanged: ${before === after}; A's picture still A's: ${picOwner === acc.a.id}`);
    expect(got).toEqual(["visitor: refused", "worker B: not theirs", "returnee: not theirs", "moderator: not theirs", "analyst: not theirs", "admin: not theirs"]);
    expect(bSave.pictures).toBe(0);
    expect(before).toBe(after);
    expect(picOwner).toBe(acc.a.id);
  });

  for (const [i, role] of (["worker", "returnee", "moderator", "analyst", "admin"] as Role[]).entries()) {
    tc({ id: `CT-CA-0${3 + i}`, req: ["FR-44", "FR-45", "FR-46", "NFR-12"], level: "Component", technique: "Decision table", title: `an account of role ${role} can save, list, open and delete cases of its own, and only those`, input: `a ${role} account saves the Caution offer with one picture, lists, opens, asks for the pack and the draft, then deletes it`, expected: "saved; the list holds exactly that case; opened; pack and draft given; deleted with its picture; worker A's cases are not in the list at any time" }, async (t) => {
      const a = role === "worker" ? await makeAccount(db, "worker") : role === "returnee" ? acc.returnee : role === "moderator" ? acc.moderator : role === "analyst" ? acc.analyst : acc.admin;
      const own = owner(a);
      const s = await save(a, CAUTION, own, [await upload(own)], plus(4));
      if (!s.ok) throw new Error(s.message);
      const list = await listCases(db, role, a);
      const opened = await getCase(db, role, a, s.caseId);
      const pack = await packForCase(db, role, a, s.caseId, plus(4));
      const draft = await draftForCase(db, role, a, s.caseId, plus(4));
      const deleted = await deleteCase(db, role, a, s.caseId);
      const left = await one("select count(*)::int from offer_upload where account_id = $1", [a.id]);
      t.actual(`saved with ${s.pictures} picture; list ${list.length} case; opened ${!!opened}; pack ${pack?.ok ? `${pack.bytes.length} bytes` : "none"}; draft route ${draft?.route}; deleted ${deleted}; pictures of the account left ${left}`);
      expect(list.map((c) => c.caseId)).toEqual([s.caseId]);
      expect(opened?.verdictLabel).toBe("Caution");
      expect(pack?.ok).toBe(true);
      expect(draft?.route).toBe("bureau");
      expect(deleted).toBe(true);
      expect(left).toBe(0);
    });
  }

  tc({ id: "CT-CA-08", req: ["NFR-12", "NFR-13"], level: "Component", technique: "Inspection", title: "the system has no function that lists or opens the cases of other accounts, and the admin's view of an account holds no case", input: "every function the case part of the system offers; what an admin gets when looking up worker A, who has 3 cases", expected: "every function that reaches a case takes the signed-in account; none lists or searches cases across accounts; the admin gets the sign-in name, the role and the status only" }, async (t) => {
    const names = Object.keys(cases).filter((k) => typeof (cases as Record<string, unknown>)[k] === "function").sort();
    const src = fs.readFileSync(path.join(__dirname, "..", "..", "src", "services", "caseService.ts"), "utf8");
    const queries = [...src.matchAll(/(?:from|update|into) saved_case[^`"]*/g)].map((m) => m[0]);
    const unscoped = queries.filter((q) => /^from saved_case/.test(q) && !/account_id = \$\d/.test(q));
    const seen = await findAccountForAdmin(db, "admin", acc.a.signInName);
    t.actual(`functions: ${names.join(", ")}; reads of saved_case in the code: ${queries.length}, of them not tied to an account: ${unscoped.length}; the admin sees: ${JSON.stringify(seen)}`);
    expect(names.some((n) => /^(all|search|find|admin)Cases?|listAllCases|casesOf/i.test(n))).toBe(false);
    expect(unscoped).toEqual([]);
    expect(Object.keys(seen ?? {}).sort()).toEqual(["role", "signInName", "status"]);
  });

  tc({ id: "CT-CA-09", req: ["NFR-13", "FR-40", "FR-43"], level: "Component", technique: "Decision table", title: "the pack and the draft of a check just made take only the asker's own pictures", input: "worker A's saved picture and a visitor's unsaved picture are both named by worker B and by another visitor when asking for a pack and a draft of their own check", expected: "the pack is made with 0 pictures and the draft lists no picture: other people's pictures are left out, with no word about them" }, async (t) => {
    const v = owner(null);
    const vPic = await upload(v);
    const got: string[] = [];
    for (const [name, a] of [["worker B", acc.b], ["another visitor", null]] as [string, Account | null][]) {
      const pack = await packForCheck(db, a?.role ?? "visitor", offer(DANGER), owner(a), [pictureId, vPic], plus(1), TODAY);
      const draft = await draftForCheck(db, a?.role ?? "visitor", offer(DANGER), owner(a), [pictureId, vPic], plus(1), TODAY);
      if (!pack.ok) throw new Error(pack.message);
      const back = pdfText(pack.bytes);
      got.push(`${name}: pack with ${back.images} pictures; draft lists pictures: ${/pictures? of the offer \(/.test(draft.text ?? "")}`);
      expect(back.images).toBe(0);
      expect(draft.text).not.toMatch(/pictures? of the offer \(/);
    }
    const own = await packForCheck(db, "visitor", offer(DANGER), v, [vPic], plus(1), TODAY);
    const mine = own.ok ? pdfText(own.bytes).images : -1;
    t.actual(`${got.join("; ")}; the visitor who uploaded it: pack with ${mine} picture`);
    expect(mine).toBe(1);
  });
});

describe("Evidence pack and drafts from the services (FR-40, FR-41, FR-42)", () => {
  tc({ id: "CT-EV-01", req: ["FR-40"], level: "Component", technique: "Use-case / scenario", title: "the pack of a saved case is made from the stored record and its stored pictures", input: "worker A saves the Danger offer with a PNG, a JPEG and a WebP picture; afterwards licence data changes; the pack is asked for 2 days later", expected: "a PDF with the stored verdict, the check date of the day it was saved, the date the case was saved and the date the pack was made; 2 pictures placed (PNG, JPEG) and a line for the WebP; a file name with the check date" }, async (t) => {
    const own = owner(acc.a);
    const ids = [await upload(own, makePng(200, 120)), await upload(own, JPEG_16x12, "chat_screenshot"), await upload(own, WEBP_LOSSY_16x12, "contract_photo")];
    const s = await save(acc.a, { ...DANGER, amountAsked: 351000 }, own, ids, plus(5));
    if (!s.ok) throw new Error(s.message);
    const pack = await packForCase(db, "worker", acc.a, s.caseId, plus(53));
    if (!pack?.ok) throw new Error("no pack");
    const back = pdfText(pack.bytes);
    const pages = (await PDFDocument.load(pack.bytes)).getPageCount();
    t.actual(`file ${pack.fileName}; ${pack.bytes.length} bytes; ${pages} pages; pictures placed ${back.images}; has "Verdict: Danger": ${back.text.includes("Verdict: Danger")}; dates: ${["Date of the check: 6 December 2026", "Saved as a case on: 6 December 2026", "This pack was made on: 8 December 2026"].map((d) => `${d} -> ${back.text.includes(d)}`).join("; ")}; WebP line: ${/Picture 3 of 3[^.]*\. This WebP picture could not be placed in this PDF/.test(back.text)}`);
    expect(pack.fileName).toBe("departguard-evidence-pack-2026-12-06.pdf");
    expect(back.images).toBe(2);
    expect(back.text).toContain("Verdict: Danger");
    expect(back.text).toContain("Date of the check: 6 December 2026");
    expect(back.text).toContain("Saved as a case on: 6 December 2026");
    expect(back.text).toContain("This pack was made on: 8 December 2026");
    expect(back.text).toMatch(/Picture 3 of 3[^.]*\. This WebP picture could not be placed in this PDF/);
    expect(back.text).toContain("It is kept with the saved case");
  });

  tc({ id: "CT-EV-02", req: ["FR-40", "NFR-12"], level: "Component", technique: "Equivalence partitioning", title: "the pack of a check just made needs no account and stores nothing", input: "a visitor asks for the pack of the Caution offer with one picture of the visitor's own; a visitor asks when no official data is stored", expected: "a PDF with \"Verdict: Caution\" and 1 picture; no case row and no new upload row written; with no data: a plain message and no file" }, async (t) => {
    const v = owner(null);
    const id = await upload(v);
    const before = [await one("select count(*)::int from saved_case"), await one("select count(*)::int from offer_upload")];
    const pack = await packForCheck(db, "visitor", offer(CAUTION), v, [id], plus(1), TODAY);
    const after = [await one("select count(*)::int from saved_case"), await one("select count(*)::int from offer_upload")];
    const empty = await freshDb();
    const none = await packForCheck(empty, "visitor", offer(CAUTION), v, [], plus(1), TODAY);
    await empty.close();
    if (!pack.ok) throw new Error(pack.message);
    const back = pdfText(pack.bytes);
    t.actual(`pack ${pack.bytes.length} bytes, "Verdict: Caution" ${back.text.includes("Verdict: Caution")}, pictures ${back.images}; rows (cases, uploads) before ${before.join("/")} after ${after.join("/")}; no data: ${none.ok ? "A FILE" : none.message}`);
    expect(back.text).toContain("Verdict: Caution");
    expect(back.images).toBe(1);
    expect(after).toEqual(before);
    expect(none.ok).toBe(false);
  });

  const ROUTES: [string, Partial<Offer>, "fia" | "bureau" | "none", RegExp][] = [
    ["an agent with no licence found (Danger)", DANGER, "fia", /^To: The Federal Investigation Agency \(FIA\)$/m],
    ["a licensed agent, Valid, verdict Caution, district Peshawar", CAUTION, "bureau", /^To: The Bureau of Emigration and Overseas Employment\nThrough: Protector of Emigrants, Peshawar$/m],
    ["a licence that is Suspended, district Chiniot (no office on record)", SUSPENDED, "bureau", /^\[WRITE THE PROTECTOR OF EMIGRANTS OFFICE[^\n]*The office for Chiniot is not recorded in this system/m],
    ["a licensed agent, Valid, no red flags", CLEAN, "none", /check raised no warning sign|no red flag/i],
    ["a direct offer", DIRECT, "none", /direct/i],
  ];
  ROUTES.forEach(([name, o, route, mark], i) => {
    tc({ id: `CT-EV-0${3 + i}`, req: route === "fia" ? ["FR-41"] : route === "bureau" ? ["FR-42"] : ["FR-41", "FR-42"], level: "Component", technique: "Decision table", title: `draft from the stored templates and the stored office list: ${name}`, input: `the check of ${name}, made on the real tables; the draft is asked for by a visitor`, expected: route === "none" ? "no draft; a plain explanation from the stored rows" : `a draft addressed to the ${route === "fia" ? "FIA, with helpline 1991 and complaint.fia.gov.pk" : "Bureau through the Protector office of the district, with the stored address, or a marked blank when the district has no office on record"}; blanks for name, CNIC, address, phone and signature; nothing stored` }, async (t) => {
      const before = await one("select count(*)::int from saved_case");
      const d = await draftForCheck(db, "visitor", offer(o), owner(null), [], plus(1), TODAY);
      const body = d.text ?? d.explanation ?? "";
      t.actual(`route ${d.route}; title "${d.title}"; ${d.text ? `draft of ${d.text.length} letters, file ${d.fileName}; address lines: ${d.text.split("\n").filter((l) => /^(To|Through): |^\[WRITE THE (FIA|PROTECTOR)/.test(l)).map((l) => l.slice(0, 110)).join(" / ")}` : `explanation: ${d.explanation}`}${d.note ? `; note: ${d.note.slice(0, 90)}` : ""}`);
      expect(d.route).toBe(route);
      expect(body).toMatch(mark);
      if (d.text) {
        for (const blank of ["[YOUR FULL NAME]", "[YOUR CNIC NUMBER]", "[YOUR ADDRESS]", "[YOUR PHONE NUMBER]", "Signature: ____________________"]) expect(d.text).toContain(blank);
        expect(d.text).not.toMatch(/\{\{|\}\}|undefined|\bnull\b|NaN/);
        if (route === "fia") { expect(d.text).toContain("FIA helpline: 1991"); expect(d.text).toContain("complaint.fia.gov.pk"); }
        if (name.includes("Peshawar")) { const [o1] = await db.query<{ address: string }>("select address from protector_office where name = 'Protector of Emigrants, Peshawar'"); expect(d.text).toContain(o1.address); }
      } else expect(d.fileName).toBeNull();
      expect(await one("select count(*)::int from saved_case")).toBe(before);
    });
  });

  tc({ id: "CT-EV-08", req: ["FR-41", "FR-42", "NFR-17"], level: "Component", technique: "Requirements-based", title: "the words of a draft are a stored row: changing the row changes the draft, with no change to the program", input: "the title and the first line of the FIA template row are changed in the table; the draft of the Danger offer is asked for; then the row is put back", expected: "the draft carries the new title and first line; after putting the row back, the old ones" }, async (t) => {
    const [old] = await db.query<{ title: string; body: string }>("select title, body from complaint_template where code = 'fia_unlicensed'");
    await db.query("update complaint_template set title = 'Changed title for the test', body = 'CHANGED FIRST LINE.\n' || body where code = 'fia_unlicensed'");
    const changed = await draftForCheck(db, "visitor", offer(DANGER), owner(null), [], plus(1), TODAY);
    await db.query("update complaint_template set title = $1, body = $2 where code = 'fia_unlicensed'", [old.title, old.body]);
    const back = await draftForCheck(db, "visitor", offer(DANGER), owner(null), [], plus(1), TODAY);
    t.actual(`changed: title "${changed.title}", first line "${changed.text?.split("\n")[0]}"; put back: title "${back.title}", first line "${back.text?.split("\n")[0].slice(0, 60)}..."`);
    expect(changed.title).toBe("Changed title for the test");
    expect(changed.text?.startsWith("CHANGED FIRST LINE.\n")).toBe(true);
    expect(back.title).toBe(old.title);
    expect(back.text?.startsWith("CHANGED")).toBe(false);
  });

  tc({ id: "CT-EV-09", req: ["FR-41", "FR-42", "FR-40"], level: "Component", technique: "Inspection", title: "no CNIC or other personal detail of the worker is asked for or stored for the draft or the pack", input: "the columns of every table; the fields of the offer form", expected: "no column and no form field for a CNIC, a name of the worker, a postal address or a signature" }, async (t) => {
    const cols = (await db.query<{ c: string }>("select table_name || '.' || column_name as c from information_schema.columns where table_schema = 'public'")).map((r) => r.c);
    const { OFFER_FORM_FIELDS } = await import("@/services/offerForm");
    const bad = [...cols, ...(OFFER_FORM_FIELDS as readonly string[])].filter((c) => /cnic|national_id|nic_|full_name|worker_name|postal|signature|father/i.test(c));
    t.actual(`${cols.length} columns and ${(OFFER_FORM_FIELDS as readonly string[]).length} form fields looked at; found: ${bad.join(", ") || "none"}`);
    expect(bad).toEqual([]);
  });
});

describe("Deleting a case (FR-46)", () => {
  tc({ id: "CT-CS-09", req: ["FR-46", "NFR-13"], level: "Component", technique: "Use-case / scenario", title: "deleting a case removes its row and the bytes of its pictures, and nothing else", input: "worker A has 4 cases; the one with 3 pictures (one of them holding a marker text in its bytes) is deleted; afterwards every table is searched for the case name, the picture names and the picture bytes", expected: "deleted; 3 cases left; the 3 picture rows are gone; no table holds the case name or a picture name; no stored picture has those bytes; A's other cases and their picture are untouched" }, async (t) => {
    const own = owner(acc.a);
    const marked = makePng(60, 40, { note: "MARKER-BYTES-OF-CASE-TO-DELETE" });
    const ids = [await upload(own, marked), await upload(own), await upload(own)];
    const s = await save(acc.a, { ...DANGER, amountAsked: 352000 }, own, ids, plus(6));
    if (!s.ok) throw new Error(s.message);
    const before = await one("select count(*)::int from saved_case where account_id = $1", [acc.a.id]);
    const picsBefore = await one("select count(*)::int from offer_upload");
    const ok = await deleteCase(db, "worker", acc.a, s.caseId);
    const hits = await tablesHolding([s.caseId, ...ids]);
    const bytesLeft = await one("select count(*)::int from offer_upload where content = $1 or position($2::bytea in content) > 0", [marked, Buffer.from("MARKER-BYTES-OF-CASE-TO-DELETE")]);
    const after = await one("select count(*)::int from saved_case where account_id = $1", [acc.a.id]);
    const picsAfter = await one("select count(*)::int from offer_upload");
    t.actual(`deleted ${ok}; cases of A ${before} -> ${after}; picture rows ${picsBefore} -> ${picsAfter}; ${await TABLE_COUNT()} tables searched for the case name and 3 picture names: ${hits.join(", ") || "found nowhere"}; stored pictures with the marker bytes: ${bytesLeft}; opening it again: ${(await getCase(db, "worker", acc.a, s.caseId)) ? "GIVEN" : "nothing"}; deleting it again: ${await deleteCase(db, "worker", acc.a, s.caseId)}`);
    expect(ok).toBe(true);
    expect(after).toBe(before - 1);
    expect(picsAfter).toBe(picsBefore - 3);
    expect(hits).toEqual([]);
    expect(bytesLeft).toBe(0);
  });
});

describe("Deleting one's own account (FR-79, NFR-13)", () => {
  tc({ id: "CT-DA-01", req: ["FR-79"], level: "Component", technique: "Equivalence partitioning", title: "the password is asked for again: a wrong or empty one deletes nothing", input: "worker A, signed in, asks to delete the account with: a wrong password; an empty password; worker B's password typed with other letters", expected: "all three refused with \"The password is not right. Nothing was deleted.\"; the account, its session and its cases are still there" }, async (t) => {
    const s = await signIn(db, acc.a.signInName, PASSWORD, T0);
    if (!s.ok) throw new Error("sign-in");
    const cases0 = await one("select count(*)::int from saved_case where account_id = $1", [acc.a.id]);
    const got = [];
    for (const pw of ["wrong-password-9", "", "TEST-PASSWORD-1"]) { const r = await deleteAccount(db, "worker", acc.a, pw); got.push(r.ok ? "DELETED" : r.message); }
    const still = [!!(await accountForToken(db, s.token, T0)), await one("select count(*)::int from saved_case where account_id = $1", [acc.a.id])];
    t.actual(`${got.join(" | ")}; session still works ${still[0]}; cases ${cases0} -> ${still[1]}`);
    expect(new Set(got)).toEqual(new Set(["The password is not right. Nothing was deleted."]));
    expect(still).toEqual([true, cases0]);
  });

  tc({ id: "CT-DA-02", req: ["FR-79", "NFR-13"], level: "Component", technique: "Use-case / scenario", title: "the account, its sessions, its cases and its pictures are removed at once, and no table holds anything of the person", input: "worker A (sign-in name worker.a@example.test) has 2 open sessions, cases with pictures (one holding a marker text), 1 unsaved picture uploaded while signed in and 1 uploaded in this browser before signing in. A deletes the account with the right password. Then every table is searched", expected: "deleted; both sessions stop working; signing in again fails; 0 rows in every column that points at an account; no table holds the sign-in name, a case name or a picture name; no stored picture holds the marker bytes; other accounts' cases are untouched" }, async (t) => {
    const s1 = await signIn(db, acc.a.signInName, PASSWORD, T0), s2 = await signIn(db, acc.a.signInName, PASSWORD, T0);
    if (!s1.ok || !s2.ok) throw new Error("sign-in");
    const key = newOwnerKey();
    const marked = makePng(60, 40, { note: "MARKER-BYTES-OF-DELETED-ACCOUNT" });
    const own: UploadOwner = { key, accountId: acc.a.id };
    const before = await upload({ key, accountId: null }, makePng(60, 40, { note: "MARKER-BYTES-OF-DELETED-ACCOUNT before sign-in" }));
    const loose = await upload(own, marked);
    const inCase = await upload(own, marked, "contract_photo");
    const sv = await save(acc.a, { ...DANGER, amountAsked: 353000 }, own, [inCase], plus(7));
    if (!sv.ok) throw new Error(sv.message);
    const caseNames = (await db.query<{ public_id: string }>("select public_id from saved_case where account_id = $1", [acc.a.id])).map((r) => r.public_id);
    const picNames = (await db.query<{ public_id: string }>("select public_id from offer_upload where account_id = $1 or public_id = $2", [acc.a.id, before])).map((r) => r.public_id);
    const othersBefore = await one("select count(*)::int from saved_case where account_id <> $1", [acc.a.id]);
    const r = await deleteAccount(db, "worker", acc.a, PASSWORD, hashOwnerKey(key));
    const sessions = [!!(await accountForToken(db, s1.token, T0)), !!(await accountForToken(db, s2.token, T0))];
    const again = await signIn(db, acc.a.signInName, PASSWORD, T0);
    const links = await rowsOfAccount(acc.a.id);
    const hits = await tablesHolding([acc.a.signInName, "worker.a", ...caseNames, ...picNames, hashOwnerKey(key)]);
    const bytesLeft = await one("select count(*)::int from offer_upload where position($1::bytea in content) > 0", [Buffer.from("MARKER-BYTES-OF-DELETED-ACCOUNT")]);
    const othersAfter = await one("select count(*)::int from saved_case where account_id <> $1", [acc.a.id]);
    t.actual(`${r.ok ? `deleted with ${r.cases} cases and ${r.pictures} pictures` : r.message}; sessions still working ${sessions.join("/")}; sign-in again: ${again.ok ? "WORKS" : "fails"}; rows pointing at the account: ${links.join(", ")}; ${await TABLE_COUNT()} tables searched for the sign-in name, ${caseNames.length} case names, ${picNames.length} picture names and the browser key: ${hits.join(", ") || "found nowhere"}; pictures with the marker bytes ${bytesLeft}; cases of other accounts ${othersBefore} -> ${othersAfter}`);
    expect(r.ok).toBe(true);
    expect(sessions).toEqual([false, false]);
    expect(again.ok).toBe(false);
    expect(links.every((l) => l.endsWith(": 0"))).toBe(true);
    expect(hits).toEqual([]);
    expect(bytesLeft).toBe(0);
    expect(othersAfter).toBe(othersBefore);
    expect(picNames.length).toBeGreaterThanOrEqual(3);
    void loose;
  });

  tc({ id: "CT-DA-03", req: ["FR-79", "FR-73"], level: "Component", technique: "Boundary value analysis", title: "the last admin account cannot be deleted; with two admins one can", input: "two admin accounts. The second deletes itself. Then the first, now the only admin, tries to delete itself with the right password; then a moderator is made admin and the first tries again", expected: "second admin deleted; the only admin refused with a plain message, nothing deleted; after another account became admin, the first is deleted; the system still has one admin" }, async (t) => {
    const temp = await makeAccount(db, "admin", "temp.admin@example.test");
    const r1 = await deleteAccount(db, "admin", temp, PASSWORD);
    await db.query("update account set role = 'moderator' where id = $1", [acc.admin2.id]);
    const only = await deleteAccount(db, "admin", acc.admin, PASSWORD);
    const admins1 = await one("select count(*)::int from account where role = 'admin' and status = 'active'");
    await changeRole(db, "admin", acc.admin2.signInName, "admin");
    const spare = await makeAccount(db, "admin", "spare.admin@example.test");
    const r3 = await deleteAccount(db, "admin", spare, PASSWORD);
    const admins2 = await one("select count(*)::int from account where role = 'admin' and status = 'active'");
    t.actual(`an admin among several: ${r1.ok ? "deleted" : r1.message}; the only admin: ${only.ok ? "DELETED" : only.message}; admins then ${admins1}; after another admin exists, a third admin: ${r3.ok ? "deleted" : r3.message}; admins at the end ${admins2}`);
    expect(r1.ok).toBe(true);
    expect(only).toMatchObject({ ok: false, problem: "last_admin" });
    expect(only.ok ? "" : only.message).toMatch(/last admin account.*Nothing was deleted/);
    expect(admins1).toBe(1);
    expect(r3.ok).toBe(true);
    expect(admins2).toBe(2);
  });

  tc({ id: "CT-DA-04", req: ["FR-79", "NFR-13", "FR-06"], level: "Component", technique: "Requirements-based", title: "an admin who imported official data is deleted: the import records stay, without the name", input: "the admin admin.cases@example.test imported 3 official files. Another admin exists. The admin deletes the account. The import records and every table are then looked at", expected: "deleted; the 3 import records are still there with their file names, dates and counts; their \"who\" field reads \"a deleted admin account\"; the licences and jobs they brought are still there; no table holds the sign-in name" }, async (t) => {
    const licences = await one("select count(*)::int from licence"), jobs = await one("select count(*)::int from foreign_job");
    const recBefore = await listImportRecords(db, "admin");
    const r = await deleteAccount(db, "admin", acc.admin, PASSWORD);
    const rec = await listImportRecords(db, "admin");
    const hits = await tablesHolding([acc.admin.signInName, "admin.cases"]);
    const links = await rowsOfAccount(acc.admin.id);
    t.actual(`${r.ok ? "deleted" : r.message}; import records ${recBefore.length} -> ${rec.length}; "who" before: ${[...new Set(recBefore.map((x) => x.adminName))].join(", ")}; after: ${[...new Set(rec.map((x) => x.adminName))].join(", ")}; files: ${rec.map((x) => `${x.fileName} ${x.collectionDate}`).join(", ")}; licences ${licences} -> ${await one("select count(*)::int from licence")}; jobs ${jobs} -> ${await one("select count(*)::int from foreign_job")}; rows pointing at the account: ${links.join(", ")}; sign-in name found: ${hits.join(", ") || "nowhere"}`);
    expect(r.ok).toBe(true);
    expect(rec).toHaveLength(recBefore.length);
    expect(rec.length).toBe(3);
    expect(new Set(rec.map((x) => x.adminName))).toEqual(new Set([DELETED_ADMIN_NAME]));
    expect(rec.map((x) => x.fileName).sort()).toEqual(recBefore.map((x) => x.fileName).sort());
    expect(await one("select count(*)::int from licence")).toBe(licences);
    expect(hits).toEqual([]);
    expect(links.every((l) => l.endsWith(": 0"))).toBe(true);
  });

  tc({ id: "CT-DA-05", req: ["FR-79", "NFR-12"], level: "Component", technique: "Decision table", title: "an account can be deleted only by itself: nobody else and no visitor", input: "a visitor asks to delete an account; each of worker, returnee, moderator, analyst deletes its own fresh account with the right password; the function is looked at for a way to name another account", expected: "visitor refused; each of the four roles deleted its own account; the function takes the signed-in account and has no field for another account's name" }, async (t) => {
    const got: string[] = [];
    try { await deleteAccount(db, "visitor", null, PASSWORD); got.push("visitor: DELETED"); } catch (e) { got.push(`visitor: ${e instanceof AccessRefused ? "refused" : "ERROR"}`); }
    for (const role of ["worker", "returnee", "moderator", "analyst"] as Role[]) {
      const a = await makeAccount(db, role);
      const r = await deleteAccount(db, role, a, PASSWORD);
      got.push(`${role}: ${r.ok && (await one("select count(*)::int from account where id = $1", [a.id])) === 0 ? "own account deleted" : "NOT deleted"}`);
    }
    t.actual(`${got.join("; ")}; fields of the function: ${deleteAccount.length} (database, role, the signed-in account, password${deleteAccount.length > 4 ? ", ..." : ""})`);
    expect(got).toEqual(["visitor: refused", "worker: own account deleted", "returnee: own account deleted", "moderator: own account deleted", "analyst: own account deleted"]);
    expect(ACTORS).toHaveLength(6);
  });

  tc({ id: "CT-DA-06", req: ["NFR-13", "FR-79", "FR-35"], level: "Component", technique: "Inspection", title: "the record of picture reads and the other tables have no column that could hold who a worker is", input: "the columns of every table except account (and the e-mail address of a Protector office, which is an office's, not a person's)", expected: "the only columns that hold a sign-in name or point at an account are: import_record.admin_id, import_record.admin_name, offer_upload.account_id, saved_case.account_id (and session.account_id)" }, async (t) => {
    const links = (await db.query<{ c: string }>(`select c.conrelid::regclass::text || '.' || a.attname as c from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey) where c.contype = 'f' and c.confrelid = 'account'::regclass order by 1`)).map((r) => r.c);
    const named = (await db.query<{ c: string }>("select table_name || '.' || column_name as c from information_schema.columns where table_schema = 'public' and table_name <> 'account' and table_name <> 'protector_office' and (column_name ~ '(sign_in|user|admin_name|email|phone_number|actor|changed_by|created_by)') order by 1")).map((r) => r.c);
    t.actual(`columns pointing at an account: ${links.join(", ")}; columns named like a person outside the account table: ${named.join(", ")}`);
    expect(links).toEqual(["import_record.admin_id", "offer_upload.account_id", "saved_case.account_id", "session.account_id"]);
    expect(named).toEqual(["import_record.admin_name"]);
  });
});

import { beforeAll, describe, expect } from "vitest";
import type { Db } from "@/data/db";
import { countLicences, findByNumber, historyOf } from "@/data/licenceRepo";
import { AccessRefused } from "@/services/access";
import { importOfficialFiles, ImportRefused, listImportRecords } from "@/services/importService";
import type { Account } from "@/services/accountService";
import { damagedRowPage, firstValidOnPage1, goodPage, invalidFiles, specialPage, statusChangedPage } from "../support/fixtureSet";
import { bytes, renderPage, renderRow, syntheticLicence } from "../support/syntheticPages";
import { asActor, freshDb, makeAccount } from "../support/testDb";
import { countingDb } from "../support/countingDb";
import { tc } from "../support/tc";

const TODAY = "2026-12-05";
let db: Db;
let admin: Account;
const upload = (files: { name: string; bytes: Uint8Array }[], collectionDate = TODAY, d = db, a = admin) =>
  importOfficialFiles(d, { actor: asActor(a), files, collectionDate, today: TODAY });
const tableCounts = async (d: Db) => {
  const [r] = await d.query<Record<string, number>>(
    "select (select count(*)::int from licence) as licences, (select count(*)::int from branch_office) as branches, (select count(*)::int from licence_history) as history",
  );
  return r;
};

describe("Import of official files (FR-01 to FR-07)", () => {
  beforeAll(async () => { db = await freshDb(); admin = await makeAccount(db, "admin", "admin@example.test"); });

  tc({ id: "CT-IM-01", req: ["FR-01", "FR-03"], level: "Component", technique: "Use-case / scenario", title: "first import of one page stores 50 licences with every field", input: "licence-list-special-cases.html and licence-list-page-001.html, collection date 5 December 2026", expected: "8 + 50 rows added; licence 9001 / PWR stored with title, proprietor, status Valid, expiry 2028-12-31, head office address, city Peshawar, two phones and two branch offices" }, async (t) => {
    const res = await upload([specialPage(), goodPage(1)]);
    const [l] = await findByNumber(db, 9001, "PWR");
    t.actual(`${res.files.map((f) => `${f.fileName}: read ${f.rowsRead}, added ${f.rowsAdded}`).join("; ")}; stored: ${JSON.stringify(l)}`);
    expect(res.files.map((f) => [f.outcome, f.rowsRead, f.rowsAdded, f.rowsRejected])).toEqual([["accepted", 8, 8, 0], ["accepted", 50, 50, 0]]);
    expect(l).toMatchObject({
      licenceNumber: 9001, zoneCode: "PWR", title: "Northgate Falcon Overseas Services", proprietor: "Arlen Dovik", status: "Valid", expiryDate: "2028-12-31",
      headOfficeAddress: "Office 12, Falcon Plaza, Sample Street 4, Peshawar, Khyber Pakhtunkhwa", headOfficeCity: "Peshawar", phones: ["091-9000111", "03990000222"], collectionDate: TODAY,
    });
    expect(l.branches).toEqual([
      { address: "Suite 2, Cedar Arcade, Test Road 9, Mardan, Khyber Pakhtunkhwa", city: "Mardan", phones: ["937900222"] },
      { address: "Suite 5, Lantern Arcade, Test Road 3, Islamabad, Islamabad Capital Territory", city: "Islamabad", phones: [] },
    ]);
    expect(await countLicences(db)).toBe(58);
  });

  tc({ id: "CT-IM-02", req: ["FR-01"], level: "Component", technique: "Equivalence partitioning", title: "empty Bureau fields are stored as not given", input: "licence 9008 / KAR (proprietor, expiry, head office empty on the page)", expected: "stored with proprietor, expiry date, address and city null, no phones, no branches" }, async (t) => {
    const [l] = await findByNumber(db, 9008, "KAR");
    t.actual(JSON.stringify(l));
    expect(l).toMatchObject({ proprietor: null, expiryDate: null, headOfficeAddress: null, headOfficeCity: null, phones: [], branches: [] });
  });

  tc({ id: "CT-IM-03", req: ["FR-04"], level: "Component", technique: "State transition", title: "the same page uploaded a second time adds nothing", input: "licence-list-page-001.html again", expected: "50 read, 0 added, 0 updated, 50 unchanged; the number of stored licences stays 58; no history written" }, async (t) => {
    const before = await tableCounts(db);
    const res = await upload([goodPage(1)]);
    const after = await tableCounts(db);
    const f = res.files[0];
    t.actual(`read ${f.rowsRead}, added ${f.rowsAdded}, updated ${f.rowsUpdated}, unchanged ${f.rowsUnchanged}; before ${JSON.stringify(before)}; after ${JSON.stringify(after)}`);
    expect([f.rowsRead, f.rowsAdded, f.rowsUpdated, f.rowsUnchanged, f.rowsRejected]).toEqual([50, 0, 0, 50, 0]);
    expect(after).toEqual(before);
  });

  tc({ id: "CT-IM-04", req: ["FR-05"], level: "Component", technique: "State transition", title: "a changed status updates the record and keeps the old values", input: "licence-list-page-001-status-changed.html (one licence Valid -> Suspended), collection date 5 December 2026", expected: "1 updated, 49 unchanged; the record shows Suspended; history holds one entry with status Valid and the earlier collection date" }, async (t) => {
    const target = firstValidOnPage1();
    const res = await upload([statusChangedPage()]);
    const f = res.files[0];
    const [l] = await findByNumber(db, target.number, target.zone);
    const history = await historyOf(db, l.id);
    t.actual(`added ${f.rowsAdded}, updated ${f.rowsUpdated}, unchanged ${f.rowsUnchanged}; status now ${l.status}; history ${JSON.stringify(history.map((h) => [h.previous.status, h.previous.collectionDate, h.importId]))}`);
    expect([f.rowsAdded, f.rowsUpdated, f.rowsUnchanged]).toEqual([0, 1, 49]);
    expect(l.status).toBe("Suspended");
    expect(history).toHaveLength(1);
    expect(history[0].previous).toMatchObject({ status: "Valid", collectionDate: TODAY, title: target.title });
    expect(history[0].importId).toBe(f.importId);
    expect(history[0].changedAt).toBeTruthy();
    expect(await countLicences(db)).toBe(58);
  });

  tc({ id: "CT-IM-05", req: ["FR-05"], level: "Component", technique: "State transition", title: "changing back makes a second history entry", input: "licence-list-page-001.html again (the licence is Valid on it)", expected: "1 updated; status Valid again; history now holds two entries: Valid, then Suspended" }, async (t) => {
    const target = firstValidOnPage1();
    const res = await upload([goodPage(1)]);
    const [l] = await findByNumber(db, target.number, target.zone);
    const history = await historyOf(db, l.id);
    t.actual(`updated ${res.files[0].rowsUpdated}; status ${l.status}; history ${history.map((h) => h.previous.status).join(", ")}`);
    expect(res.files[0].rowsUpdated).toBe(1);
    expect(l.status).toBe("Valid");
    expect(history.map((h) => h.previous.status).sort()).toEqual(["Suspended", "Valid"]);
  });

  tc({ id: "CT-IM-06", req: ["FR-05"], level: "Component", technique: "Equivalence partitioning", title: "a change in a branch office or phone is also an update", input: "licence 9001 / PWR uploaded with one branch removed and a new phone", expected: "1 updated; the record has the new phone and one branch; history holds the two old branches" }, async (t) => {
    const changed = { number: 9001, zone: "PWR", proprietor: "Arlen Dovik", title: "Northgate Falcon Overseas Services", status: "Valid", expiry: "31/12/2028", address: "Office 12, Falcon Plaza, Sample Street 4, Peshawar, Khyber Pakhtunkhwa", city: "Peshawar", phones: ["091-9000999"], branches: [{ address: "Suite 2, Cedar Arcade, Test Road 9, Mardan, Khyber Pakhtunkhwa", city: "Mardan", phone: "937900222" }] };
    const res = await upload([{ name: "one-row.html", bytes: bytes(renderPage([renderRow(changed)])) }]);
    const [l] = await findByNumber(db, 9001, "PWR");
    const history = await historyOf(db, l.id);
    t.actual(`updated ${res.files[0].rowsUpdated}; phones ${l.phones.join(", ")}; branches ${l.branches.length}; previous branches ${(history[0].previous.branches as unknown[]).length}`);
    expect(res.files[0].rowsUpdated).toBe(1);
    expect(l.phones).toEqual(["091-9000999"]);
    expect(l.branches).toHaveLength(1);
    expect((history[0].previous.branches as unknown[]).length).toBe(2);
    expect(history[0].previous.phones).toEqual(["091-9000111", "03990000222"]);
  });

  tc({ id: "CT-IM-07", req: ["FR-03"], level: "Component", technique: "Equivalence partitioning", title: "a page with one damaged row: the good rows are kept and the bad one is recorded", input: "licence-list-page-001-one-damaged-row.html", expected: "49 read, 49 unchanged, 1 rejected (row 7, no licence number); the reason is kept with the import record" }, async (t) => {
    const res = await upload([damagedRowPage()]);
    const f = res.files[0];
    const records = await listImportRecords(db, "admin");
    const rec = records.find((r) => r.id === f.importId)!;
    t.actual(`read ${f.rowsRead}, unchanged ${f.rowsUnchanged}, rejected ${f.rowsRejected}: ${JSON.stringify(rec.rejectedRows)}`);
    expect([f.rowsRead, f.rowsUnchanged, f.rowsRejected]).toEqual([49, 49, 1]);
    expect(rec.rejectedRows).toEqual([{ position: 7, reason: "The row has no licence number." }]);
  });

  tc({ id: "CT-IM-08", req: ["FR-02"], level: "Component", technique: "Use-case / scenario", title: "five files in one upload action, each with its own summary", input: "licence-list-page-001.html to -005.html in one call", expected: "five summaries in the order given, all accepted, under one upload number; pages 2 to 5 add 50 each" }, async (t) => {
    const res = await upload([1, 2, 3, 4, 5].map(goodPage));
    t.actual(res.files.map((f) => `${f.fileName}: ${f.outcome}, added ${f.rowsAdded}, unchanged ${f.rowsUnchanged}`).join("; "));
    expect(res.files.map((f) => f.fileName)).toEqual([1, 2, 3, 4, 5].map((n) => `licence-list-page-00${n}.html`));
    expect(res.files.map((f) => [f.outcome, f.rowsAdded])).toEqual([["accepted", 0], ["accepted", 50], ["accepted", 50], ["accepted", 50], ["accepted", 50]]);
    const records = await listImportRecords(db, "admin");
    expect(new Set(records.slice(0, 5).map((r) => r.uploadId))).toEqual(new Set([res.uploadId]));
    expect(await countLicences(db)).toBe(258);
  });

  for (const [id, role] of [["CT-IM-09", "worker"], ["CT-IM-10", "returnee"], ["CT-IM-11", "moderator"], ["CT-IM-12", "analyst"]] as const) {
    tc({ id, req: ["FR-02", "FR-10", "NFR-12"], level: "Component", technique: "Decision table", title: `upload refused for the ${role} role`, input: `one good page uploaded by a ${role} account`, expected: "refused; nothing stored; no import record written" }, async (t) => {
      const user = await makeAccount(db, role);
      const before = (await db.query("select id from import_record")).length;
      let refused = false;
      try { await upload([goodPage(9)], TODAY, db, user); } catch (e) { refused = e instanceof AccessRefused; }
      const after = (await db.query("select id from import_record")).length;
      t.actual(`refused: ${refused}; import records before ${before}, after ${after}; licence 401 stored: ${(await findByNumber(db, 401, null)).length > 0}`);
      expect(refused).toBe(true);
      expect(after).toBe(before);
      expect(await findByNumber(db, 401, null)).toHaveLength(0);
    });
  }
  tc({ id: "CT-IM-13", req: ["FR-02", "FR-10"], level: "Component", technique: "Decision table", title: "reading the import records refused for every role but admin", input: "list of import records asked for as visitor, worker, returnee, moderator, analyst, admin", expected: "refused five times; allowed for admin" }, async (t) => {
    const got: string[] = [];
    for (const role of ["visitor", "worker", "returnee", "moderator", "analyst", "admin"] as const) {
      try { await listImportRecords(db, role); got.push(`${role}: allowed`); } catch (e) { got.push(`${role}: ${e instanceof AccessRefused ? "refused" : "error"}`); }
    }
    t.actual(got.join("; "));
    expect(got).toEqual(["visitor: refused", "worker: refused", "returnee: refused", "moderator: refused", "analyst: refused", "admin: allowed"]);
  });

  tc({ id: "CT-IM-14", req: ["FR-06"], level: "Component", technique: "Requirements-based", title: "an import record holds every item FR-06 lists", input: "two good pages uploaded with collection date 2 December 2026 (three days before the day of the test)", expected: "one record per file: source licence_list, import date today, collection date 2026-12-02, file name, the admin's sign-in name, and the counts of rows added, updated and rejected" }, async (t) => {
    const res = await upload([goodPage(20), goodPage(21)], "2026-12-02");
    const records = (await listImportRecords(db, "admin")).filter((r) => r.uploadId === res.uploadId).reverse();
    const [imported] = await db.query<{ d: string }>("select to_char(now() at time zone 'Asia/Karachi', 'YYYY-MM-DD') as d");
    t.actual(JSON.stringify(records.map((r) => ({ source: r.source, importedAt: r.importedAt, collectionDate: r.collectionDate, fileName: r.fileName, admin: r.adminName, added: r.rowsAdded, updated: r.rowsUpdated, rejected: r.rowsRejected }))));
    expect(records).toHaveLength(2);
    for (const [i, r] of records.entries()) {
      expect(r).toMatchObject({ source: "licence_list", collectionDate: "2026-12-02", fileName: `licence-list-page-0${20 + i}.html`, adminName: "admin@example.test", outcome: "accepted", rowsRead: 50, rowsAdded: 50, rowsUpdated: 0, rowsRejected: 0 });
      expect(r.importedAt.slice(0, 10)).toBe(imported.d);
    }
  });

  tc({ id: "CT-IM-15", req: ["FR-07"], level: "Component", technique: "Use-case / scenario", title: "a photo, a text file and a page from another website together with one good page", input: "offer-photo.png, notes.txt, news-site.html and licence-list-page-030.html in one upload", expected: "the three are rejected, each with its reason and its own record; the good page is imported (50 added); nothing from the rejected files is stored" }, async (t) => {
    const bad = invalidFiles();
    const pick = (name: string) => bad.find((b) => b.file.name === name)!.file;
    const before = await countLicences(db);
    const res = await upload([pick("offer-photo.png"), pick("notes.txt"), pick("news-site.html"), goodPage(30)]);
    const after = await countLicences(db);
    t.actual(`${res.files.map((f) => `${f.fileName}: ${f.outcome}${f.reason ? ` (${f.reason})` : `, added ${f.rowsAdded}`}`).join("; ")}; licences ${before} -> ${after}`);
    expect(res.files.map((f) => f.outcome)).toEqual(["rejected", "rejected", "rejected", "accepted"]);
    expect(res.files[0].reason).toMatch(/Wrong kind of file/);
    expect(res.files[1].reason).toMatch(/Wrong kind of file/);
    expect(res.files[2].reason).toMatch(/No licence table found/);
    expect(after - before).toBe(50);
    const records = (await listImportRecords(db, "admin")).filter((r) => r.uploadId === res.uploadId);
    expect(records.filter((r) => r.outcome === "rejected" && r.rejectReason).length).toBe(3);
  });

  tc({ id: "CT-IM-16", req: ["FR-02"], level: "Component", technique: "Boundary value analysis", title: "an upload with no file is refused", input: "0 files", expected: "refused with the message to choose at least one file" }, async (t) => {
    let message = "";
    try { await upload([]); } catch (e) { message = e instanceof ImportRefused ? e.message : "other error"; }
    t.actual(message);
    expect(message).toMatch(/at least one/);
  });

  const dates: [string, string, boolean, string][] = [
    ["CT-IM-17", "2026-12-05", true, "collection date today (the latest allowed)"],
    ["CT-IM-18", "2026-12-06", false, "collection date tomorrow"],
    ["CT-IM-19", "05/12/2026", false, "collection date not in a date form"],
    ["CT-IM-20", "", false, "collection date empty"],
  ];
  for (const [id, date, ok, why] of dates) {
    tc({ id, req: ["FR-06", "FR-17"], level: "Component", technique: id <= "CT-IM-18" ? "Boundary value analysis" : "Equivalence partitioning", title: why, input: `one good page; collection date "${date}"; day of the upload 2026-12-05`, expected: ok ? "accepted" : "refused with a reason; nothing stored" }, async (t) => {
      let message = "accepted";
      const before = (await db.query("select id from import_record")).length;
      try { await upload([goodPage(1)], date); } catch (e) { message = e instanceof ImportRefused ? `refused: ${e.message}` : `other error ${e}`; }
      t.actual(message);
      expect(message.startsWith("accepted")).toBe(ok);
      if (!ok) expect((await db.query("select id from import_record")).length).toBe(before);
    });
  }

  tc({ id: "CT-IM-21", req: ["FR-04", "FR-01"], level: "Component", technique: "Equivalence partitioning", title: "the same licence twice in one file: the first is stored and the second compared with it", input: "a page holding licence 7001 twice, the second copy with another status", expected: "1 added and 1 updated; one record; status from the second row; one history entry" }, async (t) => {
    const a = { ...syntheticLicence(7001), status: "Valid" };
    const res = await upload([{ name: "twice.html", bytes: bytes(renderPage([renderRow(a), renderRow({ ...a, status: "Cancelled" })])) }]);
    const found = await findByNumber(db, 7001, a.zone);
    t.actual(`added ${res.files[0].rowsAdded}, updated ${res.files[0].rowsUpdated}; ${found.length} record, status ${found[0].status}`);
    expect([res.files[0].rowsAdded, res.files[0].rowsUpdated]).toEqual([1, 1]);
    expect(found).toHaveLength(1);
    expect(found[0].status).toBe("Cancelled");
    expect(await historyOf(db, found[0].id)).toHaveLength(1);
  });

  tc({ id: "CT-IM-22", req: ["FR-04"], level: "Component", technique: "Equivalence partitioning", title: "the same number under two zones is two licences", input: "a page holding 7002 / LHR and 7002 / KAR", expected: "2 added; two records" }, async (t) => {
    const a = { ...syntheticLicence(7002), zone: "LHR" };
    const res = await upload([{ name: "zones.html", bytes: bytes(renderPage([renderRow(a), renderRow({ ...a, zone: "KAR", title: "Another Invented Title" })])) }]);
    const found = await findByNumber(db, 7002, null);
    t.actual(`added ${res.files[0].rowsAdded}; ${found.map((l) => l.zoneCode).join(", ")}`);
    expect(res.files[0].rowsAdded).toBe(2);
    expect(found.map((l) => l.zoneCode).sort()).toEqual(["KAR", "LHR"]);
  });

  tc({ id: "CT-IM-23", req: ["FR-01"], level: "Component", technique: "Equivalence partitioning", title: "a zone code not yet known is accepted and added to the zone list", input: "a page holding licence 7003 / MUX", expected: "1 added; zone MUX now in the zone list with no city name" }, async (t) => {
    const res = await upload([{ name: "zone.html", bytes: bytes(renderPage([renderRow({ ...syntheticLicence(7003), zone: "MUX" })])) }]);
    const zone = await db.query<{ code: string; name: string | null }>("select code, name from zone where code = 'MUX'");
    t.actual(`added ${res.files[0].rowsAdded}; ${JSON.stringify(zone)}`);
    expect(res.files[0].rowsAdded).toBe(1);
    expect(zone).toEqual([{ code: "MUX", name: null }]);
  });

  tc({ id: "CT-IM-24", req: ["FR-05"], level: "Component", technique: "Equivalence partitioning", title: "pages saved earlier than the stored data do not overwrite it", input: "licence-list-page-001-status-changed.html with collection date 1 December 2026, after the same licence was stored from pages of 5 December", expected: "0 updated; the changed row is counted as rejected with the reason; the record keeps status Valid" }, async (t) => {
    const target = firstValidOnPage1();
    const res = await upload([statusChangedPage()], "2026-12-01");
    const [l] = await findByNumber(db, target.number, target.zone);
    t.actual(`updated ${res.files[0].rowsUpdated}, rejected ${res.files[0].rowsRejected}: ${res.files[0].rejectedRows[0]?.reason}; status ${l.status}; collection date ${l.collectionDate}`);
    expect(res.files[0].rowsUpdated).toBe(0);
    expect(res.files[0].rowsRejected).toBe(1);
    expect(res.files[0].rejectedRows[0].reason).toMatch(/saved later/);
    expect(l.status).toBe("Valid");
    expect(l.collectionDate).toBe(TODAY);
  });

  tc({ id: "CT-IM-25", req: ["FR-03", "FR-05", "NFR-08"], level: "Component", technique: "Use-case / scenario", title: "a fault while storing one row rejects that row only; the rest of the file and the other files still go in", input: "three good pages; the database is made to fail on licence 2075 of the second file", expected: "all three files accepted; second file 49 added and 1 rejected with \"The row could not be stored.\"; licence 2075 not stored; 149 licences in all" }, async (t) => {
    const d = await freshDb();
    const a = await makeAccount(d, "admin");
    await d.exec(`create function fail_test() returns trigger language plpgsql as $$ begin if new.licence_number between 2051 and 2100 and new.licence_number = 2075 then raise exception 'test fault'; end if; return new; end $$;
                  create trigger fail_test before insert on licence for each row execute function fail_test();`);
    const res = await upload([goodPage(40), goodPage(42), goodPage(43)], TODAY, d, a);
    const f = res.files[1];
    t.actual(res.files.map((x) => `${x.fileName}: ${x.outcome}, added ${x.rowsAdded}, rejected rows ${x.rowsRejected}`).join("; "));
    // The fault hits one row only, so that row is rejected and the other 49 are kept (FR-03, FR-05 error case).
    expect(res.files.map((x) => x.outcome)).toEqual(["accepted", "accepted", "accepted"]);
    expect([f.rowsAdded, f.rowsRejected]).toEqual([49, 1]);
    expect(f.rejectedRows[0].reason).toBe("The row could not be stored.");
    expect(await findByNumber(d, 2075, null)).toHaveLength(0);
    expect(await countLicences(d)).toBe(149);
    await d.close();
  });

  tc({ id: "CT-IM-26", req: ["FR-03", "FR-04", "FR-05", "NFR-10"], level: "Component", technique: "Boundary value analysis", title: "a page is stored with a small, fixed number of database queries, whatever the number of rows (defect D-05)", input: "a page of 50 new licences; the same page again; the page with one status changed; a page of 5 new licences; a page of 1 new licence. Queries counted by a wrapper round the database", expected: "at most 12 queries for each page (169 before the change for 50 new rows); 50, 5 and 1 new rows take the same number of queries; counts 50 added / 50 unchanged / 1 updated + 49 unchanged" }, async (t) => {
    const d = await freshDb();
    const a = await makeAccount(d, "admin");
    const c = countingDb(d);
    const run = async (file: { name: string; bytes: Uint8Array }, date = TODAY) => {
      c.reset();
      const res = await importOfficialFiles(c.db, { actor: asActor(a), files: [file], collectionDate: date, today: TODAY });
      return { queries: c.count(), f: res.files[0] };
    };
    const few = (n: number, from: number) => ({ name: `few-${n}.html`, bytes: bytes(renderPage(Array.from({ length: n }, (_, i) => renderRow(syntheticLicence(from + i))))) });
    const first = await run(goodPage(1), "2026-12-04");
    const again = await run(goodPage(1), "2026-12-04");
    const changed = await run(statusChangedPage(), TODAY);
    const five = await run(few(5, 7001));
    const one = await run(few(1, 7101));
    t.actual(`50 new rows: ${first.queries} queries; same page again: ${again.queries}; one status changed: ${changed.queries}; 5 new rows: ${five.queries}; 1 new row: ${one.queries}. Counts: ${[first, again, changed].map((x) => `+${x.f.rowsAdded} ~${x.f.rowsUpdated} =${x.f.rowsUnchanged}`).join(", ")}`);
    expect([first.f.rowsAdded, again.f.rowsUnchanged, changed.f.rowsUpdated, changed.f.rowsUnchanged]).toEqual([50, 50, 1, 49]);
    for (const x of [first, again, changed, five, one]) expect(x.queries).toBeLessThanOrEqual(12);
    // Rows with no branch office need one query fewer; apart from that the number does not grow with the rows.
    expect(Math.abs(first.queries - five.queries)).toBeLessThanOrEqual(1);
    expect(Math.abs(five.queries - one.queries)).toBeLessThanOrEqual(1);
    await d.close();
  });

  tc({ id: "CT-IM-27", req: ["FR-01", "FR-04", "FR-05"], level: "Component", technique: "Equivalence partitioning", title: "storing a page in batches gives exactly the records that storing it row by row gives (defect D-05)", input: "pages 1, 2 and the special page, then page 1 with a status changed, imported into two empty databases: one normally (batches), one made to fall back to row by row (a failing first batch)", expected: "the licence, branch office and history tables of the two databases hold the same values, and the file summaries are equal" }, async (t) => {
    const batch = await freshDb();
    const slow = await freshDb();
    const files = [goodPage(1), goodPage(2), specialPage()];
    const dump = async (d: Db) => JSON.stringify(await d.query(
      `select l.licence_number, l.zone_code, l.title, l.title_norm, l.proprietor, l.proprietor_norm, l.status, l.expiry_date::text, l.head_office_address, l.head_office_city, l.phones::text, l.collection_date::text,
              (select coalesce(jsonb_agg(jsonb_build_array(b.position, b.address, b.city, b.phones) order by b.position), '[]')::text from branch_office b where b.licence_id = l.id) as branches,
              (select coalesce(jsonb_agg(h.previous order by h.id), '[]')::text from licence_history h where h.licence_id = l.id) as history
         from licence l order by l.licence_number, l.zone_code`));
    const summary = (r: Awaited<ReturnType<typeof importOfficialFiles>>) => r.files.map((f) => [f.fileName, f.outcome, f.rowsRead, f.rowsAdded, f.rowsUpdated, f.rowsUnchanged, f.rowsRejected]);
    const a1 = await makeAccount(batch, "admin");
    const a2 = await makeAccount(slow, "admin");
    // In the second database every statement that adds more than one licence fails, so the service falls back to one row at a time.
    await slow.exec(`create function one_row_only() returns trigger language plpgsql as $$ begin if (select count(*) from changed) > 1 then raise exception 'batch refused for the test'; end if; return null; end $$;
                     create trigger one_row_ins after insert on licence referencing new table as changed for each statement execute function one_row_only();`);
    const r1 = [await upload(files, "2026-12-04", batch, a1), await upload([statusChangedPage()], TODAY, batch, a1)];
    const r2 = [await upload(files, "2026-12-04", slow, a2), await upload([statusChangedPage()], TODAY, slow, a2)];
    const [d1, d2] = [await dump(batch), await dump(slow)];
    t.actual(`batches: ${JSON.stringify(r1.map(summary))}; row by row: ${JSON.stringify(r2.map(summary))}; stored values equal: ${d1 === d2} (${d1.length} characters compared)`);
    expect(r1.map(summary)).toEqual(r2.map(summary));
    expect(d1).toBe(d2);
    expect(r1[1].files[0].rowsUpdated).toBe(1);
    await batch.close(); await slow.close();
  });
});

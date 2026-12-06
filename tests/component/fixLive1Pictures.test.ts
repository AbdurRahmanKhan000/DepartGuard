/**
 * Fix round after the live test, problem 1: the picture limit was a dead end (FR-34, FR-38, FR-78, NFR-08).
 * On a real (in-memory) database: the list of one's own stored pictures, removing one or all, the limit
 * at 5 / 6 / 7, the life of a picture, who can reach what (NFR-12, NFR-13), and the admin record of
 * refused uploads. No outside service is called.
 */
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect } from "vitest";
import type { Db } from "@/data/db";
import type { ReaderConfig } from "@/reader/config";
import type { PictureReader } from "@/reader/types";
import { AccessRefused } from "@/services/access";
import type { Account } from "@/services/accountService";
import { attachUploadsToCase, deleteOwnUploads, deleteUpload, getUpload, listOwnUploads, listReaderLog, newOwnerKey, storeUpload, uploadAndRead, type UploadOwner } from "@/services/uploadService";
import { makePng } from "../support/images";
import { freshDb, makeAccount } from "../support/testDb";
import { tc } from "../support/tc";

let db: Db;
let worker: Account, other: Account, admin: Account;
const T0 = new Date("2026-12-06T12:00:00.000Z");
const plus = (h: number, m = 0, s = 0) => new Date(T0.getTime() + ((h * 60 + m) * 60 + s) * 1000);
const visitor = (): UploadOwner => ({ key: newOwnerKey(), accountId: null });
const png = (note?: string) => makePng(60, 40, note === undefined ? {} : { note });
const count = async (where = "true") => (await db.query<{ n: number }>(`select count(*)::int as n from offer_upload where ${where}`))[0].n;
const wipe = async () => { await db.exec("delete from offer_upload; delete from reader_log;"); };
const quiet = () => {};
/** A saved case row to tie a picture to (set-up only; saving a case through the screens is covered by the browser cases). */
const makeCase = async (id: number, accountId: number) => { await db.query(`insert into saved_case (id, public_id, account_id, saved_at, check_date, verdict_level, verdict_label, offer_type, fingerprint, offer, result, data_used)
  values ($1, $2, $3, now(), '2026-12-06', 'caution', 'Caution', 'agent', $2, '{}', '{}', '[]') on conflict do nothing`, [id, `case-${id}-for-fix-live-1-tests`, accountId]); };
let calls = 0;
const reader: PictureReader = { provider: "test", model: "test-model", read: async () => { calls++; return JSON.stringify({ agentName: "Zarfin Gulf Overseas Services" }); } };
const cfg: ReaderConfig = { provider: "test", model: "test-model", keySet: true, reader, problem: null };
const store = async (o: UploadOwner, at = T0, actor: "visitor" | "worker" | "admin" = "visitor") => {
  const r = await storeUpload(db, actor, o, { bytes: png(), kind: "advertisement" }, at);
  if (!r.ok) throw new Error(r.message);
  return r.upload.publicId;
};
const ids = async (o: UploadOwner, at = T0) => (await listOwnUploads(db, "visitor", o, at)).map((u) => u.publicId);

beforeAll(async () => {
  db = await freshDb();
  worker = await makeAccount(db, "worker");
  other = await makeAccount(db, "worker");
  admin = await makeAccount(db, "admin");
});

describe("Migration 0009 (fix round, problem 1)", () => {
  tc({ id: "CT-FL1-01", req: ["FR-35", "NFR-17"], level: "Component", technique: "Requirements-based", title: "migration 0009 widens the record of picture reading, adds two stored settings, and is harmless on a database that holds rows", input: "a migrated database; one log row for each of the six old outcomes; then the SQL of 0009 run a second time; then rows with refused_limit, refused_full and with \"other\"", expected: "the second run gives no error and changes no row; the six old rows are still there; refused_limit and refused_full are accepted; \"other\" is refused; pack.max_bytes 4000000 and pack.picture_target_bytes 1000000 stored once each" }, async (t) => {
    await wipe();
    const old = ["filled", "nothing_read", "not_configured", "timeout", "service_error", "bad_answer"];
    for (const o of old) await db.query("insert into reader_log (happened_at, provider, outcome, message) values ($1, 'x', $2, 'm')", [T0.toISOString(), o]);
    await db.query("update check_setting set value = 3500000 where key = 'pack.max_bytes'");
    const sql = fs.readFileSync(path.join(__dirname, "..", "..", "db", "migrations", "0009_fix_live_uploads.sql"), "utf8");
    let secondRun = "no error";
    try { await db.exec(sql); } catch (e) { secondRun = String(e).slice(0, 200); }
    const [{ n }] = await db.query<{ n: number }>("select count(*)::int as n from reader_log");
    const got: string[] = [];
    for (const o of ["refused_limit", "refused_full", "other"]) {
      try { await db.query("insert into reader_log (happened_at, provider, outcome, message) values ($1, 'x', $2, 'm')", [T0.toISOString(), o]); got.push(`${o}: accepted`); } catch { got.push(`${o}: refused`); }
    }
    const settings = await db.query<{ key: string; value: number }>("select key, value::int as value from check_setting where key like 'pack.%' order by key");
    await db.query("update check_setting set value = 4000000 where key = 'pack.max_bytes'");
    const depends = /0007|0008/.test(sql.replace(/^--.*$/gm, ""));
    t.actual(`second run: ${secondRun}; old rows kept: ${n}; ${got.join(", ")}; settings after the second run (pack.max_bytes had been changed to 3500000 by hand): ${JSON.stringify(settings)}; SQL names 0007 or 0008 outside its comments: ${depends}`);
    expect(secondRun).toBe("no error");
    expect(n).toBe(6);
    expect(got).toEqual(["refused_limit: accepted", "refused_full: accepted", "other: refused"]);
    expect(settings).toEqual([{ key: "pack.max_bytes", value: 3500000 }, { key: "pack.picture_target_bytes", value: 1000000 }]);
    expect(depends).toBe(false);
  });
});

describe("The list of one's own stored pictures (FR-34, FR-38)", () => {
  tc({ id: "CT-FL1-02", req: ["FR-34", "FR-38"], level: "Component", technique: "Requirements-based", title: "the list gives a visitor's own unsaved pictures with kind, upload time and removal time; it never gives the bytes", input: "a visitor uploads an advertisement at 12:00 and a chat screenshot at 12:10 UTC; the list is asked for at 12:20; a visitor who uploaded nothing asks too", expected: "2 rows, oldest first, with the two kinds, uploaded 12:00 and 12:10, removed 24 hours later; no field holds the picture; the other visitor gets an empty list" }, async (t) => {
    await wipe();
    const v = visitor();
    const a = await storeUpload(db, "visitor", v, { bytes: png(), kind: "advertisement" }, T0);
    const b = await storeUpload(db, "visitor", v, { bytes: png(), kind: "chat_screenshot" }, plus(0, 10));
    const list = await listOwnUploads(db, "visitor", v, plus(0, 20));
    const empty = await listOwnUploads(db, "visitor", visitor(), plus(0, 20));
    t.actual(`${JSON.stringify(list)}; the other visitor: ${empty.length} rows`);
    expect(a.ok && b.ok).toBe(true);
    expect(list.map((u) => [u.kind, u.uploadedAt, u.removedAt])).toEqual([
      ["advertisement", "2026-12-06T12:00:00.000Z", "2026-12-07T12:00:00.000Z"],
      ["chat_screenshot", "2026-12-06T12:10:00.000Z", "2026-12-07T12:10:00.000Z"],
    ]);
    expect(list.map((u) => u.publicId)).toEqual([a.ok && a.upload.publicId, b.ok && b.upload.publicId]);
    expect(list.every((u) => Object.keys(u).sort().join() === "confirmed,filled,height,kind,publicId,removedAt,sizeBytes,type,uploadedAt,width")).toBe(true);
    expect(empty).toEqual([]);
  });

  tc({ id: "CT-FL1-03", req: ["FR-34", "FR-44", "FR-78"], level: "Component", technique: "State transition", title: "the life of a picture: uploaded, listed on a later visit, saved in a case, then no longer listed and no longer counted", input: "a signed-in worker uploads 6 pictures (the limit); a later request with the same cookie lists them; one is tied to a case; the list and a 7th upload are tried", expected: "listed: 6; after the case: 5 listed, the picture of the case still reachable by its owner, and the next upload is accepted because the picture of the case does not count" }, async (t) => {
    await wipe();
    const key = newOwnerKey();
    const me: UploadOwner = { key, accountId: worker.id };
    const stored: string[] = [];
    for (let i = 0; i < 6; i++) stored.push(await store(me, plus(0, i), "worker"));
    const later = await ids({ key, accountId: worker.id }, plus(5));
    await makeCase(4242, worker.id);
    const tied = await attachUploadsToCase(db, me, [stored[2]], 4242, plus(5));
    const after = await ids(me, plus(5));
    const still = await getUpload(db, me, stored[2], plus(30));
    const next = await storeUpload(db, "worker", me, { bytes: png(), kind: "advertisement" }, plus(5, 1));
    t.actual(`listed five hours later: ${later.length}; tied to the case: ${tied}; listed after: ${after.length} (the tied one listed: ${after.includes(stored[2])}); the picture of the case 30 hours after upload: ${still ? "given to its owner" : "NOT given"}; the next upload: ${next.ok ? "accepted" : next.message}`);
    expect(later).toEqual(stored);
    expect(tied).toBe(1);
    expect(after).toEqual(stored.filter((s) => s !== stored[2]));
    expect(still).not.toBeNull();
    expect(next.ok).toBe(true);
  });

  tc({ id: "CT-FL1-04", req: ["FR-34", "FR-38", "NFR-08"], level: "Component", technique: "State transition", title: "the dead end of the live test, at service level: at the limit, removing one picture from the list frees the count at once", input: "a visitor with 6 stored pictures; a 7th is refused; the visitor removes the oldest one named in the list; uploads again", expected: "7th: refused (too_many); after the removal the list holds 5 and the next upload is stored; the list then holds 6" }, async (t) => {
    await wipe();
    const v = visitor();
    for (let i = 0; i < 6; i++) await store(v, plus(0, i));
    const refused = await storeUpload(db, "visitor", v, { bytes: png(), kind: "advertisement" }, plus(1));
    const list = await ids(v, plus(1));
    const removed = await deleteUpload(db, v, list[0]);
    const five = (await ids(v, plus(1))).length;
    const again = await storeUpload(db, "visitor", v, { bytes: png(), kind: "advertisement" }, plus(1, 1));
    const six = (await ids(v, plus(1, 2))).length;
    t.actual(`7th: ${refused.ok ? "STORED" : `${refused.problem}: ${refused.message}`}; removed: ${removed}; list: ${five}; next upload: ${again.ok ? "stored" : again.message}; list: ${six}`);
    expect(!refused.ok && refused.problem).toBe("too_many");
    expect([removed, five, again.ok, six]).toEqual([true, 5, true, 6]);
  });

  tc({ id: "CT-FL1-05", req: ["FR-78"], level: "Component", technique: "State transition", title: "a picture whose 24 hours are over is gone from the list and from the count, without anyone removing it", input: "6 pictures uploaded at 12:00; the list one second before 24 hours and exactly at 24 hours; an upload at 24 hours", expected: "one second before: 6 listed and an upload refused; at 24 hours: none listed, the upload is stored, and the 6 old rows are no longer in the table" }, async (t) => {
    await wipe();
    const v = visitor();
    for (let i = 0; i < 6; i++) await store(v);
    const before = (await ids(v, plus(23, 59, 59))).length;
    const refused = await storeUpload(db, "visitor", v, { bytes: png(), kind: "advertisement" }, plus(23, 59, 59));
    const at = (await ids(v, plus(24))).length;
    const stored = await storeUpload(db, "visitor", v, { bytes: png(), kind: "advertisement" }, plus(24));
    const rows = await count();
    t.actual(`23:59:59 after upload: ${before} listed, upload ${refused.ok ? "stored" : "refused"}; at 24:00:00: ${at} listed, upload ${stored.ok ? "stored" : "refused"}; rows in the table: ${rows}`);
    expect([before, refused.ok, at, stored.ok, rows]).toEqual([6, false, 0, true, 1]);
  });

  tc({ id: "CT-FL1-06", req: ["FR-34", "NFR-17"], level: "Component", technique: "Boundary value analysis", title: "the limit of unsaved pictures at 5, 6 and 7, and what the refusal says", input: "a visitor with 5 stored pictures uploads a 6th and then a 7th; then the stored limit is changed to 7 and the upload is tried again", expected: "6th stored; 7th refused, the message names the number 6 and the list \"Your stored pictures\" and still offers the form; with the stored limit 7 the same upload is accepted" }, async (t) => {
    await wipe();
    const v = visitor();
    for (let i = 0; i < 5; i++) await store(v);
    const sixth = await storeUpload(db, "visitor", v, { bytes: png(), kind: "advertisement" }, T0);
    const seventh = await storeUpload(db, "visitor", v, { bytes: png(), kind: "advertisement" }, T0);
    await db.query("update check_setting set value = 7 where key = 'upload.max_per_owner'");
    const withSeven = await storeUpload(db, "visitor", v, { bytes: png(), kind: "advertisement" }, T0);
    await db.query("update check_setting set value = 6 where key = 'upload.max_per_owner'");
    t.actual(`6th: ${sixth.ok ? "stored" : "refused"}; 7th: ${seventh.ok ? "STORED" : seventh.message}; with the stored limit 7: ${withSeven.ok ? "stored" : "refused"}`);
    expect(sixth.ok).toBe(true);
    expect(!seventh.ok && seventh.problem).toBe("too_many");
    expect(!seventh.ok && seventh.message).toBe("You have 6 pictures stored already, which is the most allowed at one time. Remove one of them in the list \"Your stored pictures\" below, or fill in the form yourself.");
    expect(withSeven.ok).toBe(true);
  });

  tc({ id: "CT-FL1-07", req: ["FR-38", "FR-46", "NFR-13"], level: "Component", technique: "Equivalence partitioning", title: "\"Remove all\" removes one's own unsaved pictures only", input: "visitor A: 3 unsaved pictures; visitor B: 2 unsaved; a worker: 2 unsaved and 1 in a saved case. A removes all, then the worker removes all", expected: "A: 3 removed, B's 2 untouched; worker: 2 removed, the picture of the case kept; a second \"remove all\" removes 0" }, async (t) => {
    await wipe();
    const a = visitor(), b = visitor(), w: UploadOwner = { key: newOwnerKey(), accountId: worker.id };
    for (let i = 0; i < 3; i++) await store(a);
    for (let i = 0; i < 2; i++) await store(b);
    const mine = [await store(w, T0, "worker"), await store(w, T0, "worker"), await store(w, T0, "worker")];
    await makeCase(77, worker.id);
    await attachUploadsToCase(db, w, [mine[0]], 77, T0);
    const ra = await deleteOwnUploads(db, a);
    const bLeft = (await ids(b)).length;
    const rw = await deleteOwnUploads(db, w);
    const caseLeft = await count("case_id = 77");
    const again = await deleteOwnUploads(db, w);
    t.actual(`A removed ${ra}; B still has ${bLeft}; the worker removed ${rw}; pictures of the case left: ${caseLeft}; second time: ${again}; rows in the table: ${await count()}`);
    expect([ra, bLeft, rw, caseLeft, again]).toEqual([3, 2, 2, 1, 0]);
  });
});

describe("Nobody sees or removes another person's pictures (NFR-12, NFR-13)", () => {
  tc({ id: "CT-FL1-08", req: ["NFR-12", "NFR-13", "FR-34"], level: "Component", technique: "Decision table", title: "list, fetch, remove one and remove all, asked by every other kind of person", input: "pictures of: visitor A (1), the worker's account (1), the other worker's account (1), the admin's account (1). Each of these, and a request with no cookie and no account, and the worker's own browser after signing out, asks for the list, fetches each foreign picture, removes each foreign picture, and presses \"remove all\"", expected: "every list holds only the asker's own pictures; every foreign fetch gives nothing; every foreign removal removes nothing; after everyone else's \"remove all\" each owner's picture is still stored. The admin has no way to another person's picture" }, async (t) => {
    await wipe();
    const A = visitor(), B = visitor();
    const wKey = newOwnerKey();
    const W: UploadOwner = { key: wKey, accountId: worker.id }, O: UploadOwner = { key: newOwnerKey(), accountId: other.id }, AD: UploadOwner = { key: newOwnerKey(), accountId: admin.id };
    const pic = { A: await store(A), W: await store(W, T0, "worker"), O: await store(O, T0, "worker"), AD: await store(AD, T0, "admin") };
    const askers: [string, UploadOwner, string | null][] = [
      ["visitor A", A, pic.A], ["visitor B", B, null], ["the worker", W, pic.W], ["the other worker", O, pic.O], ["the admin", AD, pic.AD],
      ["no cookie and no account", { key: null, accountId: null }, null], ["the worker's browser after signing out", { key: wKey, accountId: null }, null],
      ["the admin's account from a browser holding visitor A's cookie value changed by one letter", { key: A.key!.slice(0, -1) + (A.key!.endsWith("A") ? "B" : "A"), accountId: admin.id }, pic.AD],
    ];
    const lines: string[] = [];
    let violations = 0;
    for (const [name, who, own] of askers) {
      const list = await ids(who);
      const foreign = Object.values(pic).filter((p) => p !== own);
      let fetched = 0, removed = 0;
      for (const p of foreign) { if (await getUpload(db, who, p, T0)) fetched++; }
      for (const p of foreign) { if (await deleteUpload(db, who, p)) removed++; }
      if (JSON.stringify(list) !== JSON.stringify(own ? [own] : [])) violations++;
      violations += fetched + removed;
      lines.push(`${name}: list ${list.length} (${own ? "own only: " + (list[0] === own) : "empty: " + (list.length === 0)}), foreign fetched ${fetched} of ${foreign.length}, foreign removed ${removed}`);
    }
    // "Remove all" by the three who own nothing, then every picture must still be there.
    const wiped = [await deleteOwnUploads(db, B), await deleteOwnUploads(db, { key: null, accountId: null }), await deleteOwnUploads(db, { key: wKey, accountId: null })];
    const left = await count();
    t.actual(`${lines.join(" | ")} | "remove all" by visitor B, by no-cookie and by the signed-out browser removed ${wiped.join(", ")}; pictures left: ${left} of 4; violations: ${violations}`);
    expect(violations).toBe(0);
    expect(wiped).toEqual([0, 0, 0]);
    expect(left).toBe(4);
  });

  tc({ id: "CT-FL1-09", req: ["NFR-13", "FR-34"], level: "Component", technique: "Equivalence partitioning", title: "a signed-in person sees the pictures of the account and the ones this browser uploaded before signing in, and nothing else", input: "a browser uploads 1 picture signed out, then its owner signs in (same cookie) and uploads 1; the same account from a second browser; a third browser signed out", expected: "first browser signed in: both; second browser of the account: the account's picture only; signed-out third browser: none" }, async (t) => {
    await wipe();
    const key = newOwnerKey();
    const before = await store({ key, accountId: null });
    const asAccount = await store({ key, accountId: worker.id }, T0, "worker");
    const first = await ids({ key, accountId: worker.id });
    const second = await ids({ key: newOwnerKey(), accountId: worker.id });
    const third = await ids(visitor());
    t.actual(`first browser, signed in: ${first.length}; second browser of the same account: ${second.length} (the account's own: ${second[0] === asAccount}); a signed-out third browser: ${third.length}`);
    expect(first).toEqual([before, asAccount]);
    expect(second).toEqual([asAccount]);
    expect(third).toEqual([]);
  });
});

describe("The admin's record of refused uploads (FR-35)", () => {
  tc({ id: "CT-FL1-10", req: ["FR-35", "FR-38", "NFR-13"], level: "Component", technique: "Requirements-based", title: "an upload refused at the limit is written to the record of picture reading, with no picture and nothing about the person", input: "a signed-in worker with 6 stored pictures sends a 7th to be read", expected: "refused; the reading service is not called; no 7th picture stored; one new log row: outcome refused_limit, \"Refused: 6 unsaved pictures already stored…\", 0 ms; the row holds neither the account, the sign-in name, the cookie value nor its hash" }, async (t) => {
    await wipe();
    const key = newOwnerKey();
    const me: UploadOwner = { key, accountId: worker.id };
    for (let i = 0; i < 6; i++) await store(me, T0, "worker");
    calls = 0;
    const r = await uploadAndRead(db, "worker", me, { bytes: png(), kind: "advertisement" }, cfg, plus(1), quiet);
    const log = await listReaderLog(db, "admin");
    const raw = JSON.stringify(await db.query("select * from reader_log"));
    const hash = (await db.query<{ h: string }>("select owner_key_hash as h from offer_upload limit 1"))[0].h;
    t.actual(`answer: ${r.ok ? "READ" : `${r.problem}: ${r.message}`}; calls to the service: ${calls}; pictures stored: ${await count()}; log: ${JSON.stringify(log)}; the raw row names the person: ${[worker.signInName, key, hash].some((x) => raw.includes(x))}`);
    expect(!r.ok && r.problem).toBe("too_many");
    expect(calls).toBe(0);
    expect(await count()).toBe(6);
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ outcome: "refused_limit", tookMs: 0, happenedAt: plus(1).toISOString() });
    expect(log[0].message).toBe("Refused: 6 unsaved pictures already stored, which is the most one browser or account may have. The picture was not kept and was not sent to be read.");
    expect([worker.signInName, key, hash].some((x) => raw.includes(x))).toBe(false);
  });

  tc({ id: "CT-FL1-11", req: ["FR-35", "NFR-08"], level: "Component", technique: "Decision table", title: "which refusals are written to the record: the limit and the full store are; a refused file is not", input: "uploads refused because: the limit is reached; the space for pictures is full (stored total set to 1 byte); the file is a text file; the file is empty; the kind is not chosen. Then one good read", expected: "rows: refused_limit, refused_full, then filled — 3 rows; the three refused files leave no row" }, async (t) => {
    await wipe();
    const v = visitor();
    for (let i = 0; i < 6; i++) await store(v);
    const outcomes: string[] = [];
    const send = async (o: UploadOwner, bytes: Uint8Array, kind: unknown) => { const r = await uploadAndRead(db, "visitor", o, { bytes, kind }, cfg, plus(1), quiet); outcomes.push(r.ok ? r.outcome : r.problem); };
    await send(v, png(), "advertisement");
    await db.query("update check_setting set value = 1 where key = 'upload.total_max_bytes'");
    await send(visitor(), png(), "advertisement");
    await db.query("update check_setting set value = 157286400 where key = 'upload.total_max_bytes'");
    await send(visitor(), Buffer.from("this is a text file"), "advertisement");
    await send(visitor(), new Uint8Array(0), "advertisement");
    await send(visitor(), png(), "");
    await send(visitor(), png(), "advertisement");
    const log = (await listReaderLog(db, "admin")).reverse();
    t.actual(`answers: ${outcomes.join(", ")}; log rows, oldest first: ${log.map((l) => `${l.outcome} "${l.message}" ${l.tookMs} ms`).join(" | ")}`);
    expect(outcomes).toEqual(["too_many", "store_full", "not_picture", "empty", "kind", "filled"]);
    expect(log.map((l) => l.outcome)).toEqual(["refused_limit", "refused_full", "filled"]);
    expect(log[1].message).toBe("Refused: the space for unsaved pictures is full. The picture was not kept and was not sent to be read.");
  });

  tc({ id: "CT-FL1-12", req: ["FR-35", "NFR-12"], level: "Component", technique: "Boundary value analysis", title: "the record still keeps only the newest 200 rows, refusals included, and only an admin reads it", input: "a visitor at the limit is refused 205 times; the record is read by the admin, and asked for by a worker and a visitor", expected: "200 rows kept; the admin reads them; the worker and the visitor are refused" }, async (t) => {
    await wipe();
    const v = visitor();
    for (let i = 0; i < 6; i++) await store(v);
    for (let i = 0; i < 205; i++) await uploadAndRead(db, "visitor", v, { bytes: png(), kind: "advertisement" }, cfg, plus(1, 0, i), quiet);
    const [{ n }] = await db.query<{ n: number }>("select count(*)::int as n from reader_log");
    const seen = (await listReaderLog(db, "admin", 500)).length;
    const refused: string[] = [];
    for (const who of ["worker", "visitor"] as const) { try { await listReaderLog(db, who); refused.push(`${who}: READ`); } catch (e) { refused.push(`${who}: ${e instanceof AccessRefused ? "refused" : "error"}`); } }
    t.actual(`rows kept: ${n}; the admin reads ${seen}; ${refused.join(", ")}`);
    expect([n, seen]).toEqual([200, 200]);
    expect(refused).toEqual(["worker: refused", "visitor: refused"]);
  }, 120_000);
});

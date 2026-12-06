/**
 * Increment 3, first part, on a real (in-memory) database: storing pictures, who can reach them,
 * reading with a stand-in reader, the confirm gate, removal after 24 hours, and the stored phrase list.
 * No outside service is called.
 */
import { beforeAll, describe, expect } from "vitest";
import type { Db } from "@/data/db";
import type { ReaderConfig } from "@/reader/config";
import type { PictureReader } from "@/reader/types";
import { ReaderError } from "@/reader/types";
import { ACTORS, AccessRefused, type Actor } from "@/services/access";
import type { Account } from "@/services/accountService";
import { checkOffer } from "@/services/checkService";
import * as uploads from "@/services/uploadService";
import { attachUploadsToCase, attachedUploads, CONFIRM_NEEDED, confirmGate, deleteUpload, getUpload, listReaderLog, newOwnerKey, removeExpiredUploads, storeUpload, uploadAndRead, type UploadOwner } from "@/services/uploadService";
import { offer } from "../support/fakeData";
import { invalidFiles, JPEG_16x12, makePng, WEBP_LOSSY_16x12 } from "../support/images";
import { SHIPPED_PHRASES, SHIPPED_UPLOAD_SETTINGS, SHIPPED_WORDING_RULES } from "../support/phrases";
import { freshDb, makeAccount } from "../support/testDb";
import { tc } from "../support/tc";

let db: Db;
let worker: Account, other: Account, admin: Account;
const T0 = new Date("2026-12-06T08:00:00.000Z");
const plus = (h: number, m = 0, s = 0) => new Date(T0.getTime() + ((h * 60 + m) * 60 + s) * 1000);
const visitor = (): UploadOwner => ({ key: newOwnerKey(), accountId: null });
const png = (note?: string) => makePng(60, 40, note === undefined ? {} : { note });
const count = async (where = "true") => (await db.query<{ n: number }>(`select count(*)::int as n from offer_upload where ${where}`))[0].n;
const wipe = async () => { await db.exec("delete from offer_upload; delete from reader_log;"); };
const quiet = () => {};
const cfg = (reader: PictureReader | null, problem: string | null = null): ReaderConfig => ({ provider: reader?.provider ?? "gemini", model: reader?.model ?? "gemini-3.5-flash-lite", keySet: !!reader, reader, problem });
const answers = (text: string): PictureReader => ({ provider: "test", model: "test-model", read: async () => text });
const FILLED = JSON.stringify({ agentName: "Zarfin Gulf Overseas Services", licenceNumber: "9001/PWR", amountAsked: "350000", offerText: "100% visa guarantee. Pay today." });

beforeAll(async () => {
  db = await freshDb();
  worker = await makeAccount(db, "worker");
  other = await makeAccount(db, "worker");
  admin = await makeAccount(db, "admin");
});

describe("Migration 0005 (FR-34, FR-39, FR-78)", () => {
  tc({ id: "CT-M5-01", req: ["FR-34", "FR-39", "FR-78", "NFR-17"], level: "Component", technique: "Requirements-based", title: "migration 0005 applies on top of 0001 to 0004 and loads the starting list and settings", input: "an empty database; all five migrations", expected: `tables offer_upload, reader_log and warning_phrase exist; ${SHIPPED_PHRASES.length} phrases (all switched on) in three scripts; 4 weights for wording, none a hard rule; 6 stored limits` }, async (t) => {
    const [r] = await db.query<Record<string, number>>(
      `select (select count(*)::int from warning_phrase) as phrases, (select count(*)::int from warning_phrase where active) as active,
              (select count(distinct language)::int from warning_phrase) as scripts,
              (select count(*)::int from scoring_rule where flag_code like 'wording.%') as rules, (select count(*)::int from scoring_rule where flag_code like 'wording.%' and hard_rule) as hard,
              (select count(*)::int from check_setting where key like 'upload.%' or key like 'reader.%') as limits,
              (select count(*)::int from offer_upload) as uploads, (select count(*)::int from reader_log) as log`);
    const s = await uploads.uploadSettings(db);
    t.actual(`${JSON.stringify(r)}; limits: ${JSON.stringify(s)}`);
    expect(r).toEqual({ phrases: SHIPPED_PHRASES.length, active: SHIPPED_PHRASES.length, scripts: 3, rules: 4, hard: 0, limits: 6, uploads: 0, log: 0 });
    expect(s).toEqual(SHIPPED_UPLOAD_SETTINGS);
    expect(s).toEqual(uploads.UPLOAD_DEFAULTS);
  });
  tc({ id: "CT-M5-02", req: ["FR-34", "FR-39"], level: "Component", technique: "Guideline-based", title: "the tables refuse values outside their lists", input: "an upload of kind \"passport\"; an upload of type image/gif; a phrase in language \"french\"; a phrase of category \"other\"; the same phrase twice", expected: "all five refused by the database" }, async (t) => {
    const tries = [
      `insert into offer_upload (public_id, owner_key_hash, kind, content_type, size_bytes, width_px, height_px, content, created_at, expires_at) values ('x1', 'h', 'passport', 'image/png', 1, 1, 1, '\\x00', now(), now())`,
      `insert into offer_upload (public_id, owner_key_hash, kind, content_type, size_bytes, width_px, height_px, content, created_at, expires_at) values ('x2', 'h', 'advertisement', 'image/gif', 1, 1, 1, '\\x00', now(), now())`,
      `insert into warning_phrase (phrase, language, category, explanation) values ('bonjour', 'french', 'promise', 'x')`,
      `insert into warning_phrase (phrase, language, category, explanation) values ('hello there', 'english', 'other', 'x')`,
      `insert into warning_phrase (phrase, language, category, explanation) values ('no interview', 'english', 'no_process', 'x')`,
    ];
    let refused = 0;
    for (const sql of tries) { try { await db.exec(sql); } catch { refused++; } }
    t.actual(`${refused} of ${tries.length} refused`);
    expect(refused).toBe(5);
  });
});

describe("Storing a picture (FR-34, NFR-08)", () => {
  tc({ id: "CT-UP-01", req: ["FR-34"], level: "Component", technique: "Equivalence partitioning", title: "a visitor with no account uploads a PNG, a JPEG and a WebP, one of each kind of upload", input: "three real pictures made in the test; kinds advertisement, chat_screenshot, contract_photo; no account", expected: "3 rows stored with the type found from the bytes, the size, the kind, no account, an expiry 24 hours after the upload; the stored bytes are the bytes sent; the browser is given a random name of 24 letters for each" }, async (t) => {
    await wipe();
    const v = visitor();
    const files = [[png(), "advertisement"], [JPEG_16x12, "chat_screenshot"], [WEBP_LOSSY_16x12, "contract_photo"]] as const;
    const got = [];
    for (const [bytes, kind] of files) got.push(await storeUpload(db, "visitor", v, { bytes, kind }, T0));
    const rows = await db.query<{ public_id: string; kind: string; content_type: string; size_bytes: number; account_id: number | null; expires_at: string; content: Uint8Array; owner_key_hash: string }>("select * from offer_upload order by id");
    t.actual(rows.map((r) => `${r.kind} ${r.content_type} ${r.size_bytes} bytes, account ${r.account_id}, expires ${new Date(r.expires_at).toISOString()}, name of ${r.public_id.length} letters`).join(" | "));
    expect(got.every((g) => g.ok)).toBe(true);
    expect(rows.map((r) => [r.kind, r.content_type, r.size_bytes, r.account_id])).toEqual(files.map(([b, k], i) => [k, ["image/png", "image/jpeg", "image/webp"][i], b.length, null]));
    for (const [i, r] of rows.entries()) {
      expect(Buffer.from(r.content).equals(files[i][0])).toBe(true);
      expect(new Date(r.expires_at).toISOString()).toBe(plus(24).toISOString());
      expect(r.public_id).toMatch(/^[A-Za-z0-9_-]{24}$/);
      expect(r.owner_key_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(r.owner_key_hash).not.toBe(v.key);
    }
    expect(new Set(rows.map((r) => r.public_id)).size).toBe(3);
  });

  const bad = invalidFiles(SHIPPED_UPLOAD_SETTINGS["upload.max_bytes"], SHIPPED_UPLOAD_SETTINGS["upload.max_side_px"]);
  tc({ id: "CT-UP-02", req: ["NFR-08", "FR-34"], level: "Component", technique: "Equivalence partitioning", title: `${bad.length} files that are not an acceptable picture: each gets a message, nothing is stored, nothing is sent to the reader, no error`, input: bad.map((f) => f.name).join("; "), expected: `${bad.length} of ${bad.length} refused with a message; 0 rows stored; the reader is called 0 times; 0 errors thrown` }, async (t) => {
    await wipe();
    let calls = 0, thrown = 0, refused = 0;
    const reader: PictureReader = { provider: "test", model: "m", read: async () => { calls++; return "{}"; } };
    const v = visitor();
    for (const f of bad) {
      try { const r = await uploadAndRead(db, "visitor", v, { bytes: f.bytes, kind: "advertisement" }, cfg(reader), T0, quiet); if (!r.ok && r.message.length > 30) refused++; } catch { thrown++; }
    }
    const stored = await count();
    t.actual(`${refused} of ${bad.length} refused with a message; rows stored: ${stored}; reader calls: ${calls}; errors thrown: ${thrown}`);
    expect([refused, stored, calls, thrown]).toEqual([bad.length, 0, 0, 0]);
  });

  tc({ id: "CT-UP-03", req: ["FR-34"], level: "Component", technique: "Boundary value analysis", title: "the number of pictures one browser can have stored: at the limit and one over; taking one away makes room", input: `limit ${SHIPPED_UPLOAD_SETTINGS["upload.max_per_owner"]}; a visitor uploads ${SHIPPED_UPLOAD_SETTINGS["upload.max_per_owner"] + 1} pictures, removes one, uploads again; another visitor uploads one meanwhile`, expected: "the first 6 stored; the 7th refused with a plain message; the other visitor is not held back; after removing one, the next is stored" }, async (t) => {
    await wipe();
    const v = visitor(), w = visitor();
    const N = SHIPPED_UPLOAD_SETTINGS["upload.max_per_owner"];
    const got = [];
    for (let i = 0; i <= N; i++) got.push(await storeUpload(db, "visitor", v, { bytes: png(), kind: "advertisement" }, T0));
    const others = await storeUpload(db, "visitor", w, { bytes: png(), kind: "advertisement" }, T0);
    const first = got[0];
    const removed = first.ok && (await deleteUpload(db, v, first.upload.publicId));
    const again = await storeUpload(db, "visitor", v, { bytes: png(), kind: "advertisement" }, T0);
    const last = got[N];
    t.actual(`stored: ${got.filter((g) => g.ok).length}; the one over: ${last.ok ? "STORED" : last.message}; other visitor: ${others.ok ? "stored" : "refused"}; removed one: ${removed}; then: ${again.ok ? "stored" : "refused"}`);
    expect(got.map((g) => g.ok)).toEqual([...Array(N).fill(true), false]);
    expect(!last.ok && last.problem).toBe("too_many");
    expect(others.ok && removed && again.ok).toBe(true);
  });

  tc({ id: "CT-UP-04", req: ["FR-34", "NFR-17"], level: "Component", technique: "Boundary value analysis", title: "the limits are stored settings: a change in the table changes what is accepted, with no change to the program", input: "the size limit set to the exact size of the test picture, then to one byte less; the space for all pictures set to less than is stored already", expected: "accepted at the exact size; refused one byte under it; refused with \"space is full\" when the total would pass the stored total; settings put back after" }, async (t) => {
    await wipe();
    const p = png(), v = visitor();
    const set = (k: string, n: number) => db.query("update check_setting set value = $2 where key = $1", [k, n]);
    await set("upload.max_bytes", p.length);
    const a = await storeUpload(db, "visitor", v, { bytes: p, kind: "advertisement" }, T0);
    await set("upload.max_bytes", p.length - 1);
    const b = await storeUpload(db, "visitor", v, { bytes: p, kind: "advertisement" }, T0);
    await set("upload.max_bytes", SHIPPED_UPLOAD_SETTINGS["upload.max_bytes"]);
    await set("upload.total_max_bytes", p.length * 2 - 1);
    const c = await storeUpload(db, "visitor", v, { bytes: p, kind: "advertisement" }, T0);
    await set("upload.total_max_bytes", SHIPPED_UPLOAD_SETTINGS["upload.total_max_bytes"]);
    t.actual(`at the limit: ${a.ok ? "stored" : a.problem}; one byte over: ${b.ok ? "STORED" : b.problem}; total full: ${c.ok ? "STORED" : `${c.problem} — ${c.message}`}`);
    expect([a.ok, !b.ok && b.problem, !c.ok && c.problem]).toEqual([true, "too_large", "store_full"]);
    expect(await count()).toBe(1);
  });
});

describe("Who can reach a picture (NFR-12, NFR-13)", () => {
  tc({ id: "CT-AX-01", req: ["NFR-13", "FR-34"], level: "Component", technique: "Decision table", title: "a visitor's picture: only the browser that sent it gets it", input: "a visitor uploads a picture. It is then asked for by: the same browser; another browser; a browser with no cookie; a signed-in worker; a signed-in admin; the same browser with a changed name; the same browser with the row number in place of the name", expected: "the same browser gets the same bytes; every other one gets nothing" }, async (t) => {
    await wipe();
    const v = visitor();
    const p = png();
    const s = await storeUpload(db, "visitor", v, { bytes: p, kind: "advertisement" }, T0);
    if (!s.ok) throw new Error(s.message);
    const id = s.upload.publicId;
    const [row] = await db.query<{ id: number }>("select id from offer_upload");
    const asks: [string, UploadOwner, string][] = [
      ["same browser", v, id], ["another browser", visitor(), id], ["no cookie", { key: null, accountId: null }, id], ["a worker's account", { key: newOwnerKey(), accountId: worker.id }, id],
      ["an admin's account", { key: newOwnerKey(), accountId: admin.id }, id], ["changed name", v, id.slice(0, -1) + (id.endsWith("A") ? "B" : "A")], ["row number", v, String(row.id)],
    ];
    const got = [];
    for (const [who, o, name] of asks) { const g = await getUpload(db, o, name, plus(0, 1)); got.push([who, g ? (g.bytes.equals(p) ? "the picture" : "OTHER BYTES") : "nothing"]); }
    t.actual(got.map((g) => g.join(": ")).join("; "));
    expect(got.map((g) => g[1])).toEqual(["the picture", "nothing", "nothing", "nothing", "nothing", "nothing", "nothing"]);
  });

  tc({ id: "CT-AX-02", req: ["NFR-13", "NFR-12"], level: "Component", technique: "Decision table", title: "a signed-in worker's picture: only that account gets it, and nobody else can remove, confirm or tie it", input: "worker A uploads while signed in. Then: A from the same browser; A from another browser; worker B; an admin; the same browser after signing out. Worker B and the admin also try to remove it, to name it in their own check, and to tie it to a case", expected: "A gets it from either browser; B, the admin and the signed-out browser get nothing; the attempts of B and the admin change nothing" }, async (t) => {
    await wipe();
    const key = newOwnerKey();
    const a: UploadOwner = { key, accountId: worker.id };
    const s = await storeUpload(db, "worker", a, { bytes: png(), kind: "contract_photo" }, T0);
    if (!s.ok) throw new Error(s.message);
    const id = s.upload.publicId;
    const b: UploadOwner = { key: newOwnerKey(), accountId: other.id }, ad: UploadOwner = { key: newOwnerKey(), accountId: admin.id };
    const who: [string, UploadOwner][] = [["A, same browser", a], ["A, another browser", { key: newOwnerKey(), accountId: worker.id }], ["worker B", b], ["admin", ad], ["same browser, signed out", { key, accountId: null }]];
    const got = [];
    for (const [name, o] of who) got.push(`${name}: ${(await getUpload(db, o, id, plus(1))) ? "the picture" : "nothing"}`);
    const tries = [];
    for (const o of [b, ad]) tries.push(await deleteUpload(db, o, id), (await attachedUploads(db, o, [id], plus(1))).length, await attachUploadsToCase(db, o, [id], 77, plus(1)));
    t.actual(`${got.join("; ")}; attempts of B and the admin (remove, name in a check, tie to a case): ${tries.join(", ")}; rows left: ${await count()}`);
    expect(got.map((g) => g.split(": ")[1])).toEqual(["the picture", "the picture", "nothing", "nothing", "nothing"]);
    expect(tries).toEqual([false, 0, 0, false, 0, 0]);
    expect(await count("case_id is null")).toBe(1);
  });

  tc({ id: "CT-AX-03", req: ["NFR-12", "NFR-13"], level: "Component", technique: "Inspection", title: "the system has no function that lists other people's pictures or gives one to an admin, a moderator or an analyst", input: "every function that the upload part of the system offers; the role table of Increment 3", expected: "no function that lists or searches pictures, except the list of one's OWN unsaved pictures added in the fix round after the live test (listOwnUploads, which takes the owner; its access cases are CT-FL1-08 and CT-FL1-09); every function that reaches a picture takes the owner (browser cookie and account) and nothing else; the role table has no row for seeing other people's pictures" }, async (t) => {
    const names = Object.keys(uploads).filter((k) => typeof (uploads as Record<string, unknown>)[k] === "function").sort();
    const { ROLE_TABLE_3 } = await import("@/services/access");
    t.actual(`functions: ${names.join(", ")}; rows of the role table of Increment 3: ${Object.keys(ROLE_TABLE_3).join(", ")}`);
    // Changed in the fix round after the live test (problem 1): deleteOwnUploads and listOwnUploads were added, both for the asker's own pictures only.
    expect(names).toEqual(["attachUploadsToCase", "attachedUploads", "confirmGate", "deleteOwnUploads", "deleteUpload", "getUpload", "hashOwnerKey", "listOwnUploads", "listReaderLog", "newOwnerKey", "removeExpiredUploads", "storeUpload", "uploadAndRead", "uploadSettings"]);
    expect(names.some((n) => /^(list|search|find|all)Uploads?/i.test(n))).toBe(false);
    expect(names.filter((n) => /^(list|search|find|all)\w*Uploads?$/i.test(n))).toEqual(["listOwnUploads"]);
    // The second part of Increment 3 added rows for one's own cases, account, evidence pack and draft; none is about other people's pictures.
    expect(Object.keys(ROLE_TABLE_3).sort()).toEqual(["account.delete", "case.delete", "case.own", "case.save", "complaint.draft", "evidence.make", "offer.upload", "reader.log.read"]);
    expect(Object.keys(ROLE_TABLE_3).some((k) => /upload\.(list|read|all)|picture/.test(k))).toBe(false);
  });

  tc({ id: "CT-AX-04", req: ["NFR-12", "FR-35"], level: "Component", technique: "Decision table", title: "the record of reads is for the admin only, and holds no picture, person or key", input: `one read is made; then each of ${ACTORS.join(", ")} asks for the record`, expected: "the admin gets the row (time, service, model, outcome, message, time taken); the five others are refused; the table has no column for a picture, an account or a browser" }, async (t) => {
    await wipe();
    await uploadAndRead(db, "visitor", visitor(), { bytes: png(), kind: "advertisement" }, cfg(answers(FILLED)), T0, quiet);
    const got: string[] = [];
    for (const actor of ACTORS) { try { const rows = await listReaderLog(db, actor as Actor); got.push(`${actor}: ${rows.length} row`); } catch (e) { got.push(`${actor}: ${e instanceof AccessRefused ? "refused" : "ERROR"}`); } }
    const cols = (await db.query<{ column_name: string }>("select column_name from information_schema.columns where table_name = 'reader_log' order by ordinal_position")).map((c) => c.column_name);
    t.actual(`${got.join("; ")}; columns: ${cols.join(", ")}`);
    expect(got).toEqual(["visitor: refused", "worker: refused", "returnee: refused", "moderator: refused", "analyst: refused", "admin: 1 row"]);
    expect(cols).toEqual(["id", "happened_at", "provider", "model", "outcome", "message", "took_ms"]);
  });
});

describe("Reading a picture (FR-35, FR-38)", () => {
  tc({ id: "CT-RD-01", req: ["FR-35", "FR-36"], level: "Component", technique: "Use-case / scenario", title: "a picture is read: the values come back for the form, the picture is marked as read and not yet confirmed, and the read is recorded", input: `a PNG; the stand-in reader answers ${FILLED}`, expected: "outcome \"filled\" with the 4 values; the message tells the person to check every box; the row has read_outcome 'filled' and no confirmation time; one row in the record of reads" }, async (t) => {
    await wipe();
    const r = await uploadAndRead(db, "visitor", visitor(), { bytes: png(), kind: "chat_screenshot" }, cfg(answers(FILLED)), T0, quiet);
    const [row] = await db.query<{ read_outcome: string; confirmed_at: string | null }>("select read_outcome, confirmed_at from offer_upload");
    const log = await listReaderLog(db, "admin");
    t.actual(`${r.ok ? `${r.outcome}: ${JSON.stringify(r.fields)} — "${r.message}"` : r.message}; row: ${JSON.stringify(row)}; record: ${log.map((l) => `${l.provider}/${l.model} ${l.outcome}: ${l.message}`).join(" | ")}`);
    expect(r).toMatchObject({ ok: true, outcome: "filled", fields: JSON.parse(FILLED) });
    expect(r.ok && r.message).toMatch(/check every box/i);
    expect(row).toEqual({ read_outcome: "filled", confirmed_at: null });
    expect(log).toHaveLength(1);
    expect(log[0]).toMatchObject({ provider: "test", outcome: "filled", happenedAt: T0.toISOString() });
  });

  const KEY = "AQ.secret-key-000111222333";
  const FAILS: [string, string, ReaderConfig, string, RegExp][] = [
    ["02", "no key is set", { provider: "gemini", model: "gemini-3.5-flash-lite", keySet: false, reader: null, problem: "AI_API_KEY is not set, so pictures cannot be read." }, "not_configured", /not available/],
    ["03", "the service refuses (its message repeats the key)", cfg({ provider: "gemini", model: "m", read: async () => { throw new ReaderError(`Google Gemini answered with error 400. The service said: "API key [key hidden] not valid"`); } }), "service_error", /could not be read/],
    ["04", "the service answers with words, not the fixed form", cfg(answers("Here is what I see in the picture: a job offer.")), "bad_answer", /could not be read/],
    ["05", "the service answers that nothing is written", cfg(answers("{}")), "nothing_read", /Nothing could be read/],
    ["06", "the service does not answer (time limit set to 200 ms)", cfg({ provider: "gemini", model: "m", read: (_p, signal) => new Promise((_, rej) => signal.addEventListener("abort", () => rej(new Error("stopped")))) }), "timeout", /took too long/],
  ];
  for (const [n, name, config, outcome, say] of FAILS) {
    tc({ id: `CT-RD-${n}`, req: ["FR-38", "FR-35", "NFR-07"], level: "Component", technique: "Equivalence partitioning", title: `${name}: the person is told and sent to the form; the cause goes to the server log and the admin's record`, input: `a good PNG; ${name}`, expected: `outcome "${outcome}"; no values; a plain message that says to fill in the form yourself; the picture is kept, marked as not read; one line for the server log and one row in the record, neither with the key; no error thrown; answered in under 5 seconds` }, async (t) => {
      await wipe();
      if (n === "06") await db.query("update check_setting set value = 200 where key = 'reader.time_limit_ms'");
      const lines: string[] = [];
      const started = Date.now();
      const r = await uploadAndRead(db, "visitor", visitor(), { bytes: png(), kind: "advertisement" }, config, T0, (l) => lines.push(l));
      const ms = Date.now() - started;
      if (n === "06") await db.query("update check_setting set value = $1 where key = 'reader.time_limit_ms'", [SHIPPED_UPLOAD_SETTINGS["reader.time_limit_ms"]]);
      const [row] = await db.query<{ read_outcome: string }>("select read_outcome from offer_upload");
      const log = await listReaderLog(db, "admin");
      t.actual(`${r.ok ? `${r.outcome} in ${ms} ms: "${r.message}"` : r.message}; row: ${row?.read_outcome}; server log: ${lines.join(" / ") || "(nothing)"}; record: ${log.map((l) => `${l.provider} ${l.outcome}: ${l.message}`).join(" | ")}`);
      expect(r).toMatchObject({ ok: true, outcome, fields: {} });
      expect(r.ok && r.message).toMatch(say);
      expect(r.ok && r.message).toMatch(/Fill in the form yourself/);
      expect(row.read_outcome).toBe("not_read");
      expect(log).toHaveLength(1);
      expect(log[0].outcome).toBe(outcome);
      expect(lines.length).toBe(outcome === "nothing_read" ? 0 : 1);
      expect(`${lines.join(" ")} ${log[0].message}`).not.toContain(KEY);
      if (n === "02") expect(log[0]).toMatchObject({ provider: "none", message: "AI_API_KEY is not set, so pictures cannot be read." });
      expect(ms).toBeLessThan(5000);
    });
  }

  tc({ id: "CT-RD-07", req: ["FR-35"], level: "Component", technique: "Boundary value analysis", title: "the record of reads keeps the newest 200 rows", input: "205 reads, one after the other", expected: "200 rows kept; the oldest 5 are gone" }, async (t) => {
    await wipe();
    const v = visitor();
    for (let i = 0; i < 205; i++) { const r = await uploadAndRead(db, "visitor", v, { bytes: png(), kind: "advertisement" }, cfg(answers("{}")), plus(0, 0, i), quiet); if (r.ok) await deleteUpload(db, v, r.upload.publicId); }
    const [r] = await db.query<{ n: number; oldest: string }>("select count(*)::int as n, min(happened_at) as oldest from reader_log");
    t.actual(`${r.n} rows; oldest kept: ${new Date(r.oldest).toISOString()}`);
    expect(r.n).toBe(200);
    expect(new Date(r.oldest).toISOString()).toBe(plus(0, 0, 5).toISOString());
  }, 120_000);
});

describe("Confirm before the check (FR-36)", () => {
  tc({ id: "CT-CF-01", req: ["FR-36"], level: "Component", technique: "State transition", title: "the server's gate: read -> not confirmed (refused) -> confirmed (let through) -> stays confirmed", input: "a picture whose details were put into the form; the check is asked for (a) without the confirmation, (b) with it, (c) again without it", expected: "(a) refused with a message to check every box, nothing marked; (b) let through and the picture marked as confirmed at that time; (c) let through, because it was confirmed" }, async (t) => {
    await wipe();
    const v = visitor();
    const r = await uploadAndRead(db, "visitor", v, { bytes: png(), kind: "advertisement" }, cfg(answers(FILLED)), T0, quiet);
    if (!r.ok) throw new Error(r.message);
    const id = r.upload.publicId;
    const a = await confirmGate(db, v, [id], false, plus(0, 1));
    const mid = (await db.query<{ confirmed_at: string | null }>("select confirmed_at from offer_upload"))[0].confirmed_at;
    const b = await confirmGate(db, v, [id], true, plus(0, 2));
    const after = (await db.query<{ confirmed_at: string }>("select confirmed_at from offer_upload"))[0].confirmed_at;
    const c = await confirmGate(db, v, [id], false, plus(0, 3));
    t.actual(`(a) ${a.ok ? "LET THROUGH" : `refused: ${a.message}`}; confirmed then: ${mid}; (b) ${b.ok ? "let through" : "REFUSED"}; confirmed at ${new Date(after).toISOString()}; (c) ${c.ok ? "let through" : "REFUSED"}`);
    expect(a).toMatchObject({ ok: false, message: CONFIRM_NEEDED });
    expect(mid).toBeNull();
    expect(b.ok && c.ok).toBe(true);
    expect(new Date(after).toISOString()).toBe(plus(0, 2).toISOString());
  });

  tc({ id: "CT-CF-02", req: ["FR-36", "FR-38"], level: "Component", technique: "Decision table", title: "what needs a confirmation and what does not", input: "a check with: no picture; a picture that could not be read; a picture that was read; both together; the name of another person's read picture; a name that is not a name", expected: "no picture: let through; not read: let through (the person typed everything); read: confirmation needed; both: needed; another person's picture: not counted (let through, and not marked); bad name: let through" }, async (t) => {
    await wipe();
    const v = visitor(), w = visitor();
    const notRead = await uploadAndRead(db, "visitor", v, { bytes: png(), kind: "advertisement" }, cfg(answers("{}")), T0, quiet);
    const read = await uploadAndRead(db, "visitor", v, { bytes: png(), kind: "advertisement" }, cfg(answers(FILLED)), T0, quiet);
    const theirs = await uploadAndRead(db, "visitor", w, { bytes: png(), kind: "advertisement" }, cfg(answers(FILLED)), T0, quiet);
    if (!notRead.ok || !read.ok || !theirs.ok) throw new Error("set-up");
    const rows: [string, string[]][] = [["no picture", []], ["not read", [notRead.upload.publicId]], ["read", [read.upload.publicId]], ["both", [notRead.upload.publicId, read.upload.publicId]], ["another person's", [theirs.upload.publicId]], ["bad name", ["../../etc/passwd", "1"]]];
    const got = [];
    for (const [name, ids] of rows) got.push(`${name}: ${(await confirmGate(db, v, ids, false, plus(1))).ok ? "let through" : "confirmation needed"}`);
    const sneak = await confirmGate(db, v, [theirs.upload.publicId], true, plus(1));
    const theirRow = (await db.query<{ confirmed_at: string | null }>("select confirmed_at from offer_upload where public_id = $1", [theirs.upload.publicId]))[0];
    t.actual(`${got.join("; ")}; confirming another person's picture marked it: ${theirRow.confirmed_at !== null}`);
    expect(got.map((g) => g.split(": ")[1])).toEqual(["let through", "let through", "confirmation needed", "confirmation needed", "let through", "let through"]);
    expect(sneak.ok && sneak.uploads).toEqual([]);
    expect(theirRow.confirmed_at).toBeNull();
  });
});

describe("Removal after 24 hours (FR-78)", () => {
  tc({ id: "CT-EX-01", req: ["FR-78"], level: "Component", technique: "Boundary value analysis", title: "a picture of a check not saved as a case: kept at 23 h 59 min 59 s, removed at 24 h", input: "a picture uploaded at 08:00:00; the clean-up is run with the clock at +23 h 59 min, +23 h 59 min 59 s, +24 h exactly", expected: "0 removed, 0 removed, 1 removed; the row and its bytes are gone from the database" }, async (t) => {
    await wipe();
    const v = visitor();
    const s = await storeUpload(db, "visitor", v, { bytes: png(), kind: "advertisement" }, T0);
    const got = [];
    for (const at of [plus(23, 59), plus(23, 59, 59), plus(24)]) got.push(`${await removeExpiredUploads(db, at)} removed, ${await count()} left`);
    t.actual(`stored: ${s.ok}; ${got.join(" | ")}`);
    expect(got).toEqual(["0 removed, 1 left", "0 removed, 1 left", "1 removed, 0 left"]);
  });

  tc({ id: "CT-EX-02", req: ["FR-78"], level: "Component", technique: "Equivalence partitioning", title: "a picture tied to a saved case is kept, however old", input: "two pictures uploaded at 08:00; one is tied to case 501 (the link is written directly, as the saved cases come later), also through the function made for it; the clean-up runs at +24 h, +30 days and +1 year", expected: "the picture with no case is removed at +24 h; the two tied to a case are still there after a year, with their bytes, and their owner still gets them" }, async (t) => {
    await wipe();
    const v = visitor();
    const p = png();
    const a = await storeUpload(db, "visitor", v, { bytes: p, kind: "advertisement" }, T0);
    const b = await storeUpload(db, "visitor", v, { bytes: p, kind: "chat_screenshot" }, T0);
    const c = await storeUpload(db, "visitor", v, { bytes: p, kind: "contract_photo" }, T0);
    if (!a.ok || !b.ok || !c.ok) throw new Error("set-up");
    // Since migration 0006 a picture can only be tied to a case that exists, so case 501 is written first.
    await db.query(`insert into saved_case (id, public_id, account_id, saved_at, check_date, verdict_level, verdict_label, offer_type, fingerprint, offer, result, data_used)
                    values (501, 'case-501-for-the-expiry-test', $1, now(), '2026-12-06', 'caution', 'Caution', 'agent', 'f501', '{}', '{}', '[]') on conflict do nothing`, [worker.id]);
    await db.query("update offer_upload set case_id = 501 where public_id = $1", [b.upload.publicId]);
    const tied = await attachUploadsToCase(db, v, [c.upload.publicId], 501, plus(1));
    const removed = [];
    for (const at of [plus(24), plus(24 * 30), plus(24 * 365)]) removed.push(await removeExpiredUploads(db, at));
    const left = (await db.query<{ kind: string; case_id: number }>("select kind, case_id from offer_upload order by id")).map((r) => `${r.kind} (case ${r.case_id})`);
    const still = await getUpload(db, v, b.upload.publicId, plus(24 * 365));
    t.actual(`tied through the function: ${tied}; removed at +24 h, +30 days, +1 year: ${removed.join(", ")}; left: ${left.join(", ")}; owner still gets it: ${!!still && still.bytes.equals(p)}`);
    expect(tied).toBe(1);
    expect(removed).toEqual([1, 0, 0]);
    expect(left).toEqual(["chat_screenshot (case 501)", "contract_photo (case 501)"]);
    expect(still?.bytes.equals(p)).toBe(true);
  });

  tc({ id: "CT-EX-03", req: ["FR-78", "NFR-13"], level: "Component", technique: "State transition", title: "after its keeping time a picture is gone for its owner too, even before any clean-up has run; the next upload or check clears it", input: "a picture uploaded at 08:00; at +24 h its owner asks for it, names it in a check and tries to tie it to a case (no clean-up yet); then anyone uploads a picture", expected: "nothing given, not counted in the check, not tied; the upload of another person removes the old row" }, async (t) => {
    await wipe();
    const v = visitor();
    const s = await uploadAndRead(db, "visitor", v, { bytes: png(), kind: "advertisement" }, cfg(answers(FILLED)), T0, quiet);
    if (!s.ok) throw new Error("set-up");
    const id = s.upload.publicId;
    const before = !!(await getUpload(db, v, id, plus(23, 59, 59)));
    const got = [!!(await getUpload(db, v, id, plus(24))), (await attachedUploads(db, v, [id], plus(24))).length, await attachUploadsToCase(db, v, [id], 9, plus(24))];
    const rowsBefore = await count();
    await storeUpload(db, "visitor", visitor(), { bytes: png(), kind: "advertisement" }, plus(24));
    const old = await count(`public_id = '${id}'`);
    t.actual(`one second before: given ${before}; at +24 h: given ${got[0]}, counted in a check ${got[1]}, tied ${got[2]}; rows before the next upload: ${rowsBefore}; old row after it: ${old}`);
    expect(before).toBe(true);
    expect(got).toEqual([false, 0, 0]);
    expect([rowsBefore, old]).toEqual([1, 0]);
  });

  tc({ id: "CT-EX-04", req: ["FR-78", "NFR-17"], level: "Component", technique: "Boundary value analysis", title: "the keeping time is a stored setting", input: "upload.keep_hours set to 1; a picture uploaded at 08:00; clean-up at +59 min 59 s and at +1 h", expected: "kept, then removed; the setting is put back" }, async (t) => {
    await wipe();
    await db.query("update check_setting set value = 1 where key = 'upload.keep_hours'");
    await storeUpload(db, "visitor", visitor(), { bytes: png(), kind: "advertisement" }, T0);
    const got = [await removeExpiredUploads(db, plus(0, 59, 59)), await removeExpiredUploads(db, plus(1))];
    await db.query("update check_setting set value = 24 where key = 'upload.keep_hours'");
    t.actual(`removed at +59 min 59 s: ${got[0]}; at +1 h: ${got[1]}`);
    expect(got).toEqual([0, 1]);
  });

  tc({ id: "CT-EX-05", req: ["FR-78", "NFR-13"], level: "Component", technique: "Equivalence partitioning", title: "when an account is deleted, its pictures that are not in a case go with it", input: "a worker uploads a picture while signed in; the account row is deleted", expected: "the picture is gone" }, async (t) => {
    await wipe();
    const temp = await makeAccount(db, "worker");
    await storeUpload(db, "worker", { key: newOwnerKey(), accountId: temp.id }, { bytes: png(), kind: "advertisement" }, T0);
    const before = await count();
    await db.query("delete from session where account_id = $1", [temp.id]);
    await db.query("delete from account where id = $1", [temp.id]);
    t.actual(`pictures before: ${before}; after the account was deleted: ${await count()}`);
    expect([before, await count()]).toEqual([1, 0]);
  });
});

describe("The stored list of warning phrases, through the database (FR-39, NFR-16)", () => {
  const WORDS = "Work permit ready in 7 days. No interview.";
  const run = async (text: string | null, over: Record<string, unknown> = {}) => checkOffer(db, "visitor", offer({ offerType: "direct", destinationCountry: "Qatar", jobTitle: "Cook", offerText: text, ...over }), "2026-12-06");
  const wording = (r: { findings: { code: string; title: string }[] }) => r.findings.filter((f) => f.code.startsWith("wording.")).map((f) => f.title);

  tc({ id: "CT-WD-01", req: ["FR-39", "NFR-16"], level: "Component", technique: "State transition", title: "a phrase added, switched off, switched on and removed in the table changes the next check, with no change to the program", input: `words "${WORDS}". The table: (a) as shipped; (b) the row "ready in 7 days" added; (c) that row switched off; (d) switched on again; (e) removed; (f) the shipped row "no interview" switched off, then on again`, expected: "(a) 1 finding (no interview); (b) 2 findings; (c) 1; (d) 2; (e) 1; (f) none of the stored phrases found, then 1 again" }, async (t) => {
    const n = async () => (await run(WORDS)).findings.filter((f) => f.code.startsWith("wording.") && f.kind === "attention").length;
    const got = [await n()];
    await db.query("insert into warning_phrase (phrase, language, category, explanation) values ('ready in 7 days', 'english', 'promise', 'A work permit takes the time that the offices need. A fixed number of days cannot be promised.')");
    got.push(await n());
    await db.query("update warning_phrase set active = false where phrase = 'ready in 7 days'"); got.push(await n());
    await db.query("update warning_phrase set active = true where phrase = 'ready in 7 days'"); got.push(await n());
    await db.query("delete from warning_phrase where phrase = 'ready in 7 days'"); got.push(await n());
    await db.query("update warning_phrase set active = false where phrase = 'no interview'"); got.push(await n());
    const none = wording(await run(WORDS));
    await db.query("update warning_phrase set active = true where phrase = 'no interview'"); got.push(await n());
    t.actual(`findings: ${got.join(", ")}; with "no interview" switched off: ${none.join(" | ")}`);
    expect(got).toEqual([1, 2, 1, 2, 1, 0, 1]);
    expect(none).toEqual(["Words of the offer: none of the stored warning phrases was found"]);
  });

  tc({ id: "CT-WD-02", req: ["FR-39", "FR-29", "NFR-17"], level: "Component", technique: "Boundary value analysis", title: "the weights of the wording flags come from the stored table", input: `a direct offer with the words "no interview"; the stored weight of wording.no_process (${SHIPPED_WORDING_RULES.find((r) => r.flagCode === "wording.no_process")!.points}) is then set to 50 and put back`, expected: "Caution with the stored points; Danger by points when the weight is 50; Caution again" }, async (t) => {
    const v = async () => { const r = await run("no interview", { amountAsked: 9200, paymentRoute: "company_account" }); return `${r.verdict?.label} ${r.flags.find((f) => f.code === "wording.no_process")?.points}`; };
    const got = [await v()];
    await db.query("update scoring_rule set points = 50 where flag_code = 'wording.no_process'"); got.push(await v());
    await db.query("update scoring_rule set points = 10 where flag_code = 'wording.no_process'"); got.push(await v());
    t.actual(got.join(" | "));
    expect(got).toEqual(["Caution 10", "Danger 50", "Caution 10"]);
  });

  tc({ id: "CT-WD-03", req: ["FR-39", "FR-37"], level: "Component", technique: "Equivalence partitioning", title: "Urdu words go into the check and come back out unchanged, and the Urdu phrases of the stored list are found", input: `direct offer; words "ویزا پکا ہے۔ انٹرویو نہیں ہوگا۔ جلدی کریں"`, expected: "the result carries the same words, letter for letter; 3 findings, each quoting the Urdu words" }, async (t) => {
    const text = "ویزا پکا ہے۔ انٹرویو نہیں ہوگا۔ جلدی کریں";
    const r = await run(text);
    const titles = wording(r);
    t.actual(`words in the result: ${r.offer.offerText}; findings: ${titles.join(" | ")}`);
    expect(r.offer.offerText).toBe(text);
    expect(titles).toHaveLength(3);
    expect(titles.every((x) => /[\u0600-\u06FF]/.test(x))).toBe(true);
  });

  tc({ id: "CT-WD-04", req: ["FR-39", "NFR-01"], level: "Component", technique: "Requirements-based", title: "the list is asked for only when there are words to compare", input: "the same direct offer, once with no words and once with words; the questions put to the database are counted", expected: "no words: 0 questions about warning_phrase; with words: exactly 1" }, async (t) => {
    const statements: string[] = [];
    const counted = { statements, db: { ...db, kind: db.kind, query: (sql: string, params?: unknown[]) => { statements.push(sql); return db.query(sql, params); }, exec: (sql: string) => { statements.push(sql); return db.exec(sql); }, tx: db.tx.bind(db), close: db.close.bind(db) } as Db };
    await checkOffer(counted.db, "visitor", offer({ offerType: "direct", destinationCountry: "Qatar", offerText: null }), "2026-12-06");
    const a = counted.statements.filter((s) => /warning_phrase/.test(s)).length;
    await checkOffer(counted.db, "visitor", offer({ offerType: "direct", destinationCountry: "Qatar", offerText: "no interview" }), "2026-12-06");
    const b = counted.statements.filter((s) => /warning_phrase/.test(s)).length - a;
    t.actual(`no words: ${a}; with words: ${b}`);
    expect([a, b]).toEqual([0, 1]);
  });
});

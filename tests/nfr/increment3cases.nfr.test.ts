/**
 * Measured checks for the second part of Increment 3: the evidence pack, saved cases and deleting
 * (FR-40, FR-44, FR-45, FR-46, FR-79), that the check itself got no slower (NFR-01), and that a
 * stored case gives its verdict again (NFR-18). Services and a local test database (Postgres inside
 * the test process); no hosted database and no outside service is in these numbers.
 */
import { randomBytes } from "node:crypto";
import { crc32, deflateSync } from "node:zlib";
import { beforeAll, describe, expect } from "vitest";
import { PDFDocument } from "pdf-lib";
import type { Db } from "@/data/db";
import type { Offer } from "@/domain/types";
import { deleteAccount, type Account } from "@/services/accountService";
import { deleteCase, getCase, listCases, packForCase, reproduceCase, saveCase } from "@/services/caseService";
import { checkOffer } from "@/services/checkService";
import { importOfficialFiles } from "@/services/importService";
import { newOwnerKey, storeUpload, type UploadOwner } from "@/services/uploadService";
import { countingDb } from "../support/countingDb";
import { offer } from "../support/fakeData";
import { goodPage, specialPage } from "../support/fixtureSet";
import { makePng } from "../support/images";
import { SHIPPED_UPLOAD_SETTINGS } from "../support/phrases";
import { specialJobsPage } from "../support/syntheticJobs";
import { asActor, freshDb, makeAccount } from "../support/testDb";
import { tc } from "../support/tc";

let db: Db;
let admin: Account, worker: Account;
const TODAY = "2026-12-06";
const NOW = new Date("2026-12-06T08:00:00.000Z");
const MAX = SHIPPED_UPLOAD_SETTINGS["upload.max_bytes"];
const percentile = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
const stats = (ms: number[]) => { const s = [...ms].sort((a, b) => a - b); return { median: Math.round(percentile(s, 50)), p95: Math.round(percentile(s, 95)), max: Math.round(s[s.length - 1]) }; };
const timed = async <T>(fn: () => Promise<T>): Promise<[T, number]> => { const s = performance.now(); const r = await fn(); return [r, performance.now() - s]; };
const own = (a: Account): UploadOwner => ({ key: newOwnerKey(), accountId: a.id });
const AGENT: Partial<Offer> = { licenceNumber: "9001/PWR", agentName: "Northgate Falcon Overseas Services", phone: "091-9000111", officeCity: "Peshawar", destinationCountry: "Saudi Arabia", jobTitle: "Truck Driver", promisedSalary: 1500, amountAsked: 60000, paymentRoute: "company_account", permissionNumber: "7700001", district: "Peshawar", offerText: "100% visa guarantee. Pay today." };
const NO_LICENCE: Partial<Offer> = { agentName: "Kestrel Dune Travels", phone: "0399-1234567", officeCity: "Peshawar", destinationCountry: "Saudi Arabia", jobTitle: "Driver", amountAsked: 350000, paymentRoute: "cash_no_receipt", district: "Peshawar", offerText: "100% visa guarantee. Pay today, seats are limited." };
const DIRECT: Partial<Offer> = { offerType: "direct", destinationCountry: "Qatar", jobTitle: "Cook", amountAsked: 9200, paymentRoute: "company_account", district: "Peshawar" };
/**
 * A PNG of very nearly the largest size an upload may have, whose points are truly random (so it cannot be
 * packed smaller: the hardest picture of its size to take apart and put into a PDF). 1180 x 1180 points.
 */
const bigPicture = (side = 1180): Buffer => {
  const raw = randomBytes((1 + side * 3) * side);
  for (let y = 0; y < side; y++) raw[y * (1 + side * 3)] = 0;
  const chunk = (type: string, data: Buffer) => { const head = Buffer.alloc(4); head.writeUInt32BE(data.length, 0); const body = Buffer.concat([Buffer.from(type, "latin1"), data]); const sum = Buffer.alloc(4); sum.writeUInt32BE(crc32(body) >>> 0, 0); return Buffer.concat([head, body, sum]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(side, 0); ihdr.writeUInt32BE(side, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 0 })), chunk("IEND", Buffer.alloc(0))]);
};
const saveOne = async (a: Account, o: Partial<Offer>, pictures: Buffer[] = []) => {
  const owner = own(a);
  const ids: string[] = [];
  for (const bytes of pictures) { const s = await storeUpload(db, "worker", owner, { bytes, kind: "advertisement" }, NOW); if (!s.ok) throw new Error(s.message); ids.push(s.upload.publicId); }
  const r = await saveCase(db, "worker", a, offer(o), owner, ids, NOW, TODAY);
  if (!r.ok) throw new Error(r.message);
  return r.caseId;
};

beforeAll(async () => {
  db = await freshDb();
  admin = await makeAccount(db, "admin", "admin.measure@example.test");
  worker = await makeAccount(db, "worker", "worker.measure@example.test");
  const res = await importOfficialFiles(db, { actor: asActor(admin), files: [specialPage(), goodPage(1), goodPage(2), specialJobsPage()], collectionDate: "2026-12-01", today: TODAY });
  if (res.files.some((f) => f.outcome !== "accepted")) throw new Error("set-up import");
}, 120_000);

describe("Non-functional requirements measured (Increment 3, second part)", () => {
  tc({ id: "NT3-05", req: ["NFR-01", "NFR-09"], level: "NFR", technique: "Performance measurement", title: "the check itself is untouched by saved cases, the evidence pack and the drafts: same number of queries, same time", input: "three offers (through a licensed agent with every detail; through an agent with no licence found; direct), each checked 50 times with the queries counted, before any case exists and again when the account holds 60 saved cases with pictures", expected: "the number of queries of a check is the same with and without saved cases, and within the limits of the fix round (at most 14 through an agent, at most 7 direct); 95 of 100 checks under 3 seconds" }, async (t) => {
    const c = countingDb(db);
    const measure = async () => {
      const out: Record<string, { queries: number; ms: ReturnType<typeof stats> }> = {};
      for (const [name, o] of [["licensed agent", AGENT], ["no licence found", NO_LICENCE], ["direct", DIRECT]] as const) {
        const ms: number[] = []; let q = 0;
        for (let i = 0; i < 50; i++) { c.reset(); const [, d] = await timed(() => checkOffer(c.db, "worker", offer(o), TODAY)); ms.push(d); q = Math.max(q, c.count()); }
        out[name] = { queries: q, ms: stats(ms) };
      }
      return out;
    };
    const before = await measure();
    const small = makePng(60, 40);
    for (let i = 0; i < 60; i++) await saveOne(worker, { ...AGENT, amountAsked: 60000 + i }, i % 3 === 0 ? [small] : []);
    const after = await measure();
    await db.exec("delete from saved_case; delete from offer_upload;");
    const line = (m: typeof before) => Object.entries(m).map(([k, v]) => `${k}: ${v.queries} queries, median ${v.ms.median} ms, 95th ${v.ms.p95} ms, slowest ${v.ms.max} ms`).join("; ");
    t.actual(`no saved cases -> ${line(before)} | 60 saved cases, 20 pictures -> ${line(after)}. Limits of the fix-round case CT-DN-05: 14 through an agent, 7 direct. Local test database.`);
    for (const k of Object.keys(before)) expect(after[k].queries).toBe(before[k].queries);
    expect(Math.max(before["licensed agent"].queries, before["no licence found"].queries)).toBeLessThanOrEqual(14);
    expect(before.direct.queries).toBeLessThanOrEqual(7);
    expect(Math.max(...Object.values(after).map((v) => v.ms.p95))).toBeLessThan(3000);
  }, 300_000);

  tc({ id: "NT3-06", req: ["FR-40"], level: "NFR", technique: "Performance measurement", title: "time to make an evidence pack with no picture, one picture and three pictures of the largest size", input: `a saved case of the offer through an agent with no licence found, with 0, 1 and 3 PNG pictures of 576 x 576 random points, about 996,000 bytes each (changed in the fix round after the live test: the offer form now sends pictures of at most 1,000,000 bytes, and a pack is kept under 4,000,000 bytes, so a picture of ${MAX} bytes is listed in the pack, not placed; that case is UT-FL6-02); the pack of each is made 5 times (3 times for three pictures); time taken from the request to the finished file, reading the case and its pictures from the database included`, expected: "no limit is set in the requirements; the numbers are recorded. Asked of this build: no picture under 1 second, three pictures under 20 seconds, and every pack a PDF with the pictures in it, at most 4,000,000 bytes" }, async (t) => {
    const big = bigPicture(576);
    const rows: string[] = [];
    const worst: Record<number, number> = {}; const placed: number[] = []; const sizes: number[] = [];
    for (const n of [0, 1, 3]) {
      const id = await saveOne(worker, { ...NO_LICENCE, amountAsked: 350000 + n }, Array.from({ length: n }, () => big));
      const ms: number[] = []; let size = 0;
      for (let i = 0; i < (n === 3 ? 3 : 5); i++) { const [p, d] = await timed(() => packForCase(db, "worker", worker, id, NOW)); if (!p || !p.ok) throw new Error("no pack"); if (Buffer.from(p.bytes.subarray(0, 5)).toString("latin1") !== "%PDF-") throw new Error("not a PDF"); size = p.bytes.length; ms.push(d); if (i === 0) { const doc = await PDFDocument.load(p.bytes); placed.push(doc.getPageCount()); } }
      const s = stats(ms); worst[n] = s.max; sizes.push(size);
      rows.push(`${n} picture${n === 1 ? "" : "s"}: median ${s.median} ms, slowest ${s.max} ms, file of ${size} bytes`);
    }
    await db.exec("delete from saved_case; delete from offer_upload;");
    t.actual(`${rows.join(" | ")}; pages ${placed.join("/")}. Picture: ${big.length} bytes. Local test database (slow at reading and storing large values); not a hosted database, not the hosting service.`);
    expect(big.length).toBeGreaterThan(1_000_000 - 20000);
    expect(big.length).toBeLessThanOrEqual(1_000_000);
    expect(sizes[2]).toBeGreaterThan(big.length * 3 * 0.9); // all three really are in the file
    expect(sizes[2]).toBeLessThanOrEqual(4_000_000);
    expect(placed[1] - placed[0]).toBe(1); // each picture stands on a page of its own
    expect(placed[2] - placed[0]).toBe(3);
    expect(sizes[1]).toBeGreaterThan(big.length * 0.9); // the picture really is in the file
    expect(worst[0]).toBeLessThan(1000);
    expect(worst[3]).toBeLessThan(20000);
  }, 300_000);

  tc({ id: "NT3-07", req: ["FR-44", "FR-45", "FR-46", "FR-79", "NFR-13"], level: "NFR", technique: "Performance measurement", title: "time to save a case, to list 100 cases, to open and delete one, and to delete an account that has 100 cases", input: "one worker account; 100 different offers are saved as cases (every tenth with one small picture; 100 is the stored limit of cases for one account); then My cases is listed 20 times; one case is opened 20 times; 10 cases are deleted one by one; then the account is deleted with the 90 cases left", expected: "no limit is set in the requirements; the numbers are recorded. Asked of this build: a save under 2 seconds, the list under 1 second, one delete under 1 second, deleting the account under 5 seconds; afterwards no row of the account, its cases or its pictures is left" }, async (t) => {
    const w = await makeAccount(db, "worker", "hundred.cases@example.test");
    const small = makePng(60, 40);
    const saves: number[] = []; const ids: string[] = [];
    for (let i = 0; i < 100; i++) { const [id, d] = await timed(() => saveOne(w, { ...AGENT, amountAsked: 30000 + i }, i % 10 === 0 ? [small] : [])); ids.push(id); saves.push(d); }
    const lists: number[] = []; let n = 0;
    for (let i = 0; i < 20; i++) { const [l, d] = await timed(() => listCases(db, "worker", w)); n = l.length; lists.push(d); }
    const opens: number[] = [];
    for (let i = 0; i < 20; i++) { const [, d] = await timed(() => getCase(db, "worker", w, ids[i * 5])); opens.push(d); }
    const deletes: number[] = [];
    for (let i = 0; i < 10; i++) { const [ok, d] = await timed(() => deleteCase(db, "worker", w, ids[i])); if (!ok) throw new Error("not deleted"); deletes.push(d); }
    const [{ left }] = await db.query<{ left: number }>("select count(*)::int as left from saved_case where account_id = $1", [w.id]);
    const [gone, dMs] = await timed(() => deleteAccount(db, "worker", w, "test-password-1"));
    const [after] = await db.query<{ a: number; c: number; u: number; s: number }>("select (select count(*)::int from account where id = $1) as a, (select count(*)::int from saved_case where account_id = $1) as c, (select count(*)::int from offer_upload where account_id = $1) as u, (select count(*)::int from session where account_id = $1) as s", [w.id]);
    const sv = stats(saves), ls = stats(lists), op = stats(opens), dl = stats(deletes);
    t.actual(`save (the check is made again and stored): median ${sv.median} ms, 95th ${sv.p95} ms, slowest ${sv.max} ms | list of ${n} cases: median ${ls.median} ms, slowest ${ls.max} ms | open one case: median ${op.median} ms, slowest ${op.max} ms | delete one case: median ${dl.median} ms, slowest ${dl.max} ms | delete the account with ${left} cases: ${Math.round(dMs)} ms, deleted ${gone.ok} | rows left: account ${after.a}, cases ${after.c}, pictures ${after.u}, sessions ${after.s}. Local test database.`);
    expect(n).toBe(100);
    expect(left).toBe(90);
    expect(gone.ok).toBe(true);
    expect([after.a, after.c, after.u, after.s]).toEqual([0, 0, 0, 0]);
    expect(sv.p95).toBeLessThan(2000);
    expect(ls.max).toBeLessThan(1000);
    expect(dl.max).toBeLessThan(1000);
    expect(dMs).toBeLessThan(5000);
  }, 300_000);

  tc({ id: "NT3-08", req: ["NFR-18", "FR-44"], level: "NFR", technique: "Requirements-based", title: "NFR-18 measure: 20 stored cases, each worked out again from what it holds, give the stored verdict", input: "20 different offers (through licensed agents with each licence status of the test list, with no licence found, with a name like a licensed one, direct, with and without money, permission and warning words) are saved; then every licence is set to Cancelled, the fees and the verdict limits are changed and all warning phrases are switched off; then each case is worked out again from its own stored record", expected: "20 of 20 give the same verdict, reasons, findings and dates as stored" }, async (t) => {
    const w = await makeAccount(db, "worker", "twenty.cases@example.test");
    const base: Partial<Offer>[] = [
      AGENT, NO_LICENCE, DIRECT, { ...AGENT, amountAsked: 22200, offerText: null },
      ...["9002/LHR", "9003/KAR", "9004/RWP", "9005/SKT", "9006/GRT", "9007/PWR"].map((l) => ({ licenceNumber: l, destinationCountry: "Qatar", jobTitle: "Mason", amountAsked: 40000, paymentRoute: "personal_account" as const, district: "Lahore" })),
      { agentName: "Northgate Falcon Overseas Service", officeCity: "Peshawar", destinationCountry: "Oman", jobTitle: "Welder", amountAsked: 22200 },
      { ...DIRECT, amountAsked: 90000, paymentRoute: "cash_no_receipt" as const, offerText: "Jaldi karein. Interview nahi hoga." },
      { ...AGENT, permissionNumber: "9999999" }, { ...AGENT, promisedSalary: 9000 }, { ...AGENT, jobTitle: "Doctor" }, { ...AGENT, destinationCountry: "Kuwait" },
      { ...AGENT, phone: "0300-0000000" }, { ...AGENT, district: "Chiniot" }, { licenceNumber: "9001/PWR" }, { ...NO_LICENCE, amountAsked: null, paymentRoute: null },
    ];
    const ids: string[] = [];
    for (const o of base) ids.push(await saveOne(w, o));
    await db.exec("create temp table k_set as select * from check_setting; create temp table k_fee as select * from legal_fee; create temp table k_ph as select id, active from warning_phrase; create temp table k_lic as select id, status from licence;");
    await db.exec("update licence set status = 'Cancelled'; update check_setting set value = 1 where key like 'verdict.%'; update legal_fee set amount = amount + 7000; update warning_phrase set active = false;");
    let same = 0, freshDiffer = 0; const labels: Record<string, number> = {};
    for (const id of ids) {
      const c = (await getCase(db, "worker", w, id))!;
      const again = await reproduceCase(c);
      if (again.same) same++;
      labels[c.verdictLabel] = (labels[c.verdictLabel] ?? 0) + 1;
      const fresh = await checkOffer(db, "worker", c.offer, TODAY);
      if (JSON.stringify(fresh.verdict) !== JSON.stringify(c.result.verdict) || fresh.flags.length !== c.result.flags.length) freshDiffer++;
    }
    await db.exec("update check_setting s set value = k.value from k_set k where k.key = s.key; update legal_fee f set amount = k.amount from k_fee k where k.id = f.id; update warning_phrase p set active = k.active from k_ph k where k.id = p.id; update licence l set status = k.status from k_lic k where k.id = l.id; drop table k_set; drop table k_fee; drop table k_ph; drop table k_lic;");
    t.actual(`${same} of ${ids.length} stored cases gave the stored result again in every part (${Object.entries(labels).map(([k, v]) => `${v} ${k}`).join(", ")}); a fresh check after the changes differed from the stored one for ${freshDiffer} of them, so the changes were real`);
    expect(ids.length).toBe(20);
    expect(same).toBe(20);
    expect(freshDiffer).toBeGreaterThan(10);
  }, 300_000);
});

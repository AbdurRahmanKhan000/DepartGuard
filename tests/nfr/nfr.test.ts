/**
 * Measured checks of the non-functional requirements that Increment 1 must meet,
 * at the level of the services and the database. (The same are measured again
 * through the browser in tests/system/02-nfr.spec.ts.)
 */
import fs from "node:fs";
import { beforeAll, describe, expect } from "vitest";
import type { Db } from "@/data/db";
import { countLicences } from "@/data/licenceRepo";
import { licenceListPageReader } from "@/importer/licenceListPage";
import type { LicenceRow } from "@/importer/types";
import { checkOffer } from "@/services/checkService";
import { importOfficialFiles } from "@/services/importService";
import type { Account } from "@/services/accountService";
import { goodPage, invalidFiles } from "../support/fixtureSet";
import { offer } from "../support/fakeData";
import { licencesOnPage, type SyntheticLicence } from "../support/syntheticPages";
import { asActor, freshDb, makeAccount } from "../support/testDb";
import { tc } from "../support/tc";

const TODAY = "2026-12-05";
let db: Db;
let admin: Account;
const codes = (r: { findings: { code: string }[] }) => r.findings.map((f) => f.code);

/** Changes one or two characters of a title: replace, drop, add or swap, chosen by the position in the set. */
export function alter(title: string, i: number): { text: string; changes: number } {
  const changes = i % 2 === 0 ? 1 : 2;
  let s = title;
  for (let c = 0; c < changes; c++) {
    const letters = [...s].map((ch, k) => (/[a-z]/i.test(ch) ? k : -1)).filter((k) => k > 0);
    const at = letters[(i * 7 + c * 11 + 3) % letters.length];
    const kind = (i + c) % 4;
    const other = s[at].toLowerCase() === "x" ? "q" : "x";
    if (kind === 0) s = s.slice(0, at) + other + s.slice(at + 1); // replace
    else if (kind === 1) s = s.slice(0, at) + s.slice(at + 1); // drop
    else if (kind === 2) s = s.slice(0, at) + other + s.slice(at); // add
    else if (at + 1 < s.length && /[a-z]/i.test(s[at + 1]) && s[at + 1] !== s[at]) s = s.slice(0, at) + s[at + 1] + s[at] + s.slice(at + 2); // swap
    else s = s.slice(0, at) + other + s.slice(at + 1);
  }
  return { text: s, changes };
}

const percentile = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];

describe("Non-functional requirements measured (Increment 1)", () => {
  beforeAll(async () => { db = await freshDb(); admin = await makeAccount(db, "admin"); });

  tc({ id: "NT-10", req: ["NFR-10", "FR-02"], level: "NFR", technique: "Performance measurement", title: "import of 110 page files in one action", input: "110 synthetic page files of 50 licences each (5,500 licences), one upload call, empty database", expected: "all 110 imported within 5 minutes (300 seconds)" }, async (t) => {
    const files = Array.from({ length: 110 }, (_, i) => goodPage(i + 1));
    const started = performance.now();
    const res = await importOfficialFiles(db, { actor: asActor(admin), files, collectionDate: TODAY, today: TODAY });
    const seconds = (performance.now() - started) / 1000;
    const added = res.files.reduce((n, f) => n + f.rowsAdded, 0);
    t.actual(`${res.files.filter((f) => f.outcome === "accepted").length} of 110 files imported, ${added} licences added, in ${seconds.toFixed(1)} seconds`);
    expect(res.files.every((f) => f.outcome === "accepted")).toBe(true);
    expect(added).toBe(5500);
    expect(seconds).toBeLessThan(300);
  });

  tc({ id: "NT-10b", req: ["NFR-10", "FR-04"], level: "NFR", technique: "Performance measurement", title: "a full refresh: the same 110 files uploaded again", input: "the same 110 files, database already holding them", expected: "0 added, 5,500 unchanged, within 5 minutes" }, async (t) => {
    const files = Array.from({ length: 110 }, (_, i) => goodPage(i + 1));
    const started = performance.now();
    const res = await importOfficialFiles(db, { actor: asActor(admin), files, collectionDate: TODAY, today: TODAY });
    const seconds = (performance.now() - started) / 1000;
    const sum = (k: "rowsAdded" | "rowsUnchanged" | "rowsUpdated") => res.files.reduce((n, f) => n + f[k], 0);
    t.actual(`added ${sum("rowsAdded")}, updated ${sum("rowsUpdated")}, unchanged ${sum("rowsUnchanged")}, in ${seconds.toFixed(1)} seconds`);
    expect([sum("rowsAdded"), sum("rowsUpdated"), sum("rowsUnchanged")]).toEqual([0, 0, 5500]);
    expect(seconds).toBeLessThan(300);
  });

  tc({ id: "NT-09", req: ["NFR-09", "NFR-01"], level: "NFR", technique: "Performance measurement", title: "100 checks with more than 6,000 licences stored", input: "10 more pages loaded (6,000 licences in all); 100 checks on typed details: 25 by licence number, 25 by exact name with phone and city, 25 by an altered name with a wrong phone and city, 25 by a name not on the list", expected: "at least 95 of the 100 return within 3 seconds" }, async (t) => {
    await importOfficialFiles(db, { actor: asActor(admin), files: Array.from({ length: 10 }, (_, i) => goodPage(111 + i)), collectionDate: TODAY, today: TODAY });
    const stored = await countLicences(db);
    const sample = Array.from({ length: 25 }, (_, i) => licencesOnPage(1 + i * 4)[i * 2]);
    const offers = [
      ...sample.map((l) => offer({ licenceNumber: `${l.number}/${l.zone}`, agentName: l.title, phone: l.phones[0] ?? null, officeCity: l.city || null })),
      ...sample.map((l) => offer({ agentName: l.title, phone: l.phones[0] ?? "0300-0000000", officeCity: l.city || "Quetta" })),
      ...sample.map((l, i) => offer({ agentName: alter(l.title, i).text, phone: "0300-5550000", officeCity: "Quetta" })),
      ...sample.map((_, i) => offer({ agentName: `Unlisted Venture Number ${i} Holdings`, phone: "0300-5550000", officeCity: "Quetta" })),
    ];
    const times: number[] = [];
    for (const o of offers) {
      const started = performance.now();
      const r = await checkOffer(db, "visitor", o, TODAY);
      times.push(performance.now() - started);
      expect(r.ran).toBe(true);
    }
    const sorted = [...times].sort((a, b) => a - b);
    const within = times.filter((x) => x <= 3000).length;
    t.actual(`${stored} licences stored; ${within} of 100 within 3 seconds; fastest ${sorted[0].toFixed(0)} ms, middle ${percentile(sorted, 50).toFixed(0)} ms, 95th ${percentile(sorted, 95).toFixed(0)} ms, slowest ${sorted[99].toFixed(0)} ms`);
    expect(stored).toBeGreaterThanOrEqual(6000);
    expect(within).toBeGreaterThanOrEqual(95);
  });

  tc({ id: "NT-05", req: ["NFR-05"], level: "NFR", technique: "Requirements-based", title: "the same offer checked 100 times against the same stored data", input: "name altered by one letter, wrong phone, wrong city, against the 6,000 stored licences; 100 checks", expected: "the same findings and closest list 100 times" }, async (t) => {
    const l = licencesOnPage(3)[10];
    const o = offer({ agentName: alter(l.title, 0).text, phone: "0300-5550000", officeCity: "Quetta", licenceNumber: null });
    const first = JSON.stringify(await checkOffer(db, "visitor", o, TODAY));
    let same = 0;
    for (let i = 0; i < 100; i++) if (JSON.stringify(await checkOffer(db, "visitor", o, TODAY)) === first) same++;
    t.actual(`${same} of 100 identical; findings: ${codes(JSON.parse(first)).join(", ")}`);
    expect(same).toBe(100);
  });

  const pick50 = (): SyntheticLicence[] => {
    const out: SyntheticLicence[] = [];
    for (let p = 1; out.length < 50; p++) {
      const l = licencesOnPage(p * 2).find((x, i) => i >= (p % 7) && x.phones.length > 0 && x.city);
      if (l) out.push(l);
    }
    return out;
  };

  tc({ id: "NT-06a", req: ["NFR-06", "FR-14"], level: "NFR", technique: "Requirements-based", title: "copycat detection: 50 licensed titles each altered by one or two characters", input: "50 stored titles (synthetic set), 25 altered by one character and 25 by two (replace, drop, add or swap), each entered with a phone and a city that are not the licence's, no licence number", expected: "at least 48 of the 50 flagged as a possible copycat" }, async (t) => {
    let flagged = 0, one = 0, two = 0;
    const missed: string[] = [];
    for (const [i, l] of pick50().entries()) {
      const a = alter(l.title, i);
      const r = await checkOffer(db, "visitor", offer({ agentName: a.text, phone: "0300-5550000", officeCity: "Quetta" }), TODAY);
      const f = r.findings.find((x) => x.code === "copycat.possible");
      if (f && f.detail.includes(l.title)) { flagged++; if (a.changes === 1) one++; else two++; } else missed.push(`${l.title} -> ${a.text}`);
    }
    t.actual(`${flagged} of 50 flagged, each naming the right licensed title (${one} of 25 with one change, ${two} of 25 with two)${missed.length ? `; missed: ${missed.join("; ")}` : ""}`);
    expect(flagged).toBeGreaterThanOrEqual(48);
  });

  tc({ id: "NT-06b", req: ["NFR-06", "FR-14"], level: "NFR", technique: "Requirements-based", title: "no false alarm: 50 licensed titles entered exactly with their own phone and city", input: "the same 50 stored titles, each entered exactly with its own phone number and head office city, no licence number", expected: "0 of the 50 flagged; each matched by name to its own licence" }, async (t) => {
    let flagged = 0, matchedOwn = 0;
    for (const l of pick50()) {
      const r = await checkOffer(db, "visitor", offer({ agentName: l.title, phone: l.phones[0], officeCity: l.city }), TODAY);
      if (codes(r).includes("copycat.possible")) flagged++;
      if (r.matched?.by === "name" && r.matched.licence.licenceNumber === l.number) matchedOwn++;
    }
    t.actual(`${flagged} of 50 flagged; ${matchedOwn} of 50 matched by name to their own licence`);
    expect(flagged).toBe(0);
    expect(matchedOwn).toBe(50);
  });

  tc({ id: "NT-08", req: ["NFR-08", "FR-07"], level: "NFR", technique: "Equivalence partitioning", title: "the set of 20 invalid files in one upload", input: "20 invalid files (photos, documents, text, pages of other websites, licence tables with missing or reordered columns, an empty file, a file over 5 MB) uploaded together with one good page", expected: "20 rejected, each with a clear reason; the good page imported; no crash; stored licences grow by exactly the good page's 50; failures = 0" }, async (t) => {
    const bad = invalidFiles();
    const before = await countLicences(db);
    const res = await importOfficialFiles(db, { actor: asActor(admin), files: [...bad.map((b) => b.file), goodPage(130)], collectionDate: TODAY, today: TODAY });
    const after = await countLicences(db);
    let failures = 0;
    bad.forEach((b, i) => { const f = res.files[i]; if (f.outcome !== "rejected" || !f.reason || !b.reason.test(f.reason) || f.rowsAdded !== 0) failures++; });
    t.actual(`${res.files.filter((f) => f.outcome === "rejected").length} rejected with a reason, ${res.files.filter((f) => f.outcome === "accepted").length} imported; licences ${before} -> ${after}; failures ${failures}`);
    expect(failures).toBe(0);
    expect(res.files[20].outcome).toBe("accepted");
    expect(after - before).toBe(50);
  });
});

/**
 * The same copycat measurement on the owner's own saved Bureau page. The page is NOT in
 * the repository (Bureau permission has not been asked for), so this runs only where
 * REAL_SAMPLE_PATH points at it, and is skipped everywhere else.
 */
const realPath = process.env.REAL_SAMPLE_PATH;
describe.skipIf(!realPath || !fs.existsSync(realPath ?? ""))("Owner's saved Bureau page (local only)", () => {
  let real: Db;
  let rows: LicenceRow[] = [];
  beforeAll(async () => {
    real = await freshDb();
    const a = await makeAccount(real, "admin");
    const bytes = new Uint8Array(fs.readFileSync(realPath!));
    const page = licenceListPageReader.read({ name: "saved-page.html", bytes });
    if (page.recognised) rows = page.rows;
    await importOfficialFiles(real, { actor: asActor(a), files: [{ name: "saved-page.html", bytes }], collectionDate: TODAY, today: TODAY });
  });
  tc({ id: "NT-R1", req: ["FR-01", "FR-03"], level: "NFR", technique: "Requirements-based", title: "the owner's saved Bureau page is read and stored", input: "the saved licence list page the owner sent (50 rows); not kept in the repository", expected: "50 rows read, 0 rejected, 50 licences stored" }, async (t) => {
    const stored = await countLicences(real);
    t.actual(`${rows.length} rows read; ${stored} licences stored`);
    expect(rows.length).toBe(50);
    expect(stored).toBe(50);
  });
  tc({ id: "NT-R2", req: ["NFR-06"], level: "NFR", technique: "Requirements-based", title: "copycat detection on the 50 real titles, altered by one or two characters", input: "the 50 titles of the saved page, 25 altered by one character and 25 by two, each with a phone and city not on the licence", expected: "at least 48 of 50 flagged" }, async (t) => {
    let flagged = 0;
    const missed: number[] = [];
    for (const [i, l] of rows.entries()) {
      const r = await checkOffer(real, "visitor", offer({ agentName: alter(l.title!, i).text, phone: "0300-5550000", officeCity: "Quetta" }), TODAY);
      if (codes(r).includes("copycat.possible")) flagged++; else missed.push(i + 1);
    }
    t.actual(`${flagged} of 50 flagged${missed.length ? `; not flagged: rows ${missed.join(", ")}` : ""}`);
    expect(flagged).toBeGreaterThanOrEqual(48);
  });
  tc({ id: "NT-R3", req: ["NFR-06"], level: "NFR", technique: "Requirements-based", title: "no false alarm on the 50 real titles entered exactly with their own phone and city", input: "the 50 titles of the saved page, each with its own first phone number and head office city where the page gives them", expected: "0 flagged" }, async (t) => {
    let flagged = 0, withBoth = 0, withNeither = 0;
    for (const l of rows) {
      if (l.phones[0] && l.headOfficeCity) withBoth++;
      if (!l.phones[0] && !l.headOfficeCity) withNeither++;
      const r = await checkOffer(real, "visitor", offer({ agentName: l.title, phone: l.phones[0] ?? null, officeCity: l.headOfficeCity }), TODAY);
      if (codes(r).includes("copycat.possible")) flagged++;
    }
    t.actual(`${flagged} of 50 flagged (${withBoth} rows had both a phone and a city on the page; ${withNeither} had neither, so for those only the name could be entered)`);
    expect(flagged).toBe(0);
  });
});

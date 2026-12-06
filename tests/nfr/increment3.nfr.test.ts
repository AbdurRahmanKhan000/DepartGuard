/**
 * Measured checks of the non-functional requirements that the first part of Increment 3 touches
 * (NFR-01, NFR-02, NFR-07, NFR-08), at the level of the services and the database.
 * No outside AI service is called: the reader is a stand-in, so the times are this system's own part only.
 */
import { beforeAll, describe, expect } from "vitest";
import type { Db } from "@/data/db";
import { findPhrases } from "@/domain/wording";
import type { ReaderConfig } from "@/reader/config";
import { ReaderError, type PictureReader } from "@/reader/types";
import { checkOffer } from "@/services/checkService";
import { newOwnerKey, uploadAndRead } from "@/services/uploadService";
import { offer } from "../support/fakeData";
import { invalidFiles, makePng } from "../support/images";
import { SHIPPED_PHRASES, SHIPPED_UPLOAD_SETTINGS } from "../support/phrases";
import { freshDb } from "../support/testDb";
import { tc } from "../support/tc";

let db: Db;
const NOW = new Date("2026-12-06T08:00:00.000Z");
const percentile = (sorted: number[], p: number) => sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)];
const stats = (ms: number[]) => { const s = [...ms].sort((a, b) => a - b); return { median: Math.round(percentile(s, 50)), p95: Math.round(percentile(s, 95)), max: Math.round(s[s.length - 1]) }; };
const cfg = (reader: PictureReader | null): ReaderConfig => ({ provider: reader?.provider ?? "gemini", model: "m", keySet: !!reader, reader, problem: reader ? null : "AI_API_KEY is not set, so pictures cannot be read." });
const owner = () => ({ key: newOwnerKey(), accountId: null });
const FILLED = JSON.stringify({ agentName: "Zarfin Gulf Overseas Services", licenceNumber: "9001/PWR", offerText: "100% visa guarantee" });

beforeAll(async () => { db = await freshDb(); });

describe("Non-functional requirements measured (Increment 3, first part)", () => {
  tc({ id: "NT3-01", req: ["NFR-01", "FR-39"], level: "NFR", technique: "Performance measurement", title: "the wording check does not slow the check of an offer", input: `(a) the comparison alone: words of the longest length the form takes (5,000 letters, with 6 warning phrases in them, in three scripts) against the ${SHIPPED_PHRASES.length} stored phrases, 200 times; (b) a whole check of a direct offer through the database, 100 times with those words and 100 times with no words`, expected: "(a) 95 of 100 comparisons under 50 ms; (b) the check with words is at most 100 ms slower at the 95th percentile than the check without, and far inside the 3 seconds of NFR-01" }, async (t) => {
    const filler = "The company needs drivers and cooks for a new camp near the city. Duty is eight hours with one day off each week. ";
    const text = (filler.repeat(60) + " 100% visa guarantee. Interview nahi hoga. Jaldi karein. ویزا پکا ہے۔ آخری موقع۔ Advance payment. ").slice(-5000);
    const alone: number[] = [];
    let found = 0;
    for (let i = 0; i < 200; i++) { const s = performance.now(); found = findPhrases(text, SHIPPED_PHRASES).length; alone.push(performance.now() - s); }
    const run = async (words: string | null) => { const ms: number[] = []; for (let i = 0; i < 100; i++) { const s = performance.now(); await checkOffer(db, "visitor", offer({ offerType: "direct", destinationCountry: "Qatar", jobTitle: "Cook", amountAsked: 9200, offerText: words }), "2026-12-06"); ms.push(performance.now() - s); } return stats(ms); };
    const without = await run(null), withWords = await run(text);
    const a = stats(alone);
    t.actual(`(a) ${text.length} letters, ${found} phrases found; median ${a.median} ms, 95th percentile ${a.p95} ms, slowest ${a.max} ms | (b) whole check without words: median ${without.median} ms, 95th ${without.p95} ms; with words: median ${withWords.median} ms, 95th ${withWords.p95} ms. Local test database, not a hosted one.`);
    expect(found).toBe(6);
    expect(a.p95).toBeLessThan(50);
    expect(withWords.p95 - without.p95).toBeLessThan(100);
    expect(withWords.p95).toBeLessThan(3000);
  });

  tc({ id: "NT3-02", req: ["NFR-02", "FR-34", "FR-35"], level: "NFR", technique: "Performance measurement", title: "this system's own share of the time to read a picture: check, store, hand to the reader, record", input: `20 uploads of a small PNG (about 1 KB), 10 uploads of a picture of 500,000 bytes (about what the browser sends after making a photo smaller) and 10 uploads of a picture just under the size limit (${SHIPPED_UPLOAD_SETTINGS["upload.max_bytes"]} bytes), each \"read\" by a stand-in reader that answers at once`, expected: "small and 500,000-byte pictures: every upload under 1 second; pictures at the size limit: every upload under 5 seconds, which still leaves 10 of the 15 seconds of NFR-02 for the outside service. NOT a measurement of NFR-02: no real service was called and its time is not known" }, async (t) => {
    const instant: PictureReader = { provider: "stand-in", model: "m", read: async () => FILLED };
    const small = makePng(60, 40);
    const base = makePng(8, 8).length + 20;
    const sized = (bytes: number) => makePng(8, 8, { note: "x".repeat(bytes - base) });
    const typical = sized(500_000);
    const large = sized(SHIPPED_UPLOAD_SETTINGS["upload.max_bytes"] - 100);
    const time = async (bytes: Buffer, n: number) => { const ms: number[] = []; for (let i = 0; i < n; i++) { const s = performance.now(); const r = await uploadAndRead(db, "visitor", owner(), { bytes, kind: "advertisement" }, cfg(instant), NOW, () => {}); ms.push(performance.now() - s); if (!r.ok || r.outcome !== "filled") throw new Error("not filled"); } await db.exec("delete from offer_upload"); return stats(ms); };
    const a = await time(small, 20), b = await time(typical, 10), c = await time(large, 10);
    t.actual(`small picture (${small.length} bytes): median ${a.median} ms, slowest ${a.max} ms | picture of ${typical.length} bytes: median ${b.median} ms, slowest ${b.max} ms | picture of ${large.length} bytes: median ${c.median} ms, slowest ${c.max} ms. Stand-in reader and local test database (Postgres inside the test process, which is slow at storing large values); the time of a real AI service and of a hosted database is not in these numbers.`);
    expect(Math.max(a.max, b.max)).toBeLessThan(1000);
    expect(c.max).toBeLessThan(5000);
  });

  tc({ id: "NT3-03", req: ["NFR-07", "FR-38"], level: "NFR", technique: "Performance measurement", title: "when the reading service is not there or fails, the answer that sends the worker to the manual form comes at once", input: "20 uploads each with: no key set; a service that answers with an error; a service whose answer is not in the fixed form", expected: "all 60 answered in under 1 second each (NFR-07 allows 5 seconds), each with the message to fill in the form yourself" }, async (t) => {
    const kinds: [string, ReaderConfig][] = [
      ["no key", cfg(null)],
      ["service error", cfg({ provider: "stand-in", model: "m", read: async () => { throw new ReaderError("The service answered with error 503."); } })],
      ["answer not in the fixed form", cfg({ provider: "stand-in", model: "m", read: async () => "I cannot read this." })],
    ];
    const out: string[] = [];
    let worst = 0, told = 0;
    for (const [name, c] of kinds) {
      const ms: number[] = [];
      for (let i = 0; i < 20; i++) { const s = performance.now(); const r = await uploadAndRead(db, "visitor", owner(), { bytes: makePng(60, 40), kind: "advertisement" }, c, NOW, () => {}); ms.push(performance.now() - s); if (r.ok && /Fill in the form yourself/.test(r.message)) told++; }
      const st = stats(ms); worst = Math.max(worst, st.max);
      out.push(`${name}: median ${st.median} ms, slowest ${st.max} ms`);
      await db.exec("delete from offer_upload");
    }
    t.actual(`${out.join(" | ")}; told to fill in the form: ${told} of 60. A service that does not answer at all is another matter: it is stopped at the stored time limit (12 seconds), see ST-17.`);
    expect(told).toBe(60);
    expect(worst).toBeLessThan(1000);
  });

  tc({ id: "NT3-04", req: ["NFR-08"], level: "NFR", technique: "Requirements-based", title: "NFR-08 measure: 20 invalid files, each with a clear message, no failure of the system, nothing stored", input: "the 21 files of the invalid set (wrong kinds of file, damaged pictures, an empty file, a picture over the size limit, a picture over the side limit, a moving picture), uploaded one after the other by one visitor, followed by one good picture", expected: "21 of 21 refused with a message; 0 errors thrown; 0 rows stored by them; the good picture after them is stored (the system still works)" }, async (t) => {
    const files = invalidFiles(SHIPPED_UPLOAD_SETTINGS["upload.max_bytes"], SHIPPED_UPLOAD_SETTINGS["upload.max_side_px"]);
    const v = owner();
    let refused = 0, thrown = 0;
    for (const f of files) { try { const r = await uploadAndRead(db, "visitor", v, { bytes: f.bytes, kind: "contract_photo" }, cfg(null), NOW, () => {}); if (!r.ok && r.message.length > 30) refused++; } catch { thrown++; } }
    const [{ n }] = await db.query<{ n: number }>("select count(*)::int as n from offer_upload");
    const good = await uploadAndRead(db, "visitor", v, { bytes: makePng(60, 40), kind: "contract_photo" }, cfg(null), NOW, () => {});
    t.actual(`${refused} of ${files.length} refused with a message; errors thrown: ${thrown}; rows stored by them: ${n}; good picture afterwards: ${good.ok ? "stored" : "refused"}`);
    expect([refused, thrown, n, good.ok]).toEqual([files.length, 0, 0, true]);
  });
});

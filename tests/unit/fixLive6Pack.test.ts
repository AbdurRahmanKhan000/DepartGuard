/**
 * Fix round after the live test, evidence pack size (FR-40, change request CR-63): three pictures at the
 * upload limit gave a pack of about 12.5 MB, above the 4.5 MB that the hosting service lets a function
 * answer with. The pack is now kept at or under a stored size (pack.max_bytes, 4,000,000): pictures are
 * placed as long as there is room, and a picture with no room keeps its page, which says so.
 * Every produced file is measured and read back here (pdf-lib and the poppler tool pdftotext).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { crc32, deflateSync } from "node:zlib";
import { PDFDocument, PDFName, PDFRawStream } from "pdf-lib";
import { describe, expect } from "vitest";
import { inspectPicture } from "@/domain/image";
import type { Offer } from "@/domain/types";
import { runCheck, type CheckResult } from "@/engine";
import { buildEvidencePack, PACK_DEFAULTS, type PackPicture } from "@/evidence/pack";
import { BOTH_SOURCES, fakeData, licence, offer } from "../support/fakeData";
import { JPEG_16x12, makePng, WEBP_LOSSY_16x12 } from "../support/images";
import { tc } from "../support/tc";

const MADE = new Date("2026-12-06T10:30:00.000Z");
const LICENCES = [licence({ licenceNumber: 9001, zoneCode: "PWR", title: "Zarfin Gulf Overseas Services", status: "Valid", expiryDate: "2027-12-31", headOfficeCity: "Peshawar", phones: ["091-9000111"] })];
const DANGER: Partial<Offer> = { agentName: "Kestrel Dune Travels", phone: "0399-1234567", officeCity: "Peshawar", destinationCountry: "Saudi Arabia", jobTitle: "Driver", promisedSalary: 2500, amountAsked: 350000, paymentRoute: "cash_no_receipt", district: "Peshawar", offerText: "100% visa guarantee. Pay today, seats are limited. No medical needed. ویزا کی گارنٹی" };
const check = (): Promise<CheckResult> => runCheck(offer(DANGER), fakeData(LICENCES, BOTH_SOURCES, {}), "2026-12-06");
const pic = (bytes: Uint8Array, kind: PackPicture["kind"] = "advertisement"): PackPicture => ({ kind, bytes });
const HOST_LIMIT = 4.5 * 1024 * 1024; // what the hosting service states for the answer of a function

/** A real JPEG picture of exactly `size` bytes: the 16 x 12 test picture with comment blocks (which a JPEG may carry) put before its picture data. */
function jpegOfSize(size: number): Buffer {
  const base = JPEG_16x12;
  let room = size - base.length;
  const blocks: Buffer[] = [];
  while (room > 0) {
    const take = Math.min(room, 65535 + 2);
    if (take < 4) throw new Error("size not reachable");
    const left = room - take;
    const use = left > 0 && left < 4 ? take - 4 : take;
    const b = Buffer.alloc(use, 0x20);
    b[0] = 0xff; b[1] = 0xfe; b.writeUInt16BE(use - 2, 2);
    blocks.push(b);
    room -= use;
  }
  return Buffer.concat([base.subarray(0, 2), ...blocks, base.subarray(2)]);
}

/** A real grey PNG picture of values that do not pack. Placed in a PDF it takes about one and a half times its own room, because the PDF holds it as red, green and blue. */
function greyNoisePng(width: number, height: number): Buffer {
  const chunk = (type: string, data: Buffer) => { const head = Buffer.alloc(8); head.writeUInt32BE(data.length, 0); head.write(type, 4, "latin1"); const tail = Buffer.alloc(4); tail.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0); return Buffer.concat([head, data, tail]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 0;
  const raw = Buffer.alloc((width + 1) * height);
  let s = 987654321;
  for (let i = 0; i < raw.length; i++) { if (i % (width + 1) === 0) continue; s ^= s << 13; s ^= s >>> 17; s ^= s << 5; raw[i] = s & 0xff; }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 0 })), chunk("IEND", Buffer.alloc(0))]);
}

async function readBack(pdf: Uint8Array) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dg-pack-fl6-"));
  const file = path.join(dir, "pack.pdf");
  fs.writeFileSync(file, pdf);
  const text = execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  fs.rmSync(dir, { recursive: true, force: true });
  const doc = await PDFDocument.load(pdf);
  const all = doc.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFRawStream && o.dict.get(PDFName.of("Subtype")) === PDFName.of("Image"));
  const masks = new Set(all.map(([, o]) => String((o as PDFRawStream).dict.get(PDFName.of("SMask")) ?? "")).filter(Boolean));
  const pageTexts = text.split("\f").map((p) => p.replace(/\s+/g, " ")).filter((p) => p.trim());
  return { pages: doc.getPageCount(), images: all.filter(([ref]) => !masks.has(String(ref))).length, text: text.replace(/\s+/g, " "), pageTexts, wellFormed: Buffer.from(pdf.slice(0, 5)).toString("latin1") === "%PDF-" && /%%EOF\s*$/.test(Buffer.from(pdf.slice(-32)).toString("latin1")) };
}
const NOT_PLACED = /could not be placed in this PDF, because with it the file would be larger than [\d.]+ MB, the most that can be sent in one download/g;
const n = (x: number) => x.toLocaleString("en");

describe("The evidence pack stays under the stored size (FR-40, CR-63)", () => {
  tc({ id: "UT-FL6-01", req: ["FR-40", "NFR-17"], level: "Unit", technique: "Performance measurement", title: "three pictures of the largest size the offer form now sends (1,000,000 bytes each) all fit in the pack", input: "a Danger result with three JPEG pictures of exactly 1,000,000 bytes each (the stored value pack.picture_target_bytes); stored limit pack.max_bytes 4,000,000", expected: "all 3 pictures placed; the file is at or under 4,000,000 bytes and under the host's 4.5 MB; a well-formed PDF; no line says a picture was left out" }, async (t) => {
    const size = PACK_DEFAULTS["pack.picture_target_bytes"];
    const pictures = [pic(jpegOfSize(size)), pic(jpegOfSize(size), "chat_screenshot"), pic(jpegOfSize(size), "contract_photo")];
    const pdf = await buildEvidencePack({ result: await check(), pictures, madeAt: MADE, maxBytes: PACK_DEFAULTS["pack.max_bytes"] });
    const r = await readBack(pdf);
    const left = r.text.match(NOT_PLACED)?.length ?? 0;
    t.actual(`3 pictures of ${n(size)} bytes (each a real JPEG: ${pictures.every((p) => inspectPicture(p.bytes).ok)}); pack ${n(pdf.length)} bytes (${(pdf.length / 1048576).toFixed(2)} MB); pictures placed ${r.images}; left out ${left}; pages ${r.pages}; well-formed ${r.wellFormed}`);
    expect(pictures.map((p) => p.bytes.length)).toEqual([size, size, size]);
    expect(r.images).toBe(3);
    expect(left).toBe(0);
    expect(pdf.length).toBeLessThanOrEqual(4_000_000);
    expect(pdf.length).toBeLessThan(HOST_LIMIT);
    expect(r.wellFormed).toBe(true);
  }, 120_000);

  tc({ id: "UT-FL6-02", req: ["FR-40", "NFR-08"], level: "Unit", technique: "Boundary value analysis", title: "three pictures at the upload limit (4 MB each, the case that gave 12.5 MB) no longer make a pack that the host refuses", input: "a Danger result with three JPEG pictures of exactly 4,194,304 bytes each (the stored value upload.max_bytes; such a picture can still be stored by a browser that could not make it smaller)", expected: "the pack is made and is under 4,000,000 bytes; no picture is placed; each of the 3 keeps its own page with its kind, type and size and the plain line that it was not placed and where it can be seen; the list of pictures says so too; nothing else of the pack is lost (verdict and reasons are there)" }, async (t) => {
    const big = jpegOfSize(4_194_304);
    const pdf = await buildEvidencePack({ result: await check(), pictures: [pic(big), pic(big, "chat_screenshot"), pic(big, "contract_photo")], madeAt: MADE });
    const r = await readBack(pdf);
    const left = r.text.match(NOT_PLACED)?.length ?? 0;
    const pages = ["Picture 1 of 3: Advertisement", "Picture 2 of 3: Screenshot of a chat or message", "Picture 3 of 3: Photo of a contract or letter"].map((label) => r.pageTexts.some((p) => p.includes(label) && p.includes("4,194,304 bytes") && /can be seen on the result page/.test(p)));
    t.actual(`pack ${n(pdf.length)} bytes; pictures placed ${r.images}; lines "could not be placed … larger than 4.0 MB": ${left}; each picture has its page with kind, size and where to see it: ${pages.join(", ")}; list line: ${/These pictures are listed but not placed in this PDF/.test(r.text)}; verdict printed: ${/Verdict: Danger/.test(r.text)}; pages ${r.pages}`);
    expect(pdf.length).toBeLessThanOrEqual(4_000_000);
    expect(r.images).toBe(0);
    expect(left).toBe(3);
    expect(pages).toEqual([true, true, true]);
    expect(r.text).toMatch(/These pictures are listed but not placed in this PDF, because the file would be larger than 4\.0 MB/);
    expect(r.text).toMatch(/Verdict: Danger/);
  }, 120_000);

  tc({ id: "UT-FL6-03", req: ["FR-40"], level: "Unit", technique: "Boundary value analysis", title: "pictures are placed in their order as long as there is room; the room is exact to the byte", input: "limit 4,000,000 (150,000 kept for the words): (a) pictures of 1,925,000 + 1,925,000 + 1,000,000 bytes; (b) 1,925,000 + 1,925,001 + 100,000 bytes", expected: "(a) pictures 1 and 2 placed (3,850,000 = the room), picture 3 not placed; (b) picture 1 placed, picture 2 not (one byte over), picture 3 placed; both files at or under 4,000,000 bytes; the list says how many are not placed" }, async (t) => {
    const result = await check();
    const a = await buildEvidencePack({ result, pictures: [pic(jpegOfSize(1_925_000)), pic(jpegOfSize(1_925_000)), pic(jpegOfSize(1_000_000))], madeAt: MADE, maxBytes: 4_000_000 });
    const b = await buildEvidencePack({ result, pictures: [pic(jpegOfSize(1_925_000)), pic(jpegOfSize(1_925_001)), pic(jpegOfSize(100_000))], madeAt: MADE, maxBytes: 4_000_000 });
    const ra = await readBack(a), rb = await readBack(b);
    const notPlaced = (r: typeof ra) => [1, 2, 3].filter((i) => r.pageTexts.some((p) => p.includes(`Picture ${i} of 3`) && /could not be placed/.test(p)));
    t.actual(`(a) ${n(a.length)} bytes, placed ${ra.images}, not placed: picture ${notPlaced(ra).join(", ")} | (b) ${n(b.length)} bytes, placed ${rb.images}, not placed: picture ${notPlaced(rb).join(", ")}`);
    expect([ra.images, notPlaced(ra)]).toEqual([2, [3]]);
    expect([rb.images, notPlaced(rb)]).toEqual([2, [2]]);
    expect(Math.max(a.length, b.length)).toBeLessThanOrEqual(4_000_000);
    expect(ra.text).toMatch(/1 of them is listed but not placed in this PDF/);
  }, 120_000);

  tc({ id: "UT-FL6-04", req: ["FR-40", "NFR-17"], level: "Unit", technique: "Equivalence partitioning", title: "the size is a stored setting: another value changes what is placed, with no change to the program", input: "three JPEG pictures of 300,000 bytes; the limit given as 4,000,000, as 800,000 and as 100,000", expected: "4,000,000: 3 placed; 800,000: 2 placed (650,000 of room), 1 not; 100,000: none placed; every file at or under its limit" }, async (t) => {
    const result = await check();
    const pictures = [pic(jpegOfSize(300_000)), pic(jpegOfSize(300_000)), pic(jpegOfSize(300_000))];
    const got: string[] = [];
    const placed: number[] = [];
    for (const maxBytes of [4_000_000, 800_000, 100_000]) {
      const pdf = await buildEvidencePack({ result, pictures, madeAt: MADE, maxBytes });
      const r = await readBack(pdf);
      placed.push(r.images);
      got.push(`limit ${n(maxBytes)}: ${n(pdf.length)} bytes, ${r.images} placed`);
      expect(pdf.length).toBeLessThanOrEqual(maxBytes);
    }
    t.actual(got.join(" | "));
    expect(placed).toEqual([3, 2, 0]);
  }, 120_000);

  tc({ id: "UT-FL6-05", req: ["FR-40", "NFR-08"], level: "Unit", technique: "Guideline-based", title: "the finished file is measured: a picture that grows when placed in a PDF is taken out again rather than making the pack too large", input: "a grey PNG of 700 x 700 points of values that do not pack (about 490,000 bytes as a file, more than that inside a PDF) and a small JPEG; limit 700,000", expected: "the PNG alone would fit by its own size, but the finished file would pass the limit: the pack comes out at or under 700,000 bytes with the JPEG placed and the PNG on its page as not placed. With the limit 4,000,000 both are placed" }, async (t) => {
    const result = await check();
    const grey = greyNoisePng(700, 700);
    const pictures = [pic(grey), pic(JPEG_16x12, "chat_screenshot")];
    const roomy = await buildEvidencePack({ result, pictures, madeAt: MADE, maxBytes: 4_000_000 });
    const tight = await buildEvidencePack({ result, pictures, madeAt: MADE, maxBytes: 700_000 });
    const rr = await readBack(roomy), rt = await readBack(tight);
    t.actual(`the PNG is ${n(grey.length)} bytes (a real PNG: ${inspectPicture(grey).ok}); with limit 4,000,000: ${n(roomy.length)} bytes, ${rr.images} placed; with limit 700,000: ${n(tight.length)} bytes, ${rt.images} placed, PNG page says not placed: ${rt.pageTexts.some((p) => p.includes("Picture 1 of 2") && /could not be placed/.test(p))}`);
    expect(grey.length).toBeLessThan(700_000 - 150_000);
    expect(roomy.length).toBeGreaterThan(700_000);
    expect(rr.images).toBe(2);
    expect(tight.length).toBeLessThanOrEqual(700_000);
    expect(rt.images).toBe(1);
    expect(rt.pageTexts.some((p) => p.includes("Picture 1 of 2") && /could not be placed/.test(p))).toBe(true);
  }, 120_000);

  tc({ id: "UT-FL6-06", req: ["FR-40"], level: "Unit", technique: "Equivalence partitioning", title: "what was true before stays true: small pictures are placed as uploaded, a WebP is listed with its own reason, and Urdu words are marked", input: "a small PNG, a small JPEG and a WebP; the offer text holds Urdu words; no limit given (the stored default is used)", expected: "2 pictures placed; the WebP page gives the WebP reason, not the size reason; the Urdu note is printed; nothing says a picture was left out for size" }, async (t) => {
    const pdf = await buildEvidencePack({ result: await check(), pictures: [pic(makePng(300, 200)), pic(JPEG_16x12, "chat_screenshot"), pic(WEBP_LOSSY_16x12, "contract_photo")], madeAt: MADE });
    const r = await readBack(pdf);
    t.actual(`${n(pdf.length)} bytes; placed ${r.images}; WebP reason: ${/a PDF made here can hold JPEG and PNG pictures only/.test(r.text)}; size reason lines: ${r.text.match(NOT_PLACED)?.length ?? 0}; Urdu note: ${/words in Urdu script/.test(r.text)}; "as they were uploaded": ${/as they were uploaded/.test(r.text)}`);
    expect(r.images).toBe(2);
    expect(r.text).toMatch(/a PDF made here can hold JPEG and PNG pictures only/);
    expect(r.text.match(NOT_PLACED)).toBeNull();
    expect(r.text).not.toMatch(/listed but not placed/);
    expect(r.text).toMatch(/words in Urdu script/);
  });
});

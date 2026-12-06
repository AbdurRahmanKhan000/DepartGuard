/**
 * FR-40 at unit level: the evidence pack is made by code from a result (a filled template, no AI)
 * and every produced file is read back here: header and trailer, page count, the pictures placed in
 * it, and the words on its pages (taken out again with the poppler tool pdftotext).
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { PDFDocument, PDFName, PDFRawStream } from "pdf-lib";
import { describe, expect } from "vitest";
import { buildEvidencePack, printable, type PackPicture } from "@/evidence/pack";
import type { Offer } from "@/domain/types";
import { runCheck, type CheckResult } from "@/engine";
import { BOTH_SOURCES, fakeData, job, licence, offer } from "../support/fakeData";
import { JPEG_16x12, makePng, WEBP_LOSSY_16x12 } from "../support/images";
import { tc } from "../support/tc";

const TODAY = "2026-12-06";
const MADE = new Date("2026-12-06T10:30:00.000Z"); // 3:30 pm in Pakistan
const LICENCES = [
  licence({ licenceNumber: 9001, zoneCode: "PWR", title: "Zarfin Gulf Overseas Services", status: "Valid", expiryDate: "2027-12-31", headOfficeCity: "Peshawar", phones: ["091-9000111"] }),
  licence({ licenceNumber: 9002, title: "Marwen Horizon Recruiters", status: "Suspended" }),
];
const JOBS = [job({ permissionNumber: "5550001", oepLicenceNumber: 9001 })];
const check = (o: Partial<Offer>): Promise<CheckResult> => runCheck(offer(o), fakeData(LICENCES, BOTH_SOURCES, { jobs: JOBS }), TODAY);
const CLEAN: Partial<Offer> = { agentName: "Zarfin Gulf Overseas Services", licenceNumber: "9001/PWR", phone: "091-9000111", officeCity: "Peshawar", destinationCountry: "Saudi Arabia", jobTitle: "Truck Driver", promisedSalary: 1500, amountAsked: 22200, paymentRoute: "company_account", permissionNumber: "5550001", district: "Peshawar" };
const DANGER: Partial<Offer> = { agentName: "Kestrel Dune Travels", phone: "0399-1234567", officeCity: "Peshawar", destinationCountry: "Saudi Arabia", jobTitle: "Driver", promisedSalary: 2500, amountAsked: 350000, paymentRoute: "cash_no_receipt", district: "Peshawar", offerText: "100% visa guarantee. Pay today, seats are limited. No medical needed." };
const CAUTION: Partial<Offer> = { ...CLEAN, amountAsked: 60000 };
const pic = (bytes: Uint8Array, kind: PackPicture["kind"] = "advertisement"): PackPicture => ({ kind, bytes });

const FORBIDDEN = /\b(safe|safely|guarantee\w*|fraud\w*|scam\w*|criminal\w*|cheat\w*|genuine)\b/i;
const ownWords = (s: string) => s.replace(/"[^"]*"/g, '""');

/** Reads a produced file back. */
async function readBack(pdf: Uint8Array) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dg-pack-"));
  const file = path.join(dir, "pack.pdf");
  fs.writeFileSync(file, pdf);
  const text = execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" });
  const first = execFileSync("pdftotext", ["-l", "1", "-layout", file, "-"], { encoding: "utf8" });
  fs.rmSync(dir, { recursive: true, force: true });
  const doc = await PDFDocument.load(pdf);
  // Pictures in the file. A picture with see-through parts is stored with a second, grey "mask" picture; masks are not counted.
  const all = doc.context.enumerateIndirectObjects().filter(([, o]) => o instanceof PDFRawStream && o.dict.get(PDFName.of("Subtype")) === PDFName.of("Image"));
  const masks = new Set(all.map(([, o]) => String((o as PDFRawStream).dict.get(PDFName.of("SMask")) ?? "")).filter(Boolean));
  const images = all.filter(([ref]) => !masks.has(String(ref))).length;
  const squash = (s: string) => s.replace(/\s+/g, " ");
  const head = Buffer.from(pdf.slice(0, 8)).toString("latin1");
  const tail = Buffer.from(pdf.slice(-32)).toString("latin1");
  return { pages: doc.getPageCount(), images, text: squash(text), first: squash(first), pageTexts: text.split("\f").map(squash).filter((p) => p.trim()), head, tail, title: doc.getTitle(), size: doc.getPage(0).getSize() };
}

describe("The evidence pack as a PDF (FR-40)", () => {
  tc({ id: "UT-EP-01", req: ["FR-40"], level: "Unit", technique: "Requirements-based", title: "the pack is a well-formed PDF on A4 paper", input: "the pack of a Danger result with no picture", expected: "starts with %PDF-, ends with %%EOF, opens again, at least 2 pages, A4 (595 x 842 points), a document title" }, async (t) => {
    const r = await readBack(await buildEvidencePack({ result: await check(DANGER), pictures: [], madeAt: MADE }));
    t.actual(`head "${r.head.slice(0, 8).trim()}"; ends with %%EOF: ${/%%EOF\s*$/.test(r.tail)}; pages ${r.pages}; page ${Math.round(r.size.width)} x ${Math.round(r.size.height)}; title "${r.title}"; pictures ${r.images}`);
    expect(r.head.startsWith("%PDF-")).toBe(true);
    expect(r.tail).toMatch(/%%EOF\s*$/);
    expect(r.pages).toBeGreaterThanOrEqual(2);
    expect([Math.round(r.size.width), Math.round(r.size.height)]).toEqual([595, 842]);
    expect(r.title).toMatch(/DepartGuard evidence pack/);
    expect(r.images).toBe(0);
  });

  tc({ id: "UT-EP-02", req: ["FR-40", "NFR-19", "NFR-20"], level: "Unit", technique: "Requirements-based", title: "the first page says what the pack is and is not, and names the Bureau", input: "the first page of the pack of a Danger result", expected: "says it is a record of a check made on stored copies of the public lists of the Bureau of Emigration and Overseas Employment on the dates shown; says it is not an official document; says it states only what the check found" }, async (t) => {
    const r = await readBack(await buildEvidencePack({ result: await check(DANGER), pictures: [], madeAt: MADE }));
    t.actual(r.first.slice(0, 700));
    expect(r.first).toMatch(/record of a check made with DepartGuard on stored copies of the public lists of the Bureau of Emigration and Overseas Employment, on the dates shown/);
    expect(r.first).toMatch(/It is not an official document/);
    expect(r.first).toMatch(/states only what the check found and where/);
  });

  for (const [n, name, o, label] of [[3, "Danger", DANGER, "Danger"], [4, "Caution", CAUTION, "Caution"], [5, "No red flags found", CLEAN, "No red flags found"]] as const) {
    tc({ id: `UT-EP-0${n}`, req: ["FR-40", "FR-28"], level: "Unit", technique: "Equivalence partitioning", title: `the verdict is printed in its exact words: ${name}`, input: `the pack of a result whose verdict is ${name}`, expected: `first page holds "Verdict: ${label}" and the summary sentence of the verdict; none of the other two verdict words stands as the verdict; every reason of the verdict is printed with what it rests on` }, async (t) => {
      const result = await check(o);
      const r = await readBack(await buildEvidencePack({ result, pictures: [], madeAt: MADE }));
      const verdictLines = [...r.text.matchAll(/Verdict: (Danger|Caution|No red flags found)/g)].map((m) => m[1]);
      const missing = result.flags.filter((f) => !r.text.includes(f.title));
      t.actual(`verdict of the result "${result.verdict!.label}"; verdict lines in the pack: ${[...new Set(verdictLines)].join(", ")}; reasons ${result.flags.length}, of them not found in the pack ${missing.length}`);
      expect(result.verdict!.label).toBe(label);
      expect(new Set(verdictLines)).toEqual(new Set([label]));
      expect(r.first).toContain(`Verdict: ${label}`);
      expect(missing).toEqual([]);
      for (const f of result.flags.slice(0, 3)) expect(r.text).toContain(f.basis.slice(0, 40));
    });
  }

  tc({ id: "UT-EP-06", req: ["FR-40", "FR-18", "FR-24"], level: "Unit", technique: "Requirements-based", title: "every date is in the pack", input: "a check of 6 December 2026 on lists collected on 1 December 2026; pack made on 6 December 2026 at 3:30 pm Pakistan time; case saved at 3:10 pm", expected: "check date; the collection date of each of the two Bureau lists; the date the legal fees were last confirmed; the date and time the pack was made; the date the case was saved" }, async (t) => {
    const result = await check(DANGER);
    const r = await readBack(await buildEvidencePack({ result, pictures: [], madeAt: MADE, savedAt: "2026-12-06T10:10:00.000Z" }));
    const want = [/Date of the check: 6 December 2026/, /Bureau list of licensed overseas employment promoters: collected on 1 December 2026/, /Bureau list of approved foreign jobs: collected on 1 December 2026/, /Legal fees last confirmed on: \d+ \w+ 20\d\d/, /This pack was made on: 6 December 2026, 3:30 pm \(Pakistan time\)/, /Saved as a case on: 6 December 2026/];
    t.actual(want.map((w) => (w.exec(r.text)?.[0] ?? `MISSING ${w}`)).join(" | "));
    for (const w of want) expect(r.text).toMatch(w);
  });

  tc({ id: "UT-EP-07", req: ["FR-40"], level: "Unit", technique: "Requirements-based", title: "the offer as entered and the official records used are in the pack", input: "the pack of the clean offer (licence 9001/PWR matched, permission 5550001 on the list) with every field entered", expected: "each entered detail printed under its label; the licence record with number, title, status, expiry date and the date of its list; the job line of the permission; the legal fee items and their total" }, async (t) => {
    const result = await check(CLEAN);
    const r = await readBack(await buildEvidencePack({ result, pictures: [], madeAt: MADE }));
    const want = ["Zarfin Gulf Overseas Services", "9001/PWR", "091-9000111", "Saudi Arabia", "Truck Driver", "1,500", "Rs 22,200", "Bank account in the company's name", "5550001", "Peshawar", "Status on the Bureau's list: Valid", "Expiry date: 31 December 2027", "Permission 5550001", "Total of the legal fees"];
    const missing = want.filter((w) => !r.text.includes(w));
    t.actual(`looked for ${want.length} pieces; missing: ${missing.join(", ") || "none"}; pages ${r.pages}`);
    expect(missing).toEqual([]);
  });

  tc({ id: "UT-EP-08", req: ["FR-40"], level: "Unit", technique: "Boundary value analysis", title: "pictures are placed in the pack: none, one, three", input: "the same result with 0 pictures; 1 PNG; 3 pictures (PNG, JPEG, PNG)", expected: "0, 1 and 3 pictures in the file; each picture on a page of its own with its kind beside it; the section says how many pictures there are" }, async (t) => {
    const result = await check(DANGER);
    const p = makePng(300, 200), q = makePng(120, 400, { rgb: [200, 60, 60] });
    const got = [];
    for (const pictures of [[], [pic(p)], [pic(p), pic(JPEG_16x12, "chat_screenshot"), pic(q, "contract_photo")]]) {
      const r = await readBack(await buildEvidencePack({ result, pictures, madeAt: MADE }));
      got.push({ n: pictures.length, images: r.images, pages: r.pages, says: /Pictures of the offer \((\d+)\)|No picture was given with this check/.exec(r.text)?.[0], kinds: ["Picture 1 of", "Picture 2 of", "Picture 3 of"].filter((k) => r.text.includes(k)).length });
    }
    t.actual(JSON.stringify(got));
    expect(got.map((g) => g.images)).toEqual([0, 1, 3]);
    expect(got.map((g) => g.kinds)).toEqual([0, 1, 3]);
    expect(got[0].says).toBe("No picture was given with this check");
    expect(got[2].says).toBe("Pictures of the offer (3)");
    expect(got[2].pages - got[0].pages).toBe(3);
  });

  tc({ id: "UT-EP-09", req: ["FR-40"], level: "Unit", technique: "Equivalence partitioning", title: "a WebP picture cannot be placed in the PDF, and the pack says so instead of leaving it out silently", input: "a result with one WebP picture and one PNG", expected: "1 picture placed; a line saying that picture 1 (WebP) is kept with the case but could not be placed in this PDF; the pack is still made" }, async (t) => {
    const r = await readBack(await buildEvidencePack({ result: await check(DANGER), pictures: [pic(WEBP_LOSSY_16x12), pic(makePng(80, 60), "contract_photo")], madeAt: MADE }));
    const line = /Picture 1 of 2[^.]*\. [^.]*WebP[^.]*could not be placed in this PDF[^.]*\./.exec(r.text)?.[0];
    t.actual(`pictures placed ${r.images}; line: ${line}`);
    expect(r.images).toBe(1);
    expect(line).toBeTruthy();
  });

  tc({ id: "UT-EP-10", req: ["FR-40"], level: "Unit", technique: "Guideline-based", title: "a picture whose bytes cannot be read does not stop the pack", input: "a result with a PNG cut off in the middle, and a file that is not a picture at all", expected: "the pack is made; 0 pictures placed; a line for each saying it could not be placed" }, async (t) => {
    const p = makePng(200, 200, { noise: true });
    const r = await readBack(await buildEvidencePack({ result: await check(DANGER), pictures: [pic(p.subarray(0, Math.floor(p.length / 2))), pic(Buffer.from("not a picture"))], madeAt: MADE }));
    const lines = r.text.match(/could not be placed in this PDF/g)?.length ?? 0;
    t.actual(`pictures placed ${r.images}; lines saying so ${lines}; pages ${r.pages}`);
    expect(r.images).toBe(0);
    expect(lines).toBe(2);
  });

  tc({ id: "UT-EP-11", req: ["FR-40", "FR-39"], level: "Unit", technique: "Equivalence partitioning", title: "words in Urdu script are never dropped silently or printed as broken signs", input: "three offers: words in Urdu script only; Urdu script mixed with English; Roman Urdu (Latin letters)", expected: "Urdu script: a clear line that the words are in Urdu script and are shown in the picture and on the case page, with the number of letters left out; mixed: the English words printed and the Urdu part marked; Roman Urdu printed as typed; no question-mark boxes" }, async (t) => {
    const urdu = "ویزا کی سو فیصد گارنٹی ہے۔ آج ہی پیسے جمع کرائیں";
    const packs = [];
    for (const offerText of [urdu, `Call today ${urdu} seats limited`, "visa ki pakki guarantee hai, aaj hi paise jama karain"]) packs.push(await readBack(await buildEvidencePack({ result: await check({ ...DANGER, offerText }), pictures: [], madeAt: MADE })));
    const note = /words in Urdu script[^.]*cannot be printed in this PDF[^.]*\./;
    t.actual(`Urdu only: ${note.exec(packs[0].text)?.[0]}; mixed: ${/Call today \[[^\]]*\] seats limited/.exec(packs[1].text)?.[0]}; Roman Urdu printed: ${packs[2].text.includes("visa ki pakki guarantee hai, aaj hi paise jama karain")}; Urdu note in Roman pack: ${note.test(packs[2].text)}`);
    expect(packs[0].text).toMatch(note);
    expect(packs[0].text).toMatch(/\[words in Urdu script\]/);
    expect(packs[1].text).toMatch(/Call today \[words in Urdu script\] seats limited/);
    expect(packs[2].text).toContain("visa ki pakki guarantee hai, aaj hi paise jama karain");
    expect(packs[2].text).not.toMatch(note);
    for (const p of packs) expect(p.text).not.toMatch(/\uFFFD|\?{3,}/);
  });

  tc({ id: "UT-EP-12", req: ["FR-40"], level: "Unit", technique: "Equivalence partitioning", title: "text is made printable without losing it silently", input: 'plain English; curly quotes and a dash; Urdu script; an emoji and a Chinese sign; a tab and line breaks', expected: "English and the quotes unchanged; Urdu script becomes [words in Urdu script] and is counted; other signs become [sign that cannot be printed] and are counted; tabs become spaces, line breaks stay" }, (t) => {
    const cases = ["Pay Rs 22,200 today", "\u201Cvisa\u201D \u2013 100%", "ویزا گارنٹی", "ok \u{1F600} \u4E2D", "a\tb\nc"].map((s) => printable(s));
    t.actual(JSON.stringify(cases));
    expect(cases[0]).toEqual({ text: "Pay Rs 22,200 today", urdu: 0, other: 0 });
    expect(cases[1]).toEqual({ text: "\u201Cvisa\u201D \u2013 100%", urdu: 0, other: 0 });
    expect(cases[2].text).toBe("[words in Urdu script]");
    expect(cases[2].urdu).toBeGreaterThan(0);
    expect(cases[3]).toEqual({ text: "ok [sign that cannot be printed] [sign that cannot be printed]", urdu: 0, other: 2 });
    expect(cases[4]).toEqual({ text: "a b\nc", urdu: 0, other: 0 });
  });

  tc({ id: "UT-EP-13", req: ["FR-40"], level: "Unit", technique: "Boundary value analysis", title: "long text runs on to further pages, and every page carries the footer", input: "offer words of 4,000 letters (the longest the form takes); 3 pictures", expected: "no text lost: the last words are in the pack; every page ends with \"page n of N\" with the right numbers and says it is not an official document" }, async (t) => {
    const words = Array.from({ length: 570 }, (_, i) => `word${i}`).join(" ").slice(0, 3990) + " LASTWORD";
    const r = await readBack(await buildEvidencePack({ result: await check({ ...DANGER, offerText: words }), pictures: [pic(makePng(50, 50)), pic(makePng(50, 50)), pic(makePng(50, 50))], madeAt: MADE }));
    const footers = r.pageTexts.map((p, i) => new RegExp(`not an official document.*page ${i + 1} of ${r.pages}`, "i").test(p));
    t.actual(`pages ${r.pages}; pages with the right footer ${footers.filter(Boolean).length}; last word present ${r.text.includes("LASTWORD")}`);
    expect(r.pageTexts).toHaveLength(r.pages);
    expect(footers.every(Boolean)).toBe(true);
    expect(r.text).toContain("LASTWORD");
    expect(r.text).toContain("word300");
  });

  tc({ id: "UT-EP-14", req: ["FR-40", "NFR-20", "NFR-19"], level: "Unit", technique: "Guideline-based", title: "the pack's own words call nobody a wrongdoer and promise nothing", input: "the packs of the Danger, Caution and No red flags found results; the words quoted from the offer are taken out first", expected: "none of: safe, guarantee, fraud, scam, criminal, cheat, genuine; no \"undefined\", \"null\" or \"NaN\"; the Bureau named as the source on every pack" }, async (t) => {
    const found: string[] = [];
    for (const o of [DANGER, CAUTION, CLEAN]) {
      const r = await readBack(await buildEvidencePack({ result: await check(o), pictures: [], madeAt: MADE }));
      const m = FORBIDDEN.exec(ownWords(r.text)) ?? /\b(undefined|null|NaN)\b/.exec(r.text);
      if (m) found.push(`${m[0]} … ${r.text.slice(Math.max(0, m.index - 60), m.index + 40)}`);
      expect(r.text).toContain("Bureau of Emigration and Overseas Employment");
    }
    t.actual(found.length ? found.join(" | ") : "none of the words found in the three packs");
    expect(found).toEqual([]);
  });

  tc({ id: "UT-EP-15", req: ["FR-40"], level: "Unit", technique: "State transition", title: "no pack for a check that could not be made", input: "a result of a check that did not run (no official data stored)", expected: "refused with a plain message; no file" }, async (t) => {
    const result = await runCheck(offer(DANGER), fakeData([], []), TODAY);
    let message = "";
    try { await buildEvidencePack({ result, pictures: [], madeAt: MADE }); } catch (e) { message = (e as Error).message; }
    t.actual(`check ran: ${result.ran}; message: ${message}`);
    expect(result.ran).toBe(false);
    expect(message).toMatch(/could not be made, so there is no result to put in a pack/);
  });

  tc({ id: "UT-EP-16", req: ["FR-40", "FR-76", "FR-77"], level: "Unit", technique: "Equivalence partitioning", title: "a direct offer: the pack holds the notice, the checks not made and the fees for a direct offer", input: "a direct offer on which an agent name was typed; amount Rs 9,200", expected: "the notice that the agent details were not checked; the list of checks not made; legal fees for a direct offer, Rs 9,200" }, async (t) => {
    const result = await check({ offerType: "direct", agentName: "Zarfin Gulf Overseas Services", destinationCountry: "Qatar", jobTitle: "Cook", amountAsked: 9200, paymentRoute: "company_account", district: "Peshawar" });
    const r = await readBack(await buildEvidencePack({ result, pictures: [], madeAt: MADE }));
    t.actual(`notice printed: ${!!result.notice && r.text.includes(result.notice.title)}; checks not made in result ${result.notMade.length}, printed ${result.notMade.filter((n) => r.text.includes(n.title)).length}; "Rs 9,200" printed: ${r.text.includes("Rs 9,200")}`);
    expect(result.notice).toBeTruthy();
    expect(r.text).toContain(result.notice!.title);
    for (const n of result.notMade) expect(r.text).toContain(n.title);
    expect(r.text).toContain("Rs 9,200");
    expect(r.text).toContain("Kind of offer: Direct");
  });
});

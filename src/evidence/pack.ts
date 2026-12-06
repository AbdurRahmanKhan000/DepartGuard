/**
 * The evidence pack (FR-40): one PDF made by code from the result of a check. A filled template:
 * no AI, nothing looked up, nothing worked out here. It prints the offer as entered, the pictures,
 * the official records used, the verdict with its reasons, and every date.
 *
 * Made with pdf-lib (plain JavaScript): no program outside Node is needed, so it runs on a
 * serverless host. Only the standard PDF fonts are used. They cannot draw Urdu script, so words in
 * Urdu script are marked and the pack says so in plain words; they are never dropped silently.
 * JPEG and PNG pictures are placed in the pack. A WebP picture cannot be (it would need an image
 * library); the pack says so and where the picture can be seen.
 */
import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFImage, type PDFPage } from "pdf-lib";
import { formatDate } from "@/domain/dates";
import { inspectPicture, UPLOAD_KIND_LABELS, type UploadKind } from "@/domain/image";
import { formatLicenceNumber } from "@/domain/licenceNumber";
import { PAYMENT_ROUTES, type Licence } from "@/domain/types";
import type { CheckResult } from "@/engine/types";

export type PackPicture = { kind: UploadKind; bytes: Uint8Array };
export type PackInput = { result: CheckResult; pictures: PackPicture[]; madeAt: Date; /** when the check is a saved case */ savedAt?: string | null; /** the stored setting pack.max_bytes: the largest file this pack may be */ maxBytes?: number };

/**
 * Stored settings of the pack (check_setting; these values are used only when a row is missing).
 * pack.max_bytes: the hosting service refuses an answer above 4.5 MB, so the pack is kept under 4 MB (change request CR-63).
 * pack.picture_target_bytes: above this size the browser saves a picture again, smaller, before it is sent.
 */
export const PACK_DEFAULTS = { "pack.max_bytes": 4_000_000, "pack.picture_target_bytes": 1_000_000 };
/** Room kept for the words of the pack when the pictures are fitted in, in bytes. The finished file is measured as well. */
const WORDS_RESERVE = 150_000;

export const PACK_STATEMENT =
  "This is a record of a check made with DepartGuard on stored copies of the public lists of the Bureau of Emigration and Overseas Employment, on the dates shown. It is not an official document. It states only what the check found and where it was found. It is not a decision about any person or company.";
export const NO_PACK = "The check could not be made, so there is no result to put in a pack.";

// Letters the standard fonts can draw (Windows-1252).
const EXTRA = "\u20AC\u201A\u0192\u201E\u2026\u2020\u2021\u02C6\u2030\u0160\u2039\u0152\u017D\u2018\u2019\u201C\u201D\u2022\u2013\u2014\u02DC\u2122\u0161\u203A\u0153\u017E\u0178";
const drawable = (ch: string): boolean => { const c = ch.codePointAt(0)!; return (c >= 0x20 && c <= 0x7e) || (c >= 0xa0 && c <= 0xff) || EXTRA.includes(ch); };
const URDU = "\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF";
const URDU_RUN = new RegExp(`[${URDU}]+(?:[\\s\\u200B-\\u200F،؛؟.,!:'"()-]*[${URDU}]+)*`, "g");
export const URDU_MARK = "[words in Urdu script]";
export const SIGN_MARK = "[sign that cannot be printed]";

/** Makes text printable with the standard fonts, and counts what had to be marked. Nothing is taken out silently. */
export function printable(text: string): { text: string; urdu: number; other: number } {
  let urdu = 0, other = 0;
  const marked = text.replace(/\r\n?/g, "\n").replace(/\t/g, " ").replace(URDU_RUN, (run) => { urdu += [...run].filter((c) => new RegExp(`[${URDU}]`).test(c)).length; return URDU_MARK; });
  let out = "";
  for (const ch of marked) {
    if (ch === "\n" || drawable(ch)) out += ch;
    else if (/[\u200B-\u200F\uFE0F\u0300-\u036F]/.test(ch)) continue; // signs with no shape of their own
    else { other++; out += SIGN_MARK; }
  }
  return { text: out, urdu, other };
}

const A4 = { w: 595.28, h: 841.89 };
const M = 50; // margin
const INK = rgb(0.1, 0.1, 0.1), GREY = rgb(0.38, 0.38, 0.38), LINE = rgb(0.75, 0.75, 0.75);
const rupees = (n: number) => `Rs ${n.toLocaleString("en")}`;
const given = (v: string | number | null | undefined) => (v === null || v === undefined || v === "" ? "not given" : typeof v === "number" ? v.toLocaleString("en") : v);

/** "6 December 2026, 3:30 pm (Pakistan time)" */
export function pakistanDateTime(at: Date): string {
  const p = new Date(at.getTime() + 5 * 3600_000); // Pakistan keeps one time all year, five hours ahead of UTC
  const h = p.getUTCHours(), m = String(p.getUTCMinutes()).padStart(2, "0");
  return `${formatDate(p.toISOString().slice(0, 10))}, ${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? "am" : "pm"} (Pakistan time)`;
}

class Writer {
  page!: PDFPage;
  y = 0;
  constructor(readonly doc: PDFDocument, readonly regular: PDFFont, readonly bold: PDFFont) { this.newPage(); }
  newPage() { this.page = this.doc.addPage([A4.w, A4.h]); this.y = A4.h - M; }
  room(height: number) { if (this.y - height < M + 24) this.newPage(); }
  /** Breaks text into lines that fit `width`. A word longer than the line is cut. */
  wrap(text: string, font: PDFFont, size: number, width: number): string[] {
    const lines: string[] = [];
    for (const para of printable(text).text.split("\n")) {
      let line = "";
      for (let word of para.split(/ +/)) {
        while (font.widthOfTextAtSize(word, size) > width) {
          let cut = word.length - 1;
          while (cut > 1 && font.widthOfTextAtSize(word.slice(0, cut), size) > width - (line ? font.widthOfTextAtSize(line + " ", size) : 0)) cut--;
          if (cut <= 1 && line) { lines.push(line); line = ""; continue; }
          lines.push((line ? line + " " : "") + word.slice(0, cut)); line = ""; word = word.slice(cut);
        }
        const next = line ? `${line} ${word}` : word;
        if (font.widthOfTextAtSize(next, size) > width && line) { lines.push(line); line = word; } else line = next;
      }
      lines.push(line);
    }
    return lines;
  }
  text(text: string, o: { size?: number; bold?: boolean; indent?: number; colour?: ReturnType<typeof rgb>; after?: number } = {}) {
    const size = o.size ?? 10, font = o.bold ? this.bold : this.regular, indent = o.indent ?? 0, lead = size * 1.38;
    for (const line of this.wrap(text, font, size, A4.w - 2 * M - indent)) {
      this.room(lead);
      this.y -= lead;
      if (line) this.page.drawText(line, { x: M + indent, y: this.y, size, font, color: o.colour ?? INK });
    }
    this.y -= o.after ?? 2;
  }
  heading(text: string) {
    this.room(60);
    this.y -= 12;
    this.text(text, { size: 13, bold: true, after: 3 });
    this.page.drawLine({ start: { x: M, y: this.y }, end: { x: A4.w - M, y: this.y }, thickness: 0.6, color: LINE });
    this.y -= 4;
  }
  /** "Label: value" with the label in bold. */
  field(label: string, value: string, indent = 0) { this.text(`${label}: ${value}`, { indent }); }
  bullet(text: string, o: { bold?: boolean } = {}) {
    this.room(14);
    this.page.drawText("-", { x: M + 4, y: this.y - 13.8, size: 10, font: this.regular, color: INK });
    this.text(text, { indent: 14, bold: o.bold });
  }
}

const licenceLines = (w: Writer, l: Licence, indent = 14) => {
  w.field("Licence", `${formatLicenceNumber(l.licenceNumber, l.zoneCode)}, "${given(l.title)}"`, indent);
  w.field("Proprietor on the record", given(l.proprietor), indent);
  w.field("Status on the Bureau's list", l.status, indent);
  w.field("Expiry date", formatDate(l.expiryDate), indent);
  w.field("Head office on the record", [l.headOfficeAddress, l.headOfficeCity].filter(Boolean).join(", ") || "not given", indent);
  w.field("Phone numbers on the record", l.phones.join(", ") || "not given", indent);
  if (l.branches.length) w.field("Branch offices on the record", l.branches.map((b) => [b.address, b.city].filter(Boolean).join(", ")).join(" | "), indent);
  w.field("From the Bureau list collected on", formatDate(l.collectionDate), indent);
};

/**
 * FR-40: the pack as the bytes of a PDF. Throws NO_PACK when the check did not run.
 *
 * The file is kept at or under `maxBytes` (CR-63). The pictures are fitted in, in their order, as long as there is
 * room; a picture for which there is no room is not dropped silently: it keeps its page, which says that it was
 * not placed, why, and where it can be seen. The finished file is measured, and if it is still too large (a PNG can
 * grow when it is placed in a PDF) the largest placed picture is taken out and the file is made again.
 */
export async function buildEvidencePack(input: PackInput): Promise<Uint8Array> {
  const maxBytes = input.maxBytes ?? PACK_DEFAULTS["pack.max_bytes"];
  const leftOut = new Set<number>();
  let used = 0;
  input.pictures.forEach((p, i) => {
    const info = inspectPicture(p.bytes);
    if (!info.ok || info.type === "image/webp") return; // not placed in any case; takes no room
    if (used + p.bytes.length > maxBytes - WORDS_RESERVE) leftOut.add(i); else used += p.bytes.length;
  });
  for (;;) {
    const made = await buildOnce(input, leftOut, maxBytes);
    if (made.bytes.length <= maxBytes || made.placed.length === 0) return made.bytes;
    leftOut.add(made.placed.reduce((a, b) => (input.pictures[b].bytes.length > input.pictures[a].bytes.length ? b : a)));
  }
}

const megabytes = (n: number) => `${(n / 1_000_000).toFixed(1)} MB`;

async function buildOnce(input: PackInput, leftOut: Set<number>, maxBytes: number): Promise<{ bytes: Uint8Array; placed: number[] }> {
  const { result, pictures, madeAt } = input;
  const placed: number[] = [];
  if (!result.ran || !result.verdict) throw new Error(NO_PACK);
  const o = result.offer, v = result.verdict;
  const doc = await PDFDocument.create();
  doc.setTitle(`DepartGuard evidence pack: check of ${formatDate(result.checkedOn)}`);
  doc.setSubject("Record of a check on stored copies of public lists. Not an official document.");
  doc.setCreator("DepartGuard"); doc.setProducer("DepartGuard (pdf-lib)");
  doc.setCreationDate(madeAt); doc.setModificationDate(madeAt);
  const w = new Writer(doc, await doc.embedFont(StandardFonts.Helvetica), await doc.embedFont(StandardFonts.HelveticaBold));

  // First page: what this is, the verdict, the dates.
  w.text("DepartGuard", { size: 11, bold: true, colour: GREY, after: 0 });
  w.text("Evidence pack of a check", { size: 20, bold: true, after: 8 });
  const boxTop = w.y;
  w.y -= 6;
  w.text(PACK_STATEMENT, { size: 10, indent: 10, after: 8 });
  w.page.drawRectangle({ x: M, y: w.y, width: A4.w - 2 * M, height: boxTop - w.y, borderColor: INK, borderWidth: 0.8 });
  w.y -= 14;
  w.text(`Verdict: ${v.label}`, { size: 17, bold: true, after: 4 });
  w.text(v.summary, { size: 10.5, after: 2 });
  if (result.notice) { w.text(result.notice.title, { bold: true }); w.text(result.notice.detail); }

  w.heading("Dates");
  w.field("Date of the check", formatDate(result.checkedOn));
  for (const s of result.sources) w.text(`${s.label}: collected on ${formatDate(s.collectionDate)} (${s.ageDays} ${s.ageDays === 1 ? "day" : "days"} before the check)`);
  if (result.sources.length === 0) w.text("No official list was used.");
  w.field("Legal fees last confirmed on", result.legalFees ? formatDate(result.legalFees.lastConfirmed) : "not stored");
  if (input.savedAt) w.field("Saved as a case on", pakistanDateTime(new Date(input.savedAt)));
  w.field("This pack was made on", pakistanDateTime(madeAt));
  w.text(result.statement, { colour: GREY, size: 9, after: 0 });

  w.heading(`Reasons for the verdict (${result.flags.length})`);
  if (result.flags.length === 0) w.text("The check raised no warning sign. That is not a promise about the offer: it only means that nothing in the stored lists and settings spoke against the details that were entered.");
  result.flags.forEach((f, i) => {
    w.room(40);
    w.text(`${i + 1}. ${f.title}`, { bold: true });
    w.text(f.detail, { indent: 14 });
    w.text(`Rests on: ${f.basis}`, { indent: 14, colour: GREY, size: 9, after: 5 });
  });

  w.heading("The offer as it was entered");
  const urdu = Object.values(o).reduce<number>((n, val) => n + (typeof val === "string" ? printable(val).urdu : 0), 0);
  w.field("Kind of offer", o.offerType === "direct" ? "Direct (from the employer, no agent)" : "Through an agent");
  w.field("Agent or agency name", given(o.agentName));
  w.field("Licence number given", given(o.licenceNumber));
  w.field("Agent's phone number", given(o.phone));
  w.field("City of the agent's office", given(o.officeCity));
  w.field("Country of the job", given(o.destinationCountry));
  w.field("Job title", given(o.jobTitle));
  w.field("Promised salary a month", given(o.promisedSalary));
  w.field("Amount asked", o.amountAsked === null ? "not given" : rupees(o.amountAsked));
  w.field("How the money was to be paid", given(PAYMENT_ROUTES.find((r) => r.value === o.paymentRoute)?.label));
  w.field("Permission number given", given(o.permissionNumber));
  w.field("District of the person who made the check", given(o.district));
  w.text("Words of the offer:", { after: 0 });
  w.text(o.offerText ? `"${o.offerText.replace(/"/g, "'")}"` : "not given", { indent: 14 });
  if (urdu > 0) w.text(`Note: the words in Urdu script (${urdu} letters) cannot be printed in this PDF, so each run of them is marked ${URDU_MARK}; they are shown in full in the picture of the offer, if one was given, and on the page of the saved case.`, { bold: true });

  w.heading("Official records used");
  w.text("Source: the public lists of the Bureau of Emigration and Overseas Employment, as stored in DepartGuard on the collection dates above.", { colour: GREY, size: 9 });
  if (result.matched) {
    w.text(`Licence record matched by ${result.matched.by === "number" ? "the licence number" : "the name"}:`, { bold: true });
    licenceLines(w, result.matched.licence);
  } else w.text(o.offerType === "direct" ? "No licence record was looked up, because the offer is a direct one." : "No licence record was matched to this offer.", { bold: true });
  const others = result.closest.filter((c) => c.licence.id !== result.matched?.licence.id);
  if (others.length) {
    w.text("Closest names on the Bureau's list (shown for comparison only):", { bold: true });
    for (const c of others) w.bullet(`${formatLicenceNumber(c.licence.licenceNumber, c.licence.zoneCode)}, "${given(c.licence.title)}", status ${c.licence.status}, head office city ${given(c.licence.headOfficeCity)}, list collected on ${formatDate(c.licence.collectionDate)}`);
  }
  if (result.permission.length) {
    w.text(`Permission ${result.permission[0].permissionNumber} on the Bureau's list of approved foreign jobs:`, { bold: true });
    for (const j of result.permission) w.bullet(`${given(j.jobTitle)}; ${given(j.placeOfDuty ?? j.country)}; salary ${given(j.salaryText)}; jobs ${given(j.jobsAvailable)} of ${given(j.jobsTotal)}; granted on ${formatDate(j.grantDate)}; held by ${j.oepLicenceNumber ? `licence ${j.oepLicenceNumber}/${j.oepZoneCode ?? j.oepZoneName ?? "zone not given"}` : "holder not given"}${j.oepName ? `, "${j.oepName}"` : ""}; list collected on ${formatDate(j.collectionDate)}`);
  } else if (o.permissionNumber) w.text(`Permission ${o.permissionNumber}: no job line under this number was in the stored list of approved foreign jobs.`, { bold: true });
  if (result.legalFees) {
    const f = result.legalFees;
    w.text(`Legal fees for ${f.kind === "direct" ? "a direct offer" : "an offer through an agent"} (a stored setting, last confirmed on ${formatDate(f.lastConfirmed)}):`, { bold: true });
    for (const i of f.items) w.bullet(`${i.label}: ${rupees(i.amount)}`);
    w.text(`Total of the legal fees: ${rupees(f.total)}. The air ticket, the medical test and the visa may be charged at their actual cost, each with a receipt.`, { indent: 14 });
  }

  w.heading(`Everything the check found (${result.findings.length})`);
  const KIND = { matches: "Agrees with the record", attention: "Needs attention", information: "For information", not_checked: "Not checked" } as const;
  for (const f of result.findings) {
    w.room(36);
    w.text(`${f.title}  [${KIND[f.kind]}]`, { bold: true });
    w.text(f.detail, { indent: 14 });
    for (const x of f.facts ?? []) w.text(`${x.label}: ${[x.entered !== undefined ? `entered: ${x.entered}` : null, x.official !== undefined ? `official record: ${x.official}` : null].filter(Boolean).join("; ")}`, { indent: 24, size: 9 });
    if (f.basis) w.text(`Rests on: ${f.basis}`, { indent: 14, colour: GREY, size: 9 });
    w.y -= 3;
  }
  if (result.notMade.length) {
    w.heading(`Checks that were not made (${result.notMade.length})`);
    for (const n of result.notMade) { w.text(n.title, { bold: true }); w.text(n.detail, { indent: 14, after: 4 }); }
  }
  if (result.offices.forDistrict) {
    const p = result.offices.forDistrict;
    w.heading("Protector of Emigrants office for the district");
    w.text(`${p.name}${p.address ? `, ${p.address}` : ""}${p.phone ? `. Telephone: ${p.phone}` : ""}`);
  }

  // The pictures: a list here, then each on a page of its own.
  const n = pictures.length;
  if (n === 0) { w.heading("Pictures of the offer"); w.text("No picture was given with this check."); }
  else {
    w.heading(`Pictures of the offer (${n})`);
    w.text(`${n === 1 ? "The picture is" : "The pictures are"} on the ${n === 1 ? "page" : "pages"} that follow, as ${n === 1 ? "it was" : "they were"} uploaded. Nothing in ${n === 1 ? "it" : "them"} was changed.`);
    if (leftOut.size > 0) w.text(`${leftOut.size === n ? (n === 1 ? "This picture is" : "These pictures are") : `${leftOut.size} of them ${leftOut.size === 1 ? "is" : "are"}`} listed but not placed in this PDF, because the file would be larger than ${megabytes(maxBytes)}, the most that can be sent in one download. ${leftOut.size === 1 ? "Its" : "Each such"} page says so and says where the picture can be seen.`, { bold: true });
  }
  const where = input.savedAt ? "It is kept with the saved case and can be seen on the page of the case" : "It is kept with the check for 24 hours and can be seen on the result page";
  for (let i = 0; i < n; i++) {
    const p = pictures[i];
    const info = inspectPicture(p.bytes);
    const label = `Picture ${i + 1} of ${n}: ${UPLOAD_KIND_LABELS[p.kind] ?? "Picture"}`;
    const size = `${p.bytes.length.toLocaleString("en")} bytes`;
    w.newPage();
    let image: PDFImage | null = null, why = "its file could not be read";
    if (info.ok && info.type === "image/webp") why = "a PDF made here can hold JPEG and PNG pictures only";
    else if (info.ok && leftOut.has(i)) why = `with it the file would be larger than ${megabytes(maxBytes)}, the most that can be sent in one download`;
    else if (info.ok) {
      // A copy with its own memory: pdf-lib reads a JPEG from the start of the underlying memory block, and the bytes
      // that come from the database or an upload are often a window into a larger block (defect D-15).
      const own = new Uint8Array(p.bytes);
      try { image = info.type === "image/png" ? await doc.embedPng(own) : await doc.embedJpg(own); } catch { image = null; }
    }
    if (!image) {
      w.text(`${label} (${info.ok ? `${info.type === "image/webp" ? "WebP" : info.type === "image/png" ? "PNG" : "JPEG"}, ${info.width} x ${info.height} pixels, ` : ""}${size}).`, { bold: true, size: 11 });
      w.text(`This ${info.ok && info.type === "image/webp" ? "WebP " : ""}picture could not be placed in this PDF, because ${why}. ${where}.`);
      continue;
    }
    w.text(`${label} (${info.ok && info.type === "image/png" ? "PNG" : "JPEG"}, ${image.width} x ${image.height} pixels, ${size})`, { bold: true, size: 11, after: 8 });
    const maxW = A4.w - 2 * M, maxH = w.y - M - 30;
    const scale = Math.min(maxW / image.width, maxH / image.height, 2);
    placed.push(i);
    const dw = image.width * scale, dh = image.height * scale;
    w.page.drawImage(image, { x: M + (maxW - dw) / 2, y: w.y - dh, width: dw, height: dh });
    w.page.drawRectangle({ x: M + (maxW - dw) / 2, y: w.y - dh, width: dw, height: dh, borderColor: LINE, borderWidth: 0.5 });
    w.y -= dh;
  }

  const pages = doc.getPages();
  pages.forEach((page, i) => {
    page.drawLine({ start: { x: M, y: M + 6 }, end: { x: A4.w - M, y: M + 6 }, thickness: 0.5, color: LINE });
    page.drawText(`DepartGuard evidence pack. Check of ${formatDate(result.checkedOn)}. Record of a check on stored copies of public lists; not an official document.`, { x: M, y: M - 6, size: 7.5, font: w.regular, color: GREY });
    const no = `page ${i + 1} of ${pages.length}`;
    page.drawText(no, { x: A4.w - M - w.regular.widthOfTextAtSize(no, 7.5), y: M - 17, size: 7.5, font: w.regular, color: GREY });
  });
  return { bytes: await doc.save(), placed };
}

export const packFileName = (checkedOn: string) => `departguard-evidence-pack-${checkedOn}.pdf`;

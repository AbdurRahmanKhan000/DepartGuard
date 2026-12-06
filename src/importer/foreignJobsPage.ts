/**
 * Reads a saved copy (browser "Save page as", "Webpage, HTML only") of the Bureau's
 * foreign jobs page. Adapter pattern: turns the Bureau's page layout into the system's
 * own ForeignJobRow. It only reads the file it is given and never contacts the Bureau's
 * website (NFR-19).
 *
 * Everything this reader assumes about the page's layout is in the block marked
 * PAGE LAYOUT below, so a change the Bureau makes to its page is corrected in one place.
 */
import * as cheerio from "cheerio";
import { readStatedTotal } from "./statedTotal";
import type { AnyNode } from "domhandler";
import { parseBureauDate } from "@/domain/dates";
import { clean } from "@/domain/text";
import { looksLikeText, MAX_FILE_BYTES } from "./licenceListPage";
import type { ForeignJobRow, ForeignJobsReader, PageReadResult, RejectedRow } from "./types";

// ---- PAGE LAYOUT ---------------------------------------------------------------------
// The page holds several tables. The one wanted has exactly these seven headers, in this order.
export const FOREIGN_JOBS_COLUMNS = [
  "Job Title",
  "Available / Total Jobs",
  "Salary",
  "Place of Duty",
  "Grant Date",
  "Permission No.",
  "OEP/Foreign Employer Details",
] as const;
const COL = { title: 0, counts: 1, salary: 2, place: 3, grant: 4, permission: 5, holder: 6 } as const;
// The job title links to ".../foreign-jobs/<permission number>/<job number>/<words>".
const JOB_LINK = /\/foreign-jobs\/(\d+)\/(\d+)(?:\/|$)/;
// "1 / 1", "12 / 40"
const COUNTS = /^(\d+)\s*\/\s*(\d+)$/;
// "1400 Rial (SAR)", "1200 - 1500 Rial (SAR)", "2,500.50 Dirham (AED)", "1500"
const SALARY = /^([\d,]+(?:\.\d+)?)(?:\s*(?:-|–|to)\s*([\d,]+(?:\.\d+)?))?\s*(.*)$/i;
// "680/Rawalpindi , Al-Waqas Enterprises": licence number, zone name, then the holder's name.
const HOLDER = /^0*(\d{1,7})\s*\/\s*([^,]*?)\s*(?:,\s*(.*))?$/;
// A permission number is digits only (7 digits on the page seen; other lengths are accepted).
const PERMISSION = /^\d{4,12}$/;
// ---------------------------------------------------------------------------------------

const key = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
const EXPECTED_KEYS = FOREIGN_JOBS_COLUMNS.map(key);
const num = (s: string) => Number(s.replace(/,/g, ""));

/** "1200 - 1500 Rial (SAR)" gives 1200, 1500 and "Rial (SAR)". undefined = cannot be read as a salary. */
export function parseSalary(text: string | null): { min: number | null; max: number | null; currency: string | null } | undefined {
  if (!text) return { min: null, max: null, currency: null };
  const m = SALARY.exec(text);
  if (!m) return undefined;
  const a = num(m[1]);
  const b = m[2] ? num(m[2]) : a;
  if (!Number.isFinite(a) || !Number.isFinite(b)) return undefined;
  return { min: Math.min(a, b), max: Math.max(a, b), currency: clean(m[3]) };
}

/** "Hail, Saudi Arabia" gives "Saudi Arabia": the country is the part after the last comma. */
export function countryFromPlace(place: string | null): string | null {
  if (!place) return null;
  const parts = place.split(",").map((p) => p.trim()).filter((p) => p !== "");
  return parts.length === 0 ? null : parts[parts.length - 1];
}

/** "680/Rawalpindi , Al-Waqas Enterprises" gives licence 680, zone "Rawalpindi" and the holder's name. */
export function parseHolder(text: string | null): { licenceNumber: number; zoneName: string | null; name: string | null } | undefined {
  if (!text) return undefined;
  const m = HOLDER.exec(text);
  if (!m || Number(m[1]) < 1) return undefined;
  return { licenceNumber: Number(m[1]), zoneName: clean(m[2]), name: clean(m[3]) };
}

function readRow($: cheerio.CheerioAPI, tr: AnyNode, position: number): ForeignJobRow | RejectedRow {
  const cells = $(tr).children("td");
  const rowText = clean($(tr).text())?.slice(0, 300) ?? "";
  const reject = (reason: string): RejectedRow => ({ position, reason, rowText });
  if (cells.length !== FOREIGN_JOBS_COLUMNS.length) {
    return reject(`The row has ${cells.length} columns; ${FOREIGN_JOBS_COLUMNS.length} are expected.`);
  }
  const text = (i: number) => clean(cells.eq(i).text());

  const permissionNumber = (text(COL.permission) ?? "").replace(/\s+/g, "");
  if (permissionNumber === "") return reject("The row has no permission number.");
  if (!PERMISSION.test(permissionNumber)) return reject(`The permission number "${permissionNumber}" is not a number.`);

  const link = JOB_LINK.exec(cells.eq(COL.title).find("a").attr("href") ?? "");
  const jobNumber = link && link[1] === permissionNumber ? link[2] : null;

  const countsText = text(COL.counts);
  const counts = countsText ? COUNTS.exec(countsText) : null;
  if (countsText && !counts) return reject(`The available / total jobs "${countsText}" is not in the form "1 / 1".`);

  const salaryText = text(COL.salary);
  const salary = parseSalary(salaryText);
  if (!salary) return reject(`The salary "${salaryText}" does not begin with a number.`);

  const grantText = text(COL.grant);
  const grantDate = parseBureauDate(grantText);
  if (grantDate === undefined) return reject(`The grant date "${grantText}" is not a date in the form dd/mm/yyyy.`);

  const holderText = text(COL.holder);
  const holder = parseHolder(holderText);
  if (holderText && !holder) return reject(`The licence holder "${holderText.slice(0, 80)}" is not in the form "680/Rawalpindi , Name".`);

  const placeOfDuty = text(COL.place);
  return {
    position, permissionNumber, jobNumber,
    jobTitle: text(COL.title),
    jobsAvailable: counts ? Number(counts[1]) : null,
    jobsTotal: counts ? Number(counts[2]) : null,
    salaryText, salaryMin: salary.min, salaryMax: salary.max, salaryCurrency: salary.currency,
    placeOfDuty, country: countryFromPlace(placeOfDuty),
    grantDate,
    oepLicenceNumber: holder?.licenceNumber ?? null,
    oepZoneName: holder?.zoneName ?? null,
    oepName: holder?.name ?? null,
  };
}

export const foreignJobsPageReader: ForeignJobsReader = {
  source: "foreign_jobs",
  sourceLabel: "Bureau foreign jobs list",

  read(file): PageReadResult<ForeignJobRow> {
    try {
      if (file.bytes.length === 0) return { recognised: false, reason: "The file is empty." };
      if (file.bytes.length > MAX_FILE_BYTES) return { recognised: false, reason: "The file is larger than 5 MB, which a saved foreign jobs page never is." };
      if (!looksLikeText(file.bytes)) return { recognised: false, reason: "Wrong kind of file: this is not a saved web page (it looks like a picture, a document or another non-text file)." };
      const text = new TextDecoder("utf-8").decode(file.bytes);
      if (!/<table[\s>]/i.test(text)) {
        return { recognised: false, reason: /<html[\s>]|<body[\s>]|<!doctype html/i.test(text) ? "No foreign jobs table found: this web page has no table on it." : "Wrong kind of file: this is not a saved web page." };
      }
      const $ = cheerio.load(text);
      let best: { table: AnyNode; missing: string[] } | null = null;
      for (const table of $("table").toArray()) {
        const headers = $(table).find("tr").first().find("th,td").toArray().map((c) => key($(c).text()));
        const missing = FOREIGN_JOBS_COLUMNS.filter((_, i) => !headers.includes(EXPECTED_KEYS[i]));
        if (!best || missing.length < best.missing.length) best = { table, missing: [...missing] };
        if (missing.length === 0) break;
      }
      // A table with fewer than four of the seven headers is some other table, not a damaged foreign jobs table.
      if (!best || best.missing.length > 3) return { recognised: false, reason: "No foreign jobs table found: the page has tables, but none is the Bureau's foreign jobs list." };
      if (best.missing.length > 0) return { recognised: false, ownPage: true, reason: `Expected columns missing from the foreign jobs table: ${best.missing.join(", ")}.` };
      const headerOrder = $(best.table).find("tr").first().find("th,td").toArray().map((c) => key($(c).text()));
      if (EXPECTED_KEYS.some((k, i) => headerOrder[i] !== k)) {
        return { recognised: false, ownPage: true, reason: "The foreign jobs table's columns are not in the Bureau's usual order, so the page cannot be read reliably." };
      }
      const trs = $(best.table).find("tr").toArray().filter((tr) => $(tr).children("td").length > 0);
      if (trs.length === 0) return { recognised: false, ownPage: true, reason: "The foreign jobs table on this page has no job rows." };

      const rows: ForeignJobRow[] = [];
      const rejected: RejectedRow[] = [];
      trs.forEach((tr, i) => {
        let out: ForeignJobRow | RejectedRow;
        try { out = readRow($, tr, i + 1); } catch { out = { position: i + 1, reason: "The row could not be read.", rowText: "" }; }
        if ("reason" in out) rejected.push(out);
        else rows.push(out);
      });
      return { recognised: true, rows, rejected, statedTotal: readStatedTotal($, "records") };
    } catch {
      return { recognised: false, reason: "The file could not be read as a web page." };
    }
  },
};

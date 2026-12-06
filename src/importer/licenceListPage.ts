/**
 * Reads a saved copy (browser "Save page as") of the Bureau's licence list page.
 * Adapter pattern: turns the Bureau's page layout into the system's own LicenceRow.
 * It only reads the file it is given. It never contacts the Bureau's website (NFR-19).
 */
import * as cheerio from "cheerio";
import type { AnyNode } from "domhandler";
import { parseBureauDate } from "@/domain/dates";
import { clean } from "@/domain/text";
import { LICENCE_STATUSES, type BranchOffice, type LicenceStatus } from "@/domain/types";
import { readStatedTotal } from "./statedTotal";
import type { LicenceRow, OfficialPageReader, PageReadResult, RejectedRow } from "./types";

export const EXPECTED_COLUMNS = [
  "Licence No.",
  "Proprietor Name",
  "Licence Title",
  "Status",
  "Expiry Date",
  "OEP Head Office",
  "Branch Office(s)",
] as const;

export const MAX_FILE_BYTES = 5 * 1024 * 1024;

const key = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
const EXPECTED_KEYS = EXPECTED_COLUMNS.map(key);

export function looksLikeText(bytes: Uint8Array): boolean {
  const n = Math.min(bytes.length, 4096);
  let odd = 0;
  for (let i = 0; i < n; i++) {
    const b = bytes[i];
    if (b === 0) return false;
    if (b < 9 || (b > 13 && b < 32)) odd++;
  }
  return odd / Math.max(n, 1) < 0.05;
}

/** "street, City, Province" gives the city; null when it cannot be told. */
export function cityFromAddress(address: string | null): string | null {
  if (!address) return null;
  const parts = address.split(",").map((p) => p.trim());
  if (parts.length < 3) return null;
  const city = parts[parts.length - 2].replace(/\.+$/, "").trim();
  return /[a-z]/i.test(city) ? city : null;
}

/** Splits "051-9253241 , 0519253247 ," into its numbers. */
export function splitPhones(text: string | null): string[] {
  if (!text) return [];
  return text
    .split(/[,;]/)
    .map((p) => p.trim())
    .filter((p) => p.replace(/\D/g, "").length >= 5);
}

/** A branch entry is an address that may end with a phone number: "..., Rawalpindi, Punjab 515581110". */
export function parseBranch(text: string): BranchOffice | null {
  const whole = clean(text);
  if (!whole) return null;
  let address = whole;
  const phones: string[] = [];
  const tail = /^(.*?)\s*((?:\+?\d[\d\s-]{5,}\d)(?:\s*,\s*\+?\d[\d\s-]{5,}\d)*)\s*,?$/.exec(whole);
  if (tail && /[a-z]/i.test(tail[1])) {
    address = tail[1];
    phones.push(...splitPhones(tail[2]));
  }
  // The city is read before empty endings (", ,") are trimmed, so that an entry
  // with no city and province is "not given" rather than a wrong guess.
  const city = cityFromAddress(address.trim());
  address = address.replace(/[\s,]+$/, "").trim();
  if (address === "") return null;
  return { address, city, phones };
}

function readRow($: cheerio.CheerioAPI, tr: AnyNode, position: number): LicenceRow | RejectedRow {
  const cells = $(tr).children("td");
  const rowText = clean($(tr).text())?.slice(0, 300) ?? "";
  const reject = (reason: string): RejectedRow => ({ position, reason, rowText });
  if (cells.length !== EXPECTED_COLUMNS.length) {
    return reject(`The row has ${cells.length} columns; ${EXPECTED_COLUMNS.length} are expected.`);
  }

  // Licence number: the text before any line break ("0021 / SKT<br>6 Permissions Available").
  const numberCell = cells.eq(0).clone();
  numberCell.find("a").remove();
  const numberText = clean(numberCell.text()) ?? "";
  if (numberText === "") return reject("The row has no licence number.");
  const m = /^0*(\d{1,7})\s*\/\s*([A-Za-z]{2,5})$/.exec(numberText);
  if (!m || Number(m[1]) < 1) return reject(`The licence number "${numberText}" is not in the form "0001 / RWP".`);

  const statusText = clean(cells.eq(3).text()) ?? "";
  const status = LICENCE_STATUSES.find((s) => s.toLowerCase() === statusText.toLowerCase()) as LicenceStatus | undefined;
  if (!status) {
    return reject(statusText === "" ? "The row has no status." : `The status "${statusText}" is not one of the six known values.`);
  }

  const expiry = parseBureauDate(clean(cells.eq(4).text()));
  if (expiry === undefined) return reject(`The expiry date "${clean(cells.eq(4).text())}" is not a date in the form dd/mm/yyyy.`);

  // Head office: the address, then a line break, then the phone numbers.
  const headHtml = cells.eq(5).html() ?? "";
  const [addressHtml, ...phoneHtml] = headHtml.split(/<br\s*\/?>/i);
  const headOfficeAddress = clean(cheerio.load(`<i>${addressHtml}</i>`)("i").text());
  const phones = splitPhones(clean(cheerio.load(`<i>${phoneHtml.join(" , ")}</i>`)("i").text()));

  // Branch offices: one entry between each pair of rules (<hr>).
  const branches = (cells.eq(6).html() ?? "")
    .split(/<hr\s*\/?>/i)
    .map((part) => parseBranch(cheerio.load(`<i>${part}</i>`)("i").text()))
    .filter((b): b is BranchOffice => b !== null);

  return {
    position,
    licenceNumber: Number(m[1]),
    zoneCode: m[2].toUpperCase(),
    title: clean(cells.eq(2).text()),
    proprietor: clean(cells.eq(1).text()),
    status,
    expiryDate: expiry,
    headOfficeAddress,
    headOfficeCity: cityFromAddress(headOfficeAddress),
    phones,
    branches,
  };
}

export const licenceListPageReader: OfficialPageReader = {
  source: "licence_list",
  sourceLabel: "Bureau licence list",

  read(file): PageReadResult {
    try {
      if (file.bytes.length === 0) return { recognised: false, reason: "The file is empty." };
      if (file.bytes.length > MAX_FILE_BYTES) {
        return { recognised: false, reason: "The file is larger than 5 MB, which a saved licence list page never is." };
      }
      if (!looksLikeText(file.bytes)) {
        return { recognised: false, reason: "Wrong kind of file: this is not a saved web page (it looks like a picture, a document or another non-text file)." };
      }
      const text = new TextDecoder("utf-8").decode(file.bytes);
      if (!/<table[\s>]/i.test(text)) {
        return { recognised: false, reason: /<html[\s>]|<body[\s>]|<!doctype html/i.test(text) ? "No licence table found: this web page has no table on it." : "Wrong kind of file: this is not a saved web page." };
      }
      const $ = cheerio.load(text);
      let best: { table: AnyNode; missing: string[] } | null = null;
      for (const table of $("table").toArray()) {
        const headers = $(table).find("tr").first().find("th,td").toArray().map((c) => key($(c).text()));
        const missing = EXPECTED_COLUMNS.filter((_, i) => !headers.includes(EXPECTED_KEYS[i]));
        if (!best || missing.length < best.missing.length) best = { table, missing: [...missing] };
        if (missing.length === 0) break;
      }
      if (!best || best.missing.length === EXPECTED_COLUMNS.length) {
        return { recognised: false, reason: "No licence table found: the page has tables, but none is the Bureau's licence list." };
      }
      if (best.missing.length > 0) {
        return { recognised: false, ownPage: true, reason: `Expected columns missing from the licence table: ${best.missing.join(", ")}.` };
      }
      const headerOrder = $(best.table).find("tr").first().find("th,td").toArray().map((c) => key($(c).text()));
      if (EXPECTED_KEYS.some((k, i) => headerOrder[i] !== k)) {
        return { recognised: false, ownPage: true, reason: "The licence table's columns are not in the Bureau's usual order, so the page cannot be read reliably." };
      }
      const trs = $(best.table).find("tr").toArray().filter((tr) => $(tr).children("td").length > 0);
      if (trs.length === 0) return { recognised: false, ownPage: true, reason: "The licence table on this page has no licence rows." };

      const rows: LicenceRow[] = [];
      const rejected: RejectedRow[] = [];
      trs.forEach((tr, i) => {
        let out: LicenceRow | RejectedRow;
        try {
          out = readRow($, tr, i + 1);
        } catch {
          out = { position: i + 1, reason: "The row could not be read.", rowText: "" };
        }
        if ("reason" in out) rejected.push(out);
        else rows.push(out);
      });
      return { recognised: true, rows, rejected, statedTotal: readStatedTotal($, "licences") };
    } catch {
      return { recognised: false, reason: "The file could not be read as a web page." };
    }
  },
};

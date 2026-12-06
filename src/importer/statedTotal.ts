/**
 * The total that a saved Bureau page states for its whole list (fix round, problem 2):
 *   "Showing 1 - 50 licences of the total 5357 licences."
 *   "Showing 1 - 50 records of the total 19,763 records"
 * The Bureau prints the line above and below the table, sometimes broken over several lines.
 * A page with no such line, or with two lines that disagree, gives null: the total is never guessed.
 */
import type * as cheerio from "cheerio";

const NUMBER = String.raw`(\d{1,3}(?:,\d{3})+|\d+)`;

export function readStatedTotal($: cheerio.CheerioAPI, unit: "licences" | "records"): number | null {
  // Only the words a visitor sees are read; scripts and styles are left out.
  const page = $.root().clone();
  page.find("script, style, noscript, template").remove();
  const text = page.text().replace(/\s+/g, " ");
  const line = new RegExp(String.raw`Showing ${NUMBER} ?- ?${NUMBER} ${unit} of the total ${NUMBER} ${unit}\b`, "gi");
  const totals = new Set<number>();
  for (const m of text.matchAll(line)) {
    const n = Number(m[3].replace(/,/g, ""));
    if (Number.isSafeInteger(n) && n > 0 && n <= 2_000_000_000) totals.add(n);
    else return null;
  }
  return totals.size === 1 ? [...totals][0] : null;
}

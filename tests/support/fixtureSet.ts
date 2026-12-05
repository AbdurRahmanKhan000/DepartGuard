/**
 * The named fixture pages and the set of 20 invalid files used by the tests.
 * `npm run fixtures:make` writes them to tests/fixtures so they can also be
 * uploaded by hand. Everything on them is invented.
 */
import { bytes, licencesOnPage, pageFileName, renderPage, renderRow, syntheticLicence, syntheticPage, type SyntheticLicence } from "./syntheticPages";

export type FixtureFile = { name: string; bytes: Uint8Array };
const file = (name: string, text: string): FixtureFile => ({ name, bytes: bytes(text) });

export const goodPage = (n: number): FixtureFile => file(pageFileName(n), syntheticPage(n));

/** Page 1 with row 7 damaged: its licence number cell is empty. 49 readable rows, 1 rejected. */
export function damagedRowPage(): FixtureFile {
  const rows = licencesOnPage(1).map((l, i) => (i === 6 ? renderRow(l).replace(/<td>\d{4}  \/ [A-Z]{3}/, "<td>") : renderRow(l)));
  return file("licence-list-page-001-one-damaged-row.html", renderPage(rows, { total: 5500 }));
}

/** The first licence on page 1 that is Valid: used for the status change test. */
export function firstValidOnPage1(): SyntheticLicence {
  return licencesOnPage(1).find((l) => l.status === "Valid")!;
}

/** A copy of page 1 in which one licence's status is changed from Valid to Suspended. */
export function statusChangedPage(): FixtureFile {
  const target = firstValidOnPage1().number;
  return file("licence-list-page-001-status-changed.html", syntheticPage(1, (l) => (l.number === target ? { ...l, status: "Suspended" } : l)));
}

/** Seven special licences: one of each status, and one marked Valid whose expiry date has passed. Also one with two branch offices. */
export const SPECIAL: SyntheticLicence[] = [
  { number: 9001, zone: "PWR", proprietor: "Arlen Dovik", title: "Northgate Falcon Overseas Services", status: "Valid", expiry: "31/12/2028", address: "Office 12, Falcon Plaza, Sample Street 4, Peshawar, Khyber Pakhtunkhwa", city: "Peshawar", phones: ["091-9000111", "03990000222"],
    branches: [{ address: "Suite 2, Cedar Arcade, Test Road 9, Mardan, Khyber Pakhtunkhwa", city: "Mardan", phone: "937900222" }, { address: "Suite 5, Lantern Arcade, Test Road 3, Islamabad, Islamabad Capital Territory", city: "Islamabad" }], permissions: 6 },
  { number: 9002, zone: "LHR", proprietor: "Bevin Halberd", title: "Eastfield Beacon Manpower Bureau", status: "Expired", expiry: "30/06/2024", address: "Office 3, Beacon Plaza, Sample Street 8, Lahore, Punjab", city: "Lahore", phones: ["042-9000333"], branches: [] },
  { number: 9003, zone: "KAR", proprietor: "Corin Morvane", title: "Southport Anchor Recruiting Agency", status: "Suspended", expiry: "31/12/2027", address: "Office 7, Anchor Plaza, Sample Street 1, Karachi South, Sindh", city: "Karachi South", phones: ["021-9000444"], branches: [] },
  { number: 9004, zone: "RWP", proprietor: "Dastan Quenby", title: "Hillview Compass International", status: "Cancelled", expiry: "31/12/2019", address: "Office 9, Compass Plaza, Sample Street 6, Rawalpindi, Punjab", city: "Rawalpindi", phones: ["051-9000555"], branches: [] },
  { number: 9005, zone: "SKT", proprietor: "Elmar Selvik", title: "Riverside Orchard Enterprises", status: "Surrendered", expiry: "31/12/2015", address: "Office 2, Orchard Plaza, Sample Street 5, Sialkot, Punjab", city: "Sialkot", phones: ["052-9000666"], branches: [] },
  { number: 9006, zone: "GRT", proprietor: "Farrin Tarrow", title: "Westbrook Lantern Trade Links", status: "Invalid", expiry: "31/12/2021", address: "Office 5, Lantern Plaza, Sample Street 7, Gujrat, Punjab", city: "Gujrat", phones: ["053-9000777"], branches: [] },
  { number: 9007, zone: "PWR", proprietor: "Gulrez Ulmer", title: "Stonebridge Cedar Employment Promoters", status: "Valid", expiry: "04/12/2026", address: "Office 8, Cedar Plaza, Sample Street 9, Peshawar, Khyber Pakhtunkhwa", city: "Peshawar", phones: ["091-9000888"], branches: [] },
  // A row with the empty fields the Bureau's own page sometimes has.
  { number: 9008, zone: "KAR", proprietor: "", title: "Blank Fields Sample Corporation", status: "Cancelled", expiry: "", address: "", city: "", phones: [], branches: [] },
];

/** `validExpiry` lets a test set the expiry of licence 9007 to "yesterday" for the day it runs. */
export function specialPage(validExpiry?: string): FixtureFile {
  const list = SPECIAL.map((l) => (l.number === 9007 && validExpiry ? { ...l, expiry: validExpiry } : l));
  return file("licence-list-special-cases.html", renderPage(list.map(renderRow), { total: 5500 }));
}

const html = (body: string) => `<!DOCTYPE html><html><head><meta charset="utf-8"><title>Test</title></head><body>${body}</body></html>`;
const bin = (name: string, head: number[], length = 2048): FixtureFile => {
  const b = new Uint8Array(length);
  for (let i = 0; i < length; i++) b[i] = (i * 37 + 11) % 256;
  b.set(head, 0);
  return { name, bytes: b };
};
const cols = ["Licence No.", "Proprietor Name", "Licence Title", "Status", "Expiry Date", "OEP Head Office", "Branch Office(s)"];
const someRows = () => licencesOnPage(3).slice(0, 5).map(renderRow);

/** The set of 20 invalid files (NFR-08, FR-07). Each has the kind of rejection reason expected. */
export function invalidFiles(): { file: FixtureFile; kind: string; reason: RegExp }[] {
  return [
    { kind: "photo (PNG)", file: bin("offer-photo.png", [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), reason: /Wrong kind of file/ },
    { kind: "photo (JPEG)", file: bin("office-front.jpg", [0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0]), reason: /Wrong kind of file/ },
    { kind: "PDF document", file: bin("licence-list.pdf", [0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0, 0]), reason: /Wrong kind of file/ },
    { kind: "Word document", file: bin("licence-list.docx", [0x50, 0x4b, 0x03, 0x04, 0x14, 0, 0, 0]), reason: /Wrong kind of file/ },
    { kind: "ZIP file", file: bin("pages.zip", [0x50, 0x4b, 0x03, 0x04, 0x0a, 0, 0, 0]), reason: /Wrong kind of file/ },
    { kind: "plain text file", file: file("notes.txt", "Licence list saved on Monday.\nCall the office about page 12.\n"), reason: /Wrong kind of file/ },
    { kind: "CSV file", file: file("licences.csv", "Licence No.,Proprietor Name,Licence Title,Status\n0001 / RWP,Someone,Some Title,Valid\n"), reason: /Wrong kind of file/ },
    { kind: "JSON file", file: file("data.json", `{"licences":[{"number":"0001 / RWP","status":"Valid"}]}`), reason: /Wrong kind of file/ },
    { kind: "empty file", file: { name: "empty.html", bytes: new Uint8Array(0) }, reason: /empty/ },
    { kind: "file of spaces only", file: file("blank.html", "   \n\n   \n"), reason: /Wrong kind of file|empty/ },
    { kind: "saved page from another website (no table)", file: file("news-site.html", html("<h1>Evening news</h1><p>Weather for tomorrow.</p>")), reason: /No licence table found/ },
    { kind: "saved page from another website (other table)", file: file("cricket-scores.html", html("<table><thead><tr><th>Team</th><th>Played</th><th>Won</th></tr></thead><tbody><tr><td>A</td><td>3</td><td>2</td></tr></tbody></table>")), reason: /No licence table found/ },
    { kind: "Bureau-like page of another list (foreign jobs columns)", file: file("foreign-jobs.html", html("<table class='table'><thead><tr><th>Job Title</th><th>Available / Total Jobs</th><th>Salary</th><th>Place of Duty</th><th>Grant Date</th><th>Permission No.</th><th>OEP Details</th></tr></thead><tbody><tr><td>Driver</td><td>2/5</td><td>1500</td><td>Riyadh</td><td>01/12/2026</td><td>1234567</td><td>9001/Peshawar</td></tr></tbody></table>")), reason: /No licence table found/ },
    { kind: "licence table with the Status column missing", file: file("missing-status-column.html", renderPage(someRows(), { columns: cols.filter((c) => c !== "Status") })), reason: /Expected columns missing.*Status/ },
    { kind: "licence table with two columns missing", file: file("missing-two-columns.html", renderPage(someRows(), { columns: cols.slice(0, 5) })), reason: /Expected columns missing.*OEP Head Office.*Branch Office/ },
    { kind: "licence table with columns in another order", file: file("columns-reordered.html", renderPage(someRows(), { columns: [cols[2], cols[0], cols[1], ...cols.slice(3)] })), reason: /not in the Bureau's usual order/ },
    { kind: "licence table with no rows", file: file("no-rows.html", renderPage([])), reason: /no licence rows/ },
    { kind: "page cut off before the table", file: file("cut-off.html", syntheticPage(2).slice(0, 420)), reason: /No licence table found/ },
    { kind: "file larger than 5 MB", file: file("too-large.html", syntheticPage(2) + "<!-- " + "x".repeat(5 * 1024 * 1024) + " -->"), reason: /larger than 5 MB/ },
    { kind: "XML feed", file: file("feed.xml", `<?xml version="1.0"?><rss><channel><title>News</title><item><title>One</title></item></channel></rss>`), reason: /Wrong kind of file|No licence table/ },
  ];
}

export { syntheticLicence };

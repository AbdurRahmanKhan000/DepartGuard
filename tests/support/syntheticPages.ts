/**
 * Makes synthetic licence list pages for tests and demos.
 *
 * The pages have exactly the layout of a saved copy of the Bureau's licence list page
 * (same table, same seven columns, same way of writing numbers, dates, phones and branches),
 * but every agent, person, address and phone number on them is INVENTED.
 * No real Bureau record is kept in this repository.
 */

export type SyntheticLicence = {
  number: number;
  zone: string;
  proprietor: string;
  title: string;
  status: "Valid" | "Expired" | "Suspended" | "Cancelled" | "Surrendered" | "Invalid" | string;
  expiry: string; // dd/mm/yyyy or ""
  address: string; // "street, City, Province" or ""
  city: string;
  phones: string[];
  branches: { address: string; city: string; phone?: string }[];
  permissions?: number;
};

// Invented words, chosen so that no title can be mistaken for a real agency.
const STEMS = ["Zarfin", "Meloria", "Tavrik", "Quendale", "Orvista", "Brimal", "Sundric", "Kelvara", "Nashpur", "Dovrin", "Halvex", "Jorimar", "Pelund", "Rasketh", "Yomira", "Calvose", "Drennick", "Elfora", "Fenwald", "Gavrine", "Ibrona", "Lumetra", "Mordane", "Norvick", "Ostrava", "Pindrel", "Quorra", "Rivenna", "Solmark", "Trelune", "Ulvaran", "Vostrel", "Wexmoor", "Xandrik", "Yelvane", "Zomira", "Aldervane", "Belcourt", "Corvessa", "Delmoor"];
const SECOND = ["Gulf", "Star", "Bridge", "Crescent", "Horizon", "Pearl", "Summit", "Falcon", "Harbour", "Meridian", "Pioneer", "Beacon", "Anchor", "Compass", "Orchard", "Lantern", "Cedar", "Emerald", "Granite", "Juniper"];
const SUFFIX = ["Overseas Services", "Manpower Bureau", "Recruiting Agency", "International", "Enterprises", "Trade Links", "Employment Promoters", "Associates", "Corporation", "Overseas Employment", "Human Resources", "Manpower Services"];
const FIRST = ["Arlen", "Bevin", "Corin", "Dastan", "Elmar", "Farrin", "Gulrez", "Haldor", "Imrik", "Javed-Test", "Kelmar", "Lorik", "Mazen-Test", "Nevik", "Orran", "Pavel-Test", "Quillon", "Rustem", "Selwin", "Tarvin"];
const LAST = ["Dovik", "Halberd", "Morvane", "Quenby", "Rostam-Test", "Selvik", "Tarrow", "Ulmer", "Varnic", "Wendale", "Yorvik", "Zelmar"];
const PLACES: { zone: string; city: string; province: string; code: string }[] = [
  { zone: "RWP", city: "Rawalpindi", province: "Punjab", code: "051" },
  { zone: "RWP", city: "Islamabad", province: "Islamabad Capital Territory", code: "051" },
  { zone: "LHR", city: "Lahore", province: "Punjab", code: "042" },
  { zone: "LHR", city: "Faisalabad", province: "Punjab", code: "041" },
  { zone: "KAR", city: "Karachi South", province: "Sindh", code: "021" },
  { zone: "KAR", city: "Karachi East", province: "Sindh", code: "021" },
  { zone: "PWR", city: "Peshawar", province: "Khyber Pakhtunkhwa", code: "091" },
  { zone: "PWR", city: "Mardan", province: "Khyber Pakhtunkhwa", code: "0937" },
  { zone: "SKT", city: "Sialkot", province: "Punjab", code: "052" },
  { zone: "GRT", city: "Gujrat", province: "Punjab", code: "053" },
];
const STATUSES = ["Valid", "Valid", "Valid", "Valid", "Valid", "Expired", "Cancelled", "Cancelled", "Surrendered", "Suspended", "Invalid", "Valid"];

/** Small repeatable random number generator, so the same page number always gives the same page. */
function rng(seed: number) {
  let s = (seed * 2654435761) >>> 0;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

/** The invented licence with this number. The same number always gives the same licence. */
export function syntheticLicence(number: number): SyntheticLicence {
  const r = rng(number + 17);
  const pick = <T,>(list: T[]) => list[Math.floor(r() * list.length)];
  const place = pick(PLACES);
  // The title is unique for each number: stem and suffix walk through every combination.
  const stem = STEMS[number % STEMS.length];
  const second = SECOND[Math.floor(number / STEMS.length) % SECOND.length];
  const suffix = SUFFIX[Math.floor(number / (STEMS.length * SECOND.length)) % SUFFIX.length];
  const title = `${stem} ${second} ${suffix}`;
  const status = pick(STATUSES);
  const year = status === "Valid" ? 2027 + Math.floor(r() * 2) : 1990 + Math.floor(r() * 35);
  const blankProprietor = r() < 0.08;
  const blankExpiry = r() < 0.06;
  const blankAddress = r() < 0.05;
  const local = (n: number) => String(9000000 + ((number * 7919 + n * 104729) % 999999)).padStart(7, "0");
  const phones: string[] = [];
  if (!blankAddress) {
    const count = Math.floor(r() * 3);
    if (count >= 1) phones.push(`${place.code}-${local(1)}`);
    if (count >= 2) phones.push(`0399${local(2)}`);
  }
  const branches: SyntheticLicence["branches"] = [];
  if (r() < 0.07) {
    const n = 1 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) {
      const b = PLACES[(number + i * 3 + 1) % PLACES.length];
      branches.push({ address: `Suite ${i + 2}, ${pick(SECOND)} Arcade, Test Road ${number % 40}, ${b.city}, ${b.province}`, city: b.city, phone: r() < 0.5 ? `${b.code.replace(/^0/, "")}${local(5 + i)}` : undefined });
    }
  }
  return {
    number, zone: place.zone,
    proprietor: blankProprietor ? "" : `${pick(FIRST)} ${pick(LAST)}`,
    title, status,
    expiry: blankExpiry ? "" : `31/12/${year}`,
    address: blankAddress ? "" : `Office ${1 + (number % 90)}, ${pick(SECOND)} Plaza, Sample Street ${1 + (number % 25)}, ${place.city}, ${place.province}`,
    city: blankAddress ? "" : place.city,
    phones, branches,
    permissions: status === "Valid" && r() < 0.3 ? 1 + Math.floor(r() * 9) : undefined,
  };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

const LABEL: Record<string, string> = { Valid: "label-success", Expired: "label-danger" };

export function renderRow(l: SyntheticLicence): string {
  const number = `${String(l.number).padStart(4, "0")}  / ${l.zone}`;
  const permissions = l.permissions ? `<br><a href="#" target="_blank">${l.permissions} Permissions Available</a>` : "";
  const phones = l.phones.length
    ? l.phones.map((p, i) => `<span class="${i === 0 ? "icon icon-phone" : "fa fa-mobile"}"></span>  ${esc(p)} , `).join("")
    : "";
  const branches = l.branches.map((b) => `\n                            ${esc(b.address)} ${b.phone ?? ""}\n              `).join("<hr>");
  return `<tr>
                    
          <td>${number}
            ${permissions}</td>
          <td>${esc(l.proprietor)}</td> 
          <td>${esc(l.title)}</td> 
          <td><span class="label ${LABEL[l.status] ?? "label-warning"}"> ${esc(l.status)} </span></td>
          <td>${l.expiry}</td>
          <td>${esc(l.address)} <br>
             ${phones}  </td>
            <td> ${branches}
                          </td>
          </tr>`;
}

export function renderPage(rows: string[], opts: { from?: number; total?: number; columns?: string[] } = {}): string {
  const columns = opts.columns ?? ["Licence No.", "Proprietor Name", "Licence Title", "Status", "Expiry Date", "OEP Head Office", "Branch Office(s)"];
  const from = opts.from ?? 1;
  return `<!DOCTYPE html>
<!-- SYNTHETIC TEST PAGE. Every agent, person, address and phone number here is invented. Not Bureau data. -->
<html lang="en"><head><meta http-equiv="Content-Type" content="text/html; charset=UTF-8">
<title>List of Overseas Employment Promoters - SYNTHETIC TEST PAGE</title></head>
<body>
<table class="table"><tbody><tr><td><form><input type="text" name="q"></form></td></tr></tbody></table>
<p><strong>Synthetic test page: invented agents only.</strong></p>
<p><strong>Showing ${from} - ${from + rows.length - 1} licences of the total ${opts.total ?? rows.length} licences.</strong></p>
<div class="table-responsive oeps-list">
<table class="table table-bordered table-striped" width="100%">
      <thead>
        <tr>
${columns.map((c) => `          <th><a href="#">${esc(c)}</a> <i class="fa fa-sort"></i></th>`).join("\n")}
        </tr>
      </thead>
      <tbody>
                  ${rows.join("\n                  ")}
                  </tbody>
</table></div>
</body></html>
`;
}

export const ROWS_PER_PAGE = 50;

/** Licences on synthetic page `pageNo` (1, 2, 3 ...): numbers (pageNo-1)*50+1 to pageNo*50. */
export function licencesOnPage(pageNo: number, rowsPerPage = ROWS_PER_PAGE): SyntheticLicence[] {
  const first = (pageNo - 1) * rowsPerPage + 1;
  return Array.from({ length: rowsPerPage }, (_, i) => syntheticLicence(first + i));
}

export function syntheticPage(pageNo: number, change?: (l: SyntheticLicence) => SyntheticLicence | null, totalPages = 110): string {
  const list = licencesOnPage(pageNo).map((l) => (change ? change(l) : l)).filter((l): l is SyntheticLicence => l !== null);
  return renderPage(list.map(renderRow), { from: (pageNo - 1) * ROWS_PER_PAGE + 1, total: totalPages * ROWS_PER_PAGE });
}

export const pageFileName = (pageNo: number) => `licence-list-page-${String(pageNo).padStart(3, "0")}.html`;

export const bytes = (text: string) => new TextEncoder().encode(text);

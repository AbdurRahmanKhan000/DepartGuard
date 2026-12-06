/**
 * Makes synthetic foreign jobs pages for tests and demos.
 *
 * The pages have the layout of a saved copy of the Bureau's foreign jobs page (the same
 * seven-column table among other small tables, the same way of writing the job link, the
 * counts, the salary, the place, the date and the licence holder), but every job, permission
 * number and agency on them is INVENTED. No real Bureau record is kept in this repository.
 */
import { bytes, syntheticLicence } from "./syntheticPages";

export type SyntheticJob = {
  permission: string;
  jobNumber: string | null;
  title: string;
  available: number;
  total: number;
  salary: string; // as written, for example "1200 - 1500 Rial (SAR)"
  place: string; //  "Riyadh, Saudi Arabia"
  grant: string; //  dd/mm/yyyy or ""
  holder: string; // "680/Rawalpindi , Name" or ""
};

export const ZONE_CITY: Record<string, string> = { RWP: "Rawalpindi", LHR: "Lahore", KAR: "Karachi", PWR: "Peshawar", SKT: "Sialkot", GRT: "Gujrat" };

const TITLES = ["TRUCK DRIVER", "HOUSE WORKER", "FARM WORKER", "Electrician", "MASON", "Plumber", "LOADING UN LOADING WORKER", "Cook", "STEEL FIXER", "Welder", "CLEANER", "Carpenter", "HEAVY DRIVER", "Tile Fixer", "SECURITY GUARD"];
const PLACES: [string, string, string][] = [
  ["Riyadh", "Saudi Arabia", "Rial (SAR)"], ["JEDDAH", "Saudi Arabia", "Rial (SAR)"], ["Hail", "Saudi Arabia", "Rial (SAR)"], ["DAMMAM", "Saudi Arabia", "Rial (SAR)"],
  ["Dubai", "United Arab Emirates", "Dirham (AED)"], ["Abu Dhabi", "United Arab Emirates", "Dirham (AED)"], ["Doha", "Qatar", "Riyal (QAR)"], ["Muscat", "Oman", "Rial (OMR)"],
];

/** The licence-holder text the Bureau's foreign jobs page would write for synthetic licence `n`: "41/Peshawar , Title". */
export function holderOf(licenceNumber: number): string {
  const l = syntheticLicence(licenceNumber);
  return `${l.number}/${ZONE_CITY[l.zone] ?? l.zone} , ${l.title}`;
}

/** The invented job with this index (1, 2, 3 ...). The same index always gives the same job. */
export function syntheticJob(i: number, licences = 5500): SyntheticJob {
  const [city, country, money] = PLACES[i % PLACES.length];
  const base = 900 + ((i * 37) % 22) * 50;
  const total = 1 + (i % 12);
  return {
    permission: String(5_000_000 + i),
    jobNumber: String(6_000_000 + i),
    title: TITLES[i % TITLES.length],
    available: 1 + (i % total),
    total,
    salary: i % 7 === 0 ? `${base} - ${base + 300} ${money}` : `${base} ${money}`,
    place: `${city}, ${country}`,
    grant: `${String(1 + (i % 28)).padStart(2, "0")}/${String(1 + (i % 12)).padStart(2, "0")}/2026`,
    holder: holderOf(1 + (i % licences)),
  };
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");

export function renderJobRow(j: SyntheticJob): string {
  const [number, ...name] = j.holder.split(" , ");
  const link = j.jobNumber ? `https://synthetic.invalid/foreign-jobs/${j.permission}/${j.jobNumber}/${slug(j.title)}` : "#";
  return `<tr>
                            <td>
                                                            <a href="${link}">${esc(j.title)}</a>
                                                            </td>
                            <td>${j.available} / ${j.total}</td>
                            <td>${esc(j.salary)}</td>
                            <td>${esc(j.place)}</td>
                            <td>${j.grant}</td>
                            <td>
                                                        <a href="https://synthetic.invalid/foreign-jobs/${j.permission}">${j.permission}</a>
                                                            
                            </td>
                            <td>
                                                        ${esc(number)}
                                ${name.length ? `, ${esc(name.join(" , "))}` : ""}
                                                        </td>
                        </tr>`;
}

export const JOB_COLUMNS = ["Job Title", "Available / Total Jobs", "Salary", "Place of Duty", "Grant Date", "Permission No.", "OEP/Foreign Employer Details"];

export function renderJobsPage(rows: string[], opts: { from?: number; total?: number; columns?: string[] } = {}): string {
  const columns = opts.columns ?? JOB_COLUMNS;
  const from = opts.from ?? 1;
  return `<!DOCTYPE html>
<!-- SYNTHETIC TEST PAGE. Every job, permission number and agency here is invented. Not Bureau data. -->
<html lang="en"><head><meta http-equiv="Content-Type" content="text/html; charset=UTF-8">
<title>Foreign Jobs - SYNTHETIC TEST PAGE</title></head>
<body>
<p><strong>Synthetic test page: invented jobs only.</strong></p>
<p>Showing ${from} - ${from + rows.length - 1} records of the total ${opts.total ?? rows.length} records</p>
<table class="table table-striped table-bordered">
                    <thead>
                    <tr>
${columns.map((c) => `                        <th>${esc(c)}</th>`).join("\n")}
                    </tr>
                    </thead>
                    <tbody>
                        ${rows.join("\n                        ")}
                    </tbody>
</table>
<table><tbody><tr><td><button>&times;</button></td><td>Search</td></tr><tr><td></td><td></td></tr></tbody></table>
<table><tbody><tr><td>&times;</td><td></td></tr></tbody></table>
<table><tbody><tr><td>Sort by</td><td>Relevance</td><td>Date</td></tr></tbody></table>
<table><tbody><tr><td></td></tr></tbody></table>
</body></html>
`;
}

export const JOBS_PER_PAGE = 50;

export function jobsOnPage(pageNo: number, licences = 5500): SyntheticJob[] {
  const first = (pageNo - 1) * JOBS_PER_PAGE + 1;
  return Array.from({ length: JOBS_PER_PAGE }, (_, i) => syntheticJob(first + i, licences));
}

export const jobsPageFileName = (pageNo: number) => `foreign-jobs-page-${String(pageNo).padStart(4, "0")}.html`;

export function syntheticJobsPage(pageNo: number, change?: (j: SyntheticJob) => SyntheticJob | null, licences = 5500): string {
  const list = jobsOnPage(pageNo, licences).map((j) => (change ? change(j) : j)).filter((j): j is SyntheticJob => j !== null);
  return renderJobsPage(list.map(renderJobRow), { from: (pageNo - 1) * JOBS_PER_PAGE + 1, total: 20_000 });
}

export type JobFixtureFile = { name: string; bytes: Uint8Array };
const file = (name: string, text: string): JobFixtureFile => ({ name, bytes: bytes(text) });

export const goodJobsPage = (n: number, licences = 5500): JobFixtureFile => file(jobsPageFileName(n), syntheticJobsPage(n, undefined, licences));

/** Jobs tied to the special licences of fixtureSet.ts (9001 / PWR Northgate Falcon is Valid; 9002 / LHR is Expired). */
export const SPECIAL_JOBS: SyntheticJob[] = [
  { permission: "7700001", jobNumber: "8800001", title: "TRUCK DRIVER", available: 2, total: 5, salary: "1500 Rial (SAR)", place: "Riyadh, Saudi Arabia", grant: "20/11/2026", holder: "9001/Peshawar , Northgate Falcon Overseas Services" },
  { permission: "7700002", jobNumber: "8800002", title: "Electrician", available: 1, total: 1, salary: "1200 - 1500 Rial (SAR)", place: "JEDDAH, Saudi Arabia", grant: "21/11/2026", holder: "9001/Peshawar , Northgate Falcon Overseas Services" },
  // One permission with two job lines.
  { permission: "7700003", jobNumber: "8800003", title: "MASON", available: 4, total: 10, salary: "1800 Dirham (AED)", place: "Dubai, United Arab Emirates", grant: "22/11/2026", holder: "9002/Lahore , Eastfield Beacon Manpower Bureau" },
  { permission: "7700003", jobNumber: "8800004", title: "Carpenter", available: 3, total: 3, salary: "2000 Dirham (AED)", place: "Dubai, United Arab Emirates", grant: "22/11/2026", holder: "9002/Lahore , Eastfield Beacon Manpower Bureau" },
  // A zone written as a city whose code the system does not know.
  { permission: "7700005", jobNumber: "8800005", title: "Cook", available: 1, total: 2, salary: "1100 Riyal (QAR)", place: "Doha, Qatar", grant: "23/11/2026", holder: "9007/Malakand , Stonebridge Cedar Employment Promoters" },
  // Empty cells, as the Bureau's own pages sometimes have.
  { permission: "7700006", jobNumber: null, title: "CLEANER", available: 1, total: 1, salary: "", place: "", grant: "", holder: "" },
];

export const specialJobsPage = (change?: (j: SyntheticJob) => SyntheticJob): JobFixtureFile =>
  file("foreign-jobs-special-cases.html", renderJobsPage(SPECIAL_JOBS.map((j) => (change ? change(j) : j)).map(renderJobRow), { total: 20_000 }));

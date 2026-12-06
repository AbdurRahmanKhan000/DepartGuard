import { describe, expect } from "vitest";
import { countryFromPlace, FOREIGN_JOBS_COLUMNS, foreignJobsPageReader, parseHolder, parseSalary } from "@/importer/foreignJobsPage";
import { licenceListPageReader } from "@/importer/licenceListPage";
import { goodPage } from "../support/fixtureSet";
import { goodJobsPage, JOB_COLUMNS, jobsOnPage, renderJobRow, renderJobsPage, SPECIAL_JOBS, specialJobsPage, syntheticJob } from "../support/syntheticJobs";
import { bytes } from "../support/syntheticPages";
import { tc } from "../support/tc";

const read = (text: string) => foreignJobsPageReader.read({ name: "page.html", bytes: bytes(text) });
const page = (rows: string[], columns?: string[]) => renderJobsPage(rows, { columns });

describe("Reader of the Bureau's foreign jobs page (FR-19, FR-20)", () => {
  tc({ id: "UT-FJ-01", req: ["FR-19", "FR-20"], level: "Unit", technique: "Requirements-based", title: "every field FR-19 lists is read from a row", input: "the special page; row 1: TRUCK DRIVER, 2 / 5, 1500 Rial (SAR), Riyadh, Saudi Arabia, 20/11/2026, 7700001, 9001/Peshawar , Northgate Falcon Overseas Services", expected: "permission 7700001, job number 8800001, country Saudi Arabia, job title, salary 1500 to 1500 Rial (SAR), place of duty, grant date 2026-11-20, licence 9001 zone Peshawar, holder name, 2 of 5 jobs" }, (t) => {
    const r = read(new TextDecoder().decode(specialJobsPage().bytes));
    if (!r.recognised) throw new Error(r.reason);
    t.actual(JSON.stringify(r.rows[0]));
    expect(r.rows[0]).toEqual({
      position: 1, permissionNumber: "7700001", jobNumber: "8800001", jobTitle: "TRUCK DRIVER", jobsAvailable: 2, jobsTotal: 5, salaryText: "1500 Rial (SAR)", salaryMin: 1500, salaryMax: 1500,
      salaryCurrency: "Rial (SAR)", placeOfDuty: "Riyadh, Saudi Arabia", country: "Saudi Arabia", grantDate: "2026-11-20", oepLicenceNumber: 9001, oepZoneName: "Peshawar", oepName: "Northgate Falcon Overseas Services",
    });
  });
  tc({ id: "UT-FJ-02", req: ["FR-20"], level: "Unit", technique: "Requirements-based", title: "a full page of 50 rows; the page's other small tables are ignored", input: "foreign-jobs-page-0001.html (five tables on the page, as on the Bureau's page)", expected: "50 rows read, 0 rejected, in page order" }, (t) => {
    const r = foreignJobsPageReader.read(goodJobsPage(1));
    if (!r.recognised) throw new Error(r.reason);
    t.actual(`${r.rows.length} rows, ${r.rejected.length} rejected; first ${r.rows[0].permissionNumber}, last ${r.rows[49].permissionNumber}`);
    expect([r.rows.length, r.rejected.length]).toEqual([50, 0]);
    expect(r.rows.map((x) => x.permissionNumber)).toEqual(jobsOnPage(1).map((j) => j.permission));
  });
  tc({ id: "UT-FJ-03", req: ["FR-19"], level: "Unit", technique: "Equivalence partitioning", title: "empty cells are read as not given", input: "row with permission 7700006 and empty salary, place, grant date and holder, and no job link", expected: "the row is read; those fields are null" }, (t) => {
    const r = read(page([renderJobRow(SPECIAL_JOBS[5])]));
    if (!r.recognised) throw new Error(r.reason);
    t.actual(JSON.stringify(r.rows[0]));
    expect(r.rows[0]).toMatchObject({ permissionNumber: "7700006", jobNumber: null, salaryText: null, salaryMin: null, placeOfDuty: null, country: null, grantDate: null, oepLicenceNumber: null, oepName: null });
  });

  const salaries: [string, string, { min: number | null; max: number | null; currency: string | null } | undefined, string][] = [
    ["UT-FJ-04", "1400 Rial (SAR)", { min: 1400, max: 1400, currency: "Rial (SAR)" }, "one amount"],
    ["UT-FJ-05", "1200 - 1500 Rial (SAR)", { min: 1200, max: 1500, currency: "Rial (SAR)" }, "a range"],
    ["UT-FJ-06", "2,500.50 Dirham (AED)", { min: 2500.5, max: 2500.5, currency: "Dirham (AED)" }, "another currency, comma and decimals"],
    ["UT-FJ-07", "1500", { min: 1500, max: 1500, currency: null }, "a number with no currency"],
    ["UT-FJ-08", "1500 - 1200 Rial (SAR)", { min: 1200, max: 1500, currency: "Rial (SAR)" }, "a range written high to low"],
    ["UT-FJ-09", "Negotiable", undefined, "words, no number"],
  ];
  for (const [id, text, expected, why] of salaries) {
    tc({ id, req: ["FR-19"], level: "Unit", technique: "Equivalence partitioning", title: `salary: ${why}`, input: `"${text}"`, expected: expected ? JSON.stringify(expected) : "cannot be read; the row is rejected with a reason" }, (t) => {
      const got = parseSalary(text);
      t.actual(JSON.stringify(got) ?? "undefined");
      expect(got).toEqual(expected);
    });
  }

  const holders: [string, string, ReturnType<typeof parseHolder>, string][] = [
    ["UT-FJ-10", "680/Rawalpindi , Al-Sample Enterprises", { licenceNumber: 680, zoneName: "Rawalpindi", name: "Al-Sample Enterprises" }, "as the Bureau writes it (space before the comma)"],
    ["UT-FJ-11", "0680/Rawalpindi, Al-Sample Enterprises", { licenceNumber: 680, zoneName: "Rawalpindi", name: "Al-Sample Enterprises" }, "leading zero, no space"],
    ["UT-FJ-12", "4522/DG Khan , Sample, Sons and Company", { licenceNumber: 4522, zoneName: "DG Khan", name: "Sample, Sons and Company" }, "zone of two words; a comma inside the name"],
    ["UT-FJ-13", "1427/Malakand", { licenceNumber: 1427, zoneName: "Malakand", name: null }, "no holder name"],
    ["UT-FJ-14", "Direct employer, Riyadh", undefined, "no licence number"],
  ];
  for (const [id, text, expected, why] of holders) {
    tc({ id, req: ["FR-19"], level: "Unit", technique: "Equivalence partitioning", title: `licence holder: ${why}`, input: `"${text}"`, expected: expected ? JSON.stringify(expected) : "cannot be read" }, (t) => {
      const got = parseHolder(text);
      t.actual(JSON.stringify(got) ?? "undefined");
      expect(got).toEqual(expected);
    });
  }

  tc({ id: "UT-FJ-15", req: ["FR-19"], level: "Unit", technique: "Equivalence partitioning", title: "country is the part of the place of duty after the last comma", input: `"Hail, Saudi Arabia"; "Al Ain, Abu Dhabi, United Arab Emirates"; "Qatar"; empty`, expected: "Saudi Arabia; United Arab Emirates; Qatar; not given" }, (t) => {
    const got = ["Hail, Saudi Arabia", "Al Ain, Abu Dhabi, United Arab Emirates", "Qatar", null].map(countryFromPlace);
    t.actual(JSON.stringify(got));
    expect(got).toEqual(["Saudi Arabia", "United Arab Emirates", "Qatar", null]);
  });

  const good = syntheticJob(3);
  const badRows: [string, Partial<typeof good>, RegExp, string][] = [
    ["UT-FJ-16", { permission: "" }, /no permission number/, "empty permission number"],
    ["UT-FJ-17", { permission: "47A8808" }, /is not a number/, "permission number with a letter"],
    ["UT-FJ-18", { grant: "2026-12-04" }, /not a date in the form dd\/mm\/yyyy/, "grant date in another form"],
    ["UT-FJ-19", { grant: "31/02/2026" }, /not a date/, "grant date that does not exist"],
    ["UT-FJ-20", { salary: "Negotiable" }, /does not begin with a number/, "salary in words"],
    ["UT-FJ-21", { holder: "Direct employer" }, /licence holder/, "holder with no licence number"],
  ];
  for (const [id, change, reason, why] of badRows) {
    tc({ id, req: ["FR-20"], level: "Unit", technique: "Equivalence partitioning", title: `damaged row: ${why}`, input: `a page of two rows; row 2 has ${JSON.stringify(change)}`, expected: "row 1 is read; row 2 is rejected with its position and the reason" }, (t) => {
      const r = read(page([renderJobRow(syntheticJob(1)), renderJobRow({ ...good, ...change })]));
      if (!r.recognised) throw new Error(r.reason);
      t.actual(`${r.rows.length} read; rejected: ${JSON.stringify(r.rejected.map((x) => [x.position, x.reason]))}`);
      expect(r.rows).toHaveLength(1);
      expect(r.rejected).toHaveLength(1);
      expect(r.rejected[0].position).toBe(2);
      expect(r.rejected[0].reason).toMatch(reason);
    });
  }
  tc({ id: "UT-FJ-22", req: ["FR-20"], level: "Unit", technique: "Equivalence partitioning", title: "a row with the wrong number of columns", input: "a row of 6 cells between two good rows", expected: "2 rows read, the 6-cell row rejected with the reason" }, (t) => {
    const r = read(page([renderJobRow(syntheticJob(1)), "<tr><td>a</td><td>1 / 1</td><td>1</td><td>x</td><td>01/01/2026</td><td>5000009</td></tr>", renderJobRow(syntheticJob(2))]));
    if (!r.recognised) throw new Error(r.reason);
    t.actual(`${r.rows.length} read; ${r.rejected[0]?.reason}`);
    expect(r.rows).toHaveLength(2);
    expect(r.rejected[0].reason).toBe("The row has 6 columns; 7 are expected.");
  });

  const wrongPages: [string, string, RegExp, boolean, string][] = [
    ["UT-FJ-23", page([renderJobRow(good)], JOB_COLUMNS.filter((c) => c !== "Permission No.")), /Expected columns missing from the foreign jobs table: Permission No\./, true, "the Permission No. column missing"],
    ["UT-FJ-24", page([renderJobRow(good)], [JOB_COLUMNS[1], JOB_COLUMNS[0], ...JOB_COLUMNS.slice(2)]), /not in the Bureau's usual order/, true, "columns in another order"],
    ["UT-FJ-25", page([]), /no job rows/, true, "the table with no rows"],
    ["UT-FJ-26", "<html><body><table><tr><th>Team</th><th>Won</th></tr><tr><td>A</td><td>2</td></tr></table></body></html>", /No foreign jobs table found/, false, "a page with some other table"],
    ["UT-FJ-27", "<html><body><p>News</p></body></html>", /No foreign jobs table found/, false, "a page with no table"],
    ["UT-FJ-28", "Permission No.,Job Title\n4768808,Driver\n", /Wrong kind of file/, false, "a CSV file"],
  ];
  for (const [id, text, reason, own, why] of wrongPages) {
    tc({ id, req: ["FR-20", "FR-07"], level: "Unit", technique: "Equivalence partitioning", title: `file not usable: ${why}`, input: why, expected: `not read; reason matches ${reason}` }, (t) => {
      const r = read(text);
      t.actual(JSON.stringify(r));
      expect(r.recognised).toBe(false);
      if (!r.recognised) { expect(r.reason).toMatch(reason); expect(!!r.ownPage).toBe(own); }
    });
  }
  tc({ id: "UT-FJ-29", req: ["FR-20", "FR-02"], level: "Unit", technique: "Decision table", title: "each reader takes its own page and refuses the other list's page", input: "a licence list page and a foreign jobs page, each given to both readers", expected: "licence reader: licence page read, jobs page refused; jobs reader: jobs page read, licence page refused" }, (t) => {
    const got = [licenceListPageReader.read(goodPage(1)).recognised, licenceListPageReader.read(goodJobsPage(1)).recognised, foreignJobsPageReader.read(goodJobsPage(1)).recognised, foreignJobsPageReader.read(goodPage(1)).recognised];
    t.actual(JSON.stringify(got));
    expect(got).toEqual([true, false, true, false]);
  });
  tc({ id: "UT-FJ-30", req: ["FR-20"], level: "Unit", technique: "Inspection", title: "the reader looks for the seven column names of the Bureau's page", input: "the reader's list of expected columns", expected: "Job Title, Available / Total Jobs, Salary, Place of Duty, Grant Date, Permission No., OEP/Foreign Employer Details" }, (t) => {
    t.actual(FOREIGN_JOBS_COLUMNS.join(", "));
    expect([...FOREIGN_JOBS_COLUMNS]).toEqual(JOB_COLUMNS);
  });
});

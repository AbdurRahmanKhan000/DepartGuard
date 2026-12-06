/** Increment 2 through the browser: foreign jobs import, permission and money checks, the verdict with its reasons (FR-19 to FR-33, FR-75 to FR-77). */
import { expect, test } from "@playwright/test";
import { E2E } from "../support/e2eAccounts";
import { check, finding, jobCount, shot, signIn, today, upload, verdict } from "../support/e2e";
import { goodPage, specialPage } from "../support/fixtureSet";
import { goodJobsPage, specialJobsPage } from "../support/syntheticJobs";
import { ptc } from "../support/ptc";

test.describe.configure({ mode: "serial" });

const CLEAN = { agentName: "Northgate Falcon Overseas Services", licenceNumber: "9001/PWR", phone: "091-9000111", officeCity: "Peshawar", destinationCountry: "Saudi Arabia", jobTitle: "Truck Driver", promisedSalary: "1500", amountAsked: "22,200", paymentRoute: "Bank account in the company's name", permissionNumber: "7700001", district: "Peshawar" };
const resultText = async (page: import("@playwright/test").Page) => (await page.getByTestId("result").innerText()).replace(/\s+/g, " ");
const FORBIDDEN = /\b(safe|safely|guarantee\w*|fraud\w*|scam\w*|criminal\w*|cheat\w*)\b/i;
const texts: string[] = [];

ptc({ id: "AT2-01", req: ["FR-19", "FR-20", "FR-02"], level: "Release", technique: "Use-case / scenario", title: "the admin uploads foreign jobs pages and licence pages in one action", input: "admin chooses foreign-jobs-special-cases.html, foreign-jobs-page-0001.html, foreign-jobs-page-0002.html and licence-list-special-cases.html together; collection date today", expected: "each file is shown with the list it was recognised as; 6, 50 and 50 job lines read; the import records show the foreign jobs files with source, collection date, file name and admin; the number of stored job lines is shown" }, async ({ page, t }) => {
  await signIn(page, E2E.admin);
  const before = await jobCount(page);
  const r = await upload(page, [specialJobsPage(), goodJobsPage(1), goodJobsPage(2), specialPage()], today());
  await shot(page, "30-admin-upload-jobs-and-licence-pages-summary");
  const after = await jobCount(page);
  const rows = page.getByTestId("import-record");
  const firstRows = (await rows.evaluateAll((els) => els.slice(0, 4).map((e) => (e as HTMLElement).innerText.replace(/\s+/g, " "))));
  await shot(page, "31-import-records-with-foreign-jobs");
  t.actual(`${r.summaries.map((s) => `${s.file} [${s.source}] ${s.outcome}: read ${s.read}, added ${s.added}, unchanged ${s.unchanged}`).join("; ")}; job lines stored ${before} before, ${after} after; newest records: ${firstRows.join(" || ")}`);
  expect(r.summaries.map((s) => [s.source, s.outcome, s.read])).toEqual([["foreign_jobs", "accepted", 6], ["foreign_jobs", "accepted", 50], ["foreign_jobs", "accepted", 50], ["licence_list", "accepted", 8]]);
  expect(after).toBeGreaterThanOrEqual(106);
  expect(firstRows.filter((x) => x.includes("Foreign jobs") && x.includes(E2E.admin.name)).length).toBe(3);
});

ptc({ id: "AT2-02", req: ["FR-75"], level: "Release", technique: "State transition", title: "the same foreign jobs page again adds no second record; a changed line updates the one record", input: "admin uploads foreign-jobs-page-0001.html again; then the special page with permission 7700002 now 0 / 1 available", expected: "first: 0 added, 50 unchanged; second: 1 updated, 5 unchanged, 0 added; the number of stored job lines does not change" }, async ({ page, t }) => {
  await signIn(page, E2E.admin);
  const before = await jobCount(page);
  const again = await upload(page, [goodJobsPage(1)], today());
  const changed = await upload(page, [specialJobsPage((j) => (j.permission === "7700002" ? { ...j, available: 0 } : j))], today());
  await shot(page, "32-admin-upload-changed-job-line");
  const after = await jobCount(page);
  t.actual(`again: added ${again.summaries[0].added}, unchanged ${again.summaries[0].unchanged}; changed: added ${changed.summaries[0].added}, updated ${changed.summaries[0].updated}, unchanged ${changed.summaries[0].unchanged}; job lines ${before} before, ${after} after`);
  expect([again.summaries[0].added, again.summaries[0].unchanged]).toEqual([0, 50]);
  expect([changed.summaries[0].added, changed.summaries[0].updated, changed.summaries[0].unchanged]).toEqual([0, 1, 5]);
  expect(after).toBe(before);
});

ptc({ id: "AT2-03", req: ["FR-21", "FR-22", "FR-23", "FR-24", "FR-25", "FR-26", "FR-29", "FR-32", "FR-33"], level: "Release", technique: "Use-case / scenario", title: "a visitor checks an offer that agrees with the records in every detail", input: "not signed in: Northgate Falcon Overseas Services, 9001/PWR, 091-9000111, Peshawar, Saudi Arabia, Truck Driver, 1500, Rs 22,200 to a bank account in the company's name, permission 7700001, district Peshawar", expected: `"No red flags found"; no reason, and no check not made except the wording check, because no words of the offer are given (Increment 3, FR-39); the legal fees with the total Rs 22,200 and the date they were last confirmed; questions and documents; the Protector office for Peshawar with its address; the dates of both lists` }, async ({ page, t }) => {
  const r = await check(page, CLEAN);
  const v = await verdict(page);
  await shot(page, "33-result-no-red-flags-found");
  const fees = { items: await page.getByTestId("fee-item").count(), total: await page.getByTestId("fee-total").innerText(), confirmed: await page.getByTestId("fee-confirmed").getAttribute("data-date") };
  const office = (await page.getByTestId("office-for-district").innerText()).replace(/\s+/g, " ");
  const dates = await page.getByTestId("data-dates").locator("[data-source]").evaluateAll((els) => els.map((e) => e.getAttribute("data-source")));
  texts.push(await resultText(page));
  t.actual(`${v.label} (${v.points} points); reasons ${v.reasons.length}; not made ${v.notMade.length}; fees ${fees.items} items, total ${fees.total}, confirmed ${fees.confirmed}; questions ${await page.getByTestId("question").count()}, documents ${await page.getByTestId("document").count()}; office: ${office.slice(0, 150)}; dates for ${dates.join(", ")}; took ${r.ms} ms`);
  expect(v).toMatchObject({ level: "no_red_flags", label: "No red flags found", points: 0, reasons: [], notMade: ["wording.text_not_given"] }); // was [] until Increment 3 added the wording check (FR-39): no words of the offer are given here
  expect(fees).toEqual({ items: 5, total: "Rs 22,200", confirmed: "2026-12-06" });
  expect(await page.getByTestId("question").count()).toBeGreaterThan(0);
  expect(await page.getByTestId("document").count()).toBeGreaterThan(0);
  expect(office).toContain("Protector of Emigrants, Peshawar");
  expect(office).toContain("Canal Road");
  expect(dates).toEqual(["licence_list", "foreign_jobs"]);
  for (const c of ["permission.found", "permission.holder_matches", "permission.country_matches", "permission.job_matches", "permission.salary_matches", "money.within_legal_total", "money.route_ok"]) expect(r.codes).toContain(c);
});

ptc({ id: "AT2-04", req: ["FR-28", "FR-30", "FR-22", "FR-23", "FR-25", "FR-26"], level: "Release", technique: "Use-case / scenario", title: "an offer with a hard rule and four more flags: Danger, with every reason and what it rests on", input: "licence 9002/LHR (Expired on the list) with permission 7700001 (held by 9001/Peshawar), country Qatar, Rs 600,000 in cash without a receipt", expected: `"Danger"; five reasons, the Expired licence first; each reason names the list or the legal fee settings with its date; the amount over the legal fees is stated as Rs 577,800` }, async ({ page, t }) => {
  await check(page, { licenceNumber: "9002/LHR", permissionNumber: "7700001", destinationCountry: "Qatar", amountAsked: "600000", paymentRoute: "Cash without a receipt" });
  const v = await verdict(page);
  await shot(page, "34-result-danger-with-reasons");
  const bases = await page.getByTestId("reason-basis").allInnerTexts();
  const text = await resultText(page);
  texts.push(text);
  t.actual(`${v.label} (decided by ${v.decidedBy}, ${v.points} points); reasons: ${v.reasons.join(", ")}; rests on: ${[...new Set(bases)].join(" | ")}`);
  expect(v.level).toBe("danger");
  expect(v.decidedBy).toBe("hard_rule");
  expect(v.reasons).toEqual(["status.expired", "permission.other_licence", "permission.country_differs", "money.over_legal_total", "money.risky_route"]);
  expect(bases.some((b) => b.startsWith("Bureau list of licensed overseas employment promoters, collected on"))).toBe(true);
  expect(bases.some((b) => b.startsWith("Bureau list of approved foreign jobs, collected on"))).toBe(true);
  expect(bases.some((b) => b.startsWith("Legal fee settings of this system, last confirmed on 6 December 2026"))).toBe(true);
  expect(text).toContain("Rs 577,800 more than the legal fees");
});

ptc({ id: "AT2-05", req: ["FR-27", "FR-29", "FR-26"], level: "Release", technique: "Decision table", title: "weighted flags: one gives Caution, two that reach the Danger total give Danger", input: "the clean offer paid to a mobile wallet (25 points); then the clean offer with no permission number and paid to a mobile wallet (25 + 25 points)", expected: `first "Caution" with 25 points; second "Danger" decided by points (50), with the reason that money is asked before a permission number` }, async ({ page, t }) => {
  await check(page, { ...CLEAN, paymentRoute: "Mobile wallet (JazzCash, Easypaisa or similar)" });
  const a = await verdict(page);
  await shot(page, "35-result-caution");
  texts.push(await resultText(page));
  await check(page, { ...CLEAN, permissionNumber: "", paymentRoute: "Mobile wallet (JazzCash, Easypaisa or similar)" });
  const b = await verdict(page);
  texts.push(await resultText(page));
  t.actual(`${a.label} (${a.points} points; ${a.reasons.join(", ")}) || ${b.label} (decided by ${b.decidedBy}, ${b.points} points; ${b.reasons.join(", ")}; not made: ${b.notMade.join(", ")})`);
  expect(a).toMatchObject({ level: "caution", label: "Caution", points: 25, reasons: ["money.risky_route"] });
  expect(b).toMatchObject({ level: "danger", decidedBy: "points", points: 50 });
  expect(b.reasons.sort()).toEqual(["money.before_permission", "money.risky_route"]);
  expect(b.notMade).toContain("permission.not_given");
});

ptc({ id: "AT2-06", req: ["FR-76", "FR-25", "FR-32"], level: "Release", technique: "Use-case / scenario", title: "a direct offer: no agent details needed, agent and permission checks not applied", input: "kind of offer: direct from the employer; no agent name or licence number; country Qatar, job Cook, Rs 9,200 to a bank account in the company's name; then the same with Rs 22,200", expected: "the result says the agent and permission checks were not applied and shows no licence or permission finding; the legal fees shown are the direct ones (total Rs 9,200); first no red flag, then Rs 13,000 over and Caution" }, async ({ page, t }) => {
  const r = await check(page, { offerType: "direct", destinationCountry: "Qatar", jobTitle: "Cook", amountAsked: "9200", paymentRoute: "Bank account in the company's name", district: "Lahore" });
  const a = await verdict(page);
  await shot(page, "36-result-direct-offer");
  const total = await page.getByTestId("fee-total").innerText();
  const noSources = await page.getByTestId("no-sources").count();
  texts.push(await resultText(page));
  await check(page, { offerType: "direct", destinationCountry: "Qatar", jobTitle: "Cook", amountAsked: "22200", paymentRoute: "Bank account in the company's name" });
  const b = await verdict(page);
  const over = await resultText(page);
  t.actual(`findings: ${r.codes.join(", ")}; ${a.label}; legal fee total shown ${total}; "no official list used" shown: ${noSources === 1} || with Rs 22,200: ${b.label} (${b.reasons.join(", ")})`);
  expect(r.codes[0]).toBe("direct.agent_checks_not_applied");
  expect(r.codes.filter((c) => /^(number|closest|copycat|status|compare|agent|permission)\./.test(c))).toEqual([]);
  expect(a.level).toBe("no_red_flags");
  expect(total).toBe("Rs 9,200");
  expect(noSources).toBe(1);
  expect(b).toMatchObject({ level: "caution", reasons: ["money.over_legal_total"] });
  expect(over).toContain("Rs 13,000 more than the legal fees");
});

ptc({ id: "AT2-07", req: ["FR-77", "FR-29", "FR-33"], level: "Release", technique: "Use-case / scenario", title: "an offer with only a licence number: the checks that could not be made are listed", input: "licence number 9001/PWR only; district set to Not given", expected: `"No red flags found" with the statement that 7 checks were not made; the list names the name, phone and city comparisons, the permission number, the amount, the way of paying and (from Increment 3) the words of the offer; with no district, all 13 Protector offices are listed` }, async ({ page, t }) => {
  await page.goto("/");
  await page.fill("#licenceNumber", "9001/PWR");
  await page.selectOption("#district", "");
  await page.getByRole("button", { name: "Check this offer" }).click();
  const v = await verdict(page);
  await shot(page, "37-result-checks-not-made");
  const summary = await page.getByTestId("summary").innerText();
  const offices = await page.getByTestId("office-list").getByTestId("office").count();
  texts.push(await resultText(page));
  t.actual(`${v.label}; not made: ${v.notMade.join(", ")}; summary: ${summary}; offices listed ${offices}`);
  expect(v.level).toBe("no_red_flags");
  expect(v.notMade).toEqual(["compare.name.not_checked", "compare.phone.not_checked", "compare.city.not_checked", "permission.not_given", "money.amount_not_given", "money.route_not_given", "wording.text_not_given"]);
  expect(summary).toContain("7 checks were not made");
  expect(offices).toBe(13);
});

ptc({ id: "AT2-08", req: ["FR-21", "FR-23"], level: "Release", technique: "Equivalence partitioning", title: "permission number not on the list; salary, job and country that differ from the permission", input: "the clean offer with permission 7799999; then the clean offer with salary 2500, job Nurse and country UAE", expected: `first: the flag "No permission found with this number" naming the list's date; second: three flags for country, job and salary, each stating the promised value and the value on the permission` }, async ({ page, t }) => {
  await check(page, { ...CLEAN, permissionNumber: "7799999" });
  const a = await verdict(page);
  const notFound = (await finding(page, "permission.not_found").innerText()).replace(/\s+/g, " ");
  texts.push(await resultText(page));
  await check(page, { ...CLEAN, promisedSalary: "2500", jobTitle: "Nurse", destinationCountry: "UAE" });
  const b = await verdict(page);
  await shot(page, "38-result-promises-differ-from-permission");
  const salary = (await finding(page, "permission.salary_differs").innerText()).replace(/\s+/g, " ");
  texts.push(await resultText(page));
  t.actual(`${a.label} (${a.reasons.join(", ")}): ${notFound.slice(0, 200)} || ${b.label} (${b.points} points; ${b.reasons.join(", ")}): ${salary.slice(0, 220)}`);
  expect(a.reasons).toEqual(["permission.not_found"]);
  expect(notFound).toContain("collected on");
  expect(b.reasons.sort()).toEqual(["permission.country_differs", "permission.job_differs", "permission.salary_differs"]);
  expect(b).toMatchObject({ level: "danger", decidedBy: "points", points: 60 });
  expect(salary).toContain("2,500");
  expect(salary).toContain("1500");
});

ptc({ id: "AT2-09", req: ["FR-33"], level: "Release", technique: "Equivalence partitioning", title: "the Protector office follows the user's district", input: "the clean offer with district Swat; then with district Chiniot", expected: "Swat: Protector of Emigrants, Malakand, with its address in Batkhela; Chiniot: no single office, all 13 listed, with the statement that the office for Chiniot is not recorded yet" }, async ({ page, t }) => {
  await check(page, { ...CLEAN, district: "Swat" });
  const swat = (await page.getByTestId("office-for-district").innerText()).replace(/\s+/g, " ");
  await check(page, { ...CLEAN, district: "Chiniot" });
  const list = page.getByTestId("office-list");
  const chiniot = (await list.innerText()).replace(/\s+/g, " ");
  await shot(page, "39-result-office-list-for-unmapped-district");
  t.actual(`Swat: ${swat.slice(0, 170)} || Chiniot: ${chiniot.slice(0, 130)} ... ${await list.getByTestId("office").count()} offices`);
  expect(swat).toContain("Protector of Emigrants, Malakand");
  expect(swat).toContain("Batkhela");
  expect(chiniot).toContain("The office for Chiniot is not recorded in this system yet");
  expect(await list.getByTestId("office").count()).toBe(13);
});

ptc({ id: "AT2-10", req: ["FR-31", "NFR-20"], level: "Release", technique: "Inspection", title: "no result shown in this increment uses the words safe or guaranteed, or calls anyone a criminal", input: "the full text of the results shown by the cases above, and the text of the offer form page", expected: "the three labels seen are No red flags found, Caution and Danger; 0 texts with safe, guarantee, fraud, scam, criminal or cheat" }, async ({ page, t }) => {
  await page.goto("/");
  texts.push((await page.locator("main").innerText()).replace(/\s+/g, " "));
  const bad = texts.map((x) => FORBIDDEN.exec(x)?.[0]).filter(Boolean);
  const labels = ["No red flags found", "Caution", "Danger"].filter((l) => texts.some((x) => x.includes(l)));
  t.actual(`${texts.length} texts read (${texts.reduce((n, x) => n + x.split(" ").length, 0)} words); labels seen: ${labels.join(", ")}; texts with a forbidden word: ${bad.length}${bad.length ? ` (${bad.join(", ")})` : ""}`);
  expect(texts.length).toBeGreaterThanOrEqual(9);
  expect(bad).toEqual([]);
  expect(labels).toHaveLength(3);
});

ptc({ id: "NS2-01", req: ["NFR-01"], level: "NFR", technique: "Performance measurement", title: "20 full checks through the browser, with permission, money and verdict", input: "the clean offer and the five-flag offer, 10 times each, from pressing the button to the result on screen", expected: "at least 19 of the 20 within 3 seconds" }, async ({ page, t }) => {
  const times: number[] = [];
  for (let i = 0; i < 20; i++) {
    const r = await check(page, i % 2 === 0 ? CLEAN : { licenceNumber: "9002/LHR", permissionNumber: "7700001", destinationCountry: "Qatar", amountAsked: "600000", paymentRoute: "Cash without a receipt" });
    times.push(r.ms);
  }
  const sorted = [...times].sort((a, b) => a - b);
  t.actual(`${times.filter((x) => x <= 3000).length} of 20 within 3 seconds; fastest ${sorted[0]} ms, middle ${sorted[10]} ms, slowest ${sorted[19]} ms`);
  expect(times.filter((x) => x <= 3000).length).toBeGreaterThanOrEqual(19);
});

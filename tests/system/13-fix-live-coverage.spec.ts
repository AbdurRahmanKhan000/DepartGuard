/**
 * Fix round after the live test of 6 December 2026, in a real browser:
 *   problem 2  — an incomplete stored list: the admin sees how much of each list is stored; a licensed agent
 *                who is not in the stored pages gets "could not be confirmed", never Danger from that alone;
 *   problem 5c — a file whose kind cannot be known is shown as "Not recognised";
 *   problem 5d — one reason, not two, for a licence number that is not found.
 *
 * WRITTEN BY BUILDER A1 AND NOT RUN BY A1 (Playwright belonged to another builder during the fix round).
 *
 * These cases need a server whose database keeps the setting coverage.complete_percent as shipped (100).
 * The system tests of Increments 1 to 3 run on a server where tests/support/e2eSetup.ts sets it to 0
 * ("treat the lists as complete"). This file therefore uses the second test server (port 3211, used until now
 * only by three cases of file 09 that import nothing), which must be started with E2E_LISTS=as_stated
 * (one word in playwright.config.ts; see handover-A1.md). Where it is not, every case here is skipped with that reason.
 * Every agent on the pages built here is invented.
 */
import { expect, test, type Page } from "@playwright/test";
import { E2E } from "../support/e2eAccounts";
import { check, finding, shot, signIn, upload, verdict, type OfferInput } from "../support/e2e";
import { renderJobRow, renderJobsPage, type SyntheticJob } from "../support/syntheticJobs";
import { bytes, renderPage, renderRow, type SyntheticLicence } from "../support/syntheticPages";
import { ptc } from "../support/ptc";

const SERVER = `http://localhost:${process.env.E2E_NO_KEY_PORT ?? 3211}`;
test.use({ baseURL: SERVER });
test.describe.configure({ mode: "serial" });

const FORBIDDEN = /\b(safe|safely|guarantee\w*|fraud\w*|scam\w*|criminal\w*|cheat\w*|fake\w*|illegal\w*|guilty)\b/i;
const lic = (number: number, zone: string, title: string, status = "Valid", expiry = "31/12/2028"): SyntheticLicence =>
  ({ number, zone, proprietor: "Arlen Dovik", title, status, expiry, address: `Office ${number % 90}, Sample Street 1, Peshawar, Khyber Pakhtunkhwa`, city: "Peshawar", phones: ["091-9000111"], branches: [] });
const L1 = lic(9101, "PWR", "Zarfin Gulf Overseas Services");
const L2 = lic(9102, "LHR", "Meloria Star Manpower Bureau");
const L3 = lic(9103, "LHR", "Brindle Coast Services", "Surrendered", "31/12/2020");
const L4 = lic(9104, "RWP", "Tavrik Bridge Recruiting Agency");
const L5 = lic(9105, "KAR", "Quendale Pearl International");
const jobLine = (permission: string, l: SyntheticLicence, city: string): SyntheticJob =>
  ({ permission, jobNumber: null, title: "TRUCK DRIVER", available: 5, total: 10, salary: "1500 Rial (SAR)", place: "Riyadh, Saudi Arabia", grant: "01/11/2026", holder: `${l.number}/${city} , ${l.title}` });
const licPage = (name: string, ls: SyntheticLicence[], total: number) => ({ name, bytes: bytes(renderPage(ls.map(renderRow), { total })) });
const jobsPage = (name: string, js: SyntheticJob[], total: number) => ({ name, bytes: bytes(renderJobsPage(js.map(renderJobRow), { total })) });
const GENUINE: OfferInput = { agentName: "Quendale Pearl International", licenceNumber: "9105/Karachi", permissionNumber: "8800005", destinationCountry: "Saudi Arabia", jobTitle: "Truck Driver", amountAsked: "22200", paymentRoute: "Bank account in the company's name", district: "Peshawar" };
const coverage = async (page: Page, source: string) => {
  await page.goto("/admin/imports");
  const li = page.locator(`[data-testid="list-coverage"][data-source="${source}"]`);
  return { text: (await li.innerText()).trim(), stored: Number(await li.getAttribute("data-stored")), total: await li.getAttribute("data-total"), complete: await li.getAttribute("data-complete") };
};

let asStated = true;
test.beforeEach(() => { test.skip(!asStated, "The server on port 3211 was not started with E2E_LISTS=as_stated, so its lists are treated as complete. See handover-A1.md."); });

ptc({ id: "ST-FL2-01", req: ["FR-06", "FR-01", "FR-20"], level: "System", technique: "Use-case / scenario", title: "the admin uploads one page of each list and sees how much of each list is stored", input: "admin uploads a licence page of 4 rows that says \"of the total 5 licences\" and a jobs page of 2 rows that says \"of the total 3 records\"", expected: "upload summary: both imported, each with the total its page states; Import records page: \"Licence list: 4 of 5 stored (80%). Not complete ...\" and \"Foreign jobs list: 2 of 3 stored (66%). Not complete ...\"" }, async ({ page, t }) => {
  await signIn(page, E2E.admin);
  const before = await coverage(page, "licence_list");
  const r = await upload(page, [licPage("fl2-licences-1.html", [L1, L2, L3, L4], 5), jobsPage("fl2-jobs-1.html", [jobLine("8800001", L1, "Peshawar"), jobLine("8800005", L5, "Karachi")], 3)]);
  const totals = await page.getByTestId("file-stated-total").evaluateAll((els) => els.map((e) => e.getAttribute("data-total")));
  const a = await coverage(page, "licence_list"); const b = await coverage(page, "foreign_jobs");
  await shot(page, "fl2-01-coverage-on-import-records");
  t.actual(`before: ${before.text} | summary: ${r.summaries.map((s) => `${s.file} [${s.source}] ${s.outcome}`).join("; ")}; stated totals ${totals.join(", ")} | ${a.text} | ${b.text}`);
  expect(r.summaries.map((s) => [s.source, s.outcome])).toEqual([["licence_list", "accepted"], ["foreign_jobs", "accepted"]]);
  expect(totals).toEqual(["5", "3"]);
  if (a.complete === "yes") { asStated = false; test.skip(true, "The server on port 3211 treats the lists as complete (E2E_LISTS=as_stated is not set)."); }
  expect([a.stored, a.total, a.complete]).toEqual([4, "5", "no"]);
  expect(a.text).toMatch(/^Licence list: 4 of 5 stored \(80%\)\. Not complete/);
  expect(b.text).toMatch(/^Foreign jobs list: 2 of 3 stored \(66%\)\. Not complete/);
});

ptc({ id: "ST-FL2-02", req: ["FR-28", "FR-29", "FR-30"], level: "System", technique: "Use-case / scenario", title: "a licensed agent who is not in the stored page: Caution with the notice at the top, not Danger", input: `${JSON.stringify(GENUINE)}; 4 of 5 licences stored (this agent's is the missing one); the stored jobs list names this agent for this permission`, expected: "Caution, not decided by a hard rule; the notice \"The stored licence list is not complete\" inside the verdict box says \"4 of the 5 licences\"; the reason \"This agent's licence could not be confirmed\" (30) says the same; no green on or around the verdict; no word that accuses" }, async ({ page, t }) => {
  const r = await check(page, GENUINE);
  const v = await verdict(page);
  const notice = page.getByTestId("verdict").getByTestId("coverage-notice");
  await expect(notice).toBeVisible();
  await shot(page, "fl2-02-licence-could-not-be-confirmed");
  const noticeText = (await notice.innerText()).replace(/\s+/g, " ");
  const all = (await page.getByTestId("result").innerText()).replace(/"[^"]*"/g, "");
  const classes = await page.getByTestId("verdict").evaluate((e) => [e.className, ...Array.from(e.querySelectorAll("*")).map((x) => (x as HTMLElement).className)].join(" "));
  t.actual(`${v.label}, ${v.points} points, by ${v.decidedBy}; reasons ${v.reasons.join(", ")}; findings ${r.codes.join(", ")}; notice: ${noticeText}`);
  expect(v.level).toBe("caution");
  expect(v.decidedBy).toBe("points");
  expect(v.reasons.filter((c) => /^(agent|number|closest)\./.test(c))).toEqual(["agent.licence_not_confirmed"]);
  await expect(page.getByTestId("coverage-notice-title")).toHaveText("The stored licence list is not complete");
  expect(noticeText).toContain("4 of the 5 licences");
  await expect(finding(page, "agent.licence_not_confirmed")).toContainText("4 of the 5 licences");
  await expect(page.getByTestId("coverage")).toHaveCount(2);
  expect(classes).not.toMatch(/green|emerald/);
  expect(all).not.toMatch(FORBIDDEN);
});

ptc({ id: "ST-FL2-03", req: ["FR-15", "FR-28"], level: "System", technique: "Decision table", title: "a Surrendered licence is still Danger while the list is not complete; a number on no page is Caution with one reason", input: "licence \"9103/LHR\" (stored, Surrendered); then licence \"0006 / GRT\" only (on no page)", expected: "first: Danger by the hard rule, no notice about the list; second: Caution, exactly one reason about the licence (\"could not be confirmed\"), naming \"0006 / GRT\"" }, async ({ page, t }) => {
  await check(page, { licenceNumber: "9103/LHR" });
  const a = await verdict(page);
  const noticeA = await page.getByTestId("coverage-notice").count();
  await check(page, { licenceNumber: "0006 / GRT" });
  const b = await verdict(page);
  await expect(finding(page, "agent.licence_not_confirmed")).toContainText(`"0006 / GRT"`);
  t.actual(`Surrendered: ${a.label} by ${a.decidedBy}, reasons ${a.reasons.join(", ")}, notices ${noticeA} | not on any page: ${b.label}, ${b.points} points, reasons ${b.reasons.join(", ")}`);
  expect([a.level, a.decidedBy, noticeA]).toEqual(["danger", "hard_rule", 0]);
  expect(a.reasons).toContain("status.surrendered");
  expect([b.level, b.reasons]).toEqual(["caution", ["agent.licence_not_confirmed"]]);
});

ptc({ id: "ST-FL2-04", req: ["FR-21", "FR-29"], level: "System", technique: "Equivalence partitioning", title: "a permission number that is not in the stored job lines, while that list is not complete", input: "licence \"9101/PWR\" (stored, Valid), permission 8809999 (not stored); jobs list 2 of 3", expected: "Caution; the reason \"This permission number could not be confirmed\" says \"2 of the 3 job lines\"" }, async ({ page, t }) => {
  await check(page, { licenceNumber: "9101/PWR", permissionNumber: "8809999" });
  const v = await verdict(page);
  const text = (await finding(page, "permission.not_confirmed").innerText()).replace(/\s+/g, " ");
  t.actual(`${v.label}, ${v.points} points; reasons ${v.reasons.join(", ")}; ${text.slice(0, 300)}`);
  expect(v.level).toBe("caution");
  expect(v.reasons).toContain("permission.not_confirmed");
  expect(text).toContain("This permission number could not be confirmed");
  expect(text).toContain("2 of the 3 job lines");
});

ptc({ id: "ST-FL5c-01", req: ["FR-02", "FR-06"], level: "System", technique: "Equivalence partitioning", title: "a file that is no Bureau page is shown as \"Not recognised\", in the summary and in the import records", input: "admin uploads notes.txt (plain text)", expected: "rejected with its reason; the list shown is \"Not recognised\" in the upload summary and on the newest import record; the coverage of the two lists is unchanged" }, async ({ page, t }) => {
  await signIn(page, E2E.admin);
  const before = await coverage(page, "licence_list");
  const r = await upload(page, [{ name: "notes.txt", bytes: bytes("Licence list saved on Monday.\nCall the office about page 12.\n") }]);
  const shown = (await page.getByTestId("file-source").first().innerText()).trim();
  const after = await coverage(page, "licence_list");
  const record = page.getByTestId("import-record").first();
  const recordSource = (await record.getByTestId("record-source").innerText()).trim();
  await shot(page, "fl5c-01-not-recognised");
  t.actual(`summary: ${r.summaries[0].file} [${r.summaries[0].source}] ${r.summaries[0].outcome}, shown as "${shown}", ${r.summaries[0].text}; newest record shown as "${recordSource}"; coverage ${before.text} -> ${after.text}`);
  expect([r.summaries[0].source, r.summaries[0].outcome, shown, recordSource]).toEqual(["not_recognised", "rejected", "Not recognised", "Not recognised"]);
  expect(after.text).toBe(before.text);
});

ptc({ id: "ST-FL2-05", req: ["FR-28", "FR-07"], level: "System", technique: "State transition", title: "uploading the rest of the list makes it complete and brings the hard rule back", input: "admin uploads the page with the 5th licence (\"of the total 5 licences\"); then licence \"0006 / GRT\" only is checked; then the offer of case ST-FL2-02 again", expected: "\"Licence list: 5 of 5 stored (100%). Complete.\"; \"0006 / GRT\": Danger by the hard rule with the one reason \"No licence was found for this agent\" and no notice; the licensed agent: no reason about the licence" }, async ({ page, t }) => {
  await signIn(page, E2E.admin);
  await upload(page, [licPage("fl2-licences-2.html", [L5], 5)]);
  const c = await coverage(page, "licence_list");
  await check(page, { licenceNumber: "0006 / GRT" });
  const a = await verdict(page);
  const notices = await page.getByTestId("coverage-notice").count();
  await shot(page, "fl2-05-complete-list-hard-rule");
  await check(page, GENUINE);
  const b = await verdict(page);
  t.actual(`${c.text} | "0006 / GRT": ${a.label} by ${a.decidedBy}, reasons ${a.reasons.join(", ")}, notices ${notices} | licensed agent: ${b.label}, reasons ${b.reasons.join(", ") || "none"}`);
  expect(c.text).toBe("Licence list: 5 of 5 stored (100%). Complete.");
  expect([a.level, a.decidedBy, a.reasons, notices]).toEqual(["danger", "hard_rule", ["agent.no_licence"], 0]);
  expect(b.reasons.filter((x) => /^(agent|number|closest)\./.test(x))).toEqual([]);
});

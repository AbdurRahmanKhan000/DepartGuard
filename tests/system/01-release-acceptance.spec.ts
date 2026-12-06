/**
 * Release testing: the acceptance tests AT-01 to AT-20 of the requirements specification
 * (Table 7.1), run through the real screens in a real browser against a new database.
 * The tests run in this order because each leaves data that later ones use.
 */
import { expect, test } from "@playwright/test";
import { E2E } from "../support/e2eAccounts";
import { bureauDate, check, dayOffset, finding, licenceCount, seen, shot, signIn, signOut, signUp, today, upload } from "../support/e2e";
import { damagedRowPage, firstValidOnPage1, goodPage, invalidFiles, specialPage, statusChangedPage } from "../support/fixtureSet";
import { licencesOnPage } from "../support/syntheticPages";
import { ptc } from "../support/ptc";

test.describe.configure({ mode: "serial" });

const special = () => specialPage(bureauDate(dayOffset(-1))); // licence 9007 is marked Valid with yesterday as its expiry date

ptc({ id: "ST-00", req: ["FR-17"], level: "System", technique: "Use-case / scenario", title: "a check before any official data is loaded", input: "new system with no import; visitor checks licence 9001/PWR", expected: "the check does not run; the screen says no official data has been loaded; the stored-copy statement is still shown" }, async ({ page, t }) => {
  const r = await check(page, { licenceNumber: "9001/PWR" });
  const text = await page.getByTestId("not-run").innerText();
  t.actual(`${text} Findings shown: ${r.codes.length}`);
  expect(text).toMatch(/no official data has been loaded/);
  expect(r.codes).toHaveLength(0);
  await shot(page, "01-check-before-any-data");
});

ptc({ id: "AT-17", req: ["FR-17", "NFR-11"], level: "Release", technique: "Boundary value analysis", title: "data date shown; warnings at 31 and 15 days", input: "admin uploads the special cases page with a collection date 31 days ago and runs a check; then page 1 dated 15 days ago and a check; then both pages dated today and a check", expected: "each result shows the newest collection date against the licence list; 31 days: stronger warning; 15 days: warning; today: no warning" }, async ({ page, t }) => {
  await signIn(page, E2E.admin);
  const out: string[] = [];
  const d31 = dayOffset(-31), d15 = dayOffset(-15);
  await upload(page, [special()], d31);
  await check(page, { licenceNumber: "9001/PWR" });
  await expect(page.getByTestId("collection-date")).toHaveAttribute("data-date", d31);
  await expect(page.getByTestId("strong-warning")).toContainText("31 days ago");
  out.push(`31 days: date ${await page.getByTestId("collection-date").getAttribute("data-date")}, "${(await page.getByTestId("strong-warning").innerText()).slice(0, 60)}…"`);
  await shot(page, "02-result-data-31-days-old-strong-warning");

  await upload(page, [goodPage(1)], d15);
  await check(page, { licenceNumber: "9001/PWR" });
  await expect(page.getByTestId("collection-date")).toHaveAttribute("data-date", d15);
  await expect(page.getByTestId("warning")).toContainText("15 days ago");
  await expect(page.getByTestId("strong-warning")).toHaveCount(0);
  out.push(`15 days: date ${d15}, "${(await page.getByTestId("warning").innerText()).slice(0, 50)}…"`);

  await upload(page, [special(), goodPage(1)]);
  await check(page, { licenceNumber: "9001/PWR" });
  await expect(page.getByTestId("collection-date")).toHaveAttribute("data-date", today());
  await expect(page.getByTestId("warning")).toHaveCount(0);
  await expect(page.getByTestId("strong-warning")).toHaveCount(0);
  await expect(page.getByTestId("data-dates")).toContainText("Bureau list of licensed overseas employment promoters");
  out.push(`today: date ${today()}, no warning`);
  t.actual(out.join(" | "));
});

ptc({ id: "AT-01", req: ["FR-01"], level: "Release", technique: "Requirements-based", title: "fields of imported licences equal the page", input: "after the import above: three licences opened through a check: 9001/PWR (two branch offices), 9002/LHR, and 9008/KAR (empty fields)", expected: "title, proprietor, status, expiry date, phone numbers and the head office and branch cities shown equal the page; empty fields shown as not given. (Address lines and the stored branch records are compared field by field in CT-IM-01 and UT-IM-02, because Increment 1 has no screen that shows a whole licence record.)" }, async ({ page, t }) => {
  await signIn(page, E2E.admin);
  const out: string[] = [];
  await check(page, { licenceNumber: "9001/PWR", phone: "0300-0000000", officeCity: "Nowhere" });
  await expect(finding(page, "number.found")).toContainText("Northgate Falcon Overseas Services");
  await expect(finding(page, "status.valid")).toContainText("31 December 2028");
  await expect(finding(page, "compare.phone.mismatch")).toContainText("091-9000111, 03990000222, 937900222");
  await expect(finding(page, "compare.city.mismatch")).toContainText("Peshawar, Mardan, Islamabad");
  await expect(finding(page, "compare.name.not_checked")).toContainText("Northgate Falcon Overseas Services / Arlen Dovik");
  out.push("9001/PWR: title, proprietor, Valid, 31 December 2028, three phones, cities Peshawar, Mardan, Islamabad");
  await check(page, { licenceNumber: "9002/LHR" });
  await expect(finding(page, "status.expired")).toContainText("30 June 2024");
  await expect(finding(page, "compare.name.not_checked")).toContainText("Eastfield Beacon Manpower Bureau / Bevin Halberd");
  await expect(finding(page, "compare.phone.not_checked")).toContainText("042-9000333");
  await expect(finding(page, "compare.city.not_checked")).toContainText("Lahore");
  out.push("9002/LHR: title, proprietor, Expired, 30 June 2024, 042-9000333, Lahore");
  await check(page, { licenceNumber: "9008/KAR" });
  await expect(finding(page, "status.cancelled")).toContainText("Expiry date: not given");
  await expect(finding(page, "compare.phone.not_checked")).toContainText("no phone on the official record");
  await expect(finding(page, "compare.city.not_checked")).toContainText("no city on the official record");
  out.push("9008/KAR: Cancelled, expiry not given, no phone, no city");
  t.actual(out.join(" | "));
});

ptc({ id: "AT-02", req: ["FR-02"], level: "Release", technique: "Use-case / scenario", title: "five files in one action; refused for a worker", input: "admin chooses licence-list-page-001.html to -005.html and uploads them in one action; then a worker account opens the upload page and posts a file to the upload address", expected: "five summary lines, one for each file, all imported; the worker sees the admins-only message and the post is refused (403); nothing stored" }, async ({ page, t }) => {
  await signIn(page, E2E.admin);
  const r = await upload(page, [1, 2, 3, 4, 5].map(goodPage));
  expect(r.summaries.map((s) => s.file)).toEqual([1, 2, 3, 4, 5].map((n) => `licence-list-page-00${n}.html`));
  expect(r.summaries.every((s) => s.outcome === "accepted")).toBe(true);
  expect(r.summaries.map((s) => s.added)).toEqual([0, 50, 50, 50, 50]);
  await shot(page, "03-admin-upload-five-files-summary");
  const before = await licenceCount(page);
  await signOut(page);
  await signUp(page, E2E.worker);
  await expect(page.getByTestId("role-label")).toHaveText("Worker / family");
  await page.goto("/admin/import");
  await expect(page.getByTestId("refused")).toContainText("admins only");
  await expect(page.locator("#files")).toHaveCount(0);
  await shot(page, "04-worker-refused-on-admin-page");
  const f = goodPage(60);
  const post = await page.request.post("/api/admin/import", { multipart: { collectionDate: today(), files: { name: f.name, mimeType: "text/html", buffer: Buffer.from(f.bytes) } } });
  await signOut(page);
  await signIn(page, E2E.admin);
  const after = await licenceCount(page);
  t.actual(`${r.summaries.length} summary lines: ${r.summaries.map((s) => `${s.file} added ${s.added}`).join("; ")}. Worker: admins-only message shown; post answered ${post.status()} "${(await post.json()).message}"; licences stored ${before} before, ${after} after`);
  expect(post.status()).toBe(403);
  expect(after).toBe(before);
});

ptc({ id: "AT-03", req: ["FR-03"], level: "Release", technique: "Equivalence partitioning", title: "50 rows read; a damaged row is rejected with its reason", input: "admin uploads licence-list-page-006.html (50 rows), then licence-list-page-001-one-damaged-row.html", expected: "first: 50 rows read; second: 49 read, 1 rejected, with the reason shown" }, async ({ page, t }) => {
  await signIn(page, E2E.admin);
  const a = await upload(page, [goodPage(6)]);
  const b = await upload(page, [damagedRowPage()]);
  t.actual(`page 6: read ${a.summaries[0].read}, rejected ${a.summaries[0].rejected}. Damaged page: read ${b.summaries[0].read}, rejected ${b.summaries[0].rejected}; shown: "${b.summaries[0].text.replace(/\s+/g, " ")}"`);
  expect([a.summaries[0].read, a.summaries[0].rejected]).toEqual([50, 0]);
  expect([b.summaries[0].read, b.summaries[0].rejected]).toEqual([49, 1]);
  expect(b.summaries[0].text).toContain("Row 7: The row has no licence number.");
  await shot(page, "05-upload-page-with-damaged-row");
});

ptc({ id: "AT-04", req: ["FR-04"], level: "Release", technique: "State transition", title: "the same page twice adds nothing", input: "admin uploads licence-list-page-007.html, then the same file again", expected: "after the second upload the number of stored licences is unchanged and 0 rows are counted as added" }, async ({ page, t }) => {
  await signIn(page, E2E.admin);
  const first = await upload(page, [goodPage(7)]);
  const before = await licenceCount(page);
  const second = await upload(page, [goodPage(7)]);
  const after = await licenceCount(page);
  t.actual(`first upload added ${first.summaries[0].added}; second added ${second.summaries[0].added}, unchanged ${second.summaries[0].unchanged}; licences stored ${before} before, ${after} after`);
  expect(first.summaries[0].added).toBe(50);
  expect(second.summaries[0].added).toBe(0);
  expect(second.summaries[0].unchanged).toBe(50);
  expect(after).toBe(before);
});

ptc({ id: "AT-05", req: ["FR-05"], level: "Release", technique: "State transition", title: "a status change updates the record", input: "admin uploads licence-list-page-001-status-changed.html (one licence changed from Valid to Suspended)", expected: "1 row counted as updated; a check of that licence shows Suspended. (That the history keeps Valid with the date is checked in CT-IM-04, because Increment 1 has no screen that shows the history.)" }, async ({ page, t }) => {
  await signIn(page, E2E.admin);
  const target = firstValidOnPage1();
  const before = await check(page, { licenceNumber: `${target.number}/${target.zone}` });
  const r = await upload(page, [statusChangedPage()]);
  const after = await check(page, { licenceNumber: `${target.number}/${target.zone}` });
  t.actual(`licence ${target.number}/${target.zone}: before ${before.codes.find((c) => c.startsWith("status."))}; upload: updated ${r.summaries[0].updated}, unchanged ${r.summaries[0].unchanged}; after ${after.codes.find((c) => c.startsWith("status."))}`);
  expect(before.codes).toContain("status.valid");
  expect([r.summaries[0].updated, r.summaries[0].unchanged, r.summaries[0].added]).toEqual([1, 49, 0]);
  expect(after.codes).toContain("status.suspended");
});

ptc({ id: "AT-06", req: ["FR-06"], level: "Release", technique: "Requirements-based", title: "import records", input: "admin uploads licence-list-page-008.html and -009.html with a collection date three days before today, then opens the import records", expected: "one record for each file: official source Licence list, today as import date, the date given as collection date, the file name, the admin's sign-in name, and 50 added, 0 updated, 0 rejected" }, async ({ page, t }) => {
  await signIn(page, E2E.admin);
  const d = dayOffset(-3);
  await upload(page, [goodPage(8), goodPage(9)], d);
  await page.goto("/admin/imports");
  const rows = page.getByTestId("import-record");
  const got: string[] = [];
  for (const [i, name] of [[1, "licence-list-page-008.html"], [0, "licence-list-page-009.html"]] as const) {
    const row = rows.nth(i);
    const cells = (await row.locator("td").allInnerTexts()).map((c) => c.trim());
    got.push(cells.join(" / "));
    expect(await row.locator("td").nth(0).getAttribute("data-imported")).toContain(today());
    expect(cells[1]).toBe("Licence list");
    expect(await row.locator("td").nth(2).getAttribute("data-collection")).toBe(d);
    expect(cells[3]).toBe(name);
    expect(cells[4]).toBe(E2E.admin.name);
    expect(cells.slice(5)).toEqual(["Imported", "50", "0", "0"]);
  }
  t.actual(got.join(" | "));
  await shot(page, "06-import-records");
});

ptc({ id: "AT-07", req: ["FR-07"], level: "Release", technique: "Equivalence partitioning", title: "wrong files are rejected and the good page still goes in", input: "admin uploads offer-photo.png, notes.txt, news-site.html (a page from another website) and licence-list-page-010.html together", expected: "the three are rejected, each with a reason; the good page is imported; exactly 50 licences more are stored" }, async ({ page, t }) => {
  await signIn(page, E2E.admin);
  const bad = invalidFiles();
  const pick = (name: string) => bad.find((b) => b.file.name === name)!.file;
  const before = await licenceCount(page);
  const r = await upload(page, [pick("offer-photo.png"), pick("notes.txt"), pick("news-site.html"), goodPage(10)]);
  await shot(page, "07-upload-with-rejected-files");
  const after = await licenceCount(page);
  t.actual(`${r.summaries.map((s) => `${s.file}: ${s.text.replace(/\s+/g, " ")}`).join(" | ")} | licences stored ${before} before, ${after} after`);
  expect(r.summaries.map((s) => s.outcome)).toEqual(["rejected", "rejected", "rejected", "accepted"]);
  expect(r.summaries[0].text).toContain("Wrong kind of file");
  expect(r.summaries[1].text).toContain("Wrong kind of file");
  expect(r.summaries[2].text).toContain("No licence table found");
  expect(r.summaries[3].added).toBe(50);
  expect(after - before).toBe(50);
});

ptc({ id: "AT-08", req: ["FR-08"], level: "Release", technique: "Equivalence partitioning", title: "create an account", input: "new email address + password + district; the same email again; a new email with no district; then the first two steps with a phone number (0399 7654321)", expected: "created; refused with the reason; refused with the reason; created; refused with the reason" }, async ({ page, t }) => {
  const out: string[] = [];
  await signUp(page, { name: "first.user@departguard.test", password: "a-good-password" });
  await expect(page.getByTestId("signed-in-as")).toContainText("first.user@departguard.test");
  await shot(page, "08-account-created");
  out.push("email: created and signed in");
  await signOut(page);
  await signUp(page, { name: "first.user@departguard.test", password: "a-good-password" });
  await expect(page.locator("#name-error")).toHaveText("An account with this email address already exists.");
  out.push(`same email: "${await page.locator("#name-error").innerText()}"`);
  await signUp(page, { name: "second.user@departguard.test", password: "a-good-password" }, "");
  await expect(page.locator("#district-error")).toHaveText("Choose your district from the list.");
  out.push(`no district: "${await page.locator("#district-error").innerText()}"`);
  await shot(page, "09-account-refused-no-district");
  await signUp(page, { name: "0399 7654321", password: "a-good-password" });
  await expect(page.getByTestId("signed-in-as")).toContainText("03997654321");
  out.push("phone: created and signed in");
  await signOut(page);
  await signUp(page, { name: "+92 399 7654321", password: "a-good-password" });
  await expect(page.locator("#name-error")).toHaveText("An account with this phone number already exists.");
  out.push(`same phone: "${await page.locator("#name-error").innerText()}"`);
  t.actual(out.join(" | "));
});

ptc({ id: "AT-09", req: ["FR-09"], level: "Release", technique: "State transition", title: "sign in, sign out, wrong password", input: "the admin account: right details; sign out, then open the import records; then a wrong password; then a sign-in name with no account", expected: "signed in; after sign-out the page is not reachable (sent to the sign-in page); the wrong password and the unknown name both get the same one general message" }, async ({ page, t }) => {
  await signIn(page, E2E.admin);
  await page.goto("/admin/imports");
  await expect(page.getByRole("heading", { name: "Import records" })).toBeVisible();
  await signOut(page);
  await page.goto("/admin/imports");
  await expect(page).toHaveURL(/\/sign-in\?need=1/);
  const api = await page.request.post("/api/admin/import", { multipart: { collectionDate: today() } });
  const messages: string[] = [];
  for (const [name, password] of [[E2E.admin.name, "wrong-password-1"], ["nobody@departguard.test", E2E.admin.password]]) {
    await page.goto("/sign-in");
    await page.fill("#signInName", name);
    await page.fill("#password", password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByTestId("sign-in-error")).toBeVisible();
    messages.push(await page.getByTestId("sign-in-error").innerText());
  }
  await shot(page, "10-sign-in-refused-general-message");
  t.actual(`signed in; after sign-out /admin/imports led to ${new URL(page.url()).pathname === "/sign-in" ? "the sign-in page" : page.url()} and the upload address answered ${api.status()}; messages: "${messages[0]}" / "${messages[1]}"`);
  expect(api.status()).toBe(401);
  expect(messages[0]).toBe("The sign-in details are not right. Check them and try again.");
  expect(messages[1]).toBe(messages[0]);
});

ptc({ id: "AT-19", req: ["FR-73"], level: "Release", technique: "State transition", title: "roles: worker by default, given and taken away by an admin only, last admin kept", input: "a new account; admin gives it the moderator role, then takes it away; a worker opens the roles page; the only admin tries to take the admin role from the admin account", expected: "new account is Worker / family; Moderator; Worker / family again; the worker is refused; the last admin is refused" }, async ({ page, t }) => {
  const out: string[] = [];
  await signUp(page, E2E.moderator);
  await expect(page.getByTestId("role-label")).toHaveText("Worker / family");
  out.push("new account: Worker / family");
  await page.goto("/admin/accounts");
  await expect(page.getByTestId("refused")).toContainText("admins only");
  out.push("worker on the roles page: refused");
  await signOut(page);
  await signIn(page, E2E.admin);
  await page.goto("/admin/accounts");
  await page.fill("#signInName", E2E.moderator.name);
  await page.getByRole("button", { name: "Find account" }).click();
  await expect(page.getByTestId("account-role")).toHaveText("Worker / family");
  await page.selectOption("#role", "moderator");
  await page.getByRole("button", { name: "Give role" }).click();
  await expect(page.getByTestId("account-role")).toHaveText("Moderator");
  await shot(page, "11-admin-gives-moderator-role");
  out.push("given: Moderator");
  await page.getByRole("button", { name: "Take away the moderator role" }).click();
  await expect(page.getByTestId("account-role")).toHaveText("Worker / family");
  out.push("taken away: Worker / family");
  await page.fill("#signInName", E2E.admin.name);
  await page.getByRole("button", { name: "Find account" }).click();
  await expect(page.getByTestId("account-role")).toHaveText("Admin");
  await page.getByRole("button", { name: "Take away the admin role" }).click();
  await expect(page.getByTestId("role-message")).toContainText("This is the last admin account");
  await expect(page.getByTestId("account-role")).toHaveText("Admin");
  await shot(page, "12-last-admin-kept");
  out.push(`last admin: "${await page.getByTestId("role-message").innerText()}"`);
  // Leave a moderator and an analyst account for AT-10.
  await page.fill("#signInName", E2E.moderator.name);
  await page.getByRole("button", { name: "Find account" }).click();
  await page.selectOption("#role", "moderator");
  await page.getByRole("button", { name: "Give role" }).click();
  await expect(page.getByTestId("account-role")).toHaveText("Moderator");
  await signOut(page);
  await signUp(page, E2E.analyst);
  await signOut(page);
  await signIn(page, E2E.admin);
  await page.goto("/admin/accounts");
  await page.fill("#signInName", E2E.analyst.name);
  await page.getByRole("button", { name: "Find account" }).click();
  await page.selectOption("#role", "analyst");
  await page.getByRole("button", { name: "Give role" }).click();
  await expect(page.getByTestId("account-role")).toHaveText("Analyst");
  t.actual(out.join(" | "));
});

ptc({ id: "AT-10", req: ["FR-10", "NFR-12"], level: "Release", technique: "Decision table", title: "every role against every Increment 1 function (Table 4.2)", input: "visitor, worker/family, returnee/mentor, moderator, analyst and admin each try: check an offer; open the upload page and post a file to the upload address; open the import records; open the roles page; sign out (signed-in roles); open the create-account page (visitor)", expected: "check: allowed for all six. Upload, import records and roles: allowed for admin only; visitor sent to sign-in (post answered 401); the other four see the admins-only message (post answered 403). Violations = 0; nothing stored by a refused post" }, async ({ page, t }) => {
  const actors: [string, { name: string; password: string } | null][] = [["visitor", null], ["worker", E2E.worker], ["returnee", E2E.returnee], ["moderator", E2E.moderator], ["analyst", E2E.analyst], ["admin", E2E.admin]];
  const f = goodPage(61);
  const lines: string[] = [];
  let violations = 0;
  let cells = 0;
  await signIn(page, E2E.admin);
  const before = await licenceCount(page);
  await signOut(page);
  for (const [actor, who] of actors) {
    if (who) await signIn(page, who);
    const got: string[] = [];
    const want = actor === "admin";
    // check an offer
    const r = await check(page, { licenceNumber: "9001/PWR" });
    const checkOk = r.codes.includes("number.found");
    if (!checkOk) violations++; cells++;
    got.push(`check ${checkOk ? "allowed" : "REFUSED"}`);
    // the three admin functions, by page
    for (const [fn, url, marker] of [["upload", "/admin/import", "#files"], ["import records", "/admin/imports", '[data-testid="licence-count"]'], ["roles", "/admin/accounts", "#signInName"]] as const) {
      await page.goto(url);
      const reachable = (await page.locator(marker).count()) > 0 && new URL(page.url()).pathname === url;
      const how = reachable ? "allowed" : new URL(page.url()).pathname === "/sign-in" ? "sent to sign-in" : (await page.getByTestId("refused").count()) > 0 ? "refused" : "other";
      if (reachable !== want || how === "other") violations++; cells++;
      got.push(`${fn} ${how}`);
    }
    // upload by a direct post (only an empty request for admin, so that nothing is added)
    const post = await page.request.post("/api/admin/import", { multipart: want ? { collectionDate: today() } : { collectionDate: today(), files: { name: f.name, mimeType: "text/html", buffer: Buffer.from(f.bytes) } } });
    const wantStatus = actor === "visitor" ? 401 : want ? 400 : 403; // admin: 400 "choose at least one file" shows the request got past the role check
    if (post.status() !== wantStatus) violations++; cells++;
    got.push(`post ${post.status()}`);
    if (who) { await signOut(page); got.push("sign out allowed"); cells++; }
    else { await page.goto("/sign-up"); const ok = (await page.locator("#districtId").count()) > 0; if (!ok) violations++; cells++; got.push(`create account ${ok ? "allowed" : "REFUSED"}`); }
    lines.push(`${actor}: ${got.join(", ")}`);
  }
  await signIn(page, E2E.admin);
  const after = await licenceCount(page);
  t.actual(`${lines.join(" | ")} | ${cells} tries, ${violations} violations; licences stored ${before} before, ${after} after`);
  expect(violations).toBe(0);
  expect(after).toBe(before);
});

ptc({ id: "AT-11", req: ["FR-11"], level: "Release", technique: "Use-case / scenario", title: "a visitor enters an offer with all nine fields; and with neither name nor number", input: "not signed in: name Northgate Falcon Overseas Services, licence 9001/PWR, phone 091-9000111, city Peshawar, country Saudi Arabia, job Driver, salary 2500, amount 600,000, payment by mobile wallet; then only a phone number and a city", expected: "a result is shown with the nine values; the second is not checked and the person is asked for the agent's name or the licence number" }, async ({ page, t }) => {
  await expect(async () => { await page.goto("/"); await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible(); }).toPass();
  const r = await check(page, { agentName: "Northgate Falcon Overseas Services", licenceNumber: "9001/PWR", phone: "091-9000111", officeCity: "Peshawar", destinationCountry: "Saudi Arabia", jobTitle: "Driver", promisedSalary: "2500", amountAsked: "600,000", paymentRoute: "Mobile wallet (JazzCash, Easypaisa or similar)" });
  const echo = (await page.getByTestId("offer-echo").innerText()).replace(/\s+/g, " ");
  for (const v of ["Northgate Falcon Overseas Services", "9001/PWR", "091-9000111", "Peshawar", "Saudi Arabia", "Driver", "2,500", "600,000", "Mobile wallet"]) expect(echo).toContain(v);
  await shot(page, "13-visitor-result-all-fields-match");
  await page.goto("/");
  await page.fill("#phone", "091-9000111");
  await page.fill("#officeCity", "Peshawar");
  await page.getByRole("button", { name: "Check this offer" }).click();
  await expect(page.getByTestId("form-error")).toContainText("Enter the agent's name or the licence number");
  await expect(page.getByTestId("result")).toHaveCount(0);
  await shot(page, "14-asked-for-name-or-licence-number");
  t.actual(`result shown with findings ${r.codes.join(", ")}; all nine values shown back. Second: "${await page.getByTestId("form-error").innerText()}"; no result shown`);
  expect(r.codes.filter((c) => !/^(permission|money|wording)\./.test(c))).toEqual(["number.found", "status.valid", "compare.name.matches", "compare.phone.matches", "compare.city.matches"]);
});

ptc({ id: "AT-12", req: ["FR-12"], level: "Release", technique: "Equivalence partitioning", title: "find a licence by its exact number", input: `"9002 / LHR"; "  9002/ lhr "; "9999/LHR" (not stored)`, expected: `Eastfield Beacon Manpower Bureau found both times; third: one finding "No licence was found for this agent" that names the number searched, and no second finding about the number (fix round after the live test, problem 5d)` }, async ({ page, t }) => {
  const a = await check(page, { licenceNumber: "9002 / LHR" });
  await expect(finding(page, "number.found")).toContainText("Eastfield Beacon Manpower Bureau");
  const b = await check(page, { licenceNumber: "  9002/ lhr " });
  await expect(finding(page, "number.found")).toContainText("Eastfield Beacon Manpower Bureau");
  const c = await check(page, { licenceNumber: "9999/LHR" });
  await expect(finding(page, "agent.no_licence")).toContainText("No licence was found for this agent");
  await expect(finding(page, "agent.no_licence")).toContainText(`"9999/LHR"`);
  await expect(finding(page, "number.not_found")).toHaveCount(0);
  await shot(page, "15-no-licence-found-with-this-number");
  t.actual(`exact: ${a.codes[0]}; spaces and small letters: ${b.codes[0]}; not stored: findings ${c.codes.join(", ")}: "${(await finding(page, "agent.no_licence").innerText()).replace(/\s+/g, " ").slice(0, 260)}"`);
});

ptc({ id: "AT-13", req: ["FR-13"], level: "Release", technique: "Equivalence partitioning", title: "closest licensed matches", input: `no licence number; name "Eastfield Beacon Manpower Bureao" (one letter changed); city Lahore`, expected: "Eastfield Beacon Manpower Bureau (9002 / LHR) is first in the list of closest matches" }, async ({ page, t }) => {
  await check(page, { agentName: "Eastfield Beacon Manpower Bureao", officeCity: "Lahore" });
  const first = (await page.getByTestId("closest-item").first().innerText()).replace(/\s+/g, " ");
  t.actual(`first in the list: ${first.slice(0, 120)}`);
  expect(first).toContain("Eastfield Beacon Manpower Bureau (9002 / LHR)");
});

ptc({ id: "AT-14", req: ["FR-14"], level: "Release", technique: "Decision table", title: "possible copycat: the four cases", input: `(a) "Northgate Falcon Overseas Servises", phone 0300-5550000, city Quetta; (b) exact title with 091-9000111 and Peshawar; (c) licence 9001/PWR with phone 0300-5550000; (d) "Northgate Falcon Overseas Servises" with no phone and no city`, expected: "(a) copycat flag naming the title and the two mismatches; (b) no flag, licence matched by name; (c) no flag, phone mismatch under FR-16; (d) no flag, closest matches shown with the advice to ask for the licence number" }, async ({ page, t }) => {
  const out: string[] = [];
  const a = await check(page, { agentName: "Northgate Falcon Overseas Servises", phone: "0300-5550000", officeCity: "Quetta" });
  const flag = finding(page, "copycat.possible");
  await expect(flag).toContainText("Possible copycat of a licensed name");
  await expect(flag).toContainText("Northgate Falcon Overseas Services");
  await expect(flag).toContainText("the phone number and the office city");
  await shot(page, "16-possible-copycat-flag");
  out.push(`(a) ${a.codes.join(", ")}`);
  const b = await check(page, { agentName: "Northgate Falcon Overseas Services", phone: "091-9000111", officeCity: "Peshawar" });
  expect(b.codes).not.toContain("copycat.possible");
  expect(b.codes).toContain("name.matched");
  out.push(`(b) ${b.codes.join(", ")}`);
  const c = await check(page, { licenceNumber: "9001/PWR", phone: "0300-5550000" });
  expect(c.codes).not.toContain("copycat.possible");
  expect(c.codes).toContain("compare.phone.mismatch");
  out.push(`(c) ${c.codes.join(", ")}`);
  const d = await check(page, { agentName: "Northgate Falcon Overseas Servises" });
  expect(d.codes).not.toContain("copycat.possible");
  await expect(finding(page, "copycat.not_confirmed")).toContainText("Ask the agent for the licence number");
  await expect(page.getByTestId("closest-item").first()).toContainText("Northgate Falcon Overseas Services");
  out.push(`(d) ${d.codes.join(", ")}; closest list shown`);
  t.actual(out.join(" | "));
});

ptc({ id: "AT-15", req: ["FR-15"], level: "Release", technique: "Equivalence partitioning", title: "status and expiry date; Valid past its expiry date", input: "licences 9001/PWR Valid, 9002/LHR Expired, 9003/KAR Suspended, 9004/RWP Cancelled, 9005/SKT Surrendered, 9006/GRT Invalid; and 9007/PWR marked Valid with yesterday as its expiry date", expected: "each result shows the right status and the stored expiry date; the seventh is reported as expired with the sentence that the list marks it Valid but its expiry date has passed" }, async ({ page, t }) => {
  const out: string[] = [];
  const six: [string, string, string][] = [["9001/PWR", "Valid", "31 December 2028"], ["9002/LHR", "Expired", "30 June 2024"], ["9003/KAR", "Suspended", "31 December 2027"], ["9004/RWP", "Cancelled", "31 December 2019"], ["9005/SKT", "Surrendered", "31 December 2015"], ["9006/GRT", "Invalid", "31 December 2021"]];
  for (const [number, status, expiry] of six) {
    await check(page, { licenceNumber: number });
    const f = finding(page, `status.${status.toLowerCase()}`);
    await expect(f).toContainText(`Licence status: ${status}`);
    await expect(f).toContainText(expiry);
    out.push(`${number}: ${status}, ${expiry}`);
    if (status === "Suspended") await shot(page, "17-licence-status-suspended");
  }
  await check(page, { licenceNumber: "9007/PWR" });
  const f = finding(page, "status.valid_but_expired");
  await expect(f).toContainText("Licence status: expired");
  await expect(f).toContainText(/still marks licence 9007 \/ PWR as Valid, but its expiry date, .*, has passed/);
  await shot(page, "18-valid-on-list-but-expiry-date-passed");
  out.push(`9007/PWR: "${(await f.locator("p").nth(1).innerText()).replace(/\s+/g, " ")}"`);
  t.actual(out.join(" | "));
});

ptc({ id: "AT-16", req: ["FR-16"], level: "Release", technique: "Decision table", title: "comparison with the official record", input: "licence 9001/PWR with (a) its own title, phone and city; (b) a wrong phone; (c) a wrong city; (d) a branch city (Mardan); (e) a quite different agent name", expected: "(a) and (d): no mismatch; (b), (c), (e): the mismatch shown with the official value" }, async ({ page, t }) => {
  const own = { licenceNumber: "9001/PWR", agentName: "Northgate Falcon Overseas Services", phone: "091-9000111", officeCity: "Peshawar" };
  const out: string[] = [];
  const mism = (codes: string[]) => codes.filter((c) => c.endsWith(".mismatch"));
  const a = await check(page, own);
  expect(mism(a.codes)).toEqual([]);
  out.push("(a) no mismatch");
  const b = await check(page, { ...own, phone: "0300-5550000" });
  expect(mism(b.codes)).toEqual(["compare.phone.mismatch"]);
  await expect(finding(page, "compare.phone.mismatch")).toContainText("Official record: 091-9000111, 03990000222, 937900222");
  await shot(page, "19-phone-does-not-match-official-record");
  out.push("(b) phone mismatch, official numbers shown");
  const c = await check(page, { ...own, officeCity: "Quetta" });
  expect(mism(c.codes)).toEqual(["compare.city.mismatch"]);
  await expect(finding(page, "compare.city.mismatch")).toContainText("Official record: Peshawar, Mardan, Islamabad");
  out.push("(c) city mismatch, official cities shown");
  const d = await check(page, { ...own, officeCity: "Mardan" });
  expect(mism(d.codes)).toEqual([]);
  out.push("(d) no mismatch");
  const e = await check(page, { ...own, agentName: "Riverside Orchard Enterprises" });
  expect(mism(e.codes)).toEqual(["compare.name.mismatch"]);
  await expect(finding(page, "compare.name.mismatch")).toContainText("Official record: Northgate Falcon Overseas Services / Arlen Dovik");
  out.push("(e) name mismatch, official title and proprietor shown");
  t.actual(out.join(" | "));
});

ptc({ id: "AT-20", req: ["FR-74"], level: "Release", technique: "Equivalence partitioning", title: "the four extra offer fields", input: `permission number 4751846, "Direct from the employer", district Peshawar, offer text "Driver job in Riyadh. Visa ready. Pay today."; then all four left empty`, expected: `all four shown back with the result; second: accepted, kind of offer "through an agent", the other three "not given"` }, async ({ page, t }) => {
  const field = async (label: string) => (await page.locator(`[data-testid="offer-echo"] dd[data-field="${label}"]`).innerText()).trim();
  await check(page, { licenceNumber: "9001/PWR", permissionNumber: "4751846", offerType: "direct", district: "Peshawar", offerText: "Driver job in Riyadh. Visa ready. Pay today." });
  const first = [await field("Permission number"), await field("Kind of offer"), await field("Your district"), await field("Words of the offer")];
  await shot(page, "20-extra-offer-fields-shown-back");
  await check(page, { licenceNumber: "9001/PWR" });
  const second = [await field("Permission number"), await field("Kind of offer"), await field("Your district"), await field("Words of the offer")];
  t.actual(`given: ${first.join(" / ")} | empty: ${second.join(" / ")}`);
  expect(first).toEqual(["4751846", "direct from the employer", "Peshawar", "Driver job in Riyadh. Visa ready. Pay today."]);
  expect(second).toEqual(["not given", "through an agent", "not given", "not given"]);
});

ptc({ id: "AT-18", req: ["FR-18", "NFR-19"], level: "Release", technique: "Inspection", title: "every result carries the stored-copy statement and names the Bureau", input: "every result shown in the tests above (counted as they ran)", expected: "all of them carry the statement word for word, and it names the Bureau of Emigration and Overseas Employment" }, async ({ t }) => {
  t.actual(`${seen.results} results shown; ${seen.withStatement} carried the statement word for word; ${seen.namingBureau} named the Bureau`);
  expect(seen.results).toBeGreaterThanOrEqual(30);
  expect(seen.withStatement).toBe(seen.results);
  expect(seen.namingBureau).toBe(seen.results);
});

void licencesOnPage;

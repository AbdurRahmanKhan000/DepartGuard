/** NFR-14: the main flows on a phone-sized screen 360 px wide (Chromium with phone emulation and touch). */
import { expect, test } from "@playwright/test";
import { E2E } from "../support/e2eAccounts";
import { check, finding, shot, signIn, signOut, signUp, upload } from "../support/e2e";
import { goodPage } from "../support/fixtureSet";
import { ptc } from "../support/ptc";

test.describe.configure({ mode: "serial" });

const noOverflow = async (page: import("@playwright/test").Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

ptc({ id: "ST-P1", req: ["NFR-14", "FR-11", "FR-14"], level: "System", technique: "Use-case / scenario", title: "phone 360 px: a visitor checks an offer and reads the result", input: "360 x 740 px screen with touch; name one letter off a licensed title, a wrong phone and city", expected: "the form and the result fit the width with no sideways scrolling; the copycat flag is shown" }, async ({ page, t }) => {
  await page.goto("/");
  const formOverflow = await noOverflow(page);
  await shot(page, "24-phone-360-offer-form");
  const r = await check(page, { agentName: "Northgate Falcon Overseas Servises", phone: "0300-5550000", officeCity: "Quetta" });
  await expect(finding(page, "copycat.possible")).toBeVisible();
  const resultOverflow = await noOverflow(page);
  await shot(page, "25-phone-360-result");
  t.actual(`sideways overflow: form ${formOverflow} px, result ${resultOverflow} px; findings ${r.codes.join(", ")}`);
  expect(formOverflow).toBeLessThanOrEqual(0);
  expect(resultOverflow).toBeLessThanOrEqual(0);
});

ptc({ id: "ST-P2", req: ["NFR-14", "FR-08", "FR-09"], level: "System", technique: "Use-case / scenario", title: "phone 360 px: create an account, sign out, sign in", input: "a new phone-number account 0399 2223334", expected: "created and signed in; signed out; signed in again; no sideways scrolling on the three screens" }, async ({ page, t }) => {
  const who = { name: "0399 2223334", password: "phone-test-pass-1" };
  await page.goto("/sign-up");
  const a = await noOverflow(page);
  await shot(page, "26-phone-360-create-account");
  await signUp(page, who);
  await expect(page.getByTestId("signed-in-as")).toContainText("03992223334");
  const b = await noOverflow(page);
  await signOut(page);
  const c = await noOverflow(page);
  await signIn(page, { name: "03992223334", password: who.password });
  t.actual(`created, signed out, signed in again; sideways overflow ${a}, ${b}, ${c} px`);
  expect(Math.max(a, b, c)).toBeLessThanOrEqual(0);
});

ptc({ id: "ST-P3", req: ["NFR-14", "FR-02", "FR-06", "FR-73"], level: "System", technique: "Use-case / scenario", title: "phone 360 px: the admin uploads a page, reads the import records and opens the roles screen", input: "admin on the 360 px screen uploads licence-list-page-125.html", expected: "imported with its summary line; the pages do not scroll sideways (the wide tables scroll inside their own boxes); the roles screen finds an account" }, async ({ page, t }) => {
  await signIn(page, E2E.admin);
  const r = await upload(page, [goodPage(125)]);
  const a = await noOverflow(page);
  await shot(page, "27-phone-360-upload-summary");
  await page.goto("/admin/imports");
  const b = await noOverflow(page);
  await shot(page, "28-phone-360-import-records");
  await page.goto("/admin/accounts");
  await page.fill("#signInName", E2E.worker.name);
  await page.getByRole("button", { name: "Find account" }).click();
  await expect(page.getByTestId("account-role")).toHaveText("Worker / family");
  const c = await noOverflow(page);
  t.actual(`upload: ${r.summaries[0].outcome}, added ${r.summaries[0].added}; sideways overflow: upload ${a} px, import records ${b} px, roles ${c} px`);
  expect(r.summaries[0].added).toBe(50);
  expect(Math.max(a, b, c)).toBeLessThanOrEqual(0);
});

ptc({ id: "ST-P4", req: ["NFR-14"], level: "System", technique: "Guideline-based", title: "phone 360 px: buttons and fields are large enough to touch", input: "every button, field and select on the offer screen", expected: "each at least 40 px high" }, async ({ page, t }) => {
  await page.goto("/");
  const small = await page.evaluate(() => Array.from(document.querySelectorAll("main button, main input:not([type=radio]):not([type=hidden]), main select, main textarea")).map((el) => ({ id: (el as HTMLElement).id || el.textContent?.trim().slice(0, 20), h: Math.round(el.getBoundingClientRect().height) })).filter((x) => x.h < 40));
  t.actual(small.length === 0 ? "all at least 40 px high" : JSON.stringify(small));
  expect(small).toEqual([]);
});

ptc({ id: "ST-P5", req: ["NFR-14", "FR-28", "FR-30", "FR-33", "FR-77"], level: "System", technique: "Use-case / scenario", title: "phone 360 px: a full result with verdict, reasons, legal fees, questions and offices", input: "360 x 740 px screen with touch; licence 9002/LHR (Expired), permission 7700001, Rs 600,000 in cash without a receipt, district Not given", expected: "Danger is shown with its reasons; the verdict, the reasons, the fee table and the list of 13 offices fit the width with no sideways scrolling" }, async ({ page, t }) => {
  await page.goto("/");
  await page.fill("#licenceNumber", "9002/LHR");
  await page.fill("#permissionNumber", "7700001");
  await page.fill("#amountAsked", "600000");
  await page.selectOption("#paymentRoute", { label: "Cash without a receipt" });
  await page.selectOption("#district", "");
  await page.getByRole("button", { name: "Check this offer" }).click();
  await expect(page.getByTestId("verdict")).toBeVisible();
  const overflow = await noOverflow(page);
  await shot(page, "40-phone-360-verdict-result");
  const level = await page.getByTestId("verdict").getAttribute("data-level");
  const reasons = await page.getByTestId("reason").count();
  const offices = await page.getByTestId("office").count();
  t.actual(`verdict ${level}; ${reasons} reasons; ${offices} offices listed; sideways overflow ${overflow} px`);
  expect(level).toBe("danger");
  expect(reasons).toBeGreaterThanOrEqual(3);
  expect(offices).toBe(13);
  expect(overflow).toBeLessThanOrEqual(0);
});

/** Increment 3, second part, on a phone-sized screen 360 px wide (Chromium with phone emulation and touch). NFR-14, NFR-15. */
import { expect, test } from "@playwright/test";
import { E2E } from "../support/e2eAccounts";
import { check, licenceCount, shot, signIn, signUp, upload, verdict, type OfferInput } from "../support/e2e";
import { goodPage } from "../support/fixtureSet";
import { noOverflow } from "../support/e2eUploads";
import { ptc } from "../support/ptc";

test.describe.configure({ mode: "serial" });

// In a full run the earlier files have loaded the licence list; when this file is run by itself, one invented page is loaded here.
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await signIn(page, E2E.admin);
  if ((await licenceCount(page)) === 0) await upload(page, [goodPage(1)]);
  await page.close();
});

const P = { name: "phone.case.worker@departguard.test", password: "phone-case-worker-1" };
const DANGER: OfferInput = { agentName: "Kestrel Dune Travels", phone: "0399-1234567", officeCity: "Peshawar", destinationCountry: "Saudi Arabia", jobTitle: "Driver", amountAsked: "350000", paymentRoute: "Cash without a receipt", district: "Peshawar", offerText: "100% visa guarantee. Pay today, seats are limited." };
const squash = (s: string) => s.replace(/\s+/g, " ").trim();
const heights = (page: import("@playwright/test").Page, ids: string[]) => page.evaluate((list) => list.map((id) => Math.round(document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect().height)), ids);

ptc({ id: "AT3-18", req: ["NFR-14", "FR-44", "FR-45", "FR-41", "FR-43"], level: "Release", technique: "Use-case / scenario", title: "phone 360 px: save a case, find it under My cases, open it, make the draft", input: "360 x 740 px screen with touch; a new worker account; the Danger offer is checked, saved, found under My cases, opened, and its complaint draft is made and copied", expected: "the controls under the result, My cases, the stored case and the draft all fit the width with no sideways scrolling; the buttons are at least 40 px high; the draft box can be read and \"Copied\" appears" }, async ({ page, t }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await signUp(page, P);
  await expect(page.getByTestId("signed-in-as")).toContainText(P.name);
  await check(page, DANGER);
  const v = await verdict(page);
  await page.getByTestId("result-actions").scrollIntoViewIfNeeded();
  const a = await noOverflow(page);
  const h1 = await heights(page, ["save-case", "get-pack", "get-draft"]);
  await shot(page, "80-phone-360-result-actions");
  await page.getByTestId("save-case").tap();
  await expect(page.getByTestId("save-message")).toContainText("Saved as a case.");
  await page.goto("/cases");
  await expect(page.getByTestId("case-item")).toHaveCount(1);
  const b = await noOverflow(page);
  const nameWidth = await page.getByTestId("case-item").locator("h2").evaluate((el) => Math.round(el.getBoundingClientRect().width));
  await shot(page, "81-phone-360-my-cases");
  await page.getByTestId("open-case").tap();
  await expect(page.getByTestId("stored-note")).toBeVisible();
  const c = await noOverflow(page);
  const h2 = await heights(page, ["get-pack", "delete-case", "get-draft"]);
  await shot(page, "82-phone-360-stored-case");
  await page.getByTestId("get-draft").tap();
  await expect(page.getByTestId("draft-text")).toBeVisible();
  const d = await noOverflow(page);
  const boxWidth = await page.getByTestId("draft-text").evaluate((el) => Math.round(el.getBoundingClientRect().width));
  await page.getByTestId("draft-copy").tap();
  await expect(page.getByTestId("draft-status")).toContainText("Copied");
  await page.getByTestId("draft-title").scrollIntoViewIfNeeded();
  await shot(page, "83-phone-360-complaint-draft");
  t.actual(`result ${v.label}; sideways overflow: controls under the result ${a} px, My cases ${b} px, stored case ${c} px, draft ${d} px; button heights under the result ${h1.join("/")} px, on the case ${h2.join("/")} px; draft box ${boxWidth} px wide; copied: yes; in My cases the name of the case has ${nameWidth} px of width`);
  expect(nameWidth).toBeGreaterThan(250); // defect D-17: the name stood in a narrow middle column and broke after every word
  expect([a, b, c, d].every((x) => x <= 0)).toBe(true);
  expect([...h1, ...h2].every((h) => h >= 40)).toBe(true);
  expect(boxWidth).toBeGreaterThan(280);
});

ptc({ id: "ST-26", req: ["NFR-14", "FR-46", "FR-79"], level: "System", technique: "Use-case / scenario", title: "phone 360 px: the two confirm steps (delete a case, delete the account)", input: "360 px screen; the worker opens the delete step of the saved case, deletes it; opens Account, the delete step, and deletes the account with the password", expected: "both confirm steps fit the width, their buttons are at least 40 px high; the button that deletes is red, not the brand green; the case is deleted; the account is deleted and the person is signed out" }, async ({ page, t }) => {
  await page.goto("/sign-in");
  await page.fill("#signInName", P.name);
  await page.fill("#password", P.password);
  await page.getByRole("button", { name: "Sign in" }).tap();
  await expect(page.getByTestId("signed-in-as")).toBeVisible();
  await page.goto("/cases");
  await page.getByTestId("open-case").tap();
  await page.getByTestId("delete-case").tap();
  await expect(page.getByTestId("delete-case-confirm")).toBeVisible();
  const a = await noOverflow(page);
  const h1 = await heights(page, ["delete-case-yes", "delete-case-no"]);
  const colour1 = await page.getByTestId("delete-case-yes").evaluate((el) => getComputedStyle(el).backgroundColor);
  await shot(page, "84-phone-360-delete-case-confirm");
  await page.getByTestId("delete-case-yes").tap();
  await expect(page.getByTestId("case-deleted")).toBeVisible();
  await page.goto("/account?delete=1");
  const b = await noOverflow(page);
  const h2 = await heights(page, ["delete-account-confirm", "delete-account-cancel"]);
  const colour2 = await page.getByTestId("delete-account-confirm").evaluate((el) => getComputedStyle(el).backgroundColor);
  await shot(page, "85-phone-360-delete-account-confirm");
  await page.fill("#password", P.password);
  await page.getByTestId("delete-account-confirm").tap();
  await expect(page.getByTestId("account-deleted")).toBeVisible();
  const said = squash(await page.getByTestId("account-deleted").innerText());
  t.actual(`sideways overflow: delete-case step ${a} px, delete-account step ${b} px; button heights ${[...h1, ...h2].join("/")} px; colour of the two buttons that delete: ${colour1} and ${colour2}; case deleted; "${said}"; signed out: ${(await page.getByTestId("signed-in-as").count()) === 0}`);
  expect([a, b].every((x) => x <= 0)).toBe(true);
  expect([...h1, ...h2].every((h) => h >= 40)).toBe(true);
  expect(await page.getByTestId("signed-in-as").count()).toBe(0);
  expect([colour1, colour2]).toEqual(["rgb(185, 28, 28)", "rgb(185, 28, 28)"]); // defect D-16: they were the brand green
});

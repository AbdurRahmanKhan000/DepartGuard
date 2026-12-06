/**
 * Fix round after the live test, on a phone screen of 360 px: the list "Your stored pictures" (problem 1),
 * the sign-up form after a message (problem 5b) and "Sign out" (problem 5a).
 */
import { expect, type Page } from "@playwright/test";
import { E2E } from "../support/e2eAccounts";
import { signIn } from "../support/e2e";
import { asFile, noOverflow, readPicture } from "../support/e2eUploads";
import { makePng } from "../support/images";
import { ptc } from "../support/ptc";

const plain = (i: number) => asFile(makePng(320, 200, { rgb: [200, 40 + i * 20, 90] }), `phone-${i}.png`);
const items = (page: Page) => page.getByTestId("stored-item");
const heights = (page: Page, testId: string) => page.getByTestId(testId).evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));

ptc({ id: "ST-FL1-06", req: ["NFR-14", "FR-34", "FR-38"], level: "System", technique: "Use-case / scenario", title: "phone 360 px: the stored pictures are listed after a reload, the limit message leads to the list, and a picture can be removed by touch", input: "360 px screen; a visitor reads 6 pictures (with a reload after the third), reloads, tries a 7th, taps \"Remove for good\" on the first, reads the 7th again", expected: "nothing runs off the side of the screen at any step; every button of the list is at least 44 px high; the 7th is refused with the message that names the list; after the removal the read works" }, async ({ page, t }) => {
  await page.goto("/");
  for (let i = 1; i <= 6; i++) { await readPicture(page, plain(i)); if (i === 3) await page.reload(); } // a check carries 3 pictures at most
  await page.reload();
  await expect(items(page)).toHaveCount(6);
  const a = await noOverflow(page);
  const h = [...(await heights(page, "stored-use")), ...(await heights(page, "stored-remove")), ...(await heights(page, "stored-remove-all"))];
  const refused = await readPicture(page, plain(7));
  const b = await noOverflow(page);
  await page.getByTestId("stored-remove-all").tap();
  const c = await noOverflow(page);
  await page.getByTestId("stored-remove-all-no").tap();
  await items(page).first().getByTestId("stored-remove").tap();
  await expect(items(page)).toHaveCount(5);
  const again = await readPicture(page, plain(7));
  const heading = await page.locator("#stored-heading").innerText();
  const d = await noOverflow(page);
  t.actual(`sideways overflow: list ${a} px, with the refusal ${b} px, with the "remove all" question ${c} px, at the end ${d} px | button heights ${Math.min(...h)} to ${Math.max(...h)} px (${h.length} buttons) | 7th: ${refused.outcome} | after removing one: ${again.outcome}; "${heading}"`);
  expect([a, b, c, d]).toEqual([0, 0, 0, 0]);
  expect(Math.min(...h)).toBeGreaterThanOrEqual(44);
  expect(refused.outcome).toBe("too_many");
  expect(refused.text).toContain('in the list "Your stored pictures" below');
  expect(again.outcome).toBe("nothing_read");
  expect(heading).toBe("Your stored pictures (6 of 6)");
});

ptc({ id: "ST-FL5b-04", req: ["NFR-14", "FR-08", "FR-09"], level: "System", technique: "Use-case / scenario", title: "phone 360 px: the sign-up form keeps the district after a message, and one tap signs out", input: "360 px screen; sign-up with \"abc\", a good password and the district Swat; then the admin signs in and taps \"Sign out\"", expected: "the message is shown, the district is still Swat, nothing runs off the side; one tap on \"Sign out\" leads to \"You have signed out.\" and the header shows \"Sign in\"" }, async ({ page, t }) => {
  await page.goto("/sign-up");
  await page.fill("#signInName", "abc");
  await page.fill("#password", "good-password-1");
  await page.selectOption("#districtId", { label: "Swat" });
  await page.getByRole("button", { name: "Create account" }).tap();
  await expect(page.locator("#name-error")).toBeVisible();
  const district = await page.locator("#districtId").evaluate((el) => { const s = el as HTMLSelectElement; return s.options[s.selectedIndex].text; });
  const a = await noOverflow(page);
  await signIn(page, E2E.admin);
  await page.getByRole("button", { name: "Sign out" }).tap();
  await expect(page.getByTestId("signed-out")).toBeVisible();
  const header = await page.getByRole("link", { name: "Sign in" }).count();
  const b = await noOverflow(page);
  t.actual(`district after the message: ${district}; sideways overflow ${a} px | one tap on "Sign out": at ${new URL(page.url()).pathname}${new URL(page.url()).search}, "Sign in" link in the header: ${header > 0}; sideways overflow ${b} px`);
  expect(district).toBe("Swat");
  expect([a, b]).toEqual([0, 0]);
  expect(header).toBeGreaterThan(0);
});

/** Increment 3, first part, on a phone-sized screen 360 px wide (Chromium with phone emulation and touch). NFR-14, NFR-15. */
import { expect, test } from "@playwright/test";
import { shot, verdict } from "../support/e2e";
import { drawnRightToLeft, formValues, marks, noOverflow, pictureThatReads, pictureWithNothing, readPicture } from "../support/e2eUploads";
import { ptc } from "../support/ptc";

test.describe.configure({ mode: "serial" });

const OFFER = { agentName: "Zarfin Gulf Overseas Services", licenceNumber: "9871/PWR", destinationCountry: "Saudi Arabia", jobTitle: "Truck Driver", amountAsked: "350000", offerText: "100% visa guarantee. No interview. Advance payment today." };

ptc({ id: "AT3-09", req: ["NFR-14", "FR-34", "FR-35", "FR-36", "FR-39"], level: "Release", technique: "Use-case / scenario", title: "phone 360 px: upload a picture, check what was read, confirm, read the result", input: `360 x 740 px screen with touch; visitor; a picture read by the stand-in reader as ${JSON.stringify(OFFER)}`, expected: "the upload part, the filled form with its marks and the result all fit the width with no sideways scrolling; the controls of the upload part are at least 40 px high for a finger; the result lists the wording reasons" }, async ({ page, t }) => {
  await page.goto("/");
  const a = await noOverflow(page);
  const heights = await page.evaluate(() => ["#offerPicture", '[data-testid="read-picture"]'].map((s) => Math.round(document.querySelector(s)!.getBoundingClientRect().height)));
  await shot(page, "57-phone-360-upload-part");
  const r = await readPicture(page, pictureThatReads(OFFER), "chat_screenshot");
  const b = await noOverflow(page);
  const marked = await marks(page);
  await page.getByTestId("upload-message").scrollIntoViewIfNeeded();
  await shot(page, "58-phone-360-form-filled-from-picture");
  await page.locator("#confirmRead").tap();
  const tick = await page.locator("#confirmRead").evaluate((e) => Math.round(e.getBoundingClientRect().height));
  await page.getByTestId("check-button").tap();
  await expect(page.getByTestId("result")).toBeVisible();
  const c = await noOverflow(page);
  const v = await verdict(page);
  await page.getByTestId("reasons").scrollIntoViewIfNeeded();
  await shot(page, "59-phone-360-result-wording-reasons");
  t.actual(`sideways overflow: upload part ${a} px, filled form ${b} px, result ${c} px | heights: file box ${heights[0]} px, button ${heights[1]} px, confirm box ${tick} px | read: ${r.outcome}; ${marked.length} boxes marked | result: ${v.label}; reasons: ${v.reasons.join(", ")}`);
  expect([a, b, c].every((x) => x <= 0)).toBe(true);
  expect(heights.every((h) => h >= 40)).toBe(true);
  expect(tick).toBeGreaterThanOrEqual(24);
  expect(marked).toHaveLength(Object.keys(OFFER).length);
  expect(v.reasons).toEqual(expect.arrayContaining(["wording.promise", "wording.no_process", "wording.money_first"]));
});

const URDU = "دبئی میں ڈرائیور کی نوکری۔ سو فیصد گارنٹی۔ آخری موقع، ایڈوانس رقم آج جمع کروائیں";
ptc({ id: "ST-21", req: ["NFR-14", "NFR-15", "FR-37"], level: "System", technique: "Use-case / scenario", title: "phone 360 px: Urdu words read from a picture, and a picture that cannot be read", input: `360 px screen; (a) a picture read as a direct offer with the words "${URDU}"; (b) a picture in which nothing is read`, expected: "(a) the Urdu words are in the box and in the result, drawn right-to-left, long lines wrap inside the width; (b) the message fits the width and the form is open; no sideways scrolling anywhere" }, async ({ page, t }) => {
  await page.goto("/");
  await readPicture(page, pictureThatReads({ offerType: "direct", destinationCountry: "UAE", jobTitle: "Driver", offerText: URDU }), "advertisement");
  const box = (await formValues(page)).offerText;
  const dir = await page.locator("#offerText").evaluate((el) => getComputedStyle(el).direction);
  await page.locator("#confirmRead").tap();
  await page.getByTestId("check-button").tap();
  await expect(page.getByTestId("result")).toBeVisible();
  const rtl = await drawnRightToLeft(page, '[data-field="Words of the offer"]', "سو فیصد گارنٹی");
  const a = await noOverflow(page);
  const v = await verdict(page);
  await page.locator('[data-field="Words of the offer"]').scrollIntoViewIfNeeded();
  await shot(page, "60-phone-360-urdu-result");
  await page.goto("/");
  const r = await readPicture(page, pictureWithNothing());
  const b = await noOverflow(page);
  await page.getByTestId("upload-message").scrollIntoViewIfNeeded();
  await shot(page, "61-phone-360-picture-not-read");
  t.actual(`(a) words in the box unchanged: ${box === URDU}; direction of the box: ${dir}; drawn right-to-left in the result: ${rtl}; overflow ${a} px; result ${v.label}, reasons ${v.reasons.join(", ")} | (b) "${r.text}"; overflow ${b} px; form open: ${await page.locator("#agentName").isEditable()}`);
  expect(box).toBe(URDU);
  expect(dir).toBe("rtl");
  expect(rtl).toBe(true);
  expect([a, b].every((x) => x <= 0)).toBe(true);
  expect(v.reasons).toEqual(expect.arrayContaining(["wording.promise", "wording.pressure", "wording.money_first"]));
  expect(r.outcome).toBe("nothing_read");
});

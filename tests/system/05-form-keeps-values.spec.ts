import { expect, test } from "@playwright/test";
import { goodPage } from "../support/fixtureSet";
import { E2E } from "../support/e2eAccounts";
import { licenceCount, shot, signIn, signOut, today, upload } from "../support/e2e";
import { ptc } from "../support/ptc";

/** Defect D-06 (found by the owner on the live site): after a check, a choice box on the form fell back to its first value. */
test.describe("The offer form keeps what was entered after a check (FR-11, FR-74)", () => {
  ptc({ id: "ST-11", req: ["FR-11", "FR-74"], level: "System", technique: "State transition", title: "every field of the offer form, the two choice boxes and the kind-of-offer buttons keep their values after a check, and after a second check with other values", input: "all 13 fields filled in (pay: Personal bank account; district: Lahore; kind: direct), Check; then pay changed to Cash with a receipt, district to Quetta, kind to through an agent, Check again", expected: "after each check the form shows exactly what was sent, and the result shows the same values" }, async ({ page, t }) => {
    await signIn(page, E2E.admin);
    if ((await licenceCount(page)) === 0) await upload(page, [goodPage(1)], today());
    await signOut(page);
    await page.goto("/");
    const text: Record<string, string> = {
      agentName: "Invented Agency Name", licenceNumber: "1 / RWP", phone: "051 1234567", officeCity: "Rawalpindi", destinationCountry: "Saudi Arabia",
      jobTitle: "Driver", promisedSalary: "2500", amountAsked: "600000", permissionNumber: "1234567", offerText: "Visa in ten days.",
    };
    for (const [k, v] of Object.entries(text)) await page.fill(`#${k}`, v);
    await page.selectOption("#paymentRoute", { label: "Personal bank account" });
    await page.selectOption("#district", { label: "Lahore" });
    await page.getByLabel("Direct from the employer").check();
    await page.getByRole("button", { name: "Check this offer" }).click();
    await expect(page.getByTestId("result")).toBeVisible();
    await expect(page.getByRole("button", { name: "Check this offer" })).toBeEnabled();

    const read = async () => {
      const out: Record<string, string> = {};
      for (const k of Object.keys(text)) out[k] = await page.inputValue(`#${k}`);
      out.paymentRoute = await page.locator("#paymentRoute option:checked").innerText();
      out.district = await page.locator("#district option:checked").innerText();
      out.offerType = (await page.getByLabel("Direct from the employer").isChecked()) ? "direct" : "agent";
      return out;
    };
    const first = await read();
    expect(first).toEqual({ ...text, paymentRoute: "Personal bank account", district: "Lahore", offerType: "direct" });
    await expect(page.locator('[data-field="How you are asked to pay"]')).toHaveText("Personal bank account");
    await shot(page, "29-form-keeps-values-after-check");

    await page.selectOption("#paymentRoute", { label: "Cash with a receipt" });
    await page.selectOption("#district", { label: "Quetta" });
    await page.getByLabel("Through an agent").check();
    await page.fill("#jobTitle", "Electrician");
    await page.getByRole("button", { name: "Check this offer" }).click();
    await expect(page.locator('[data-field="How you are asked to pay"]')).toHaveText("Cash with a receipt");
    await expect(page.getByRole("button", { name: "Check this offer" })).toBeEnabled();
    const second = await read();
    expect(second).toEqual({ ...text, jobTitle: "Electrician", paymentRoute: "Cash with a receipt", district: "Quetta", offerType: "agent" });
    t.actual(`after check 1 the form showed pay "${first.paymentRoute}", district "${first.district}", kind "${first.offerType}" and all 10 typed fields as sent; after check 2: pay "${second.paymentRoute}", district "${second.district}", kind "${second.offerType}", job "${second.jobTitle}"`);
  });
});

import { expect, type Page } from "@playwright/test";
import { todayInPakistan } from "../../src/domain/dates";
import { STORED_COPY_STATEMENT } from "../../src/engine/types";
import type { FixtureFile } from "./fixtureSet";

export const today = () => todayInPakistan();
export function dayOffset(days: number, from = today()): string {
  return new Date(Date.parse(`${from}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}
export const bureauDate = (iso: string) => iso.split("-").reverse().join("/");

export async function signIn(page: Page, who: { name: string; password: string }) {
  await page.goto("/sign-in");
  await page.fill("#signInName", who.name);
  await page.fill("#password", who.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByTestId("signed-in-as")).toContainText(who.name);
}

export async function signOut(page: Page) {
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
}

export async function signUp(page: Page, who: { name: string; password: string }, district = "Peshawar") {
  await page.goto("/sign-up");
  await page.fill("#signInName", who.name);
  await page.fill("#password", who.password);
  if (district) await page.selectOption("#districtId", { label: district });
  await page.getByRole("button", { name: "Create account" }).click();
}

export type Summary = { file: string; source: string; outcome: string; text: string; read: number; added: number; updated: number; unchanged: number; rejected: number };

/** Uploads files through the admin upload screen in one action and returns the summary lines shown. */
export async function upload(page: Page, files: FixtureFile[], collectionDate?: string): Promise<{ summaries: Summary[]; seconds: number; totals: string }> {
  await page.goto("/admin/import");
  await page.setInputFiles("#files", files.map((f) => ({ name: f.name, mimeType: f.name.endsWith(".html") ? "text/html" : "application/octet-stream", buffer: Buffer.from(f.bytes) })));
  if (collectionDate) await page.fill("#collectionDate", collectionDate);
  await page.getByRole("button", { name: "Upload and import" }).click();
  await expect(page.getByTestId("file-summary")).toHaveCount(files.length, { timeout: 600_000 });
  await expect(page.getByRole("button", { name: "Upload and import" })).toBeEnabled({ timeout: 600_000 });
  const rows = page.getByTestId("file-summary");
  const summaries: Summary[] = [];
  for (let i = 0; i < files.length; i++) {
    const row = rows.nth(i);
    const cells = await row.locator("td").allInnerTexts();
    summaries.push({ file: cells[0].trim(), source: (await row.getAttribute("data-source"))!, outcome: (await row.getAttribute("data-outcome"))!, text: cells[2].trim(), read: Number(cells[3]), added: Number(cells[4]), updated: Number(cells[5]), unchanged: Number(cells[6]), rejected: Number(cells[7]) });
  }
  const totals = page.getByTestId("import-totals");
  return { summaries, seconds: Number(await totals.getAttribute("data-seconds")), totals: (await totals.innerText()).trim() };
}

export async function licenceCount(page: Page): Promise<number> {
  await page.goto("/admin/imports");
  return Number(await page.getByTestId("licence-count").getAttribute("data-count"));
}

export type OfferInput = Partial<Record<"agentName" | "licenceNumber" | "phone" | "officeCity" | "destinationCountry" | "jobTitle" | "promisedSalary" | "amountAsked" | "permissionNumber" | "offerText", string>> & { paymentRoute?: string; offerType?: "agent" | "direct"; district?: string };

export const seen = { results: 0, withStatement: 0, namingBureau: 0 };

/** Fills in the offer form, submits it, and returns the finding codes of the result shown. Every result is also checked for FR-18. */
export async function check(page: Page, o: OfferInput): Promise<{ codes: string[]; ms: number }> {
  await page.goto("/");
  for (const k of ["agentName", "licenceNumber", "phone", "officeCity", "destinationCountry", "jobTitle", "promisedSalary", "amountAsked", "permissionNumber", "offerText"] as const) {
    if (o[k] !== undefined) await page.fill(`#${k}`, o[k]!);
  }
  if (o.paymentRoute) await page.selectOption("#paymentRoute", { label: o.paymentRoute });
  if (o.district) await page.selectOption("#district", { label: o.district });
  if (o.offerType === "direct") await page.getByLabel("Direct from the employer").check();
  const started = Date.now();
  await page.getByRole("button", { name: "Check this offer" }).click();
  await expect(page.getByTestId("result")).toBeVisible();
  const ms = Date.now() - started;
  seen.results++;
  const statement = (await page.getByTestId("statement").innerText()).trim();
  if (statement === STORED_COPY_STATEMENT) seen.withStatement++;
  if (statement.includes("Bureau of Emigration and Overseas Employment")) seen.namingBureau++;
  const codes = await page.getByTestId("finding").evaluateAll((els) => els.map((e) => e.getAttribute("data-code")!));
  return { codes, ms };
}

export const finding = (page: Page, code: string) => page.locator(`[data-testid="finding"][data-code="${code}"]`);

export async function shot(page: Page, name: string) {
  await page.screenshot({ path: `reports/screenshots/${name}.png`, fullPage: true });
}

/** The verdict shown on the result (Increment 2): its level, label, points and the codes of the reasons, in the order shown. */
export async function verdict(page: Page): Promise<{ level: string; label: string; points: number; decidedBy: string; reasons: string[]; notMade: string[] }> {
  const box = page.getByTestId("verdict");
  await expect(box).toBeVisible();
  return {
    level: (await box.getAttribute("data-level"))!, label: (await page.getByTestId("verdict-label").innerText()).trim(), points: Number(await box.getAttribute("data-points")), decidedBy: (await box.getAttribute("data-decided-by"))!,
    reasons: await page.getByTestId("reason").evaluateAll((els) => els.map((e) => e.getAttribute("data-code")!)),
    notMade: await page.getByTestId("not-made-item").evaluateAll((els) => els.map((e) => e.getAttribute("data-code")!)),
  };
}

export async function jobCount(page: Page): Promise<number> {
  await page.goto("/admin/imports");
  return Number(await page.getByTestId("job-count").getAttribute("data-count"));
}

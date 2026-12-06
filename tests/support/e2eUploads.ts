/** Helpers of the browser tests of Increment 3: test pictures and the upload part of the offer form. */
import { expect, type Page } from "@playwright/test";
import { makePng } from "./images";

/** JSON with every letter outside plain ASCII written as \uXXXX, so that it fits the text note of a PNG. */
const ascii = (value: unknown) => JSON.stringify(value).replace(/[\u0080-\uffff]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`);

type FilePayload = { name: string; mimeType: string; buffer: Buffer };
const file = (buffer: Buffer, name = "offer.png", mimeType = "image/png"): FilePayload => ({ name, mimeType, buffer });

/** A real PNG picture. The stand-in reader of the test server answers with `answer` for it. */
export const pictureThatReads = (answer: Record<string, string>, size: [number, number] = [640, 420]) => file(makePng(size[0], size[1], { note: `stub:answer:${ascii(answer)}`, rgb: [232, 240, 247] }));
/** A real PNG picture in which the stand-in reader finds nothing. */
export const pictureWithNothing = () => file(makePng(640, 420, { rgb: [40, 40, 40] }));
/** A real PNG picture for which the stand-in service fails. */
export const pictureServiceFails = () => file(makePng(640, 420, { note: "stub:error" }));
/** A real PNG picture for which the stand-in service never answers. */
export const pictureNoAnswer = () => file(makePng(640, 420, { note: "stub:hang" }));
export const pictureSlow = (ms: number, answer: Record<string, string>) => file(makePng(640, 420, { note: `stub:slow:${ms}:${ascii(answer)}` }));
export { file as asFile };

export const KIND_LABELS = { advertisement: "Advertisement", chat_screenshot: "Screenshot of a chat or message", contract_photo: "Photo of a contract or letter" } as const;

/** Chooses the picture, presses "Read this picture" and waits for the message. Gives the message, its outcome and the time it took. */
export async function readPicture(page: Page, f: FilePayload, kind?: keyof typeof KIND_LABELS): Promise<{ outcome: string; text: string; ms: number }> {
  if (kind) await page.getByLabel(KIND_LABELS[kind], { exact: true }).check();
  await page.setInputFiles("#offerPicture", f);
  const started = Date.now();
  await page.getByTestId("read-picture").click();
  const message = page.getByTestId("upload-message");
  await expect(message).toBeVisible({ timeout: 30_000 });
  const ms = Date.now() - started;
  return { outcome: (await message.getAttribute("data-outcome"))!, text: (await message.innerText()).trim(), ms };
}

const BOXES = ["agentName", "licenceNumber", "phone", "officeCity", "destinationCountry", "jobTitle", "promisedSalary", "amountAsked", "permissionNumber", "offerText", "paymentRoute"] as const;
/** What is in the boxes of the offer form now. */
export async function formValues(page: Page): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const b of BOXES) out[b] = await page.locator(`#${b}`).inputValue();
  out.offerType = (await page.getByLabel("Direct from the employer").isChecked()) ? "direct" : "agent";
  return out;
}
export const marks = (page: Page) => page.getByTestId("read-mark").evaluateAll((els) => els.map((e) => e.getAttribute("data-for")!));
export const noOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

/** True when the first letter of the text of the element is drawn to the right of its last letter (right-to-left). */
export async function drawnRightToLeft(page: Page, selector: string, needle: string): Promise<boolean> {
  return page.locator(selector).first().evaluate((el, text) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const at = n.textContent!.indexOf(text);
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(n, at); range.setEnd(n, at + 1);
      const first = range.getBoundingClientRect();
      range.setStart(n, at + text.length - 1); range.setEnd(n, at + text.length);
      const last = range.getBoundingClientRect();
      return first.left > last.left;
    }
    throw new Error("text not found in the element");
  }, needle);
}

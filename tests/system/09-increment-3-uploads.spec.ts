/**
 * Increment 3, first part, in a real browser: uploading a picture of an offer, reading it, confirming,
 * the wording check, what happens when a picture cannot be read, and who can reach a picture.
 *
 * No outside AI service is called. The main test server reads pictures with a stand-in that is switched on
 * by a setting of the server itself (DEPARTGUARD_TEST_READER=stub); a second test server (port 3211) has no
 * key and no stand-in, as a new installation is.
 */
import { expect, test, type Page } from "@playwright/test";
import { E2E } from "../support/e2eAccounts";
import { finding, licenceCount, shot, signIn, signOut, signUp, upload, verdict } from "../support/e2e";
import { goodPage } from "../support/fixtureSet";
import { asFile, drawnRightToLeft, formValues, marks, pictureNoAnswer, pictureServiceFails, pictureSlow, pictureThatReads, pictureWithNothing, readPicture } from "../support/e2eUploads";
import { JPEG_16x12, makePng, WEBP_LOSSY_16x12 } from "../support/images";
import { ptc } from "../support/ptc";

test.describe.configure({ mode: "serial" });

const NO_KEY = `http://localhost:${process.env.E2E_NO_KEY_PORT ?? 3211}`;
/** Words that the system itself must never use about an offer or an agent. Words quoted from the offer (inside "...") are the person's own and are taken out first. */
const FORBIDDEN = /\b(safe|safely|guarantee\w*|fraud\w*|scam\w*|criminal\w*|cheat\w*|genuine)\b/i;
const ownWords = (s: string) => s.replace(/"[^"]*"/g, '""');
const AGENT_OFFER = { agentName: "Zarfin Gulf Overseas Services", licenceNumber: "9871/PWR", phone: "091-9000222", officeCity: "Peshawar", destinationCountry: "Saudi Arabia", jobTitle: "Truck Driver", promisedSalary: "1500", amountAsked: "350000", paymentRoute: "cash_no_receipt", permissionNumber: "5550001", offerType: "agent", offerText: "Truck drivers needed for Saudi Arabia. 100% visa guarantee. No interview. Limited seats, jaldi karein!" };
const submit = (page: Page) => page.getByTestId("check-button");
const result = (page: Page) => page.getByTestId("result");

// The licence list must hold something for a check of an offer through an agent to run. In a full run the earlier
// files have loaded it; when this file is run by itself, one invented page is loaded here, on both test sites' first.
test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await signIn(page, E2E.admin);
  if ((await licenceCount(page)) === 0) await upload(page, [goodPage(1)]);
  await page.close();
});

ptc({ id: "AT3-01", req: ["FR-34", "FR-35", "FR-36", "FR-39"], level: "Release", technique: "Use-case / scenario", title: "a visitor uploads a screenshot of a chat, checks what was read, corrects one box, confirms, and gets the result with the wording reasons", input: `visitor, no account; a PNG picture made in the test, kind "Screenshot of a chat or message"; the stand-in reader answers with a complete offer through an agent: ${JSON.stringify(AGENT_OFFER)}; the visitor then corrects the amount to 300000, ticks the confirm box and presses "Check this offer"`, expected: `before the upload the notice about the outside service and CNIC/passport numbers is shown; after it all 12 boxes hold the values read and 11 are marked "Read from your picture" (the kind of offer was already "through an agent"); the banner says to check every box; "Check this offer" cannot be pressed until the box is ticked; the result is made from the corrected amount and lists a reason for each of the 4 warning phrases, each quoting the words; the result is not "No red flags found"` }, async ({ page, t }) => {
  await page.goto("/");
  const notice = (await page.getByTestId("upload-privacy").innerText()).replace(/\s+/g, " ").trim();
  await shot(page, "46-offer-form-with-upload-part");
  const read = await readPicture(page, pictureThatReads(AGENT_OFFER), "chat_screenshot");
  const values = await formValues(page);
  const marked = await marks(page);
  const banner = (await page.getByTestId("read-banner").innerText()).trim();
  const disabledBefore = await submit(page).isDisabled();
  await page.getByTestId("upload-part").scrollIntoViewIfNeeded();
  await shot(page, "47-form-filled-from-picture-check-every-box");
  await page.fill("#amountAsked", "300000");
  await page.getByLabel("I have checked every box against my picture and corrected what was wrong.").check();
  const disabledAfter = await submit(page).isDisabled();
  await submit(page).click();
  await expect(result(page)).toBeVisible();
  const v = await verdict(page);
  const reasons = await page.getByTestId("reason").evaluateAll((els) => els.filter((e) => e.getAttribute("data-code")!.startsWith("wording.")).map((e) => `${e.getAttribute("data-code")}: ${(e.querySelector("p")!.textContent ?? "").trim()} [${e.querySelector('[data-testid="reason-basis"]')!.textContent}]`));
  const amountShown = (await page.locator('[data-field="Amount asked"]').innerText()).trim();
  await shot(page, "48-result-with-wording-reasons");
  t.actual(`notice: "${notice}" | read: ${read.outcome} in ${read.ms} ms — "${read.text}" | boxes: ${JSON.stringify(values)} | marked: ${marked.length} (${marked.join(", ")}) | banner: "${banner}" | button disabled before the tick: ${disabledBefore}, after: ${disabledAfter} | result: ${v.label}, ${v.points} points | amount in the result: ${amountShown} | wording reasons: ${reasons.join(" || ")}`);
  expect(notice).toMatch(/outside AI service/);
  expect(notice).toMatch(/CNIC number and passport number/);
  expect(read.outcome).toBe("filled");
  expect(values).toEqual(AGENT_OFFER);
  expect(marked.sort()).toEqual(Object.keys(AGENT_OFFER).filter((k) => k !== "offerType").sort());
  expect(banner).toMatch(/Read from your picture — check every box/);
  expect([disabledBefore, disabledAfter]).toEqual([true, false]);
  expect(amountShown).toBe("300,000");
  expect(v.label).not.toBe("No red flags found");
  expect(reasons.map((r) => r.split(":")[0])).toEqual(expect.arrayContaining(["wording.promise", "wording.no_process", "wording.pressure"]));
  expect(reasons).toHaveLength(4);
  for (const q of [`"100% visa guarantee"`, `"No interview"`, `"Limited seats"`, `"jaldi karein"`]) expect(reasons.join(" ")).toContain(q);
  for (const r of reasons) expect(r).toMatch(/\[Stored list of warning phrases of this system/);
});

const URDU_TEXT = "قطر میں باورچی کی نوکری۔ ویزا پکا ہے۔ انٹرویو نہیں ہوگا۔ جلدی کریں";
const DIRECT_URDU = { destinationCountry: "Qatar", jobTitle: "Cook", promisedSalary: "2000", amountAsked: "9200", paymentRoute: "company_account", offerType: "direct", offerText: URDU_TEXT };
ptc({ id: "AT3-02", req: ["FR-37", "FR-35", "FR-39", "NFR-15"], level: "Release", technique: "Use-case / scenario", title: "an advertisement in Urdu script for a direct offer: read, shown right-to-left in the form and in the result, and its warning phrases found", input: `visitor; a picture of kind "Advertisement"; the stand-in reader answers: ${JSON.stringify(DIRECT_URDU)}`, expected: `the Urdu words are in the box letter for letter and drawn right-to-left; the kind of offer is set to "Direct from the employer" and marked as read; after confirming, the result shows the same words right-to-left, and 3 reasons that quote the Urdu words ("ویزا پکا", "انٹرویو نہیں", "جلدی کریں"); the result is Caution` }, async ({ page, t }) => {
  await page.goto("/");
  const read = await readPicture(page, pictureThatReads(DIRECT_URDU), "advertisement");
  const values = await formValues(page);
  const boxDirection = await page.locator("#offerText").evaluate((el) => getComputedStyle(el).direction);
  const marked = await marks(page);
  await page.locator("#offerText").scrollIntoViewIfNeeded();
  await shot(page, "49-form-urdu-words-read-from-picture");
  await page.locator("#confirmRead").check();
  await submit(page).click();
  await expect(result(page)).toBeVisible();
  const v = await verdict(page);
  const shown = (await page.locator('[data-field="Words of the offer"]').innerText()).trim();
  const rtlEcho = await drawnRightToLeft(page, '[data-field="Words of the offer"]', "ویزا پکا");
  const titles = await page.locator('[data-testid="reason"]').evaluateAll((els) => els.map((e) => (e.querySelector("p")!.textContent ?? "").trim()));
  const rtlQuote = await drawnRightToLeft(page, '[data-testid="reason"][data-code="wording.promise"]', "ویزا پکا");
  await page.getByTestId("reasons").scrollIntoViewIfNeeded();
  await shot(page, "50-result-urdu-words-right-to-left");
  t.actual(`read: ${read.outcome} | words in the box: ${values.offerText} (direction of the box: ${boxDirection}) | kind of offer: ${values.offerType} | marked: ${marked.join(", ")} | result: ${v.label} ${v.points} | words in the result: ${shown}; drawn right-to-left: ${rtlEcho} | reasons: ${titles.join(" || ")} | quoted words drawn right-to-left: ${rtlQuote}`);
  expect(values.offerText).toBe(URDU_TEXT);
  expect(boxDirection).toBe("rtl");
  expect(values.offerType).toBe("direct");
  expect(marked).toContain("offerType");
  expect(shown).toBe(URDU_TEXT);
  expect([rtlEcho, rtlQuote]).toEqual([true, true]);
  expect(v.level).toBe("caution");
  expect(v.reasons).toEqual(expect.arrayContaining(["wording.promise", "wording.no_process", "wording.pressure"]));
  for (const q of ["ویزا پکا", "انٹرویو نہیں", "جلدی کریں"]) expect(titles.join(" ")).toContain(q);
});

ptc({ id: "AT3-03", req: ["FR-38", "FR-34", "NFR-07"], level: "Release", technique: "Use-case / scenario", title: "a picture in which nothing can be read: the visitor is told, keeps what was typed, completes the form by hand, and the check is made", input: `visitor types the job "Cook" and the country "Qatar", then uploads a dark picture in which the stand-in reader finds nothing; then chooses "Direct from the employer", types the amount 9200 and presses "Check this offer"`, expected: "a plain message that nothing could be read and to fill in the form yourself, within 5 seconds; the two typed boxes still hold their words; no box is marked and no confirmation is asked; the picture is listed as not read; the check is made and gives a result" }, async ({ page, t }) => {
  await page.goto("/");
  await page.fill("#jobTitle", "Cook");
  await page.fill("#destinationCountry", "Qatar");
  const read = await readPicture(page, pictureWithNothing(), "contract_photo");
  const values = await formValues(page);
  const marked = await marks(page);
  const confirmAsked = await page.getByTestId("confirm-part").count();
  const item = (await page.getByTestId("upload-item").innerText()).replace(/\s+/g, " ").trim();
  await shot(page, "51-picture-could-not-be-read-fill-in-yourself");
  await page.getByLabel("Direct from the employer").check();
  await page.fill("#amountAsked", "9200");
  await submit(page).click();
  await expect(result(page)).toBeVisible();
  const v = await verdict(page);
  t.actual(`message after ${read.ms} ms (${read.outcome}): "${read.text}" | job and country still: ${values.jobTitle}, ${values.destinationCountry} | boxes marked: ${marked.length} | confirmation asked: ${confirmAsked === 1} | listed as: ${item} | check made: ${v.label}`);
  expect(read.outcome).toBe("nothing_read");
  expect(read.text).toMatch(/Nothing could be read from this picture\. Fill in the form yourself\. What you have typed is still there\./);
  expect(read.ms).toBeLessThan(5000);
  expect([values.jobTitle, values.destinationCountry]).toEqual(["Cook", "Qatar"]);
  expect([marked.length, confirmAsked]).toEqual([0, 0]);
  expect(item).toMatch(/Not read/);
  expect(v.label).toBeTruthy();
});

ptc({ id: "AT3-04", req: ["FR-38", "FR-35", "NFR-07"], level: "Release", technique: "Use-case / scenario", title: "a site with no key for the reading service: the visitor is told that reading is not available and checks the offer by hand; the admin sees why", input: `the second test site (no AI_API_KEY, no stand-in). A visitor types an agent name, uploads a good picture, then completes the form by hand and checks. The admin then opens "Picture reading"`, expected: `message "Reading pictures is not available on this site at present. Fill in the form yourself. What you have typed is still there." within 5 seconds; the typed name is kept; the check is made; the admin's page says the key is not set and pictures cannot be read, and its record has a row "Not set up" that names AI_API_KEY; no key value is on the page` }, async ({ page, t }) => {
  await page.goto(`${NO_KEY}/`);
  await page.fill("#agentName", "Zarfin Gulf Overseas Services");
  const read = await readPicture(page, pictureThatReads(AGENT_OFFER), "advertisement");
  const kept = await page.locator("#agentName").inputValue();
  await shot(page, "52-no-key-reading-not-available");
  await page.fill("#licenceNumber", "9871/PWR");
  await submit(page).click();
  await expect(result(page)).toBeVisible();
  const made = await result(page).getAttribute("data-took-ms");
  await page.goto(`${NO_KEY}/sign-in`);
  await page.fill("#signInName", E2E.admin.name);
  await page.fill("#password", E2E.admin.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByTestId("signed-in-as")).toContainText(E2E.admin.name);
  await page.getByRole("link", { name: "Picture reading" }).click();
  await expect(page.getByTestId("reader-state")).toBeVisible();
  const state = { ready: (await page.getByTestId("reader-ready").innerText()).trim(), key: (await page.getByTestId("reader-key").innerText()).trim(), problem: (await page.getByTestId("reader-problem").innerText()).trim() };
  const rows = await page.getByTestId("reader-log-row").evaluateAll((els) => els.map((e) => (e as HTMLElement).innerText.replace(/\s+/g, " ").trim()));
  await shot(page, "53-admin-picture-reading-no-key");
  t.actual(`message after ${read.ms} ms (${read.outcome}): "${read.text}" | name kept: ${kept} | check made: ${made !== null} | admin page: pictures can be read: ${state.ready}; key: ${state.key}; "${state.problem}" | record: ${rows.join(" || ")}`);
  expect(read.outcome).toBe("not_configured");
  expect(read.text).toBe("Reading pictures is not available on this site at present. Fill in the form yourself. What you have typed is still there.");
  expect(read.ms).toBeLessThan(5000);
  expect(kept).toBe("Zarfin Gulf Overseas Services");
  expect(made).not.toBeNull();
  expect(state).toMatchObject({ ready: "No", key: "not set" });
  expect(state.problem).toMatch(/AI_API_KEY is not set/);
  expect(rows[0]).toMatch(/Not set up/);
  expect(rows[0]).toMatch(/AI_API_KEY is not set/);
});

const BAD_FILES: [string, { name: string; mimeType: string; buffer: Buffer }, RegExp][] = [
  ["a text file named offer.png", asFile(Buffer.from("Driver needed. 100% visa guarantee."), "offer.png", "image/png"), /not a JPEG, PNG or WebP picture/],
  ["a PDF file", asFile(Buffer.from("%PDF-1.7\n1 0 obj\n<< >>\nendobj\n%%EOF"), "offer.pdf", "application/pdf"), /not a JPEG, PNG or WebP picture/],
  ["a GIF picture", asFile(Buffer.concat([Buffer.from("GIF89a"), Buffer.from([16, 0, 12, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255, 0x3b])]), "offer.gif", "image/gif"), /not a JPEG, PNG or WebP picture/],
  ["an empty file", asFile(Buffer.alloc(0), "empty.png", "image/png"), /empty/],
  ["a PNG cut off in the middle", asFile(makePng(300, 200).subarray(0, 150), "cut.png", "image/png"), /damaged or not complete/],
  ["a file of 4.2 MB that is not a picture", asFile(Buffer.alloc(4_400_000, 65), "big.jpg", "image/jpeg"), /too large.*4 MB/],
];
ptc({ id: "AT3-05", req: ["FR-34", "NFR-08"], level: "Release", technique: "Equivalence partitioning", title: "files that are not an acceptable picture: a clear message each time, nothing lost, and the next good picture is taken", input: `visitor types the job "Welder"; then tries, one after the other: ${BAD_FILES.map((b) => b[0]).join("; ")}; then a JPEG and a WebP picture`, expected: "each of the 6 gets its own plain message that says what is wrong and what to do; no picture is listed; the page does not break; the typed job is still there after every try; the JPEG and the WebP are then taken and listed" }, async ({ page, t }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto("/");
  await page.fill("#jobTitle", "Welder");
  const got: string[] = [];
  let right = 0, keptEvery = true;
  for (const [name, f, want] of BAD_FILES) {
    const r = await readPicture(page, f);
    const listed = await page.getByTestId("upload-item").count();
    if (want.test(r.text) && listed === 0 && /fill in the form yourself/i.test(r.text)) right++;
    if ((await page.locator("#jobTitle").inputValue()) !== "Welder") keptEvery = false;
    got.push(`${name}: "${r.text}"`);
    if (name === "a text file named offer.png") await shot(page, "54-wrong-file-clear-message");
  }
  const a = await readPicture(page, asFile(JPEG_16x12, "offer.jpg", "image/jpeg"));
  const b = await readPicture(page, asFile(WEBP_LOSSY_16x12, "offer.webp", "image/webp"));
  const listed = await page.getByTestId("upload-item").count();
  t.actual(`${right} of ${BAD_FILES.length} refused with the right message and nothing listed | typed job kept every time: ${keptEvery} | script errors on the page: ${errors.length} | then JPEG: ${a.outcome}, WebP: ${b.outcome}, pictures listed: ${listed} || ${got.join(" || ")}`);
  expect(right).toBe(BAD_FILES.length);
  expect(keptEvery).toBe(true);
  expect(errors).toEqual([]);
  expect([a.outcome, b.outcome, listed]).toEqual(["nothing_read", "nothing_read", 2]);
});

ptc({ id: "AT3-06", req: ["FR-36"], level: "Release", technique: "State transition", title: "the server refuses a check whose details were read from a picture and not confirmed, even when the button of the page is forced", input: `visitor uploads a picture that is read; the "Check this offer" button is switched on by force in the browser (as a changed page or a hand-made request would do) and pressed without the tick; then the box is ticked and the button pressed again`, expected: `first: no result; the message "Details in this form were read from your picture. Check every box against the picture, then tick the box to confirm. The check was not made."; the boxes still hold the values and the picture is still listed; second: the result is shown` }, async ({ page, t }) => {
  await page.goto("/");
  await readPicture(page, pictureThatReads(AGENT_OFFER), "chat_screenshot");
  await submit(page).evaluate((b) => { (b as HTMLButtonElement).disabled = false; });
  await submit(page).click();
  const error = page.getByTestId("confirm-error");
  await expect(error).toBeVisible();
  const message = (await error.innerText()).trim();
  const results = await result(page).count();
  const values = await formValues(page);
  const listed = await page.getByTestId("upload-item").count();
  await page.getByTestId("confirm-part").scrollIntoViewIfNeeded();
  await shot(page, "55-check-refused-until-confirmed");
  await page.locator("#confirmRead").check();
  await submit(page).click();
  await expect(result(page)).toBeVisible();
  t.actual(`forced press without the tick: "${message}"; results shown: ${results}; agent name still "${values.agentName}", words still there: ${values.offerText === AGENT_OFFER.offerText}; pictures listed: ${listed} | with the tick: result shown`);
  expect(message).toBe("Details in this form were read from your picture. Check every box against the picture, then tick the box to confirm. The check was not made.");
  expect(results).toBe(0);
  expect(values).toEqual(AGENT_OFFER);
  expect(listed).toBe(1);
});

ptc({ id: "AT3-07", req: ["FR-36", "FR-35", "FR-34"], level: "Release", technique: "Decision table", title: "what the person typed is never overwritten by a picture; a picture can be removed", input: `visitor types the agent name "My Own Words Agency" and the amount 111, and chooses "Direct from the employer"; then uploads the picture of the complete agent offer; then removes the picture`, expected: `the two typed boxes and the chosen kind of offer keep the person's values and are not marked; the 9 empty boxes are filled and marked; after "Remove" the picture is gone from the list and from the server (asking for it gives "not found"), the boxes are unchanged and no confirmation is asked any more` }, async ({ page, t }) => {
  await page.goto("/");
  await page.fill("#agentName", "My Own Words Agency");
  await page.fill("#amountAsked", "111");
  await page.getByLabel("Direct from the employer").check();
  await readPicture(page, pictureThatReads(AGENT_OFFER));
  const values = await formValues(page);
  const marked = await marks(page);
  const src = await page.getByTestId("upload-item").locator("img").getAttribute("src");
  const before = (await page.request.get(src!)).status();
  await page.getByTestId("upload-item").getByRole("button", { name: /Remove/ }).click(); // narrowed in the fix round: the new list "Your stored pictures" has Remove buttons too
  await expect(page.getByTestId("upload-item")).toHaveCount(0);
  const after = (await page.request.get(src!)).status();
  const valuesAfter = await formValues(page);
  const confirmAsked = await page.getByTestId("confirm-part").count();
  t.actual(`typed boxes after the read: ${values.agentName}, ${values.amountAsked}, kind ${values.offerType} | marked: ${marked.length} (${marked.join(", ")}) | the picture for its owner: ${before} before, ${after} after "Remove" | boxes changed by the removal: ${JSON.stringify(values) !== JSON.stringify(valuesAfter)} | confirmation asked after removal: ${confirmAsked === 1}`);
  expect([values.agentName, values.amountAsked, values.offerType]).toEqual(["My Own Words Agency", "111", "direct"]);
  expect(marked.sort()).toEqual(Object.keys(AGENT_OFFER).filter((k) => !["agentName", "amountAsked", "offerType"].includes(k)).sort());
  expect([before, after]).toEqual([200, 404]);
  expect(valuesAfter).toEqual(values);
  expect(confirmAsked).toBe(0);
});

ptc({ id: "AT3-08", req: ["NFR-15", "FR-34", "FR-36"], level: "Release", technique: "Guideline-based", title: "the whole upload path by keyboard alone", input: "visitor; the picture is put in the file box (a file cannot be typed); from there only Tab, Shift+Tab, arrow keys, Space and Enter are used: choose the kind, press \"Read this picture\", move to the confirm box, tick it, press \"Check this offer\"", expected: "every control of the upload part is reached with Tab in the order of the screen and shows a focus ring; after the read the message has the focus (so a screen reader says it); the result is shown" }, async ({ page, t }) => {
  await page.goto("/");
  await page.setInputFiles("#offerPicture", pictureThatReads(AGENT_OFFER));
  await page.getByLabel("Advertisement", { exact: true }).focus();
  await page.keyboard.press("ArrowDown"); // to "Screenshot of a chat or message"
  const kind = await page.getByLabel("Screenshot of a chat or message").isChecked();
  const order: string[] = [];
  const focused = () => page.evaluate(() => { const e = document.activeElement as HTMLElement; const s = getComputedStyle(e); return `${e.id || e.getAttribute("data-testid") || e.tagName.toLowerCase()}|${s.outlineStyle !== "none" && parseFloat(s.outlineWidth) >= 2}`; });
  await page.keyboard.press("Tab"); order.push(await focused());
  await page.keyboard.press("Tab"); order.push(await focused());
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("upload-message")).toBeVisible();
  const messageHasFocus = await page.evaluate(() => document.activeElement?.getAttribute("data-testid") === "upload-message");
  await page.locator("#permissionNumber").focus();
  for (let i = 0; i < 12; i++) { await page.keyboard.press("Tab"); const f = await focused(); order.push(f); if (f.startsWith("confirmRead")) break; }
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab"); order.push(await focused());
  await page.keyboard.press("Enter");
  await expect(result(page)).toBeVisible();
  t.actual(`kind chosen with the arrow key: ${kind} | focus went to: ${order.map((o) => o.split("|")[0]).join(" > ")} | every one with a focus ring: ${order.every((o) => o.endsWith("true"))} | message focused after the read: ${messageHasFocus} | result shown`);
  expect(kind).toBe(true);
  expect(order.slice(0, 2).map((o) => o.split("|")[0])).toEqual(["offerPicture", "read-picture"]);
  expect(order.map((o) => o.split("|")[0])).toContain("confirmRead");
  expect(order[order.length - 1].split("|")[0]).toBe("check-button");
  expect(order.every((o) => o.endsWith("true"))).toBe(true);
  expect(messageHasFocus).toBe(true);
});

ptc({ id: "ST-15", req: ["NFR-13", "NFR-12", "FR-34"], level: "System", technique: "Decision table", title: "a picture is given to the browser that uploaded it and to nobody else; no screen or address lists pictures", input: "browser A (a visitor) uploads a picture. Its address is then asked for by: A; a second browser with no cookies; a second browser of a visitor who uploaded a picture of their own; a signed-in worker; the signed-in admin. Also asked for: the address with its last letter changed, the list address /api/offer-upload, and /admin/uploads; the admin's menu is read", expected: "A: 200 with the picture, marked private and not to be stored; every other one: 404 with the same short answer; changed address: 404; the list address has no GET (405); /admin/uploads: 404; the admin's menu has no entry for workers' pictures" }, async ({ page, t }) => {
  const worker = { name: "0391 5550101", password: "inc3-worker-pass-1" };
  await page.goto("/");
  await readPicture(page, pictureThatReads(AGENT_OFFER));
  const src = (await page.getByTestId("upload-item").locator("img").getAttribute("src"))!;
  const mine = await page.request.get(src);
  const headers = mine.headers();
  const browser = page.context().browser()!;
  const got: string[] = [`A: ${mine.status()} ${headers["content-type"]}, ${headers["cache-control"]}`];
  const ask = async (name: string, prepare: (p: Page) => Promise<void>) => {
    const ctx = await browser.newContext({ baseURL: new URL(page.url()).origin });
    const p = await ctx.newPage();
    await prepare(p);
    const r = await p.request.get(src);
    got.push(`${name}: ${r.status()} ${(await r.text()).slice(0, 40)}`);
    await ctx.close();
    return r.status();
  };
  const statuses = [
    await ask("no cookies", async () => {}),
    await ask("another visitor with a picture of their own", async (p) => { await p.goto("/"); await readPicture(p, pictureWithNothing()); }),
    await ask("signed-in worker", async (p) => { await signUp(p, worker); await expect(p.getByTestId("signed-in-as")).toContainText("Worker / family"); }),
    await ask("signed-in admin", async (p) => { await signIn(p, E2E.admin); }),
  ];
  const changed = (await page.request.get(src.slice(0, -1) + (src.endsWith("A") ? "B" : "A"))).status();
  // Changed in the fix round after the live test (problem 1): the list address now gives the asker's OWN unsaved pictures, so that they can be removed; before, it gave 405.
  const listOf = async (p: Page) => { const r = await p.request.get("/api/offer-upload"); const j = (await r.json()) as { uploads: { publicId: string }[] }; return `${r.status()}:${j.uploads.map((u) => (src.endsWith(u.publicId) ? "A's" : "other")).join(",") || "none"}`; };
  const list = await listOf(page);
  const strangerCtx = await browser.newContext({ baseURL: new URL(page.url()).origin });
  const strangerList = await listOf(await strangerCtx.newPage());
  await strangerCtx.close();
  await signIn(page, E2E.admin);
  const adminUploads = (await page.request.get("/admin/uploads")).status();
  const stillNot = (await page.request.get(src)).status(); // the same browser, now signed in as the admin, still holds A's cookie: the picture is A's browser's, so it is given
  const menu = await page.locator("header nav a").allInnerTexts();
  await signOut(page);
  t.actual(`${got.join(" | ")} | changed address: ${changed} | list address: A gets ${list}, a browser with no cookies gets ${strangerList} | /admin/uploads: ${adminUploads} | admin's menu: ${menu.join(", ")} | (browser A itself after signing in as the admin: ${stillNot})`);
  expect(mine.status()).toBe(200);
  expect(headers["content-type"]).toBe("image/png");
  expect(headers["cache-control"]).toMatch(/private/);
  expect(headers["cache-control"]).toMatch(/no-store/);
  expect(headers["x-content-type-options"]).toBe("nosniff");
  expect(statuses).toEqual([404, 404, 404, 404]);
  expect([changed, adminUploads]).toEqual([404, 404]);
  expect([list, strangerList]).toEqual(["200:A's", "200:none"]);
  expect(menu.some((m) => /picture/i.test(m) && !/Picture reading/.test(m))).toBe(false);
  // "My cases" (added with saved cases) is the signed-in person's own list, also for an admin; it is not a list of other people's cases.
  expect(menu.some((m) => m.trim() !== "My cases" && /uploads? of|workers'|cases/i.test(m))).toBe(false);
});

ptc({ id: "ST-16", req: ["FR-35", "FR-38", "NFR-12"], level: "System", technique: "Use-case / scenario", title: "the reading service fails: the worker gets a plain message, the admin sees what the service said, and nobody else sees that record", input: "visitor uploads a picture for which the stand-in service answers with an error; then the admin opens \"Picture reading\"; then a visitor and a signed-in worker ask for that page", expected: `visitor: "The picture could not be read at present. Fill in the form yourself. What you have typed is still there." within 5 seconds, with no name of a service and no technical words; admin: a row "The service refused or failed" with the service's own words; the page shows no key; visitor: sent to sign in; worker: "admins only"` }, async ({ page, t }) => {
  await page.goto("/");
  const read = await readPicture(page, pictureServiceFails());
  await signIn(page, E2E.admin);
  await page.goto("/admin/reader");
  const row = (await page.getByTestId("reader-log-row").first().innerText()).replace(/\s+/g, " ").trim();
  const body = await page.locator("main").innerText();
  await shot(page, "56-admin-picture-reading-latest-reads");
  await signOut(page);
  await page.goto("/admin/reader");
  const visitorAt = new URL(page.url()).pathname;
  const worker = { name: "0391 5550102", password: "inc3-worker-pass-2" };
  await signUp(page, worker);
  await expect(page.getByTestId("signed-in-as")).toContainText("Worker / family");
  await page.goto("/admin/reader");
  const refused = (await page.getByTestId("refused").innerText()).replace(/\s+/g, " ").trim();
  const workerMenu = await page.locator("header nav a").allInnerTexts();
  await signOut(page);
  t.actual(`visitor after ${read.ms} ms: "${read.text}" | admin's newest row: ${row} | visitor asking for the page is sent to ${visitorAt} | worker: "${refused}"; worker's menu: ${workerMenu.join(", ")}`);
  expect(read.outcome).toBe("service_error");
  expect(read.text).toBe("The picture could not be read at present. Fill in the form yourself. What you have typed is still there.");
  expect(read.ms).toBeLessThan(5000);
  expect(row).toMatch(/The service refused or failed/);
  expect(row).toMatch(/error 503/);
  expect(body).not.toMatch(/AQ\.|AIza|sk-/);
  expect(visitorAt).toBe("/sign-in");
  expect(refused).toMatch(/admins only/);
  expect(workerMenu).not.toContain("Picture reading");
});

ptc({ id: "ST-17", req: ["NFR-07", "FR-38", "FR-35"], level: "System", technique: "Boundary value analysis", title: "a reading service that does not answer: the worker can stop and go on by hand at once; left alone, the read is stopped at the time limit", input: "visitor types the job \"Mason\"; uploads a picture for which the stand-in service never answers. First try: types in the form while it reads, then presses \"Stop reading and fill in the form myself\" after 1 second. Second try: waits", expected: "while reading, the boxes of the form can be typed in; first try: the form is free again in under 5 seconds from the upload, with what was typed kept; second try: the message \"Reading the picture took too long, so it was stopped.\" comes at the stored time limit (12 seconds, give or take 2), and the form is free again" }, async ({ page, t }) => {
  await page.goto("/");
  await page.fill("#jobTitle", "Mason");
  await page.setInputFiles("#offerPicture", pictureNoAnswer());
  const t0 = Date.now();
  await page.getByTestId("read-picture").click();
  await expect(page.getByTestId("reading-now")).toBeVisible();
  await page.fill("#destinationCountry", "Oman"); // typing goes on while the picture is being read
  await page.waitForTimeout(1000);
  await page.getByTestId("stop-reading").click();
  await expect(page.getByTestId("upload-message")).toHaveAttribute("data-outcome", "stopped");
  await expect(submit(page)).toBeEnabled();
  const freeAfter = Date.now() - t0;
  const stopped = (await page.getByTestId("upload-message").innerText()).trim();
  const kept = [await page.locator("#jobTitle").inputValue(), await page.locator("#destinationCountry").inputValue()];
  await page.setInputFiles("#offerPicture", pictureNoAnswer());
  const t1 = Date.now();
  await page.getByTestId("read-picture").click();
  await expect(page.getByTestId("upload-message")).toHaveAttribute("data-outcome", "timeout", { timeout: 30_000 });
  const limitAt = Date.now() - t1;
  const late = (await page.getByTestId("upload-message").innerText()).trim();
  await expect(submit(page)).toBeEnabled();
  t.actual(`first try: form free again ${freeAfter} ms after the upload; message "${stopped}"; typed boxes: ${kept.join(", ")} | second try: message after ${limitAt} ms: "${late}"`);
  expect(freeAfter).toBeLessThan(5000);
  expect(kept).toEqual(["Mason", "Oman"]);
  expect(late).toMatch(/^Reading the picture took too long, so it was stopped\. Fill in the form yourself\./);
  expect(limitAt).toBeGreaterThanOrEqual(11_500);
  expect(limitAt).toBeLessThan(14_000);
});

ptc({ id: "ST-18", req: ["FR-34", "FR-35", "NFR-08"], level: "System", technique: "Boundary value analysis", title: "a large picture is made smaller in the browser before it is sent; the server holds the limits by itself for a request that does not come through the page", input: "(a) through the page: a real PNG of 2400 x 1800 dots; (b) sent straight to the server, as a hand-made request: a real PNG of 1601 x 10 dots; a real PNG of 4 MB and 1 byte; a good PNG with the kind \"passport\"; a good PNG said to come from another site (Origin: https://example.org); a request with no picture", expected: "(a) taken; the stored picture is a JPEG of 1600 x 1200; (b) each refused with a plain message (too big; too large; choose what the picture shows; did not come from this site; no picture was sent), status 400 or 403, never 500" }, async ({ page, t }) => {
  await page.goto("/");
  const a = await readPicture(page, asFile(makePng(2400, 1800, { rgb: [200, 220, 240] }), "large.png"));
  const src = (await page.getByTestId("upload-item").locator("img").getAttribute("src"))!;
  const stored = await page.evaluate(async (u) => { const r = await fetch(u); const b = await r.blob(); const i = await createImageBitmap(b); return `${r.headers.get("content-type")} ${i.width} x ${i.height}`; }, src);
  const post = async (name: string, buffer: Buffer | null, kind: string, headers: Record<string, string> = {}) => {
    const r = await page.request.post("/api/offer-upload", { multipart: { kind, ...(buffer ? { picture: { name: "p.png", mimeType: "image/png", buffer } } : {}) }, headers });
    const j = await r.json().catch(() => ({ message: "(no JSON)" }));
    return `${name}: ${r.status()} "${j.message}"`;
  };
  const exact = (n: number) => { const base = makePng(8, 8).length + 12 + 8; return makePng(8, 8, { note: "x".repeat(n - base) }); };
  const big = exact(4 * 1024 * 1024 + 1);
  const got = [
    await post("1601 x 10", makePng(1601, 10), "advertisement"),
    await post(`${big.length} bytes`, big, "advertisement"),
    await post("kind passport", makePng(20, 20), "passport"),
    await post("from another site", makePng(20, 20), "advertisement", { origin: "https://example.org" }),
    await post("no picture", null, "advertisement"),
  ];
  t.actual(`(a) ${a.outcome}; stored: ${stored} | (b) ${got.join(" | ")}`);
  expect(stored).toBe("image/jpeg 1600 x 1200");
  expect(got[0]).toMatch(/: 400 "This picture is too big \(1601 by 10/);
  expect(got[1]).toMatch(/: 400 "This picture is too large/);
  expect(got[2]).toMatch(/: 400 "Choose what the picture shows/);
  expect(got[3]).toMatch(/: 403 "Refused: the upload did not come from this site/);
  expect(got[4]).toMatch(/: 400 "No picture was sent/);
});

const TYPED: [string, string, string[], string][] = [
  ["a phrase inside a longer word is not a match", "We give guidance and a noninterviewing desk job. Unlimited seatsale tomorrow.", [], "none found"],
  ["capitals, extra spaces and signs make no difference", "NO   INTERVIEW!!!  ... 100 % VISA-GUARANTEE", ["wording.no_process", "wording.promise"], "2 reasons"],
  ["100 percent written three ways", "100 percent visa guarantee", ["wording.promise"], "1 reason"],
  ["Roman Urdu with another common spelling", "Visa pakka hy, jaldi karain", ["wording.promise", "wording.pressure"], "2 reasons"],
  ["plain words with no warning phrase", "Interview on Monday at the office. Bring your passport copy.", [], "none found"],
];
ptc({ id: "ST-19", req: ["FR-39", "FR-37", "NFR-20"], level: "System", technique: "Decision table", title: "words typed by hand (no picture) are compared with the stored phrases, for an offer through an agent and a direct offer; the system's own words blame nobody", input: TYPED.map(([n, text]) => `${n}: "${text}"`).join(" | ") + " — each typed once as a direct offer; the second also as an offer through an agent", expected: `${TYPED.map(([n, , codes]) => `${n}: ${codes.length ? codes.join(" + ") : "the finding \"none of the stored warning phrases was found\""}`).join(" | ")}; in every result the system's own words (outside the quoted words of the offer) hold none of: safe, guarantee, fraud, scam, criminal, cheat, genuine` }, async ({ page, t }) => {
  const out: string[] = [];
  const texts: string[] = [];
  const run = async (text: string, direct: boolean) => {
    await page.goto("/");
    if (direct) await page.getByLabel("Direct from the employer").check(); else await page.fill("#agentName", "Zarfin Gulf Overseas Services");
    await page.fill("#offerText", text);
    await submit(page).click();
    await expect(result(page)).toBeVisible();
    // The result repeats the words the person typed (so they can see what was checked); those are theirs, not the system's.
    texts.push((await result(page).innerText()).replace(/\s+/g, " ").split(text.replace(/\s+/g, " ").trim()).join(""));
    return page.getByTestId("finding").evaluateAll((els) => els.map((e) => e.getAttribute("data-code")!).filter((c) => c.startsWith("wording.")));
  };
  for (const [name, text, want] of TYPED) {
    const codes = await run(text, true);
    out.push(`${name}: ${codes.join(", ")}`);
    expect([...codes].sort()).toEqual(want.length ? [...want].sort() : ["wording.none_found"]);
  }
  const viaAgent = await run(TYPED[1][1], false);
  await expect(finding(page, "wording.promise")).toBeVisible();
  const bad = texts.map((x) => FORBIDDEN.exec(ownWords(x))?.[0]).filter(Boolean);
  t.actual(`${out.join(" | ")} | through an agent: ${viaAgent.join(", ")} | forbidden words in the system's own words of ${texts.length} results: ${bad.length ? bad.join(", ") : "none"}`);
  expect([...viaAgent].sort()).toEqual(["wording.no_process", "wording.promise"]);
  expect(bad).toEqual([]);
});

ptc({ id: "ST-20", req: ["NFR-20", "NFR-19"], level: "System", technique: "Inspection", title: "wording of the new screens of Increment 3", input: "the visible text of: the upload part of the offer form before and after a read, the messages for a picture not read, and the admin's page \"Picture reading\"", expected: "none uses the words safe, guaranteed or genuine, or calls anyone a criminal, a fraud or a cheat; none names an assistant product; the words \"outside AI service\" appear only in the notice before the upload and on the admin's page, as the owner ordered" }, async ({ page, t }) => {
  const WORDS = /\bsafe\b|guarante|\bgenuine\b|\bfraud|\bcriminal|\bscam|\bcheat|\bGPT\b|\bLLM\b|\bMuse\b|chatbot|assistant/i;
  const texts: [string, string][] = [];
  await page.goto("/");
  texts.push(["upload part", await page.getByTestId("upload-part").innerText()]);
  await readPicture(page, pictureThatReads({ jobTitle: "Cook", destinationCountry: "Qatar" }));
  texts.push(["form after a read", await page.locator("form[aria-label='Offer details']").innerText()]);
  await page.goto("/");
  await readPicture(page, pictureWithNothing());
  texts.push(["picture not read", await page.getByTestId("upload-part").innerText()]);
  await signIn(page, E2E.admin);
  await page.goto("/admin/reader");
  texts.push(["admin: Picture reading", await page.locator("main").innerText()]);
  await signOut(page);
  const bad = texts.filter(([, x]) => WORDS.test(x)).map(([n, x]) => `${n}: "${x.match(WORDS)![0]}"`);
  const ai = texts.map(([n, x]) => `${n}: ${(x.match(/\bAI\b/g) ?? []).length}`);
  t.actual(`${texts.length} texts read; with a forbidden word: ${bad.length ? bad.join("; ") : "none"}; times the word AI is used: ${ai.join(", ")}`);
  expect(bad).toEqual([]);
  expect((texts[0][1].match(/\bAI\b/g) ?? []).length).toBe(1);
});

ptc({ id: "NS3-01", req: ["NFR-02"], level: "NFR", technique: "Performance measurement", title: "time from pressing \"Read this picture\" to the filled form — measured with the stand-in reader, so it is this system's own part only", input: "10 uploads of a PNG of 640 x 420 dots, one after the other, each as a new visitor, each read by the stand-in reader (which answers at once); then one upload for which the stand-in waits 3 seconds, as a real service might", expected: "every one of the 10 under 3 seconds (this system's own share of the 15 seconds of NFR-02); the slow one about 3 seconds more than the others. NOT a measurement of NFR-02 against a real service: no real service was called" }, async ({ page, t }) => {
  const times: number[] = [];
  for (let i = 0; i < 10; i++) {
    await page.context().clearCookies(); // each upload as a new visitor: one browser may hold 6 pictures at most
    await page.goto("/");
    const r = await readPicture(page, pictureThatReads(AGENT_OFFER));
    expect(r.outcome).toBe("filled");
    await expect(page.locator("#agentName")).toHaveValue(AGENT_OFFER.agentName);
    times.push(r.ms);
  }
  await page.context().clearCookies();
  await page.goto("/");
  const slow = await readPicture(page, pictureSlow(3000, AGENT_OFFER));
  const sorted = [...times].sort((a, b) => a - b);
  t.actual(`stand-in reader, 10 uploads: fastest ${sorted[0]} ms, median ${Math.round((sorted[4] + sorted[5]) / 2)} ms, slowest ${sorted[9]} ms (all: ${times.join(", ")}); with a reader that takes 3000 ms: ${slow.ms} ms. This is the time of this system's own steps (send, check, store, fill the form) on the test machine with the local test database. The time of a real AI service is not in it and was not measured.`);
  expect(sorted[9]).toBeLessThan(3000);
  expect(slow.outcome).toBe("filled");
  expect(slow.ms).toBeGreaterThanOrEqual(3000);
  expect(slow.ms).toBeLessThan(6000);
}, "nfr-system");

ptc({ id: "NS3-02", req: ["NFR-07"], level: "NFR", technique: "Performance measurement", title: "time until the worker is told to fill in the form by hand when the reading service is not there or fails", input: "5 uploads each, every one as a new visitor: on the site with no key; on the main test site with a stand-in service that answers with an error; with a picture in which nothing is read. Time from pressing \"Read this picture\" to the message. The manual form itself is on the screen and open the whole time", expected: "all 15 under 5 seconds (NFR-07)" }, async ({ page, t }) => {
  const run = async (base: string, f: () => { name: string; mimeType: string; buffer: Buffer }, want: string) => {
    const ms: number[] = [];
    for (let i = 0; i < 5; i++) { await page.context().clearCookies(); await page.goto(`${base}/`); const r = await readPicture(page, f()); expect(r.outcome).toBe(want); await expect(page.locator("#agentName")).toBeEditable(); ms.push(r.ms); }
    return ms;
  };
  const noKey = await run(NO_KEY, () => pictureThatReads(AGENT_OFFER), "not_configured");
  const fails = await run("", pictureServiceFails, "service_error");
  const nothing = await run("", pictureWithNothing, "nothing_read");
  const all = [...noKey, ...fails, ...nothing];
  t.actual(`no key: ${noKey.join(", ")} ms | service fails: ${fails.join(", ")} ms | nothing read: ${nothing.join(", ")} ms | slowest of 15: ${Math.max(...all)} ms. A service that does not answer at all is stopped at the stored time limit of 12 seconds (case ST-17); during that time the form stays open and the worker can stop the read.`);
  expect(Math.max(...all)).toBeLessThan(5000);
}, "nfr-system");

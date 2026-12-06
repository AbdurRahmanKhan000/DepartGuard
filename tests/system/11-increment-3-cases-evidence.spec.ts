/**
 * Increment 3, second part, in a real browser: saving a checked offer as a case, "My cases", a stored
 * case, deleting a case, deleting the account, the evidence pack (a PDF that is downloaded and read
 * back here) and the complaint drafts with copy and download. No outside service is called.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { E2E } from "../support/e2eAccounts";
import { check, shot, signIn, signOut, signUp, today, upload, verdict, type OfferInput } from "../support/e2e";
import { specialPage } from "../support/fixtureSet";
import { specialJobsPage } from "../support/syntheticJobs";
import { pictureWithNothing, readPicture } from "../support/e2eUploads";
import { formatDate } from "../../src/domain/dates";
import { ptc } from "../support/ptc";

test.describe.configure({ mode: "serial" });

const FORBIDDEN = /\b(safe|safely|guarantee\w*|fraud\w*|scam\w*|criminal\w*|cheat\w*|genuine)\b/i;
const ownWords = (s: string) => s.replace(/"[^"]*"/g, '""');
const A = { name: "case.worker.a@departguard.test", password: "case-worker-a-pass-1" };
const B = { name: "case.worker.b@departguard.test", password: "case-worker-b-pass-1" };
const GONE = { name: "leaving.worker@departguard.test", password: "leaving-worker-pass-1" };
const DANGER: OfferInput = { agentName: "Kestrel Dune Travels", phone: "0399-1234567", officeCity: "Peshawar", destinationCountry: "Saudi Arabia", jobTitle: "Driver", promisedSalary: "2500", amountAsked: "350000", paymentRoute: "Cash without a receipt", district: "Peshawar", offerText: "100% visa guarantee. Pay today, seats are limited." };
const CAUTION: OfferInput = { licenceNumber: "9001/PWR", agentName: "Northgate Falcon Overseas Services", phone: "091-9000111", officeCity: "Peshawar", destinationCountry: "Saudi Arabia", jobTitle: "Truck Driver", promisedSalary: "1500", amountAsked: "60000", paymentRoute: "Bank account in the company's name", permissionNumber: "7700001", district: "Peshawar" };
const CLEAN: OfferInput = { ...CAUTION, amountAsked: "22200" };
const DIRECT: OfferInput = { offerType: "direct", destinationCountry: "Qatar", jobTitle: "Cook", amountAsked: "9200", paymentRoute: "Bank account in the company's name", district: "Peshawar" };
const OUT = path.join("reports", "evidence");
const squash = (s: string) => s.replace(/\s+/g, " ").trim();
const caseIdOf = (url: string) => /\/cases\/([A-Za-z0-9_-]{16,})/.exec(url)![1];
const ids: { danger?: string; caution?: string; picture?: string } = {};

/** Signs in; when the account does not exist yet (this file run by itself), it is created. */
async function enter(page: Page, who: { name: string; password: string }) {
  await page.goto("/sign-in");
  await page.fill("#signInName", who.name);
  await page.fill("#password", who.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await Promise.race([page.getByTestId("signed-in-as").waitFor(), page.getByTestId("sign-in-error").waitFor()]);
  if (await page.getByTestId("sign-in-error").isVisible().catch(() => false)) { await signUp(page, who); await expect(page.getByTestId("signed-in-as")).toContainText(who.name); }
}
async function save(page: Page) {
  await page.getByTestId("save-case").click();
  const m = page.getByTestId("save-message");
  await expect(m).toBeVisible();
  return { text: squash(await m.innerText()), already: (await m.getAttribute("data-already")) === "yes" };
}
/** Downloads through the control, saves the file under reports/evidence and reads the PDF back with the poppler tools. */
async function downloadPack(page: Page, name: string) {
  fs.mkdirSync(OUT, { recursive: true });
  const started = Date.now();
  const [d] = await Promise.all([page.waitForEvent("download"), page.getByTestId("get-pack").click()]);
  const file = path.join(OUT, `${name}.pdf`);
  await d.saveAs(file);
  const ms = Date.now() - started;
  const bytes = fs.readFileSync(file);
  const text = squash(execFileSync("pdftotext", ["-layout", file, "-"], { encoding: "utf8" }));
  const info = execFileSync("pdfinfo", [file], { encoding: "utf8" });
  const images = execFileSync("pdfimages", ["-list", file], { encoding: "utf8" }).split("\n").filter((l) => /\bimage\b/.test(l)).length;
  return { file, suggested: d.suggestedFilename(), bytes, text, pages: Number(/Pages:\s+(\d+)/.exec(info)![1]), images, ms, head: bytes.subarray(0, 5).toString("latin1"), tail: bytes.subarray(-8).toString("latin1") };
}
async function makeDraft(page: Page) {
  await page.getByTestId("get-draft").click();
  await Promise.race([page.getByTestId("draft").waitFor(), page.getByTestId("no-draft").waitFor()]);
}

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage();
  await signIn(page, E2E.admin);
  await upload(page, [specialPage(), specialJobsPage()], today());
  await page.close();
});

ptc({ id: "AT3-10", req: ["FR-44", "FR-45", "FR-34"], level: "Release", technique: "Use-case / scenario", title: "a signed-in worker checks an offer with a picture, saves it as a case, finds it under My cases and opens the stored result", input: `a new worker account; the offer ${JSON.stringify(DANGER)} with one picture (a screenshot of a chat); "Save this as a case"; then "My cases"; then "Open"; then the same offer is saved a second time`, expected: "\"Saved as a case.\" with a link; My cases lists it with Danger, today's date, the agent name, job and country and \"1 picture\"; the opened case shows the same verdict and reasons as the result did, the note that it is the stored result of that date and may have changed since, and the picture; saving again says it was already saved and makes no second case" }, async ({ page, t }) => {
  await enter(page, A);
  await page.goto("/");
  await readPicture(page, pictureWithNothing(), "chat_screenshot");
  for (const [k, v] of Object.entries(DANGER)) { if (["paymentRoute", "district"].includes(k)) await page.selectOption(`#${k}`, { label: v as string }); else await page.fill(`#${k}`, v as string); }
  await page.getByTestId("check-button").click();
  const shown = await verdict(page);
  await page.getByTestId("result-actions").scrollIntoViewIfNeeded();
  await shot(page, "62-result-with-save-pack-and-draft");
  const first = await save(page);
  await page.getByTestId("save-part").scrollIntoViewIfNeeded();
  await shot(page, "63-saved-as-a-case");
  const again = await (async () => { await page.getByTestId("check-button").click(); await expect(page.getByTestId("save-case")).toBeVisible(); return save(page); })();
  await page.getByTestId("nav-cases").click();
  await expect(page.getByTestId("case-list")).toBeVisible();
  const items = page.getByTestId("case-item");
  const row = squash(await items.first().innerText());
  const count = await items.count();
  await shot(page, "64-my-cases");
  await items.first().getByTestId("open-case").click();
  await expect(page.getByTestId("stored-note")).toBeVisible();
  ids.danger = caseIdOf(page.url());
  const stored = await verdict(page);
  const note = squash(await page.getByTestId("stored-note").innerText());
  const pictures = await page.getByTestId("case-pictures").locator("img").count();
  const loaded = await page.getByTestId("case-pictures").locator("img").first().evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0);
  ids.picture = /offer-upload\/([A-Za-z0-9_-]+)/.exec((await page.getByTestId("case-pictures").locator("img").first().getAttribute("src"))!)![1];
  await shot(page, "65-stored-case");
  t.actual(`result: ${shown.label}, ${shown.reasons.length} reasons | first save: "${first.text}" | second save: "${again.text}" | My cases: ${count} case: "${row}" | stored case: ${stored.label}, reasons the same as shown: ${JSON.stringify(stored.reasons) === JSON.stringify(shown.reasons)}; note: "${note}"; pictures ${pictures}, picture drawn ${loaded}`);
  expect(shown.label).toBe("Danger");
  expect(first.text).toContain("Saved as a case.");
  expect(first.already).toBe(false);
  expect(again.already).toBe(true);
  expect(count).toBe(1);
  expect(row).toContain("Danger");
  expect(row).toContain("Kestrel Dune Travels");
  expect(row).toContain("Driver, Saudi Arabia");
  expect(row).toContain(`Checked on ${formatDate(today())}`);
  expect(row).toContain("1 picture");
  expect(stored).toEqual(shown);
  expect(note).toContain(`This is the result as it was on ${formatDate(today())}, shown from the stored record.`);
  expect(note).toMatch(/may have changed since/);
  expect(pictures).toBe(1);
  expect(loaded).toBe(true);
});

ptc({ id: "AT3-11", req: ["FR-44"], level: "Release", technique: "Use-case / scenario", title: "a visitor is told to sign in to save, and the checked offer is not lost on the way", input: `a visitor checks ${JSON.stringify(CAUTION)}; presses "Sign in to save this as a case"; signs in as the worker; presses "Check this offer" and "Save this as a case"`, expected: "the visitor sees \"Sign in to save this as a case\" and no save button; the sign-in page says the details are kept; after signing in the form holds every detail again with a message; the check gives Caution; it is saved; My cases now has 2 cases, this one first" }, async ({ page, t }) => {
  await page.goto("/");
  await check(page, CAUTION);
  const link = page.getByTestId("sign-in-to-save");
  const linkText = squash(await link.innerText());
  const saveButtons = await page.getByTestId("save-case").count();
  await page.getByTestId("save-part").scrollIntoViewIfNeeded();
  await shot(page, "66-visitor-sign-in-to-save");
  await link.click();
  const told = squash(await page.getByTestId("save-after-sign-in").innerText());
  await page.fill("#signInName", A.name);
  await page.fill("#password", A.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByTestId("offer-restored")).toBeVisible();
  const back = { agentName: await page.locator("#agentName").inputValue(), licenceNumber: await page.locator("#licenceNumber").inputValue(), amountAsked: await page.locator("#amountAsked").inputValue(), permissionNumber: await page.locator("#permissionNumber").inputValue(), paymentRoute: await page.locator("#paymentRoute").inputValue(), district: await page.locator("#district").inputValue() };
  await shot(page, "67-offer-back-in-the-form-after-sign-in");
  await page.getByTestId("check-button").click();
  const v = await verdict(page);
  const saved = await save(page);
  await page.getByTestId("open-saved-case").click();
  await expect(page.getByTestId("stored-note")).toBeVisible();
  ids.caution = caseIdOf(page.url());
  await page.goto("/cases");
  const rows = await page.getByTestId("case-verdict").allInnerTexts();
  t.actual(`visitor sees: "${linkText}", save buttons ${saveButtons} | sign-in page: "${told.slice(0, 120)}..." | back in the form: ${JSON.stringify(back)} | check: ${v.label} | "${saved.text}" | My cases, newest first: ${rows.join(", ")}`);
  expect(linkText).toBe("Sign in to save this as a case");
  expect(saveButtons).toBe(0);
  expect(told).toMatch(/details you entered are kept in this browser/);
  expect(back).toEqual({ agentName: CAUTION.agentName, licenceNumber: CAUTION.licenceNumber, amountAsked: CAUTION.amountAsked, permissionNumber: CAUTION.permissionNumber, paymentRoute: "company_account", district: "Peshawar" });
  expect(v.label).toBe("Caution");
  expect(saved.already).toBe(false);
  expect(rows).toEqual(["Caution", "Danger"]);
});

ptc({ id: "AT3-12", req: ["FR-40", "NFR-19", "NFR-20"], level: "Release", technique: "Use-case / scenario", title: "the evidence pack is downloaded from the saved case and from a result just made, and holds what it must", input: "(a) the worker opens the saved Danger case (1 picture) and downloads the pack; (b) a visitor checks the Caution offer and downloads the pack from the result. Both files are read back with pdftotext, pdfinfo and pdfimages, and their pages are drawn as pictures", expected: "(a) a PDF named departguard-evidence-pack-<check date>.pdf; first page: record of a check on stored copies of the Bureau's lists, not an official document, \"Verdict: Danger\"; the offer details; every reason shown on the screen; the check date, the collection date of each list, the fee date, the date saved and the date made; 1 picture placed; (b) \"Verdict: Caution\", the matched licence record, no picture, no \"saved\" date" }, async ({ page, t }) => {
  await signIn(page, A);
  await page.goto(`/cases/${ids.danger}`);
  const reasons = await page.getByTestId("reason").locator("h4, h3, strong").allInnerTexts().catch(() => [] as string[]);
  const a = await downloadPack(page, "evidence-pack-saved-danger-case");
  execFileSync("pdftoppm", ["-r", "100", "-png", a.file, path.join("reports", "screenshots", "68-evidence-pack-danger-page")]);
  await signOut(page);
  await check(page, CAUTION);
  const b = await downloadPack(page, "evidence-pack-visitor-caution");
  execFileSync("pdftoppm", ["-r", "100", "-png", "-f", "1", "-l", "1", b.file, path.join("reports", "screenshots", "69-evidence-pack-caution-page")]);
  const d = formatDate(today());
  const wantA = ["record of a check made with DepartGuard on stored copies of the public lists of the Bureau of Emigration and Overseas Employment", "It is not an official document", "Verdict: Danger", "Kestrel Dune Travels", "Rs 350,000", "Cash without a receipt", `Date of the check: ${d}`, `Bureau list of licensed overseas employment promoters: collected on ${d}`, `Bureau list of approved foreign jobs: collected on ${d}`, "Legal fees last confirmed on:", `Saved as a case on: ${d}`, `This pack was made on: ${d}`, "Picture 1 of 1: Screenshot of a chat or message", "Total of the legal fees: Rs 22,200"];
  const missingA = wantA.filter((w) => !a.text.includes(w));
  const wantB = ["Verdict: Caution", "Licence record matched by the licence number", "9001/PWR", "Status on the Bureau's list: Valid", "Permission 7700001", "No picture was given with this check", "Rs 60,000"];
  const missingB = wantB.filter((w) => !b.text.includes(w));
  const bad = [a, b].map((p) => FORBIDDEN.exec(ownWords(p.text))?.[0]).filter(Boolean);
  t.actual(`(a) ${a.suggested}, ${a.bytes.length} bytes, starts "${a.head}", ends "${a.tail.trim()}", ${a.pages} pages, ${a.images} picture, made in ${a.ms} ms; of ${wantA.length} required pieces missing: ${missingA.join("; ") || "none"}; reasons on the screen ${reasons.length} | (b) ${b.suggested}, ${b.bytes.length} bytes, ${b.pages} pages, ${b.images} pictures, made in ${b.ms} ms; missing: ${missingB.join("; ") || "none"}; "Saved as a case" in it: ${b.text.includes("Saved as a case on")} | words not allowed: ${bad.join(", ") || "none"}`);
  expect(a.suggested).toBe(`departguard-evidence-pack-${today()}.pdf`);
  expect(a.head).toBe("%PDF-");
  expect(a.tail).toContain("%%EOF");
  expect(missingA).toEqual([]);
  expect(a.images).toBe(1);
  expect(missingB).toEqual([]);
  expect(b.images).toBe(0);
  expect(b.text).not.toContain("Saved as a case on");
  expect(bad).toEqual([]);
});

ptc({ id: "AT3-13", req: ["FR-41", "FR-43"], level: "Release", technique: "Use-case / scenario", title: "an agent with no licence: the draft is addressed to the FIA, and can be corrected, copied and downloaded", input: "a visitor checks the Danger offer (no licence found for the name) and presses \"Make a complaint draft\"; types a name into the first blank; presses \"Copy the draft\" (the browser's clipboard is then read); presses \"Download as a text file\"", expected: "a draft \"To: The Federal Investigation Agency (FIA)\" with helpline 1991 and complaint.fia.gov.pk, the offer details, the lists and their dates, Rs 350,000 against Rs 22,200, the warning words in quotation marks, blanks for name, CNIC, address, phone and signature; \"Copied\" is shown and the clipboard holds the corrected text; the file is named departguard-complaint-draft-fia-<date>.txt, is UTF-8 and holds the corrected text; nothing is sent anywhere" }, async ({ page, t }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await check(page, DANGER);
  const posts: string[] = [];
  page.on("request", (r) => { if (r.method() !== "GET" && !r.url().startsWith("http://localhost")) posts.push(r.url()); });
  await makeDraft(page);
  const route = await page.getByTestId("draft").getAttribute("data-route");
  const box = page.getByTestId("draft-text");
  const text = await box.inputValue();
  await page.getByTestId("draft").scrollIntoViewIfNeeded();
  await shot(page, "70-fia-complaint-draft");
  await box.fill(text.replace("[YOUR FULL NAME]", "Test Person Of The System Test"));
  await page.getByTestId("draft-copy").click();
  await expect(page.getByTestId("draft-status")).toContainText("Copied");
  const status = squash(await page.getByTestId("draft-status").innerText());
  const clip = await page.evaluate(() => navigator.clipboard.readText());
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByTestId("draft-download").click()]);
  fs.mkdirSync(OUT, { recursive: true });
  const file = path.join(OUT, "complaint-draft-fia.txt");
  await dl.saveAs(file);
  const bytes = fs.readFileSync(file);
  const decoded = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  const want = ["To: The Federal Investigation Agency (FIA)", "FIA helpline: 1991", "complaint.fia.gov.pk", "Kestrel Dune Travels", `checked on ${formatDate(today())}`, `Bureau list of licensed overseas employment promoters: collected on ${formatDate(today())}`, "Rs 350,000", "Rs 22,200", "Cash without a receipt", "[YOUR CNIC NUMBER]", "[YOUR ADDRESS]", "[YOUR PHONE NUMBER]", "Signature: ____________________", "Read it, correct it"];
  const missing = want.filter((w) => !text.includes(w));
  t.actual(`route ${route}; draft of ${text.length} letters; missing of ${want.length}: ${missing.join("; ") || "none"} | status: "${status}"; clipboard holds the corrected text: ${clip.includes("Test Person Of The System Test") && clip.length === text.length - "[YOUR FULL NAME]".length + "Test Person Of The System Test".length} | file ${dl.suggestedFilename()}, ${bytes.length} bytes, valid UTF-8, starts with the UTF-8 mark: ${bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf}, holds the corrected text: ${decoded.includes("Test Person Of The System Test")} | requests sent to other sites: ${posts.length}`);
  expect(route).toBe("fia");
  expect(missing).toEqual([]);
  expect(FORBIDDEN.test(ownWords(text))).toBe(false);
  expect(clip).toContain("Test Person Of The System Test");
  expect(dl.suggestedFilename()).toBe(`departguard-complaint-draft-fia-${today()}.txt`);
  expect(decoded).toContain("I, Test Person Of The System Test, CNIC number [YOUR CNIC NUMBER]");
  expect(decoded.replace(/^\uFEFF/, "").replace(/\r\n/g, "\n")).toBe(clip.replace(/\r\n/g, "\n"));
  expect(posts).toEqual([]);
});

ptc({ id: "AT3-14", req: ["FR-42", "FR-43", "FR-33"], level: "Release", technique: "Use-case / scenario", title: "a licensed agent with a Caution verdict: the draft from the saved case is addressed to the Bureau through the Protector office of the worker's district", input: "the worker opens the saved Caution case (licence 9001/PWR Valid, Rs 60,000 asked, district Peshawar) and presses \"Make a complaint draft\"", expected: "a draft \"To: The Bureau of Emigration and Overseas Employment / Through: Protector of Emigrants, Peshawar\" with that office's stored address, the licence record with its status and expiry date, Rs 60,000 against Rs 22,200, and the evidence pack listed; the download is named departguard-complaint-draft-bureau-<date>.txt" }, async ({ page, t }) => {
  await signIn(page, A);
  await page.goto(`/cases/${ids.caution}`);
  await makeDraft(page);
  const text = await page.getByTestId("draft-text").inputValue();
  const title = squash(await page.getByTestId("draft-title").innerText());
  await page.getByTestId("draft").scrollIntoViewIfNeeded();
  await shot(page, "71-bureau-protector-complaint-draft");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.getByTestId("draft-download").click()]);
  const lines = text.split("\n");
  const to = lines.findIndex((l) => l.startsWith("To: "));
  const want = ["Northgate Falcon Overseas Services", "9001/PWR", "Status on the Bureau's list: Valid", "Rs 60,000", "Rs 22,200", "The evidence pack (PDF) of this check", "[YOUR CNIC NUMBER]"];
  const missing = want.filter((w) => !text.includes(w));
  t.actual(`title "${title}"; address: ${lines.slice(to, to + 4).join(" / ")}; missing of ${want.length}: ${missing.join("; ") || "none"}; file ${dl.suggestedFilename()}`);
  expect(lines[to]).toBe("To: The Bureau of Emigration and Overseas Employment");
  expect(lines[to + 1]).toBe("Through: Protector of Emigrants, Peshawar");
  expect(lines[to + 2].length).toBeGreaterThan(10);
  expect(lines[to + 2]).not.toMatch(/^\[/);
  expect(missing).toEqual([]);
  expect(dl.suggestedFilename()).toBe(`departguard-complaint-draft-bureau-${today()}.txt`);
});

ptc({ id: "AT3-15", req: ["FR-41", "FR-42"], level: "Release", technique: "Decision table", title: "when no draft applies, the worker is told why in plain words", input: "a visitor asks for a draft for (a) a licensed agent whose check found no red flags; (b) a direct offer from an employer", expected: "(a) no draft box; a plain explanation that the check raised no warning sign; (b) no draft box; a plain explanation that the drafts are for offers made through an agent, and where to turn" }, async ({ page, t }) => {
  await check(page, CLEAN);
  const va = await verdict(page);
  await makeDraft(page);
  const a = squash(await page.getByTestId("no-draft").innerText());
  const boxesA = await page.getByTestId("draft-text").count();
  await page.getByTestId("draft-part").scrollIntoViewIfNeeded();
  await shot(page, "72-no-draft-no-red-flags");
  await check(page, DIRECT);
  await makeDraft(page);
  const b = squash(await page.getByTestId("no-draft").innerText());
  const boxesB = await page.getByTestId("draft-text").count();
  await page.getByTestId("draft-part").scrollIntoViewIfNeeded();
  await shot(page, "73-no-draft-direct-offer");
  t.actual(`(a) verdict ${va.label}; draft boxes ${boxesA}; "${a}" | (b) draft boxes ${boxesB}; "${b}"`);
  expect(va.label).toBe("No red flags found");
  expect([boxesA, boxesB]).toEqual([0, 0]);
  expect(a).toMatch(/no warning sign|no red flag/i);
  expect(b).toMatch(/direct/i);
  expect(FORBIDDEN.test(ownWords(`${a} ${b}`))).toBe(false);
});

ptc({ id: "ST-22", req: ["NFR-13", "NFR-12"], level: "System", technique: "Decision table", title: "guessing the address of another worker's case, picture or evidence pack gives nothing", input: "worker A's case address, picture address and evidence-pack address are opened by: a visitor, worker B (a new account), and the admin", expected: "visitor: sent to the sign-in page for the case, 404 for the picture and the pack; worker B and the admin: \"Case not found\" for the case (the same as for an address that does not exist), 404 for the picture and the pack. Worker A still gets all three" }, async ({ page, t }) => {
  const urls = [`/cases/${ids.danger}`, `/api/offer-upload/${ids.picture}`, `/api/cases/${ids.danger}/evidence-pack`];
  const ask = async () => {
    await page.goto(urls[0]);
    const casePage = page.url().includes("/sign-in") ? "sign-in page" : (await page.getByTestId("case-missing").count()) ? "Case not found" : (await page.getByTestId("stored-note").count()) ? "THE CASE" : "other";
    const pic = (await page.request.get(urls[1])).status();
    const pack = (await page.request.get(urls[2])).status();
    return `case: ${casePage}; picture: ${pic}; pack: ${pack}`;
  };
  const got: Record<string, string> = {};
  got.visitor = await ask();
  await enter(page, B);
  got["worker B"] = await ask();
  await page.goto("/cases/this-address-does-not-exist-000001");
  const unknown = (await page.getByTestId("case-missing").count()) ? "Case not found" : "other";
  const listB = await page.goto("/cases").then(() => page.getByTestId("case-item").count());
  await signOut(page);
  await signIn(page, E2E.admin);
  got.admin = await ask();
  await signOut(page);
  await signIn(page, A);
  got["worker A (owner)"] = await ask();
  t.actual(`${Object.entries(got).map(([k, v]) => `${k} -> ${v}`).join(" | ")} | an address that does not exist, for worker B: ${unknown} | cases in worker B's list: ${listB}`);
  expect(got.visitor).toBe("case: sign-in page; picture: 404; pack: 404");
  expect(got["worker B"]).toBe("case: Case not found; picture: 404; pack: 404");
  expect(got.admin).toBe("case: Case not found; picture: 404; pack: 404");
  expect(got["worker A (owner)"]).toBe("case: THE CASE; picture: 200; pack: 200");
  expect(unknown).toBe("Case not found");
  expect(listB).toBe(0);
});

ptc({ id: "ST-23", req: ["NFR-12", "FR-45", "FR-79"], level: "System", technique: "Decision table", title: "My cases and the account page for every role", input: "a visitor, then the worker, returnee, moderator, analyst and admin accounts of the system tests each open /cases and /account", expected: "visitor: no \"My cases\" or \"Account\" link, both pages lead to the sign-in page; each signed-in role: both links in the header, an own list of cases (none of worker A's), an account page with \"Delete my account\"" }, async ({ page, t }) => {
  const got: string[] = [];
  await page.goto("/");
  const vLinks = (await page.getByTestId("nav-cases").count()) + (await page.getByTestId("nav-account").count());
  await page.goto("/cases"); const v1 = page.url().includes("/sign-in?need=1");
  await page.goto("/account"); const v2 = page.url().includes("/sign-in?need=1");
  got.push(`visitor: links ${vLinks}, /cases -> ${v1 ? "sign-in" : "OPEN"}, /account -> ${v2 ? "sign-in" : "OPEN"}`);
  expect([vLinks, v1, v2]).toEqual([0, true, true]);
  for (const [role, who] of Object.entries({ worker: E2E.worker, returnee: E2E.returnee, moderator: E2E.moderator, analyst: E2E.analyst, admin: E2E.admin })) {
    await enter(page, who);
    const label = squash(await page.getByTestId("signed-in-as").innerText()).replace(who.name, "").trim();
    await page.getByTestId("nav-cases").click();
    await expect(page.getByRole("heading", { name: "My cases" })).toBeVisible();
    const mine = await page.getByTestId("case-item").count();
    const foreign = (await page.locator("main").innerText()).includes("Kestrel Dune Travels");
    await page.getByTestId("nav-account").click();
    await expect(page.getByTestId("delete-account")).toBeVisible();
    const name = squash(await page.getByTestId("account-name").innerText());
    got.push(`${role} (shown as "${label}"): My cases opens with ${mine} cases, worker A's case in it: ${foreign}; account page for ${name} with "Delete my account"`);
    expect(foreign).toBe(false);
    expect(name).toBe(who.name);
    await signOut(page);
  }
  t.actual(got.join(" | "));
});

ptc({ id: "ST-24", req: ["FR-43", "NFR-15"], level: "System", technique: "Equivalence partitioning", title: "the draft can be copied by keyboard, and without the browser's copy function", input: "the FIA draft; (a) the \"Copy the draft\" button is reached with the Tab key and pressed with Enter; (b) the same in a page where the browser's clipboard function and its older copy command are both switched off", expected: "(a) the button takes the focus, shows a focus mark, and \"Copied\" appears in a status line; (b) the whole draft is selected in its box and a message says to press Ctrl+C; nothing fails" }, async ({ page, t }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await check(page, DANGER);
  await makeDraft(page);
  await page.getByTestId("draft-text").focus();
  await page.keyboard.press("Tab");
  const focused = await page.evaluate(() => (document.activeElement as HTMLElement)?.dataset.testid);
  const ring = await page.evaluate(() => { const s = getComputedStyle(document.activeElement!); return `${s.outlineStyle} ${s.outlineWidth}`; });
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("draft-status")).toContainText("Copied");
  const role = await page.getByTestId("draft-status").getAttribute("role");
  await page.evaluate(() => {
    Object.defineProperty(navigator, "clipboard", { value: undefined, configurable: true });
    document.execCommand = () => false;
  });
  await page.getByTestId("draft-text").evaluate((el: HTMLTextAreaElement) => { el.setSelectionRange(0, 0); });
  await page.getByTestId("draft-copy").click();
  await expect(page.getByTestId("draft-status")).toContainText("selected");
  const msg = squash(await page.getByTestId("draft-status").innerText());
  const sel = await page.getByTestId("draft-text").evaluate((el: HTMLTextAreaElement) => ({ from: el.selectionStart, to: el.selectionEnd, length: el.value.length, focused: document.activeElement === el }));
  await page.getByTestId("draft-status").scrollIntoViewIfNeeded();
  await shot(page, "74-draft-selected-when-copy-is-not-available");
  t.actual(`(a) Tab from the box lands on "${focused}", focus mark "${ring}", Enter -> status (role ${role}) "Copied..." | (b) "${msg}"; selected ${sel.from} to ${sel.to} of ${sel.length} letters; box has the focus ${sel.focused}`);
  expect(focused).toBe("draft-copy");
  expect(ring).not.toMatch(/^none|0px$/);
  expect(role).toBe("status");
  expect(msg).toMatch(/Press Ctrl\+C to copy it/);
  expect([sel.from, sel.to]).toEqual([0, sel.length]);
});

ptc({ id: "AT3-16", req: ["FR-46", "NFR-13"], level: "Release", technique: "Use-case / scenario", title: "the worker deletes a saved case with its picture, after a confirm step", input: "worker A opens the Danger case (1 picture), presses \"Delete this case\", first answers \"No, keep it\", then presses it again and answers \"Yes, delete this case\"; afterwards the old addresses of the case, its picture and its pack are opened", expected: "the confirm step names the case and its picture and says it cannot be undone; \"No\" keeps the case; \"Yes\" shows \"The case was deleted, with its pictures.\"; My cases has 1 case left; the old case address says \"Case not found\"; the picture and the pack give 404" }, async ({ page, t }) => {
  await signIn(page, A);
  await page.goto(`/cases/${ids.danger}`);
  await page.getByTestId("delete-case").click();
  const ask = squash(await page.getByTestId("delete-case-confirm").innerText());
  await shot(page, "75-delete-case-confirm");
  await page.getByTestId("delete-case-no").click();
  await expect(page.getByTestId("case-actions")).toBeVisible();
  await page.goto("/cases");
  const kept = await page.getByTestId("case-item").count();
  await page.goto(`/cases/${ids.danger}?delete=1`);
  await page.getByTestId("delete-case-yes").click();
  await expect(page.getByTestId("case-deleted")).toBeVisible();
  const said = squash(await page.getByTestId("case-deleted").innerText());
  const left = await page.getByTestId("case-verdict").allInnerTexts();
  await shot(page, "76-case-deleted");
  await page.goto(`/cases/${ids.danger}`);
  const old = (await page.getByTestId("case-missing").count()) ? "Case not found" : "STILL THERE";
  const pic = (await page.request.get(`/api/offer-upload/${ids.picture}`)).status();
  const pack = (await page.request.get(`/api/cases/${ids.danger}/evidence-pack`)).status();
  t.actual(`confirm step: "${ask}" | after "No": ${kept} cases | after "Yes": "${said}"; cases left: ${left.join(", ")} | old case address: ${old}; picture ${pic}; pack ${pack}`);
  expect(ask).toMatch(/Delete this case\?.*Kestrel Dune Travels.*together with its picture.*cannot be undone/);
  expect(kept).toBe(2);
  expect(said).toBe("The case was deleted, with its pictures.");
  expect(left).toEqual(["Caution"]);
  expect([old, pic, pack]).toEqual(["Case not found", 404, 404]);
});

ptc({ id: "AT3-17", req: ["FR-79", "NFR-13"], level: "Release", technique: "Use-case / scenario", title: "an account holder deletes the account with its cases and pictures; the password is asked for again", input: "a new worker account saves one case with a picture, opens Account, presses \"Delete my account\", types a wrong password, then the right one. Then tries to sign in again, and the old addresses of the case and the picture are opened", expected: "the confirm step says what is removed and that it cannot be undone; the wrong password deletes nothing and says so; the right password signs the person out and shows that the account was deleted; signing in again fails; the old case address leads to sign-in and the picture gives 404; the same sign-in name can be used for a new, empty account" }, async ({ page, t }) => {
  await signUp(page, GONE);
  await expect(page.getByTestId("signed-in-as")).toContainText(GONE.name);
  await page.goto("/");
  await readPicture(page, pictureWithNothing(), "advertisement");
  for (const [k, v] of Object.entries(DANGER)) { if (["paymentRoute", "district"].includes(k)) await page.selectOption(`#${k}`, { label: v as string }); else await page.fill(`#${k}`, v as string); }
  await page.getByTestId("check-button").click();
  await save(page);
  await page.getByTestId("open-saved-case").click();
  await expect(page.getByTestId("case-pictures")).toBeVisible();
  const caseUrl = new URL(page.url()).pathname;
  const picUrl = (await page.getByTestId("case-pictures").locator("img").first().getAttribute("src"))!;
  await page.getByTestId("nav-account").click();
  await expect(page.getByTestId("account-cases")).toBeVisible();
  await shot(page, "77-account-page");
  await page.getByTestId("delete-account").click();
  const ask = squash(await page.getByTestId("delete-account-form").innerText());
  await page.fill("#password", "not-the-password-1");
  await page.getByTestId("delete-account-confirm").click();
  await expect(page.getByTestId("delete-account-error")).toBeVisible();
  const wrong = squash(await page.getByTestId("delete-account-error").innerText());
  const still = squash(await page.getByTestId("signed-in-as").innerText());
  await shot(page, "78-delete-account-confirm-wrong-password");
  await page.fill("#password", GONE.password);
  await page.getByTestId("delete-account-confirm").click();
  await expect(page.getByTestId("account-deleted")).toBeVisible();
  const said = squash(await page.getByTestId("account-deleted").innerText());
  const signedOut = (await page.getByTestId("signed-in-as").count()) === 0;
  await shot(page, "79-account-deleted");
  await page.fill("#signInName", GONE.name);
  await page.fill("#password", GONE.password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByTestId("sign-in-error")).toBeVisible();
  await page.goto(caseUrl);
  const caseGone = page.url().includes("/sign-in");
  const pic = (await page.request.get(picUrl)).status();
  await signUp(page, GONE);
  await expect(page.getByTestId("signed-in-as")).toContainText(GONE.name);
  await page.goto("/cases");
  const fresh = await page.getByTestId("no-cases").count();
  await page.goto(caseUrl);
  const notMine = await page.getByTestId("case-missing").count();
  t.actual(`confirm step: "${ask.slice(0, 150)}" | wrong password: "${wrong}", still signed in as ${still.split(" ")[0]} | right password: "${said}", signed out ${signedOut} | sign-in again: refused | old case address -> sign-in: ${caseGone}; old picture: ${pic} | a new account under the same name: no cases ${fresh === 1}, the old case: ${notMine ? "Case not found" : "THERE"}`);
  expect(ask).toMatch(/removes your account, your 1 saved case and every picture you uploaded, at once\. It cannot be undone/);
  expect(wrong).toBe("The password is not right. Nothing was deleted.");
  expect(still).toContain(GONE.name);
  expect(said).toMatch(/Your account has been deleted, together with your saved cases and your pictures/);
  expect(signedOut).toBe(true);
  expect([caseGone, pic, fresh, notMine]).toEqual([true, 404, 1, 1]);
});

ptc({ id: "ST-25", req: ["NFR-20", "NFR-19", "FR-28"], level: "System", technique: "Inspection", title: "wording of the new screens: no forbidden word, verdict words exact, the Bureau named", input: "the visible text of: a result with its actions (visitor and signed in), the sign-in page reached from \"Sign in to save\", My cases, a stored case, the delete-case step, the account page, the delete-account step, the Bureau draft and both explanations; words quoted from the offer are taken out first", expected: "none of: safe, guarantee, fraud, scam, criminal, cheat, genuine; My cases and the stored case show only \"Danger\", \"Caution\" or \"No red flags found\" as verdict words; the stored case names the Bureau of Emigration and Overseas Employment as the source" }, async ({ page, t }) => {
  const texts: [string, string][] = [];
  // The boxes of the form hold the person's own words (the offer text); they are not the system's wording and are left out.
  const grab = async (name: string) => { texts.push([name, squash(await page.evaluate(() => { const copy = document.body.cloneNode(true) as HTMLElement; copy.querySelectorAll("textarea, script, style").forEach((e) => e.remove()); document.body.appendChild(copy); const text = copy.innerText; copy.remove(); return text; })).split(DANGER.offerText!).join("(the words of the offer)")]); }; // "What you entered" repeats the offer's own words without quotation marks
  await check(page, DANGER); await grab("result as a visitor");
  await page.getByTestId("sign-in-to-save").click(); await expect(page.getByTestId("save-after-sign-in")).toBeVisible(); await grab("sign-in page for saving");
  await signIn(page, A);
  await check(page, DIRECT); await save(page); await makeDraft(page); await grab("result signed in, saved, explanation for a direct offer");
  await page.goto("/cases"); await grab("My cases");
  const labels = await page.getByTestId("case-verdict").allInnerTexts();
  await page.getByTestId("open-case").first().click(); await expect(page.getByTestId("stored-note")).toBeVisible(); await grab("stored case");
  const stored = squash(await page.locator("main").innerText());
  await page.getByTestId("delete-case").click(); await grab("delete-case step");
  await page.goto(`/cases/${ids.caution}`); await makeDraft(page); await grab("stored case with the Bureau draft");
  texts.push(["Bureau draft text", await page.getByTestId("draft-text").inputValue()]);
  await check(page, DANGER); await makeDraft(page); texts.push(["FIA draft text", await page.getByTestId("draft-text").inputValue()]);
  await page.goto("/account"); await grab("account page");
  await page.getByTestId("delete-account").click(); await grab("delete-account step");
  const bad = texts.filter(([, x]) => FORBIDDEN.test(ownWords(x))).map(([n, x]) => `${n}: "${FORBIDDEN.exec(ownWords(x))![0]}"`);
  t.actual(`${texts.length} screens read (${texts.map(([n]) => n).join("; ")}); words not allowed: ${bad.join(", ") || "none"}; verdict words in My cases: ${[...new Set(labels)].join(", ")}; stored case names the Bureau: ${stored.includes("Bureau of Emigration and Overseas Employment")}`);
  expect(bad).toEqual([]);
  expect(labels.every((l) => ["Danger", "Caution", "No red flags found"].includes(l))).toBe(true);
  expect(stored).toContain("Bureau of Emigration and Overseas Employment");
});

ptc({ id: "NS3-03", req: ["NFR-01", "FR-40", "FR-44", "FR-45"], level: "NFR", technique: "Performance measurement", title: "in the browser: the check is as quick as before with the new controls on the page; saving, listing and the pack answer quickly", input: "signed in as worker A, on the local test site: the Caution offer is checked 5 times (time from the click to the result on the screen); then saved; My cases opened; the pack of the saved case downloaded", expected: "every check under 3 seconds (NFR-01); saving, the list and the pack each under 5 seconds (no limit is set in the requirements; the numbers are recorded)" }, async ({ page, t }) => {
  await signIn(page, A);
  const checks: number[] = [];
  for (let i = 0; i < 5; i++) checks.push((await check(page, { ...CAUTION, amountAsked: String(61000 + i) })).ms);
  let s = Date.now(); await save(page); const saveMs = Date.now() - s;
  s = Date.now(); await page.goto("/cases"); await expect(page.getByTestId("case-list")).toBeVisible(); const listMs = Date.now() - s;
  await page.getByTestId("open-case").first().click(); await expect(page.getByTestId("stored-note")).toBeVisible();
  const pack = await downloadPack(page, "evidence-pack-timing");
  t.actual(`check, click to result: ${checks.join(", ")} ms (slowest ${Math.max(...checks)} ms); save ${saveMs} ms; My cases ${listMs} ms; evidence pack ${pack.ms} ms (${pack.bytes.length} bytes). Local test site (next start) on PGlite; not a hosted database.`);
  expect(Math.max(...checks)).toBeLessThan(3000);
  expect(Math.max(saveMs, listMs, pack.ms)).toBeLessThan(5000);
});

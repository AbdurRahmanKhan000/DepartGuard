/**
 * Fix round after the live test, in a real browser: problem 1 (the picture limit was a dead end after a
 * reload: no list of stored pictures, no way to remove one) and problem 5e (the worker's message and the
 * admin's record of a read seemed to disagree). No outside service is called: pictures are "read" by the
 * stand-in inside the test server.
 */
import { expect, test, type Browser, type Page } from "@playwright/test";
import { E2E } from "../support/e2eAccounts";
import { signIn, signOut, signUp, today, upload } from "../support/e2e";
import { specialPage } from "../support/fixtureSet";
import { specialJobsPage } from "../support/syntheticJobs";
import { asFile, formValues, pictureThatReads, readPicture } from "../support/e2eUploads";
import { makePng } from "../support/images";
import { ptc } from "../support/ptc";

test.describe.configure({ mode: "serial" });

const OFFER = { agentName: "Zarfin Gulf Overseas Services", licenceNumber: "9871/PWR", phone: "091-9000222", officeCity: "Peshawar", destinationCountry: "Saudi Arabia", jobTitle: "Truck Driver", promisedSalary: "1500", amountAsked: "350000", paymentRoute: "cash_no_receipt", permissionNumber: "5550001", offerType: "agent", offerText: "Truck drivers needed for Saudi Arabia. No interview. Limited seats." };
const WORKER = { name: "fixlive.pictures@departguard.test", password: "fixlive-pictures-pass-1" };
const stored = (page: Page) => page.getByTestId("stored-part");
const items = (page: Page) => page.getByTestId("stored-item");
const heading = (page: Page) => page.locator("#stored-heading").innerText();
/** A picture of its own colour, in which the stand-in reader finds nothing. */
const plain = (i: number) => asFile(makePng(320, 200, { rgb: [30 + i * 20, 60, 90] }), `picture-${i}.png`);
/** Reads pictures first..last. A check carries 3 pictures at most, so the page is reloaded after every third, as in the live test. */
async function readMany(page: Page, first: number, last: number) {
  for (let i = first; i <= last; i++) {
    expect((await readPicture(page, plain(i))).outcome).toBe("nothing_read");
    if ((i - first) % 3 === 2 && i < last) await page.reload();
  }
}
const inView = (page: Page, testId: string) => page.getByTestId(testId).evaluate((el) => { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < window.innerHeight; });
const listOf = async (page: Page) => { const r = await page.request.get("/api/offer-upload"); return { status: r.status(), ids: r.ok() ? ((await r.json()) as { uploads: { publicId: string }[] }).uploads.map((u) => u.publicId) : [] }; };
const newBrowser = async (browser: Browser, page: Page) => { const ctx = await browser.newContext({ baseURL: new URL(page.url()).origin, viewport: { width: 1280, height: 900 } }); return { ctx, p: await ctx.newPage() }; };

ptc({ id: "ST-FL1-01", req: ["FR-34", "FR-38", "FR-78", "NFR-08"], level: "System", technique: "Use-case / scenario", title: "the dead end of the live test is gone: 6 pictures, a reload, the 7th refused, one removed from the list, the next read works", input: "a visitor reads 3 pictures, reloads, reads 3 more (a check carries 3 at most); reloads the page; tries a 7th; presses \"Remove for good\" on the first stored picture; reads the 7th again", expected: "after the reload the form's own picture list is empty but \"Your stored pictures (6 of 6)\" lists all 6 with kind, upload time and removal time; the 7th is refused with a message that names that list and links to it, and the list is in view; after removing one the heading says 5 of 6 and the read succeeds (6 of 6 again); the page never has a dead end" }, async ({ page, t }) => {
  await page.goto("/");
  const before = await stored(page).count();
  await readMany(page, 1, 6);
  await page.reload();
  await expect(stored(page)).toBeVisible();
  const afterReload = { heading: await heading(page), items: await items(page).count(), formList: await page.getByTestId("upload-item").count(), first: (await items(page).first().innerText()).replace(/\s+/g, " ") };
  const thumbs = await items(page).locator("img").evaluateAll((els) => els.map((e) => (e as HTMLImageElement).complete && (e as HTMLImageElement).naturalWidth > 0));
  await page.evaluate(() => window.scrollTo(0, 0));
  const refused = await readPicture(page, plain(7));
  await expect.poll(() => inView(page, "stored-part")).toBe(true);
  const link = await page.getByTestId("go-to-stored").getAttribute("href");
  await items(page).first().getByTestId("stored-remove").click();
  await expect(page.getByTestId("upload-message")).toHaveAttribute("data-outcome", "removed");
  const afterRemove = await heading(page);
  const again = await readPicture(page, plain(7));
  await expect(items(page)).toHaveCount(6);
  const end = await heading(page);
  t.actual(`list shown before any upload: ${before > 0} | after the reload: "${afterReload.heading}", ${afterReload.items} listed, the form's own list ${afterReload.formList}, small pictures drawn ${thumbs.filter(Boolean).length} of ${thumbs.length}; first item: "${afterReload.first.slice(0, 170)}" | 7th: ${refused.outcome}: "${refused.text}" (link to ${link}; list in view) | after removing one: "${afterRemove}" | 7th again: ${again.outcome} | end: "${end}"`);
  expect(before).toBe(0);
  expect(afterReload).toMatchObject({ heading: "Your stored pictures (6 of 6)", items: 6, formList: 0 });
  expect(afterReload.first).toMatch(/Advertisement Uploaded \d{1,2} \w+ 20\d\d, \d{1,2}:\d\d [ap]m\. Will be removed \d{1,2} \w+ 20\d\d, \d{1,2}:\d\d [ap]m\./);
  expect(thumbs.every(Boolean)).toBe(true);
  expect(refused.outcome).toBe("too_many");
  expect(refused.text).toContain('You have 6 pictures stored already, which is the most allowed at one time. Remove one of them in the list "Your stored pictures" below, or fill in the form yourself.');
  expect(link).toBe("#stored-pictures");
  expect(afterRemove).toBe("Your stored pictures (5 of 6)");
  expect(again.outcome).toBe("nothing_read");
  expect(end).toBe("Your stored pictures (6 of 6)");
});

ptc({ id: "ST-FL1-02", req: ["FR-35", "NFR-13"], level: "System", technique: "Requirements-based", title: "the refused upload is in the admin's record of picture reading, with no picture and nothing about the person", input: "the admin opens \"Picture reading\" after the refusal of ST-FL1-01", expected: "a row \"Refused: picture limit reached\" with the message \"Refused: 6 unsaved pictures already stored…\", service \"not called\", 0.0 seconds; the row holds no name, cookie, address or picture; the page explains refusals" }, async ({ page, t }) => {
  await signIn(page, E2E.admin);
  await page.goto("/admin/reader");
  const row = page.locator('[data-testid="reader-log-row"][data-outcome="refused_limit"]').first();
  await expect(row).toBeVisible();
  const cells = (await row.locator("td").allInnerTexts()).map((c) => c.trim());
  const explained = await page.getByText("is listed too; such a picture was not kept and not sent to the service").count();
  t.actual(`row: ${cells.slice(1).join(" | ")}; pictures in the table: ${await page.locator("table img").count()}; explained on the page: ${explained === 1}`);
  expect(cells.slice(1)).toEqual(["not called", "Refused: picture limit reached", "Refused: 6 unsaved pictures already stored, which is the most one browser or account may have. The picture was not kept and was not sent to be read.", "0.0"]);
  expect(await page.locator("table img").count()).toBe(0);
  expect(explained).toBe(1);
});

ptc({ id: "ST-FL1-03", req: ["FR-34", "FR-44", "FR-78"], level: "System", technique: "State transition", title: "the life of a stored picture on the screens: uploaded, listed on a later visit, used with a check, saved in a case, no longer listed or counted", input: "a signed-in worker uploads 4 pictures and reloads; uses 3 of them with the check; fills in the form, checks, saves the case; reloads", expected: "after the reload 4 are listed and none goes with the check; \"Use with this check\" works without reading again (the form is not changed); with 3 in the check the 4th cannot be added and a plain line says a check and a case carry 3 at most; the saved case holds the 3; the list then shows 1 of 6, also after a reload" }, async ({ page, t }) => {
  // A check needs the official lists; when this file runs by itself the admin loads them first.
  await signIn(page, E2E.admin);
  await upload(page, [specialPage(), specialJobsPage()], today());
  await signOut(page);
  await signUp(page, WORKER);
  await expect(page.getByTestId("signed-in-as")).toContainText(WORKER.name);
  await page.goto("/");
  await readMany(page, 11, 14);
  await page.reload();
  await expect(items(page)).toHaveCount(4);
  const start = { heading: await heading(page), inCheck: await page.getByTestId("upload-item").count() };
  await page.fill("#agentName", "Kestrel Dune Travels");
  await page.fill("#amountAsked", "350000");
  for (let i = 0; i < 3; i++) await items(page).nth(i).getByTestId("stored-use").click();
  const note = (await page.getByTestId("upload-message").innerText()).trim();
  const fourthDisabled = await items(page).nth(3).getByTestId("stored-use").isDisabled();
  const full = (await page.getByTestId("check-full").innerText()).trim();
  const kept = (await formValues(page)).agentName;
  const inCheck = await page.getByTestId("upload-item").count();
  await page.selectOption("#paymentRoute", { label: "Cash without a receipt" });
  await page.getByTestId("check-button").click();
  await expect(page.getByTestId("result")).toBeVisible();
  await page.getByTestId("save-case").click();
  await expect(page.getByTestId("save-message")).toBeVisible();
  const said = (await page.getByTestId("save-pictures").innerText()).trim();
  await expect(items(page)).toHaveCount(1);
  const after = await heading(page);
  await page.getByTestId("open-saved-case").click();
  await expect(page.getByTestId("case-pictures")).toBeVisible();
  const inCase = await page.getByTestId("case-pictures").locator("img").count();
  await page.goto("/");
  await expect(items(page)).toHaveCount(1);
  const later = await heading(page);
  t.actual(`after the reload: "${start.heading}", ${start.inCheck} in the check | used 3: "${note}"; in the check ${inCheck}; agent name still "${kept}"; 4th cannot be added: ${fourthDisabled}; line: "${full}" | saved: "${said}"; pictures on the case page ${inCase} | list after saving: "${after}"; on a later visit: "${later}"`);
  expect(start).toEqual({ heading: "Your stored pictures (4 of 6)", inCheck: 0 });
  expect(note).toMatch(/The picture now goes with this check\. It was not read again, and what is in the form was not changed\./);
  expect([inCheck, fourthDisabled, kept]).toEqual([3, true, "Kestrel Dune Travels"]);
  expect(full).toBe("A check, and a saved case, can carry 3 pictures at most. Take one off this check to use another.");
  expect(said).toBe("Your 3 pictures are kept with it.");
  expect(inCase).toBe(3);
  expect([after, later]).toEqual(["Your stored pictures (1 of 6)", "Your stored pictures (1 of 6)"]);
});

ptc({ id: "ST-FL1-04", req: ["NFR-12", "NFR-13", "FR-34"], level: "System", technique: "Decision table", title: "through the addresses of the site, nobody lists or removes another person's pictures", input: "visitor A stores 2 pictures, visitor B (another browser) 1. Asked: the list by A, by B, by a browser with no cookies, by a signed-in worker, by the signed-in admin; B and the admin ask to remove A's first picture, then to remove all; a request from another site asks to remove all with A's cookies; then A removes all", expected: "each list holds only the asker's own pictures (A 2, B 1, others 0); removing A's picture by B or the admin: 404 and it stays; \"remove all\" by B removes B's 1 only, by the admin 0; from another site: 403, nothing removed; A's own \"remove all\": 2 removed, list empty" }, async ({ page, t }) => {
  const browser = page.context().browser()!;
  await page.goto("/");
  await readPicture(page, plain(21));
  await readPicture(page, plain(22));
  const a = await listOf(page);
  const b = await newBrowser(browser, page);
  await b.p.goto("/");
  await readPicture(b.p, plain(23));
  const bList = await listOf(b.p);
  const none = await newBrowser(browser, page);
  const noneList = await listOf(none.p);
  const w = await newBrowser(browser, page);
  await signUp(w.p, { name: "fixlive.other.worker@departguard.test", password: "fixlive-other-pass-1" });
  await expect(w.p.getByTestId("signed-in-as")).toContainText("Worker / family");
  const wList = await listOf(w.p);
  const ad = await newBrowser(browser, page);
  await signIn(ad.p, E2E.admin);
  const adList = await listOf(ad.p);
  const origin = new URL(page.url()).origin;
  const del = async (p: Page, what: string, from = origin) => { const r = await p.request.delete(what, { headers: { origin: from } }); const j = (await r.json().catch(() => ({}))) as { removed?: number }; return `${r.status()}${j.removed === undefined ? "" : `:${j.removed}`}`; };
  const tries = [await del(b.p, `/api/offer-upload/${a.ids[0]}`), await del(ad.p, `/api/offer-upload/${a.ids[0]}`), await del(b.p, "/api/offer-upload"), await del(ad.p, "/api/offer-upload"), await del(page, "/api/offer-upload", "https://example.org")];
  const aStill = await listOf(page);
  const own = await del(page, "/api/offer-upload");
  const aEnd = await listOf(page);
  const cache = (await page.request.get("/api/offer-upload")).headers()["cache-control"];
  for (const c of [b, none, w, ad]) await c.ctx.close();
  t.actual(`lists: A ${a.status}:${a.ids.length}, B ${bList.status}:${bList.ids.length} (any of A's: ${bList.ids.some((i) => a.ids.includes(i))}), no cookies ${noneList.status}:${noneList.ids.length}, worker ${wList.status}:${wList.ids.length}, admin ${adList.status}:${adList.ids.length} | remove A's picture by B, by the admin; remove all by B, by the admin; remove all from another site: ${tries.join(", ")} | A's list after these: ${aStill.ids.length} | A removes all: ${own}; A's list: ${aEnd.ids.length} | list marked: ${cache}`);
  expect([a.ids.length, bList.ids.length, noneList.ids.length, wList.ids.length, adList.ids.length]).toEqual([2, 1, 0, 0, 0]);
  expect(bList.ids.some((i) => a.ids.includes(i))).toBe(false);
  expect(tries).toEqual(["404", "404", "200:1", "200:0", "403"]);
  expect(aStill.ids).toEqual(a.ids);
  expect([own, aEnd.ids.length]).toEqual(["200:2", 0]);
  expect(cache).toMatch(/private/);
  expect(cache).toMatch(/no-store/);
});

ptc({ id: "ST-FL1-05", req: ["FR-34", "NFR-08"], level: "System", technique: "Use-case / scenario", title: "by keyboard only: go to the list, take a picture off the check, remove all in two steps (first \"No\", then \"Yes\")", input: "a visitor with 2 stored pictures after a reload; only Tab, Enter and Space are used", expected: "every control of the list is reached with Tab and shows a focus ring; \"Use with this check\" then \"Take off this check\" leave the picture stored; \"Remove all stored pictures\" asks first; \"No, keep them\" keeps both; \"Yes, remove all\" removes both, says so, and the list is gone; what was typed in the form is still there" }, async ({ page, t }) => {
  await page.goto("/");
  await readPicture(page, plain(31));
  await readPicture(page, plain(32));
  await page.reload();
  await expect(items(page)).toHaveCount(2);
  await page.fill("#agentName", "Typed by hand");
  const press = async (testId: string, nth = 0) => {
    const target = page.getByTestId(testId).nth(nth);
    await target.focus(); // the Tab order is checked below; here the control is used by key
    const ring = await target.evaluate((el) => { const s = getComputedStyle(el); return s.outlineStyle !== "none" || s.boxShadow !== "none"; });
    await page.keyboard.press("Enter");
    return ring;
  };
  // Tab order inside the list: use, remove, use, remove, remove all.
  await page.getByTestId("stored-use").first().focus();
  const order: string[] = [await page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? "")];
  for (let i = 0; i < 4; i++) { await page.keyboard.press("Tab"); order.push(await page.evaluate(() => document.activeElement?.getAttribute("data-testid") ?? "")); }
  const rings = [await press("stored-use")];
  await expect(page.getByTestId("stored-in-check")).toHaveCount(1);
  rings.push(await press("stored-take-off"));
  await expect(page.getByTestId("stored-in-check")).toHaveCount(0);
  const stillStored = await items(page).count();
  rings.push(await press("stored-remove-all"));
  const asked = (await page.getByTestId("stored-ask-all").innerText()).replace(/\s+/g, " ").trim();
  rings.push(await press("stored-remove-all-no"));
  const afterNo = await items(page).count();
  await press("stored-remove-all");
  rings.push(await press("stored-remove-all-yes"));
  await expect(stored(page)).toHaveCount(0);
  const said = (await page.getByTestId("upload-message").innerText()).trim();
  const typed = await page.locator("#agentName").inputValue();
  t.actual(`Tab order: ${order.join(" > ")} | focus ring on every control used: ${rings.every(Boolean)} | after use and take off: ${stillStored} stored | asked: "${asked.slice(0, 110)}" | after "No": ${afterNo} | after "Yes": list gone, "${said}" | form still holds "${typed}" | list after: ${(await listOf(page)).ids.length}`);
  expect(order).toEqual(["stored-use", "stored-remove", "stored-use", "stored-remove", "stored-remove-all"]);
  expect(rings.every(Boolean)).toBe(true);
  expect([stillStored, afterNo]).toEqual([2, 2]);
  expect(asked).toMatch(/^Remove all 2 stored pictures for good\? Pictures saved in a case are not touched\./);
  expect(said).toBe("2 stored pictures were removed. What is in the form was not changed.");
  expect(typed).toBe("Typed by hand");
  expect((await listOf(page)).ids.length).toBe(0);
});

ptc({ id: "ST-FL5e-01", req: ["FR-35", "FR-36"], level: "System", technique: "Equivalence partitioning", title: "the worker's message and the admin's record of the same read can no longer be read as a contradiction", input: "the same picture (12 values, offer type \"agent\") read three times: (1) into an empty form; (2) after a reload into a form where the agent name and the phone were typed by hand; (3) once more into the form filled by read 2. Then the admin's record is opened", expected: "(1) \"11 boxes were filled in. 1 more value was read but not put in…\" (the offer type was the same choice already); (2) \"9 boxes were filled in. 3 more values…\", the typed words kept; (3) \"…nothing was changed\"; the admin's record says for each of the three \"The service returned 12 of 12 values. This counts what the service read, not the boxes filled in the form…\"; the district is never filled from a picture" }, async ({ page, t }) => {
  const picture = () => pictureThatReads(OFFER);
  await page.goto("/");
  const one = await readPicture(page, picture());
  const district = await page.locator("#district").inputValue();
  await page.reload();
  await page.fill("#agentName", "My own agent name");
  await page.fill("#phone", "0300 0000001");
  const two = await readPicture(page, picture());
  const kept = await formValues(page);
  const three = await readPicture(page, picture());
  await signIn(page, E2E.admin);
  await page.goto("/admin/reader");
  const rows = await page.locator('[data-testid="reader-log-row"][data-outcome="filled"]').evaluateAll((els) => els.slice(0, 3).map((e) => (e as HTMLElement).querySelectorAll("td")[3].textContent!.trim()));
  t.actual(`(1) "${one.text.slice(0, 150)}" | (2) "${two.text.slice(0, 150)}"; agent name "${kept.agentName}", phone "${kept.phone}", job "${kept.jobTitle}" | (3) "${three.text.slice(0, 120)}" | district after read 1: "${district}" | the admin's three newest rows: ${[...new Set(rows)].map((r) => `"${r}"`).join(" / ")} (${rows.length} rows)`);
  expect(one.text).toMatch(/^The picture was read and 11 boxes were filled in\. 1 more value was read but not put in, because that box already had your own words or the same choice\./);
  expect(two.text).toMatch(/^The picture was read and 9 boxes were filled in\. 3 more values were read but not put in, because those boxes already had your own words or the same choice\./);
  expect(kept).toMatchObject({ agentName: "My own agent name", phone: "0300 0000001", jobTitle: "Truck Driver" });
  expect(three.text).toMatch(/^The picture was read, but every box it could fill already had your own words or the same choice, so nothing was changed\./);
  expect(district).toBe("");
  expect(rows).toHaveLength(3);
  expect([...new Set(rows)]).toEqual(["The service returned 12 of 12 values. This counts what the service read, not the boxes filled in the form: a box the person had filled in already is not overwritten."]);
});

ptc({ id: "ST-FL6-01", req: ["FR-35", "FR-40", "NFR-17"], level: "System", technique: "Performance measurement", title: "a heavy picture is made smaller in the browser before it is sent, so that a stored picture is at most about 1 MB", input: "a PNG of 1500 x 1500 dots of values that do not pack (about 6.7 MB as a file, under the 1600-dot side limit, over the 4 MB upload limit) is chosen and read; then a small PNG of 320 x 200", expected: "the heavy picture is not refused: it is stored as a JPEG of at most 1,000,000 bytes (the stored value pack.picture_target_bytes) with its longest side at most 1600; the small picture is stored exactly as it was (PNG, same bytes)" }, async ({ page, t }) => {
  const heavy = makePng(1500, 1500, { noise: true });
  const small = plain(41);
  await page.goto("/");
  const first = await readPicture(page, asFile(heavy, "heavy.png"));
  const second = await readPicture(page, small);
  const srcs = await items(page).locator("img").evaluateAll((els) => els.map((e) => e.getAttribute("src")!));
  const got: { type: string; bytes: number; width: number }[] = [];
  for (const src of srcs) {
    const r = await page.request.get(src);
    const width = await page.evaluate(async (s) => { const img = new Image(); img.src = s; await img.decode(); return Math.max(img.naturalWidth, img.naturalHeight); }, src);
    got.push({ type: r.headers()["content-type"], bytes: (await r.body()).length, width });
  }
  t.actual(`heavy file ${heavy.length.toLocaleString("en")} bytes -> ${first.outcome}; stored as ${got[0]?.type}, ${got[0]?.bytes.toLocaleString("en")} bytes, longest side ${got[0]?.width} | small file ${small.buffer.length} bytes -> ${second.outcome}; stored as ${got[1]?.type}, ${got[1]?.bytes} bytes`);
  expect(heavy.length).toBeGreaterThan(4_194_304);
  expect(first.outcome).toBe("nothing_read");
  expect(got[0].type).toBe("image/jpeg");
  expect(got[0].bytes).toBeLessThanOrEqual(1_000_000);
  expect(got[0].width).toBeLessThanOrEqual(1600);
  expect(got[1]).toMatchObject({ type: "image/png", bytes: small.buffer.length });
});

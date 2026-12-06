/** Checklist items of NFR-15 that a browser can check, and the wording inspection of NFR-19 and NFR-20 on the screens. */
import { expect, test } from "@playwright/test";
import { E2E } from "../support/e2eAccounts";
import { check, shot, signIn } from "../support/e2e";
import { ptc } from "../support/ptc";

test.describe.configure({ mode: "serial" });

const FORBIDDEN = /\bsafe\b|guarante|\bgenuine\b|\bfraudster|\bcriminal|\bscammer|\bAI\b|artificial intelligence|\bGPT\b|\bLLM\b/i;

ptc({ id: "ST-K1", req: ["NFR-15", "FR-11"], level: "System", technique: "Use-case / scenario", title: "a check made with the keyboard alone", input: "visitor; Tab to the skip link, Enter; Tab to each field and type; Enter in the last text field to submit; no mouse", expected: "the result is shown; the keyboard focus moves to the result; every field reached by Tab shows a visible focus ring" }, async ({ page, t }) => {
  await page.goto("/");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "Skip to the main content" })).toBeFocused();
  await page.keyboard.press("Enter");
  let reached = false;
  for (let i = 0; i < 20 && !reached; i++) {
    await page.keyboard.press("Tab");
    reached = await page.evaluate(() => document.activeElement?.id === "agentName");
  }
  expect(reached).toBe(true);
  const ring = await page.evaluate(() => getComputedStyle(document.activeElement!).outlineStyle + " " + getComputedStyle(document.activeElement!).outlineWidth);
  await page.keyboard.type("Northgate Falcon Overseas Services");
  await page.keyboard.press("Tab");
  await page.keyboard.type("9001/PWR");
  await page.keyboard.press("Tab");
  await page.keyboard.type("091-9000111");
  await page.keyboard.press("Tab");
  await page.keyboard.type("Peshawar");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("result")).toBeVisible();
  const focusInResult = await page.evaluate(() => !!document.activeElement?.querySelector('[data-testid="result"]'));
  t.actual(`result shown; focus on the result area: ${focusInResult}; focus ring on the field: ${ring}`);
  expect(focusInResult).toBe(true);
  expect(ring).toBe("solid 3px");
});

ptc({ id: "ST-K2", req: ["NFR-15", "FR-09", "FR-02"], level: "System", technique: "Use-case / scenario", title: "sign-in and the admin screens with the keyboard alone", input: "type the admin's details and press Enter; Tab through the header to Upload Bureau pages, Import records, Roles and Sign out", expected: "signed in by Enter; each of the four header items can be reached by Tab and opened with Enter" }, async ({ page, t }) => {
  await page.goto("/sign-in");
  await page.locator("#signInName").focus();
  await page.keyboard.type(E2E.admin.name);
  await page.keyboard.press("Tab");
  await page.keyboard.type(E2E.admin.password);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("signed-in-as")).toBeVisible();
  const opened: string[] = [];
  for (const [name, heading] of [["Upload Bureau pages", "Upload saved pages"], ["Import records", "Import records"], ["Roles", "Give or take away a role"]] as const) {
    await page.goto("/");
    let ok = false;
    for (let i = 0; i < 12 && !ok; i++) {
      await page.keyboard.press("Tab");
      ok = await page.evaluate((n) => document.activeElement?.textContent?.trim() === n, name);
    }
    expect(ok).toBe(true);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("heading", { level: 1 })).toContainText(heading);
    opened.push(name);
  }
  await page.goto("/");
  let onSignOut = false;
  for (let i = 0; i < 14 && !onSignOut; i++) { await page.keyboard.press("Tab"); onSignOut = await page.evaluate(() => document.activeElement?.textContent?.trim() === "Sign out"); }
  expect(onSignOut).toBe(true);
  await page.keyboard.press("Enter");
  await expect(page.getByRole("link", { name: "Sign in" })).toBeVisible();
  t.actual(`signed in with Enter; opened by keyboard: ${opened.join(", ")}; signed out by keyboard`);
});

ptc({ id: "ST-Z1", req: ["NFR-15"], level: "System", technique: "Guideline-based", title: "text stays readable at 200% zoom", input: "the offer screen with a result, the sign-up screen and the upload screen in a 1280 px window zoomed to 200% (the same as a 640 px wide page)", expected: "no sideways scrolling of the page; no text smaller than 12 px; nothing cut off" }, async ({ page, t }) => {
  await page.setViewportSize({ width: 640, height: 450 });
  const out: string[] = [];
  const measure = async (name: string) => {
    const m = await page.evaluate(() => {
      const de = document.documentElement;
      let smallest = 99;
      for (const el of Array.from(document.querySelectorAll("body *"))) {
        if (!(el as HTMLElement).innerText?.trim() || el.children.length > 0) continue;
        if (el.closest(".sr-only")) continue;
        smallest = Math.min(smallest, parseFloat(getComputedStyle(el).fontSize));
      }
      return { overflow: de.scrollWidth - de.clientWidth, smallest };
    });
    out.push(`${name}: sideways overflow ${m.overflow} px, smallest text ${m.smallest} px`);
    expect(m.overflow).toBeLessThanOrEqual(0);
    expect(m.smallest).toBeGreaterThanOrEqual(12);
  };
  await check(page, { agentName: "Northgate Falcon Overseas Servises", phone: "0300-5550000", officeCity: "Quetta" });
  await measure("result");
  await shot(page, "23-result-at-200-percent-zoom");
  await page.goto("/sign-up");
  await measure("create account");
  await signIn(page, E2E.admin);
  await page.goto("/admin/import");
  await measure("upload");
  await page.goto("/admin/imports");
  await measure("import records (the wide table scrolls inside its own box)");
  t.actual(out.join(" | "));
});

ptc({ id: "ST-U1", req: ["NFR-15"], level: "System", technique: "Guideline-based", title: "Urdu text typed into the offer is shown right to left", input: `offer text "ڈرائیور کی نوکری، ویزا تیار ہے" and agent name "Northgate Falcon Overseas Services"`, expected: "the Urdu text is shown back unchanged and the browser lays it out right to left. (The screens themselves are in English only in Increment 1; Urdu screens are open issue 6.)" }, async ({ page, t }) => {
  const urdu = "ڈرائیور کی نوکری، ویزا تیار ہے";
  await check(page, { agentName: "Northgate Falcon Overseas Services", offerText: urdu });
  const dd = page.locator('[data-testid="offer-echo"] dd[data-field="Words of the offer"]');
  await expect(dd).toHaveText(urdu);
  const rtl = await dd.evaluate((el) => {
    const range = document.createRange();
    const node = el.firstChild!;
    range.setStart(node, 0); range.setEnd(node, 1);
    const first = range.getBoundingClientRect();
    range.setStart(node, node.textContent!.length - 1); range.setEnd(node, node.textContent!.length);
    const last = range.getBoundingClientRect();
    return first.left > last.left;
  });
  t.actual(`shown back unchanged; first letter is to the right of the last letter: ${rtl}`);
  expect(rtl).toBe(true);
});

ptc({ id: "ST-W1", req: ["NFR-20", "NFR-19"], level: "System", technique: "Inspection", title: "wording of every screen and of results of every kind", input: "the visible text of: home, sign-in, create account, upload, import records, roles, the admins-only message, and 12 results that between them show every kind of finding", expected: `none uses the words "safe", "guaranteed" or "genuine", calls anyone a criminal or a fraudster, or carries any assistant or AI branding (the one notice above the upload part, which tells the worker that a picture is sent to an outside AI service, is left out of the scan from Increment 3 on); every result names the Bureau as the source` }, async ({ page, t }) => {
  const texts: [string, string][] = [];
  // Increment 3: the notice above the upload part names "an outside AI service" in the owner's own words (he ordered that the worker
  // be told this before uploading). That one notice is taken out before the scan; everything else on the screen is scanned as before.
  const grab = async (name: string) => {
    let text = await page.locator("body").innerText();
    for (const notice of await page.getByTestId("upload-privacy").allInnerTexts()) text = text.replace(notice, "");
    texts.push([name, text]);
  };
  for (const url of ["/", "/sign-in", "/sign-up"]) { await page.goto(url); await grab(url); }
  const offers = [
    { licenceNumber: "9001/PWR", agentName: "Northgate Falcon Overseas Services", phone: "091-9000111", officeCity: "Peshawar" }, { licenceNumber: "9001/PWR", agentName: "Someone Else Entirely", phone: "1234567", officeCity: "Quetta" },
    { licenceNumber: "9002/LHR" }, { licenceNumber: "9003/KAR" }, { licenceNumber: "9004/RWP" }, { licenceNumber: "9005/SKT" }, { licenceNumber: "9006/GRT" }, { licenceNumber: "9007/PWR" },
    { licenceNumber: "99999/LHR", agentName: "Qqqq Wwww" }, { licenceNumber: "what" }, { agentName: "Northgate Falcon Overseas Servises", phone: "0300-5550000" }, { agentName: "Northgate Falcon Overseas Servises" },
  ];
  let naming = 0;
  for (const [i, o] of offers.entries()) { await check(page, o); await grab(`result ${i + 1}`); if (texts[texts.length - 1][1].includes("Bureau of Emigration and Overseas Employment")) naming++; }
  await signIn(page, E2E.worker);
  await page.goto("/admin/import"); await grab("admins-only message");
  await signIn(page, E2E.admin);
  for (const url of ["/admin/import", "/admin/imports", "/admin/accounts"]) { await page.goto(url); await grab(url); }
  const bad = texts.filter(([, text]) => FORBIDDEN.test(text)).map(([name, text]) => `${name}: "${text.match(FORBIDDEN)![0]}"`);
  t.actual(`${texts.length} screens and results read; ${bad.length} with a forbidden word${bad.length ? ` (${bad.join("; ")})` : ""}; ${naming} of ${offers.length} results name the Bureau`);
  expect(bad).toEqual([]);
  expect(naming).toBe(offers.length);
});

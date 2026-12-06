/**
 * Fix round after the live test, in a real browser: problem 5a (once, the first press of "Sign out" did not
 * sign out) and problem 5b (the sign-up form lost the district after a message, and a message stayed under
 * a box after the box was changed).
 *
 * The sign-out cases press the button in every situation that was thought of as a cause: before the page's
 * scripts have loaded, twice quickly, on a page brought back with the Back button, with scripts switched
 * off, on a page that was loaded before a new version of the site was deployed, and when the session was
 * already closed elsewhere. Each case checks three things: the browser lands on the signed-out page, the
 * cookie is gone, and the old session no longer opens anything on the server.
 */
import { expect, test, type BrowserContext, type Page } from "@playwright/test";
import { E2E } from "../support/e2eAccounts";
import { signIn } from "../support/e2e";
import { ptc } from "../support/ptc";

const COOKIE = "dg_session";
const session = async (ctx: BrowserContext) => (await ctx.cookies()).find((c) => c.name === COOKIE)?.value ?? null;

/** Does the server still accept this session? Asked from a new browser that holds only that cookie. */
async function serverAccepts(page: Page, token: string): Promise<boolean> {
  const origin = new URL(page.url()).origin;
  const ctx = await page.context().browser()!.newContext({ baseURL: origin });
  await ctx.addCookies([{ name: COOKIE, value: token, url: origin }]);
  const p = await ctx.newPage();
  await p.goto("/account");
  const accepted = (await p.getByTestId("signed-in-as").count()) > 0;
  await ctx.close();
  return accepted;
}

/** After the press: where the browser is, what the header shows after a reload, the cookie, and the server's side. */
async function outcome(page: Page, token: string) {
  await page.waitForLoadState("load");
  await page.waitForTimeout(400);
  const url = new URL(page.url());
  const said = await page.getByTestId("signed-out").count();
  await page.reload();
  const header = (await page.getByTestId("signed-in-as").count()) > 0 ? "signed in" : (await page.getByRole("link", { name: "Sign in" }).count()) > 0 ? "signed out" : "unknown";
  return { at: url.pathname + url.search, said: said === 1, header, cookie: (await session(page.context())) ? "still there" : "gone", server: (await serverAccepts(page, token)) ? "session still open" : "session closed" };
}
const SIGNED_OUT = { at: "/sign-in?signed-out=1", said: true, header: "signed out", cookie: "gone", server: "session closed" };
const tell = (o: Awaited<ReturnType<typeof outcome>>) => `at ${o.at}; "You have signed out." shown: ${o.said}; header after a reload: ${o.header}; cookie ${o.cookie}; on the server: ${o.server}`;
/** The Back button. The browser may bring the page back from its own store or load it again; either is fine here. */
const back = async (page: Page) => { await page.goBack({ waitUntil: "commit" }).catch(() => {}); await page.waitForLoadState("load").catch(() => {}); await page.waitForTimeout(300); };
const button = (page: Page) => page.getByRole("button", { name: "Sign out" });

test.describe("Sign out with one press (FR-09)", () => {
  ptc({ id: "ST-FL5a-01", req: ["FR-09"], level: "System", technique: "State transition", title: "one press signs out when it comes before the page's scripts have loaded", input: "the admin signs in; the home page is opened with every script file of the site held back (as on a slow line); \"Sign out\" is pressed at once", expected: "the browser lands on /sign-in?signed-out=1 with \"You have signed out.\"; after a reload the header shows \"Sign in\"; the cookie is gone; the old session opens nothing on the server" }, async ({ page, t }) => {
    await signIn(page, E2E.admin);
    const token = (await session(page.context()))!;
    let held = 0;
    await page.route("**/_next/static/**/*.js", async (route) => { held++; await new Promise((r) => setTimeout(r, 4000)); await route.continue().catch(() => {}); });
    await page.goto("/", { waitUntil: "commit" });
    await button(page).waitFor();
    await button(page).click({ noWaitAfter: true });
    await page.waitForURL(/\/sign-in/, { timeout: 20_000 }).catch(() => {});
    await page.unroute("**/_next/static/**/*.js");
    const o = await outcome(page, token);
    t.actual(`script files held back: ${held} | ${tell(o)}`);
    expect(held).toBeGreaterThan(0);
    expect(o).toEqual(SIGNED_OUT);
  });

  ptc({ id: "ST-FL5a-02", req: ["FR-09"], level: "System", technique: "Guideline-based", title: "one press signs out with scripts switched off in the browser", input: "a browser with JavaScript off that holds the admin's session; \"Sign out\" is pressed on the home page", expected: "signed out in the same three ways (page, cookie, server)" }, async ({ page, t }) => {
    await signIn(page, E2E.admin);
    const token = (await session(page.context()))!;
    const origin = new URL(page.url()).origin;
    const ctx = await page.context().browser()!.newContext({ baseURL: origin, javaScriptEnabled: false });
    await ctx.addCookies([{ name: COOKIE, value: token, url: origin }]);
    const p = await ctx.newPage();
    await p.goto("/");
    const before = await p.getByTestId("signed-in-as").count();
    await button(p).click();
    const o = await outcome(p, token);
    await ctx.close();
    t.actual(`signed in before the press: ${before === 1} | ${tell(o)}`);
    expect(before).toBe(1);
    expect(o).toEqual(SIGNED_OUT);
  });

  ptc({ id: "ST-FL5a-03", req: ["FR-09"], level: "System", technique: "Guideline-based", title: "a quick double press signs out and shows no fault", input: "the admin signs in; \"Sign out\" is pressed twice at once (a double click)", expected: "signed out in the same three ways; no error page" }, async ({ page, t }) => {
    await signIn(page, E2E.admin);
    const token = (await session(page.context()))!;
    await button(page).dblclick({ noWaitAfter: true }).catch(() => {});
    await page.waitForURL(/\/sign-in/, { timeout: 20_000 }).catch(() => {});
    const o = await outcome(page, token);
    const fault = await page.getByText(/Application error|Refused|500|could not/i).count();
    t.actual(`${tell(o)} | fault text on the page: ${fault}`);
    expect(o).toEqual(SIGNED_OUT);
    expect(fault).toBe(0);
  });

  ptc({ id: "ST-FL5a-04", req: ["FR-09"], level: "System", technique: "State transition", title: "one press signs out on a page brought back with the Back button after many page changes and reloads", input: "the admin signs in, opens the home page, the import record, \"Picture reading\" and \"My account\", reloads three times, goes Back twice; then presses \"Sign out\"", expected: "signed out in the same three ways. Going Back after that and reloading does not show the signed-in header again" }, async ({ page, t }) => {
    await signIn(page, E2E.admin);
    const token = (await session(page.context()))!;
    for (const path of ["/", "/admin/imports", "/admin/reader", "/account"]) await page.goto(path);
    for (let i = 0; i < 3; i++) await page.reload();
    await back(page); await back(page);
    const from = new URL(page.url()).pathname;
    await button(page).click();
    await page.waitForURL(/\/sign-in/, { timeout: 20_000 }).catch(() => {});
    const o = await outcome(page, token);
    await back(page);
    await page.reload();
    const shown = (await page.getByTestId("signed-in-as").count()) > 0 ? "signed in" : "signed out";
    t.actual(`pressed on ${from} | ${tell(o)} | after Back and a reload the header shows: ${shown}`);
    expect(o).toEqual(SIGNED_OUT);
    expect(shown).toBe("signed out");
  });

  ptc({ id: "ST-FL5a-05", req: ["FR-09", "NFR-08"], level: "System", technique: "Guideline-based", title: "one press signs out on a page that was loaded before a new version of the site was deployed", input: "the admin signs in and has the home page open; a new deployment is imitated: every request this page makes to a function of the old version (a request that carries the name of a server function) is answered as the new version would answer, \"not found\"; then \"Sign out\" is pressed", expected: "signed out in the same three ways: the press does not depend on a function name that belongs to one version of the site" }, async ({ page, t }) => {
    await signIn(page, E2E.admin);
    const token = (await session(page.context()))!;
    await page.goto("/");
    await page.waitForLoadState("networkidle");
    let oldCalls = 0;
    await page.route("**/*", async (route) => {
      const req = route.request();
      const body = req.method() === "POST" ? req.postData() ?? "" : "";
      if (req.method() === "POST" && (req.headers()["next-action"] || /\$ACTION_ID_|\$ACTION_REF_/.test(body))) { oldCalls++; await route.fulfill({ status: 404, contentType: "text/plain", headers: { "x-nextjs-action-not-found": "1" }, body: "Server action not found." }); return; }
      await route.continue();
    });
    await button(page).click({ noWaitAfter: true });
    await page.waitForURL(/\/sign-in/, { timeout: 8_000 }).catch(() => {});
    await page.unroute("**/*");
    const o = await outcome(page, token);
    t.actual(`requests to a function of the old version made by the press: ${oldCalls} | ${tell(o)}`);
    expect(o).toEqual(SIGNED_OUT);
    expect(oldCalls).toBe(0);
  });

  ptc({ id: "ST-FL5a-06", req: ["FR-09", "NFR-13"], level: "System", technique: "Decision table", title: "the sign-out address: closed session, no session, a request from another site, and a plain link", input: "(a) \"Sign out\" pressed in a tab whose session was already closed from another tab; (b) POST /api/sign-out with no cookie; (c) POST from another site (Origin https://example.org) with the admin's cookie; (d) GET /api/sign-out; (e) /sign-in?signed-out=1 opened by someone who is signed in", expected: "(a) lands signed out, no fault; (b) 303 to the sign-in page; (c) 403 and the session stays open; (d) 405: a link or picture cannot sign anyone out; (e) the page does not say \"You have signed out.\"; it says who is signed in" }, async ({ page, t }) => {
    await signIn(page, E2E.admin);
    const token = (await session(page.context()))!;
    const origin = new URL(page.url()).origin;
    const cross = await page.request.post("/api/sign-out", { headers: { origin: "https://example.org" }, maxRedirects: 0 });
    const stillOpen = await serverAccepts(page, token);
    const get = await page.request.get("/api/sign-out", { maxRedirects: 0 });
    await page.goto("/sign-in?signed-out=1");
    const e = { saidOut: await page.getByTestId("signed-out").count(), saidIn: (await page.getByTestId("already-signed-in").innerText().catch(() => "")).trim() };
    // (a) the session is closed from another tab; this tab still shows the signed-in header.
    const other = await page.context().newPage();
    await page.goto("/");
    await other.goto("/account");
    await button(other).click();
    await other.waitForURL(/\/sign-in/);
    await other.close();
    await button(page).click();
    await page.waitForURL(/\/sign-in/, { timeout: 20_000 }).catch(() => {});
    const a = await outcome(page, token);
    const bare = await page.context().browser()!.newContext({ baseURL: origin });
    const none = await bare.request.post("/api/sign-out", { headers: { origin }, maxRedirects: 0 });
    await bare.close();
    t.actual(`(a) ${tell(a)} | (b) ${none.status()} to ${none.headers().location} | (c) ${cross.status()}, session still open: ${stillOpen} | (d) ${get.status()} | (e) "You have signed out." shown: ${e.saidOut === 1}; says: "${e.saidIn}"`);
    expect(a).toEqual(SIGNED_OUT);
    expect([none.status(), none.headers().location]).toEqual([303, "/sign-in?signed-out=1"]);
    expect([cross.status(), stillOpen]).toEqual([403, true]);
    expect(get.status()).toBe(405);
    expect(e.saidOut).toBe(0);
    expect(e.saidIn).toBe(`You are signed in as ${E2E.admin.name}. To use another account, sign out first or sign in below.`);
  });
});

test.describe("The sign-up and sign-in forms after a message (FR-08, FR-09)", () => {
  const nameError = (page: Page) => page.locator("#name-error");
  const passwordError = (page: Page) => page.locator("#password-error");
  const districtError = (page: Page) => page.locator("#district-error");
  const chosen = (page: Page) => page.locator("#districtId").evaluate((el) => { const s = el as HTMLSelectElement; return s.options[s.selectedIndex].text; });
  const submit = async (page: Page) => { const round = await page.locator("form[data-round]").getAttribute("data-round"); await page.getByRole("button", { name: "Create account" }).click(); await expect(page.locator("form[data-round]")).not.toHaveAttribute("data-round", round!); };

  ptc({ id: "ST-FL5b-01", req: ["FR-08", "NFR-08"], level: "System", technique: "Equivalence partitioning", title: "after a message the sign-up form keeps the sign-in name and the district, and never the password", input: "three tries, each with the district Swat chosen: (1) \"abc\" as the email with a good password; (2) a good email with a 5-character password; (3) both wrong", expected: "after each: the message is under the right box, the sign-in name box holds what was typed, the district list still shows Swat, the password box is empty and the hint says to type it again; no account was created" }, async ({ page, t }) => {
    const tries: [string, string][] = [["abc", "good-password-1"], ["fixlive.signup@departguard.test", "12345"], ["abc", "12345"]];
    const got: string[] = [];
    for (const [name, password] of tries) {
      await page.goto("/sign-up");
      await page.fill("#signInName", name);
      await page.fill("#password", password);
      await page.selectOption("#districtId", { label: "Swat" });
      await submit(page);
      const state = { name: await page.locator("#signInName").inputValue(), district: await chosen(page), password: await page.locator("#password").inputValue(), nameMsg: await nameError(page).count(), passwordMsg: await passwordError(page).count(), hint: /type it again/.test(await page.locator("#password-hint").innerText()), at: new URL(page.url()).pathname };
      got.push(`"${name}" / ${password.length} characters -> name box "${state.name}", district ${state.district}, password box "${state.password}", messages under name/password: ${state.nameMsg}/${state.passwordMsg}, hint to type again: ${state.hint}`);
      expect(state).toEqual({ name, district: "Swat", password: "", nameMsg: name === "abc" ? 1 : 0, passwordMsg: password.length < 8 ? 1 : 0, hint: true, at: "/sign-up" });
    }
    t.actual(got.join(" | "));
  });

  ptc({ id: "ST-FL5b-02", req: ["FR-08", "NFR-08"], level: "System", technique: "State transition", title: "the message under a box goes away when that box is changed, and only that one; a new press checks again", input: "\"abc\", a 5-character password and no district are sent (3 messages). Then: the email box is changed; the district is chosen; the password is typed. Then \"abc\" is sent again with a good password", expected: "3 messages; after changing the email box only its message is gone (the other 2 stay); after choosing the district its message goes; after typing in the password box its message goes; sent again with \"abc\": the email message is back, the district is kept; then a good email creates the account" }, async ({ page, t }) => {
    const count = async () => `${await nameError(page).count()}${await passwordError(page).count()}${await districtError(page).count()}`;
    await page.goto("/sign-up");
    await page.fill("#signInName", "abc");
    await page.fill("#password", "12345");
    await submit(page);
    const steps = [await count()];
    await page.locator("#signInName").pressSequentially("d");
    steps.push(await count());
    const invalid = await page.locator("#signInName").getAttribute("aria-invalid");
    await page.selectOption("#districtId", { label: "Swat" });
    steps.push(await count());
    await page.fill("#password", "good-password-1");
    steps.push(await count());
    await page.fill("#signInName", "abc");
    await submit(page);
    steps.push(await count());
    const district = await chosen(page);
    await page.fill("#signInName", "fixlive.signup2@departguard.test");
    await page.fill("#password", "good-password-1");
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByTestId("signed-in-as")).toContainText("fixlive.signup2@departguard.test");
    t.actual(`messages under name, password, district (1 = shown): sent ${steps[0]} > email changed ${steps[1]} (box still marked wrong: ${invalid}) > district chosen ${steps[2]} > password typed ${steps[3]} > "abc" sent again ${steps[4]}, district still ${district} > good email: account created and signed in`);
    expect(steps).toEqual(["111", "011", "010", "000", "100"]);
    expect(invalid).toBe("false");
    expect(district).toBe("Swat");
  });

  ptc({ id: "ST-FL5b-03", req: ["FR-09", "NFR-08"], level: "System", technique: "State transition", title: "the sign-in form keeps the sign-in name after a refusal, never the password, and the message goes when a box is changed", input: "the admin's sign-in name with a wrong password; then one letter is typed in the password box; then the right password is sent", expected: "refused with the one general message; the name box still holds the name, the password box is empty; the message goes when the password box is changed; the right password signs in" }, async ({ page, t }) => {
    await page.goto("/sign-in");
    await page.fill("#signInName", E2E.admin.name);
    await page.fill("#password", "wrong-password-1");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByTestId("sign-in-error")).toBeVisible();
    const said = (await page.getByTestId("sign-in-error").innerText()).trim();
    const kept = { name: await page.locator("#signInName").inputValue(), password: await page.locator("#password").inputValue() };
    await page.locator("#password").pressSequentially("s");
    const after = await page.getByTestId("sign-in-error").count();
    await page.fill("#password", E2E.admin.password);
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page.getByTestId("signed-in-as")).toContainText(E2E.admin.name);
    t.actual(`refused: "${said}" | name box "${kept.name}", password box "${kept.password}" | message after a letter is typed: ${after} | right password: signed in`);
    expect(kept).toEqual({ name: E2E.admin.name, password: "" });
    expect(after).toBe(0);
  });
});

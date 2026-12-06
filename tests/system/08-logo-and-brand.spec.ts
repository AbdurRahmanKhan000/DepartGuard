/** The owner's logo in the header and as the site icon, the brand green, and no green on or around a verdict. */
import { expect, test, type Page } from "@playwright/test";
import { check, shot, verdict } from "../support/e2e";
import { ptc } from "../support/ptc";

/** Every colour the browser really paints for an element and everything inside it (background, border, text), as r,g,b with its opacity. */
async function paintedColours(page: Page, selector: string): Promise<{ where: string; rgb: [number, number, number] }[]> {
  return page.locator(selector).first().evaluate((root) => {
    const canvas = document.createElement("canvas"); canvas.width = canvas.height = 1;
    const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
    const toRgb = (css: string): [number, number, number, number] => { ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = "#000"; ctx.fillStyle = css; ctx.fillRect(0, 0, 1, 1); const d = ctx.getImageData(0, 0, 1, 1).data; return [d[0], d[1], d[2], d[3]]; };
    const out: { where: string; rgb: [number, number, number] }[] = [];
    for (const el of [root, ...root.querySelectorAll("*")]) {
      const s = getComputedStyle(el);
      const props: [string, string][] = [["background", s.backgroundColor], ["text", s.color]];
      if (parseFloat(s.borderTopWidth) > 0) props.push(["border", s.borderTopColor]);
      for (const [name, css] of props) { const [r, g, b, a] = toRgb(css); if (a > 0) out.push({ where: `${el.tagName.toLowerCase()}${el.getAttribute("data-testid") ? `[${el.getAttribute("data-testid")}]` : ""} ${name}`, rgb: [r, g, b] }); }
    }
    return out;
  });
}
/** Green: the hue lies between yellow-green and blue-green and the colour is not a grey. */
function isGreen([r, g, b]: [number, number, number]): boolean {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (max - min < 16) return false; // a grey
  const hue = max === g ? 60 * ((b - r) / (max - min)) + 120 : max === r ? (60 * ((g - b) / (max - min)) + 360) % 360 : 60 * ((r - g) / (max - min)) + 240;
  return hue >= 75 && hue <= 185;
}

test.describe("Logo and brand colour", () => {
  ptc({ id: "ST-13", req: ["FR-31", "NFR-20"], level: "System", technique: "Inspection", title: "no green on or around the verdict, and no tick or logo anywhere in a result", input: `three results: "No red flags found" (direct offer, Rs 9,200 to the company's account), Caution (the same with Rs 9,201) and Danger (Rs 600,000 in cash without a receipt); for each, every colour painted in the verdict banner and in the block that follows it, and the whole result searched for tick marks, pictures and the brand green`, expected: "no green colour in any banner or in the block after it; the banner colours are slate, amber and red; no tick mark, no picture and no brand-green colour anywhere in the three results" }, async ({ page, t }) => {
    const offers = [
      { amountAsked: "9200", paymentRoute: "Bank account in the company's name" },
      { amountAsked: "9201", paymentRoute: "Bank account in the company's name" },
      { amountAsked: "600000", paymentRoute: "Cash without a receipt" },
    ];
    const rows: string[] = [];
    const labels: string[] = [];
    for (const o of offers) {
      await check(page, { offerType: "direct", destinationCountry: "Qatar", jobTitle: "Cook", district: "Peshawar", ...o });
      const v = await verdict(page);
      labels.push(v.label);
      const banner = await paintedColours(page, '[data-testid="verdict"]');
      const next = await paintedColours(page, '[data-testid="verdict"] + *');
      const whole = await paintedColours(page, '[data-testid="result"]');
      const greenBanner = banner.filter((c) => isGreen(c.rgb));
      const greenNext = next.filter((c) => isGreen(c.rgb));
      const brand = whole.filter((c) => c.rgb[0] === 3 && c.rgb[1] === 55 && c.rgb[2] === 27);
      const text = await page.getByTestId("result").innerText();
      const ticks = (text.match(/[✓✔☑✅]/g) ?? []).length;
      const pictures = await page.getByTestId("result").locator("img, svg, picture, canvas").count();
      const box = banner[0].rgb, edge = banner.find((c) => c.where.endsWith("border"))!.rgb;
      rows.push(`${v.label}: banner background rgb(${box.join(",")}), border rgb(${edge.join(",")}); ${banner.length} colours in the banner, green ${greenBanner.length}; block after it: ${next.length} colours, green ${greenNext.length}; brand green in the result ${brand.length}; tick marks ${ticks}; pictures ${pictures}`);
      expect(greenBanner).toEqual([]);
      expect(greenNext).toEqual([]);
      expect(brand).toEqual([]);
      expect(ticks).toBe(0);
      expect(pictures).toBe(0);
      // red for Danger, amber for Caution, grey-blue (slate) for "No red flags found": the red part is never the smallest for the first two, and slate is nearly grey
      if (v.level === "danger") expect(edge[0]).toBeGreaterThan(edge[1] + 60);
      if (v.level === "caution") { expect(edge[0]).toBeGreaterThan(edge[2] + 60); expect(edge[0]).toBeGreaterThan(edge[1]); }
      if (v.level === "no_red_flags") { expect(Math.max(...edge) - Math.min(...edge)).toBeLessThan(60); expect(edge[2]).toBeGreaterThanOrEqual(edge[1]); }
    }
    t.actual(rows.join(" || "));
    expect(labels).toEqual(["No red flags found", "Caution", "Danger"]);
  });

  ptc({ id: "ST-14", req: ["NFR-14", "NFR-15"], level: "System", technique: "Guideline-based", title: "the owner's logo is in the header at desktop width and at 360 px, and is the site icon", input: "the home page at 1280 px and at 360 px; the header, the logo pictures, the icon link of the page", expected: `1280 px: the full logo (mark, name, tagline) is shown, loaded, with the text alternative "DepartGuard", and no separate name beside it; 360 px: the mark alone is shown and the page is not wider than the screen; the page icon is an SVG that is the same file as the mark; the button is the logo's green with white text` }, async ({ page, t }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto("/");
    const full = page.getByTestId("logo-full"), mark = page.getByTestId("logo-mark");
    const loaded = (l: typeof full) => l.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0);
    const size = async (l: typeof full) => { const b = await l.boundingBox(); return b ? `${Math.round(b.width)} x ${Math.round(b.height)} px` : "not shown"; };
    const desktop = { full: await full.isVisible(), mark: await mark.isVisible(), loaded: await loaded(full), alt: await full.getAttribute("alt"), size: await size(full), text: (await page.getByTestId("brand").innerText()).trim() };
    const button = await page.getByRole("button", { name: "Check this offer" }).evaluate((el) => { const s = getComputedStyle(el); return `${s.backgroundColor} / ${s.color}`; });
    await page.locator("header").screenshot({ path: "reports/screenshots/42-header-desktop-1280.png" });
    await shot(page, "43-home-desktop-1280-with-logo");
    const icon = await page.locator('link[rel="icon"]').first().getAttribute("href");
    const iconBody = await (await page.request.get(icon!)).text();
    const markBody = await (await page.request.get("/logo-mark.svg")).text();
    const fullStatus = (await page.request.get("/logo-full.svg")).status();

    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto("/");
    const phone = { full: await full.isVisible(), mark: await mark.isVisible(), loaded: await loaded(mark), alt: await mark.getAttribute("alt"), size: await size(mark), overflow: await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth) };
    await page.locator("header").screenshot({ path: "reports/screenshots/44-header-phone-360.png" });
    await shot(page, "45-home-phone-360-with-logo");
    const signedOutLinks = await page.locator("header a").count();

    t.actual(`1280 px: full logo shown ${desktop.full} (${desktop.size}), loaded ${desktop.loaded}, alt "${desktop.alt}", mark alone shown ${desktop.mark}, text beside it "${desktop.text}"; button ${button}; icon ${icon?.split("?")[0]}, same as the mark: ${iconBody === markBody}; logo-full.svg answered ${fullStatus} || 360 px: mark shown ${phone.mark} (${phone.size}), loaded ${phone.loaded}, alt "${phone.alt}", full logo shown ${phone.full}, page wider than the screen by ${phone.overflow} px; header links ${signedOutLinks}`);
    expect(desktop).toMatchObject({ full: true, mark: false, loaded: true, alt: "DepartGuard", text: "" });
    expect(phone).toMatchObject({ full: false, mark: true, loaded: true, alt: "DepartGuard", overflow: 0 });
    expect(icon).toMatch(/icon.*\.svg|\/icon/);
    expect(iconBody).toBe(markBody);
    expect(fullStatus).toBe(200);
    expect(button).toBe("rgb(3, 55, 27) / rgb(255, 255, 255)");
  });
});

/** The owner's logo and the brand colour (chosen by the owner on 6 December 2026). */
import fs from "node:fs";
import path from "node:path";
import { describe, expect } from "vitest";
import { tc } from "../support/tc";

const root = path.join(__dirname, "..", "..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

/** WCAG 2 relative luminance and contrast ratio of two colours written as #rrggbb. */
function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
const contrast = (a: string, b: string) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

describe("Logo and brand colour", () => {
  tc({ id: "UT-BR-01", req: ["NFR-15"], level: "Unit", technique: "Guideline-based", title: "the brand green and its darker shade have enough contrast wherever they carry text", input: "the two brand colours in src/app/globals.css, against white (button text on the brand colour; brand-coloured links on a white card) and against the page background #f6f8fa", expected: "brand #03371b, the logo's green; every ratio at least 4.5 to 1 (WCAG AA for normal text); the darker shade is darker than the brand colour" }, (t) => {
    const css = read("src/app/globals.css");
    const brand = /--color-brand:\s*(#[0-9a-f]{6})/i.exec(css)![1].toLowerCase();
    const dark = /--color-brand-dark:\s*(#[0-9a-f]{6})/i.exec(css)![1].toLowerCase();
    const ratios = { "white on brand": contrast("#ffffff", brand), "white on brand-dark": contrast("#ffffff", dark), "brand on white": contrast(brand, "#ffffff"), "brand on page background": contrast(brand, "#f6f8fa") };
    t.actual(`brand ${brand}, darker ${dark}; ${Object.entries(ratios).map(([k, v]) => `${k} ${v.toFixed(2)}:1`).join("; ")}`);
    expect(brand).toBe("#03371b");
    for (const v of Object.values(ratios)) expect(v).toBeGreaterThanOrEqual(4.5);
    expect(luminance(dark)).toBeLessThan(luminance(brand));
    expect(css).not.toMatch(/#0b4f6c|#083b52/i); // the old teal is gone
  });
  tc({ id: "UT-BR-02", req: ["NFR-16"], level: "Unit", technique: "Inspection", title: "the logo files are plain vector text in the logo's one green, and the site icon is the mark", input: "public/logo-mark.svg, public/logo-full.svg, src/app/icon.svg", expected: "each is an SVG with paths only (no picture inside, no script, no link), every fill #03371B, named DepartGuard; the icon is the same file as the mark; no PNG, JPEG, ICO or WebP file under public/ or src/" }, (t) => {
    const mark = read("public/logo-mark.svg"), full = read("public/logo-full.svg"), icon = read("src/app/icon.svg");
    const fills = (s: string) => [...new Set([...s.matchAll(/fill="([^"]+)"/g)].map((m) => m[1]))];
    const binaries: string[] = [];
    const walk = (dir: string) => { if (!fs.existsSync(dir)) return; for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p); else if (/\.(png|jpe?g|ico|webp|gif)$/i.test(e.name)) binaries.push(path.relative(root, p)); } };
    walk(path.join(root, "public")); walk(path.join(root, "src"));
    t.actual(`mark ${mark.length} characters, fills ${fills(mark).join(",")}; full ${full.length} characters, fills ${fills(full).join(",")}; icon equal to mark: ${icon === mark}; picture files found: ${binaries.length}`);
    for (const s of [mark, full]) {
      expect(s).toMatch(/^<\?xml[^>]*\?>\s*<svg /);
      expect(s).toContain('aria-label="DepartGuard"');
      expect(s).not.toMatch(/<image|<script|href=|base64|<foreignObject/i);
      expect(fills(s)).toEqual(["#03371B"]);
    }
    expect(icon).toBe(mark);
    expect(binaries).toEqual([]);
  });
  tc({ id: "UT-BR-03", req: ["FR-31"], level: "Unit", technique: "Inspection", title: "the result screen does not use the brand colour, and its verdict colours are unchanged", input: "the source of the result screen (src/components/CheckResultView.tsx)", expected: "no brand colour class, no logo and no tick mark in it; Danger is red, Caution amber, No red flags found slate" }, (t) => {
    const src = read("src/components/CheckResultView.tsx");
    const verdict = /const VERDICT[^=]*=\s*\{([\s\S]*?)\n\};/.exec(src)![1];
    const line = (k: string) => new RegExp(`${k}: \\{([^}]*)\\}`).exec(verdict)![1];
    t.actual(`brand classes: ${(src.match(/brand/g) ?? []).length}; logo: ${/logo-|<img|<svg/.test(src)}; tick marks: ${/[✓✔☑]|&check;/.test(src)}; danger: ${line("danger").trim()}; caution: ${line("caution").trim()}; no_red_flags: ${line("no_red_flags").trim()}`);
    expect(src).not.toMatch(/brand|#03371b|logo-|<img|<svg|[✓✔☑]|&check;/i);
    expect(line("danger")).toMatch(/red/); expect(line("danger")).not.toMatch(/green|emerald|teal|lime/);
    expect(line("caution")).toMatch(/amber/); expect(line("caution")).not.toMatch(/green|emerald|teal|lime/);
    expect(line("no_red_flags")).toMatch(/slate/); expect(line("no_red_flags")).not.toMatch(/green|emerald|teal|lime|red|amber/);
    expect(verdict).toContain(`danger: { box: "border-red-400 bg-red-50 text-red-950", mark: "bg-red-700 text-white", sign: "!" }`);
    expect(verdict).toContain(`caution: { box: "border-amber-400 bg-amber-50 text-amber-950", mark: "bg-amber-500 text-amber-950", sign: "?" }`);
    expect(verdict).toContain(`no_red_flags: { box: "border-slate-400 bg-slate-50 text-slate-900", mark: "bg-slate-600 text-white", sign: "i" }`);
  });
});

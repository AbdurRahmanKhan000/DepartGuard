/**
 * Fix round after the live test, problems 3 and 4: measured non-functional requirements.
 *   NFR-FL3-01  NFR-01: the wording check with the whole new list and the stored word rules, on 5,000 letters.
 *   NFR-FL4-01  NFR-06: 50 licensed titles changed only in word form are the same name (0 flagged as copies);
 *               50 titles with letters changed are still flagged.
 *   NFR-FL4-02  the same on the owner's saved Bureau page, only where REAL_SAMPLE_PATH points at it (read only).
 */
import fs from "node:fs";
import { beforeAll, describe, expect } from "vitest";
import type { Db } from "@/data/db";
import { licenceListPageReader } from "@/importer/licenceListPage";
import type { LicenceRow } from "@/importer/types";
import { examineWording, findPhrases } from "@/domain/wording";
import { checkOffer } from "@/services/checkService";
import { importOfficialFiles } from "@/services/importService";
import { goodPage } from "../support/fixtureSet";
import { offer } from "../support/fakeData";
import { PHRASES_OF_INCREMENT_3, SHIPPED_PHRASES, SHIPPED_WORD_RULES, SHIPPED_WORDING } from "../support/phrases";
import { licencesOnPage, type SyntheticLicence } from "../support/syntheticPages";
import { asActor, freshDb, makeAccount } from "../support/testDb";
import { tc } from "../support/tc";

const TODAY = "2026-12-06";

/** Changes one or two characters of a title: replace, drop, add or swap. The same as `alter` of tests/nfr/nfr.test.ts (case NT-06a), copied here so that this file does not run that one. */
function alter(title: string, i: number): { text: string; changes: number } {
  const changes = i % 2 === 0 ? 1 : 2;
  let s = title;
  for (let c = 0; c < changes; c++) {
    const letters = [...s].map((ch, k) => (/[a-z]/i.test(ch) ? k : -1)).filter((k) => k > 0);
    const at = letters[(i * 7 + c * 11 + 3) % letters.length];
    const kind = (i + c) % 4;
    const other = s[at].toLowerCase() === "x" ? "q" : "x";
    if (kind === 0) s = s.slice(0, at) + other + s.slice(at + 1);
    else if (kind === 1) s = s.slice(0, at) + s.slice(at + 1);
    else if (kind === 2) s = s.slice(0, at) + other + s.slice(at);
    else if (at + 1 < s.length && /[a-z]/i.test(s[at + 1]) && s[at + 1] !== s[at]) s = s.slice(0, at) + s[at + 1] + s[at] + s.slice(at + 2);
    else s = s.slice(0, at) + other + s.slice(at + 1);
  }
  return { text: s, changes };
}
const codes = (r: { findings: { code: string }[] }) => r.findings.map((f) => f.code);
const stats = (ms: number[]) => { const s = [...ms].sort((a, b) => a - b); const at = (p: number) => s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)]; const r = (n: number) => Math.round(n * 100) / 100; return { median: r(at(50)), p95: r(at(95)), max: r(s[s.length - 1]) }; };

/**
 * The same title in another word form: plural or singular, a short form, "&" for "and",
 * "Ltd" / "Limited" / "(Pvt) Ltd" added. No letter of the name itself is changed.
 */
export function otherWordForm(title: string, i: number): string {
  const swaps: [RegExp, string][] = [
    [/\bServices\b/, "Service"], [/\bAgency\b/, "Agencies"], [/\bAgencies\b/, "Agency"], [/\bEnterprises\b/, "Enterprise"], [/\bLinks\b/, "Link"],
    [/\bPromoters\b/, "Promoter"], [/\bAssociates\b/, "Associate"], [/\bCorporation\b/, "Corp."], [/\bInternational\b/, "Intl"], [/\bResources\b/, "Resource"],
    [/\bRecruiting\b/, "Recruitment"], [/\bBrothers\b/, "Bros"], [/\bTraders\b/, "Trader"], [/\bCompany\b/, "Co."], [/\bConsultants\b/, "Consultancy"], [/\bTravels\b/, "Travel"], [/\bSons\b/, "Son"],
  ];
  let s = title.replace(/\s*\(?\b(pvt|private)\b\)?\.?\s*\b(ltd|limited)\b\.?/i, "").trim() || title;
  let changed = false;
  for (const [from, to] of swaps) if (from.test(s)) { s = s.replace(from, to); changed = true; }
  if (/\band\b/i.test(s)) { s = s.replace(/\band\b/i, "&"); changed = true; } else if (/&/.test(s)) { s = s.replace(/\s*&\s*/, " and "); changed = true; }
  const endings = [" (Pvt) Ltd", " Limited", " Pvt. Ltd.", " (SMC-Pvt) Ltd"];
  if (!changed || i % 2 === 0) s = s + endings[i % endings.length];
  return s;
}

describe("Fix round, problem 3: the wording check stays fast with the new list (NFR-01)", () => {
  tc({ id: "NFR-FL3-01", req: ["NFR-01", "FR-39"], level: "NFR", technique: "Performance measurement", title: "the wording check on the longest text against the whole new list with the stored word rules", input: `words of the longest length the form takes (5,000 letters, the same text as case NT3-01, with 6 warning phrases in three scripts) against (a) the ${PHRASES_OF_INCREMENT_3.length} phrases of Increment 3 with no word rules (the measure before this change: median 6 ms), (b) the ${SHIPPED_PHRASES.length} phrases with the ${SHIPPED_WORD_RULES.length} stored word rules; 200 times each; and the first call, which prepares the list; (c) a text of 5,000 letters made only of warning phrases and denial words`, expected: "(b) finds the same 6 phrases; median under 50 ms and 95th percentile under 300 ms (far inside the 3 seconds of NFR-01; the test machine is shared, so the slow end moves); the first call under 500 ms; (c) median under 200 ms" }, (t) => {
    const filler = "The company needs drivers and cooks for a new camp near the city. Duty is eight hours with one day off each week. ";
    const text = (filler.repeat(60) + " 100% visa guarantee. Interview nahi hoga. Jaldi karein. ویزا پکا ہے۔ آخری موقع۔ Advance payment. ").slice(-5000);
    const s0 = performance.now(); const first = examineWording(text, SHIPPED_PHRASES, SHIPPED_WORDING); const firstMs = Math.round((performance.now() - s0) * 100) / 100;
    const old: number[] = [], now: number[] = [], dense: number[] = [];
    let foundOld = 0, foundNow = 0;
    for (let i = 0; i < 200; i++) { const s = performance.now(); foundOld = findPhrases(text, PHRASES_OF_INCREMENT_3).length; old.push(performance.now() - s); }
    for (let i = 0; i < 200; i++) { const s = performance.now(); foundNow = examineWording(text, SHIPPED_PHRASES, SHIPPED_WORDING).found.length; now.push(performance.now() - s); }
    const denseText = "no visa guarantee, sirf 3 seats baqi hain, advance payment nahi, آج ہی پیسے بھیج دیں، only 5 seats left and token money. ".repeat(60).slice(0, 5000);
    let denseFound = 0, denseDenied = 0;
    for (let i = 0; i < 50; i++) { const s = performance.now(); const r = examineWording(denseText, SHIPPED_PHRASES, SHIPPED_WORDING); dense.push(performance.now() - s); denseFound = r.found.length; denseDenied = r.denied.length; }
    const a = stats(old), b = stats(now), c = stats(dense);
    t.actual(`${text.length} letters. (a) 60 phrases, no word rules: ${foundOld} found; median ${a.median} ms, 95th ${a.p95} ms, slowest ${a.max} ms. (b) ${SHIPPED_PHRASES.length} phrases with ${SHIPPED_WORD_RULES.length} word rules: ${foundNow} found; first call ${firstMs} ms; median ${b.median} ms, 95th ${b.p95} ms, slowest ${b.max} ms. (c) ${denseText.length} letters of warning phrases: ${denseFound} found, ${denseDenied} denied; median ${c.median} ms, 95th ${c.p95} ms, slowest ${c.max} ms. Measured on the test machine (1.5 shared processors), not on the hosted one.`);
    expect(first.found.length).toBe(6);
    expect(foundNow).toBe(6);
    expect(foundOld).toBe(6);
    expect(b.median).toBeLessThan(50);
    expect(b.p95).toBeLessThan(300);
    expect(firstMs).toBeLessThan(500);
    expect(c.median).toBeLessThan(200);
  });
});

describe("Fix round, problem 4: word forms and copies of licensed names (NFR-06)", () => {
  let db: Db;
  let fifty: SyntheticLicence[] = [];
  // Pages chosen so that the 50 titles have every ending the synthetic list makes ("Overseas Services", "Recruiting Agency", "Enterprises", ...).
  const PAGES = [1, 17, 33, 49, 65, 81, 97];
  beforeAll(async () => {
    db = await freshDb();
    const admin = await makeAccount(db, "admin");
    await importOfficialFiles(db, { actor: asActor(admin), files: PAGES.map((p) => goodPage(p)), collectionDate: "2026-12-01", today: TODAY });
    for (let k = 0; fifty.length < 50; k++) {
      const page = licencesOnPage(PAGES[k % PAGES.length]).filter((x) => x.phones.length > 0 && x.city);
      const l = page[Math.floor(k / PAGES.length) * 3 % page.length];
      if (!fifty.includes(l) && !fifty.some((x) => x.number === l.number)) fifty.push(l);
    }
  });

  tc({ id: "NFR-FL4-01", req: ["NFR-06", "FR-13", "FR-14"], level: "NFR", technique: "Requirements-based", title: "50 licensed titles changed only in word form are the same name; 50 with letters changed are still flagged", input: `50 stored titles of the synthetic list (${PAGES.length} pages, 350 licences stored). (a) each written in another word form (plural or singular, a short form, "(Pvt) Ltd" / "Limited" added), entered with its own phone and city; (b) the same word forms entered with nothing else; (c) the same word forms with a phone and a city that are not the licence's; (d) each title with one or two letters changed (25 and 25), with a phone and a city that are not the licence's; (e) the same as (d) with the word forms of names switched off in the stored rows`, expected: "(a) 50 of 50 matched by name to their own licence, 0 flagged as a possible copy, 0 \"no licence\"; (b) 50 of 50 \"not confirmed\" naming their own title, exactly as the exact title alone; (c) 50 of 50 answered exactly as the exact title with the same wrong phone and city; (d) at least 48 of 50 flagged, each naming the right title (the measure of NT-06a), and (e) the same number as (d)" }, async (t) => {
    let same = 0, copies = 0, none = 0, notConfirmed = 0, asExactAlone = 0, asExactWrong = 0, changedForms = 0;
    const odd: string[] = [];
    for (const [i, l] of fifty.entries()) {
      const name = otherWordForm(l.title, i);
      if (name !== l.title) changedForms++;
      const a = await checkOffer(db, "visitor", offer({ agentName: name, phone: l.phones[0], officeCity: l.city }), TODAY);
      if (a.matched?.by === "name" && a.matched.licence.licenceNumber === l.number && codes(a).includes("compare.name.matches")) same++; else odd.push(`(a) ${l.title} -> ${name}: ${codes(a).join(",")}`);
      if (codes(a).includes("copycat.possible")) copies++;
      if (codes(a).some((c) => c.startsWith("agent.") || c.startsWith("closest."))) none++;
      const b = await checkOffer(db, "visitor", offer({ agentName: name }), TODAY);
      const bExact = await checkOffer(db, "visitor", offer({ agentName: l.title }), TODAY);
      const f = b.findings.find((x) => x.code === "copycat.not_confirmed");
      if (f && f.detail.includes(`"${l.title}"`)) notConfirmed++; else odd.push(`(b) ${name}: ${codes(b).join(",")}`);
      if (JSON.stringify(codes(b)) === JSON.stringify(codes(bExact)) && b.verdict?.level === bExact.verdict?.level && b.verdict?.points === bExact.verdict?.points) asExactAlone++;
      const c = await checkOffer(db, "visitor", offer({ agentName: name, phone: "0300-5550000", officeCity: "Quetta" }), TODAY);
      const cExact = await checkOffer(db, "visitor", offer({ agentName: l.title, phone: "0300-5550000", officeCity: "Quetta" }), TODAY);
      if (JSON.stringify(codes(c)) === JSON.stringify(codes(cExact)) && c.verdict?.level === cExact.verdict?.level) asExactWrong++; else odd.push(`(c) ${name}: ${codes(c).join(",")} / exact ${codes(cExact).join(",")}`);
    }
    const altered = async () => { let n = 0; const missed: string[] = []; for (const [i, l] of fifty.entries()) { const x = alter(l.title, i); const r = await checkOffer(db, "visitor", offer({ agentName: x.text, phone: "0300-5550000", officeCity: "Quetta" }), TODAY); const f = r.findings.find((y) => y.code === "copycat.possible"); if (f && f.detail.includes(l.title)) n++; else missed.push(`${l.title} -> ${x.text}`); } return { n, missed }; };
    const d = await altered();
    await db.exec("update word_rule set active = false where kind = 'name_form'");
    const e = await altered();
    await db.exec("update word_rule set active = true where kind = 'name_form'");
    t.actual(`${changedForms} of 50 titles written differently. (a) ${same} of 50 matched by name to their own licence; ${copies} flagged as a possible copy; ${none} "no licence" or "closest names". (b) ${notConfirmed} of 50 "not confirmed" naming their own title; ${asExactAlone} of 50 answered exactly as the exact title alone. (c) ${asExactWrong} of 50 answered exactly as the exact title with the wrong phone and city. (d) ${d.n} of 50 altered titles flagged${d.missed.length ? ` (missed: ${d.missed.join("; ")})` : ""}. (e) with the word forms switched off: ${e.n} of 50.${odd.length ? ` Not as expected: ${odd.slice(0, 6).join(" | ")}` : ""}`);
    expect(changedForms).toBe(50);
    expect([same, copies, none]).toEqual([50, 0, 0]);
    expect([notConfirmed, asExactAlone, asExactWrong]).toEqual([50, 50, 50]);
    expect(d.n).toBeGreaterThanOrEqual(48);
    expect(d.n).toBe(e.n);
  });
});

/**
 * The same on the owner's own saved Bureau page. The page is NOT in the repository, so this runs
 * only where REAL_SAMPLE_PATH points at it and is skipped everywhere else. The page is only read.
 */
const realPath = process.env.REAL_SAMPLE_PATH;
describe.skipIf(!realPath || !fs.existsSync(realPath ?? ""))("Fix round, problem 4: the owner's saved Bureau page (local only)", () => {
  let real: Db;
  let rows: LicenceRow[] = [];
  beforeAll(async () => {
    real = await freshDb();
    const a = await makeAccount(real, "admin");
    const bytes = new Uint8Array(fs.readFileSync(realPath!));
    const page = licenceListPageReader.read({ name: "saved-page.html", bytes });
    if (page.recognised) rows = page.rows;
    await importOfficialFiles(real, { actor: asActor(a), files: [{ name: "saved-page.html", bytes }], collectionDate: TODAY, today: TODAY });
  });

  tc({ id: "NFR-FL4-02", req: ["NFR-06", "FR-13", "FR-14"], level: "NFR", technique: "Requirements-based", title: "the titles of the owner's saved Bureau page in another word form are the same name", input: "every licence of the saved page that has a title: the title written in another word form, entered (a) with nothing else, (b) with the licence's own head office city where the page gives one; and the live-test name \"Mumtaz Agency\" alone", expected: "(a) every one answered \"not confirmed\" or matched, never \"no licence\" or \"closest names listed\"; (b) every one matched by name; 0 flagged as a possible copy; \"Mumtaz Agency\": not confirmed, naming \"Mumtaz Agencies\"" }, async (t) => {
    const titled = rows.filter((r) => r.title && r.title.trim().length > 3);
    let tried = 0, fine = 0, withCity = 0, matched = 0, copies = 0;
    const odd: string[] = [];
    for (const [i, l] of titled.entries()) {
      const name = otherWordForm(l.title!, i);
      tried++;
      const a = await checkOffer(real, "visitor", offer({ agentName: name }), TODAY);
      if (codes(a).includes("copycat.not_confirmed") && !codes(a).some((c) => c.startsWith("agent.") || c === "closest.listed" || c === "closest.none")) fine++; else odd.push(`${codes(a).filter((c) => /^(closest|copycat|agent)/.test(c)).join(",")}`);
      if (l.headOfficeCity) {
        withCity++;
        const b = await checkOffer(real, "visitor", offer({ agentName: name, officeCity: l.headOfficeCity }), TODAY);
        if (b.matched?.by === "name") matched++;
        if (codes(b).includes("copycat.possible")) copies++;
      }
    }
    const m = await checkOffer(real, "visitor", offer({ agentName: "Mumtaz Agency" }), TODAY);
    const mf = m.findings.find((x) => x.code === "copycat.not_confirmed");
    t.actual(`${rows.length} rows on the page, ${tried} with a title. (a) ${fine} of ${tried} "not confirmed" with no "no licence"${odd.length ? ` (others: ${[...new Set(odd)].join(" | ")})` : ""}. (b) ${matched} of ${withCity} with a city matched by name; ${copies} flagged as a possible copy. "Mumtaz Agency": ${m.verdict?.label}; ${mf ? "not confirmed" : codes(m).join(",")}${mf?.detail.includes("Mumtaz Agencies") ? ", naming Mumtaz Agencies" : ""}`);
    expect(tried).toBeGreaterThan(0);
    expect(fine).toBe(tried);
    expect(matched).toBe(withCity);
    expect(copies).toBe(0);
    expect(mf?.detail).toContain("Mumtaz Agencies");
  });
});

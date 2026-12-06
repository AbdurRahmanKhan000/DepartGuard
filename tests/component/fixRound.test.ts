/**
 * Fix round before Increment 3.
 *   D-12: a direct offer on which agent details were typed says, next to the verdict, that they were not checked.
 *   D-13: the database queries of one check are counted, and the stored settings are read together.
 */
import { load } from "cheerio";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeAll, describe, expect } from "vitest";
import { CheckResultView } from "@/components/CheckResultView";
import type { Db } from "@/data/db";
import type { Offer } from "@/domain/types";
import { runCheck, type CheckResult } from "@/engine";
import { DIRECT_NOTICE_CODE } from "@/engine/filters/directOffer";
import { checkOffer, MAX_QUERIES_AT_ONCE, officialDataFrom } from "@/services/checkService";
import { importOfficialFiles } from "@/services/importService";
import { goodPage, specialPage } from "../support/fixtureSet";
import { goodJobsPage, specialJobsPage } from "../support/syntheticJobs";
import { offer } from "../support/fakeData";
import { countingDb } from "../support/countingDb";
import { asActor, freshDb, makeAccount } from "../support/testDb";
import { tc } from "../support/tc";

const TODAY = "2026-12-05";
let d: Db;
const CLEAN: Partial<Offer> = { licenceNumber: "9001/PWR", agentName: "Northgate Falcon Overseas Services", phone: "091-9000111", officeCity: "Peshawar", destinationCountry: "Saudi Arabia", jobTitle: "Truck Driver", promisedSalary: 1500, amountAsked: 22200, paymentRoute: "company_account", permissionNumber: "7700001", district: "Peshawar" };
const DIRECT: Partial<Offer> = { offerType: "direct", destinationCountry: "Qatar", jobTitle: "Cook", amountAsked: 9200, paymentRoute: "company_account", district: "Peshawar" };
const page = (r: CheckResult) => load(renderToStaticMarkup(createElement(CheckResultView, { result: r, tookMs: 1 })));
const squash = (s: string) => s.replace(/\s+/g, " ").trim();

/** Counts the queries that reach the database, how many were under way at the same time, and how many had to wait for one another. */
function tracingDb(db: Db) {
  let count = 0, inFlight = 0, most = 0, finishedDepth = 0, longest = 0;
  const run = async <T>(work: () => Promise<T>): Promise<T> => {
    count++; inFlight++; most = Math.max(most, inFlight);
    const depth = finishedDepth + 1; // one more than the deepest query that had already come back when this one was sent
    try { return await work(); } finally { inFlight--; finishedDepth = Math.max(finishedDepth, depth); longest = Math.max(longest, depth); }
  };
  const wrapped = { kind: db.kind, query: (sql: string, params?: unknown[]) => run(() => db.query(sql, params)), exec: (sql: string) => run(() => db.exec(sql)), tx: db.tx.bind(db), close: () => db.close() } as Db;
  return { db: wrapped, read: () => ({ queries: count, atOnce: most, oneAfterAnother: longest }), reset: () => { count = 0; inFlight = 0; most = 0; finishedDepth = 0; longest = 0; } };
}

beforeAll(async () => {
  d = await freshDb();
  const a = await makeAccount(d, "admin");
  await importOfficialFiles(d, { actor: asActor(a), files: [specialPage(), goodPage(1), specialJobsPage(), goodJobsPage(1)], collectionDate: "2026-12-01", today: TODAY });
});

describe("D-12: a direct offer with agent details typed (FR-76)", () => {
  tc({ id: "CT-DN-01", req: ["FR-76", "FR-17"], level: "Component", technique: "Use-case / scenario", title: "the owner's case through the database: direct offer with an agent name and a permission number typed", input: "kind: direct from the employer; agent name Northgate Falcon Overseas Services; permission number 7700001; Qatar, Cook, Rs 9,200 to the company's bank account; both lists loaded", expected: `the result carries the notice "Not checked: the agent name and permission number you typed"; no licence or permission finding; no official list used; the level stays "No red flags found" with 0 points` }, async (t) => {
    const r = await checkOffer(d, "visitor", offer({ ...DIRECT, agentName: "Northgate Falcon Overseas Services", permissionNumber: "7700001" }), TODAY);
    const codes = r.findings.map((f) => f.code);
    t.actual(`${r.verdict?.label} (${r.verdict?.points} points); notice: ${r.notice?.title}; first findings: ${codes.slice(0, 2).join(", ")}; lists used ${r.sources.length}; permission lines read ${r.permission.length}`);
    expect(r.notice).toMatchObject({ code: DIRECT_NOTICE_CODE, title: "Not checked: the agent name and permission number you typed" });
    expect(codes.slice(0, 2)).toEqual(["direct.agent_checks_not_applied", DIRECT_NOTICE_CODE]);
    expect(codes.filter((c) => /^(number|closest|name|copycat|status|compare|agent|permission)\./.test(c))).toEqual([]);
    expect([r.sources.length, r.permission.length, r.matched]).toEqual([0, 0, null]);
    expect(r.verdict).toMatchObject({ level: "no_red_flags", points: 0 });
  });

  tc({ id: "CT-DN-02", req: ["FR-76", "FR-31"], level: "Component", technique: "Requirements-based", title: "the result screen shows the notice inside the verdict banner, above the summary", input: "the result of CT-DN-01 drawn by the result screen", expected: `inside the banner, in this order: "No red flags found", the notice title, the notice text, the summary; the notice is marked as an alert; the same finding is in the list of checks below` }, async (t) => {
    const r = await checkOffer(d, "visitor", offer({ ...DIRECT, agentName: "Northgate Falcon Overseas Services", permissionNumber: "7700001" }), TODAY);
    const $ = page(r);
    const banner = $('[data-testid="verdict"]');
    const notice = banner.find('[data-testid="direct-notice"]');
    const text = squash(banner.text());
    t.actual(`banner reads: ${text}`);
    expect(notice.length).toBe(1);
    expect(notice.attr("role")).toBe("alert");
    expect(banner.attr("data-notice")).toBe(DIRECT_NOTICE_CODE);
    expect(squash(notice.text())).toBe(`${r.notice!.title}${r.notice!.detail}`);
    const at = [text.indexOf("No red flags found"), text.indexOf(r.notice!.title), text.indexOf("You typed an agent name and a permission number"), text.indexOf(r.verdict!.summary)];
    expect(at.every((x) => x >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    expect($(`[data-testid="finding"][data-code="${DIRECT_NOTICE_CODE}"]`).length).toBe(1);
    expect($('[data-testid="direct-notice"]').length).toBe(1); // nowhere else on the page
  });

  const NAME = "Northgate Falcon Overseas Services", NUMBER = "9002/LHR", PERMISSION = "7799999";
  tc({ id: "CT-DN-03", req: ["FR-76", "FR-31"], level: "Component", technique: "Decision table", title: `the banner "No red flags found" is never drawn without the notice when an agent detail was typed on a direct offer`, input: "direct offers with each of the 8 mixes of agent name, licence number (of an Expired licence) and permission number (not on the list) typed or empty; and the same 8 through an agent; each result drawn by the result screen", expected: `direct: 8 banners "No red flags found", the 7 with a detail typed all hold the notice, the one with none typed holds none; through an agent: no banner holds the notice` }, async (t) => {
    const rows: string[] = [];
    let directWithNotice = 0, agentWithNotice = 0;
    for (const kind of ["direct", "agent"] as const) {
      for (const n of [false, true]) for (const l of [false, true]) for (const p of [false, true]) {
        const r = await checkOffer(d, "visitor", offer({ ...DIRECT, offerType: kind, agentName: n ? NAME : null, licenceNumber: l ? NUMBER : null, permissionNumber: p ? PERMISSION : null }), TODAY);
        const $ = page(r);
        const banner = $('[data-testid="verdict"]');
        const label = banner.find('[data-testid="verdict-label"]').text();
        const shown = banner.find('[data-testid="direct-notice"]').length === 1;
        rows.push(`${kind} ${n ? "N" : "-"}${l ? "L" : "-"}${p ? "P" : "-"}: ${label}${shown ? " + notice" : ""}`);
        if (kind === "direct") {
          expect(label).toBe("No red flags found");
          expect(shown).toBe(n || l || p);
          if (shown) directWithNotice++;
        } else {
          expect(shown).toBe(false);
          if (shown) agentWithNotice++;
        }
      }
    }
    t.actual(rows.join("; "));
    expect([directWithNotice, agentWithNotice]).toEqual([7, 0]);
  });

  tc({ id: "CT-DN-04", req: ["FR-76", "FR-77"], level: "Component", technique: "Equivalence partitioning", title: "the notice is shown with Caution and Danger too, and is not put in the list of checks not made", input: "direct offer with a licence number typed: Rs 9,201 to the company's account; then Rs 600,000 in cash without a receipt", expected: "Caution with the notice; Danger with the notice; the list of checks not made does not hold the notice (that list is for details that were not given)" }, async (t) => {
    const a = await checkOffer(d, "visitor", offer({ ...DIRECT, licenceNumber: "9001/PWR", amountAsked: 9201 }), TODAY);
    const b = await checkOffer(d, "visitor", offer({ ...DIRECT, licenceNumber: "9001/PWR", amountAsked: 600000, paymentRoute: "cash_no_receipt" }), TODAY);
    const shown = [a, b].map((r) => page(r)('[data-testid="verdict"] [data-testid="direct-notice"]').length);
    t.actual(`${a.verdict?.label}, notice drawn ${shown[0]}; ${b.verdict?.label}, notice drawn ${shown[1]}; not made: ${[...a.notMade, ...b.notMade].map((n) => n.code).join(", ") || "none"}`);
    expect([a.verdict?.level, b.verdict?.level]).toEqual(["caution", "danger"]);
    expect(shown).toEqual([1, 1]);
    expect([...a.notMade, ...b.notMade].map((n) => n.code)).not.toContain(DIRECT_NOTICE_CODE);
  });
});

describe("D-13: the database queries of one check", () => {
  const OFFERS: [string, Partial<Offer>][] = [
    ["through an agent: licence number, permission number and amount only", { licenceNumber: "9001/PWR", permissionNumber: "7700001", amountAsked: 22200 }],
    ["through an agent: every field filled in, all agreeing with the records", CLEAN],
    ["through an agent: name only, no licence number, Rs 600,000 in cash", { agentName: "Northgate Falcon Oversea Services", amountAsked: 600000, paymentRoute: "cash_no_receipt", district: "Lahore" }],
    ["through an agent: licence number under another zone, permission not on the list", { ...CLEAN, licenceNumber: "9001/LHR", permissionNumber: "7799999" }],
    ["direct: country, job, amount, way of paying and district", DIRECT],
    ["direct: amount only, no district", { offerType: "direct", amountAsked: 9200 }],
    ["direct: agent name and permission number typed", { ...DIRECT, agentName: "Northgate Falcon Overseas Services", permissionNumber: "7700001" }],
  ];
  /** The check as it ran before this fix round: every read asked for one after another, nothing kept. */
  const before = (database: Db, o: Partial<Offer>) => runCheck(offer(o), officialDataFrom(database), TODAY);
  const after = (database: Db, o: Partial<Offer>) => checkOffer(database, "visitor", offer(o), TODAY);

  tc({ id: "CT-DN-05", req: ["NFR-01", "NFR-09"], level: "Component", technique: "Boundary value analysis", title: "one check sends a small, fixed number of queries", input: `queries counted for: ${OFFERS.map((o) => o[0]).join(" | ")}`, expected: "an offer through an agent at most 14 queries; a direct offer at most 7; never more than before the fix round" }, async (t) => {
    const c = countingDb(d);
    const rows: string[] = [];
    for (const [name, o] of OFFERS) {
      c.reset(); await before(c.db, o); const was = c.count();
      c.reset(); await after(c.db, o); const now = c.count();
      rows.push(`${name}: ${was} before, ${now} now`);
      expect(now).toBeLessThanOrEqual(was);
      expect(now).toBeLessThanOrEqual(o.offerType === "direct" ? 7 : 14);
    }
    t.actual(rows.join("; "));
  });

  tc({ id: "CT-DN-06", req: ["NFR-01"], level: "Component", technique: "Boundary value analysis", title: `never more than ${MAX_QUERIES_AT_ONCE} queries of one check are under way at once, and fewer have to wait for one another than before`, input: "the same seven offers; for each, the most queries under way at the same moment and the longest run of queries that waited for one another", expected: `at most ${MAX_QUERIES_AT_ONCE} at once (the hosted connection pool holds 5); the longest run is shorter than before for every offer` }, async (t) => {
    const tr = tracingDb(d);
    const rows: string[] = [];
    for (const [name, o] of OFFERS) {
      tr.reset(); await before(tr.db, o); const was = tr.read();
      tr.reset(); await after(tr.db, o); const now = tr.read();
      rows.push(`${name}: before ${was.queries} queries, ${was.atOnce} at once, ${was.oneAfterAnother} one after another; now ${now.queries} queries, ${now.atOnce} at once, ${now.oneAfterAnother} one after another`);
      expect(now.atOnce).toBeLessThanOrEqual(MAX_QUERIES_AT_ONCE);
      expect(now.oneAfterAnother).toBeLessThan(was.oneAfterAnother);
    }
    t.actual(rows.join("; "));
    expect(MAX_QUERIES_AT_ONCE).toBeLessThanOrEqual(5);
  });

  tc({ id: "CT-DN-07", req: ["NFR-05"], level: "Component", technique: "Equivalence partitioning", title: "reading the settings together changes no result", input: "the same seven offers and the 8 special licences each with permission 7700001, checked the old way (every read one after another) and the new way", expected: "every result equal in every field, findings in the same order" }, async (t) => {
    const offers: Partial<Offer>[] = [...OFFERS.map((o) => o[1]), ...[9001, 9002, 9003, 9004, 9005, 9006, 9007, 9008].map((n, i) => ({ ...CLEAN, agentName: null, phone: null, officeCity: null, licenceNumber: `${n}/${["PWR", "LHR", "KAR", "RWP", "SKT", "GRT", "PWR", "KAR"][i]}` }))];
    let equal = 0, findings = 0;
    for (const o of offers) {
      const a = await before(d, o);
      const b = await after(d, o);
      findings += b.findings.length;
      expect(JSON.stringify(b)).toBe(JSON.stringify(a));
      equal++;
    }
    t.actual(`${equal} of ${offers.length} results equal in every field (${findings} findings compared)`);
    expect(equal).toBe(15);
  });

  tc({ id: "CT-DN-08", req: ["FR-17", "NFR-01"], level: "Component", technique: "Equivalence partitioning", title: "a check that cannot run sends one query only, and a failed read still fails the check", input: "an offer through an agent in a database with no list loaded, queries counted; then a check on a database whose settings read fails", expected: "the check does not run, after 1 query (as before); the failed read is passed on as an error, not hidden" }, async (t) => {
    const empty = await freshDb();
    const c = countingDb(empty);
    const r = await after(c.db, CLEAN);
    const queries = c.count();
    const broken = { ...empty, query: (sql: string, params?: unknown[]) => (sql.includes("from guidance_item") ? Promise.reject(new Error("read failed (made for this test)")) : empty.query(sql, params)) } as Db;
    const failed = await after(broken, { offerType: "direct", amountAsked: 9200 }).then(() => "no error", (e: Error) => e.message);
    t.actual(`ran ${r.ran}, ${queries} query; with a failing read: ${failed}`);
    expect([r.ran, queries]).toEqual([false, 1]);
    expect(failed).toBe("read failed (made for this test)");
    await empty.close();
  });
});

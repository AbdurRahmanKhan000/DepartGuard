import { beforeAll, describe, expect } from "vitest";
import type { Db } from "@/data/db";
import { findNearestByName } from "@/data/licenceRepo";
import { normaliseName } from "@/domain/text";
import { checkOffer } from "@/services/checkService";
import { importOfficialFiles } from "@/services/importService";
import { ACTORS } from "@/services/access";
import { goodPage, specialPage } from "../support/fixtureSet";
import { licencesOnPage } from "../support/syntheticPages";
import { offer } from "../support/fakeData";
import { asActor, freshDb, makeAccount } from "../support/testDb";
import { tc } from "../support/tc";

const TODAY = "2026-12-05";
let db: Db;
const codes = (r: { findings: { code: string }[] }) => r.findings.map((f) => f.code);

describe("Check of an offer against the stored data (FR-11 to FR-18 through the database)", () => {
  beforeAll(async () => {
    db = await freshDb();
    const admin = await makeAccount(db, "admin");
    await importOfficialFiles(db, { actor: asActor(admin), files: [specialPage(), goodPage(1), goodPage(2)], collectionDate: "2026-12-01", today: TODAY });
  });

  tc({ id: "CT-CK-01", req: ["FR-11", "FR-10"], level: "Component", technique: "Decision table", title: "a check is allowed for a visitor and for every role", input: "the same offer checked as visitor, worker, returnee, moderator, analyst, admin", expected: "six results, all the same" }, async (t) => {
    const results: string[] = [];
    for (const actor of ACTORS) results.push(JSON.stringify(await checkOffer(db, actor, offer({ licenceNumber: "9001/PWR" }), TODAY)));
    t.actual(`${results.length} results; ${new Set(results).size} different`);
    expect(results).toHaveLength(6);
    expect(new Set(results).size).toBe(1);
  });
  tc({ id: "CT-CK-02", req: ["FR-12", "FR-15", "FR-16", "FR-17", "FR-18"], level: "Component", technique: "Use-case / scenario", title: "scenario: worker checks an offer with the agent's licence number", input: "licence 9001/PWR, name Northgate Falcon Overseas Services, phone 091-9000111, city Mardan (a branch city)", expected: "licence found by number; status Valid, expiry 31 December 2028; name, phone and city match; data date 1 December 2026; stored-copy statement" }, async (t) => {
    const r = await checkOffer(db, "visitor", offer({ licenceNumber: "9001/PWR", agentName: "Northgate Falcon Overseas Services", phone: "091-9000111", officeCity: "Mardan" }), TODAY);
    t.actual(`${codes(r).join(", ")}; sources ${JSON.stringify(r.sources.map((s) => [s.source, s.collectionDate]))}`);
    // The agent checks of Increment 1; the permission and money findings of Increment 2 and the wording finding of Increment 3 follow them.
    expect(codes(r).filter((c) => !c.startsWith("permission.") && !c.startsWith("money.") && !c.startsWith("wording."))).toEqual(["number.found", "status.valid", "compare.name.matches", "compare.phone.matches", "compare.city.matches"]);
    expect(r.findings[1].detail).toContain("31 December 2028");
    expect(r.sources.map((s) => [s.source, s.collectionDate])).toEqual([["licence_list", "2026-12-01"]]);
    expect(r.statement).toContain("Bureau of Emigration and Overseas Employment");
  });
  tc({ id: "CT-CK-03", req: ["FR-13", "FR-14"], level: "Component", technique: "Use-case / scenario", title: "scenario: worker has only a name close to a licensed title, with a phone and city that are not the licence's", input: `name "Northgate Falcon Overseas Servces", phone 0300-5550000, city Quetta`, expected: "the licensed title first in the closest list; possible copycat flag naming it" }, async (t) => {
    const r = await checkOffer(db, "visitor", offer({ agentName: "Northgate Falcon Overseas Servces", phone: "0300-5550000", officeCity: "Quetta" }), TODAY);
    t.actual(`${codes(r).join(", ")}; first: ${r.closest[0]?.licence.title}`);
    expect(r.closest[0].licence.title).toBe("Northgate Falcon Overseas Services");
    expect(codes(r)).toContain("copycat.possible");
  });
  tc({ id: "CT-CK-04", req: ["FR-13"], level: "Component", technique: "Requirements-based", title: "the database's own name search returns the right licence for an altered title", input: "each of the 100 titles on pages 1 and 2 with one letter changed", expected: "the right licence is among the candidates the database returns, 100 times of 100" }, async (t) => {
    let found = 0;
    const all = [...licencesOnPage(1), ...licencesOnPage(2)];
    for (const l of all) {
      const altered = l.title.slice(0, 3) + (l.title[3] === "x" ? "y" : "x") + l.title.slice(4);
      const got = await findNearestByName(db, normaliseName(altered));
      if (got.some((g) => g.licenceNumber === l.number)) found++;
    }
    t.actual(`${found} of ${all.length}`);
    expect(found).toBe(all.length);
  });
  tc({ id: "CT-CK-05", req: ["FR-17", "NFR-11"], level: "Component", technique: "Boundary value analysis", title: "the data date and its warnings come from the stored collection date", input: "data collected 1 December 2026, checked on days that make it 13, 14, 15, 30 and 31 days old", expected: "no warning, no warning, warning, warning, stronger warning; the date 2026-12-01 shown each time" }, async (t) => {
    const got: string[] = [];
    for (const day of ["2026-12-14", "2026-12-15", "2026-12-16", "2026-12-31", "2027-01-01"]) {
      const r = await checkOffer(db, "visitor", offer({ licenceNumber: "9001/PWR" }), day);
      expect(r.sources[0].collectionDate).toBe("2026-12-01");
      got.push(`${r.sources[0].ageDays}: ${r.sources[0].warning}`);
    }
    t.actual(got.join("; "));
    expect(got).toEqual(["13: none", "14: none", "15: old", "30: old", "31: very_old"]);
  });
  tc({ id: "CT-CK-06", req: ["FR-17"], level: "Component", technique: "Equivalence partitioning", title: "the newest accepted import gives the data date; a rejected file does not count", input: "after the import of 1 December: a rejected file dated 4 December, then a good page dated 3 December", expected: "data date 2026-12-01 after the rejected file; 2026-12-03 after the good page" }, async (t) => {
    const admin = await makeAccount(db, "admin");
    await importOfficialFiles(db, { actor: asActor(admin), files: [{ name: "notes.txt", bytes: new TextEncoder().encode("hello") }], collectionDate: "2026-12-04", today: TODAY });
    const a = await checkOffer(db, "visitor", offer({ licenceNumber: "9001/PWR" }), TODAY);
    await importOfficialFiles(db, { actor: asActor(admin), files: [goodPage(3)], collectionDate: "2026-12-03", today: TODAY });
    const b = await checkOffer(db, "visitor", offer({ licenceNumber: "9001/PWR" }), TODAY);
    t.actual(`${a.sources[0].collectionDate}; ${b.sources[0].collectionDate}`);
    expect([a.sources[0].collectionDate, b.sources[0].collectionDate]).toEqual(["2026-12-01", "2026-12-03"]);
  });
  tc({ id: "CT-CK-07", req: ["FR-17"], level: "Component", technique: "Equivalence partitioning", title: "an empty system does not run the check", input: "a new database with no import; any offer", expected: "the check does not run and says no official data has been loaded" }, async (t) => {
    const empty = await freshDb();
    const r = await checkOffer(empty, "visitor", offer({ agentName: "Anyone" }), TODAY);
    await empty.close();
    t.actual(`ran: ${r.ran}; ${r.notRunReason}`);
    expect(r.ran).toBe(false);
    expect(r.notRunReason).toMatch(/no official data/);
  });
  tc({ id: "CT-CK-08", req: ["FR-11", "NFR-13"], level: "Component", technique: "Inspection", title: "a check stores nothing about the offer", input: "the row counts of every table before and after five checks", expected: "no table grows" }, async (t) => {
    const tables = ["account", "session", "import_record", "import_rejected_row", "licence", "branch_office", "licence_history", "zone", "district"];
    const count = async () => Promise.all(tables.map(async (x) => (await db.query<{ n: number }>(`select count(*)::int as n from ${x}`))[0].n));
    const before = await count();
    for (let i = 0; i < 5; i++) await checkOffer(db, "visitor", offer({ agentName: "Private Name " + i, phone: "0300-1112223", offerText: "private text" }), TODAY);
    const after = await count();
    t.actual(`before ${before.join(",")}; after ${after.join(",")}`);
    expect(after).toEqual(before);
  });
});

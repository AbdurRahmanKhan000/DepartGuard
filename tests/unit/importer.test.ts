import { describe, expect } from "vitest";
import { cityFromAddress, licenceListPageReader, parseBranch, splitPhones } from "@/importer/licenceListPage";
import { damagedRowPage, goodPage, invalidFiles, SPECIAL, specialPage } from "../support/fixtureSet";
import { bytes, licencesOnPage, renderPage, renderRow, syntheticLicence } from "../support/syntheticPages";
import { tc } from "../support/tc";

const read = (f: { name: string; bytes: Uint8Array }) => licenceListPageReader.read(f);
const pageOf = (rows: string[]) => ({ name: "t.html", bytes: bytes(renderPage(rows)) });
const base = syntheticLicence(4321);

describe("Reading a saved licence list page (FR-01, FR-03)", () => {
  tc({ id: "UT-IM-01", req: ["FR-03"], level: "Unit", technique: "Equivalence partitioning", title: "a good page of 50 rows", input: "licence-list-page-001.html (50 invented licences)", expected: "50 rows read, 0 rejected" }, (t) => {
    const r = read(goodPage(1));
    t.actual(r.recognised ? `${r.rows.length} rows read, ${r.rejected.length} rejected` : r.reason);
    expect(r).toMatchObject({ recognised: true });
    if (r.recognised) { expect(r.rows).toHaveLength(50); expect(r.rejected).toHaveLength(0); }
  });
  tc({ id: "UT-IM-02", req: ["FR-01"], level: "Unit", technique: "Requirements-based", title: "every field of a row is read as the page shows it", input: "the 50 rows of page 1, compared field by field with the values the page was made from", expected: "licence number, zone, proprietor, title, status, expiry date, head office address and phones, and branch offices equal for all 50" }, (t) => {
    const r = read(goodPage(1));
    if (!r.recognised) throw new Error(r.reason);
    const made = licencesOnPage(1);
    let equal = 0;
    r.rows.forEach((row, i) => {
      const m = made[i];
      const [d, mo, y] = m.expiry ? m.expiry.split("/") : [];
      expect(row).toMatchObject({
        licenceNumber: m.number, zoneCode: m.zone, proprietor: m.proprietor || null, title: m.title, status: m.status,
        expiryDate: m.expiry ? `${y}-${mo}-${d}` : null, headOfficeAddress: m.address || null, headOfficeCity: m.city || null, phones: m.phones,
      });
      expect(row.branches.map((b) => [b.address, b.city, b.phones])).toEqual(m.branches.map((b) => [b.address, b.city, b.phone ? [b.phone] : []]));
      equal++;
    });
    t.actual(`${equal} of 50 rows equal in every field`);
  });
  tc({ id: "UT-IM-03", req: ["FR-01"], level: "Unit", technique: "Equivalence partitioning", title: "licence with two branch offices and a permissions link in the number cell", input: "licence 9001 / PWR on the special cases page", expected: "number 9001, zone PWR, two phones, two branches (Mardan with a phone, Islamabad without)" }, (t) => {
    const r = read(specialPage());
    if (!r.recognised) throw new Error(r.reason);
    const row = r.rows[0];
    t.actual(JSON.stringify({ n: row.licenceNumber, z: row.zoneCode, phones: row.phones, branches: row.branches }));
    expect(row).toMatchObject({ licenceNumber: 9001, zoneCode: "PWR", phones: ["091-9000111", "03990000222"] });
    expect(row.branches).toEqual([
      { address: "Suite 2, Cedar Arcade, Test Road 9, Mardan, Khyber Pakhtunkhwa", city: "Mardan", phones: ["937900222"] },
      { address: "Suite 5, Lantern Arcade, Test Road 3, Islamabad, Islamabad Capital Territory", city: "Islamabad", phones: [] },
    ]);
  });
  tc({ id: "UT-IM-04", req: ["FR-01"], level: "Unit", technique: "Equivalence partitioning", title: "fields the Bureau left empty are stored as not given", input: "licence 9008 / KAR: proprietor, expiry date, head office and branches empty", expected: "proprietor, expiry date, address and city not given (null); no phones; no branches; the row is accepted" }, (t) => {
    const r = read(specialPage());
    if (!r.recognised) throw new Error(r.reason);
    const row = r.rows.find((x) => x.licenceNumber === 9008)!;
    t.actual(JSON.stringify(row));
    expect(row).toMatchObject({ proprietor: null, expiryDate: null, headOfficeAddress: null, headOfficeCity: null, phones: [], branches: [] });
  });
  tc({ id: "UT-IM-05", req: ["FR-01", "FR-15"], level: "Unit", technique: "Equivalence partitioning", title: "each of the six status values is read", input: "the special cases page", expected: "Valid, Expired, Suspended, Cancelled, Surrendered, Invalid all read" }, (t) => {
    const r = read(specialPage());
    if (!r.recognised) throw new Error(r.reason);
    const got = [...new Set(r.rows.map((x) => x.status))].sort();
    t.actual(got.join(", "));
    expect(got).toEqual(["Cancelled", "Expired", "Invalid", "Surrendered", "Suspended", "Valid"]);
    expect(r.rows).toHaveLength(SPECIAL.length);
  });
  tc({ id: "UT-IM-06", req: ["FR-03"], level: "Unit", technique: "Equivalence partitioning", title: "page with one damaged row", input: "licence-list-page-001-one-damaged-row.html (row 7 has no licence number)", expected: "49 rows read, 1 rejected: row 7, reason \"The row has no licence number.\"" }, (t) => {
    const r = read(damagedRowPage());
    if (!r.recognised) throw new Error(r.reason);
    t.actual(`${r.rows.length} read; rejected ${JSON.stringify(r.rejected.map((x) => [x.position, x.reason]))}`);
    expect(r.rows).toHaveLength(49);
    expect(r.rejected.map((x) => [x.position, x.reason])).toEqual([[7, "The row has no licence number."]]);
  });
  const badRows: [string, string, string, RegExp][] = [
    ["UT-IM-07", "status not one of the six values", renderRow({ ...base, status: "Pending" }), /status "Pending" is not one of the six known values/],
    ["UT-IM-08", "status empty", renderRow({ ...base, status: "" }), /no status/],
    ["UT-IM-09", "licence number without a zone", renderRow(base).replace(/\d{4}  \/ [A-Z]{3}/, "4321"), /not in the form/],
    ["UT-IM-10", "expiry date that is not a date", renderRow({ ...base, expiry: "31/02/2027" }), /expiry date "31\/02\/2027" is not a date/],
    ["UT-IM-11", "row with six cells instead of seven", renderRow(base).replace(/<td>[^<]*<\/td> \n/, ""), /6 columns; 7 are expected/],
  ];
  for (const [id, title, rowHtml, reason] of badRows) {
    tc({ id, req: ["FR-03"], level: "Unit", technique: "Equivalence partitioning", title: `damaged row: ${title}`, input: "a page of one good row and one damaged row", expected: `1 row read; 1 rejected with a reason matching ${reason}` }, (t) => {
      const r = read(pageOf([renderRow(syntheticLicence(1)), rowHtml]));
      if (!r.recognised) throw new Error(r.reason);
      t.actual(`${r.rows.length} read; rejected: ${r.rejected.map((x) => `row ${x.position}: ${x.reason}`).join(" ")}`);
      expect(r.rows).toHaveLength(1);
      expect(r.rejected).toHaveLength(1);
      expect(r.rejected[0].position).toBe(2);
      expect(r.rejected[0].reason).toMatch(reason);
    });
  }
  const sizes: [string, number][] = [["UT-IM-12", 1], ["UT-IM-13", 50], ["UT-IM-14", 51]];
  for (const [id, n] of sizes) {
    tc({ id, req: ["FR-03"], level: "Unit", technique: "Boundary value analysis", title: `page of ${n} row${n > 1 ? "s" : ""}`, input: `a licence table with ${n} good row${n > 1 ? "s" : ""}`, expected: `${n} read, 0 rejected` }, (t) => {
      const r = read(pageOf(Array.from({ length: n }, (_, i) => renderRow(syntheticLicence(100 + i)))));
      t.actual(r.recognised ? `${r.rows.length} read, ${r.rejected.length} rejected` : r.reason);
      expect(r.recognised && r.rows.length).toBe(n);
    });
  }
  tc({ id: "UT-IM-15", req: ["FR-01"], level: "Unit", technique: "Equivalence partitioning", title: "address, phone and branch text forms seen on the Bureau's page", input: `"26-D, Raheem Plaza, Murree Road, Sadar, Rawalpindi, Punjab 515581110"; "Tariq Road, Commercial Area, PECH, , 4555374"; "051-9253241 , 0519253247 ,"; "Shop 4, Main Bazaar"`, expected: "city Rawalpindi with phone 515581110; city not given with phone 4555374; two phones; city not given" }, (t) => {
    const got = [parseBranch("26-D, Raheem Plaza, Murree Road, Sadar, Rawalpindi, Punjab 515581110"), parseBranch("Tariq Road, Commercial Area, PECH, , 4555374"), splitPhones("051-9253241 , 0519253247 ,"), cityFromAddress("Shop 4, Main Bazaar")];
    t.actual(JSON.stringify(got));
    expect(got).toEqual([
      { address: "26-D, Raheem Plaza, Murree Road, Sadar, Rawalpindi, Punjab", city: "Rawalpindi", phones: ["515581110"] },
      { address: "Tariq Road, Commercial Area, PECH", city: null, phones: ["4555374"] },
      ["051-9253241", "0519253247"], null,
    ]);
  });
});

describe("Rejecting files that are not a licence list page (FR-07, NFR-08)", () => {
  invalidFiles().forEach(({ file, kind, reason }, i) => {
    tc({ id: `UT-IF-${String(i + 1).padStart(2, "0")}`, req: ["FR-07", "NFR-08"], level: "Unit", technique: "Equivalence partitioning", title: kind, input: `${file.name} (${file.bytes.length.toLocaleString("en")} bytes)`, expected: `rejected with a reason matching ${reason}; no crash` }, (t) => {
      const r = read(file);
      t.actual(r.recognised ? `accepted with ${r.rows.length} rows` : `rejected: ${r.reason}`);
      expect(r.recognised).toBe(false);
      if (!r.recognised) expect(r.reason).toMatch(reason);
    });
  });
  tc({ id: "UT-IF-21", req: ["FR-07"], level: "Unit", technique: "Boundary value analysis", title: "file of exactly 5 MB is not refused for its size", input: "a good page padded to exactly 5,242,880 bytes", expected: "read (50 rows)" }, (t) => {
    const page = new TextDecoder().decode(goodPage(1).bytes);
    const pad = 5 * 1024 * 1024 - bytes(page).length - 9;
    const r = read({ name: "exact.html", bytes: bytes(page + "<!-- " + "x".repeat(pad) + " -->") });
    t.actual(r.recognised ? `${r.rows.length} rows read` : r.reason);
    expect(r.recognised && r.rows.length).toBe(50);
  });
});

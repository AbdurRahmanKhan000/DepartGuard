import { describe, expect } from "vitest";
import { INCREMENT_1_PIPELINE, runCheck } from "@/engine";
import { exactNumberFilter } from "@/engine/filters/exactNumber";
import { STORED_COPY_STATEMENT } from "@/engine/types";
import { LICENCE_STATUSES } from "@/domain/types";
import { fakeData, licence, offer, TODAY } from "../support/fakeData";
import { tc } from "../support/tc";

const zarfin = licence({ id: 1, licenceNumber: 41, zoneCode: "PWR", title: "Zarfin Gulf Overseas Services", proprietor: "Arlen Dovik", headOfficeCity: "Peshawar", phones: ["091-9000111"], branches: [{ address: "Suite 2, Cedar Arcade, Test Road 4, Mardan, Khyber Pakhtunkhwa", city: "Mardan", phones: ["0937-900222"] }] });
const meloria = licence({ id: 2, licenceNumber: 77, zoneCode: "LHR", title: "Meloria Star Manpower Bureau", proprietor: "Bevin Halberd", headOfficeCity: "Lahore", headOfficeAddress: "Office 9, Sample Street 3, Lahore, Punjab", phones: ["042-9000333"] });
const twin = licence({ id: 3, licenceNumber: 41, zoneCode: "KAR", title: "Tavrik Bridge Recruiting Agency", proprietor: null, headOfficeCity: "Karachi South", headOfficeAddress: "Office 1, Karachi South, Sindh", phones: [] });
const data = fakeData([zarfin, meloria, twin]);
const codes = (r: { findings: { code: string }[] }) => r.findings.map((f) => f.code);
const check = (o: Parameters<typeof offer>[0], d = data, today = TODAY) => runCheck(offer(o), d, today);

describe("Exact licence number (FR-12)", () => {
  tc({ id: "UT-EN-01", req: ["FR-12"], level: "Unit", technique: "Equivalence partitioning", title: "number stored, written exactly", input: `licence number "0077 / LHR"`, expected: "licence 0077 / LHR found by number" }, async (t) => {
    const r = await check({ licenceNumber: "0077 / LHR" });
    t.actual(`${codes(r).join(", ")}; matched ${r.matched?.licence.title} by ${r.matched?.by}`);
    expect(r.matched).toMatchObject({ by: "number", licence: { id: 2 } });
    expect(codes(r)).toContain("number.found");
  });
  tc({ id: "UT-EN-02", req: ["FR-12"], level: "Unit", technique: "Equivalence partitioning", title: "number stored, written with spaces and small letters", input: `licence number "  77 /  lhr "`, expected: "the same licence found" }, async (t) => {
    const r = await check({ licenceNumber: "  77 /  lhr " });
    t.actual(`matched ${r.matched?.licence.title}`);
    expect(r.matched?.licence.id).toBe(2);
  });
  tc({ id: "UT-EN-03", req: ["FR-12"], level: "Unit", technique: "Equivalence partitioning", title: "number not stored", input: `licence number "9999/LHR"`, expected: `one finding "No licence was found for this agent" that names the number searched for (fix round, problem 5d: no second finding "No licence found with this number"); no licence matched` }, async (t) => {
    const r = await check({ licenceNumber: "9999/LHR" });
    const f = r.findings.find((x) => x.code === "agent.no_licence");
    t.actual(`${f?.title}: ${f?.detail}; number.not_found findings: ${r.findings.filter((x) => x.code === "number.not_found").length}; matched: ${r.matched ? "yes" : "no"}`);
    expect(f?.title).toBe("No licence was found for this agent");
    expect(f?.detail).toContain(`the licence number "9999/LHR"`);
    expect(f?.facts).toEqual([{ label: "Licence number", entered: "9999/LHR", official: "not on the list" }]);
    expect(r.findings.filter((x) => x.code === "number.not_found")).toHaveLength(0);
    expect(r.matched).toBeNull();
  });
  tc({ id: "UT-EN-04", req: ["FR-12"], level: "Unit", technique: "Equivalence partitioning", title: "number stored under another zone", input: `licence number "77/KAR" (77 is stored under LHR only)`, expected: "not found, and the result says the number is on the list under LHR" }, async (t) => {
    const r = await check({ licenceNumber: "77/KAR" });
    const f = r.findings.find((x) => x.code === "agent.no_licence"); // fix round, problem 5d: the note is carried by the one finding
    t.actual(f?.detail ?? "no finding");
    expect(f?.detail).toContain("0077 / LHR");
    expect(r.matched).toBeNull();
  });
  tc({ id: "UT-EN-05", req: ["FR-12"], level: "Unit", technique: "Equivalence partitioning", title: "digits only, one licence has the number", input: `licence number "77"`, expected: "licence 0077 / LHR found" }, async (t) => {
    const r = await check({ licenceNumber: "77" });
    t.actual(`matched ${r.matched?.licence.title}`);
    expect(r.matched?.licence.id).toBe(2);
  });
  tc({ id: "UT-EN-06", req: ["FR-12"], level: "Unit", technique: "Equivalence partitioning", title: "digits only, two zones have the number", input: `licence number "41" (stored as 0041 / PWR and 0041 / KAR)`, expected: "no licence matched; the person is asked to add the zone letters, both shown" }, async (t) => {
    const r = await check({ licenceNumber: "41" });
    const f = r.findings.find((x) => x.code === "number.several");
    t.actual(f?.detail ?? "no finding");
    expect(r.matched).toBeNull();
    expect(f?.detail).toContain("0041 / PWR");
    expect(f?.detail).toContain("0041 / KAR");
  });
  tc({ id: "UT-EN-07", req: ["FR-12"], level: "Unit", technique: "Equivalence partitioning", title: "text that is not a licence number", input: `licence number "ask him"`, expected: `finding "The licence number could not be read"` }, async (t) => {
    const r = await check({ licenceNumber: "ask him" });
    t.actual(codes(r).join(", "));
    expect(codes(r)).toContain("number.unreadable");
  });
  tc({ id: "UT-EN-08", req: ["FR-12"], level: "Unit", technique: "Equivalence partitioning", title: "zone written as the city name", input: `licence number "41/Peshawar"`, expected: "licence 0041 / PWR found" }, async (t) => {
    const r = await check({ licenceNumber: "41/Peshawar" });
    t.actual(`matched ${r.matched?.licence.title}`);
    expect(r.matched?.licence.id).toBe(1);
  });
  tc({ id: "UT-EN-09", req: ["FR-12"], level: "Unit", technique: "Requirements-based", title: "the number filter works alone (one module per check)", input: "only the exact-number filter in the pipe", expected: "only FR-12 findings" }, async (t) => {
    const r = await runCheck(offer({ licenceNumber: "77/LHR", agentName: "Anything" }), data, TODAY, [exactNumberFilter]);
    t.actual(r.findings.map((f) => f.requirement).join(", "));
    expect(r.findings.every((f) => f.requirement === "FR-12")).toBe(true);
  });
});

describe("Closest licensed matches (FR-13)", () => {
  tc({ id: "UT-EN-10", req: ["FR-13"], level: "Unit", technique: "Equivalence partitioning", title: "title with one letter changed, with its city", input: `name "Zarfin Gulf Overseas Servises", city Peshawar, no licence number`, expected: "Zarfin Gulf Overseas Services is first in the list" }, async (t) => {
    const r = await check({ agentName: "Zarfin Gulf Overseas Servises", officeCity: "Peshawar" });
    t.actual(r.closest.map((c) => c.licence.title).join(" | "));
    expect(r.closest[0].licence.id).toBe(1);
  });
  tc({ id: "UT-EN-11", req: ["FR-13"], level: "Unit", technique: "Equivalence partitioning", title: "proprietor name entered instead of the title", input: `name "Bevin Halberd"`, expected: "the licence of that proprietor is first in the list" }, async (t) => {
    const r = await check({ agentName: "Bevin Halberd" });
    t.actual(r.closest.map((c) => c.licence.title).join(" | "));
    expect(r.closest[0]?.licence.id).toBe(2);
  });
  tc({ id: "UT-EN-12", req: ["FR-13"], level: "Unit", technique: "Equivalence partitioning", title: "name unlike anything on the list", input: `name "Qqqq Wwww Xxxx"`, expected: `empty list and the finding "No licensed agent with a similar name was found"` }, async (t) => {
    const r = await check({ agentName: "Qqqq Wwww Xxxx" });
    t.actual(`${r.closest.length} listed; ${codes(r).join(", ")}`);
    expect(r.closest).toHaveLength(0);
    expect(codes(r)).toContain("closest.none");
  });
  tc({ id: "UT-EN-13", req: ["FR-13"], level: "Unit", technique: "Equivalence partitioning", title: "two equally close titles: the one in the entered city comes first", input: `two licences titled "Kelvara Pearl International" in Lahore and Peshawar; name "Kelvara Pearl International", city Peshawar`, expected: "the Peshawar licence first" }, async (t) => {
    const a = licence({ id: 10, licenceNumber: 500, zoneCode: "LHR", title: "Kelvara Pearl International", headOfficeCity: "Lahore", headOfficeAddress: "Lahore", phones: [] });
    const b = licence({ id: 11, licenceNumber: 501, zoneCode: "PWR", title: "Kelvara Pearl International", headOfficeCity: "Peshawar", phones: [] });
    const r = await check({ agentName: "Kelvara Pearl International", officeCity: "Peshawar" }, fakeData([a, b]));
    t.actual(r.closest.map((c) => `${c.licence.licenceNumber} ${c.licence.headOfficeCity}`).join(" | "));
    expect(r.closest[0].licence.id).toBe(11);
  });
  tc({ id: "UT-EN-14", req: ["FR-13"], level: "Unit", technique: "Boundary value analysis", title: "the list never holds more than five", input: "eight licences with near-identical titles; name close to all", expected: "5 listed" }, async (t) => {
    const many = Array.from({ length: 8 }, (_, i) => licence({ id: 20 + i, licenceNumber: 600 + i, title: `Dovrin Summit Enterprises ${"ABCDEFGH"[i]}`, phones: [] }));
    const r = await check({ agentName: "Dovrin Summit Enterprises" }, fakeData(many));
    t.actual(`${r.closest.length} listed`);
    expect(r.closest).toHaveLength(5);
  });
  tc({ id: "UT-EN-15", req: ["FR-13", "FR-12"], level: "Unit", technique: "Decision table", title: "licence found by number: no closest list is made", input: `licence number "77/LHR" and name "Zarfin Gulf Overseas Services"`, expected: "no closest list; the name is compared under FR-16 instead" }, async (t) => {
    const r = await check({ licenceNumber: "77/LHR", agentName: "Zarfin Gulf Overseas Services" });
    t.actual(`${r.closest.length} listed; ${codes(r).join(", ")}`);
    expect(r.closest).toHaveLength(0);
    expect(codes(r)).toContain("compare.name.mismatch");
  });
});

describe("Possible copycat (FR-14): decision table", () => {
  // Conditions: licence number ties the offer | name close to a licensed title | phone | city   -> outcome
  const rows: [string, string, Parameters<typeof offer>[0], string, string | null][] = [
    ["UT-CC-01", "no number; name close; phone wrong; city wrong", { agentName: "Zarfin Gulf Overseas Servises", phone: "0300-5550000", officeCity: "Quetta" }, "copycat.possible", null],
    ["UT-CC-02", "no number; name close; phone wrong; city right", { agentName: "Zarfin Gulf Overseas Servises", phone: "0300-5550000", officeCity: "Peshawar" }, "copycat.possible", null],
    ["UT-CC-03", "no number; name close; phone right; city wrong", { agentName: "Zarfin Gulf Overseas Servises", phone: "091 9000111", officeCity: "Quetta" }, "copycat.possible", null],
    ["UT-CC-04", "no number; name close; phone wrong; city not given", { agentName: "Zarfin Gulf Overseas Servises", phone: "0300-5550000" }, "copycat.possible", null],
    ["UT-CC-05", "no number; name close; phone not given; city wrong", { agentName: "Zarfin Gulf Overseas Servises", officeCity: "Quetta" }, "copycat.possible", null],
    ["UT-CC-06", "no number; exact title; phone right; city right", { agentName: "Zarfin Gulf Overseas Services", phone: "091-9000111", officeCity: "Peshawar" }, "name.matched", "name"],
    ["UT-CC-07", "no number; name close; phone right; city not given", { agentName: "Zarfin Gulf Overseas Servises", phone: "091-9000111" }, "name.matched", "name"],
    ["UT-CC-08", "no number; name close; phone not given; city is a branch city", { agentName: "Zarfin Gulf Overseas Servises", officeCity: "Mardan" }, "name.matched", "name"],
    ["UT-CC-09", "no number; name close; phone not given; city not given", { agentName: "Zarfin Gulf Overseas Servises" }, "copycat.not_confirmed", null],
    ["UT-CC-10", "number matches a licence; phone wrong", { licenceNumber: "41/PWR", agentName: "Zarfin Gulf Overseas Services", phone: "0300-5550000" }, "compare.phone.mismatch", "number"],
    ["UT-CC-11", "no number; name not close to any title; phone and city wrong", { agentName: "Qqqq Wwww Xxxx", phone: "0300-5550000", officeCity: "Quetta" }, "closest.none", null],
    ["UT-CC-12", "number not on the list; name close; phone wrong", { licenceNumber: "9999/PWR", agentName: "Zarfin Gulf Overseas Servises", phone: "0300-5550000" }, "copycat.possible", null],
  ];
  const meaning: Record<string, string> = {
    "copycat.possible": `"Possible copycat of a licensed name"`, "name.matched": "no copycat flag; licence matched by name",
    "copycat.not_confirmed": "no copycat flag; not confirmed, advice to ask for the licence number", "compare.phone.mismatch": "no copycat flag; phone mismatch under FR-16",
    "closest.none": "no copycat flag; no similar licensed name",
  };
  for (const [id, title, input, code, by] of rows) {
    tc({ id, req: ["FR-14"], level: "Unit", technique: "Decision table", title, input: JSON.stringify(input), expected: meaning[code] }, async (t) => {
      const r = await check(input);
      t.actual(`${codes(r).join(", ")}; matched by ${r.matched?.by ?? "nothing"}`);
      expect(codes(r)).toContain(code);
      expect(codes(r).includes("copycat.possible")).toBe(code === "copycat.possible");
      expect(r.matched?.by ?? null).toBe(by);
    });
  }
  tc({ id: "UT-CC-13", req: ["FR-14"], level: "Unit", technique: "Requirements-based", title: "the flag names the licensed title and the details that do not match", input: `name "Zarfin Gulf Overseas Servises", phone 0300-5550000, city Quetta`, expected: "the flag names Zarfin Gulf Overseas Services, 0041 / PWR, the phone number and the office city, and shows the official phone and cities" }, async (t) => {
    const r = await check({ agentName: "Zarfin Gulf Overseas Servises", phone: "0300-5550000", officeCity: "Quetta" });
    const f = r.findings.find((x) => x.code === "copycat.possible")!;
    t.actual(`${f.detail} ${JSON.stringify(f.facts)}`);
    expect(f.detail).toContain("Zarfin Gulf Overseas Services");
    expect(f.detail).toContain("0041 / PWR");
    expect(f.detail).toContain("the phone number and the office city");
    expect(JSON.stringify(f.facts)).toContain("091-9000111");
    expect(JSON.stringify(f.facts)).toContain("Peshawar, Mardan");
    expect(f.detail).toContain("does not prove");
  });
  tc({ id: "UT-CC-14", req: ["FR-14"], level: "Unit", technique: "Requirements-based", title: "the flag is never raised when the licence was found by its number, even if the name differs", input: `licence number "41/PWR", name "Zarfin Gulf Overseas Servises", phone and city wrong`, expected: "no copycat flag; phone and city mismatches under FR-16" }, async (t) => {
    const r = await check({ licenceNumber: "41/PWR", agentName: "Zarfin Gulf Overseas Servises", phone: "0300-5550000", officeCity: "Quetta" });
    t.actual(codes(r).join(", "));
    expect(codes(r)).not.toContain("copycat.possible");
    expect(codes(r)).toEqual(expect.arrayContaining(["compare.phone.mismatch", "compare.city.mismatch", "compare.name.matches"]));
  });
});

describe("Licence status (FR-15)", () => {
  LICENCE_STATUSES.forEach((status, i) => {
    tc({ id: `UT-ST-0${i + 1}`, req: ["FR-15"], level: "Unit", technique: "Equivalence partitioning", title: `status ${status}`, input: `a licence marked ${status}, expiry 31 December 2027`, expected: `status ${status} and the expiry date 31 December 2027 shown` }, async (t) => {
      const l = licence({ id: 50, licenceNumber: 800, zoneCode: "SKT", status, expiryDate: "2027-12-31" });
      const r = await check({ licenceNumber: "800/SKT" }, fakeData([l]));
      const f = r.findings.find((x) => x.requirement === "FR-15")!;
      t.actual(`${f.title}. ${f.detail}`);
      expect(f.title).toBe(`Licence status: ${status}`);
      expect(f.detail).toContain("31 December 2027");
      expect(f.kind).toBe(status === "Valid" ? "information" : "attention");
    });
  });
  const expiry: [string, string, boolean, string][] = [
    ["UT-ST-07", "2026-12-04", true, "expiry date yesterday"],
    ["UT-ST-08", "2026-12-05", false, "expiry date today (the last valid day)"],
    ["UT-ST-09", "2026-12-06", false, "expiry date tomorrow"],
  ];
  for (const [id, date, expired, why] of expiry) {
    tc({ id, req: ["FR-15"], level: "Unit", technique: "Boundary value analysis", title: `marked Valid, ${why}`, input: `status Valid, expiry ${date}, day of the check ${TODAY}`, expected: expired ? "reported as expired, with the sentence that the list marks it Valid but its expiry date has passed" : "reported as Valid" }, async (t) => {
      const l = licence({ id: 51, licenceNumber: 801, zoneCode: "SKT", status: "Valid", expiryDate: date });
      const r = await check({ licenceNumber: "801/SKT" }, fakeData([l]));
      const f = r.findings.find((x) => x.requirement === "FR-15")!;
      t.actual(`${f.title}. ${f.detail}`);
      expect(f.code).toBe(expired ? "status.valid_but_expired" : "status.valid");
      if (expired) {
        expect(f.title).toBe("Licence status: expired");
        expect(f.detail).toMatch(/still marks licence .* as Valid, but its expiry date, 4 December 2026, has passed/);
      }
    });
  }
  tc({ id: "UT-ST-10", req: ["FR-15", "FR-01"], level: "Unit", technique: "Equivalence partitioning", title: "marked Valid with no expiry date on the list", input: "status Valid, expiry date empty", expected: `Valid, expiry date "not given"` }, async (t) => {
    const l = licence({ id: 52, licenceNumber: 802, zoneCode: "SKT", status: "Valid", expiryDate: null });
    const r = await check({ licenceNumber: "802/SKT" }, fakeData([l]));
    const f = r.findings.find((x) => x.requirement === "FR-15")!;
    t.actual(`${f.title}. ${f.detail}`);
    expect(f.code).toBe("status.valid");
    expect(f.detail).toContain("not given");
  });
  tc({ id: "UT-ST-11", req: ["FR-15"], level: "Unit", technique: "Equivalence partitioning", title: "no licence matched", input: `licence number "9999/LHR"`, expected: "no status reported; the result says no licence was matched" }, async (t) => {
    const r = await check({ licenceNumber: "9999/LHR" });
    t.actual(codes(r).join(", "));
    expect(codes(r)).toContain("status.no_licence");
  });
});

describe("Comparison with the official record (FR-16)", () => {
  const base = { licenceNumber: "41/PWR" };
  const rows: [string, string, Parameters<typeof offer>[0], string[]][] = [
    ["UT-CM-01", "own title, phone and city", { ...base, agentName: "Zarfin Gulf Overseas Services", phone: "091-9000111", officeCity: "Peshawar" }, ["compare.name.matches", "compare.phone.matches", "compare.city.matches"]],
    ["UT-CM-02", "wrong phone", { ...base, agentName: "Zarfin Gulf Overseas Services", phone: "0300-5550000", officeCity: "Peshawar" }, ["compare.name.matches", "compare.phone.mismatch", "compare.city.matches"]],
    ["UT-CM-03", "wrong city", { ...base, agentName: "Zarfin Gulf Overseas Services", phone: "091-9000111", officeCity: "Quetta" }, ["compare.name.matches", "compare.phone.matches", "compare.city.mismatch"]],
    ["UT-CM-04", "branch city and branch phone", { ...base, agentName: "Zarfin Gulf Overseas Services", phone: "0937 900222", officeCity: "mardan" }, ["compare.name.matches", "compare.phone.matches", "compare.city.matches"]],
    ["UT-CM-05", "quite different agent name", { ...base, agentName: "Meloria Star Manpower Bureau", phone: "091-9000111", officeCity: "Peshawar" }, ["compare.name.mismatch", "compare.phone.matches", "compare.city.matches"]],
    ["UT-CM-06", "proprietor name given as the agent name", { ...base, agentName: "Arlen Dovik" }, ["compare.name.matches", "compare.phone.not_checked", "compare.city.not_checked"]],
    ["UT-CM-07", "nothing but the number", { ...base }, ["compare.name.not_checked", "compare.phone.not_checked", "compare.city.not_checked"]],
  ];
  for (const [id, title, input, expected] of rows) {
    tc({ id, req: ["FR-16"], level: "Unit", technique: "Decision table", title, input: JSON.stringify(input), expected: expected.map((c) => c.replace("compare.", "").replace(".", ": ").replace("_", " ")).join("; ") }, async (t) => {
      const r = await check(input);
      const got = codes(r).filter((c) => c.startsWith("compare."));
      t.actual(got.map((c) => c.replace("compare.", "").replace(".", ": ").replace("_", " ")).join("; "));
      expect(got).toEqual(expected);
    });
  }
  tc({ id: "UT-CM-08", req: ["FR-16"], level: "Unit", technique: "Requirements-based", title: "a mismatch shows the official value beside the entered one", input: `licence 41/PWR with phone 0300-5550000 and city Quetta`, expected: "phone finding shows 091-9000111 and 0937-900222; city finding shows Peshawar, Mardan" }, async (t) => {
    const r = await check({ ...base, phone: "0300-5550000", officeCity: "Quetta" });
    const p = r.findings.find((f) => f.code === "compare.phone.mismatch")!.facts![0];
    const c = r.findings.find((f) => f.code === "compare.city.mismatch")!.facts![0];
    t.actual(`${JSON.stringify(p)} ${JSON.stringify(c)}`);
    expect(p).toEqual({ label: "Phone", entered: "0300-5550000", official: "091-9000111, 0937-900222" });
    expect(c).toEqual({ label: "Office city", entered: "Quetta", official: "Peshawar, Mardan" });
  });
  tc({ id: "UT-CM-09", req: ["FR-16"], level: "Unit", technique: "Equivalence partitioning", title: `"Karachi" agrees with the Bureau's "Karachi South"`, input: `licence 41/KAR (head office city Karachi South), city "Karachi"`, expected: "city matches" }, async (t) => {
    const r = await check({ licenceNumber: "41/KAR", officeCity: "Karachi" });
    t.actual(codes(r).filter((c) => c.startsWith("compare.city")).join(", "));
    expect(codes(r)).toContain("compare.city.matches");
  });
  tc({ id: "UT-CM-10", req: ["FR-16", "FR-01"], level: "Unit", technique: "Equivalence partitioning", title: "official record has no phone", input: `licence 41/KAR (no phone on record), phone 0300-5550000`, expected: `mismatch, official value shown as "no phone on the official record"` }, async (t) => {
    const r = await check({ licenceNumber: "41/KAR", phone: "0300-5550000" });
    const f = r.findings.find((x) => x.code === "compare.phone.mismatch");
    t.actual(JSON.stringify(f?.facts));
    expect(f?.facts?.[0].official).toBe("no phone on the official record");
  });
});

describe("Data date, stored-copy statement, repeatability (FR-17, FR-18, NFR-05, NFR-19, NFR-20)", () => {
  tc({ id: "UT-DD-01", req: ["FR-17"], level: "Unit", technique: "Equivalence partitioning", title: "result shows the collection date of the licence list", input: "data collected 1 December 2026; check on 5 December 2026", expected: "source licence list, collection date 2026-12-01, 4 days old, no warning" }, async (t) => {
    const r = await check({ licenceNumber: "77/LHR" });
    t.actual(JSON.stringify(r.sources));
    expect(r.sources).toEqual([expect.objectContaining({ source: "licence_list", collectionDate: "2026-12-01", ageDays: 4, warning: "none" })]);
  });
  tc({ id: "UT-DD-02", req: ["FR-17"], level: "Unit", technique: "Equivalence partitioning", title: "no official data in the system", input: "an empty system; any offer", expected: "the check does not run and says no official data has been loaded; no findings" }, async (t) => {
    const r = await check({ licenceNumber: "77/LHR" }, fakeData([], []));
    t.actual(`ran: ${r.ran}; ${r.notRunReason}; ${r.findings.length} findings`);
    expect(r.ran).toBe(false);
    expect(r.notRunReason).toMatch(/no official data has been loaded/);
    expect(r.findings).toHaveLength(0);
  });
  tc({ id: "UT-DD-03", req: ["FR-18", "NFR-19"], level: "Unit", technique: "Decision table", title: "every kind of result carries the stored-copy statement naming the Bureau", input: "five offers: found by number, not found, copycat, matched by name, and a check that cannot run", expected: "all five carry the statement; it names the Bureau of Emigration and Overseas Employment and says it is not a live link" }, async (t) => {
    const results = [
      await check({ licenceNumber: "77/LHR" }), await check({ licenceNumber: "9999/LHR" }),
      await check({ agentName: "Zarfin Gulf Overseas Servises", phone: "0300-5550000" }),
      await check({ agentName: "Zarfin Gulf Overseas Services", phone: "091-9000111" }),
      await check({ licenceNumber: "77/LHR" }, fakeData([], [])),
    ];
    t.actual(`${results.filter((r) => r.statement === STORED_COPY_STATEMENT).length} of 5 carry it: "${STORED_COPY_STATEMENT}"`);
    for (const r of results) expect(r.statement).toBe(STORED_COPY_STATEMENT);
    expect(STORED_COPY_STATEMENT).toContain("stored copy");
    expect(STORED_COPY_STATEMENT).toContain("Bureau of Emigration and Overseas Employment");
    expect(STORED_COPY_STATEMENT).toContain("not a live link");
  });
  tc({ id: "UT-DD-04", req: ["NFR-05"], level: "Unit", technique: "Requirements-based", title: "the same offer against the same data gives the same result", input: "six different offers, each checked 20 times", expected: "120 results, each identical to the first for its offer" }, async (t) => {
    const offers = [{ licenceNumber: "77/LHR" }, { licenceNumber: "41" }, { agentName: "Zarfin Gulf Overseas Servises", phone: "0300-5550000" }, { agentName: "Bevin Halberd" }, { agentName: "Qqqq" }, { licenceNumber: "41/PWR", phone: "091-9000111", officeCity: "Mardan" }];
    let same = 0;
    for (const o of offers) {
      const first = JSON.stringify(await check(o));
      for (let i = 0; i < 20; i++) if (JSON.stringify(await check(o)) === first) same++;
    }
    t.actual(`${same} of 120 identical`);
    expect(same).toBe(120);
  });
  tc({ id: "UT-DD-05", req: ["NFR-20"], level: "Unit", technique: "Requirements-based", title: `no finding uses the words "safe", "guaranteed" or "genuine", or calls a named party a fraud`, input: "the text of every finding from 14 offers that between them produce every finding code", expected: "none of the words found" }, async (t) => {
    const statusData = fakeData([zarfin, meloria, twin, ...LICENCE_STATUSES.map((s, i) => licence({ id: 60 + i, licenceNumber: 900 + i, zoneCode: "GRT", status: s, title: `Status Sample ${s}` })), licence({ id: 70, licenceNumber: 950, zoneCode: "GRT", status: "Valid", expiryDate: "2020-01-01", title: "Lapsed Sample" })]);
    const offers = [
      {}, { licenceNumber: "x" }, { licenceNumber: "41" }, { licenceNumber: "9999/LHR", agentName: "Qqqq" }, { agentName: "Zarfin Gulf Overseas Servises" },
      { agentName: "Zarfin Gulf Overseas Servises", phone: "1", officeCity: "Quetta" }, { agentName: "Zarfin Gulf Overseas Services", officeCity: "Peshawar" },
      { licenceNumber: "41/PWR", agentName: "Other Name Entirely", phone: "1", officeCity: "Quetta" }, { licenceNumber: "41/PWR", agentName: "Arlen Dovik", phone: "091-9000111", officeCity: "Peshawar" },
      { licenceNumber: "950/GRT" }, { agentName: "Zarfin Overseas" }, ...LICENCE_STATUSES.map((_, i) => ({ licenceNumber: `${900 + i}/GRT` })),
    ];
    const text: string[] = [];
    const seen = new Set<string>();
    for (const o of offers) {
      const r = await check(o, statusData);
      text.push(r.statement, ...r.sources.map((s) => s.message ?? ""));
      for (const f of r.findings) { seen.add(f.code); text.push(f.title, f.detail, JSON.stringify(f.facts ?? "")); }
    }
    const bad = text.filter((s) => /\bsafe\b|guarante|genuine|\bfraud|\bscam|\bfake\b|\bcriminal/i.test(s));
    t.actual(`${seen.size} finding codes seen; ${bad.length} texts with a forbidden word`);
    expect(bad).toEqual([]);
    expect(seen.size).toBeGreaterThanOrEqual(22);
  });
  tc({ id: "UT-DD-06", req: ["FR-12", "FR-13", "FR-14", "FR-15", "FR-16", "FR-17", "FR-21", "FR-25", "FR-29", "FR-32", "FR-39", "FR-76"], level: "Unit", technique: "Requirements-based", title: "the line of checks holds the six checks of Increment 1, the six of Increment 2 and the wording check of Increment 3, in order", input: "the pipeline", expected: "data date, direct offer, exact licence number, closest licensed matches, possible copycat, licence status, comparison with the official record, no licence found, permission, money, wording, verdict, guidance" }, (t) => {
    const names = INCREMENT_1_PIPELINE.map((f) => f.name).join(", ");
    t.actual(names);
    expect(names).toBe("data date, direct offer, exact licence number, closest licensed matches, possible copycat, licence status, comparison with the official record, no licence found, permission, money, wording, verdict, guidance"); // Increment 3 put the wording check (FR-39) in front of the verdict
  });
});

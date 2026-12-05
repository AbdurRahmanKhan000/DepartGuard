import { describe, expect } from "vitest";
import { daysBetween, formatDate, isValidIsoDate, parseBureauDate, todayInPakistan } from "@/domain/dates";
import { describeSource } from "@/engine/filters/dataDate";
import { tc } from "../support/tc";

describe("Dates (FR-01, FR-15)", () => {
  const cases: [string, string, string | null | undefined, string][] = [
    ["UT-DT-01", "31/12/2026", "2026-12-31", "a valid date"],
    ["UT-DT-02", "1/2/2026", "2026-02-01", "day and month with one digit"],
    ["UT-DT-03", "", null, "empty (not given)"],
    ["UT-DT-04", "31/02/2026", undefined, "a day that does not exist"],
    ["UT-DT-05", "2026-12-31", undefined, "another date form"],
    ["UT-DT-06", "29/02/2024", "2024-02-29", "29 February in a leap year (boundary)"],
    ["UT-DT-07", "29/02/2025", undefined, "29 February in a year that is not a leap year (boundary)"],
  ];
  for (const [id, input, expected, why] of cases) {
    tc({ id, req: ["FR-01", "FR-03"], level: "Unit", technique: id >= "UT-DT-06" ? "Boundary value analysis" : "Equivalence partitioning", title: `Bureau date: ${why}`, input: `"${input}"`, expected: expected === undefined ? "refused (not a date)" : expected === null ? "not given" : expected }, (t) => {
      const got = parseBureauDate(input);
      t.actual(got === undefined ? "refused (not a date)" : got === null ? "not given" : got);
      expect(got).toBe(expected);
    });
  }
  tc({ id: "UT-DT-08", req: ["NFR-11"], level: "Unit", technique: "Equivalence partitioning", title: "days between two dates, across a month and a year end", input: "2026-11-21 to 2026-12-05; 2026-12-31 to 2027-01-01; 2026-12-05 to 2026-12-04", expected: "14; 1; -1" }, (t) => {
    const got = [daysBetween("2026-11-21", "2026-12-05"), daysBetween("2026-12-31", "2027-01-01"), daysBetween("2026-12-05", "2026-12-04")];
    t.actual(got.join("; "));
    expect(got).toEqual([14, 1, -1]);
  });
  tc({ id: "UT-DT-09", req: ["FR-17"], level: "Unit", technique: "Equivalence partitioning", title: "date shown in words; today's date is Pakistan's date", input: `"2026-12-05"; the moment 2026-12-05 19:30 UTC`, expected: `"5 December 2026"; "2026-12-06" (already the next day in Pakistan)` }, (t) => {
    const got = [formatDate("2026-12-05"), todayInPakistan(new Date("2026-12-05T19:30:00Z")), formatDate(null)];
    t.actual(got.join("; "));
    expect(got).toEqual(["5 December 2026", "2026-12-06", "not given"]);
    expect(isValidIsoDate("2026-13-01")).toBe(false);
  });
});

describe("Data age warnings (NFR-11, FR-17)", () => {
  const today = "2026-12-05";
  const ages: [string, number, "none" | "old" | "very_old"][] = [
    ["UT-AG-01", 0, "none"], ["UT-AG-02", 13, "none"], ["UT-AG-03", 14, "none"], ["UT-AG-04", 15, "old"],
    ["UT-AG-05", 30, "old"], ["UT-AG-06", 31, "very_old"], ["UT-AG-07", 400, "very_old"],
  ];
  for (const [id, age, warning] of ages) {
    const date = new Date(Date.parse(`${today}T00:00:00Z`) - age * 86_400_000).toISOString().slice(0, 10);
    tc({ id, req: ["NFR-11", "FR-17"], level: "Unit", technique: "Boundary value analysis", title: `data ${age} days old`, input: `collection date ${date}; day of the check ${today}`, expected: warning === "none" ? "no warning" : warning === "old" ? "warning" : "stronger warning" }, (t) => {
      const got = describeSource("licence_list", date, today);
      t.actual(`${got.ageDays} days; ${got.warning === "none" ? "no warning" : got.warning === "old" ? "warning" : "stronger warning"}`);
      expect(got.ageDays).toBe(age);
      expect(got.warning).toBe(warning);
      if (warning === "none") expect(got.message).toBeNull();
      if (warning === "old") expect(got.message).toMatch(/^Warning:/);
      if (warning === "very_old") expect(got.message).toMatch(/^Strong warning:/);
    });
  }
});

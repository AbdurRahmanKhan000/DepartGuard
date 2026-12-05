import { describe, expect } from "vitest";
import { editDistance, nameCloseness, trigramSimilarity } from "@/domain/similarity";
import { normaliseName } from "@/domain/text";
import { tc } from "../support/tc";

const close = (a: string, b: string) => nameCloseness(normaliseName(a), normaliseName(b));

describe("Name closeness (FR-13, FR-14, NFR-06)", () => {
  const base = "Zarfin Gulf Overseas Services";
  const steps: [string, string, number, boolean, string][] = [
    ["UT-SM-01", "Zarfin Gulf Overseas Services", 0, true, "0 changes (the same name)"],
    ["UT-SM-02", "Zarfin Gulf Overseas Service", 1, true, "1 change (the limit minus one)"],
    ["UT-SM-03", "Zarfan Gulf Overseas Service", 2, true, "2 changes (the limit)"],
  ];
  for (const [id, other, edits, isClose, why] of steps) {
    tc({ id, req: ["FR-14", "NFR-06"], level: "Unit", technique: "Boundary value analysis", title: why, input: `"${base}" against "${other}"`, expected: `${edits} changes; close = ${isClose}` }, (t) => {
      const got = close(base, other);
      t.actual(`${got.edits} changes; close = ${got.close}; score ${got.score}`);
      expect(got.edits).toBe(edits);
      expect(got.close).toBe(isClose);
    });
  }
  tc({ id: "UT-SM-04", req: ["FR-14", "NFR-06"], level: "Unit", technique: "Boundary value analysis", title: "3 changes in a short two-word name (just over the limit)", input: `"Orvista Star" against "Arvisto Stur"`, expected: "3 changes; close = false" }, (t) => {
    const got = close("Orvista Star", "Arvisto Stur");
    t.actual(`${got.edits} changes; close = ${got.close}; score ${got.score}`);
    expect(got.edits).toBe(3);
    expect(got.close).toBe(false);
  });
  tc({ id: "UT-SM-05", req: ["FR-14"], level: "Unit", technique: "Boundary value analysis", title: "short name (5 letters): 1 change is close, 2 are not", input: `"Halva" against "Halvo" and against "Hulvo"`, expected: "close = true; close = false" }, (t) => {
    const a = close("Halva", "Halvo");
    const b = close("Halva", "Hulvo");
    t.actual(`${a.close}; ${b.close}`);
    expect([a.close, b.close]).toEqual([true, false]);
  });
  tc({ id: "UT-SM-06", req: ["FR-14"], level: "Unit", technique: "Boundary value analysis", title: "name of exactly 6 letters may differ by 2", input: `"Halvex" against "Hulvox"`, expected: "2 changes; close = true" }, (t) => {
    const got = close("Halvex", "Hulvox");
    t.actual(`${got.edits} changes; close = ${got.close}`);
    expect(got).toMatchObject({ edits: 2, close: true });
  });
  tc({ id: "UT-SM-07", req: ["FR-14"], level: "Unit", technique: "Equivalence partitioning", title: "two letters swapped count as one change", input: `"Brimal" against "Birmal"`, expected: "1 change" }, (t) => {
    const got = editDistance("brimal", "birmal");
    t.actual(`${got}`);
    expect(got).toBe(1);
  });
  tc({ id: "UT-SM-08", req: ["FR-13", "FR-14"], level: "Unit", technique: "Equivalence partitioning", title: "quite different names are not close", input: `"Zarfin Gulf Overseas Services" against "Meloria Star Manpower Bureau"`, expected: "close = false" }, (t) => {
    const got = close("Zarfin Gulf Overseas Services", "Meloria Star Manpower Bureau");
    t.actual(`close = ${got.close}; score ${got.score}`);
    expect(got.close).toBe(false);
  });
  tc({ id: "UT-SM-09", req: ["FR-14"], level: "Unit", technique: "Equivalence partitioning", title: "same words in another order are close", input: `"Gulf Zarfin Overseas Services" against "Zarfin Gulf Overseas Services"`, expected: "close = true" }, (t) => {
    const got = close("Gulf Zarfin Overseas Services", "Zarfin Gulf Overseas Services");
    t.actual(`close = ${got.close}; score ${got.score}`);
    expect(got.close).toBe(true);
  });
  tc({ id: "UT-SM-10", req: ["FR-14"], level: "Unit", technique: "Equivalence partitioning", title: "an empty name is never close", input: `"" against "Zarfin"`, expected: "close = false; shared pieces 0" }, (t) => {
    const got = close("", "Zarfin");
    t.actual(`close = ${got.close}; ${trigramSimilarity("", "zarfin")}`);
    expect(got.close).toBe(false);
    expect(trigramSimilarity("", "zarfin")).toBe(0);
  });
  tc({ id: "UT-SM-11", req: ["NFR-05"], level: "Unit", technique: "Requirements-based", title: "the same two names give the same answer every time", input: "one comparison repeated 100 times", expected: "100 identical answers" }, (t) => {
    const first = JSON.stringify(close(base, "Zarfan Gulf Overseas Service"));
    let same = 0;
    for (let i = 0; i < 100; i++) if (JSON.stringify(close(base, "Zarfan Gulf Overseas Service")) === first) same++;
    t.actual(`${same} identical answers`);
    expect(same).toBe(100);
  });
});

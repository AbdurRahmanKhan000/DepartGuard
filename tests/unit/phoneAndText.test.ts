import { describe, expect } from "vitest";
import { normalisePhone, phoneMatches } from "@/domain/phone";
import { clean, containsWords, normaliseCity, normaliseName } from "@/domain/text";
import { tc } from "../support/tc";

describe("Phone comparing (FR-16)", () => {
  const stored = ["051-9253241", "0519253247", "218321-216298"];
  const same: [string, string][] = [
    ["UT-PH-01", "051-9253241"], ["UT-PH-02", "051 925 3241"], ["UT-PH-03", "+92 51 9253241"], ["UT-PH-04", "0092519253241"],
    ["UT-PH-05", "9253241"], ["UT-PH-06", "216298"],
  ];
  for (const [id, entered] of same) {
    tc({ id, req: ["FR-16"], level: "Unit", technique: "Equivalence partitioning", title: `same number written as "${entered}"`, input: `entered "${entered}"; stored ${stored.join(", ")}`, expected: "matches" }, (t) => {
      const got = phoneMatches(entered, stored);
      t.actual(got ? "matches" : "does not match");
      expect(got).toBe(true);
    });
  }
  const different: [string, string, string][] = [
    ["UT-PH-07", "051-9253242", "last digit different"],
    ["UT-PH-08", "0300-1234567", "a quite different number"],
    ["UT-PH-09", "253241", "only six digits of a longer number (below the seven-digit limit for matching by ending)"],
    ["UT-PH-10", "", "nothing entered"],
  ];
  for (const [id, entered, why] of different) {
    tc({ id, req: ["FR-16"], level: "Unit", technique: id === "UT-PH-09" ? "Boundary value analysis" : "Equivalence partitioning", title: `not the same: ${why}`, input: `entered "${entered}"; stored ${stored.join(", ")}`, expected: "does not match" }, (t) => {
      const got = phoneMatches(entered, stored);
      t.actual(got ? "matches" : "does not match");
      expect(got).toBe(false);
    });
  }
  tc({ id: "UT-PH-11", req: ["FR-16"], level: "Unit", technique: "Equivalence partitioning", title: "country code and leading zero removed", input: `"+92 300 1234567", "0300-1234567", "03001234567"`, expected: `all become "3001234567"` }, (t) => {
    const got = ["+92 300 1234567", "0300-1234567", "03001234567"].map(normalisePhone);
    t.actual(got.join(", "));
    expect(new Set(got)).toEqual(new Set(["3001234567"]));
  });
});

describe("Name and city text (FR-13, FR-16)", () => {
  tc({ id: "UT-TX-01", req: ["FR-13", "FR-14"], level: "Unit", technique: "Equivalence partitioning", title: "name written in different ways compares the same", input: `"Al-Hadait Industries (Pvt) Ltd.", "AL HADAIT INDUSTRIES", "al hadait  industries pvt limited"`, expected: `all become "al hadait industries"` }, (t) => {
    const got = ["Al-Hadait Industries (Pvt) Ltd.", "AL HADAIT INDUSTRIES", "al hadait  industries pvt limited"].map(normaliseName);
    t.actual(got.join(" | "));
    expect(new Set(got)).toEqual(new Set(["al hadait industries"]));
  });
  tc({ id: "UT-TX-02", req: ["FR-13"], level: "Unit", technique: "Equivalence partitioning", title: `"&" read as "and"`, input: `"Aghar & co"`, expected: `"aghar and co"` }, (t) => {
    const got = normaliseName("Aghar & co");
    t.actual(got);
    expect(got).toBe("aghar and co");
  });
  tc({ id: "UT-TX-03", req: ["FR-01"], level: "Unit", technique: "Equivalence partitioning", title: "empty text is not given", input: `"", "   ", null, " a   b "`, expected: `null, null, null, "a b"` }, (t) => {
    const got = [clean(""), clean("   "), clean(null), clean(" a   b ")];
    t.actual(JSON.stringify(got));
    expect(got).toEqual([null, null, null, "a b"]);
  });
  tc({ id: "UT-TX-04", req: ["FR-16"], level: "Unit", technique: "Equivalence partitioning", title: "city found only as whole words", input: `"karachi" in "karachi south"; "karachi" in "karachiwala"`, expected: "true; false" }, (t) => {
    const got = [containsWords(normaliseCity("Karachi South"), "karachi"), containsWords("karachiwala", "karachi")];
    t.actual(JSON.stringify(got));
    expect(got).toEqual([true, false]);
  });
});

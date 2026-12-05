import { describe, expect } from "vitest";
import { formatLicenceNumber, parseLicenceNumber } from "@/domain/licenceNumber";
import { ZONES } from "../support/fakeData";
import { tc } from "../support/tc";

const show = (v: unknown) => JSON.stringify(v);

describe("Licence number reading (FR-12)", () => {
  const valid: [string, string, number, string | null][] = [
    ["UT-LN-01", "0001 / RWP", 1, "RWP"],
    ["UT-LN-02", "680/Rawalpindi", 680, "RWP"],
    ["UT-LN-03", "3555/RWP", 3555, "RWP"],
    ["UT-LN-04", "  3555 /  rwp ", 3555, "RWP"],
    ["UT-LN-05", "3555-pwr", 3555, "PWR"],
    ["UT-LN-06", "3555", 3555, null],
    ["UT-LN-07", "0680", 680, null],
    ["UT-LN-08", "OEPL 0680/LHR", 680, "LHR"],
    ["UT-LN-09", "21 sialkot", 21, "SKT"],
  ];
  for (const [id, input, number, zone] of valid) {
    tc({ id, req: ["FR-12"], level: "Unit", technique: "Equivalence partitioning", title: `valid form "${input.trim()}"`, input: `"${input}"`, expected: `number ${number}, zone ${zone ?? "not written"}` }, (t) => {
      const got = parseLicenceNumber(input, ZONES);
      t.actual(show(got));
      expect(got).toMatchObject({ number, zoneCode: zone, unknownZone: null });
    });
  }

  tc({ id: "UT-LN-10", req: ["FR-12"], level: "Unit", technique: "Equivalence partitioning", title: "zone name that is not known", input: `"680/Multan"`, expected: "number 680, zone not known, the text kept as unknown zone" }, (t) => {
    const got = parseLicenceNumber("680/Multan", ZONES);
    t.actual(show(got));
    expect(got).toEqual({ number: 680, zoneCode: null, unknownZone: "multan" });
  });

  const invalid: [string, string, string][] = [
    ["UT-LN-11", "", "empty text"],
    ["UT-LN-12", "RWP", "zone with no number"],
    ["UT-LN-13", "abc/123", "letters before the number"],
    ["UT-LN-14", "12a4/RWP", "letter inside the number"],
    ["UT-LN-15", "0", "number zero (below the lowest licence number 1)"],
    ["UT-LN-16", "12345678", "eight digits (above the largest accepted length of seven)"],
  ];
  for (const [id, input, why] of invalid) {
    tc({ id, req: ["FR-12"], level: "Unit", technique: id >= "UT-LN-15" ? "Boundary value analysis" : "Equivalence partitioning", title: `invalid: ${why}`, input: `"${input}"`, expected: "not read as a licence number (null)" }, (t) => {
      const got = parseLicenceNumber(input, ZONES);
      t.actual(show(got));
      expect(got).toBeNull();
    });
  }

  tc({ id: "UT-LN-17", req: ["FR-12"], level: "Unit", technique: "Boundary value analysis", title: "lowest and highest accepted numbers", input: `"1" and "999999"`, expected: "both read" }, (t) => {
    const a = parseLicenceNumber("1", ZONES);
    const b = parseLicenceNumber("999999", ZONES);
    t.actual(`${show(a)} ${show(b)}`);
    expect(a?.number).toBe(1);
    expect(b?.number).toBe(999999);
  });

  tc({ id: "UT-LN-18", req: ["FR-01"], level: "Unit", technique: "Equivalence partitioning", title: "number written the Bureau's way", input: "680, RWP and 12345, KAR", expected: `"0680 / RWP" and "12345 / KAR"` }, (t) => {
    const got = [formatLicenceNumber(680, "RWP"), formatLicenceNumber(12345, "KAR")];
    t.actual(show(got));
    expect(got).toEqual(["0680 / RWP", "12345 / KAR"]);
  });
});

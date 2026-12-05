import { describe, expect } from "vitest";
import { parseSignInName, passwordProblem } from "@/domain/signInName";
import { hashPassword, verifyPassword } from "@/lib/password";
import { tc } from "../support/tc";

describe("Sign-in name and password rule (FR-08)", () => {
  const names: [string, string, string | null, string][] = [
    ["UT-AC-01", "Worker@Example.com", "email:worker@example.com", "email address, capitals made small"],
    ["UT-AC-02", "0300 1234567", "phone:3001234567", "mobile number with a space"],
    ["UT-AC-03", "+92-300-1234567", "phone:3001234567", "mobile number with country code"],
    ["UT-AC-04", "worker@", null, "email address with nothing after @"],
    ["UT-AC-05", "worker example.com", null, "text that is neither"],
    ["UT-AC-06", "12345", null, "phone number that is too short"],
    ["UT-AC-07", "", null, "nothing entered"],
    ["UT-AC-08", "03001234567890", null, "phone number that is too long"],
  ];
  for (const [id, input, expected, why] of names) {
    tc({ id, req: ["FR-08"], level: "Unit", technique: "Equivalence partitioning", title: why, input: `"${input}"`, expected: expected ?? "refused as badly formed" }, (t) => {
      const got = parseSignInName(input);
      const text = got ? `${got.kind}:${got.value}` : null;
      t.actual(text ?? "refused as badly formed");
      expect(text).toBe(expected);
    });
  }
  const lengths: [string, number, boolean][] = [["UT-AC-09", 7, false], ["UT-AC-10", 8, true], ["UT-AC-11", 128, true], ["UT-AC-12", 129, false]];
  for (const [id, len, ok] of lengths) {
    tc({ id, req: ["FR-08"], level: "Unit", technique: "Boundary value analysis", title: `password of ${len} characters`, input: `a password ${len} characters long`, expected: ok ? "accepted" : "refused with the reason" }, (t) => {
      const got = passwordProblem("x".repeat(len));
      t.actual(got ?? "accepted");
      expect(got === null).toBe(ok);
    });
  }
  tc({ id: "UT-AC-13", req: ["FR-08"], level: "Unit", technique: "Equivalence partitioning", title: "password of spaces only", input: "eight spaces", expected: "refused with the reason" }, (t) => {
    const got = passwordProblem("        ");
    t.actual(got ?? "accepted");
    expect(got).toMatch(/spaces/);
  });
  tc({ id: "UT-AC-14", req: ["NFR-12"], level: "Unit", technique: "Requirements-based", title: "a stored password is not readable and can still be checked", input: `password "correct horse 42"`, expected: "the stored text does not contain the password; two accounts with the same password have different stored texts; the right password is accepted and a wrong one refused" }, async (t) => {
    const a = await hashPassword("correct horse 42");
    const b = await hashPassword("correct horse 42");
    const right = await verifyPassword("correct horse 42", a);
    const wrong = await verifyPassword("correct horse 43", a);
    const broken = await verifyPassword("correct horse 42", "not-a-hash");
    t.actual(`contains password: ${a.includes("correct horse")}; same stored text: ${a === b}; right accepted: ${right}; wrong accepted: ${wrong}; broken stored text accepted: ${broken}`);
    expect(a).not.toContain("correct horse");
    expect(a).not.toBe(b);
    expect([right, wrong, broken]).toEqual([true, false, false]);
  });
});

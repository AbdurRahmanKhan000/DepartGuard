import { describe, expect } from "vitest";
import { ACTORS, AccessRefused, can, requireAccess, ROLE_TABLE, ROLE_TABLE_3, FUNCTION_LABELS, FUNCTION_LABELS_3, type Increment3Function, type SystemFunction } from "@/services/access";
import { ROLE_LABELS } from "@/domain/types";
import { tc } from "../support/tc";

/** Table 4.2 of the requirements specification, typed in again here on its own, so the code is checked against the document and not against itself. */
const TABLE_4_2: Record<SystemFunction, string[]> = {
  //                  visitor worker returnee moderator analyst admin
  "offer.check":    ["yes", "yes", "yes", "yes", "yes", "yes"],
  "account.create": ["yes", "n/a", "n/a", "n/a", "n/a", "n/a"],
  "session.use":    ["n/a", "yes", "yes", "yes", "yes", "yes"],
  "import.upload":  ["no", "no", "no", "no", "no", "yes"],
  "import.read":    ["no", "no", "no", "no", "no", "yes"],
  "roles.change":   ["no", "no", "no", "no", "no", "yes"],
};

describe("Role table (FR-10, NFR-12)", () => {
  let n = 0;
  for (const fn of Object.keys(TABLE_4_2) as SystemFunction[]) {
    ACTORS.forEach((actor, i) => {
      n++;
      const cell = TABLE_4_2[fn][i];
      tc({ id: `UT-RT-${String(n).padStart(2, "0")}`, req: ["FR-10", "NFR-12"], level: "Unit", technique: "Decision table", title: `${FUNCTION_LABELS[fn]} as ${ROLE_LABELS[actor]}`, input: `function "${FUNCTION_LABELS[fn]}"; role ${ROLE_LABELS[actor]}`, expected: cell === "yes" ? "allowed" : cell === "no" ? "refused" : "does not apply (not allowed)" }, (t) => {
        const allowed = can(actor, fn);
        t.actual(`${allowed ? "allowed" : "not allowed"}; table cell "${ROLE_TABLE[fn][actor]}"`);
        expect(ROLE_TABLE[fn][actor]).toBe(cell);
        expect(allowed).toBe(cell === "yes");
        if (!allowed) expect(() => requireAccess(actor, fn)).toThrow(AccessRefused);
        else expect(() => requireAccess(actor, fn)).not.toThrow();
      });
    });
  }
  tc({ id: "UT-RT-37", req: ["FR-10"], level: "Unit", technique: "Requirements-based", title: "the system has exactly five roles and a visitor", input: "the list of roles", expected: "worker, returnee, moderator, analyst, admin, and visitor for a person not signed in" }, (t) => {
    t.actual(ACTORS.join(", "));
    expect([...ACTORS].sort()).toEqual(["admin", "analyst", "moderator", "returnee", "visitor", "worker"]);
  });
});

/** The rows the second part of Increment 3 adds (saved cases, evidence pack, complaint draft, deleting the account), typed in again here on their own. */
const TABLE_INCREMENT_3: Partial<Record<Increment3Function, string[]>> = {
  //                  visitor worker returnee moderator analyst admin
  "case.save":       ["no", "yes", "yes", "yes", "yes", "yes"],
  "case.own":        ["no", "yes", "yes", "yes", "yes", "yes"],
  "case.delete":     ["no", "yes", "yes", "yes", "yes", "yes"],
  "account.delete":  ["n/a", "yes", "yes", "yes", "yes", "yes"],
  "evidence.make":   ["yes", "yes", "yes", "yes", "yes", "yes"],
  "complaint.draft": ["yes", "yes", "yes", "yes", "yes", "yes"],
};
const REQ_3: Record<string, string[]> = { "case.save": ["FR-44"], "case.own": ["FR-45"], "case.delete": ["FR-46"], "account.delete": ["FR-79"], "evidence.make": ["FR-40"], "complaint.draft": ["FR-41", "FR-42"] };

describe("Role table, rows of Increment 3: cases, evidence, drafts, own account (NFR-12, NFR-13)", () => {
  let n = 0;
  for (const fn of Object.keys(TABLE_INCREMENT_3) as Increment3Function[]) {
    ACTORS.forEach((actor, i) => {
      n++;
      const cell = TABLE_INCREMENT_3[fn]![i];
      tc({ id: `UT-RT3-${String(n).padStart(2, "0")}`, req: [...REQ_3[fn], "NFR-12"], level: "Unit", technique: "Decision table", title: `${FUNCTION_LABELS_3[fn]} as ${ROLE_LABELS[actor]}`, input: `function "${FUNCTION_LABELS_3[fn]}"; role ${ROLE_LABELS[actor]}`, expected: cell === "yes" ? "allowed" : cell === "no" ? "refused" : "does not apply, so not allowed" }, (t) => {
        const allowed = can(actor, fn);
        t.actual(`${allowed ? "allowed" : "not allowed"}; table cell "${ROLE_TABLE_3[fn][actor]}"`);
        expect(ROLE_TABLE_3[fn][actor]).toBe(cell);
        expect(allowed).toBe(cell === "yes");
        if (!allowed) expect(() => requireAccess(actor, fn)).toThrow(AccessRefused);
        else expect(() => requireAccess(actor, fn)).not.toThrow();
      });
    });
  }
  tc({ id: "UT-RT3-37", req: ["NFR-12", "NFR-13"], level: "Unit", technique: "Inspection", title: "no row of either role table lets anyone reach another account's cases or pictures", input: "the names of every function in the two role tables", expected: "no function for reading, listing or deleting the cases, pictures, packs or drafts of other accounts" }, (t) => {
    const names = [...Object.keys(ROLE_TABLE), ...Object.keys(ROLE_TABLE_3)];
    t.actual(names.join(", "));
    expect(names.filter((k) => /(case|upload|evidence|complaint|picture)\.(any|all|others?|read|list|admin)/.test(k))).toEqual([]);
    expect(names.filter((k) => k.startsWith("case."))).toEqual(["case.save", "case.own", "case.delete"]);
  });
});

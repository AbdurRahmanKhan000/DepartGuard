import { describe, expect } from "vitest";
import { ACTORS, AccessRefused, can, requireAccess, ROLE_TABLE, FUNCTION_LABELS, type SystemFunction } from "@/services/access";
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

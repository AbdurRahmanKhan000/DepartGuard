/**
 * The role table of FR-10 (requirements specification, Table 4.2), kept as data.
 * Every function of the system asks `can()` before it runs; nothing else decides access.
 * The table grows with each increment and every cell is tested (NFR-12).
 */
import type { Role } from "@/domain/types";

export type Actor = Role | "visitor";
export const ACTORS: Actor[] = ["visitor", "worker", "returnee", "moderator", "analyst", "admin"];

export type SystemFunction =
  | "offer.check" //        Enter an offer and see the result (FR-11 to FR-18, FR-74)
  | "account.create" //     Create an account (FR-08)
  | "session.use" //        Sign in and sign out (FR-09)
  | "import.upload" //      Upload official files (FR-02 to FR-07)
  | "import.read" //        Read import records (FR-06)
  | "roles.change"; //      Give or take away the moderator, analyst and admin roles (FR-73)

type Cell = "yes" | "no" | "n/a";

export const ROLE_TABLE: Record<SystemFunction, Record<Actor, Cell>> = {
  "offer.check":    { visitor: "yes", worker: "yes", returnee: "yes", moderator: "yes", analyst: "yes", admin: "yes" },
  "account.create": { visitor: "yes", worker: "n/a", returnee: "n/a", moderator: "n/a", analyst: "n/a", admin: "n/a" },
  "session.use":    { visitor: "n/a", worker: "yes", returnee: "yes", moderator: "yes", analyst: "yes", admin: "yes" },
  "import.upload":  { visitor: "no",  worker: "no",  returnee: "no",  moderator: "no",  analyst: "no",  admin: "yes" },
  "import.read":    { visitor: "no",  worker: "no",  returnee: "no",  moderator: "no",  analyst: "no",  admin: "yes" },
  "roles.change":   { visitor: "no",  worker: "no",  returnee: "no",  moderator: "no",  analyst: "no",  admin: "yes" },
};

export const FUNCTION_LABELS: Record<SystemFunction, string> = {
  "offer.check": "Enter an offer and see the result",
  "account.create": "Create an account",
  "session.use": "Sign in and sign out",
  "import.upload": "Upload official files",
  "import.read": "Read import records",
  "roles.change": "Give or take away roles",
};

/**
 * Increment 3 (first part): the functions it adds, kept in their own table so that the table of the
 * earlier increments stays as it was tested. The second part of Increment 3 adds its rows here.
 */
export type Increment3Function =
  | "offer.upload" //       Upload a picture of an offer and have it read (FR-34, FR-35)
  | "reader.log.read" //    See whether the reading service works, and its recent failures (FR-35)
  // Increment 3, second part
  | "evidence.make" //      Get the evidence pack of a check just made (FR-40)
  | "complaint.draft" //    Get the complaint draft of a check just made (FR-41, FR-42, FR-43)
  | "case.save" //          Save a checked offer as a case (FR-44)
  | "case.own" //           List and open one's own saved cases, with their evidence pack and draft (FR-45)
  | "case.delete" //        Delete one's own saved case with its pictures (FR-46)
  | "account.delete"; //    Delete one's own account with its cases and pictures (FR-79)

export const ROLE_TABLE_3: Record<Increment3Function, Record<Actor, Cell>> = {
  "offer.upload":    { visitor: "yes", worker: "yes", returnee: "yes", moderator: "yes", analyst: "yes", admin: "yes" },
  "reader.log.read": { visitor: "no",  worker: "no",  returnee: "no",  moderator: "no",  analyst: "no",  admin: "yes" },
  "evidence.make":   { visitor: "yes", worker: "yes", returnee: "yes", moderator: "yes", analyst: "yes", admin: "yes" },
  "complaint.draft": { visitor: "yes", worker: "yes", returnee: "yes", moderator: "yes", analyst: "yes", admin: "yes" },
  // A saved case belongs to one account. These rows say who may have cases of their own; no row lets anyone reach another account's case.
  "case.save":       { visitor: "no",  worker: "yes", returnee: "yes", moderator: "yes", analyst: "yes", admin: "yes" },
  "case.own":        { visitor: "no",  worker: "yes", returnee: "yes", moderator: "yes", analyst: "yes", admin: "yes" },
  "case.delete":     { visitor: "no",  worker: "yes", returnee: "yes", moderator: "yes", analyst: "yes", admin: "yes" },
  "account.delete":  { visitor: "n/a", worker: "yes", returnee: "yes", moderator: "yes", analyst: "yes", admin: "yes" },
};

export const FUNCTION_LABELS_3: Record<Increment3Function, string> = {
  "offer.upload": "Upload a picture of an offer",
  "reader.log.read": "See the state of picture reading",
  "evidence.make": "Get the evidence pack of a check",
  "complaint.draft": "Get the complaint draft of a check",
  "case.save": "Save a checked offer as a case",
  "case.own": "See your own saved cases",
  "case.delete": "Delete your own saved case",
  "account.delete": "Delete your own account",
};

export type AnyFunction = SystemFunction | Increment3Function;

export function can(actor: Actor, fn: AnyFunction): boolean {
  const row = (ROLE_TABLE as Record<string, Record<Actor, Cell>>)[fn] ?? (ROLE_TABLE_3 as Record<string, Record<Actor, Cell>>)[fn];
  return row?.[actor] === "yes";
}

/** Thrown when a function is asked for by someone who may not use it. Nothing is changed. */
export class AccessRefused extends Error {
  constructor(public readonly fn: AnyFunction) {
    super("You are not allowed to do this. Nothing was changed.");
    this.name = "AccessRefused";
  }
}

export function requireAccess(actor: Actor, fn: AnyFunction): void {
  if (!can(actor, fn)) throw new AccessRefused(fn);
}

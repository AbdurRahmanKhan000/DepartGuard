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

export function can(actor: Actor, fn: SystemFunction): boolean {
  return ROLE_TABLE[fn][actor] === "yes";
}

/** Thrown when a function is asked for by someone who may not use it. Nothing is changed. */
export class AccessRefused extends Error {
  constructor(public readonly fn: SystemFunction) {
    super("You are not allowed to do this. Nothing was changed.");
    this.name = "AccessRefused";
  }
}

export function requireAccess(actor: Actor, fn: SystemFunction): void {
  if (!can(actor, fn)) throw new AccessRefused(fn);
}

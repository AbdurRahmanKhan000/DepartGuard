import { beforeAll, describe, expect } from "vitest";
import type { Db } from "@/data/db";
import { AccessRefused } from "@/services/access";
import {
  accountForToken, changeRole, createAccount, createFirstAdmin, findAccountForAdmin, listDistricts, RoleChangeRefused, signIn, signOut, SIGN_IN_FAILED, type Account,
} from "@/services/accountService";
import { freshDb, makeAccount } from "../support/testDb";
import { tc } from "../support/tc";

let db: Db;
let districtId: number;
const refusal = async (fn: () => Promise<unknown>) => {
  try { await fn(); return "allowed"; } catch (e) { return e instanceof AccessRefused ? "refused (role)" : e instanceof RoleChangeRefused ? `refused: ${e.message}` : `error: ${e}`; }
};

describe("Accounts (FR-08, FR-09, FR-73)", () => {
  beforeAll(async () => {
    db = await freshDb();
    districtId = (await listDistricts(db)).find((d) => d.name === "Peshawar")!.id;
  });

  tc({ id: "CT-AC-01", req: ["FR-08", "FR-73"], level: "Component", technique: "Equivalence partitioning", title: "account with a new email address", input: "worker.one@example.test, a 12-character password, district Peshawar", expected: "created; role worker/family; district Peshawar" }, async (t) => {
    const r = await createAccount(db, { signInName: "Worker.One@example.test", password: "long-pass-12", districtId });
    t.actual(JSON.stringify(r));
    expect(r).toMatchObject({ ok: true, account: { signInName: "worker.one@example.test", role: "worker", districtName: "Peshawar" } });
  });
  tc({ id: "CT-AC-02", req: ["FR-08"], level: "Component", technique: "Equivalence partitioning", title: "the same email address again (written with capitals)", input: "WORKER.ONE@EXAMPLE.TEST", expected: "refused: an account with this email address already exists" }, async (t) => {
    const r = await createAccount(db, { signInName: "WORKER.ONE@EXAMPLE.TEST", password: "long-pass-12", districtId });
    t.actual(JSON.stringify(r));
    expect(r).toEqual({ ok: false, errors: { signInName: "An account with this email address already exists." } });
  });
  tc({ id: "CT-AC-03", req: ["FR-08"], level: "Component", technique: "Equivalence partitioning", title: "account with a new phone number", input: "0399 1234567", expected: "created; role worker/family" }, async (t) => {
    const r = await createAccount(db, { signInName: "0399 1234567", password: "long-pass-12", districtId });
    t.actual(JSON.stringify(r));
    expect(r).toMatchObject({ ok: true, account: { role: "worker" } });
  });
  tc({ id: "CT-AC-04", req: ["FR-08"], level: "Component", technique: "Equivalence partitioning", title: "the same phone number again, written another way", input: "+92-399-1234567", expected: "refused: an account with this phone number already exists" }, async (t) => {
    const r = await createAccount(db, { signInName: "+92-399-1234567", password: "long-pass-12", districtId });
    t.actual(JSON.stringify(r));
    expect(r).toEqual({ ok: false, errors: { signInName: "An account with this phone number already exists." } });
  });
  tc({ id: "CT-AC-05", req: ["FR-08"], level: "Component", technique: "Equivalence partitioning", title: "no district chosen", input: "a new email address, a good password, no district", expected: "refused: choose your district" }, async (t) => {
    const r = await createAccount(db, { signInName: "nodistrict@example.test", password: "long-pass-12", districtId: null });
    t.actual(JSON.stringify(r));
    expect(r).toEqual({ ok: false, errors: { district: "Choose your district from the list." } });
  });
  tc({ id: "CT-AC-06", req: ["FR-08"], level: "Component", technique: "Equivalence partitioning", title: "a district that is not in the list", input: "district number 999999", expected: "refused: choose your district" }, async (t) => {
    const r = await createAccount(db, { signInName: "baddistrict@example.test", password: "long-pass-12", districtId: 999999 });
    t.actual(JSON.stringify(r));
    expect(r).toMatchObject({ ok: false, errors: { district: expect.any(String) } });
  });
  tc({ id: "CT-AC-07", req: ["FR-08"], level: "Component", technique: "Equivalence partitioning", title: "badly formed sign-in name and a short password together", input: `"not an email", password "short"`, expected: "refused with a reason for each of the two fields; no account made" }, async (t) => {
    const before = (await db.query("select id from account")).length;
    const r = await createAccount(db, { signInName: "not an email", password: "short", districtId });
    t.actual(JSON.stringify(r));
    expect(r).toMatchObject({ ok: false, errors: { signInName: expect.stringMatching(/not a well-formed/), password: expect.stringMatching(/8/) } });
    expect((await db.query("select id from account")).length).toBe(before);
  });
  tc({ id: "CT-AC-08", req: ["NFR-12"], level: "Component", technique: "Inspection", title: "no stored account holds a readable password", input: "every row of the account table after the tests above (passwords used: long-pass-12)", expected: "no row contains the password text; every stored value starts with the name of the hashing method" }, async (t) => {
    const rows = await db.query<{ password_hash: string }>("select password_hash from account");
    const readable = rows.filter((r) => r.password_hash.includes("long-pass-12")).length;
    t.actual(`${rows.length} accounts; ${readable} with readable password; all start with "scrypt$": ${rows.every((r) => r.password_hash.startsWith("scrypt$"))}`);
    expect(rows.length).toBeGreaterThan(0);
    expect(readable).toBe(0);
    expect(rows.every((r) => r.password_hash.startsWith("scrypt$"))).toBe(true);
  });
  tc({ id: "CT-AC-09", req: ["FR-08"], level: "Component", technique: "Requirements-based", title: "the district list covers the whole country", input: "the district list", expected: "districts from all four provinces, Islamabad, Azad Jammu and Kashmir and Gilgit-Baltistan; more than 150 in all" }, async (t) => {
    const list = await listDistricts(db);
    const provinces = [...new Set(list.map((d) => d.province))].sort();
    t.actual(`${list.length} districts; ${provinces.join(", ")}`);
    expect(list.length).toBeGreaterThan(150);
    expect(provinces).toEqual(expect.arrayContaining(["Balochistan", "Khyber Pakhtunkhwa", "Punjab", "Sindh"]));
    expect(provinces.length).toBe(7);
  });

  describe("Sign in and sign out: session states (FR-09)", () => {
    let token = "";
    tc({ id: "CT-SS-01", req: ["FR-09"], level: "Component", technique: "State transition", title: "signed out -> signed in (right details)", input: "worker.one@example.test with its password", expected: "signed in; the session token leads to that account" }, async (t) => {
      const r = await signIn(db, "worker.one@example.test", "long-pass-12");
      if (!r.ok) throw new Error(r.message);
      token = r.token;
      const who = await accountForToken(db, token);
      t.actual(`signed in as ${who?.signInName}`);
      expect(who?.signInName).toBe("worker.one@example.test");
    });
    tc({ id: "CT-SS-02", req: ["FR-09", "NFR-12"], level: "Component", technique: "Inspection", title: "the session token is not stored in readable form", input: "the session table", expected: "the token itself is not in the table" }, async (t) => {
      const rows = await db.query<{ token_hash: string }>("select token_hash from session");
      t.actual(`${rows.length} session row(s); token found in table: ${rows.some((r) => r.token_hash === token)}`);
      expect(rows.some((r) => r.token_hash === token)).toBe(false);
    });
    tc({ id: "CT-SS-03", req: ["FR-09"], level: "Component", technique: "State transition", title: "signed in -> signed out", input: "sign out, then use the old token", expected: "the token no longer leads to any account" }, async (t) => {
      await signOut(db, token);
      const who = await accountForToken(db, token);
      t.actual(who ? `still ${who.signInName}` : "no account");
      expect(who).toBeNull();
    });
    tc({ id: "CT-SS-04", req: ["FR-09"], level: "Component", technique: "State transition", title: "signed in -> session ended by time", input: "a session checked 7 days less one minute, and 7 days and one minute, after sign-in", expected: "account found before the 7 days are over; no account after" }, async (t) => {
      const start = new Date("2026-12-05T10:00:00Z");
      const r = await signIn(db, "worker.one@example.test", "long-pass-12", start);
      if (!r.ok) throw new Error(r.message);
      const before = await accountForToken(db, r.token, new Date(start.getTime() + 7 * 86_400_000 - 60_000));
      const after = await accountForToken(db, r.token, new Date(start.getTime() + 7 * 86_400_000 + 60_000));
      t.actual(`before: ${before ? "account" : "no account"}; after: ${after ? "account" : "no account"}`);
      expect(before).not.toBeNull();
      expect(after).toBeNull();
    });
    const wrong: [string, string, string, string][] = [
      ["CT-SS-05", "worker.one@example.test", "wrong-pass-12", "right name, wrong password"],
      ["CT-SS-06", "nobody@example.test", "long-pass-12", "name with no account"],
      ["CT-SS-07", "", "", "both empty"],
      ["CT-SS-08", "not a name", "long-pass-12", "badly formed name"],
    ];
    for (const [id, name, password, why] of wrong) {
      tc({ id, req: ["FR-09"], level: "Component", technique: "Equivalence partitioning", title: `signed out stays signed out: ${why}`, input: `"${name}" / "${password}"`, expected: `refused with the one general message "${SIGN_IN_FAILED}"; no session made` }, async (t) => {
        const before = (await db.query("select 1 from session")).length;
        const r = await signIn(db, name, password);
        t.actual(r.ok ? "signed in" : r.message);
        expect(r).toEqual({ ok: false, message: SIGN_IN_FAILED });
        expect((await db.query("select 1 from session")).length).toBe(before);
      });
    }
    tc({ id: "CT-SS-09", req: ["FR-09"], level: "Component", technique: "Equivalence partitioning", title: "sign in with the phone number written another way", input: `"+92 399 1234567" for the account made with "0399 1234567"`, expected: "signed in" }, async (t) => {
      const r = await signIn(db, "+92 399 1234567", "long-pass-12");
      t.actual(r.ok ? "signed in" : r.message);
      expect(r.ok).toBe(true);
    });
    tc({ id: "CT-SS-10", req: ["FR-09"], level: "Component", technique: "State transition", title: "a suspended account cannot sign in and its open session stops working", input: "an account signed in, then marked suspended in the database", expected: "the open session leads to no account; a new sign-in gets the general message" }, async (t) => {
      const a = await makeAccount(db, "worker", "suspended@example.test");
      const s = await signIn(db, a.signInName, "test-password-1");
      if (!s.ok) throw new Error(s.message);
      await db.query("update account set status = 'suspended' where id = $1", [a.id]);
      const who = await accountForToken(db, s.token);
      const again = await signIn(db, a.signInName, "test-password-1");
      t.actual(`open session: ${who ? "account" : "no account"}; new sign-in: ${again.ok ? "signed in" : again.message}`);
      expect(who).toBeNull();
      expect(again).toEqual({ ok: false, message: SIGN_IN_FAILED });
    });
  });

  describe("Roles: states of an account's role (FR-73)", () => {
    let admin: Account;
    let target: Account;
    beforeAll(async () => {
      const first = await createFirstAdmin(db, { signInName: "admin@example.test", password: "admin-pass-12", districtId });
      if (!first.ok) throw new Error(JSON.stringify(first.errors));
      admin = first.account;
      target = await makeAccount(db, "worker", "target@example.test");
    });
    tc({ id: "CT-RL-01", req: ["FR-73"], level: "Component", technique: "State transition", title: "installation: the first admin is made once only", input: "the first-admin step run a second time", expected: "first run made an admin account; the second run is refused" }, async (t) => {
      const again = await createFirstAdmin(db, { signInName: "admin2@example.test", password: "admin-pass-12", districtId });
      t.actual(`first: role ${admin.role}; second: ${JSON.stringify(again)}`);
      expect(admin.role).toBe("admin");
      expect(again.ok).toBe(false);
    });
    for (const [id, role] of [["CT-RL-02", "moderator"], ["CT-RL-03", "analyst"], ["CT-RL-04", "admin"]] as const) {
      tc({ id, req: ["FR-73"], level: "Component", technique: "State transition", title: `worker/family -> ${role} -> worker/family`, input: `admin gives the ${role} role to target@example.test, then takes it away`, expected: `${role}, then worker` }, async (t) => {
        const given = await changeRole(db, "admin", target.signInName, role);
        const taken = await changeRole(db, "admin", target.signInName, null);
        t.actual(`${given.role}, then ${taken.role}`);
        expect([given.role, taken.role]).toEqual([role, "worker"]);
      });
    }
    tc({ id: "CT-RL-05", req: ["FR-73"], level: "Component", technique: "State transition", title: "moderator -> analyst directly", input: "admin gives moderator, then analyst", expected: "analyst (an account holds one role)" }, async (t) => {
      await changeRole(db, "admin", target.signInName, "moderator");
      const r = await changeRole(db, "admin", target.signInName, "analyst");
      await changeRole(db, "admin", target.signInName, null);
      t.actual(r.role);
      expect(r.role).toBe("analyst");
    });
    for (const [id, actor] of [["CT-RL-06", "visitor"], ["CT-RL-07", "worker"], ["CT-RL-08", "returnee"], ["CT-RL-09", "moderator"], ["CT-RL-10", "analyst"]] as const) {
      tc({ id, req: ["FR-73", "FR-10", "NFR-12"], level: "Component", technique: "Decision table", title: `giving a role refused for ${actor}`, input: `${actor} tries to give the moderator role, and to look an account up`, expected: "both refused; the target's role unchanged" }, async (t) => {
        const give = await refusal(() => changeRole(db, actor, target.signInName, "moderator"));
        const look = await refusal(() => findAccountForAdmin(db, actor, target.signInName));
        const now = await findAccountForAdmin(db, "admin", target.signInName);
        t.actual(`give: ${give}; look up: ${look}; role now ${now?.role}`);
        expect([give, look]).toEqual(["refused (role)", "refused (role)"]);
        expect(now?.role).toBe("worker");
      });
    }
    tc({ id: "CT-RL-11", req: ["FR-73"], level: "Component", technique: "Boundary value analysis", title: "the only admin cannot lose the admin role", input: "one admin account in the system; the admin role is taken away from it", expected: "refused with the reason; the account is still admin" }, async (t) => {
      const got = await refusal(() => changeRole(db, "admin", admin.signInName, null));
      const now = await findAccountForAdmin(db, "admin", admin.signInName);
      t.actual(`${got}; role now ${now?.role}`);
      expect(got).toMatch(/last admin account/);
      expect(now?.role).toBe("admin");
    });
    tc({ id: "CT-RL-12", req: ["FR-73"], level: "Component", technique: "Boundary value analysis", title: "with two admins, one can lose the role; then the last one cannot", input: "a second admin is made; the role is taken from the first, then from the second", expected: "first becomes worker; second refused" }, async (t) => {
      await changeRole(db, "admin", target.signInName, "admin");
      const first = await changeRole(db, "admin", admin.signInName, null);
      const second = await refusal(() => changeRole(db, "admin", target.signInName, null));
      // put things back
      await changeRole(db, "admin", admin.signInName, "admin");
      await changeRole(db, "admin", target.signInName, null);
      t.actual(`first: ${first.role}; second: ${second}`);
      expect(first.role).toBe("worker");
      expect(second).toMatch(/last admin account/);
    });
    tc({ id: "CT-RL-13", req: ["FR-73"], level: "Component", technique: "Equivalence partitioning", title: "the returnee and worker roles cannot be given by an admin", input: `admin tries to give "returnee", "worker" and "owner"`, expected: "all three refused; role unchanged" }, async (t) => {
      const got: string[] = [];
      for (const role of ["returnee", "worker", "owner"]) got.push(await refusal(() => changeRole(db, "admin", target.signInName, role as never)));
      const now = await findAccountForAdmin(db, "admin", target.signInName);
      t.actual(`${got.join(" | ")}; role now ${now?.role}`);
      expect(got.every((g) => g.startsWith("refused: Only the moderator, analyst and admin roles"))).toBe(true);
      expect(now?.role).toBe("worker");
    });
    tc({ id: "CT-RL-14", req: ["FR-73"], level: "Component", technique: "Equivalence partitioning", title: "role change for a sign-in name with no account; taking a role from a plain worker", input: "nobody@example.test; target@example.test (a worker)", expected: "the first refused with its reason; the second changes nothing and the account stays worker/family" }, async (t) => {
      const a = await refusal(() => changeRole(db, "admin", "nobody@example.test", "moderator"));
      const b = await changeRole(db, "admin", target.signInName, null);
      t.actual(`${a} | role stays ${b.role}`);
      expect(a).toMatch(/No account was found/);
      expect(b.role).toBe("worker");
    });
    tc({ id: "CT-RL-15", req: ["FR-73", "NFR-12"], level: "Component", technique: "Inspection", title: "an admin sees only the sign-in name, role and status of an account", input: "admin looks up target@example.test", expected: "exactly three items: signInName, role, status" }, async (t) => {
      const r = await findAccountForAdmin(db, "admin", target.signInName);
      t.actual(JSON.stringify(r));
      expect(Object.keys(r!).sort()).toEqual(["role", "signInName", "status"]);
    });
  });
});

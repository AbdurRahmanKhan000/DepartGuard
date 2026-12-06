/**
 * Defect D-12 (found by the owner on the live site): he chose "Direct from the employer" but had typed
 * an agent name and a permission number. FR-76 leaves the agent and permission checks out of a direct
 * offer, so the typed details were ignored without a word and the result read "No red flags found".
 * The result must now say plainly, next to the verdict, that those details were not checked.
 */
import { describe, expect } from "vitest";
import { runCheck } from "@/engine";
import { DIRECT_NOTICE_CODE, typedAgentDetails } from "@/engine/filters/directOffer";
import type { Offer } from "@/domain/types";
import { BOTH_SOURCES, fakeData, job, licence, offer, SHIPPED_FEES, TODAY } from "../support/fakeData";
import { tc } from "../support/tc";

const expired = licence({ id: 1, licenceNumber: 500, zoneCode: "LHR", title: "Orvista Expired Trade Links", proprietor: null, headOfficeCity: "Lahore", phones: [], status: "Expired", expiryDate: "2024-06-30" });
const JOBS = [job({ permissionNumber: "5550001", oepLicenceNumber: 41, oepZoneName: "Peshawar", oepZoneCode: "PWR" })];
const data = () => fakeData([expired], BOTH_SOURCES, { jobs: JOBS });
const DIRECT_TOTAL = SHIPPED_FEES.filter((f) => f.kind === "direct").reduce((n, f) => n + f.amount, 0);
const MONEY: Partial<Offer> = { destinationCountry: "Qatar", jobTitle: "Cook", amountAsked: DIRECT_TOTAL, paymentRoute: "company_account", district: "Peshawar" };
const check = (o: Partial<Offer>) => runCheck(offer({ ...MONEY, ...o }), data(), TODAY);
const codes = (r: { findings: { code: string }[] }) => r.findings.map((f) => f.code);
const AGENT_CODE = /^(number|closest|name|copycat|status|compare|agent|permission)\./;

// The three details that belong to an agent. Each is typed (T) or left empty (-).
const NAME = "Orvista Expired Trade Links"; // the name of a licence that is Expired on the list
const NUMBER = "500/LHR"; //                    its licence number
const PERMISSION = "5559999"; //                 a permission number that is not on the list
const WORDS = ["agent name", "licence number", "permission number"] as const;
const combos: [boolean, boolean, boolean][] = [];
for (const n of [false, true]) for (const l of [false, true]) for (const p of [false, true]) combos.push([n, l, p]);
const fields = ([n, l, p]: [boolean, boolean, boolean]): Partial<Offer> => ({ agentName: n ? NAME : null, licenceNumber: l ? NUMBER : null, permissionNumber: p ? PERMISSION : null });
const typedWords = (c: [boolean, boolean, boolean]) => WORDS.filter((_, i) => c[i]);
const mark = (c: [boolean, boolean, boolean]) => `name ${c[0] ? "typed" : "empty"}, licence number ${c[1] ? "typed" : "empty"}, permission number ${c[2] ? "typed" : "empty"}`;

describe("Direct offer with agent details typed (FR-76, defect D-12)", () => {
  // Decision table: kind of offer x which of the three details were typed (2 x 8 = 16 rules).
  let id = 5;
  for (const c of combos) {
    const any = c.some(Boolean);
    const words = typedWords(c);
    tc({ id: `UT-DR-${String(id++).padStart(2, "0")}`, req: ["FR-76", "FR-31"], level: "Unit", technique: "Decision table", title: `direct offer, ${mark(c)}`, input: `kind: direct from the employer; ${mark(c)}; Rs ${DIRECT_TOTAL.toLocaleString("en")} to the company's bank account`,
      expected: any ? `a notice that names ${words.join(", ")} and says they were not checked; it is also a finding, second in the list; no agent or permission finding; the verdict level is the one the money checks give ("No red flags found")` : `no notice; the statement that the agent and permission checks were not applied; "No red flags found"` }, async (t) => {
      const r = await check({ offerType: "direct", ...fields(c) });
      t.actual(`notice: ${r.notice ? `"${r.notice.title}"` : "none"}; findings: ${codes(r).slice(0, 2).join(", ")}; agent or permission findings: ${codes(r).filter((x) => AGENT_CODE.test(x)).length}; ${r.verdict?.label}`);
      expect(codes(r)[0]).toBe("direct.agent_checks_not_applied");
      expect(codes(r).filter((x) => AGENT_CODE.test(x))).toEqual([]); // FR-76 stays
      expect(r.matched).toBeNull();
      expect(r.verdict?.level).toBe("no_red_flags");
      expect(r.flags).toEqual([]);
      if (!any) {
        expect(r.notice).toBeNull();
        expect(codes(r)).not.toContain(DIRECT_NOTICE_CODE);
        return;
      }
      expect(r.notice).not.toBeNull();
      expect(r.notice!.code).toBe(DIRECT_NOTICE_CODE);
      expect(codes(r)[1]).toBe(DIRECT_NOTICE_CODE);
      expect(r.findings[1]).toMatchObject({ kind: "information", requirement: "FR-76", title: r.notice!.title, detail: r.notice!.detail });
      for (const w of WORDS) {
        if (words.includes(w)) expect(r.notice!.title + " " + r.notice!.detail).toContain(w);
        else expect(r.notice!.title + " " + r.notice!.detail).not.toContain(w);
      }
      expect(r.notice!.detail).toContain("not checked");
      expect(r.notice!.detail).toContain("direct from the employer");
      expect(r.notice!.detail).toContain(`"Through an agent"`);
    });
  }
  for (const c of combos) {
    tc({ id: `UT-DR-${String(id++).padStart(2, "0")}`, req: ["FR-76"], level: "Unit", technique: "Decision table", title: `offer through an agent, ${mark(c)}`, input: `kind: through an agent; ${mark(c)}`, expected: "never a notice: the details typed are checked, so there is nothing to warn about" }, async (t) => {
      const r = await check({ offerType: "agent", ...fields(c) });
      t.actual(`notice: ${r.notice ? r.notice.title : "none"}; agent or permission findings: ${codes(r).filter((x) => AGENT_CODE.test(x)).length}; ${r.verdict?.label}`);
      expect(r.notice).toBeNull();
      expect(codes(r)).not.toContain(DIRECT_NOTICE_CODE);
      expect(codes(r)).not.toContain("direct.agent_checks_not_applied");
      expect(codes(r).filter((x) => AGENT_CODE.test(x)).length).toBeGreaterThan(0);
    });
  }

  tc({ id: "UT-DR-21", req: ["FR-76", "FR-31"], level: "Unit", technique: "Requirements-based", title: "the notice for the owner's own case reads in plain words", input: "direct offer with an agent name and a permission number typed (what the owner did on the live site)", expected: `title "Not checked: the agent name and permission number you typed"; the text says the offer was marked as direct, that those details were not checked against the Bureau's lists, and to check again as "Through an agent" if any person or office in Pakistan is arranging the job or asking for money` }, async (t) => {
    const r = await check({ offerType: "direct", agentName: NAME, permissionNumber: PERMISSION });
    t.actual(`${r.notice?.title} | ${r.notice?.detail}`);
    expect(r.notice?.title).toBe("Not checked: the agent name and permission number you typed");
    expect(r.notice?.detail).toBe(
      `You typed an agent name and a permission number, but you marked this offer as direct from the employer, so those details were not checked against the Bureau's lists. If any person or office in Pakistan is arranging this job for you or asking you for money, check the offer again and choose "Through an agent".`,
    );
    expect(`${r.notice?.title} ${r.notice?.detail}`).not.toMatch(/\b(safe|safely|guarantee\w*|fraud\w*|scam\w*|criminal\w*|cheat\w*|fake\w*)\b|undefined|null|[_{}]/i);
  });
  tc({ id: "UT-DR-22", req: ["FR-76"], level: "Unit", technique: "Equivalence partitioning", title: "one detail typed: the notice speaks of one detail", input: "direct offer with only a licence number typed; then with all three typed", expected: `"Not checked: the licence number you typed ... so that detail was not checked"; then "the agent name, licence number and permission number ... those details were"` }, async (t) => {
    const one = await check({ offerType: "direct", licenceNumber: NUMBER });
    const three = await check({ offerType: "direct", agentName: NAME, licenceNumber: NUMBER, permissionNumber: PERMISSION });
    t.actual(`${one.notice?.title} | ${one.notice?.detail} || ${three.notice?.title}`);
    expect(one.notice?.title).toBe("Not checked: the licence number you typed");
    expect(one.notice?.detail).toContain("You typed a licence number, but");
    expect(one.notice?.detail).toContain("so that detail was not checked");
    expect(three.notice?.title).toBe("Not checked: the agent name, licence number and permission number you typed");
    expect(three.notice?.detail).toContain("You typed an agent name, a licence number and a permission number, but");
  });
  tc({ id: "UT-DR-23", req: ["FR-76", "FR-29"], level: "Unit", technique: "Decision table", title: "the notice changes neither the verdict level nor the points, whatever the level is", input: "three direct offers (Rs 9,200 to the company; Rs 9,201; Rs 600,000 in cash without a receipt), each once with no agent detail and once with all three typed", expected: "the same level, points and reasons with and without the typed details: No red flags found (0), Caution (30), Danger (55); the notice is there in all three results with typed details and in none without" }, async (t) => {
    const money: Partial<Offer>[] = [{}, { amountAsked: DIRECT_TOTAL + 1 }, { amountAsked: 600000, paymentRoute: "cash_no_receipt" }];
    const rows: string[] = [];
    for (const m of money) {
      const plain = await check({ offerType: "direct", ...m });
      const typed = await check({ offerType: "direct", ...m, agentName: NAME, licenceNumber: NUMBER, permissionNumber: PERMISSION });
      rows.push(`${plain.verdict?.label} (${plain.verdict?.points}) -> with details ${typed.verdict?.label} (${typed.verdict?.points}), notice ${typed.notice ? "yes" : "no"}`);
      expect([typed.verdict?.level, typed.verdict?.points, typed.verdict?.decidedBy, typed.verdict?.summary]).toEqual([plain.verdict?.level, plain.verdict?.points, plain.verdict?.decidedBy, plain.verdict?.summary]);
      expect(typed.flags.map((f) => f.code)).toEqual(plain.flags.map((f) => f.code));
      expect(typed.notMade.map((n) => n.code)).toEqual(plain.notMade.map((n) => n.code));
      expect(plain.notice).toBeNull();
      expect(typed.notice).not.toBeNull();
    }
    t.actual(rows.join(" || "));
    expect(rows.map((x) => x.split(" (")[0])).toEqual(["No red flags found", "Caution", "Danger"]);
  });
  tc({ id: "UT-DR-24", req: ["FR-76"], level: "Unit", technique: "Boundary value analysis", title: "a field holding only spaces does not count as typed", input: `agent name "   ", licence number "", permission number " " and the offer marked direct; then permission number " 7 "`, expected: "nothing typed: no notice; then: permission number" }, (t) => {
    const none = typedAgentDetails(offer({ offerType: "direct", agentName: "   ", licenceNumber: "", permissionNumber: " " }));
    const one = typedAgentDetails(offer({ offerType: "direct", permissionNumber: " 7 " }));
    t.actual(`${JSON.stringify(none)}; ${JSON.stringify(one)}`);
    expect(none).toEqual([]);
    expect(one).toEqual(["permission number"]);
  });
});

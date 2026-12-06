/**
 * Fix round after the live test, problem 5e: the worker was told "11 boxes were filled in" while the admin's
 * record said "12 of 12 boxes filled" for the same read. The two now count two different things and say so:
 * the record counts the values the service returned (of the 12 a picture can give; the district is not one),
 * the worker's message counts the boxes that were really filled in the form.
 */
import { describe, expect } from "vitest";
import { READ_FIELDS } from "@/reader/answer";
import { applyRead, readMessage } from "@/reader/apply";
import { readPicture } from "@/reader/read";
import type { PictureReader } from "@/reader/types";
import { OFFER_FORM_FIELDS } from "@/services/offerForm";
import { makePng } from "../support/images";
import { tc } from "../support/tc";

const FULL = { agentName: "Zarkoh Manpower Bureau", licenceNumber: "9912 / PWR", phone: "0300 5550142", officeCity: "Peshawar", destinationCountry: "Qatar", jobTitle: "Electrician", promisedSalary: "1800", amountAsked: "350000", paymentRoute: "cash_no_receipt", permissionNumber: "4999001", offerType: "agent", offerText: "Agreement for work in Qatar." };
const answers = (o: unknown): PictureReader => ({ provider: "test", model: "test-model", read: async () => JSON.stringify(o) });
const picture = { bytes: makePng(20, 20), type: "image/png" as const, kind: "advertisement" as const };
const read = (o: unknown) => readPicture(answers(o), picture, { timeLimitMs: 2000 });

describe("Reader record and worker's message agree (FR-35, FR-36)", () => {
  tc({ id: "UT-FL5e-01", req: ["FR-35"], level: "Unit", technique: "Inspection", title: "a picture can give 12 values; the person's own district is not one of them", input: "the list of boxes of the offer form and the list of values a picture may fill", expected: "form: 13 boxes; picture: 12, every one a box of the form, and no district" }, (t) => {
    t.actual(`form: ${OFFER_FORM_FIELDS.length}; picture: ${READ_FIELDS.length}; district among them: ${(READ_FIELDS as readonly string[]).includes("district")}; all are boxes of the form: ${READ_FIELDS.every((f) => (OFFER_FORM_FIELDS as readonly string[]).includes(f))}`);
    expect(OFFER_FORM_FIELDS.length).toBe(13);
    expect(READ_FIELDS.length).toBe(12);
    expect((READ_FIELDS as readonly string[]).includes("district")).toBe(false);
    expect(READ_FIELDS.every((f) => (OFFER_FORM_FIELDS as readonly string[]).includes(f))).toBe(true);
  });

  tc({ id: "UT-FL5e-02", req: ["FR-35"], level: "Unit", technique: "Equivalence partitioning", title: "the record says how many values the service returned, in words that cannot be read as boxes filled in the form", input: "answers of the service with 12 values; with 10 values and 2 empty; with 12 values plus a district and a verdict; with 1 value", expected: "\"The service returned 12 of 12 values…\", \"10 of 12\", \"12 of 12\" with district and verdict named as thrown away, \"1 of 12\"; no record says \"boxes filled\"" }, async (t) => {
    const a = await read(FULL);
    const b = await read({ ...FULL, permissionNumber: "", phone: "" });
    const c = await read({ ...FULL, district: "Peshawar", verdict: "Danger" });
    const d = await read({ agentName: "Zarkoh Manpower Bureau" });
    const all = [a, b, c, d];
    t.actual(all.map((r) => `${r.outcome}: ${r.logMessage}`).join(" | "));
    expect(all.map((r) => r.outcome)).toEqual(["filled", "filled", "filled", "filled"]);
    expect(a.logMessage).toBe("The service returned 12 of 12 values. This counts what the service read, not the boxes filled in the form: a box the person had filled in already is not overwritten.");
    expect(b.logMessage).toMatch(/^The service returned 10 of 12 values\./);
    expect(c.logMessage).toMatch(/^The service returned 12 of 12 values\./);
    expect(c.logMessage).toMatch(/Thrown away because not in the fixed form: district, verdict\./);
    expect(d.logMessage).toMatch(/^The service returned 1 of 12 values\./);
    expect(all.some((r) => /boxes filled\b/.test(r.logMessage.replace("boxes filled in the form", "")))).toBe(false);
    expect(Object.keys(c.fields)).not.toContain("district");
  });

  tc({ id: "UT-FL5e-03", req: ["FR-35", "FR-36"], level: "Unit", technique: "Decision table", title: "fresh form: every returned value is put in, except the kind of offer when it is the choice already shown", input: "an empty form (kind of offer shown as \"through an agent\", not touched; district Peshawar from the account); the service returns 12 values with kind of offer \"agent\"; the same with kind of offer \"direct\"", expected: "\"agent\": 11 boxes filled, 1 left as it was (kind of offer), district untouched; message names 11 filled and 1 not put in. \"direct\": 12 boxes filled, none left; message names 12" }, (t) => {
    const a = applyRead({ district: "Peshawar" }, FULL, false);
    const b = applyRead({ district: "Peshawar" }, { ...FULL, offerType: "direct" }, false);
    const ma = readMessage(a.filled.length, a.kept.length), mb = readMessage(b.filled.length, b.kept.length);
    t.actual(`agent: filled ${a.filled.length}, left ${a.kept.join(",")}, district ${a.values.district}; "${ma}" | direct: filled ${b.filled.length}, left ${b.kept.length}; "${mb}"`);
    expect([a.filled.length, a.kept, a.values.district]).toEqual([11, ["offerType"], "Peshawar"]);
    expect([b.filled.length, b.kept, b.values.offerType]).toEqual([12, [], "direct"]);
    expect(ma).toMatch(/^The picture was read and 11 boxes were filled in\. 1 more value was read but not put in, because that box already had your own words or the same choice\./);
    expect(mb).toMatch(/^The picture was read and 12 boxes were filled in\. Check every box/);
  });

  tc({ id: "UT-FL5e-04", req: ["FR-35", "FR-36"], level: "Unit", technique: "Decision table", title: "form partly typed: typed boxes are never overwritten and are counted as not put in", input: "the person typed the agent name \"My own agent\", the amount 500000 and chose \"direct\" by hand; the service returns 12 values (kind of offer \"agent\")", expected: "9 boxes filled; 3 left as typed (agent name, amount, kind of offer); the typed values are still in the form; the message names 9 and 3" }, (t) => {
    const r = applyRead({ agentName: "My own agent", amountAsked: "500000", offerType: "direct", district: "" }, FULL, true);
    const m = readMessage(r.filled.length, r.kept.length);
    t.actual(`filled ${r.filled.length}: ${r.filled.join(",")}; left: ${r.kept.join(",")}; agent name now "${r.values.agentName}", amount ${r.values.amountAsked}, kind ${r.values.offerType}; "${m}"`);
    expect(r.filled.length).toBe(9);
    expect(r.kept).toEqual(["agentName", "amountAsked", "offerType"]);
    expect([r.values.agentName, r.values.amountAsked, r.values.offerType, r.values.jobTitle]).toEqual(["My own agent", "500000", "direct", "Electrician"]);
    expect(m).toMatch(/^The picture was read and 9 boxes were filled in\. 3 more values were read but not put in, because those boxes already had your own words or the same choice\./);
  });

  tc({ id: "UT-FL5e-05", req: ["FR-35", "FR-36"], level: "Unit", technique: "State transition", title: "repeat read: the same picture read a second time changes nothing, and both the message and the record stay true", input: "the form as it is after a first read of 12 values; the same 12 values come back", expected: "0 boxes filled, 12 left as they were; the worker is told nothing was changed; the record of that read still says the service returned 12 of 12 values, which is true of the service" }, async (t) => {
    const first = applyRead({}, FULL, false);
    const second = applyRead(first.values, FULL, false);
    const m = readMessage(second.filled.length, second.kept.length);
    const log = (await read(FULL)).logMessage;
    t.actual(`first read: ${first.filled.length} filled; second read: ${second.filled.length} filled, ${second.kept.length} left; "${m}"; record: "${log}"`);
    expect([second.filled.length, second.kept.length]).toEqual([0, 12]);
    expect(second.values).toEqual(first.values);
    expect(m).toMatch(/^The picture was read, but every box it could fill already had your own words or the same choice, so nothing was changed\./);
    expect(log).toMatch(/^The service returned 12 of 12 values\. This counts what the service read, not the boxes filled in the form/);
  });

  tc({ id: "UT-FL5e-06", req: ["FR-35"], level: "Unit", technique: "Boundary value analysis", title: "the wording at one box and one value", input: "1 filled and 0 left; 1 filled and 1 left; a value for a box that is not in the form; a district from the service", expected: "\"1 box was filled in\"; \"1 more value was read\"; the unknown box and the district are ignored and not counted" }, (t) => {
    const one = readMessage(1, 0), oneOne = readMessage(1, 1);
    const odd = applyRead({}, { agentName: "A", district: "Lahore", verdict: "x" } as never, false);
    t.actual(`"${one}" | "${oneOne}" | odd answer: filled ${odd.filled.join(",")}, left ${odd.kept.length}, district "${odd.values.district ?? ""}"`);
    expect(one).toMatch(/^The picture was read and 1 box was filled in\. Check/);
    expect(oneOne).toMatch(/1 box was filled in\. 1 more value was read but not put in, because that box already/);
    expect([odd.filled, odd.kept.length, odd.values.district ?? ""]).toEqual([["agentName"], 0, ""]);
  });
});

import { describe, expect } from "vitest";
import { MAX_AMOUNT, readAmount, readOfferForm } from "@/services/offerForm";
import { tc } from "../support/tc";

describe("Offer form (FR-11, FR-74)", () => {
  tc({ id: "UT-OF-01", req: ["FR-11"], level: "Unit", technique: "Equivalence partitioning", title: "all nine fields given", input: "agent name, licence number, phone, office city, country, job title, salary 2500, amount 600,000, payment route mobile wallet", expected: "accepted with all nine values kept" }, (t) => {
    const got = readOfferForm({ agentName: " Zarfin Gulf ", licenceNumber: "41/PWR", phone: "0399 1234567", officeCity: "Peshawar", destinationCountry: "Saudi Arabia", jobTitle: "Driver", promisedSalary: "2500", amountAsked: "600,000", paymentRoute: "mobile_wallet" });
    t.actual(JSON.stringify(got));
    expect(got).toMatchObject({ ok: true, offer: { agentName: "Zarfin Gulf", licenceNumber: "41/PWR", phone: "0399 1234567", officeCity: "Peshawar", destinationCountry: "Saudi Arabia", jobTitle: "Driver", promisedSalary: 2500, amountAsked: 600000, paymentRoute: "mobile_wallet" } });
  });
  const minimum: [string, object, boolean, string][] = [
    ["UT-OF-02", { agentName: "Zarfin Gulf" }, true, "agent name only"],
    ["UT-OF-03", { licenceNumber: "41/PWR" }, true, "licence number only"],
    ["UT-OF-04", { phone: "0399 1234567", officeCity: "Peshawar" }, false, "neither agent name nor licence number"],
    ["UT-OF-05", { agentName: "   ", licenceNumber: "" }, false, "both given as spaces only"],
  ];
  for (const [id, input, ok, why] of minimum) {
    tc({ id, req: ["FR-11"], level: "Unit", technique: "Decision table", title: why, input: JSON.stringify(input), expected: ok ? "accepted; empty fields are not given" : "refused; the person is asked for a name or a licence number" }, (t) => {
      const got = readOfferForm(input);
      t.actual(got.ok ? "accepted" : `refused: ${got.errors.form}`);
      expect(got.ok).toBe(ok);
      if (got.ok) expect(got.offer.phone ?? null).toBe((input as { phone?: string }).phone ?? null);
      else expect(got.errors.form).toMatch(/agent's name or the licence number/);
    });
  }
  const amounts: [string, string, number | null | undefined, string][] = [
    ["UT-OF-06", "600000", 600000, "plain number"], ["UT-OF-07", "Rs 600,000/-", 600000, "written with Rs, commas and /-"],
    ["UT-OF-08", "2500 SAR", 2500, "with a currency"], ["UT-OF-09", "", null, "empty (not given)"],
    ["UT-OF-10", "six lakh", undefined, "words, not a number"], ["UT-OF-11", "-500", undefined, "below zero"],
    ["UT-OF-12", "0", 0, "zero (lowest accepted)"], ["UT-OF-13", String(MAX_AMOUNT), MAX_AMOUNT, "largest accepted amount"],
    ["UT-OF-14", String(MAX_AMOUNT + 1), undefined, "one above the largest accepted amount"],
  ];
  for (const [id, input, expected, why] of amounts) {
    tc({ id, req: ["FR-11"], level: "Unit", technique: id >= "UT-OF-11" ? "Boundary value analysis" : "Equivalence partitioning", title: `amount: ${why}`, input: `"${input}"`, expected: expected === undefined ? "refused; the person is asked to correct it" : expected === null ? "not given" : String(expected) }, (t) => {
      const got = readAmount(input);
      t.actual(got === undefined ? "refused" : got === null ? "not given" : String(got));
      expect(got).toBe(expected);
    });
  }
  tc({ id: "UT-OF-15", req: ["FR-11"], level: "Unit", technique: "Equivalence partitioning", title: "salary or amount that is not a number", input: `salary "good", amount "lots"`, expected: "refused with a message beside each of the two fields" }, (t) => {
    const got = readOfferForm({ agentName: "Zarfin", promisedSalary: "good", amountAsked: "lots" });
    t.actual(JSON.stringify(got));
    expect(got).toMatchObject({ ok: false, errors: { promisedSalary: expect.any(String), amountAsked: expect.any(String) } });
  });
  tc({ id: "UT-OF-16", req: ["FR-74"], level: "Unit", technique: "Equivalence partitioning", title: "the four extra fields given", input: `permission number 4751846, type direct, district Peshawar, offer text`, expected: "all four kept with the offer" }, (t) => {
    const got = readOfferForm({ agentName: "Zarfin", permissionNumber: "4751846", offerType: "direct", district: "Peshawar", offerText: "Driver job in Riyadh, visa ready" });
    t.actual(JSON.stringify(got.ok && { p: got.offer.permissionNumber, t: got.offer.offerType, d: got.offer.district, x: got.offer.offerText }));
    expect(got).toMatchObject({ ok: true, offer: { permissionNumber: "4751846", offerType: "direct", district: "Peshawar", offerText: "Driver job in Riyadh, visa ready" } });
  });
  tc({ id: "UT-OF-17", req: ["FR-74"], level: "Unit", technique: "Equivalence partitioning", title: "the four extra fields left empty", input: "agent name only", expected: `accepted; offer type "through an agent"; the other three not given` }, (t) => {
    const got = readOfferForm({ agentName: "Zarfin", offerType: "" });
    t.actual(JSON.stringify(got.ok && { p: got.offer.permissionNumber, t: got.offer.offerType, d: got.offer.district, x: got.offer.offerText }));
    expect(got).toMatchObject({ ok: true, offer: { permissionNumber: null, offerType: "agent", district: null, offerText: null } });
  });
  tc({ id: "UT-OF-18", req: ["FR-74"], level: "Unit", technique: "Boundary value analysis", title: "offer text longer than the limit is cut at 5,000 characters", input: "offer text of 5,001 characters", expected: "5,000 characters kept" }, (t) => {
    const got = readOfferForm({ agentName: "Zarfin", offerText: "a".repeat(5001) });
    t.actual(String(got.ok && got.offer.offerText?.length));
    expect(got.ok && got.offer.offerText?.length).toBe(5000);
  });
});

/**
 * FR-24 to FR-27: the money.
 *   FR-24  the legal fee items come from stored settings, with their "last confirmed" date
 *   FR-25  the amount asked against the legal fee total for the kind of offer
 *   FR-26  payment to a personal bank account, to a mobile wallet, or in cash without a receipt
 *   FR-27  (offer through an agent) money demanded before a permission number has been given
 * No amount is written in this file: every figure comes from the stored settings.
 */
import { formatDate } from "@/domain/dates";
import { PAYMENT_ROUTES, type LegalFee, type LegalFeeKind, type PaymentRoute } from "@/domain/types";
import type { CheckFilter, Finding, LegalFeeSummary } from "../types";

/** FR-26: the three ways of paying that leave the worker with no proof or no company to hold to account. */
export const RISKY_ROUTES: readonly PaymentRoute[] = ["personal_account", "mobile_wallet", "cash_no_receipt"];

export const rupees = (n: number) => `Rs ${n.toLocaleString("en")}`;

export function summariseFees(fees: LegalFee[], kind: LegalFeeKind): LegalFeeSummary | null {
  const items = fees.filter((f) => f.kind === kind);
  if (items.length === 0) return null;
  return {
    kind, items,
    total: items.reduce((n, f) => n + f.amount, 0),
    lastConfirmed: items.map((f) => f.lastConfirmed).sort()[0], // the oldest confirmation among the items
  };
}

export const moneyFilter: CheckFilter = {
  name: "money",
  requirements: ["FR-24", "FR-25", "FR-26", "FR-27"],
  async apply(ctx) {
    const push = (f: Finding) => ctx.result.findings.push(f);
    const { amountAsked, paymentRoute, offerType, permissionNumber } = ctx.offer;
    const agent = offerType !== "direct";
    const fees = await ctx.data.legalFees();
    const summary = summariseFees(fees, agent ? "agent" : "direct");
    ctx.result.legalFees = summary;
    const kindText = agent ? "an offer made through an agent" : "a direct offer";
    const receipts = "Actual costs (the air ticket, the medical test and the visa) may be added to this, but only at their real cost and with a receipt for each.";

    if (!summary) {
      push({ code: "money.no_settings", requirement: "FR-24", kind: "not_checked", title: "Amount asked: not checked", detail: "The legal fee settings have not been loaded into the system, so the amount asked could not be compared with the legal fees." });
    } else {
      const basis = `Legal fee settings of this system, last confirmed on ${formatDate(summary.lastConfirmed)}`;
      const processing = agent ? summariseFees(fees, "agent_processing") : null;
      const processingNote = processing ? ` If you found the job yourself and the agent only processes your papers, the legal total is ${rupees(processing.total)} instead.` : "";
      push({
        code: "money.legal_total", requirement: "FR-24", kind: "information", basis,
        title: `Legal fees for ${kindText}: ${rupees(summary.total)}`,
        detail: `The legal fees for ${kindText} add up to ${rupees(summary.total)}.${processingNote} ${receipts} These figures were last confirmed on ${formatDate(summary.lastConfirmed)}; the Bureau can change them by notification.`,
        facts: summary.items.map((f) => ({ label: f.label, official: rupees(f.amount) })),
      });
      if (amountAsked === null) {
        push({ code: "money.amount_not_given", requirement: "FR-25", kind: "not_checked", title: "Amount asked: not given", detail: "No amount was entered, so it could not be compared with the legal fees." });
      } else if (amountAsked > summary.total) {
        push({
          code: "money.over_legal_total", requirement: "FR-25", kind: "attention", basis,
          title: `The amount asked is ${rupees(amountAsked - summary.total)} more than the legal fees`,
          detail: `You are asked for ${rupees(amountAsked)}. The legal fees for ${kindText} add up to ${rupees(summary.total)}, so the amount asked is ${rupees(amountAsked - summary.total)} more.${processingNote} ${receipts} Ask for a written list of what each part of the amount is for, and for the receipts.`,
          facts: [{ label: "Amount asked", entered: rupees(amountAsked), official: `legal fee total ${rupees(summary.total)}` }, { label: "More than the legal fees by", official: rupees(amountAsked - summary.total) }],
        });
      } else {
        push({
          code: "money.within_legal_total", requirement: "FR-25", kind: "matches", basis,
          title: "The amount asked is within the legal fees",
          detail: `You are asked for ${rupees(amountAsked)}. The legal fees for ${kindText} add up to ${rupees(summary.total)}. ${receipts}`,
          facts: [{ label: "Amount asked", entered: rupees(amountAsked), official: `legal fee total ${rupees(summary.total)}` }],
        });
      }
    }

    // FR-26 ---------------------------------------------------------------------------
    const routeLabel = PAYMENT_ROUTES.find((r) => r.value === paymentRoute)?.label ?? null;
    const routeBasis = "The way of paying that you entered";
    if (!paymentRoute || !routeLabel) {
      push({ code: "money.route_not_given", requirement: "FR-26", kind: "not_checked", title: "Way of paying: not given", detail: "You did not say how you are asked to pay, so the way of paying was not checked." });
    } else if (RISKY_ROUTES.includes(paymentRoute)) {
      push({
        code: "money.risky_route", requirement: "FR-26", kind: "attention", basis: routeBasis,
        title: `Way of paying: ${routeLabel.toLowerCase()}`,
        detail: `You are asked to pay by "${routeLabel}". Money paid to a person's own account, to a mobile wallet, or in cash with no receipt leaves you with no proof of what you paid and to whom. Pay only into a bank account in the name of the licensed company, and keep the receipt.`,
        facts: [{ label: "How you are asked to pay", entered: routeLabel }],
      });
    } else if (paymentRoute === "other") {
      push({ code: "money.route_other", requirement: "FR-26", kind: "information", basis: routeBasis, title: "Way of paying: other", detail: "You chose \"Other\" as the way of paying, so it could not be judged. Whatever the way, get a receipt that shows who received the money and what it was for.", facts: [{ label: "How you are asked to pay", entered: routeLabel }] });
    } else {
      push({ code: "money.route_ok", requirement: "FR-26", kind: "matches", basis: routeBasis, title: "Way of paying: leaves a record", detail: `You are asked to pay by "${routeLabel}", which leaves a record of the payment. Keep the receipt.`, facts: [{ label: "How you are asked to pay", entered: routeLabel }] });
    }

    // FR-27 ---------------------------------------------------------------------------
    if (agent && amountAsked !== null && amountAsked > 0 && !permissionNumber) {
      push({
        code: "money.before_permission", requirement: "FR-27", kind: "attention", basis: "The details you entered: an amount is asked and no permission number was given",
        title: "Money is asked before a permission number has been given",
        detail: `You are asked for ${rupees(amountAsked)}, but you entered no permission number. An agent must hold the Bureau's permission for the job before recruiting for it and can give its number at once. Ask for the permission number and check it before you pay anything.`,
      });
    }
  },
};

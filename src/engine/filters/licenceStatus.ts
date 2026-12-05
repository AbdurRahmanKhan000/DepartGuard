/** FR-15: status and expiry date of the matched licence; a "Valid" licence past its expiry date is reported as expired. */
import { formatDate } from "@/domain/dates";
import { formatLicenceNumber } from "@/domain/licenceNumber";
import type { LicenceStatus } from "@/domain/types";
import type { CheckFilter } from "../types";

const MEANING: Record<LicenceStatus, string> = {
  Valid: "The Bureau's list marks this licence as Valid.",
  Expired: "The Bureau's list marks this licence as Expired. An expired licence does not allow recruiting until it is renewed.",
  Suspended: "The Bureau's list marks this licence as Suspended. A suspended licence does not allow recruiting while the suspension lasts.",
  Cancelled: "The Bureau's list marks this licence as Cancelled. A cancelled licence does not allow recruiting.",
  Surrendered: "The Bureau's list marks this licence as Surrendered. The holder gave the licence up, and it does not allow recruiting.",
  Invalid: "The Bureau's list marks this licence as Invalid. It does not allow recruiting.",
};

export const licenceStatusFilter: CheckFilter = {
  name: "licence status",
  requirements: ["FR-15"],
  async apply(ctx) {
    const matched = ctx.result.matched;
    if (!matched) {
      ctx.result.findings.push({
        code: "status.no_licence", requirement: "FR-15", kind: "not_checked",
        title: "Licence status: no licence matched",
        detail: "No licence was matched to this offer, so there is no status or expiry date to report.",
      });
      return;
    }
    const l = matched.licence;
    const number = formatLicenceNumber(l.licenceNumber, l.zoneCode);
    const expiryText = l.expiryDate ? formatDate(l.expiryDate) : "not given";
    const facts = [
      { label: "Licence", official: `${number}, ${l.title ?? "title not given"}` },
      { label: "Status on the Bureau's list", official: l.status },
      { label: "Expiry date", official: expiryText },
    ];
    if (l.status === "Valid" && l.expiryDate && l.expiryDate < ctx.today) {
      ctx.result.findings.push({
        code: "status.valid_but_expired", requirement: "FR-15", kind: "attention",
        title: "Licence status: expired",
        detail: `The Bureau's list still marks licence ${number} as Valid, but its expiry date, ${expiryText}, has passed. It is reported here as expired. Ask the agent for proof that the licence has been renewed.`,
        facts,
      });
      return;
    }
    ctx.result.findings.push({
      code: `status.${l.status.toLowerCase()}`, requirement: "FR-15", kind: l.status === "Valid" ? "information" : "attention",
      title: `Licence status: ${l.status}`,
      detail: `${MEANING[l.status]} Expiry date: ${expiryText}.`,
      facts,
    });
  },
};

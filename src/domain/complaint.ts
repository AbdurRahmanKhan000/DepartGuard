/**
 * Complaint drafts (FR-41, FR-42, FR-43). Pure: no database, no web code, no AI.
 *
 * A draft is a filled template. The words of the templates are stored rows (table complaint_template);
 * this module decides which template applies and fills its places from the result of the check.
 * A draft states only what the check found and where (NFR-20). It never says that anyone did wrong.
 *
 * The decision table (kind of offer x licence outcome x verdict):
 *
 *   direct offer                         any verdict                  -> no draft (the requirements name agents only)
 *   agent, check could not be made                                    -> no draft
 *   agent, no licence found              any verdict                  -> draft to the FIA (FR-41)
 *   agent, no licence found, but the     any verdict                  -> no draft ("the stored licence list is not complete"):
 *     stored licence list is not complete                                the agent may be on a page that was not uploaded, so a
 *                                                                        letter saying "no licence was found" would not be fair
 *   agent, possible copycat of a name    any verdict                  -> draft to the FIA (FR-41), with a note
 *   agent, licence matched and Valid     No red flags found           -> no draft
 *   agent, licence matched and Valid     Caution or Danger            -> draft to the Bureau / Protector (FR-42)
 *   agent, licence matched, not valid    Caution or Danger            -> draft to the Bureau / Protector (FR-42), with a note
 *                                        (No red flags found cannot arise; it gives no draft)
 *   agent, search could not be made      any verdict                  -> no draft ("could not tell")
 *
 * "Not valid" = Expired, Suspended, Cancelled, Surrendered or Invalid on the list, or Valid but past its
 * expiry date. Which office such a complaint belongs to is an open issue of the requirements; the
 * Bureau is the default here because it keeps the licence record.
 */
import { formatDate, type IsoDate } from "./dates";
import { UPLOAD_KIND_LABELS, type UploadKind } from "./image";
import { formatLicenceNumber } from "./licenceNumber";
import { PAYMENT_ROUTES, type OfferType } from "./types";
import type { CheckResult, VerdictLevel } from "@/engine/types";

export type LicenceOutcome = "direct" | "no_licence" | "copycat" | "licensed_valid" | "licensed_not_valid" | "not_determined" | "not_confirmed";
export type DraftRoute = "fia" | "bureau" | "none";
export type ComplaintTemplate = { code: string; kind: "draft" | "explanation"; title: string; body: string };

/** What the check found out about the agent's licence. */
export function licenceOutcome(result: CheckResult): LicenceOutcome {
  if (result.offer.offerType === "direct") return "direct";
  const has = (code: string) => result.findings.some((f) => f.code === code);
  if (result.matched) {
    return result.matched.licence.status === "Valid" && !has("status.valid_but_expired") ? "licensed_valid" : "licensed_not_valid";
  }
  if (has("copycat.possible")) return "copycat";
  if (has("agent.no_licence")) return "no_licence";
  if (has("agent.licence_not_confirmed")) return "not_confirmed"; // fix round, problem 2: nothing found, but the stored list is not complete
  return "not_determined";
}

export type RouteDecision = { route: DraftRoute; /** code of the template row */ template: string; /** code of a note shown beside the draft, or null */ note: string | null };

/** The decision table above. `level` is null when the check could not be made. */
export function decideRoute(offerType: OfferType, outcome: LicenceOutcome, level: VerdictLevel | null): RouteDecision {
  if (level === null) return { route: "none", template: "none.not_run", note: null };
  if (offerType === "direct" || outcome === "direct") return { route: "none", template: "none.direct", note: null };
  if (outcome === "no_licence") return { route: "fia", template: "fia_unlicensed", note: null };
  if (outcome === "copycat") return { route: "fia", template: "fia_unlicensed", note: "note.copycat" };
  if (outcome === "not_confirmed") return { route: "none", template: "none.list_incomplete", note: null };
  if (outcome === "not_determined") return { route: "none", template: "none.not_determined", note: null };
  if (level === "no_red_flags") return { route: "none", template: "none.no_red_flags", note: null };
  return { route: "bureau", template: "bureau_licensed", note: outcome === "licensed_not_valid" ? "note.licence_not_valid" : null };
}

export const draftFileName = (route: DraftRoute, madeOn: IsoDate): string | null => (route === "none" ? null : `departguard-complaint-draft-${route}-${madeOn}.txt`);

export type Draft = {
  route: DraftRoute;
  outcome: LicenceOutcome | "not_run";
  title: string;
  /** The draft letter, or null when no draft is offered. */
  text: string | null;
  /** Why no draft is offered, in plain words; null when there is a draft. */
  explanation: string | null;
  /** A note shown beside the draft (not part of it), or null. */
  note: string | null;
  fileName: string | null;
};

const rupees = (n: number) => `Rs ${n.toLocaleString("en")}`;
const given = (v: string | number | null | undefined) => (v === null || v === undefined || v === "" ? "not given" : String(v));

/** Fills the {{places}} of a template. A place the program does not know is taken out. */
export function fillTemplate(body: string, values: Record<string, string>): string {
  return body.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_m, name: string) => values[name] ?? "").replace(/\n{3,}/g, "\n\n");
}

export type DraftOptions = { madeOn: IsoDate; pictures: { kind: UploadKind }[] };

/** FR-41, FR-42: the draft for this result, or the plain reason why there is none. */
export function buildDraft(result: CheckResult, templates: ComplaintTemplate[], opts: DraftOptions): Draft {
  const outcome = result.ran && result.verdict ? licenceOutcome(result) : "not_run";
  const decision = decideRoute(result.offer.offerType, outcome === "not_run" ? "not_determined" : outcome, result.ran && result.verdict ? result.verdict.level : null);
  const row = (code: string) => templates.find((t) => t.code === code) ?? null;
  const template = row(decision.template);
  if (decision.route === "none" || !template || template.kind !== "draft") {
    return {
      route: "none", outcome, title: template?.title ?? "No complaint draft", text: null, note: null, fileName: null,
      explanation: template?.kind === "explanation" ? template.body : "A complaint draft cannot be made at present, because its stored wording is missing from the system.",
    };
  }

  const o = result.offer;
  const route = PAYMENT_ROUTES.find((r) => r.value === o.paymentRoute)?.label ?? null;
  const agentLine = o.agentName
    ? `"${o.agentName}"${o.licenceNumber ? ` (licence number given to me: ${o.licenceNumber})` : ""}`
    : `an agent whose name I was not given (licence number given to me: ${given(o.licenceNumber)})`;
  const offerLines = [
    `- Agent or agency name: ${given(o.agentName)}`,
    `- Licence number the agent gave: ${given(o.licenceNumber)}`,
    `- Agent's phone number: ${given(o.phone)}`,
    `- City of the agent's office: ${given(o.officeCity)}`,
    `- Country of the job: ${given(o.destinationCountry)}`,
    `- Job title: ${given(o.jobTitle)}`,
    `- Promised salary (a month, in the money of the job): ${o.promisedSalary === null ? "not given" : o.promisedSalary.toLocaleString("en")}`,
    `- Permission number the agent gave: ${given(o.permissionNumber)}`,
    `- My district: ${given(o.district)}`,
  ];
  const sourceLines = result.sources.length > 0
    ? result.sources.map((s) => `- ${s.label}: collected on ${formatDate(s.collectionDate)}${s.warning !== "none" ? ` (${s.ageDays} days before the check)` : ""}`)
    : ["- No official list was used for this check."];
  // Section 3: every reason of the verdict except the money and wording ones, which have their own sections.
  const inSection = (code: string, section: "money" | "wording") => code.startsWith(`${section}.`);
  const reason = (f: (typeof result.flags)[number]) => {
    const facts = (result.findings.find((x) => x.code === f.code && x.title === f.title)?.facts ?? [])
      .map((x) => `    ${x.label}: ${[x.entered !== undefined ? `I was told: ${x.entered}` : null, x.official !== undefined ? `official record: ${x.official}` : null].filter(Boolean).join("; ")}`);
    return [`- ${f.title}. (Source: ${f.basis})`, ...facts];
  };
  const general = result.flags.filter((f) => !inSection(f.code, "money") && !inSection(f.code, "wording"));
  const findingLines = general.length > 0 ? general.flatMap(reason) : ["- Nothing under this heading. See the points on the money and on the words of the offer below."];
  const fees = result.legalFees;
  const moneyFlags = result.flags.filter((f) => inSection(f.code, "money"));
  const moneyLines = [
    `- Amount I was asked to pay: ${o.amountAsked === null ? "not given" : rupees(o.amountAsked)}`,
    `- How I was asked to pay: ${given(route)}`,
    fees
      ? `- Legal fees for ${fees.kind === "direct" ? "a direct offer" : "an offer through an agent"}, as stored in DepartGuard: ${rupees(fees.total)} in all (${fees.items.map((i) => `${i.label} ${rupees(i.amount)}`).join("; ")}). These figures were last confirmed on ${formatDate(fees.lastConfirmed)}. The air ticket, the medical test and the visa may be charged at their actual cost, each with a receipt.`
      : "- The legal fees are not stored in the system, so the amount was not compared with them.",
    ...moneyFlags.map((f) => `- ${f.title}. (Source: ${f.basis})`),
  ];
  const wordingFlags = result.flags.filter((f) => inSection(f.code, "wording"));
  const wordingLines = wordingFlags.length > 0
    ? [...wordingFlags.map((f) => `- ${f.title}. (Source: ${f.basis})`), "- The words of the offer as I received them are in the evidence I attach."]
    : [o.offerText ? "- The words of the offer were compared with the stored list of warning phrases, and none of those phrases was found in them." : "- The words of the offer were not given to the check."];
  const n = opts.pictures.length;
  const evidenceLines = [
    `- The evidence pack (PDF) of this check, made with DepartGuard. [DOWNLOAD IT FROM THE RESULT OR THE SAVED CASE, PRINT IT AND ATTACH IT]`,
    ...(n > 0 ? [`- ${n} ${n === 1 ? "picture" : "pictures"} of the offer (${opts.pictures.map((p) => UPLOAD_KIND_LABELS[p.kind]).join("; ")}), also shown in the evidence pack.`] : []),
  ];
  const office = result.offices.forDistrict;
  const officeLines = office
    ? [`Through: ${office.name}`, office.address ?? "[WRITE THE ADDRESS OF THIS OFFICE]", ...(office.phone ? [`Telephone: ${office.phone}`] : [])]
    : [`[WRITE THE PROTECTOR OF EMIGRANTS OFFICE YOU SEND OR HAND THIS TO. ${result.offices.district ? `The office for ${result.offices.district} is not recorded in this system` : "You did not give your district"}, so this draft is addressed to the Bureau generally. The offices are listed with the result of the check.]`];
  const l = result.matched?.licence ?? null;
  const licenceLines = l
    ? [
        `- Licence ${formatLicenceNumber(l.licenceNumber, l.zoneCode)}, "${l.title ?? "title not given"}"${result.matched!.by === "name" ? " (matched by its name, not by a licence number)" : ""}`,
        `- Status on the Bureau's list: ${l.status}`,
        `- Expiry date: ${formatDate(l.expiryDate)}`,
        `- Head office on the record: ${[l.headOfficeAddress, l.headOfficeCity].filter(Boolean).join(", ") || "not given"}`,
      ]
    : ["- No licence record was matched."];

  const text = fillTemplate(template.body, {
    made_on: formatDate(opts.madeOn), check_date: formatDate(result.checkedOn), agent_line: agentLine,
    offer_lines: offerLines.join("\n"), source_lines: sourceLines.join("\n"), finding_lines: findingLines.join("\n"), licence_lines: licenceLines.join("\n"),
    money_lines: moneyLines.join("\n"), wording_lines: wordingLines.join("\n"), evidence_lines: evidenceLines.join("\n"), office_lines: officeLines.join("\n"),
    verdict: result.verdict!.label,
  });
  const note = decision.note ? row(decision.note)?.body ?? null : null;
  return { route: decision.route, outcome, title: template.title, text, explanation: null, note, fileName: draftFileName(decision.route, opts.madeOn) };
}

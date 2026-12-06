/** Stored settings of the checks (FR-24, FR-28, FR-29, FR-32, FR-33). All SQL about them lives here. */
import type { Db } from "./db";
import type { GuidanceItem, LegalFee, LegalFeeKind, ProtectorOffice, VerdictSettings } from "@/domain/types";

export async function listLegalFees(db: Db): Promise<LegalFee[]> {
  const rows = await db.query<{ offer_kind: LegalFeeKind; item_code: string; item_label: string; amount: number; last_confirmed: string }>(
    "select offer_kind, item_code, item_label, amount, to_char(last_confirmed, 'YYYY-MM-DD') as last_confirmed from legal_fee order by offer_kind, position",
  );
  return rows.map((r) => ({ kind: r.offer_kind, code: r.item_code, label: r.item_label, amount: Number(r.amount), lastConfirmed: r.last_confirmed }));
}

/** Used when a value is missing from check_setting, so that a missing row can never make every offer look clean. */
const FALLBACK = { dangerPoints: 1, unlistedFlagPoints: 1, salaryTolerancePercent: 0 };

export async function getVerdictSettings(db: Db): Promise<VerdictSettings> {
  const [rules, values] = await Promise.all([
    db.query<{ flag_code: string; points: number; hard_rule: boolean }>("select flag_code, points, hard_rule from scoring_rule order by flag_code"),
    db.query<{ key: string; value: string | number }>("select key, value from check_setting"),
  ]);
  const value = (key: string, fallback: number) => { const v = values.find((x) => x.key === key); return v ? Number(v.value) : fallback; };
  return {
    rules: rules.map((r) => ({ flagCode: r.flag_code, points: Number(r.points), hardRule: r.hard_rule === true })),
    dangerPoints: value("verdict.danger_points", FALLBACK.dangerPoints),
    unlistedFlagPoints: value("verdict.unlisted_flag_points", FALLBACK.unlistedFlagPoints),
    salaryTolerancePercent: value("salary.tolerance_percent", FALLBACK.salaryTolerancePercent),
  };
}

export async function listCountryAliases(db: Db): Promise<{ alias: string; country: string }[]> {
  return db.query<{ alias: string; country: string }>("select alias, country from country_alias order by alias");
}

export async function listGuidance(db: Db): Promise<GuidanceItem[]> {
  const rows = await db.query<{ kind: "question" | "document"; applies_to: "agent" | "direct" | "all"; body: string }>(
    "select kind, applies_to, body from guidance_item order by kind, position, id",
  );
  return rows.map((r) => ({ kind: r.kind, appliesTo: r.applies_to, text: r.body }));
}

const OFFICE = "o.name, o.city, o.address, o.phone, o.email, o.note";

export async function protectorOfficesFor(db: Db, district: string | null): Promise<{ forDistrict: ProtectorOffice | null; all: ProtectorOffice[] }> {
  const all = await db.query<ProtectorOffice>(`select ${OFFICE} from protector_office o order by o.name`);
  if (!district) return { forDistrict: null, all };
  const [mine] = await db.query<ProtectorOffice>(
    `select ${OFFICE} from protector_office o
       join district_protector_office m on m.office_id = o.id
       join district d on d.id = m.district_id
      where lower(d.name) = lower($1) order by d.id limit 1`,
    [district],
  );
  return { forDistrict: mine ?? null, all };
}

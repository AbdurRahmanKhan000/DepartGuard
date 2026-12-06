/** Runs a check for the web application: joins the engine to the stored official data. */
import type { Db } from "@/data/db";
import * as jobs from "@/data/foreignJobRepo";
import * as licences from "@/data/licenceRepo";
import * as settings from "@/data/settingsRepo";
import type { IsoDate } from "@/domain/dates";
import type { Offer } from "@/domain/types";
import { runCheck, type CheckResult, type OfficialData } from "@/engine";
import { requireAccess, type Actor } from "./access";

/** The stored official data, seen through the engine's interface. */
export function officialDataFrom(db: Db): OfficialData {
  return {
    zones: () => licences.listZones(db),
    licencesByNumber: (number, zone) => licences.findByNumber(db, number, zone),
    nearestByName: (name) => licences.findNearestByName(db, name),
    sourceDates: () => licences.newestCollectionDates(db),
    permissionLines: (number) => jobs.findByPermission(db, number),
    legalFees: () => settings.listLegalFees(db),
    verdictSettings: () => settings.getVerdictSettings(db),
    countryAliases: () => settings.listCountryAliases(db),
    guidance: () => settings.listGuidance(db),
    protectorOffices: (district) => settings.protectorOfficesFor(db, district),
    warningPhrases: () => settings.listWarningPhrases(db),
  };
}

/**
 * The most queries of one check that are under way at the same moment (defect D-13).
 * The hosted connection pool holds 5 connections; one check never takes them all.
 */
export const MAX_QUERIES_AT_ONCE = 4;

/** Lets at most `max` pieces of work run at once; the others wait their turn, first come first served. */
function gate(max: number) {
  let running = 0;
  const waiting: (() => void)[] = [];
  return async function run<T>(work: () => Promise<T>): Promise<T> {
    if (running >= max) await new Promise<void>((go) => waiting.push(go));
    else running++;
    try {
      return await work();
    } finally {
      const next = waiting.shift();
      if (next) next(); // the place is handed straight to the next one waiting
      else running--;
    }
  };
}

/**
 * The stored official data for ONE check (defect D-13). The results are the same as `officialDataFrom`;
 * only the way the database is asked differs:
 *   - a stored setting is read once in a check, even when two checks of the line ask for it;
 *   - the settings every check needs (legal fees, scoring rules, guidance, Protector offices) are asked
 *     for together, as soon as the check has gone past its first step, and not one after another;
 *   - never more than MAX_QUERIES_AT_ONCE queries are under way at once.
 * A check that stops at its first step (no official list loaded) still sends one query only.
 */
export function officialDataForCheck(db: Db, offer: Offer): OfficialData {
  const run = gate(MAX_QUERIES_AT_ONCE);
  const gated = { kind: db.kind, query: (sql: string, params?: unknown[]) => run(() => db.query(sql, params)), exec: (sql: string) => run(() => db.exec(sql)), tx: db.tx.bind(db), close: () => db.close() } as Db;
  const plain = officialDataFrom(gated);
  const once = <T>(read: () => Promise<T>) => {
    let kept: Promise<T> | undefined;
    return () => {
      if (!kept) {
        kept = read();
        kept.catch(() => {}); // an error is passed on to whoever waits for the value; this only stops a warning when nobody does
      }
      return kept;
    };
  };
  const legalFees = once(plain.legalFees);
  const verdictSettings = once(plain.verdictSettings);
  const guidance = once(plain.guidance);
  const officesOfOffer = once(() => plain.protectorOffices(offer.district));
  const warningPhrases = once(plain.warningPhrases);
  let asked = false;
  /** Asks for the settings every check needs, all together, the first time the check asks for anything after its first step. */
  const together = () => {
    if (asked) return;
    asked = true;
    void verdictSettings(); void legalFees(); void guidance(); void officesOfOffer();
    if (offer.offerText) void warningPhrases(); // FR-39: asked for only when there are words to compare
  };
  const after = <A extends unknown[], T>(read: (...args: A) => Promise<T>) => (...args: A) => { const value = read(...args); together(); return value; };
  return {
    sourceDates: once(plain.sourceDates), // the first step of every check; nothing else is asked for before it
    zones: after(once(plain.zones)),
    licencesByNumber: after(plain.licencesByNumber),
    nearestByName: after(plain.nearestByName),
    permissionLines: after(plain.permissionLines),
    countryAliases: after(once(plain.countryAliases)),
    legalFees: after(legalFees),
    verdictSettings: after(verdictSettings),
    guidance: after(guidance),
    warningPhrases: after(warningPhrases),
    protectorOffices: after((district) => (district === offer.district ? officesOfOffer() : plain.protectorOffices(district))),
  };
}

export async function checkOffer(db: Db, actor: Actor, offer: Offer, today?: IsoDate): Promise<CheckResult> {
  requireAccess(actor, "offer.check");
  return runCheck(offer, officialDataForCheck(db, offer), today);
}

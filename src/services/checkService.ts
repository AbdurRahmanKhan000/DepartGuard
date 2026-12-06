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
  };
}

export async function checkOffer(db: Db, actor: Actor, offer: Offer, today?: IsoDate): Promise<CheckResult> {
  requireAccess(actor, "offer.check");
  return runCheck(offer, officialDataFrom(db), today);
}

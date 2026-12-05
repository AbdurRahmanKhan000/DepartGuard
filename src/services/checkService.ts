/** Runs a check for the web application: joins the engine to the stored official data. */
import type { Db } from "@/data/db";
import * as licences from "@/data/licenceRepo";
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
  };
}

export async function checkOffer(db: Db, actor: Actor, offer: Offer, today?: IsoDate): Promise<CheckResult> {
  requireAccess(actor, "offer.check");
  return runCheck(offer, officialDataFrom(db), today);
}

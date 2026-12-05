import { trigramSimilarity } from "@/domain/similarity";
import { normaliseName } from "@/domain/text";
import type { Licence, Offer } from "@/domain/types";
import type { OfficialData } from "@/engine/types";

export const ZONES = [
  { code: "RWP", name: "Rawalpindi" }, { code: "LHR", name: "Lahore" }, { code: "KAR", name: "Karachi" },
  { code: "PWR", name: "Peshawar" }, { code: "SKT", name: "Sialkot" }, { code: "GRT", name: "Gujrat" },
];

let nextId = 1;
export function licence(over: Partial<Licence> = {}): Licence {
  return {
    id: nextId++, licenceNumber: 9001, zoneCode: "PWR", title: "Zarfin Gulf Overseas Services", proprietor: "Arlen Dovik",
    status: "Valid", expiryDate: "2027-12-31", headOfficeAddress: "Office 4, Pearl Plaza, Sample Street 2, Peshawar, Khyber Pakhtunkhwa",
    headOfficeCity: "Peshawar", phones: ["091-9000111", "03990000222"], branches: [], collectionDate: "2026-12-01", ...over,
  };
}

/** Official data held in memory, for testing the engine without any database. */
export function fakeData(licences: Licence[], sourceDates = [{ source: "licence_list", collectionDate: "2026-12-01" }]): OfficialData {
  return {
    zones: async () => ZONES,
    licencesByNumber: async (number, zone) => licences.filter((l) => l.licenceNumber === number && (!zone || l.zoneCode === zone)),
    nearestByName: async (name) =>
      licences
        .map((l) => ({ l, s: Math.max(trigramSimilarity(name, normaliseName(l.title)), trigramSimilarity(name, normaliseName(l.proprietor))) }))
        .filter((x) => x.s > 0.15)
        .sort((a, b) => b.s - a.s || a.l.licenceNumber - b.l.licenceNumber)
        .slice(0, 40)
        .map((x) => x.l),
    sourceDates: async () => sourceDates,
  };
}

export function offer(over: Partial<Offer> = {}): Offer {
  return {
    agentName: null, licenceNumber: null, phone: null, officeCity: null, destinationCountry: null, jobTitle: null,
    promisedSalary: null, amountAsked: null, paymentRoute: null, permissionNumber: null, offerType: "agent", district: null, offerText: null, ...over,
  };
}

export const TODAY = "2026-12-05";

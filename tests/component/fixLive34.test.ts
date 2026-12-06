/**
 * Fix round after the live test, problems 3 and 4, through the database:
 * migration 0008 (table word_rule, added phrases, two settings), the stored rows reaching the check,
 * NFR-16 (a phrase, a spelling, a denial word or a name form is changed with no change to the program),
 * and the name search of the database for a name in another word form.
 */
import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect } from "vitest";
import type { Db } from "@/data/db";
import { getVerdictSettings } from "@/data/settingsRepo";
import { checkOffer } from "@/services/checkService";
import { importOfficialFiles } from "@/services/importService";
import { countingDb } from "../support/countingDb";
import { offer } from "../support/fakeData";
import { PHRASES_OF_INCREMENT_3, SHIPPED_PHRASES, SHIPPED_WORD_RULES, SHIPPED_WORDING } from "../support/phrases";
import { bytes, licencesOnPage, syntheticPage, type SyntheticLicence } from "../support/syntheticPages";
import { asActor, freshDb, makeAccount } from "../support/testDb";
import { tc } from "../support/tc";

const TODAY = "2026-12-06";
const MIGRATION = fs.readFileSync(path.join(__dirname, "..", "..", "db", "migrations", "0008_fix_live_wording_matching.sql"), "utf8");
let db: Db;
let changed: SyntheticLicence[] = [];
const codes = (r: { findings: { code: string }[] }) => r.findings.map((f) => f.code);
const wordingCodes = (r: { findings: { code: string }[] }) => codes(r).filter((c) => c.startsWith("wording."));
const agentCodes = (r: { findings: { code: string }[] }) => codes(r).filter((c) => /^(closest|copycat|name|agent|number|compare\.name)\./.test(c) && c !== "number.not_given");
const DIRECT = { offerType: "direct" as const, destinationCountry: "Qatar", jobTitle: "Cook", amountAsked: 9200, paymentRoute: "company_account" as const, district: "Peshawar" };
const words = (database: Db, offerText: string) => checkOffer(database, "visitor", offer({ ...DIRECT, offerText }), TODAY);
const one = async (database: Db, sql: string) => Number((await database.query<{ n: number }>(sql))[0].n);

describe("Fix round, problems 3 and 4: migration 0008 and the stored rows (FR-39, NFR-16, NFR-17)", () => {
  beforeAll(async () => {
    db = await freshDb();
    const admin = await makeAccount(db, "admin");
    // Page 1 of the synthetic list with three titles set for these cases (the rest of the page is as generated).
    const titles: Record<number, string> = { 0: "Mumtaz Agencies", 1: "Quendale Brothers International Corporation", 2: "Mehran Agencies" };
    const base = licencesOnPage(1);
    const withPhone = base.map((l, i) => ({ l, i })).filter((x) => x.l.phones.length > 0 && x.l.city).slice(0, 3);
    const at = new Map(withPhone.map((x, k) => [x.l.number, titles[k]]));
    changed = withPhone.map((x, k) => ({ ...x.l, title: titles[k] }));
    const page = syntheticPage(1, (l) => (at.has(l.number) ? { ...l, title: at.get(l.number)! } : l));
    await importOfficialFiles(db, { actor: asActor(admin), files: [{ name: "licence-list-page-001.html", bytes: bytes(page) }], collectionDate: "2026-12-01", today: TODAY });
  });

  tc({ id: "CT-FL3-01", req: ["FR-39", "NFR-17"], level: "Component", technique: "Inspection", title: "a freshly migrated database holds the old and the added phrases, the word rules and the two reach settings", input: "a fresh database after all migrations; rows counted in the database", expected: `warning_phrase: ${SHIPPED_PHRASES.length} active rows, of them the 60 of Increment 3 unchanged; word_rule: ${SHIPPED_WORD_RULES.length} active rows; settings wording.negation_words_before = ${SHIPPED_WORDING.negationWordsBefore} and wording.negation_words_after = ${SHIPPED_WORDING.negationWordsAfter}` }, async (t) => {
    const total = await one(db, "select count(*) as n from warning_phrase where active");
    const byLang = await db.query<{ language: string; category: string; n: number }>("select language, category, count(*) as n from warning_phrase where active group by language, category order by language, category");
    const rules = await db.query<{ kind: string; n: number }>("select kind, count(*) as n from word_rule where active group by kind order by kind");
    const settings = await db.query<{ key: string; value: number }>("select key, value from check_setting where key like 'wording.%' order by key");
    const old = await db.query<{ phrase: string; language: string; category: string; explanation: string }>("select phrase, language, category, explanation from warning_phrase where active order by id limit 60");
    t.actual(`active phrases ${total} (${byLang.map((r) => `${r.language} ${r.category} ${r.n}`).join(", ")}); word rules ${rules.reduce((s, r) => s + Number(r.n), 0)} (${rules.map((r) => `${r.kind} ${r.n}`).join(", ")}); settings ${settings.map((s) => `${s.key} = ${s.value}`).join(", ")}`);
    expect(total).toBe(SHIPPED_PHRASES.length);
    expect(rules.reduce((s, r) => s + Number(r.n), 0)).toBe(SHIPPED_WORD_RULES.length);
    expect(old.map((p) => [p.phrase, p.language, p.category, p.explanation])).toEqual(PHRASES_OF_INCREMENT_3.map((p) => [p.phrase, p.language, p.category, p.explanation]));
    expect(settings.map((s) => [s.key, Number(s.value)])).toEqual([["wording.negation_words_after", SHIPPED_WORDING.negationWordsAfter], ["wording.negation_words_before", SHIPPED_WORDING.negationWordsBefore]]);
  });

  tc({ id: "CT-FL3-02", req: ["NFR-17", "NFR-16"], level: "Component", technique: "State transition", title: "migration 0008 is safe on a database that holds data: run again over changed rows it adds nothing twice and undoes none of the owner's changes", input: "a second fresh database; the owner's changes made first: one added phrase switched off, the explanation of one old phrase changed, one word rule switched off, one word rule changed, the reach changed to 3, one own phrase added; then the whole SQL of migration 0008 run again", expected: "no error; the same number of rows in warning_phrase and word_rule as before the second run; every one of the owner's changes still as he made it" }, async (t) => {
    const d = await freshDb();
    await d.exec(`update warning_phrase set active = false where phrase = 'sirf {n} seats baqi';
      update warning_phrase set explanation = 'Owner text.' where phrase = 'visa guarantee';
      update word_rule set active = false where kind = 'negation_before' and word = 'no';
      update word_rule set stands_for = 'agent' where kind = 'name_form' and word = 'agencies';
      update check_setting set value = 3 where key = 'wording.negation_words_before';
      insert into warning_phrase (phrase, language, category, explanation) values ('owner phrase here', 'english', 'pressure', 'Owner text.');`);
    const count = async () => [await one(d, "select count(*) as n from warning_phrase"), await one(d, "select count(*) as n from word_rule"), await one(d, "select count(*) as n from check_setting")];
    const before = await count();
    let error = "none";
    try { await d.exec(MIGRATION); } catch (e) { error = String((e as Error).message); }
    const after = await count();
    const kept = [
      await one(d, "select count(*) as n from warning_phrase where phrase = 'sirf {n} seats baqi' and not active"),
      await one(d, "select count(*) as n from warning_phrase where phrase = 'visa guarantee' and explanation = 'Owner text.'"),
      await one(d, "select count(*) as n from word_rule where kind = 'negation_before' and word = 'no' and not active"),
      await one(d, "select count(*) as n from word_rule where kind = 'name_form' and word = 'agencies' and stands_for = 'agent'"),
      await one(d, "select count(*) as n from check_setting where key = 'wording.negation_words_before' and value = 3"),
      await one(d, "select count(*) as n from warning_phrase where phrase = 'owner phrase here'"),
    ];
    t.actual(`error: ${error}; rows (phrases, word rules, settings) before ${before.join(", ")}, after ${after.join(", ")}; owner's changes kept: ${kept.join(", ")}`);
    await d.close();
    expect(error).toBe("none");
    expect(after).toEqual(before);
    expect(kept).toEqual([1, 1, 1, 1, 1, 1]);
  });

  tc({ id: "CT-FL3-03", req: ["FR-39", "NFR-16"], level: "Component", technique: "Requirements-based", title: "the stored word rules and the two reach values reach the check with the stored settings, in one query", input: "the settings of a check read from the fresh database, the queries counted", expected: `${SHIPPED_WORD_RULES.length} word rules equal to the rows of migration 0008; reach ${SHIPPED_WORDING.negationWordsBefore} before and ${SHIPPED_WORDING.negationWordsAfter} after; 2 queries (scoring rules; settings with word rules), as many as before the change` }, async (t) => {
    const c = countingDb(db);
    const s = await getVerdictSettings(c.db);
    const stored = s.wordRules ?? [];
    const key = (r: { kind: string; language: string; word: string; standsFor: string | null }) => `${r.kind}|${r.language}|${r.word}|${r.standsFor ?? "-"}`;
    t.actual(`${stored.length} word rules; reach ${s.negationWordsBefore} before, ${s.negationWordsAfter} after; ${c.count()} queries; danger at ${s.dangerPoints} points, ${s.rules.length} scoring rules`);
    expect(stored.map(key).sort()).toEqual(SHIPPED_WORD_RULES.map(key).sort());
    expect([s.negationWordsBefore, s.negationWordsAfter]).toEqual([SHIPPED_WORDING.negationWordsBefore, SHIPPED_WORDING.negationWordsAfter]);
    expect(c.count()).toBe(2);
    expect(s.rules.length).toBeGreaterThan(10);
  });

  tc({ id: "CT-FL3-04", req: ["FR-39", "FR-28"], level: "Component", technique: "Use-case / scenario", title: "the wordings of the live test through the whole check and the database", input: `a direct offer that agrees with the rules in every other detail, with the words: (a) "Sirf 3 seats baqi hain, aaj hi paise bhej do" (b) "only 5 seats left" (c) "Pay half now and half after visa" (d) "صرف تین سیٹیں باقی ہیں" (e) "آج ہی پیسے بھیج دیں" (f) "There is no visa guarantee from anyone; an interview is needed."`, expected: "(a) to (e): Caution with a wording reason quoting the worker's words; (f) No red flags found, the phrase named as denied" }, async (t) => {
    const texts = ["Sirf 3 seats baqi hain, aaj hi paise bhej do", "only 5 seats left", "Pay half now and half after visa", "صرف تین سیٹیں باقی ہیں", "آج ہی پیسے بھیج دیں", "There is no visa guarantee from anyone; an interview is needed."];
    const rs = [];
    for (const x of texts) rs.push(await words(db, x));
    t.actual(rs.map((r, i) => `(${"abcdef"[i]}) ${r.verdict?.label}: ${r.flags.map((f) => f.title).join("; ") || wordingCodes(r).join(", ")}`).join(" | "));
    expect(rs.slice(0, 5).map((r) => r.verdict?.level)).toEqual(["caution", "caution", "caution", "caution", "caution"]);
    expect(rs.slice(0, 5).map((r) => r.flags.length)).toEqual([2, 1, 1, 1, 1]);
    expect(rs[0].flags.map((f) => f.title)).toEqual([`The words of the offer hurry you: "Sirf 3 seats baqi"`, `The words of the offer hurry you: "aaj hi paise"`]);
    expect(rs[5].verdict?.level).toBe("no_red_flags");
    expect(wordingCodes(rs[5])).toEqual(["wording.denied", "wording.none_found"]);
  });

  tc({ id: "CT-FL3-05", req: ["NFR-16", "FR-39"], level: "Component", technique: "Decision table", title: "a phrase, a spelling, a number word, a denial word and the reach are changed in the stored rows and the next check follows, with no change to the program", input: "on a second database, one change at a time, each followed by a check: (1) the phrases 'sirf {n} seats baqi' and '{n} seats baqi' switched off; (2) a new phrase 'visa in {n} days'; (3) a new spelling row: 'dino' counts as 'days'; (4) a new number word 'eleven'; (5) the denial word 'no' switched off; (6) 'no' on again and the reach set to 0", expected: "(1) 'Sirf 3 seats baqi hain' no longer found; (2) 'Visa in 7 days' found; (3) 'visa in 7 dino' found, not before; (4) 'visa in eleven days' found, not before; (5) 'There is no visa guarantee' flagged; (6) 'no visa guarantee' denied, 'no real visa guarantee' flagged" }, async (t) => {
    const d = await freshDb();
    const flagged = async (x: string) => (await words(d, x)).flags.length;
    const got: number[] = [];
    got.push(await flagged("Sirf 3 seats baqi hain"));
    await d.exec("update warning_phrase set active = false where phrase in ('sirf {n} seats baqi', '{n} seats baqi')");
    got.push(await flagged("Sirf 3 seats baqi hain"));
    got.push(await flagged("Visa in 7 days"));
    await d.exec("insert into warning_phrase (phrase, language, category, explanation) values ('visa in {n} days', 'english', 'promise', 'Test explanation.')");
    got.push(await flagged("Visa in 7 days"), await flagged("visa in 7 dino"));
    await d.exec("insert into word_rule (kind, language, word, stands_for, note) values ('same_word', 'english', 'dino', 'days', 'test')");
    got.push(await flagged("visa in 7 dino"), await flagged("visa in eleven days"));
    await d.exec("insert into word_rule (kind, language, word, stands_for, note) values ('number_word', 'english', 'eleven', '11', 'test')");
    got.push(await flagged("visa in eleven days"), await flagged("There is no visa guarantee"));
    await d.exec("update word_rule set active = false where kind = 'negation_before' and word = 'no'");
    got.push(await flagged("There is no visa guarantee"));
    await d.exec("update word_rule set active = true where kind = 'negation_before' and word = 'no'; update check_setting set value = 0 where key = 'wording.negation_words_before'");
    got.push(await flagged("no visa guarantee"), await flagged("no real visa guarantee"));
    await d.close();
    t.actual(`reasons raised, in the order of the changes: ${got.join(", ")}`);
    expect(got).toEqual([1, 0, 0, 1, 0, 1, 0, 1, 0, 1, 0, 1]);
  });

  tc({ id: "CT-FL3-06", req: ["NFR-01", "NFR-09"], level: "Component", technique: "Boundary value analysis", title: "the word rules cost no further query: a check with words sends as many queries as a check without", input: "queries counted for a direct offer with a district and a payment route, without words, with harmless words, with flagged words; and for an offer through an agent by name without and with words", expected: "harmless words and flagged words cost the same; a check without words sends one query fewer (the phrase list is not read), as before the change (reading the settings with the word rules is still 2 queries, case CT-FL3-03); no check above 14 queries" }, async (t) => {
    const c = countingDb(db);
    const n = async (o: Parameters<typeof offer>[0]) => { c.reset(); await checkOffer(c.db, "visitor", offer(o), TODAY); return c.count(); };
    const direct = [await n(DIRECT), await n({ ...DIRECT, offerText: "Interview on Monday." }), await n({ ...DIRECT, offerText: "100% visa guarantee, sirf 3 seats baqi" })];
    const agent = [await n({ agentName: "Mumtaz Agency" }), await n({ agentName: "Mumtaz Agency", offerText: "100% visa guarantee" })];
    t.actual(`direct offer: ${direct.join(", ")} queries; through an agent by name: ${agent.join(", ")} queries`);
    expect(direct[2]).toBe(direct[1]);
    expect(direct[1] - direct[0]).toBe(1);
    expect(agent[1] - agent[0]).toBe(1);
    expect(Math.max(...direct, ...agent)).toBeLessThanOrEqual(14);
  });
});

describe("Fix round, problem 4: names in another word form and zone-first numbers through the database (FR-12, FR-13, FR-14, FR-16)", () => {
  tc({ id: "CT-FL4-01", req: ["FR-13", "FR-14", "FR-28"], level: "Component", technique: "Use-case / scenario", title: "live test D-L11 through the database's own name search: \"Mumtaz Agency\" alone", input: `the stored list holds "Mumtaz Agencies" and "Mehran Agencies" among 50 licences (list counted as complete); agent name "Mumtaz Agency", nothing else; then the exact title "Mumtaz Agencies" alone`, expected: `both: "Not confirmed: a similar licensed name exists ...", naming "Mumtaz Agencies"; Caution; no "No licence was found"; the first of the closest names is "Mumtaz Agencies"` }, async (t) => {
    const r = await checkOffer(db, "visitor", offer({ agentName: "Mumtaz Agency" }), TODAY);
    const exact = await checkOffer(db, "visitor", offer({ agentName: "Mumtaz Agencies" }), TODAY);
    t.actual(`"Mumtaz Agency": ${r.verdict?.label}; ${agentCodes(r).join(", ")}; closest: ${r.closest.map((c) => c.licence.title).join(", ")} | exact title: ${exact.verdict?.label}; ${agentCodes(exact).join(", ")}`);
    expect(agentCodes(r)).toEqual(["copycat.not_confirmed"]);
    expect(agentCodes(exact)).toEqual(["copycat.not_confirmed"]);
    expect(r.verdict?.level).toBe("caution");
    expect(exact.verdict?.level).toBe("caution");
    expect(r.closest[0].licence.title).toBe("Mumtaz Agencies");
    expect(r.findings.find((f) => f.code === "copycat.not_confirmed")!.detail).toContain(`"Mumtaz Agencies"`);
  });

  tc({ id: "CT-FL4-02", req: ["FR-14", "FR-16"], level: "Component", technique: "Decision table", title: "\"Mumtaz Agency\" with the licence's own phone and city, with another city, and with its licence number written zone first", input: "name \"Mumtaz Agency\" with (a) the stored phone and city of \"Mumtaz Agencies\"; (b) the city Quetta and the phone 0300-5550000; (c) the licence number written as \"<zone> <number>\"", expected: "(a) matched by name, name matches; (b) possible copycat; (c) found by number, name matches the official record" }, async (t) => {
    const l = changed[0];
    const a = await checkOffer(db, "visitor", offer({ agentName: "Mumtaz Agency", phone: l.phones[0], officeCity: l.city }), TODAY);
    const b = await checkOffer(db, "visitor", offer({ agentName: "Mumtaz Agency", phone: "0300-5550000", officeCity: "Quetta" }), TODAY);
    const c = await checkOffer(db, "visitor", offer({ agentName: "Mumtaz Agency", licenceNumber: `${l.zone} ${l.number}` }), TODAY);
    t.actual(`licence ${l.number}/${l.zone}: (a) ${agentCodes(a).join(", ")}; (b) ${agentCodes(b).join(", ")}; (c) "${l.zone} ${l.number}": ${agentCodes(c).join(", ")}`);
    expect(agentCodes(a)).toEqual(["name.matched", "compare.name.matches"]);
    expect(a.matched?.licence.licenceNumber).toBe(l.number);
    expect(agentCodes(b)).toEqual(["copycat.possible"]);
    expect(agentCodes(c)).toEqual(["number.found", "compare.name.matches"]);
  });

  tc({ id: "CT-FL4-03", req: ["FR-13", "FR-14"], level: "Component", technique: "Equivalence partitioning", title: "short forms through the database's own name search", input: `stored title "Quendale Brothers International Corporation"; entered with the licence's own city: "Quendale Bros Intl Corp", "Quendale Bros. Int'l Corp.", "Quendale Brothers Intl Corporation (Pvt) Ltd"`, expected: "the first and the third matched by name to that licence; the second (\"Int'l\" is not a stored form) is not made the same name" }, async (t) => {
    const l = changed[1];
    const rs = [];
    for (const name of ["Quendale Bros Intl Corp", "Quendale Bros. Int'l Corp.", "Quendale Brothers Intl Corporation (Pvt) Ltd"]) rs.push(await checkOffer(db, "visitor", offer({ agentName: name, officeCity: l.city }), TODAY));
    t.actual(rs.map((r) => `${agentCodes(r).join(", ")} (${r.matched?.licence.title ?? "no licence"})`).join(" | "));
    expect(agentCodes(rs[0])).toEqual(["name.matched", "compare.name.matches"]);
    expect(agentCodes(rs[2])).toEqual(["name.matched", "compare.name.matches"]);
    expect(rs[0].matched?.licence.licenceNumber).toBe(l.number);
    expect(rs[1].closest.find((c) => c.licence.licenceNumber === l.number && c.score === 1)).toBeUndefined();
  });

  tc({ id: "CT-FL4-04", req: ["NFR-16", "FR-14"], level: "Component", technique: "Equivalence partitioning", title: "the word forms of names are stored rows: switched off, the old answer comes back; a new row works with no change to the program", input: "on a second database with the same page: (1) the row 'agencies' switched off, then \"Mumtaz Agency\" alone; (2) the row on again and a new row: 'agy' counts as 'agency', then \"Mumtaz Agy\" alone", expected: "(1) no licence matched, closest names listed (the answer of the live test); (2) not confirmed, naming \"Mumtaz Agencies\"" }, async (t) => {
    const d = await freshDb();
    const admin = await makeAccount(d, "admin");
    const first = licencesOnPage(1)[0].number;
    await importOfficialFiles(d, { actor: asActor(admin), files: [{ name: "licence-list-page-001.html", bytes: bytes(syntheticPage(1, (l) => (l.number === first ? { ...l, title: "Mumtaz Agencies" } : l))) }], collectionDate: "2026-12-01", today: TODAY });
    await d.exec("update word_rule set active = false where kind = 'name_form' and word = 'agencies'");
    const off = await checkOffer(d, "visitor", offer({ agentName: "Mumtaz Agency" }), TODAY);
    await d.exec("update word_rule set active = true where kind = 'name_form' and word = 'agencies'; insert into word_rule (kind, language, word, stands_for, note) values ('name_form', 'any', 'agy', 'agency', 'test')");
    const on = await checkOffer(d, "visitor", offer({ agentName: "Mumtaz Agy" }), TODAY);
    await d.close();
    t.actual(`(1) ${off.verdict?.label}; ${agentCodes(off).join(", ")} | (2) ${on.verdict?.label}; ${agentCodes(on).join(", ")}`);
    expect(agentCodes(off)).toEqual(["closest.listed", "agent.no_licence"]);
    expect(agentCodes(on)).toEqual(["copycat.not_confirmed"]);
  });

  tc({ id: "CT-FL4-05", req: ["FR-12", "FR-15"], level: "Component", technique: "Equivalence partitioning", title: "a licence number written zone first is found in the stored list, with the stored zones of the database", input: "for the first five licences of the page: the number written as \"ZONE number\", \"ZONE/number\", \"ZONE-000number\" and \"<zone city>/number\" where the zone has a stored city name", expected: "every form finds the licence by its number" }, async (t) => {
    const zones = await db.query<{ code: string; name: string | null }>("select code, name from zone");
    let tried = 0, found = 0;
    const missed: string[] = [];
    for (const l of licencesOnPage(1).slice(0, 5)) {
      const city = zones.find((z) => z.code === l.zone)?.name;
      for (const text of [`${l.zone} ${l.number}`, `${l.zone}/${l.number}`, `${l.zone}-000${l.number}`, ...(city ? [`${city}/${l.number}`] : [])]) {
        tried++;
        const r = await checkOffer(db, "visitor", offer({ licenceNumber: text }), TODAY);
        if (r.matched?.by === "number" && r.matched.licence.licenceNumber === l.number && r.matched.licence.zoneCode === l.zone) found++; else missed.push(text);
      }
    }
    t.actual(`${found} of ${tried} found${missed.length ? `; not found: ${missed.join(", ")}` : ""}`);
    expect(found).toBe(tried);
    expect(tried).toBeGreaterThanOrEqual(15);
  });
});

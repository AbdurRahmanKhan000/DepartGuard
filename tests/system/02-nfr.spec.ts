/** Non-functional requirements measured through the real screens in a browser. Runs after the acceptance tests, on the same database. */
import { expect, test } from "@playwright/test";
import { E2E } from "../support/e2eAccounts";
import { check, licenceCount, shot, signIn, signOut, upload } from "../support/e2e";
import { goodPage, invalidFiles } from "../support/fixtureSet";
import { licencesOnPage } from "../support/syntheticPages";
import { ptc } from "../support/ptc";

test.describe.configure({ mode: "serial" });
test.setTimeout(900_000);

ptc({ id: "NS-08", req: ["NFR-08", "FR-07"], level: "NFR", technique: "Equivalence partitioning", title: "the set of 20 invalid files through the upload screen", input: "admin chooses the 20 invalid files and one good page (licence-list-page-011.html) and uploads them in one action", expected: "20 lines marked Rejected, each with its reason and the words that the file can be corrected and uploaded again; the good page imported; the screen keeps working; exactly 50 licences more stored; failures = 0" }, async ({ page, t }) => {
  await signIn(page, E2E.admin);
  const before = await licenceCount(page);
  const bad = invalidFiles();
  const r = await upload(page, [...bad.map((b) => b.file), goodPage(11)]);
  let failures = 0;
  bad.forEach((b, i) => { const s = r.summaries[i]; if (s.outcome !== "rejected" || !b.reason.test(s.text) || !s.text.includes("upload it again")) failures++; });
  await shot(page, "21-twenty-invalid-files-rejected");
  await expect(page.locator("#files")).toBeEnabled();
  const after = await licenceCount(page);
  t.actual(`${r.summaries.filter((s) => s.outcome === "rejected").length} rejected with reason and retry words; good page: ${r.summaries[20].outcome}, added ${r.summaries[20].added}; licences ${before} -> ${after}; failures ${failures}`);
  expect(failures).toBe(0);
  expect(r.summaries[20].outcome).toBe("accepted");
  expect(after - before).toBe(50);
});

ptc({ id: "NS-10", req: ["NFR-10", "FR-02"], level: "NFR", technique: "Performance measurement", title: "110 page files imported in one action through the upload screen", input: "admin chooses 110 synthetic page files (pages 12 to 121, 50 licences each) and presses Upload and import once", expected: "110 summary lines, all imported, within 5 minutes (300 seconds) from the press to the end of the import" }, async ({ page, t }) => {
  await signIn(page, E2E.admin);
  const files = Array.from({ length: 110 }, (_, i) => goodPage(12 + i));
  const started = Date.now();
  const r = await upload(page, files);
  const wall = (Date.now() - started) / 1000;
  await shot(page, "22-import-of-110-files");
  const added = r.summaries.reduce((n, s) => n + s.added, 0);
  t.actual(`${r.summaries.filter((s) => s.outcome === "accepted").length} of 110 imported, ${added} licences added; the screen reports ${r.seconds} seconds; ${wall.toFixed(1)} seconds measured by the test including choosing the files`);
  expect(r.summaries).toHaveLength(110);
  expect(r.summaries.every((s) => s.outcome === "accepted")).toBe(true);
  expect(added).toBe(5500);
  expect(r.seconds).toBeLessThan(300);
});

ptc({ id: "NS-01", req: ["NFR-01", "NFR-09"], level: "NFR", technique: "Performance measurement", title: "100 checks on typed details through the screen, with more than 6,000 licences stored", input: "visitor; 100 offers typed into the form: 25 by licence number with name, phone and city; 25 by exact name with phone and city; 25 by a name with one letter changed and a wrong phone and city; 25 by a name not on the list. Time measured from pressing Check this offer until the result is on the screen", expected: "at least 95 of the 100 results within 3 seconds; more than 6,000 licences stored" }, async ({ page, t }) => {
  await signIn(page, E2E.admin);
  const stored = await licenceCount(page);
  await signOut(page);
  const sample = Array.from({ length: 25 }, (_, i) => licencesOnPage(12 + i * 4)[i * 2]);
  const offers = [
    ...sample.map((l) => ({ licenceNumber: `${l.number}/${l.zone}`, agentName: l.title, phone: l.phones[0] ?? "0300-0000000", officeCity: l.city || "Quetta" })),
    ...sample.map((l) => ({ agentName: l.title, phone: l.phones[0] ?? "0300-0000000", officeCity: l.city || "Quetta" })),
    ...sample.map((l) => ({ agentName: l.title.slice(0, 4) + "x" + l.title.slice(5), phone: "0300-5550000", officeCity: "Quetta" })),
    ...sample.map((_, i) => ({ agentName: `Unlisted Venture Number ${i} Holdings`, phone: "0300-5550000", officeCity: "Quetta" })),
  ];
  const times: number[] = [];
  const server: number[] = [];
  for (const o of offers) {
    const r = await check(page, o);
    times.push(r.ms);
    server.push(Number(await page.getByTestId("result").getAttribute("data-took-ms")));
  }
  const sorted = [...times].sort((a, b) => a - b);
  const s2 = [...server].sort((a, b) => a - b);
  const within = times.filter((x) => x <= 3000).length;
  t.actual(`${stored} licences stored; ${within} of 100 within 3 seconds; on screen: fastest ${sorted[0]} ms, middle ${sorted[49]} ms, 95th ${sorted[94]} ms, slowest ${sorted[99]} ms; of which on the server: middle ${s2[49]} ms, slowest ${s2[99]} ms`);
  expect(stored).toBeGreaterThanOrEqual(6000);
  expect(within).toBeGreaterThanOrEqual(95);
});

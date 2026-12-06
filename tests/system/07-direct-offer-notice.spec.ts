/**
 * Defect D-12 (found by the owner on the live site): "Direct from the employer" was chosen while an agent
 * name and a permission number were typed. The details were left unchecked without a word (FR-76 leaves the
 * agent and permission checks out of a direct offer) and the result read "No red flags found".
 */
import { expect, test } from "@playwright/test";
import { check, shot, verdict } from "../support/e2e";
import { ptc } from "../support/ptc";

const FORBIDDEN = /\b(safe|safely|guarantee\w*|fraud\w*|scam\w*|criminal\w*|cheat\w*)\b/i;

test.describe("A direct offer with agent details typed says that they were not checked (FR-76)", () => {
  ptc({ id: "ST-12", req: ["FR-76", "FR-31", "FR-11"], level: "System", technique: "Use-case / scenario", title: "direct offer with an agent name and a permission number typed: the result says at the top that they were not checked", input: `visitor; agent name "Brightway Pearl Consultancy" (invented), permission number 7700001, Qatar, Cook, Rs 9,200 to a bank account in the company's name, district Peshawar, kind: direct from the employer; then the same without the agent name and permission number; then the first again with kind: through an agent`, expected: `first: "No red flags found", and inside the same banner the notice "Not checked: the agent name and permission number you typed", saying the offer was marked as direct and to check again as "Through an agent"; "No official list was used for this check" is still shown; second: no notice; third: no notice, and the agent name and the permission number are checked` }, async ({ page, t }) => {
    const money = { destinationCountry: "Qatar", jobTitle: "Cook", amountAsked: "9200", paymentRoute: "Bank account in the company's name", district: "Peshawar" };
    const typed = { ...money, agentName: "Brightway Pearl Consultancy", permissionNumber: "7700001" };
    const banner = page.getByTestId("verdict");
    const notice = banner.getByTestId("direct-notice");

    const first = await check(page, { ...typed, offerType: "direct" });
    const a = await verdict(page);
    await expect(notice).toBeVisible();
    const noticeText = (await notice.innerText()).replace(/\s+/g, " ").trim();
    const bannerText = (await banner.innerText()).replace(/\s+/g, " ").trim();
    const noSources = await page.getByTestId("no-sources").count();
    const codeOnBanner = await banner.getAttribute("data-notice");
    const resultText = (await page.getByTestId("result").innerText()).replace(/\s+/g, " ");
    // The notice is on the first screenful, without scrolling down the result.
    const top = await notice.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
    await shot(page, "41-result-direct-offer-with-agent-details-typed");

    const second = await check(page, { ...money, offerType: "direct" });
    const b = await verdict(page);
    const noticeSecond = await notice.count();

    const third = await check(page, typed); // through an agent
    const c = await verdict(page);
    const noticeThird = await page.getByTestId("direct-notice").count();

    t.actual(`first: ${a.label}; banner reads: ${bannerText}; "no official list used" shown: ${noSources === 1}; notice ${Math.round(top)} px from the top of the page || second: ${b.label}, notices ${noticeSecond} || third (through an agent): ${c.label}, notices ${noticeThird}, checks made: ${third.codes.filter((x) => /^(name|closest|copycat|agent|permission)\./.test(x)).join(", ")}`);

    expect(a).toMatchObject({ level: "no_red_flags", label: "No red flags found", points: 0 });
    expect(codeOnBanner).toBe("direct.details_not_checked");
    expect(await banner.getAttribute("data-notice")).toBe(""); // the third result is on the screen now: its banner carries no notice
    expect(noticeText).toBe(`Not checked: the agent name and permission number you typed You typed an agent name and a permission number, but you marked this offer as direct from the employer, so those details were not checked against the Bureau's lists. If any person or office in Pakistan is arranging this job for you or asking you for money, check the offer again and choose "Through an agent".`);
    expect(bannerText.indexOf("No red flags found")).toBeLessThan(bannerText.indexOf("Not checked:"));
    expect(bannerText.indexOf("Not checked:")).toBeLessThan(bannerText.indexOf("The checks that could be made raised no red flag"));
    expect(first.codes.slice(0, 2)).toEqual(["direct.agent_checks_not_applied", "direct.details_not_checked"]);
    expect(first.codes.filter((x) => /^(number|closest|name|copycat|status|compare|agent|permission)\./.test(x))).toEqual([]);
    expect(noSources).toBe(1);
    expect(top).toBeLessThan(900);
    expect(FORBIDDEN.test(resultText)).toBe(false);

    expect(b.level).toBe("no_red_flags");
    expect(noticeSecond).toBe(0);
    expect(second.codes).not.toContain("direct.details_not_checked");

    expect(noticeThird).toBe(0);
    expect(third.codes).not.toContain("direct.agent_checks_not_applied");
    expect(third.codes.some((x) => /^(name|closest|copycat|agent)\./.test(x))).toBe(true);
    expect(third.codes.some((x) => x.startsWith("permission."))).toBe(true);
  });
});

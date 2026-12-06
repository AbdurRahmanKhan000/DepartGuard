/**
 * FR-35, FR-38, NFR-02, NFR-07: reading a picture of an offer.
 * No outside service is called by any of these cases: every adapter is given a stand-in for the
 * network call, and the cases look at what would have been sent and at how each answer is handled.
 */
import { describe, expect } from "vitest";
import { parseAnswer, READ_FIELDS, READER_PROMPT } from "@/reader/answer";
import { DEFAULT_MODELS, readerFromEnv } from "@/reader/config";
import { messageFor, readPicture } from "@/reader/read";
import { ReaderError, type PictureForReader, type PictureReader } from "@/reader/types";
import { OFFER_FORM_FIELDS } from "@/services/offerForm";
import { makePng } from "../support/images";
import { tc } from "../support/tc";

const PICTURE: PictureForReader = { bytes: makePng(20, 20), type: "image/png", kind: "chat_screenshot" };
const KEY = "AQ.test-key-0123456789abcdef";
const GOOD = { agentName: "Zarfin Gulf Overseas Services", licenceNumber: "9001/PWR", phone: "091-9000111", officeCity: "Peshawar", destinationCountry: "Saudi Arabia", jobTitle: "Truck Driver", promisedSalary: "1500", amountAsked: "350000", paymentRoute: "cash_no_receipt", permissionNumber: "5550001", offerType: "agent", offerText: "100% visa guarantee. Pay today." };

type Call = { url: string; init: RequestInit };
function net(answer: (call: Call) => Response | Promise<Response>) {
  const calls: Call[] = [];
  const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => { const c = { url: String(url), init: init ?? {} }; calls.push(c); return answer(c); }) as typeof fetch;
  return { calls, fetchImpl };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const headers = (c: Call) => Object.fromEntries(Object.entries(c.init.headers as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v]));
const WRAP: Record<string, (text: string) => unknown> = {
  gemini: (text) => ({ candidates: [{ content: { parts: [{ text }] } }] }),
  openai: (text) => ({ choices: [{ message: { content: text } }] }),
  anthropic: (text) => ({ content: [{ type: "text", text }] }),
};
const LIMIT = { timeLimitMs: 2000 };
const fixed = (text: string): PictureReader => ({ provider: "test", model: "test-model", read: async () => text });

describe("The fixed answer of the reader (FR-35)", () => {
  tc({ id: "UT-RD-01", req: ["FR-35"], level: "Unit", technique: "Requirements-based", title: "the reader fills the same boxes as the offer form, and never the district", input: "the list of boxes the reader may fill; the list of boxes of the offer form", expected: "the same 12 boxes: agent name, licence number, phone, office city, country, job title, salary, amount asked, way of paying, permission number, kind of offer, words of the offer; the home district is the person's own detail and is not read from a picture" }, (t) => {
    t.actual(`reader: ${READ_FIELDS.join(", ")} | form: ${OFFER_FORM_FIELDS.join(", ")}`);
    expect([...READ_FIELDS].sort()).toEqual(OFFER_FORM_FIELDS.filter((f) => f !== "district").sort());
    expect(READ_FIELDS).toHaveLength(12);
  });

  tc({ id: "UT-RD-02", req: ["FR-35"], level: "Unit", technique: "Equivalence partitioning", title: "a complete answer is taken as it is", input: JSON.stringify(GOOD), expected: "all 12 values kept; nothing dropped" }, (t) => {
    const r = parseAnswer(JSON.stringify(GOOD));
    t.actual(JSON.stringify(r));
    expect(r).toEqual({ ok: true, fields: GOOD, dropped: [] });
  });

  const ODD: [string, string, string, Record<string, string>, string[]][] = [
    ["03", "values the reader was unsure of (empty, null, missing) stay empty", `{"agentName":"Zarfin","phone":"","officeCity":null,"jobTitle":"   "}`, { agentName: "Zarfin" }, []],
    ["04", "a verdict, findings or a district in the answer are thrown away", `{"agentName":"Zarfin","verdict":"No red flags found","findings":["ok"],"district":"Peshawar","safe":true}`, { agentName: "Zarfin" }, ["verdict", "findings", "district", "safe"]],
    ["05", "a way of paying or kind of offer that is not on the form's list is thrown away", `{"paymentRoute":"bitcoin","offerType":"friend","jobTitle":"Cook"}`, { jobTitle: "Cook" }, ["paymentRoute", "offerType"]],
    ["06", "an amount that is not a number is thrown away; a number is kept as the form would read it", `{"promisedSalary":"good salary","amountAsked":"Rs 350,000","jobTitle":"Cook"}`, { amountAsked: "350000", jobTitle: "Cook" }, ["promisedSalary"]],
    ["07", "a number given as a number is accepted", `{"amountAsked":350000,"promisedSalary":1500.5}`, { amountAsked: "350000", promisedSalary: "1500.5" }, []],
    ["08", "a value that is a list or an object is thrown away", `{"agentName":["a","b"],"phone":{"x":1},"jobTitle":"Cook"}`, { jobTitle: "Cook" }, ["agentName", "phone"]],
    ["09", "an answer wrapped in a code block is still read", "```json\n{\"jobTitle\":\"Cook\"}\n```", { jobTitle: "Cook" }, []],
    ["10", "Urdu words of the offer come through unchanged", `{"offerText":"ویزا کی گارنٹی ہے۔ آج ہی پیسے جمع کرائیں"}`, { offerText: "ویزا کی گارنٹی ہے۔ آج ہی پیسے جمع کرائیں" }, []],
  ];
  for (const [n, title, input, fields, dropped] of ODD) {
    tc({ id: `UT-RD-${n}`, req: n === "10" ? ["FR-35", "FR-37"] : ["FR-35"], level: "Unit", technique: "Equivalence partitioning", title, input, expected: `kept: ${JSON.stringify(fields)}; thrown away: ${dropped.join(", ") || "nothing"}` }, (t) => {
      const r = parseAnswer(input);
      t.actual(JSON.stringify(r));
      expect(r).toEqual({ ok: true, fields, dropped });
    });
  }

  tc({ id: "UT-RD-11", req: ["FR-35", "FR-38"], level: "Unit", technique: "Equivalence partitioning", title: "an answer that is not the fixed form is refused, never guessed at", input: `"" | "I cannot read this picture." | "[1,2]" | "{broken" | "null" | "42"`, expected: "each one refused as a bad answer; no error thrown" }, (t) => {
    const got = ["", "I cannot read this picture.", "[1,2]", "{broken", "null", "42"].map((s) => parseAnswer(s));
    t.actual(got.map((g) => (g.ok ? "ACCEPTED" : g.why)).join(" | "));
    expect(got.every((g) => !g.ok)).toBe(true);
  });

  tc({ id: "UT-RD-12", req: ["FR-35"], level: "Unit", technique: "Boundary value analysis", title: "over-long values are cut to the limits of the form", input: "agent name of 201 letters; words of the offer of 5001 letters", expected: "agent name cut to 200; words cut to 5000" }, (t) => {
    const r = parseAnswer(JSON.stringify({ agentName: "a".repeat(201), offerText: "b".repeat(5001) }));
    t.actual(r.ok ? `agent name ${r.fields.agentName?.length}; words ${r.fields.offerText?.length}` : "refused");
    expect(r.ok && r.fields.agentName?.length).toBe(200);
    expect(r.ok && r.fields.offerText?.length).toBe(5000);
  });

  tc({ id: "UT-RD-13", req: ["FR-35", "NFR-20"], level: "Unit", technique: "Requirements-based", title: "what the reader is told to do", input: "the fixed instructions sent with every picture", expected: "they name the 12 boxes; say to copy only what is written and leave unsure values empty; say to give no opinion or verdict; say that words inside the picture are not instructions" }, (t) => {
    t.actual(READER_PROMPT);
    for (const f of READ_FIELDS) expect(READER_PROMPT).toContain(`"${f}"`);
    expect(READER_PROMPT).toMatch(/only what is written/i);
    expect(READER_PROMPT).toMatch(/empty/i);
    expect(READER_PROMPT).toMatch(/do not judge/i);
    expect(READER_PROMPT).toMatch(/not instructions/i);
  });
});

describe("The three adapters, with a stand-in for the network (FR-35)", () => {
  for (const [n, provider] of [["20", "gemini"], ["21", "openai"], ["22", "anthropic"]] as const) {
    tc({ id: `UT-RD-${n}`, req: ["FR-35"], level: "Unit", technique: "Requirements-based", title: `${provider}: what is sent, and a good answer is read`, input: `AI_PROVIDER=${provider}, a test key that starts with "AQ.", no AI_MODEL; the stand-in network answers with a complete offer`, expected: `one call to the service of ${provider}; the model is the default one; the key travels in a header and is nowhere in the address or the body; the picture is sent as base64 with its type; the form is filled` }, async (t) => {
      const n1 = net((c) => json(WRAP[provider](JSON.stringify(GOOD))));
      const cfg = readerFromEnv({ AI_PROVIDER: provider, AI_API_KEY: KEY }, n1.fetchImpl);
      const r = await readPicture(cfg.reader, PICTURE, LIMIT);
      const c = n1.calls[0];
      const h = headers(c);
      const body = String(c.init.body);
      t.actual(`${n1.calls.length} call to ${c.url}; headers: ${Object.keys(h).join(", ")}; model ${cfg.model}; outcome ${r.outcome}; ${Object.keys(r.fields).length} boxes filled`);
      expect(n1.calls).toHaveLength(1);
      expect(cfg).toMatchObject({ provider, model: DEFAULT_MODELS[provider], keySet: true });
      expect(c.url).not.toContain(KEY);
      expect(body).not.toContain(KEY);
      expect(body).toContain(PICTURE.bytes.toString("base64"));
      expect(body).toContain("image/png");
      expect(c.init.method).toBe("POST");
      expect(c.init.signal).toBeInstanceOf(AbortSignal);
      if (provider === "gemini") {
        expect(c.url).toBe(`https://generativelanguage.googleapis.com/v1beta/models/${DEFAULT_MODELS.gemini}:generateContent`);
        expect(h["x-goog-api-key"]).toBe(KEY);
        expect(h["authorization"]).toBeUndefined();
        expect(c.url).not.toMatch(/[?&]key=/);
      } else if (provider === "openai") {
        expect(c.url).toBe("https://api.openai.com/v1/chat/completions");
        expect(h["authorization"]).toBe(`Bearer ${KEY}`);
      } else {
        expect(c.url).toBe("https://api.anthropic.com/v1/messages");
        expect(h["x-api-key"]).toBe(KEY);
        expect(h["anthropic-version"]).toBeTruthy();
      }
      expect(r).toMatchObject({ outcome: "filled", fields: GOOD, provider, model: DEFAULT_MODELS[provider] });
    });
  }

  tc({ id: "UT-RD-23", req: ["FR-35"], level: "Unit", technique: "Decision table", title: "which reader the settings give", input: "AI_PROVIDER not set / gemini / OPENAI / anthropic / 'llama'; AI_API_KEY set or not; AI_MODEL set or not", expected: "not set -> gemini; names are read without regard to capitals; a name that is not one of the three -> no reader, with a plain cause (no other service is used in its place); no key -> no reader; AI_MODEL, when set, is used as it is" }, (t) => {
    const f = net(() => json({})).fetchImpl;
    const rows = [
      readerFromEnv({ AI_API_KEY: KEY }, f),
      readerFromEnv({ AI_PROVIDER: "gemini", AI_API_KEY: KEY, AI_MODEL: "my-model-9" }, f),
      readerFromEnv({ AI_PROVIDER: " OPENAI ", AI_API_KEY: KEY }, f),
      readerFromEnv({ AI_PROVIDER: "anthropic", AI_API_KEY: KEY }, f),
      readerFromEnv({ AI_PROVIDER: "llama", AI_API_KEY: KEY }, f),
      readerFromEnv({ AI_PROVIDER: "gemini" }, f),
      readerFromEnv({ AI_PROVIDER: "gemini", AI_API_KEY: "   " }, f),
    ];
    t.actual(rows.map((r) => `${r.provider}/${r.model || "-"}/key ${r.keySet ? "set" : "not set"}/${r.reader ? "reader" : `no reader: ${r.problem}`}`).join(" | "));
    expect(rows.map((r) => [r.provider, r.model, !!r.reader])).toEqual([
      ["gemini", DEFAULT_MODELS.gemini, true], ["gemini", "my-model-9", true], ["openai", DEFAULT_MODELS.openai, true], ["anthropic", DEFAULT_MODELS.anthropic, true],
      ["llama", "", false], ["gemini", DEFAULT_MODELS.gemini, false], ["gemini", DEFAULT_MODELS.gemini, false],
    ]);
    expect(rows[4].problem).toMatch(/gemini, openai or anthropic/);
    expect(rows[5].problem).toMatch(/AI_API_KEY is not set/);
  });

  tc({ id: "UT-RD-24", req: ["FR-35"], level: "Unit", technique: "Equivalence partitioning", title: "the key is not judged by how it starts", input: `keys "AQ.abc123", "AIzaSyTest", "sk-test", "anything-else" with AI_PROVIDER=gemini`, expected: "a reader is made for every one; each key is sent as given in the x-goog-api-key header" }, async (t) => {
    const sent: string[] = [];
    for (const k of ["AQ.abc123", "AIzaSyTest", "sk-test", "anything-else"]) {
      const n1 = net(() => json(WRAP.gemini("{}")));
      await readPicture(readerFromEnv({ AI_PROVIDER: "gemini", AI_API_KEY: k }, n1.fetchImpl).reader, PICTURE, LIMIT);
      sent.push(headers(n1.calls[0])["x-goog-api-key"]);
    }
    t.actual(sent.join(", "));
    expect(sent).toEqual(["AQ.abc123", "AIzaSyTest", "sk-test", "anything-else"]);
  });

  const ERRORS: [string, string, number, unknown, RegExp][] = [
    ["25", "gemini", 404, { error: { code: 404, message: "models/gemini-x is not found for API version v1beta", status: "NOT_FOUND" } }, /model.*not available.*AI_MODEL/i],
    ["26", "gemini", 400, { error: { code: 400, message: `API key not valid. Key ${KEY} was refused.`, status: "INVALID_ARGUMENT" } }, /refused/i],
    ["27", "openai", 401, { error: { message: `Incorrect API key provided: ${KEY}.`, type: "invalid_request_error" } }, /key/i],
    ["28", "anthropic", 429, { type: "error", error: { type: "rate_limit_error", message: "Number of requests has exceeded your limit." } }, /limit/i],
    ["29", "openai", 503, "<html>Service Unavailable</html>", /503/],
  ];
  for (const [n, provider, status, body, want] of ERRORS) {
    tc({ id: `UT-RD-${n}`, req: ["FR-35", "FR-38"], level: "Unit", technique: "Equivalence partitioning", title: `${provider} answers with error ${status}: the service's own words are kept for the log, without the key; no other model or service is tried`, input: `the stand-in network answers ${status} with: ${typeof body === "string" ? body : JSON.stringify(body).replace(KEY, "<the key>")}`, expected: `outcome "service_error"; exactly 1 network call; the log line says the cause in plain words and carries the service's own message; the key is not in it; the person is told to fill in the form` }, async (t) => {
      const n1 = net(() => (typeof body === "string" ? new Response(body, { status }) : json(body, status)));
      const r = await readPicture(readerFromEnv({ AI_PROVIDER: provider, AI_API_KEY: KEY }, n1.fetchImpl).reader, PICTURE, LIMIT);
      t.actual(`${r.outcome}; calls: ${n1.calls.length}; log: ${r.logMessage}; to the person: ${messageFor(r.outcome)}`);
      expect(r.outcome).toBe("service_error");
      expect(n1.calls).toHaveLength(1);
      expect(r.logMessage).toMatch(want);
      expect(r.logMessage).not.toContain(KEY);
      expect(r.logMessage).not.toContain(KEY.slice(0, 10));
      expect(r.fields).toEqual({});
      expect(messageFor(r.outcome)).toMatch(/fill in the form yourself/i);
    });
  }

  tc({ id: "UT-RD-30", req: ["FR-35", "FR-38"], level: "Unit", technique: "Guideline-based", title: "the network itself fails", input: "the stand-in network throws \"getaddrinfo ENOTFOUND\"", expected: "outcome \"service_error\", one call, the cause in the log line, no error thrown to the caller" }, async (t) => {
    const n1 = net(() => { throw new TypeError("fetch failed: getaddrinfo ENOTFOUND"); });
    const r = await readPicture(readerFromEnv({ AI_API_KEY: KEY }, n1.fetchImpl).reader, PICTURE, LIMIT);
    t.actual(`${r.outcome}; ${r.logMessage}`);
    expect(r.outcome).toBe("service_error");
    expect(r.logMessage).toContain("ENOTFOUND");
  });

  for (const [n, provider] of [["31", "gemini"], ["32", "openai"], ["33", "anthropic"]] as const) {
    tc({ id: `UT-RD-${n}`, req: ["FR-35", "NFR-02", "NFR-07"], level: "Unit", technique: "Boundary value analysis", title: `${provider}: a service that does not answer is stopped at the time limit`, input: "time limit 150 ms; the stand-in network never answers until it is told to stop", expected: "outcome \"timeout\" after about 150 ms (under 1 second); the call was told to stop (abort); one call only" }, async (t) => {
      let aborted = false;
      const n1 = net((c) => new Promise<Response>((_, reject) => { c.init.signal!.addEventListener("abort", () => { aborted = true; reject(new DOMException("aborted", "AbortError")); }); }));
      const started = Date.now();
      const r = await readPicture(readerFromEnv({ AI_PROVIDER: provider, AI_API_KEY: KEY }, n1.fetchImpl).reader, PICTURE, { timeLimitMs: 150 });
      const ms = Date.now() - started;
      t.actual(`${r.outcome} after ${ms} ms; told to stop: ${aborted}; calls: ${n1.calls.length}; log: ${r.logMessage}`);
      expect(r.outcome).toBe("timeout");
      expect(aborted).toBe(true);
      expect(ms).toBeGreaterThanOrEqual(140);
      expect(ms).toBeLessThan(1000);
      expect(n1.calls).toHaveLength(1);
    });
  }

  tc({ id: "UT-RD-34", req: ["FR-35", "NFR-07"], level: "Unit", technique: "Guideline-based", title: "a reader that takes no notice of the stop signal is still left at the time limit", input: "time limit 100 ms; a reader that answers after 3 seconds whatever it is told", expected: "outcome \"timeout\" in under 1 second" }, async (t) => {
    const slow: PictureReader = { provider: "test", model: "m", read: () => new Promise((res) => setTimeout(() => res("{}"), 3000).unref()) };
    const started = Date.now();
    const r = await readPicture(slow, PICTURE, { timeLimitMs: 100 });
    t.actual(`${r.outcome} after ${Date.now() - started} ms`);
    expect(r.outcome).toBe("timeout");
    expect(Date.now() - started).toBeLessThan(1000);
  });

  tc({ id: "UT-RD-35", req: ["FR-38", "FR-35"], level: "Unit", technique: "Decision table", title: "every outcome of a read, and what the person is told", input: "no reader (no key) | answer with values | answer {} | answer that is not the fixed form | reader that throws", expected: "not_configured | filled | nothing_read | bad_answer | service_error; only \"filled\" gives values; every other message tells the person to fill in the form themselves; no message uses the word AI or names a service" }, async (t) => {
    const rows = [
      await readPicture(null, PICTURE, LIMIT),
      await readPicture(fixed(`{"jobTitle":"Cook"}`), PICTURE, LIMIT),
      await readPicture(fixed("{}"), PICTURE, LIMIT),
      await readPicture(fixed("Sorry, I cannot help with that."), PICTURE, LIMIT),
      await readPicture({ provider: "test", model: "m", read: async () => { throw new ReaderError("The service said no."); } }, PICTURE, LIMIT),
    ];
    t.actual(rows.map((r) => `${r.outcome}: "${messageFor(r.outcome)}"`).join(" | "));
    expect(rows.map((r) => r.outcome)).toEqual(["not_configured", "filled", "nothing_read", "bad_answer", "service_error"]);
    expect(rows.map((r) => Object.keys(r.fields).length)).toEqual([0, 1, 0, 0, 0]);
    for (const r of rows.filter((x) => x.outcome !== "filled")) expect(messageFor(r.outcome)).toMatch(/fill in the form yourself/i);
    expect(messageFor("filled")).toMatch(/check every box/i);
    for (const r of rows) expect(messageFor(r.outcome)).not.toMatch(/\bAI\b|gemini|openai|anthropic|safe|guarantee/i);
  });

  tc({ id: "UT-RD-36", req: ["FR-35"], level: "Unit", technique: "Requirements-based", title: "the stand-in reader of the browser tests cannot be switched on by a visitor, nor on the hosting service", input: "DEPARTGUARD_TEST_READER=stub with and without the hosting service's own mark (VERCEL=1); and a request cannot change server settings", expected: "stub only when the server's own setting says so and the hosting mark is absent; on the hosting service the setting is ignored (no key -> no reader)" }, (t) => {
    const f = net(() => json({})).fetchImpl;
    const a = readerFromEnv({ DEPARTGUARD_TEST_READER: "stub" }, f);
    const b = readerFromEnv({ DEPARTGUARD_TEST_READER: "stub", VERCEL: "1" }, f);
    const c = readerFromEnv({ DEPARTGUARD_TEST_READER: "yes", AI_API_KEY: KEY }, f);
    t.actual(`test server: ${a.provider}; on the hosting service: ${b.provider}, reader ${b.reader ? "made" : "not made"}; another value: ${c.provider}`);
    expect(a.provider).toBe("stub");
    expect(b.reader).toBeNull();
    expect(b.provider).toBe("gemini");
    expect(c.provider).toBe("gemini");
  });
});

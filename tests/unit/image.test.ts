/** FR-34, NFR-08: the kind of an uploaded file is read from its own bytes; a file that is not an acceptable picture gets a clear message. */
import { describe, expect } from "vitest";
import { checkUpload, inspectPicture, UPLOAD_KINDS, UPLOAD_KIND_LABELS } from "@/domain/image";
import { invalidFiles, JPEG_16x12, JPEG_PROGRESSIVE_16x12, makePng, WEBP_EXTENDED_16x12, WEBP_LOSSLESS_16x12, WEBP_LOSSY_16x12 } from "../support/images";
import { SHIPPED_UPLOAD_SETTINGS } from "../support/phrases";
import { tc } from "../support/tc";

const LIMITS = { maxBytes: SHIPPED_UPLOAD_SETTINGS["upload.max_bytes"], maxSidePx: SHIPPED_UPLOAD_SETTINGS["upload.max_side_px"] };
const say = (r: ReturnType<typeof checkUpload>) => (r.ok ? `accepted: ${r.type}, ${r.width} x ${r.height}` : `refused (${r.problem}): ${r.message}`);

describe("Kind of picture, read from the file itself (FR-34, NFR-08)", () => {
  const GOOD: [string, string, Buffer, string, number, number][] = [
    ["01", "a PNG picture", makePng(40, 30), "image/png", 40, 30],
    ["02", "a JPEG picture", JPEG_16x12, "image/jpeg", 16, 12],
    ["03", "a JPEG picture saved the progressive way", JPEG_PROGRESSIVE_16x12, "image/jpeg", 16, 12],
    ["04", "a WebP picture (lossy)", WEBP_LOSSY_16x12, "image/webp", 16, 12],
    ["05", "a WebP picture (lossless)", WEBP_LOSSLESS_16x12, "image/webp", 16, 12],
    ["06", "a WebP picture (extended form, with camera notes)", WEBP_EXTENDED_16x12, "image/webp", 16, 12],
    ["07", "a PNG picture that carries a text note", makePng(40, 30, { note: "hello" }), "image/png", 40, 30],
  ];
  for (const [n, name, bytes, type, w, h] of GOOD) {
    tc({ id: `UT-IMG-${n}`, req: ["FR-34"], level: "Unit", technique: "Equivalence partitioning", title: `${name} is accepted`, input: `${name}, ${bytes.length} bytes, made in the test`, expected: `accepted as ${type}, ${w} x ${h}` }, (t) => {
      const r = checkUpload(bytes, "advertisement", LIMITS);
      t.actual(say(r));
      expect(r).toEqual({ ok: true, type, width: w, height: h });
    });
  }

  tc({ id: "UT-IMG-08", req: ["FR-34", "NFR-08"], level: "Unit", technique: "Equivalence partitioning", title: "the name of the file and what the browser says are not used", input: "the same bytes of a text file; the check gets the bytes only", expected: "the check has no input for a file name or a stated type; the text file is refused as not a picture" }, (t) => {
    const r = checkUpload(Buffer.from("just some words"), "advertisement", LIMITS);
    t.actual(`${say(r)}; inputs of the check: ${checkUpload.length} (bytes, kind of upload, limits)`);
    expect(r.ok).toBe(false);
    expect(checkUpload.length).toBe(3);
  });

  const files = invalidFiles(LIMITS.maxBytes, LIMITS.maxSidePx);
  tc({ id: "UT-IMG-09", req: ["NFR-08", "FR-34"], level: "Unit", technique: "Equivalence partitioning", title: `${files.length} files that are not an acceptable picture: every one is refused with a clear message, none makes an error`, input: files.map((f) => f.name).join("; "), expected: `${files.length} of ${files.length} refused, each for the right cause, each with a message that says what is wrong and what to do; 0 errors thrown` }, (t) => {
    const out: string[] = [];
    let thrown = 0, right = 0;
    for (const f of files) {
      try {
        const r = checkUpload(f.bytes, "chat_screenshot", LIMITS);
        const ok = !r.ok && r.problem === f.why && r.message.length > 30 && /fill in the form yourself/.test(r.message);
        if (ok) right++;
        out.push(`${f.name}: ${r.ok ? "ACCEPTED" : r.problem}${ok ? "" : " (WRONG)"}`);
      } catch (e) { thrown++; out.push(`${f.name}: ERROR ${String(e)}`); }
    }
    t.actual(`${right} of ${files.length} refused for the right cause; errors thrown: ${thrown}. ${out.join("; ")}`);
    expect(files.length).toBeGreaterThanOrEqual(20);
    expect(thrown).toBe(0);
    expect(right).toBe(files.length);
  });

  tc({ id: "UT-IMG-10", req: ["FR-34"], level: "Unit", technique: "Boundary value analysis", title: "size limit: one byte under, at, and one byte over", input: `a real PNG padded to ${LIMITS.maxBytes - 1}, ${LIMITS.maxBytes} and ${LIMITS.maxBytes + 1} bytes (limit ${LIMITS.maxBytes})`, expected: "accepted, accepted, refused as too large with the size and the limit in the message" }, (t) => {
    const base = makePng(8, 8);
    const sized = (n: number) => { const pad = n - base.length - 12; const c = makePng(8, 8, { note: "x".repeat(pad - 8) }); return c; };
    const got = [LIMITS.maxBytes - 1, LIMITS.maxBytes, LIMITS.maxBytes + 1].map((n) => { const f = sized(n); return { n: f.length, r: checkUpload(f, "advertisement", LIMITS) }; });
    t.actual(got.map((g) => `${g.n} bytes: ${g.r.ok ? "accepted" : `${g.r.problem} — ${g.r.message}`}`).join(" | "));
    expect(got.map((g) => g.n)).toEqual([LIMITS.maxBytes - 1, LIMITS.maxBytes, LIMITS.maxBytes + 1]);
    expect(got.map((g) => (g.r.ok ? "ok" : g.r.problem))).toEqual(["ok", "ok", "too_large"]);
    expect(got[2].r.ok ? "" : got[2].r.message).toMatch(/4 MB/);
  });

  tc({ id: "UT-IMG-11", req: ["FR-34", "FR-35"], level: "Unit", technique: "Boundary value analysis", title: "longest side: at the limit and one over, for width and for height", input: `PNG ${LIMITS.maxSidePx} x 10, ${LIMITS.maxSidePx + 1} x 10, 10 x ${LIMITS.maxSidePx}, 10 x ${LIMITS.maxSidePx + 1}`, expected: "accepted, refused, accepted, refused (too big, with the measured size)" }, (t) => {
    const M = LIMITS.maxSidePx;
    const got = ([[M, 10], [M + 1, 10], [10, M], [10, M + 1]] as const).map(([w, h]) => checkUpload(makePng(w, h), "contract_photo", LIMITS));
    t.actual(got.map(say).join(" | "));
    expect(got.map((r) => (r.ok ? "ok" : r.problem))).toEqual(["ok", "too_wide", "ok", "too_wide"]);
  });

  tc({ id: "UT-IMG-12", req: ["FR-34"], level: "Unit", technique: "Equivalence partitioning", title: "the three kinds of upload, and a kind that is not one of them", input: `kinds: ${UPLOAD_KINDS.join(", ")}; then "passport", "" and nothing`, expected: "the three kinds are accepted and each has a plain label; the others are refused with a message to choose the kind" }, (t) => {
    const p = makePng(20, 20);
    const good = UPLOAD_KINDS.map((k) => checkUpload(p, k, LIMITS).ok);
    const badKinds = ["passport", "", undefined].map((k) => checkUpload(p, k, LIMITS));
    t.actual(`${UPLOAD_KINDS.map((k) => `${k} = "${UPLOAD_KIND_LABELS[k]}"`).join(", ")}; accepted: ${good.join(", ")}; others: ${badKinds.map(say).join(" | ")}`);
    expect(UPLOAD_KINDS).toEqual(["advertisement", "chat_screenshot", "contract_photo"]);
    expect(good).toEqual([true, true, true]);
    expect(badKinds.every((r) => !r.ok && r.problem === "kind")).toBe(true);
  });

  tc({ id: "UT-IMG-13", req: ["NFR-08"], level: "Unit", technique: "Guideline-based", title: "every cut of a real picture, byte by byte, is refused or accepted, never an error", input: "the PNG, JPEG and three WebP samples, each cut at every length from 0 to its full length, and each with random bytes changed (300 tries)", expected: "no error thrown; no cut-off file is accepted" }, (t) => {
    let tries = 0, thrown = 0, acceptedCut = 0;
    let s = 7;
    const rnd = (n: number) => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s % n; };
    for (const f of [makePng(12, 9), JPEG_16x12, WEBP_LOSSY_16x12, WEBP_LOSSLESS_16x12, WEBP_EXTENDED_16x12]) {
      for (let n = 0; n < f.length; n++) { tries++; try { if (inspectPicture(f.subarray(0, n)).ok) acceptedCut++; } catch { thrown++; } }
      for (let i = 0; i < 300; i++) { tries++; const c = Buffer.from(f); c[rnd(c.length)] = rnd(256); try { inspectPicture(c); } catch { thrown++; } }
    }
    t.actual(`${tries} files tried; errors thrown: ${thrown}; cut-off files accepted: ${acceptedCut}`);
    expect(thrown).toBe(0);
    expect(acceptedCut).toBe(0);
  });
});

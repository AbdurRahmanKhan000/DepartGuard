/**
 * A stand-in reader for the browser tests only. It calls no outside service.
 *
 * It is used only when the server itself was started with DEPARTGUARD_TEST_READER=stub (the test server
 * of Playwright sets it) and never on the hosting service (see config.ts). A visitor cannot set a server
 * setting, so a visitor cannot switch it on.
 *
 * What it answers is written inside the test picture as a text note (PNG "tEXt" chunk):
 *   stub:answer:<JSON>   answers with that text      stub:error    the service refuses
 *   stub:hang            never answers                stub:slow:<ms>:<JSON>  answers after a wait
 * A picture with no note gets the answer {} (nothing could be read).
 */
import { ReaderError, type PictureReader } from "./types";

function note(bytes: Buffer): string | null {
  const at = bytes.indexOf("tEXtComment\0stub:", 0, "latin1");
  if (at < 4) return null;
  const len = bytes.readUInt32BE(at - 4);
  return bytes.subarray(at + 4 + 8, at + 4 + len).toString("latin1");
}

const wait = (ms: number, signal: AbortSignal) => new Promise<void>((resolve, reject) => {
  const timer = setTimeout(resolve, ms);
  signal.addEventListener("abort", () => { clearTimeout(timer); reject(new DOMException("stopped", "AbortError")); });
});

export function stubReader(): PictureReader {
  return {
    provider: "stub", model: "stand-in for tests",
    async read(p, signal) {
      const n = note(p.bytes);
      if (n === null) return "{}";
      if (n.startsWith("stub:answer:")) return n.slice(12);
      if (n.startsWith("stub:error")) throw new ReaderError("The stand-in service answered with error 503. The service had a failure of its own.");
      if (n.startsWith("stub:hang")) { await wait(600_000, signal); return "{}"; }
      const slow = /^stub:slow:(\d+):(.*)$/s.exec(n);
      if (slow) { await wait(Number(slow[1]), signal); return slow[2]; }
      return "{}";
    },
  };
}

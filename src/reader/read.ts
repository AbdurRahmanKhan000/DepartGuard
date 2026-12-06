/** FR-35, FR-38, NFR-07: one read of one picture, with a time limit. Never throws: every failure is an outcome. */
import { parseAnswer, READ_FIELDS, type ReadFields } from "./answer";
import { ReaderError, type PictureForReader, type PictureReader, type ReadOutcome } from "./types";

export type ReadResult = { outcome: ReadOutcome; fields: ReadFields; provider: string; model: string; logMessage: string; tookMs: number };

const MANUAL = "Fill in the form yourself. What you have typed is still there.";
const MESSAGES: Record<ReadOutcome, string> = {
  filled: "The picture was read. Check every box against your picture and correct anything that is wrong. Then tick the box to confirm.",
  nothing_read: `Nothing could be read from this picture. ${MANUAL}`,
  not_configured: `Reading pictures is not available on this site at present. ${MANUAL}`,
  timeout: `Reading the picture took too long, so it was stopped. ${MANUAL}`,
  service_error: `The picture could not be read at present. ${MANUAL}`,
  bad_answer: `The picture could not be read. ${MANUAL}`,
};
/**
 * The line of the admin's record for a read that gave values. It counts the values the service returned, out of
 * the values a picture can give (the boxes of the offer form without the person's own district). It does not
 * count boxes filled in the form: that depends on what the person had typed already, and is told to the person.
 */
export const returnedLine = (n: number): string => `The service returned ${n} of ${READ_FIELDS.length} values. This counts what the service read, not the boxes filled in the form: a box the person had filled in already is not overwritten.`;
/** FR-38: what the person is told. */
export const messageFor = (outcome: ReadOutcome): string => MESSAGES[outcome];

export async function readPicture(reader: PictureReader | null, picture: PictureForReader, opts: { timeLimitMs: number; notConfigured?: string }): Promise<ReadResult> {
  const started = Date.now();
  const done = (outcome: ReadOutcome, logMessage: string, fields: ReadFields = {}): ReadResult => ({ outcome, fields, provider: reader?.provider ?? "none", model: reader?.model ?? "", logMessage, tookMs: Date.now() - started });
  if (!reader) return done("not_configured", opts.notConfigured ?? "No reader is set up.");
  const stop = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<"late">((resolve) => { timer = setTimeout(() => { stop.abort(); resolve("late"); }, opts.timeLimitMs); });
  try {
    const answer = await Promise.race([reader.read(picture, stop.signal), late]);
    if (answer === "late" && stop.signal.aborted) return done("timeout", `No answer within the time limit of ${opts.timeLimitMs} ms. The call was stopped.`);
    const parsed = parseAnswer(answer);
    if (!parsed.ok) return done("bad_answer", parsed.why);
    const n = Object.keys(parsed.fields).length;
    const extra = parsed.dropped.length ? ` Thrown away because not in the fixed form: ${parsed.dropped.map((d) => d.slice(0, 30)).slice(0, 12).join(", ")}.` : "";
    return n === 0 ? done("nothing_read", `The service answered, but no value could be used.${extra}`) : done("filled", `${returnedLine(n)}${extra}`, parsed.fields);
  } catch (e) {
    if (stop.signal.aborted) return done("timeout", `No answer within the time limit of ${opts.timeLimitMs} ms. The call was stopped.`);
    if (e instanceof ReaderError) return done("service_error", e.message);
    return done("service_error", `The reader failed: ${(e instanceof Error ? e.message : String(e)).slice(0, 300)}`);
  } finally { clearTimeout(timer); }
}

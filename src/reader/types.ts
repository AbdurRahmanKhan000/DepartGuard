/**
 * FR-35: reading a picture of an offer with an outside AI service.
 *
 * One interface, three adapters (gemini, openai, anthropic). The reader only copies what is written in
 * the picture into the boxes of the offer form. It never chooses the verdict and never adds a finding:
 * the check itself is made by the rules of the engine from what the person confirmed.
 */
import type { PictureType, UploadKind } from "@/domain/image";

export const PROVIDERS = ["gemini", "openai", "anthropic"] as const;
export type Provider = (typeof PROVIDERS)[number];

export type PictureForReader = { bytes: Buffer; type: PictureType; kind: UploadKind };

/** An adapter: sends the picture and gives back the raw text of the answer. Throws ReaderError when the service refuses. */
export interface PictureReader {
  readonly provider: string;
  readonly model: string;
  read(picture: PictureForReader, signal: AbortSignal): Promise<string>;
}

/** A failure of the outside service, in plain words for the log. Never carries the key. */
export class ReaderError extends Error {}

export type ReadOutcome = "filled" | "nothing_read" | "not_configured" | "timeout" | "service_error" | "bad_answer";

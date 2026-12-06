/**
 * FR-34, NFR-08: what kind of picture a file really is.
 *
 * The kind is read from the first bytes of the file itself, never from its name or from what the browser
 * says. The file is also walked through to its end, so a file that was cut off or changed is refused.
 * Plain code: no library and no outside program.
 */
export type PictureType = "image/jpeg" | "image/png" | "image/webp";
export type PictureProblem = "empty" | "not_picture" | "damaged" | "moving";
export type PictureInfo = { ok: true; type: PictureType; width: number; height: number } | { ok: false; problem: PictureProblem };

const bad = (problem: PictureProblem): PictureInfo => ({ ok: false, problem });
const u32be = (b: Uint8Array, o: number) => ((b[o] << 24) | (b[o + 1] << 16) | (b[o + 2] << 8) | b[o + 3]) >>> 0;
const u32le = (b: Uint8Array, o: number) => ((b[o + 3] << 24) | (b[o + 2] << 16) | (b[o + 1] << 8) | b[o]) >>> 0;
const u16be = (b: Uint8Array, o: number) => (b[o] << 8) | b[o + 1];
const tag = (b: Uint8Array, o: number) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
const startsWith = (b: Uint8Array, sig: number[]) => b.length >= sig.length && sig.every((v, i) => b[i] === v);

let crcTable: Uint32Array | null = null;
function crc32(b: Uint8Array, from: number, to: number): number {
  if (!crcTable) {
    crcTable = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      crcTable[n] = c >>> 0;
    }
  }
  let c = 0xffffffff;
  for (let i = from; i < to; i++) c = crcTable[(c ^ b[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function png(b: Uint8Array): PictureInfo {
  let o = 8, width = 0, height = 0, first = true, hasData = false;
  for (;;) {
    if (o + 12 > b.length) return bad("damaged");
    const len = u32be(b, o), type = tag(b, o + 4), end = o + 12 + len;
    if (end > b.length) return bad("damaged");
    if (u32be(b, end - 4) !== crc32(b, o + 4, end - 4)) return bad("damaged");
    if (first) {
      if (type !== "IHDR" || len !== 13) return bad("damaged");
      width = u32be(b, o + 8); height = u32be(b, o + 12);
      first = false;
    } else if (type === "IDAT") hasData = true;
    else if (type === "IEND") break;
    o = end;
  }
  if (!hasData || width < 1 || height < 1 || width > 0x7fffffff || height > 0x7fffffff) return bad("damaged");
  return { ok: true, type: "image/png", width, height };
}

function jpeg(b: Uint8Array): PictureInfo {
  let o = 2, width = 0, height = 0;
  for (;;) {
    if (o + 4 > b.length || b[o] !== 0xff) return bad("damaged");
    const m = b[o + 1];
    if (m === 0xff) { o++; continue; } // fill byte
    if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { o += 2; continue; }
    if (m === 0xd9) return bad("damaged"); // the end, before any picture data
    const len = u16be(b, o + 2);
    if (len < 2 || o + 2 + len > b.length) return bad("damaged");
    const isFrame = m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;
    if (isFrame) {
      if (len < 8) return bad("damaged");
      height = u16be(b, o + 5); width = u16be(b, o + 7);
    }
    if (m === 0xda) break; // the picture data starts here
    o += 2 + len;
  }
  if (width < 1 || height < 1) return bad("damaged");
  // The file must close with the end mark (a few stray bytes after it are let through).
  let closed = false;
  for (let i = b.length - 2; i >= Math.max(o, b.length - 4098); i--) if (b[i] === 0xff && b[i + 1] === 0xd9) { closed = true; break; }
  return closed ? { ok: true, type: "image/jpeg", width, height } : bad("damaged");
}

function webp(b: Uint8Array): PictureInfo {
  if (b.length < 30 || u32le(b, 4) + 8 > b.length || u32le(b, 4) < 22) return bad("damaged");
  const kind = tag(b, 12), size = u32le(b, 16);
  if (20 + size > b.length) return bad("damaged");
  let width = 0, height = 0;
  if (kind === "VP8 ") {
    if (size < 10 || b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return bad("damaged");
    width = (b[26] | (b[27] << 8)) & 0x3fff; height = (b[28] | (b[29] << 8)) & 0x3fff;
  } else if (kind === "VP8L") {
    if (size < 5 || b[20] !== 0x2f) return bad("damaged");
    const bits = u32le(b, 21);
    width = (bits & 0x3fff) + 1; height = ((bits >>> 14) & 0x3fff) + 1;
  } else if (kind === "VP8X") {
    if (size < 10) return bad("damaged");
    if (b[20] & 0x02) return bad("moving");
    width = (b[24] | (b[25] << 8) | (b[26] << 16)) + 1; height = (b[27] | (b[28] << 8) | (b[29] << 16)) + 1;
    // the picture itself must follow
    let o = 20 + size + (size & 1), found = false;
    while (o + 8 <= b.length) {
      const t = tag(b, o), s = u32le(b, o + 4);
      if (o + 8 + s > b.length) return bad("damaged");
      if (t === "VP8 " || t === "VP8L") found = true;
      o += 8 + s + (s & 1);
    }
    if (!found) return bad("damaged");
  } else return bad("damaged");
  if (width < 1 || height < 1) return bad("damaged");
  return { ok: true, type: "image/webp", width, height };
}

/** What the file is, by its own bytes. */
export function inspectPicture(bytes: Uint8Array): PictureInfo {
  if (bytes.length === 0) return bad("empty");
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return png(bytes);
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return jpeg(bytes);
  if (bytes.length >= 12 && tag(bytes, 0) === "RIFF" && tag(bytes, 8) === "WEBP") return webp(bytes);
  return bad("not_picture");
}

export const UPLOAD_KINDS = ["advertisement", "chat_screenshot", "contract_photo"] as const;
export type UploadKind = (typeof UPLOAD_KINDS)[number];
export const UPLOAD_KIND_LABELS: Record<UploadKind, string> = {
  advertisement: "Advertisement",
  chat_screenshot: "Screenshot of a chat or message",
  contract_photo: "Photo of a contract or letter",
};
export const isUploadKind = (v: unknown): v is UploadKind => typeof v === "string" && (UPLOAD_KINDS as readonly string[]).includes(v);

export type UploadLimits = { maxBytes: number; maxSidePx: number };
export type UploadProblem = PictureProblem | "too_large" | "too_wide" | "kind";
export type UploadCheck = { ok: true; type: PictureType; width: number; height: number } | { ok: false; problem: UploadProblem; message: string };

const mb = (n: number) => `${(n / 1048576).toFixed(n % 1048576 === 0 ? 0 : 1)} MB`;

/** FR-34: is this file acceptable as a picture of an offer? If not, a plain message that says what to do next. */
export function checkUpload(bytes: Uint8Array, kind: unknown, limits: UploadLimits): UploadCheck {
  const no = (problem: UploadProblem, message: string): UploadCheck => ({ ok: false, problem, message });
  if (!isUploadKind(kind)) return no("kind", "Choose what the picture shows: an advertisement, a screenshot of a chat, or a photo of a contract. Then choose the picture again.");
  if (bytes.length === 0) return no("empty", "This file is empty, so there is nothing to read. Choose the picture again, or fill in the form yourself.");
  if (bytes.length > limits.maxBytes) return no("too_large", `This picture is too large (${mb(bytes.length)}). The limit is ${mb(limits.maxBytes)}. Take a screenshot of it or choose a smaller picture, or fill in the form yourself.`);
  const info = inspectPicture(bytes);
  if (!info.ok) {
    if (info.problem === "damaged") return no("damaged", "This picture file is damaged or not complete, so it cannot be opened. Choose it again or take a new picture, or fill in the form yourself.");
    if (info.problem === "moving") return no("moving", "This is a moving picture. Only a still picture can be read. Take a screenshot of it, or fill in the form yourself.");
    return no("not_picture", "This file is not a JPEG, PNG or WebP picture. Choose a picture or take a screenshot, or fill in the form yourself.");
  }
  if (Math.max(info.width, info.height) > limits.maxSidePx) return no("too_wide", `This picture is too big (${info.width} by ${info.height} points). The longest side can be ${limits.maxSidePx} points at most. Take a screenshot of it or choose a smaller picture, or fill in the form yourself.`);
  return info;
}

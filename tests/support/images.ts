/**
 * Pictures for the tests, built in code (no binary file is kept in the project).
 * The PNG is made here with zlib; the small JPEG and WebP samples were made once with an image
 * library (a plain 16 x 12 colour block) and are kept as text.
 */
import { deflateSync } from "node:zlib";

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Uint8Array): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
export const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

/**
 * A real PNG picture of one colour. `note` is written into the file as a text note (a tEXt chunk):
 * the stand-in reader of the tests reads it to know what to answer. `noise` fills the picture with
 * values that do not pack well, to make a large file.
 */
export function makePng(width: number, height: number, opts: { note?: string; noise?: boolean; rgb?: [number, number, number] } = {}): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bits for each colour
  ihdr[9] = 2; // RGB
  const row = Buffer.alloc(1 + width * 3);
  const [r, g, b] = opts.rgb ?? [246, 244, 236];
  for (let x = 0; x < width; x++) { row[1 + x * 3] = r; row[2 + x * 3] = g; row[3 + x * 3] = b; }
  const raw = Buffer.alloc(row.length * height);
  for (let y = 0; y < height; y++) row.copy(raw, y * row.length);
  if (opts.noise) {
    let s = 12345;
    for (let i = 0; i < raw.length; i++) { if (i % row.length === 0) continue; s = (s * 1103515245 + 12345) & 0x7fffffff; raw[i] = s >>> 16; }
  }
  const parts = [PNG_SIGNATURE, chunk("IHDR", ihdr)];
  if (opts.note !== undefined) parts.push(chunk("tEXt", Buffer.from(`Comment\0${opts.note}`, "latin1")));
  parts.push(chunk("IDAT", deflateSync(raw, { level: opts.noise ? 0 : 9 })), chunk("IEND", Buffer.alloc(0)));
  return Buffer.concat(parts);
}

const b64 = (s: string) => Buffer.from(s, "base64");
/** 16 x 12 JPEG (baseline). */
export const JPEG_16x12 = b64("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//2wBDAQ4ODhMREyYVFSZPNS01T09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT09PT0//wAARCAAMABADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwDOooorzD6k/9k=");
/** 16 x 12 JPEG (progressive, grey). */
export const JPEG_PROGRESSIVE_16x12 = b64("/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA0JCgsKCA0LCgsODg0PEyAVExISEyccHhcgLikxMC4pLSwzOko+MzZGNywtQFdBRkxOUlNSMj5aYVpQYEpRUk//wgALCAAMABABAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAAAAEP/8QAFBABAAAAAAAAAAAAAAAAAAAAIP/aAAgBAQABBQIf/8QAFBABAAAAAAAAAAAAAAAAAAAAIP/aAAgBAQAGPwIf/8QAFBABAAAAAAAAAAAAAAAAAAAAIP/aAAgBAQABPyEf/9oACAEBAAAAEA//xAAUEAEAAAAAAAAAAAAAAAAAAAAg/9oACAEBAAE/EB//2Q==");
/** 16 x 12 WebP, the three ways a WebP file can be written. */
export const WEBP_LOSSY_16x12 = b64("UklGRjYAAABXRUJQVlA4ICoAAACQAQCdASoQAAwAAsBMJaACdLoAA5gA/ueL/0KNlE14/+Wf+f3xd7mAAAA=");
export const WEBP_LOSSLESS_16x12 = b64("UklGRh4AAABXRUJQVlA4TBEAAAAvD8ACAAdQniIXpf+BiOh/AAA=");
export const WEBP_EXTENDED_16x12 = b64("UklGRl4AAABXRUJQVlA4WAoAAAAIAAAADwAACwAAVlA4ICoAAACQAQCdASoQAAwAAsBMJaACdLoAA5gA/ueL/0KNlE14/+Wf+f3xd7mAAABFWElGDgAAAElJKgAIAAAAAAAAAAAA");

const ascii = (s: string) => Buffer.from(s, "latin1");
const cut = (b: Buffer, n: number) => b.subarray(0, n);
function changed(b: Buffer, at: number, value: number): Buffer { const c = Buffer.from(b); c[at] = value; return c; }
function webpAnimated(): Buffer { const c = Buffer.from(WEBP_EXTENDED_16x12); c[20] = c[20] | 0x02; return c; }

/** NFR-08: 20 files that are not an acceptable picture. `why` is the outcome that the check must give. */
export function invalidFiles(maxBytes: number, maxSide: number): { name: string; bytes: Buffer; why: "empty" | "not_picture" | "damaged" | "too_large" | "too_wide" | "moving" }[] {
  const png = makePng(40, 30);
  return [
    { name: "an empty file", bytes: Buffer.alloc(0), why: "empty" },
    { name: "a text file named offer.png", bytes: ascii("Driver needed in Riyadh. 100% visa guarantee."), why: "not_picture" },
    { name: "a PDF file", bytes: ascii("%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF"), why: "not_picture" },
    { name: "a GIF picture", bytes: Buffer.concat([ascii("GIF89a"), Buffer.from([16, 0, 12, 0, 0x80, 0, 0, 0, 0, 0, 255, 255, 255, 0x3b])]), why: "not_picture" },
    { name: "a BMP picture", bytes: Buffer.concat([ascii("BM"), Buffer.alloc(52)]), why: "not_picture" },
    { name: "a TIFF picture", bytes: Buffer.concat([ascii("II*\0"), Buffer.alloc(40)]), why: "not_picture" },
    { name: "a HEIC phone photo", bytes: Buffer.concat([Buffer.from([0, 0, 0, 24]), ascii("ftypheic"), Buffer.alloc(40)]), why: "not_picture" },
    { name: "an SVG drawing with a script in it", bytes: ascii(`<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`), why: "not_picture" },
    { name: "a web page", bytes: ascii("<!doctype html><html><body><img src=x onerror=alert(1)></body></html>"), why: "not_picture" },
    { name: "a ZIP file", bytes: Buffer.concat([ascii("PK\x03\x04"), Buffer.alloc(60)]), why: "not_picture" },
    { name: "a Windows program", bytes: Buffer.concat([ascii("MZ"), Buffer.alloc(120)]), why: "not_picture" },
    { name: "a sound file in the same wrapper as WebP (RIFF/WAVE)", bytes: Buffer.concat([ascii("RIFF"), Buffer.from([36, 0, 0, 0]), ascii("WAVEfmt "), Buffer.alloc(28)]), why: "not_picture" },
    { name: "only the first 8 bytes of a PNG", bytes: Buffer.from(PNG_SIGNATURE), why: "damaged" },
    { name: "a PNG cut off in the middle", bytes: cut(png, png.length - 20), why: "damaged" },
    { name: "a PNG with one byte of its header changed (the check sum no longer agrees)", bytes: changed(png, 19, 99), why: "damaged" },
    { name: "a PNG that says its width is 0", bytes: makePng(0, 30), why: "damaged" },
    { name: "a JPEG cut off before its end", bytes: cut(JPEG_16x12, 400), why: "damaged" },
    { name: "a WebP cut off before its end", bytes: cut(WEBP_LOSSY_16x12, 40), why: "damaged" },
    { name: "a moving WebP picture", bytes: webpAnimated(), why: "moving" },
    { name: `a real PNG over the size limit`, bytes: makePng(1300, 1100, { noise: true }).length > maxBytes ? makePng(1300, 1100, { noise: true }) : Buffer.concat([makePng(8, 8), Buffer.alloc(maxBytes)]), why: "too_large" },
    { name: `a real PNG ${maxSide + 1} wide (one more than the limit)`, bytes: makePng(maxSide + 1, 10), why: "too_wide" },
  ];
}

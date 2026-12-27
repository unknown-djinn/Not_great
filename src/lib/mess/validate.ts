export type ImageMime = "image/jpeg" | "image/png" | "image/webp";
export const ALLOWED_MIME: readonly ImageMime[] = ["image/jpeg", "image/png", "image/webp"];

export type Inspect = { ok: true; mime: ImageMime } | { ok: false; reason: string };

/** Detect the real type from magic bytes. The file extension and the declared Content-Type are never trusted. */
export function sniffMime(b: Uint8Array): ImageMime | null {
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v)) return "image/png";
  if (b.length >= 12 && ascii(b, 0, 4) === "RIFF" && ascii(b, 8, 12) === "WEBP") return "image/webp";
  return null;
}
const ascii = (b: Uint8Array, s: number, e: number) => String.fromCharCode(...b.subarray(s, e));

const SUSPICIOUS = [/<\s*script/i, /<\s*svg/i, /<\s*html/i, /<\?php/i, /<\s*iframe/i, /javascript:/i, /<!doctype/i, /<\?xml/i, /^\s*MZ/];

export function inspectImage(bytes: Uint8Array, declaredMime: string | undefined, maxBytes: number): Inspect {
  if (bytes.length === 0) return { ok: false, reason: "The file is empty." };
  if (bytes.length > maxBytes) return { ok: false, reason: `The photo is larger than ${(maxBytes / 1048576).toFixed(0)} MB. Take it again at a lower resolution.` };
  const mime = sniffMime(bytes);
  if (!mime) return { ok: false, reason: "Only JPEG, PNG or WebP photos are accepted." };
  if (declaredMime && declaredMime.toLowerCase() !== mime) return { ok: false, reason: "The file type doesn't match its contents, so it was rejected." };
  // Polyglot check: image bytes that also contain markup or script.
  const text = new TextDecoder("latin1").decode(bytes);
  if (SUSPICIOUS.some((r) => r.test(text))) return { ok: false, reason: "The file contains embedded markup or script and was rejected." };
  return { ok: true, mime };
}

const concat = (parts: Uint8Array[]) => { const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };

function stripJpeg(b: Uint8Array): Uint8Array {
  const out: Uint8Array[] = [b.subarray(0, 2)];
  let i = 2;
  while (i + 4 <= b.length) {
    if (b[i] !== 0xff) { out.push(b.subarray(i)); return concat(out); }
    const marker = b[i + 1]!;
    if (marker === 0xda) { out.push(b.subarray(i)); return concat(out); } // start of scan: copy the rest
    if (marker === 0xd9 || (marker >= 0xd0 && marker <= 0xd8) || marker === 0x01) { out.push(b.subarray(i, i + 2)); i += 2; continue; }
    const len = (b[i + 2]! << 8) | b[i + 3]!;
    const end = i + 2 + len;
    if (len < 2 || end > b.length) { out.push(b.subarray(i)); return concat(out); }
    const drop = marker === 0xe1 || marker === 0xed || marker === 0xfe || (marker >= 0xe3 && marker <= 0xef); // EXIF/XMP, IPTC, comments, other APPn (keep JFIF APP0 and ICC APP2)
    if (!drop) out.push(b.subarray(i, end));
    i = end;
  }
  out.push(b.subarray(i));
  return concat(out);
}

function stripPng(b: Uint8Array): Uint8Array {
  const out: Uint8Array[] = [b.subarray(0, 8)];
  const DROP = new Set(["eXIf", "tEXt", "zTXt", "iTXt", "tIME"]);
  let i = 8;
  while (i + 12 <= b.length) {
    const len = ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0;
    const end = i + 12 + len;
    if (end > b.length) { out.push(b.subarray(i)); break; }
    if (!DROP.has(ascii(b, i + 4, i + 8))) out.push(b.subarray(i, end));
    i = end;
  }
  return concat(out);
}

function stripWebp(b: Uint8Array): Uint8Array {
  const chunks: Uint8Array[] = [];
  let i = 12;
  while (i + 8 <= b.length) {
    const size = (b[i + 4]! | (b[i + 5]! << 8) | (b[i + 6]! << 16) | (b[i + 7]! << 24)) >>> 0;
    const end = Math.min(b.length, i + 8 + size + (size & 1));
    const tag = ascii(b, i, i + 4);
    if (tag !== "EXIF" && tag !== "XMP ") {
      const chunk = b.slice(i, end);
      if (tag === "VP8X" && chunk.length > 8) chunk[8] = chunk[8]! & ~(0x08 | 0x04); // clear EXIF + XMP flags
      chunks.push(chunk);
    }
    i = end;
  }
  const body = concat(chunks);
  const header = new Uint8Array(12);
  header.set(b.subarray(0, 12));
  const riffSize = body.length + 4;
  header[4] = riffSize & 0xff; header[5] = (riffSize >> 8) & 0xff; header[6] = (riffSize >> 16) & 0xff; header[7] = (riffSize >>> 24) & 0xff;
  return concat([header, body]);
}

/** Remove EXIF/GPS/camera metadata and text chunks. The image itself is untouched. */
export function stripMetadata(bytes: Uint8Array, mime: ImageMime): Uint8Array {
  return mime === "image/jpeg" ? stripJpeg(bytes) : mime === "image/png" ? stripPng(bytes) : stripWebp(bytes);
}

import "server-only";
import type { ZodType, ZodTypeDef } from "zod";
import { HttpError } from "./errors";

/** Read at most `maxBytes` from the body. Rejects early on a declared size and again while streaming. */
export async function readBytesLimited(req: Request, maxBytes: number): Promise<Uint8Array> {
  const declared = Number(req.headers.get("content-length") ?? "0");
  if (Number.isFinite(declared) && declared > maxBytes) throw new HttpError(413, "payload_too_large", `That request is larger than the ${Math.floor(maxBytes / 1024)} KB limit.`);
  if (!req.body) return new Uint8Array();
  const reader = req.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) { await reader.cancel().catch(() => undefined); throw new HttpError(413, "payload_too_large", `That request is larger than the ${Math.floor(maxBytes / 1024)} KB limit.`); }
    chunks.push(value);
  }
  const out = new Uint8Array(total);
  let off = 0;
  for (const c of chunks) { out.set(c, off); off += c.byteLength; }
  return out;
}

export async function readJsonLimited<T>(req: Request, schema: ZodType<T, ZodTypeDef, unknown>, maxBytes = 32 * 1024): Promise<T> {
  const ct = req.headers.get("content-type") ?? "";
  if (!ct.toLowerCase().startsWith("application/json")) throw new HttpError(415, "unsupported_media_type", "Send this request as application/json.");
  const bytes = await readBytesLimited(req, maxBytes);
  let raw: unknown;
  try { raw = JSON.parse(new TextDecoder().decode(bytes) || "null"); } catch { throw new HttpError(400, "bad_json", "The request body isn't valid JSON."); }
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    throw new HttpError(422, "invalid_input", `${first?.path.join(".") || "request"}: ${first?.message ?? "invalid"}`);
  }
  return parsed.data;
}

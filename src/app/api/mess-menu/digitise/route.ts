import { getConfig } from "@/lib/config";
import { logEvent } from "@/lib/diagnostics";
import { getDigitiser, parseMenuText } from "@/lib/mess/digitiser";
import { inspectImage, stripMetadata } from "@/lib/mess/validate";
import { TextMenuBody } from "@/lib/schemas";
import { readBytesLimited, readJsonLimited } from "@/lib/security/body";
import { HttpError } from "@/lib/security/errors";
import { handle } from "@/lib/security/guard";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

export const POST = (req: Request) => handle(req, { name: "mess.digitise", rate: { limit: 8, windowMs: 60_000 } }, async ({ req, session, traceId }) => {
  const cfg = getConfig();
  const ct = (req.headers.get("content-type") ?? "").toLowerCase();

  if (ct.startsWith("application/json")) { // typed fallback: paste the menu as text
    const { text } = await readJsonLimited(req, TextMenuBody, 24 * 1024);
    const menu = parseMenuText(text);
    if (menu.cells.length === 0) throw new HttpError(422, "unreadable", "No menu lines were found. Use lines like: Mon | Lunch | Dal, Rice");
    return { menu, mode: "text" };
  }
  if (!ct.startsWith("multipart/form-data")) throw new HttpError(415, "unsupported_media_type", "Upload a photo as multipart/form-data, or send pasted text as JSON.");

  const bytes = await readBytesLimited(req, cfg.maxUploadBytes + 64 * 1024); // image limit plus multipart overhead
  let file: File | null = null;
  try {
    const form = await new Response(bytes, { headers: { "content-type": req.headers.get("content-type")! } }).formData();
    const f = form.get("photo");
    file = f instanceof File ? f : null;
  } catch { throw new HttpError(400, "bad_upload", "That upload couldn't be read."); }
  if (!file) throw new HttpError(422, "invalid_input", "photo: attach the menu photo.");

  const raw = new Uint8Array(await file.arrayBuffer());
  const check = inspectImage(raw, file.type, cfg.maxUploadBytes);
  if (!check.ok) {
    logEvent({ traceId, sessionId: session!.sid, scope: "mess.digitise", level: "warn", code: "upload_rejected", message: check.reason, meta: { size: raw.byteLength, declared: file.type } });
    throw new HttpError(422, "upload_rejected", check.reason);
  }
  const clean = stripMetadata(raw, check.mime); // EXIF/GPS removed before anything reads or previews the image
  try {
    const menu = await getDigitiser(cfg).digitise({ bytes: clean, mime: check.mime });
    return { menu, mode: cfg.mockOcr ? "mock" : "vision", ...(cfg.mockOcr ? { note: "Sample menu shown: the photo wasn't read because the vision provider is switched off. Edit it or paste your own text." } : {}) };
  } catch (e) {
    logEvent({ traceId, sessionId: session!.sid, scope: "mess.digitise", level: "error", code: "digitise_failed", message: e instanceof Error ? e.message : "digitise failed" });
    throw new HttpError(502, "digitise_failed", "Couldn't read that photo. Try a clearer, straighter shot, or paste the menu as text.");
  }
});

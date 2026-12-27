import "server-only";
import { HttpError } from "./security/errors";

/** Demo clock: the page may send a simulated "now" so a cutoff scenario can be shown at any hour. Ignored outside demo mode. */
export function resolveNow(nowIso: string | undefined, appMode: string, real = Date.now()): number {
  if (!nowIso || appMode !== "demo") return real;
  const t = Date.parse(nowIso);
  if (!Number.isFinite(t) || Math.abs(t - real) > 36 * 3_600_000) throw new HttpError(422, "invalid_input", "nowIso: simulated time must be within 36 hours of now.");
  return t;
}

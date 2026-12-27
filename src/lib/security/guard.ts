import "server-only";
import type { ZodType, ZodTypeDef } from "zod";
import { logEvent } from "../diagnostics";
import type { Role } from "../types";
import { readJsonLimited } from "./body";
import { HttpError } from "./errors";
import { isSameOrigin } from "./origin";
import { clientIp, rateLimit } from "./rateLimit";
import { readSession, type Session } from "./session";

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff", ...headers } });

export interface GuardOpts<B> {
  /** Route name, used for rate-limit keys and logs. */
  name: string;
  rate: { limit: number; windowMs: number };
  /** Default true. Only /api/health and /api/session (GET/POST) opt out. */
  auth?: boolean;
  roles?: Role[];
  body?: ZodType<B, ZodTypeDef, unknown>;
  maxBodyBytes?: number;
}
export interface Ctx<B> { req: Request; session: Session | null; body: B; traceId: string; ip: string }

/**
 * Every API route goes through this wrapper, in this order:
 * same-origin check, rate limit, sign-in, role, body size and schema, handler.
 * Failures return a safe message and a trace id; details only go to the server log.
 */
export async function handle<B = undefined>(req: Request, opts: GuardOpts<B>, fn: (ctx: Ctx<B>) => Promise<Response | Record<string, unknown>>): Promise<Response> {
  const traceId = crypto.randomUUID();
  const ip = clientIp(req);
  let session: Session | null = null;
  try {
    if (!isSameOrigin(req)) throw new HttpError(403, "cross_origin", "This request must come from the app itself.");
    const ipRl = rateLimit(`ip:${opts.name}:${ip}`, opts.rate.limit, opts.rate.windowMs);
    if (!ipRl.ok) throw new HttpError(429, "rate_limited", `Too many requests. Try again in ${ipRl.retryAfterSec} seconds.`, { retryAfterSec: ipRl.retryAfterSec });
    session = readSession(req);
    if (opts.auth !== false) {
      if (!session) throw new HttpError(401, "unauthenticated", "Choose a demo role to continue.");
      const sRl = rateLimit(`sid:${opts.name}:${session.sid}`, opts.rate.limit, opts.rate.windowMs);
      if (!sRl.ok) throw new HttpError(429, "rate_limited", `Too many requests. Try again in ${sRl.retryAfterSec} seconds.`, { retryAfterSec: sRl.retryAfterSec });
      if (opts.roles && !opts.roles.includes(session.role)) throw new HttpError(403, "forbidden", `Your role (${session.role}) can't do this.`);
    }
    const body = (opts.body ? await readJsonLimited(req, opts.body, opts.maxBodyBytes) : undefined) as B;
    const out = await fn({ req, session, body, traceId, ip });
    if (out instanceof Response) { out.headers.set("x-trace-id", traceId); return out; }
    return json({ ...out, traceId }, 200, { "x-trace-id": traceId });
  } catch (err) {
    const sessionId = session?.sid;
    if (err instanceof HttpError) {
      logEvent({ traceId, ...(sessionId ? { sessionId } : {}), scope: opts.name, level: err.status >= 500 ? "error" : "warn", code: err.code, message: err.publicMessage, meta: err.extra });
      const headers: Record<string, string> = { "x-trace-id": traceId };
      if (err.status === 429 && typeof err.extra?.retryAfterSec === "number") headers["retry-after"] = String(err.extra.retryAfterSec);
      return json({ error: { code: err.code, message: err.publicMessage, ...(err.extra && "result" in err.extra ? { result: err.extra.result } : {}) }, traceId }, err.status, headers);
    }
    logEvent({ traceId, ...(sessionId ? { sessionId } : {}), scope: opts.name, level: "error", code: "unexpected", message: err instanceof Error ? err.message : "unknown error" });
    // Internals are never sent to the browser, in any environment. They live in the server log under this trace id.
    return json({ error: { code: "unexpected", message: "Something went wrong on our side. Quote this trace id if it keeps happening." }, traceId }, 500, { "x-trace-id": traceId });
  }
}

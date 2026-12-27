import "server-only";
/**
 * Fixed-window limiter held in memory. On Vercel each serverless instance has its own memory,
 * so this slows abuse but is not a global guarantee. Use Upstash/Vercel KV for a shared limit.
 */
type Bucket = { count: number; resetAt: number };
type G = typeof globalThis & { __mmRate?: Map<string, Bucket> };
const buckets = (): Map<string, Bucket> => ((globalThis as G).__mmRate ??= new Map());

export function rateLimit(key: string, limit: number, windowMs: number, now = Date.now()): { ok: boolean; remaining: number; retryAfterSec: number } {
  const m = buckets();
  if (m.size > 5000) for (const [k, b] of m) if (b.resetAt <= now) m.delete(k);
  let b = m.get(key);
  if (!b || b.resetAt <= now) { b = { count: 0, resetAt: now + windowMs }; m.set(key, b); }
  b.count += 1;
  return { ok: b.count <= limit, remaining: Math.max(0, limit - b.count), retryAfterSec: Math.max(1, Math.ceil((b.resetAt - now) / 1000)) };
}

export function clientIp(req: Request): string {
  const h = req.headers;
  return h.get("x-real-ip")?.trim() || h.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() || h.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}
export const __resetRateLimitForTests = () => buckets().clear();

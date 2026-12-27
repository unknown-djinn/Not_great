import "server-only";
/** CSRF defence for state-changing requests: the request must come from this site. */
export function isSameOrigin(req: Request): boolean {
  const method = req.method.toUpperCase();
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return true;
  const host = req.headers.get("host");
  const origin = req.headers.get("origin");
  if (origin) {
    try { return !!host && new URL(origin).host === host; } catch { return false; }
  }
  const site = req.headers.get("sec-fetch-site");
  return site === "same-origin" || site === "none";
}

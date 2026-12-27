import { NextResponse, type NextRequest } from "next/server";

const isDev = process.env.NODE_ENV !== "production";
const ALLOWED_API_METHODS = new Set(["GET", "POST", "PUT", "DELETE", "HEAD", "OPTIONS"]);
// Files and folders that should never be reachable over HTTP, whatever the host or build does.
const PROBE = /(^|\/)\.(?!well-known)|\.(map|env|bak|old|orig|sql|log|pem|key|ya?ml|lock)$|(^|\/)(node_modules|src|tests?|package(-lock)?\.json|tsconfig\.json|next\.config\.[a-z]+)(\/|$)/i;

export function buildCsp(nonce: string, dev = isDev): string {
  return [
    "default-src 'self'",
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'", // React style attributes need this; scripts stay strictly nonce-only
    "img-src 'self' blob: data:",
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const notFound = () => new NextResponse("Not found", { status: 404, headers: { "cache-control": "no-store" } });

  if (PROBE.test(pathname)) return notFound();
  if (pathname.startsWith("/api/") && !ALLOWED_API_METHODS.has(req.method)) return new NextResponse("Method not allowed", { status: 405 });

  const nonce = btoa(crypto.randomUUID());
  const csp = buildCsp(nonce);
  const headers = new Headers(req.headers);
  headers.set("x-nonce", nonce);
  headers.set("content-security-policy", csp); // Next reads the nonce from here and applies it to its own scripts
  const res = NextResponse.next({ request: { headers } });
  res.headers.set("content-security-policy", csp);
  return res;
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };

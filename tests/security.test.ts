import { createHmac } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { __resetConfigForTests, loadConfig } from "@/lib/config";
import { __clearLogForTests, entriesForSession, logEvent, redact } from "@/lib/diagnostics";
import { readBytesLimited, readJsonLimited } from "@/lib/security/body";
import { HttpError } from "@/lib/security/errors";
import { handle } from "@/lib/security/guard";
import { isSameOrigin } from "@/lib/security/origin";
import { __resetRateLimitForTests, clientIp, rateLimit } from "@/lib/security/rateLimit";
import { PERSONAS, cookieName, issueSession, readSession, sessionCookie, verifySession } from "@/lib/security/session";

const SECRET = process.env.SESSION_SECRET!;
const req = (method: string, headers: Record<string, string> = {}, body?: BodyInit) => new Request("http://localhost/api/x", { method, headers, ...(body !== undefined ? { body } : {}) });
const post = (headers: Record<string, string> = {}, body?: string) => req("POST", { host: "localhost", origin: "http://localhost", "content-type": "application/json", ...headers }, body);
const cookieFor = (i: number) => ({ cookie: `${cookieName()}=${issueSession(PERSONAS[i]!)}` });
beforeEach(() => { __resetRateLimitForTests(); __clearLogForTests(); });

describe("signed sessions", () => {
  const member = PERSONAS[0]!;
  it("round-trips, and the cookie is HttpOnly + SameSite=Strict", () => {
    const s = verifySession(issueSession(member)); expect(s).toMatchObject({ pid: member.id, role: "member", hostelBlockId: "HB-A" });
    const c = sessionCookie("v", 60); expect(c).toMatch(/HttpOnly/); expect(c).toMatch(/SameSite=Strict/); expect(c).toMatch(/Path=\//);
  });
  it("rejects tampering, truncation, wrong secret, extra parts and junk", () => {
    const t = issueSession(member); const [p, m] = t.split(".");
    expect(verifySession(`${p}.${m!.slice(0, -2)}AA`)).toBeNull(); expect(verifySession(`${p}x.${m}`)).toBeNull(); expect(verifySession(`${p}.${m}.extra`)).toBeNull();
    expect(verifySession(t, undefined, "another-secret-another-secret-123456")).toBeNull();
    for (const bad of ["", "abc", ".", "a.b", "x".repeat(2000), null, undefined]) expect(verifySession(bad as never)).toBeNull();
  });
  it("expires", () => { const t = issueSession(member, 1000, SECRET, 60); expect(verifySession(t, 1059)).not.toBeNull(); expect(verifySession(t, 1060)).toBeNull(); });
  it("takes role and hostel block from the server's persona table, not from the token body", () => {
    const forged = Buffer.from(JSON.stringify({ sid: "abc", pid: member.id, role: "approver", hostelBlockId: "HB-B", label: "x", exp: 9_999_999_999 })).toString("base64url");
    const mac = createHmac("sha256", SECRET).update(forged).digest().toString("base64url"); // even a validly signed body can't escalate
    expect(verifySession(`${forged}.${mac}`)).toMatchObject({ role: "member", hostelBlockId: "HB-A" });
    const unknown = Buffer.from(JSON.stringify({ sid: "abc", pid: "p-admin", role: "approver", exp: 9_999_999_999 })).toString("base64url");
    expect(verifySession(`${unknown}.${createHmac("sha256", SECRET).update(unknown).digest().toString("base64url")}`)).toBeNull();
  });
  it("reads the session from the Cookie header among other cookies", () => {
    const t = issueSession(PERSONAS[2]!);
    expect(readSession(req("GET", { cookie: `a=1; ${cookieName()}=${t}; b=2` }))?.role).toBe("approver");
    expect(readSession(req("GET", { cookie: `other=${t}` }))).toBeNull(); expect(readSession(req("GET"))).toBeNull();
  });
});

describe("same-origin (CSRF) check", () => {
  it("lets safe methods through", () => expect(isSameOrigin(req("GET", { origin: "https://evil.test" }))).toBe(true));
  it("accepts matching Origin, rejects foreign, malformed, or missing-with-cross-site", () => {
    expect(isSameOrigin(req("POST", { host: "app.test", origin: "https://app.test" }))).toBe(true);
    expect(isSameOrigin(req("POST", { host: "app.test", origin: "https://evil.test" }))).toBe(false);
    expect(isSameOrigin(req("POST", { host: "app.test", origin: "https://app.test.evil.test" }))).toBe(false);
    expect(isSameOrigin(req("POST", { host: "app.test", origin: "not a url" }))).toBe(false);
    expect(isSameOrigin(req("DELETE", { host: "app.test", "sec-fetch-site": "cross-site" }))).toBe(false);
    expect(isSameOrigin(req("DELETE", { host: "app.test", "sec-fetch-site": "same-origin" }))).toBe(true);
    expect(isSameOrigin(req("POST", { host: "app.test" }))).toBe(false);
  });
});

describe("rate limiting", () => {
  it("allows up to the limit, then blocks with a retry time, then recovers", () => {
    const k = "t"; for (let i = 0; i < 3; i++) expect(rateLimit(k, 3, 1000, 0).ok).toBe(true);
    const over = rateLimit(k, 3, 1000, 10); expect(over.ok).toBe(false); expect(over.retryAfterSec).toBe(1); expect(rateLimit(k, 3, 1000, 1001).ok).toBe(true);
    expect(rateLimit("other", 3, 1000, 10).ok).toBe(true);
  });
  it("prefers the platform's real-IP header", () => { expect(clientIp(req("GET", { "x-real-ip": "1.1.1.1", "x-forwarded-for": "9.9.9.9" }))).toBe("1.1.1.1"); expect(clientIp(req("GET", { "x-forwarded-for": "2.2.2.2, 3.3.3.3" }))).toBe("2.2.2.2"); expect(clientIp(req("GET"))).toBe("unknown"); });
});

describe("request body limits", () => {
  const S = z.object({ n: z.number().int().min(1), t: z.string().default("x") }).strict();
  it("rejects on declared size, and on streamed size when Content-Length lies or is absent", async () => {
    await expect(readBytesLimited(post({ "content-length": "5000" }, "{}"), 100)).rejects.toMatchObject({ status: 413 });
    const stream = new ReadableStream({ start(c) { c.enqueue(new Uint8Array(80)); c.enqueue(new Uint8Array(80)); c.close(); } });
    await expect(readBytesLimited(new Request("http://x", { method: "POST", body: stream, duplex: "half" } as never), 100)).rejects.toMatchObject({ status: 413 });
    expect((await readBytesLimited(post({}, "hello"), 100)).byteLength).toBe(5);
  });
  it("demands JSON, valid JSON and a matching schema, with clear status codes", async () => {
    await expect(readJsonLimited(post({ "content-type": "text/plain" }, "{}"), S)).rejects.toMatchObject({ status: 415 });
    await expect(readJsonLimited(post({}, "{nope"), S)).rejects.toMatchObject({ status: 400, code: "bad_json" });
    await expect(readJsonLimited(post({}, '{"n":"1"}'), S)).rejects.toMatchObject({ status: 422, code: "invalid_input" });
    await expect(readJsonLimited(post({}, '{"n":1,"admin":true}'), S)).rejects.toMatchObject({ status: 422 }); // unknown keys are refused
    await expect(readJsonLimited(post({}, '{"n":1}'), S)).resolves.toEqual({ n: 1, t: "x" });
  });
});

describe("guard: every route's wrapper", () => {
  const rate = { limit: 100, windowMs: 60_000 };
  const echo = async () => ({ hello: "world" });
  it("blocks cross-origin writes before anything else runs", async () => {
    let ran = false; const r = await handle(post({ origin: "https://evil.test", ...cookieFor(0) }), { name: "t1", rate }, async () => { ran = true; return {}; });
    expect(r.status).toBe(403); expect(ran).toBe(false); expect((await r.json()).error.code).toBe("cross_origin");
  });
  it("requires sign-in unless the route opts out", async () => {
    expect((await handle(req("GET"), { name: "t2", rate }, echo)).status).toBe(401);
    expect((await handle(req("GET"), { name: "t2b", rate, auth: false }, echo)).status).toBe(200);
    expect((await handle(req("GET", cookieFor(0)), { name: "t2c", rate }, echo)).status).toBe(200);
    expect((await handle(req("GET", { cookie: `${cookieName()}=forged.token` }), { name: "t2d", rate }, echo)).status).toBe(401);
  });
  it("enforces roles", async () => {
    expect((await handle(req("GET", cookieFor(0)), { name: "t3", rate, roles: ["approver"] }, echo)).status).toBe(403);
    expect((await handle(req("GET", cookieFor(2)), { name: "t3", rate, roles: ["approver"] }, echo)).status).toBe(200);
  });
  it("rate limits per IP and per session, with Retry-After", async () => {
    const opts = { name: "t4", rate: { limit: 2, windowMs: 60_000 } };
    expect((await handle(req("GET", { ...cookieFor(0), "x-real-ip": "7.7.7.7" }), opts, echo)).status).toBe(200);
    expect((await handle(req("GET", { ...cookieFor(0), "x-real-ip": "7.7.7.7" }), opts, echo)).status).toBe(200);
    const r = await handle(req("GET", { ...cookieFor(0), "x-real-ip": "7.7.7.7" }), opts, echo); expect(r.status).toBe(429); expect(Number(r.headers.get("retry-after"))).toBeGreaterThan(0);
    expect((await handle(req("GET", { ...cookieFor(0), "x-real-ip": "8.8.8.8" }), opts, echo)).status).toBe(200); // another IP with a fresh session is counted separately
  });
  it("validates bodies and hands the handler typed input", async () => {
    const S = z.object({ n: z.number() }).strict();
    const r = await handle(post(cookieFor(0), '{"n":5}'), { name: "t5", rate, body: S }, async ({ body }) => ({ doubled: body.n * 2 }));
    expect(await r.json()).toMatchObject({ doubled: 10, traceId: expect.any(String) }); expect(r.headers.get("cache-control")).toBe("no-store");
    expect((await handle(post(cookieFor(0), '{"n":"5"}'), { name: "t5", rate, body: S }, echo)).status).toBe(422);
  });
  it("never leaks stack traces or internals on unexpected errors, but logs them privately with a trace id", async () => {
    const ck = cookieFor(0);
    const r = await handle(req("GET", ck), { name: "t6", rate }, async () => { throw new Error("db password=hunter2 at /srv/app/secret.ts:12"); });
    const body = await r.json(); expect(r.status).toBe(500); expect(JSON.stringify(body)).not.toMatch(/hunter2|secret\.ts|at \//); expect(body.error.message).toMatch(/trace id/); expect(r.headers.get("x-trace-id")).toBe(body.traceId);
    const s = verifySession(ck.cookie.split("=")[1])!; expect(entriesForSession(s.sid).some((e) => e.code === "unexpected" && e.traceId === body.traceId)).toBe(true);
  });
  it("passes safe HttpErrors through with their own status and message", async () => {
    const r = await handle(req("GET", cookieFor(0)), { name: "t7", rate }, async () => { throw new HttpError(409, "conflict", "Already done."); });
    expect(r.status).toBe(409); expect((await r.json()).error).toEqual({ code: "conflict", message: "Already done." });
  });
});

describe("diagnostics: redaction and isolation", () => {
  it("removes raw images, tokens, data URLs, binary and long text", () => {
    const out = redact({ imageBytes: new Uint8Array(10), token: "abc", authorization: "Bearer x", nested: { apiKey: "k", ok: "fine" }, dataUrl: "data:image/png;base64,AAAA", inline: "data:image/png;base64,AAAA", long: "x".repeat(500), buf: new Uint8Array(5), list: Array(50).fill(1) }) as any;
    expect(out.imageBytes).toBe("[redacted]"); expect(out.token).toBe("[redacted]"); expect(out.authorization).toBe("[redacted]"); expect(out.nested).toEqual({ apiKey: "[redacted]", ok: "fine" });
    expect(out.inline).toBe("[redacted-data-url]"); expect(out.long).toMatch(/redacted/); expect(out.buf).toBe("[redacted-binary]"); expect(out.list).toHaveLength(20);
  });
  it("shows people only their own session's entries", () => {
    logEvent({ traceId: "t1", sessionId: "A", scope: "s", level: "warn", code: "c", message: "mine" }); logEvent({ traceId: "t2", sessionId: "B", scope: "s", level: "warn", code: "c", message: "theirs" });
    expect(entriesForSession("A").map((e) => e.message)).toEqual(["mine"]);
  });
  it("redacts meta at write time", () => { logEvent({ traceId: "t", sessionId: "A", scope: "s", level: "warn", code: "c", message: "m", meta: { image: "raw", size: 4 } }); expect(entriesForSession("A")[0]!.meta).toEqual({ image: "[redacted]", size: 4 }); });
});

describe("config", () => {
  const env = (o: Record<string, string>) => ({ NODE_ENV: "test", ...o }) as unknown as NodeJS.ProcessEnv;
  it("live mode refuses to start without a strong SESSION_SECRET", () => { expect(() => loadConfig(env({ APP_MODE: "live" }))).toThrow(/SESSION_SECRET/); expect(() => loadConfig(env({ APP_MODE: "live", SESSION_SECRET: "short" }))).toThrow(); expect(loadConfig(env({ APP_MODE: "live", SESSION_SECRET: "x".repeat(32) })).appMode).toBe("live"); });
  it("demo mode gets a random per-process secret", () => { const a = loadConfig(env({})).sessionSecret; expect(a.length).toBeGreaterThanOrEqual(32); expect(loadConfig(env({})).sessionSecret).toBe(a); });
  it("mock mode is forced when there is no token or key, and uploads are capped at 5 MB", () => {
    const c = loadConfig(env({ MOCK_MCP: "false", MOCK_OCR: "false", MAX_UPLOAD_BYTES: "99999999" })); expect(c.mockMcp).toBe(true); expect(c.mockOcr).toBe(true); expect(c.maxUploadBytes).toBe(5 * 1024 * 1024);
    const live = loadConfig(env({ MOCK_MCP: "false", SWIGGY_MCP_ACCESS_TOKEN: "t", MOCK_OCR: "false", ANTHROPIC_API_KEY: "k" })); expect(live.mockMcp).toBe(false); expect(live.mockOcr).toBe(false);
  });
  it("rejects invalid values", () => { expect(() => loadConfig(env({ APP_MODE: "prod" }))).toThrow(); expect(() => loadConfig(env({ SWIGGY_MCP_URL: "not a url" }))).toThrow(); __resetConfigForTests(); });
});

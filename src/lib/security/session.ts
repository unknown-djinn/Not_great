import "server-only";
import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { getConfig } from "../config";
import type { Role } from "../types";

export interface Persona { id: string; label: string; role: Role; hostelBlockId: string }
/** Demo personas live on the server. The browser sends only an id; role and block are never taken from the client. */
export const PERSONAS: readonly Persona[] = [
  { id: "p-member", label: "Asha, society member", role: "member", hostelBlockId: "HB-A" },
  { id: "p-treasurer", label: "Rohan, treasurer", role: "treasurer", hostelBlockId: "HB-B" },
  { id: "p-approver", label: "Dr. Iyer, faculty approver", role: "approver", hostelBlockId: "HB-B" },
];

export interface Session { sid: string; pid: string; role: Role; hostelBlockId: string; label: string; exp: number }

const b64 = (b: Buffer | string) => Buffer.from(b).toString("base64url");
const sign = (payload: string, secret: string) => createHmac("sha256", secret).update(payload).digest();

export function issueSession(persona: Persona, nowSec = Math.floor(Date.now() / 1000), secret = getConfig().sessionSecret, ttl = getConfig().sessionTtlSeconds): string {
  const s: Session = { sid: randomBytes(16).toString("hex"), pid: persona.id, role: persona.role, hostelBlockId: persona.hostelBlockId, label: persona.label, exp: nowSec + ttl };
  const payload = b64(JSON.stringify(s));
  return `${payload}.${b64(sign(payload, secret))}`;
}

export function verifySession(token: string | undefined | null, nowSec = Math.floor(Date.now() / 1000), secret = getConfig().sessionSecret): Session | null {
  if (!token || token.length > 1024) return null;
  const [payload, mac, extra] = token.split(".");
  if (!payload || !mac || extra !== undefined) return null;
  const expected = sign(payload, secret);
  let given: Buffer;
  try { given = Buffer.from(mac, "base64url"); } catch { return null; }
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  let s: Session;
  try { s = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as Session; } catch { return null; }
  if (typeof s.exp !== "number" || s.exp <= nowSec) return null;
  // Defense in depth: role and block come from the server's persona table, not from the token body.
  const persona = PERSONAS.find((p) => p.id === s.pid);
  if (!persona || typeof s.sid !== "string") return null;
  return { sid: s.sid, pid: persona.id, role: persona.role, hostelBlockId: persona.hostelBlockId, label: persona.label, exp: s.exp };
}

export const cookieName = () => (getConfig().isProd ? "__Host-mm_session" : "mm_session");

export function readSession(req: Request): Session | null {
  const header = req.headers.get("cookie");
  if (!header) return null;
  const name = cookieName();
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i > 0 && part.slice(0, i).trim() === name) return verifySession(part.slice(i + 1).trim());
  }
  return null;
}

export function sessionCookie(value: string, maxAgeSec: number): string {
  const attrs = [`${cookieName()}=${value}`, "Path=/", "HttpOnly", "SameSite=Strict", `Max-Age=${maxAgeSec}`];
  if (getConfig().isProd) attrs.push("Secure");
  return attrs.join("; ");
}
export const clearCookie = () => sessionCookie("", 0);

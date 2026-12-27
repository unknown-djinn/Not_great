import { getConfig } from "@/lib/config";
import { db } from "@/lib/store";
import { handle, json } from "@/lib/security/guard";
import { HttpError } from "@/lib/security/errors";
import { PERSONAS, clearCookie, issueSession, sessionCookie } from "@/lib/security/session";
import { LoginBody } from "@/lib/schemas";
export const dynamic = "force-dynamic";

const mode = () => { const c = getConfig(); return { app: c.appMode, mcp: c.mockMcp ? "mock" : "live", ocr: c.mockOcr ? "mock" : "live", demoLogin: c.demoLogin }; };

export const GET = (req: Request) => handle(req, { name: "session.get", auth: false, rate: { limit: 60, windowMs: 60_000 } }, async ({ session }) => ({
  authenticated: !!session,
  user: session ? { label: session.label, role: session.role, hostelBlockId: session.hostelBlockId } : null,
  mode: mode(),
  personas: getConfig().demoLogin ? PERSONAS.map(({ id, label, role }) => ({ id, label, role })) : [],
}));

export const POST = (req: Request) => handle(req, { name: "session.login", auth: false, rate: { limit: 10, windowMs: 60_000 }, body: LoginBody, maxBodyBytes: 1024 }, async ({ body }) => {
  const cfg = getConfig();
  if (!cfg.demoLogin) throw new HttpError(403, "login_disabled", "Demo sign-in is switched off on this deployment.");
  const persona = PERSONAS.find((p) => p.id === body.personaId);
  if (!persona) throw new HttpError(422, "invalid_input", "Unknown demo role.");
  return json({ ok: true, user: { label: persona.label, role: persona.role, hostelBlockId: persona.hostelBlockId } }, 200, { "set-cookie": sessionCookie(issueSession(persona), cfg.sessionTtlSeconds) });
});

export const DELETE = (req: Request) => handle(req, { name: "session.logout", auth: false, rate: { limit: 20, windowMs: 60_000 } }, async ({ session }) => {
  if (session) db().messMenus.delete(session.sid); // signing out also deletes this person's mess-menu data
  return json({ ok: true }, 200, { "set-cookie": clearCookie() });
});

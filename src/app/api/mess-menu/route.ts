import { z } from "zod";
import { MessMenuSchema, sanitizeText } from "@/lib/mess/schema";
import { handle } from "@/lib/security/guard";
import { db } from "@/lib/store";
export const dynamic = "force-dynamic";

export const GET = (req: Request) => handle(req, { name: "mess.get", rate: { limit: 60, windowMs: 60_000 } }, async ({ session }) => ({ menu: db().messMenus.get(session!.sid) ?? null }));

// Save the student's corrected menu. The schema re-sanitises every dish name and note.
export const PUT = (req: Request) => handle(req, { name: "mess.save", rate: { limit: 20, windowMs: 60_000 }, body: z.object({ menu: MessMenuSchema }).strict(), maxBodyBytes: 96 * 1024 }, async ({ body, session }) => {
  const menu = { ...body.menu, cells: body.menu.cells.map((c) => ({ ...c, dishName: sanitizeText(c.dishName, 80) })), source: body.menu.source === "mock" ? "manual" as const : body.menu.source, verified: true };
  db().messMenus.set(session!.sid, menu);
  return { menu };
});

export const DELETE = (req: Request) => handle(req, { name: "mess.delete", rate: { limit: 20, windowMs: 60_000 } }, async ({ session }) => { db().messMenus.delete(session!.sid); return { deleted: true }; });

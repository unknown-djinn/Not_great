import { handle } from "@/lib/security/guard";
export const dynamic = "force-dynamic";
export const GET = (req: Request) => handle(req, { name: "health", auth: false, rate: { limit: 60, windowMs: 60_000 } }, async () => ({ ok: true }));

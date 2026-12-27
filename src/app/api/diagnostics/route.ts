import { entriesForSession } from "@/lib/diagnostics";
import { handle } from "@/lib/security/guard";
export const dynamic = "force-dynamic";
// Only the caller's own, already-redacted entries are returned.
export const GET = (req: Request) => handle(req, { name: "diagnostics", rate: { limit: 30, windowMs: 60_000 } }, async ({ session }) => ({ entries: entriesForSession(session!.sid) }));

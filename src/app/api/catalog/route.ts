import { handle } from "@/lib/security/guard";
import { loadRestaurants } from "@/lib/mcp/client";
export const dynamic = "force-dynamic";
export const GET = (req: Request) => handle(req, { name: "catalog", rate: { limit: 30, windowMs: 60_000 } }, async () => {
  const { source, restaurants, fallbackReason } = await loadRestaurants();
  return { source, ...(fallbackReason ? { fallbackReason } : {}), restaurants };
});

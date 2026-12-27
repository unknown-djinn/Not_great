import { toCatalog } from "@/lib/events";
import { loadRestaurants } from "@/lib/mcp/client";
import { rupeesToPaise } from "@/lib/money";
import { buildMessPlan } from "@/lib/mess/plan";
import { PlanBody } from "@/lib/schemas";
import { HttpError } from "@/lib/security/errors";
import { handle } from "@/lib/security/guard";
import { db } from "@/lib/store";
export const dynamic = "force-dynamic";

export const POST = (req: Request) => handle(req, { name: "mess.plan", rate: { limit: 15, windowMs: 60_000 }, body: PlanBody, maxBodyBytes: 8 * 1024 }, async ({ body, session }) => {
  const menu = db().messMenus.get(session!.sid);
  if (!menu) throw new HttpError(409, "no_menu", "Save your mess menu first.");
  const { restaurants, source, fallbackReason } = await loadRestaurants();
  const out = buildMessPlan(menu, { diet: body.diet, weeklyBudgetPaise: rupeesToPaise(body.weeklyBudgetRupees), hostelBlockId: session!.hostelBlockId, skipped: body.skipped, closed: body.closed, wantProtein: body.wantProtein }, toCatalog(restaurants));
  return { ...out, source, ...(fallbackReason ? { fallbackReason } : {}) };
});

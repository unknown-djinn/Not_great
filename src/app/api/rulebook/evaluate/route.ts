import { getConfig } from "@/lib/config";
import { resolveNow } from "@/lib/demoClock";
import { loadRestaurants } from "@/lib/mcp/client";
import { toCatalog } from "@/lib/events";
import { rupeesToPaise } from "@/lib/money";
import { HttpError } from "@/lib/security/errors";
import { handle } from "@/lib/security/guard";
import { EvaluateBody } from "@/lib/schemas";
import { applySwaps, bulkPrepMins, evaluateCampusRulebook, feesFor, repriceFees, type Swap } from "@/lib/rulebook";
import type { CartLine } from "@/lib/types";
export const dynamic = "force-dynamic";

export const POST = (req: Request) => handle(req, { name: "rulebook.evaluate", rate: { limit: 40, windowMs: 60_000 }, body: EvaluateBody, maxBodyBytes: 8 * 1024 }, async ({ body, session }) => {
  const cfg = getConfig();
  const { source, restaurants, fallbackReason } = await loadRestaurants();
  const r = restaurants.find((x) => x.id === body.restaurantId);
  if (!r) throw new HttpError(422, "invalid_input", "restaurantId: unknown restaurant.");
  // Prices and names come from the server's catalogue, never from the browser.
  const unavailable: string[] = r.open ? [] : [r.name];
  let lines: CartLine[] = body.lines.map((l) => {
    const item = r.menu.find((m) => m.id === l.itemId);
    if (!item) throw new HttpError(422, "invalid_input", `lines: unknown item "${l.itemId.slice(0, 24)}".`);
    if (!item.available) unavailable.push(item.name);
    return { lineId: `${r.id}:${item.id}`, restaurantId: r.id, itemId: item.id, name: item.name, diet: item.diet, category: item.category, unitPaise: item.pricePaise, qty: l.qty };
  });
  const nowMs = resolveNow(body.nowIso, cfg.appMode);
  const policy = { kind: "personal" as const, limitPaise: rupeesToPaise(body.budget.limitRupees), spentPaise: rupeesToPaise(body.budget.spentRupees) };
  const catalog = toCatalog(restaurants);
  const run = (ls: CartLine[]) => {
    const fees = feesFor(ls);
    const qty = ls.reduce((n, l) => n + l.qty, 0);
    return { fees, result: evaluateCampusRulebook({
      time: { nowMs, hostelBlockId: session!.hostelBlockId, legs: [{ restaurantId: r.id, restaurantName: r.name, prepMins: bulkPrepMins(r.prepMins, qty), travelMins: r.travelMins }], fasterOptions: restaurants.filter((x) => x.open && x.id !== r.id).map((x) => ({ restaurantId: x.id, name: x.name, totalMins: x.prepMins + x.travelMins })) },
      money: { lines: ls, fees, policy, catalog, unavailable },
    }) };
  };
  let out = run(lines);
  let swapApplied = false;
  if (body.applySwaps) {
    const swaps = (out.result.checks.find((c) => c.check === "money")?.diagnostics.swaps ?? []) as Swap[];
    if (swaps.length > 0) { lines = applySwaps(lines, swaps); out = run(lines); swapApplied = true; }
  }
  const fees = out.fees.taxesPaise === feesFor(lines).taxesPaise ? out.fees : repriceFees(lines, out.fees);
  return { source, ...(fallbackReason ? { fallbackReason } : {}), rulebook: out.result, cart: { restaurant: r.name, lines, fees }, swapApplied };
});

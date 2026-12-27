import { FEE_ASSUMPTIONS } from "../campus";
import { pct, sum } from "../money";
import type { CartLine, Diet, Fees, MenuItem, RestaurantOption } from "../types";
import type { TimeLeg } from "./time";

export interface DietMix { veg: number; nonVeg: number; jain: number }
export interface EventBrief { headcount: number; dietMix: DietMix }
export interface PlanResult {
  lines: CartLine[];
  fees: Fees;
  legs: TimeLeg[];
  unfulfilled: { diet: Diet; portions: number }[];
  notes: string[];
}

/** Turn ratios (or counts) into whole portions that add up exactly to headcount (largest remainder). */
export function portionsByDiet(headcount: number, mix: DietMix): Record<Diet, number> {
  if (!Number.isInteger(headcount) || headcount <= 0) throw new RangeError("headcount must be a positive integer");
  const raw = { veg: mix.veg, "non-veg": mix.nonVeg, jain: mix.jain } as Record<Diet, number>;
  const total = raw.veg + raw["non-veg"] + raw.jain;
  if (![mix.veg, mix.nonVeg, mix.jain].every((n) => Number.isFinite(n) && n >= 0) || total <= 0) throw new RangeError("dietary mix must be non-negative and not all zero");
  const entries = (Object.keys(raw) as Diet[]).map((k) => {
    const exact = (raw[k] / total) * headcount;
    return { k, floor: Math.floor(exact), frac: exact - Math.floor(exact) };
  });
  let left = headcount - sum(entries.map((e) => e.floor));
  entries.sort((a, b) => b.frac - a.frac);
  for (const e of entries) { if (left <= 0) break; e.floor += 1; left -= 1; }
  return Object.fromEntries(entries.map((e) => [e.k, e.floor])) as Record<Diet, number>;
}

const MAIN_EXCLUDED = new Set(["beverage", "dessert", "add-on"]);
/** Which dishes may serve each guest group: non-veg guests get non-veg dishes, veg guests get veg or jain, jain guests only jain. */
const compatible = (want: Diet, have: Diet) => (want === "non-veg" ? have === "non-veg" : want === "veg" ? have === "veg" || have === "jain" : have === "jain");

export const bulkPrepMins = (basePrep: number, portionsAtRestaurant: number) => basePrep + (portionsAtRestaurant > 10 ? Math.ceil(portionsAtRestaurant / 25) * FEE_ASSUMPTIONS.bulkPrepMinsPer25Portions : 0);

/** Multi-restaurant basket planner: respects diet mix, kitchen capacity and bulk prep time. Cheapest-first, with light variety. */
export function planEventBasket(brief: EventBrief, restaurants: RestaurantOption[]): PlanResult {
  const need = portionsByDiet(brief.headcount, brief.dietMix);
  const open = restaurants.filter((r) => r.open).sort((a, b) => a.prepMins + a.travelMins - (b.prepMins + b.travelMins));
  const capLeft = new Map(open.map((r) => [r.id, r.capacityPortions]));
  const linesMap = new Map<string, CartLine>();
  const unfulfilled: PlanResult["unfulfilled"] = [];
  const notes: string[] = [];

  const add = (r: RestaurantOption, item: MenuItem, diet: Diet, qty: number) => {
    const key = `${r.id}:${item.id}:${diet}`;
    const ex = linesMap.get(key);
    if (ex) ex.qty += qty;
    else linesMap.set(key, { lineId: key, restaurantId: r.id, itemId: item.id, name: item.name, diet, category: item.category, unitPaise: item.pricePaise, qty });
  };

  for (const diet of ["jain", "veg", "non-veg"] as Diet[]) {
    let remaining = need[diet];
    for (const r of open) {
      if (remaining <= 0) break;
      const cap = capLeft.get(r.id) ?? 0;
      if (cap <= 0) continue;
      const items = r.menu.filter((m) => m.available && !MAIN_EXCLUDED.has(m.category) && compatible(diet, m.diet)).sort((a, b) => a.pricePaise - b.pricePaise);
      const first = items[0];
      if (!first) continue;
      const take = Math.min(remaining, cap);
      const second = items[1];
      if (second && take >= 12) { // light variety: 60/40 across the two cheapest mains
        const a = Math.ceil(take * 0.6);
        add(r, first, diet, a); add(r, second, diet, take - a);
      } else add(r, first, diet, take);
      capLeft.set(r.id, cap - take);
      remaining -= take;
    }
    if (remaining > 0) unfulfilled.push({ diet, portions: remaining });
  }

  const lines = [...linesMap.values()];
  const byRest = new Map<string, number>();
  for (const l of lines) byRest.set(l.restaurantId, (byRest.get(l.restaurantId) ?? 0) + l.qty);
  const legs: TimeLeg[] = [...byRest.entries()].map(([rid, qty]) => {
    const r = open.find((x) => x.id === rid)!;
    return { restaurantId: rid, restaurantName: r.name, prepMins: bulkPrepMins(r.prepMins, qty), travelMins: r.travelMins };
  });
  if (byRest.size > 1) notes.push(`Split across ${byRest.size} restaurants because no single kitchen could take every portion.`);
  for (const u of unfulfilled) notes.push(`Couldn't find ${u.portions} ${u.diet} portion${u.portions > 1 ? "s" : ""} within kitchen capacity.`);

  const sub = sum(lines.map((l) => l.unitPaise * l.qty));
  const fees: Fees = {
    taxesPaise: pct(sub, FEE_ASSUMPTIONS.taxPercent),
    packagingPaise: sum(lines.map((l) => l.qty)) * FEE_ASSUMPTIONS.packagingPerPortionPaise,
    deliveryPaise: byRest.size * FEE_ASSUMPTIONS.deliveryPerRestaurantPaise,
    platformPaise: byRest.size * FEE_ASSUMPTIONS.platformPerRestaurantPaise,
  };
  return { lines, fees, legs, unfulfilled, notes };
}

/** Fees for an arbitrary set of lines (used for the single-student cart). */
export function feesFor(lines: CartLine[]): Fees {
  const rests = new Set(lines.map((l) => l.restaurantId)).size;
  const sub = sum(lines.map((l) => l.unitPaise * l.qty));
  return { taxesPaise: pct(sub, FEE_ASSUMPTIONS.taxPercent), packagingPaise: sum(lines.map((l) => l.qty)) * FEE_ASSUMPTIONS.packagingPerPortionPaise, deliveryPaise: rests * FEE_ASSUMPTIONS.deliveryPerRestaurantPaise, platformPaise: rests * FEE_ASSUMPTIONS.platformPerRestaurantPaise };
}

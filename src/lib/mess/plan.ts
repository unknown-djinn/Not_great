import { FEE_ASSUMPTIONS, getHostelBlock } from "../campus";
import { formatINR, type Paise } from "../money";
import { evaluateBudgetGuard, type CatalogItem } from "../rulebook/budget";
import type { CartLine, CheckResult, Diet } from "../types";
import { lowConfidenceCells, type Day, type MessMenu, type Slot } from "./schema";
import { DAYS, SLOTS } from "./schema";

export interface SlotRef { day: Day; slot: Slot }
export interface PlanPrefs { diet: Diet; weeklyBudgetPaise: Paise; hostelBlockId: string; skipped: SlotRef[]; closed: SlotRef[]; wantProtein: boolean }
export interface PlanSlot {
  slot: Slot;
  status: "mess_covered" | "swiggy_suggested" | "needs_review" | "over_budget" | "no_option";
  messDishes: string[];
  suggestion?: { restaurantId: string; itemId: string; name: string; pricePaise: Paise; reason: string };
  money?: CheckResult;
  notes: string[];
}
export interface MessPlan { days: { day: Day; slots: PlanSlot[] }[]; plannedPaise: Paise; budgetPaise: Paise }
export type PlanOutcome = { ok: true; plan: MessPlan } | { ok: false; reason: string; reviewCells: { day: Day; mealSlot: Slot; dishName: string }[] };

const SLOT_TIME: Record<Slot, string> = { breakfast: "08:30", lunch: "13:00", snacks: "17:00", dinner: "20:00" };
const PROTEIN = /\b(dal|daal|paneer|egg|chicken|mutton|fish|rajma|chole|chana|soya|sprouts|curd|tofu|lentil)\b/i;
const tokens = (s: string) => new Set(s.toLowerCase().split(/[^a-z]+/).filter((t) => t.length > 2));
const overlaps = (a: string, b: string) => { const A = tokens(a); for (const t of tokens(b)) if (A.has(t)) return true; return false; };
const dietOk = (want: Diet, have: Diet) => (want === "non-veg" ? true : want === "veg" ? have === "veg" || have === "jain" : have === "jain");
const same = (a: SlotRef, d: Day, s: Slot) => a.day === d && a.slot === s;

/** Dishes already in the cart that repeat what the mess serves that day. */
export function findMessOverlaps(lines: Pick<CartLine, "name">[], menu: MessMenu, day: Day): { cartItem: string; messDish: string }[] {
  const dayDishes = menu.cells.filter((c) => c.day === day).map((c) => c.dishName);
  return lines.flatMap((l) => dayDishes.filter((d) => overlaps(l.name, d)).map((d) => ({ cartItem: l.name, messDish: d })));
}

/** Slot-by-slot plan: what the mess covers, and where a Swiggy order fills a gap within budget and the hostel cutoff. */
export function buildMessPlan(menu: MessMenu, prefs: PlanPrefs, catalog: CatalogItem[]): PlanOutcome {
  const low = lowConfidenceCells(menu);
  if (!menu.verified && low.length > 0) {
    return { ok: false, reason: `${low.length} item${low.length > 1 ? "s were" : " was"} hard to read. Check and save the menu before planning.`, reviewCells: low.map(({ day, mealSlot, dishName }) => ({ day, mealSlot, dishName })) };
  }
  const block = getHostelBlock(prefs.hostelBlockId);
  let spent = 0;
  const days = DAYS.map((day) => {
    const dayDishes = menu.cells.filter((c) => c.day === day).map((c) => c.dishName);
    const slots: PlanSlot[] = SLOTS.map((slot) => {
      const messDishes = menu.cells.filter((c) => c.day === day && c.mealSlot === slot).map((c) => c.dishName);
      const skipped = prefs.skipped.some((s) => same(s, day, slot));
      const closed = prefs.closed.some((s) => same(s, day, slot));
      const notes: string[] = [];
      const lacksProtein = prefs.wantProtein && !skipped && !closed && messDishes.length > 0 && !messDishes.some((d) => PROTEIN.test(d));
      const empty = messDishes.length === 0;
      if (!skipped && !closed && !empty && !lacksProtein) return { slot, status: "mess_covered", messDishes, notes } satisfies PlanSlot;
      if (empty && !skipped && !closed) { notes.push("No dishes were read for this meal."); }
      const need = skipped ? "skipped" : closed ? "closed" : empty ? "unreadable" : "short on protein";
      if (empty && !skipped && !closed) return { slot, status: "needs_review", messDishes, notes } satisfies PlanSlot;

      const pool = catalog
        .filter((c) => c.available && dietOk(prefs.diet, c.diet) && (lacksProtein ? c.category === "add-on" && PROTEIN.test(c.name) : c.category === "main"))
        .filter((c) => !dayDishes.some((d) => overlaps(c.name, d))) // don't repeat something the mess serves that day
        .sort((a, b) => a.pricePaise - b.pricePaise);
      const pick = pool[0];
      if (!pick) return { slot, status: "no_option", messDishes, notes: [...notes, `Meal is ${need}, but no suitable Swiggy option was found.`] } satisfies PlanSlot;
      const line: CartLine = { lineId: pick.id, restaurantId: pick.restaurantId, itemId: pick.id, name: pick.name, diet: pick.diet, category: pick.category, unitPaise: pick.pricePaise, qty: 1 };
      const fees = { taxesPaise: Math.floor((pick.pricePaise * FEE_ASSUMPTIONS.taxPercent) / 100), packagingPaise: FEE_ASSUMPTIONS.packagingPerPortionPaise, deliveryPaise: FEE_ASSUMPTIONS.deliveryPerRestaurantPaise, platformPaise: FEE_ASSUMPTIONS.platformPerRestaurantPaise };
      const money = evaluateBudgetGuard({ lines: [line], fees, policy: { kind: "personal", limitPaise: prefs.weeklyBudgetPaise, spentPaise: spent }, catalog });
      if (money.status === "block") return { slot, status: "over_budget", messDishes, money, notes: [...notes, `Meal is ${need}, but the weekly budget would be exceeded.`] } satisfies PlanSlot;
      spent += Number(money.diagnostics.finalPaise);
      if (block && SLOT_TIME[slot] > block.cutoff) notes.push(`${block.name} cutoff is ${block.cutoff}, so have this delivered earlier in the day and keep it for ${slot}.`);
      return { slot, status: "swiggy_suggested", messDishes, suggestion: { restaurantId: pick.restaurantId, itemId: pick.id, name: pick.name, pricePaise: pick.pricePaise, reason: lacksProtein ? "Adds protein to a mess meal that has little" : `Fills a ${need} meal` }, money, notes } satisfies PlanSlot;
    });
    return { day, slots };
  });
  return { ok: true, plan: { days, plannedPaise: spent, budgetPaise: prefs.weeklyBudgetPaise } };
}

export const planSummary = (p: MessPlan) => `${formatINR(p.plannedPaise)} planned of ${formatINR(p.budgetPaise)}`;

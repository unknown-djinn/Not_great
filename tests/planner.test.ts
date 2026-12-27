import { describe, expect, it } from "vitest";
import { FIXTURE_RESTAURANTS } from "@/lib/mcp/fixtures";
import { bulkPrepMins, planEventBasket, portionsByDiet } from "@/lib/rulebook/planner";

describe("portionsByDiet (largest remainder)", () => {
  it("always adds up to the headcount", () => {
    for (const [h, m] of [[60, { veg: 40, nonVeg: 15, jain: 5 }], [7, { veg: 1, nonVeg: 1, jain: 1 }], [100, { veg: 0.5, nonVeg: 0.3, jain: 0.2 }], [1, { veg: 0, nonVeg: 0, jain: 1 }]] as const) {
      const p = portionsByDiet(h, m); expect(p.veg + p["non-veg"] + p.jain).toBe(h);
    }
    expect(portionsByDiet(60, { veg: 40, nonVeg: 15, jain: 5 })).toEqual({ veg: 40, "non-veg": 15, jain: 5 });
  });
  it("rejects nonsense", () => {
    expect(() => portionsByDiet(0, { veg: 1, nonVeg: 0, jain: 0 })).toThrow(); expect(() => portionsByDiet(10, { veg: 0, nonVeg: 0, jain: 0 })).toThrow();
    expect(() => portionsByDiet(10, { veg: -1, nonVeg: 2, jain: 0 })).toThrow(); expect(() => portionsByDiet(2.5, { veg: 1, nonVeg: 0, jain: 0 })).toThrow();
  });
});

describe("multi-restaurant event basket planner", () => {
  const brief = { headcount: 60, dietMix: { veg: 40, nonVeg: 15, jain: 5 } };
  it("covers every portion, respects the diet mix and splits across kitchens when one can't take it all", () => {
    const p = planEventBasket(brief, FIXTURE_RESTAURANTS);
    const qty = (d: string) => p.lines.filter((l) => l.diet === d).reduce((n, l) => n + l.qty, 0);
    expect(qty("veg")).toBe(40); expect(qty("non-veg")).toBe(15); expect(qty("jain")).toBe(5);
    expect(p.unfulfilled).toEqual([]); expect(p.legs.length).toBeGreaterThan(1); expect(p.notes.join(" ")).toMatch(/Split across/);
  });
  it("never uses closed restaurants, never exceeds kitchen capacity, never puts non-jain food in a jain portion", () => {
    const p = planEventBasket(brief, FIXTURE_RESTAURANTS);
    expect(p.lines.some((l) => l.restaurantId === "r-late")).toBe(false);
    for (const r of FIXTURE_RESTAURANTS) expect(p.lines.filter((l) => l.restaurantId === r.id).reduce((n, l) => n + l.qty, 0)).toBeLessThanOrEqual(r.capacityPortions);
    expect(p.lines.filter((l) => l.diet === "jain").every((l) => ["sj-jthali", "tt-jmeal"].includes(l.itemId))).toBe(true);
    expect(p.lines.every((l) => !["beverage", "dessert", "add-on"].includes(l.category))).toBe(true);
  });
  it("non-veg guests are served non-veg dishes, not the cheapest dish overall", () => {
    const p = planEventBasket(brief, FIXTURE_RESTAURANTS);
    const nv = p.lines.filter((l) => l.diet === "non-veg");
    expect(nv.length).toBeGreaterThan(0);
    expect(nv.every((l) => FIXTURE_RESTAURANTS.flatMap((r) => r.menu).find((m) => m.id === l.itemId)!.diet === "non-veg")).toBe(true);
  });
  it("reports what it couldn't fulfil instead of silently dropping it", () => {
    const p = planEventBasket({ headcount: 500, dietMix: { veg: 1, nonVeg: 0, jain: 0 } }, FIXTURE_RESTAURANTS);
    expect(p.unfulfilled[0]?.portions).toBeGreaterThan(0); expect(p.notes.join(" ")).toMatch(/Couldn't find/);
  });
  it("bigger orders take longer to prepare", () => { expect(bulkPrepMins(20, 5)).toBe(20); expect(bulkPrepMins(20, 30)).toBe(40); expect(bulkPrepMins(20, 60)).toBe(50); });
  it("returns an empty basket when nothing is open", () => expect(planEventBasket(brief, FIXTURE_RESTAURANTS.map((r) => ({ ...r, open: false }))).lines).toEqual([]));
  it("prices include taxes, packaging and one delivery + platform fee per restaurant", () => {
    const p = planEventBasket(brief, FIXTURE_RESTAURANTS);
    expect(p.fees.deliveryPaise).toBe(3500 * p.legs.length); expect(p.fees.platformPaise).toBe(600 * p.legs.length); expect(p.fees.packagingPaise).toBe(500 * 60);
  });
});

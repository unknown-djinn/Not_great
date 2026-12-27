import { describe, expect, it } from "vitest";
import { applySwaps, evaluateBudgetGuard, finalPrice, repriceFees, suggestSwaps, subtotal, type BudgetPolicy } from "@/lib/rulebook/budget";
import { catalog, fees, line } from "./helpers";

const personal = (limitPaise: number, spentPaise = 0): BudgetPolicy => ({ kind: "personal", limitPaise, spentPaise });
const event = (totalCapPaise: number, perHeadCapPaise: number, headcount: number): BudgetPolicy => ({ kind: "event", totalCapPaise, perHeadCapPaise, headcount });

describe("Money: Budget Guard", () => {
  it("shows the true final price including every fee", () => {
    expect(finalPrice([line()], fees())).toBe(9000 + 450 + 500 + 3500 + 600);
    const r = evaluateBudgetGuard({ lines: [line()], fees: fees(), policy: personal(30000) });
    expect(r.status).toBe("pass"); expect(r.diagnostics.finalPaise).toBe(14050);
  });
  it("warns near the limit and blocks over it", () => {
    expect(evaluateBudgetGuard({ lines: [line()], fees: fees(), policy: personal(15000) }).status).toBe("warn");
    const b = evaluateBudgetGuard({ lines: [line()], fees: fees(), policy: personal(12000) });
    expect(b.status).toBe("block"); expect(b.reason).toMatch(/over your remaining/);
  });
  it("accounts for money already spent, and an already-used-up budget", () => {
    expect(evaluateBudgetGuard({ lines: [line()], fees: fees(), policy: personal(30000, 20000) }).status).toBe("block");
    expect(evaluateBudgetGuard({ lines: [line()], fees: fees(), policy: personal(10000, 10000) }).reason).toMatch(/used up/);
  });
  it("hidden fees can push a borderline cart over", () => {
    const l = [line({ unitPaise: 10000 })];
    expect(evaluateBudgetGuard({ lines: l, fees: fees({ taxesPaise: 0, packagingPaise: 0, deliveryPaise: 0, platformPaise: 0 }), policy: personal(10000) }).status).toBe("warn");
    expect(evaluateBudgetGuard({ lines: l, fees: fees(), policy: personal(10000) }).status).toBe("block");
  });

  const big = [line({ unitPaise: 9000, qty: 60 })];
  const bigFees = fees({ taxesPaise: 27000, packagingPaise: 30000 }); // final 601,100
  it("event: per-head cap passed while the total is fine", () => {
    const r = evaluateBudgetGuard({ lines: big, fees: bigFees, policy: event(700000, 10000, 60) });
    expect(r.status).toBe("block"); expect(r.reason).toMatch(/Per-head cost .* passes .* even though the total/);
  });
  it("event: total over while per-head is fine", () => {
    const r = evaluateBudgetGuard({ lines: big, fees: bigFees, policy: event(600000, 7000, 100) });
    expect(r.status).toBe("block"); expect(r.reason).toMatch(/Total .* passes .* even though the per-head/);
  });
  it("event: both caps fine passes, close to a cap warns", () => {
    expect(evaluateBudgetGuard({ lines: big, fees: bigFees, policy: event(900000, 15000, 60) }).status).toBe("pass");
    expect(evaluateBudgetGuard({ lines: big, fees: bigFees, policy: event(640000, 15000, 60) }).status).toBe("warn");
  });
  it("event: rejects a zero or fractional headcount", () => {
    expect(evaluateBudgetGuard({ lines: big, fees: bigFees, policy: event(1, 1, 0) }).status).toBe("block");
    expect(evaluateBudgetGuard({ lines: big, fees: bigFees, policy: event(1, 1, 2.5) }).status).toBe("block");
  });
  it("blocks when an item went out of stock or closed mid-flow", () => {
    const r = evaluateBudgetGuard({ lines: [line()], fees: fees(), policy: personal(99999), unavailable: ["Veg Meals"] });
    expect(r.status).toBe("block"); expect(r.reason).toMatch(/Veg Meals .* unavailable/);
  });
  it("empty carts warn instead of crashing", () => expect(evaluateBudgetGuard({ lines: [], fees: fees(), policy: personal(100) }).status).toBe("warn"));

  describe("one-tap cheaper swap", () => {
    const three = [line({ qty: 3 })]; // final 33,950
    it("offers a same-restaurant, same-category, diet-safe cheaper item and resolves the overage", () => {
      const cat = [...catalog, { id: "tt-cheap", name: "Mini Meal", pricePaise: 6000, diet: "veg" as const, category: "main", available: true, restaurantId: "r-tiffin" }];
      const r = evaluateBudgetGuard({ lines: three, fees: fees({ taxesPaise: 1350, packagingPaise: 1500 }), policy: personal(30000), catalog: cat });
      expect(r.status).toBe("block");
      const { swaps, resolves } = suggestSwaps(three, cat, 3950);
      expect(resolves).toBe(true); expect(swaps[0]?.toName).toBe("Mini Meal");
      const after = applySwaps(three, swaps);
      expect(after[0]?.unitPaise).toBe(6000); expect(subtotal(after)).toBe(18000);
      const f = repriceFees(after, fees({ taxesPaise: 1350, packagingPaise: 1500 }));
      expect(f.taxesPaise).toBe(900);
      expect(evaluateBudgetGuard({ lines: after, fees: f, policy: personal(30000), catalog: cat }).status).not.toBe("block");
    });
    it("never swaps a veg or jain line into non-veg, and never into unavailable items", () => {
      const cat = [{ id: "x1", name: "Cheap Chicken", pricePaise: 1000, diet: "non-veg" as const, category: "main", available: true, restaurantId: "r-tiffin" }, { id: "x2", name: "Cheap Veg Gone", pricePaise: 1000, diet: "veg" as const, category: "main", available: false, restaurantId: "r-tiffin" }];
      expect(suggestSwaps(three, cat, 100).swaps).toHaveLength(0);
      const jain = [line({ diet: "jain", itemId: "tt-jmeal", unitPaise: 11000 })];
      expect(suggestSwaps(jain, catalog.filter((c) => c.diet === "veg"), 100).swaps).toHaveLength(0);
    });
    it("says so when no cheaper swap exists", () => {
      const r = evaluateBudgetGuard({ lines: [line({ unitPaise: 100 })], fees: fees(), policy: personal(1000), catalog: [] });
      expect(r.status).toBe("block"); expect(r.diagnostics.noSwapAvailable).toBe(true);
    });
  });
});

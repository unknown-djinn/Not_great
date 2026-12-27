import { describe, expect, it } from "vitest";
import { ceilDiv, formatINR, pct, rupeesToPaise, splitEvenly, sum } from "@/lib/money";

describe("money (integer paise)", () => {
  it("converts rupees without float drift", () => { expect(rupeesToPaise(0.1 + 0.2)).toBe(30); expect(rupeesToPaise(1234.56)).toBe(123456); });
  it("rejects non-finite amounts", () => { expect(() => rupeesToPaise(NaN)).toThrow(); expect(() => rupeesToPaise(Infinity)).toThrow(); });
  it("formats with Indian digit grouping", () => {
    expect(formatINR(0)).toBe("₹0"); expect(formatINR(12000)).toBe("₹120"); expect(formatINR(150050)).toBe("₹1,500.50"); expect(formatINR(123456789)).toBe("₹12,34,567.89"); expect(formatINR(-500)).toBe("-₹5");
  });
  it("splits so shares always add up exactly", () => {
    for (const [total, n] of [[100, 3], [1, 7], [600000, 60], [601100, 60], [0, 5]] as const) { const parts = splitEvenly(total, n); expect(parts).toHaveLength(n); expect(sum(parts)).toBe(total); expect(Math.max(...parts) - Math.min(...parts)).toBeLessThanOrEqual(1); }
    expect(() => splitEvenly(100, 0)).toThrow(); expect(() => splitEvenly(100, 1.5)).toThrow();
  });
  it("rounds percentages half-up in integers", () => { expect(pct(9000, 5)).toBe(450); expect(pct(9010, 5)).toBe(451); expect(pct(10, 5)).toBe(1); });
  it("ceilDiv rounds up and guards zero", () => { expect(ceilDiv(601100, 60)).toBe(10019); expect(() => ceilDiv(1, 0)).toThrow(); });
});

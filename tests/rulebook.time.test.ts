import { describe, expect, it } from "vitest";
import { cutoffMs, evaluateTimeFeasibility } from "@/lib/rulebook/time";
import { ist } from "./helpers";

const leg = (prep: number, travel: number, name = "Tiffin Tales", id = "r1") => ({ restaurantId: id, restaurantName: name, prepMins: prep, travelMins: travel });

describe("Time: Gate-Aware Feasibility", () => {
  it("computes the cutoff in campus time", () => { expect(cutoffMs(ist(18, 0), "19:00")).toBe(ist(19, 0)); expect(cutoffMs(ist(18, 0), "19:00", 1)).toBe(ist(19, 0) + 86_400_000); });
  it("rejects a malformed cutoff", () => expect(() => cutoffMs(0, "7pm")).toThrow());

  it("passes with room to spare and says how much", () => {
    const r = evaluateTimeFeasibility({ nowMs: ist(18, 0), hostelBlockId: "HB-A", legs: [leg(18, 9)] });
    expect(r.status).toBe("pass"); expect(r.reason).toMatch(/23 min to spare/); expect(r.diagnostics.orderWithinMins).toBe(23);
  });
  it("warns when the margin is under 10 minutes", () => {
    const r = evaluateTimeFeasibility({ nowMs: ist(18, 20), hostelBlockId: "HB-A", legs: [leg(18, 9)] });
    expect(r.status).toBe("warn"); expect(r.reason).toMatch(/Tight/);
  });
  it("blocks when handoff buffer pushes arrival past the cutoff even though the rider ETA alone looks close", () => {
    const now = ist(18, 25); // rider reaches gate 18:52, but handoff done 19:02
    const r = evaluateTimeFeasibility({ nowMs: now, hostelBlockId: "HB-A", legs: [leg(18, 9)] });
    expect(r.status).toBe("block"); expect(r.reason).toMatch(/after the 19:00 cutoff/);
    expect(r.alternatives.map((a) => a.kind)).toEqual(expect.arrayContaining(["next_day_slot", "pickup", "mocked_recovery"]));
    expect(r.alternatives.find((a) => a.kind === "mocked_recovery")?.proposed).toBe(true);
  });
  it("blocks at and after the cutoff itself", () => {
    expect(evaluateTimeFeasibility({ nowMs: ist(19, 0), hostelBlockId: "HB-A", legs: [leg(1, 1)] }).status).toBe("block");
    expect(evaluateTimeFeasibility({ nowMs: ist(19, 5), hostelBlockId: "HB-A", legs: [leg(1, 1)] }).reason).toMatch(/already passed/);
  });
  it("uses the hostel block's own cutoff (7 PM vs 9 PM)", () => {
    const now = ist(19, 30), legs = [leg(15, 10)];
    expect(evaluateTimeFeasibility({ nowMs: now, hostelBlockId: "HB-A", legs }).status).toBe("block");
    expect(evaluateTimeFeasibility({ nowMs: now, hostelBlockId: "HB-B", legs }).status).toBe("pass");
  });
  it("multi-restaurant: the slow leg misses while the fast leg makes it, and says so", () => {
    const r = evaluateTimeFeasibility({ nowMs: ist(18, 10), hostelBlockId: "HB-A", legs: [leg(18, 9, "Fast Place", "a"), leg(30, 15, "Slow Place", "b")], fasterOptions: [{ restaurantId: "c", name: "Quick Bites", totalMins: 20 }] });
    expect(r.status).toBe("block"); expect(r.reason).toMatch(/Slow Place/);
    const legs = r.diagnostics.legs as { restaurant: string; makesCutoff: boolean }[];
    expect(legs.find((l) => l.restaurant === "Fast Place")?.makesCutoff).toBe(true); expect(legs.find((l) => l.restaurant === "Slow Place")?.makesCutoff).toBe(false);
    expect(r.alternatives.some((a) => a.kind === "faster_restaurant" && /Quick Bites/.test(a.label))).toBe(true);
  });
  it("bulk orders get a bigger handoff buffer", () => {
    const base = { nowMs: ist(18, 0), hostelBlockId: "HB-A", legs: [leg(18, 9)] };
    expect(evaluateTimeFeasibility(base).diagnostics.handoffBufferMins).toBe(10);
    expect(evaluateTimeFeasibility({ ...base, bulk: true }).diagnostics.handoffBufferMins).toBe(20);
  });
  it("warns when it beats the cutoff but misses the requested arrival time", () => {
    const r = evaluateTimeFeasibility({ nowMs: ist(17, 0), hostelBlockId: "HB-A", legs: [leg(18, 9)], targetArrivalMs: ist(17, 15) });
    expect(r.status).toBe("warn"); expect(r.reason).toMatch(/after your 5:15 PM target/);
  });
  it("rolls over midnight: a late-night request is blocked, a post-midnight one sees today's cutoff", () => {
    const late = evaluateTimeFeasibility({ nowMs: ist(23, 30), hostelBlockId: "HB-B", legs: [leg(10, 10)] });
    expect(late.status).toBe("block"); expect(late.alternatives.find((a) => a.kind === "next_day_slot")?.detail).toMatch(/tomorrow/);
    expect(evaluateTimeFeasibility({ nowMs: ist(24, 30), hostelBlockId: "HB-B", legs: [leg(10, 10)] }).status).toBe("pass"); // 00:30 next day, cutoff 21:00 is ahead
  });
  it("handles unknown blocks and empty carts without throwing", () => {
    expect(evaluateTimeFeasibility({ nowMs: ist(18), hostelBlockId: "HB-Z", legs: [leg(1, 1)] }).status).toBe("block");
    expect(evaluateTimeFeasibility({ nowMs: ist(18), hostelBlockId: "HB-A", legs: [] }).status).toBe("warn");
  });
});

import { FEE_ASSUMPTIONS } from "../campus";
import { ceilDiv, formatINR, pct, sum, type Paise } from "../money";
import type { Alternative, CartLine, CheckResult, Fees, MenuItem, Status } from "../types";

export type BudgetPolicy =
  | { kind: "personal"; limitPaise: Paise; spentPaise: Paise }
  | { kind: "event"; totalCapPaise: Paise; perHeadCapPaise: Paise; headcount: number };

export type CatalogItem = MenuItem & { restaurantId: string };
export interface Swap { lineId: string; fromName: string; toItemId: string; toName: string; restaurantId: string; unitPaise: Paise; savingPaise: Paise }
export interface BudgetInput {
  lines: CartLine[];
  fees: Fees;
  policy: BudgetPolicy;
  catalog?: CatalogItem[];
  /** Names of items/restaurants that went out of stock or closed mid-flow. */
  unavailable?: string[];
}

export const subtotal = (lines: CartLine[]): Paise => sum(lines.map((l) => l.unitPaise * l.qty));
export const feesTotal = (f: Fees): Paise => f.taxesPaise + f.packagingPaise + f.deliveryPaise + f.platformPaise;
export const finalPrice = (lines: CartLine[], f: Fees): Paise => subtotal(lines) + feesTotal(f);
export const portions = (lines: CartLine[]): number => sum(lines.map((l) => l.qty));

const dietOk = (lineDiet: CartLine["diet"], candDiet: MenuItem["diet"]) =>
  lineDiet === "non-veg" ? true : lineDiet === "veg" ? candDiet === "veg" || candDiet === "jain" : candDiet === "jain";

/** Largest saving per line from a cheaper, same-restaurant, same-category, diet-compatible, available item. */
export function suggestSwaps(lines: CartLine[], catalog: CatalogItem[], overByPaise: Paise, taxPercent = FEE_ASSUMPTIONS.taxPercent): { swaps: Swap[]; resolves: boolean; savedPaise: Paise } {
  const options: Swap[] = [];
  for (const line of lines) {
    const cands = catalog
      .filter((c) => c.restaurantId === line.restaurantId && c.category === line.category && c.available && c.id !== line.itemId && c.pricePaise < line.unitPaise && dietOk(line.diet, c.diet))
      .sort((a, b) => a.pricePaise - b.pricePaise);
    const best = cands[0];
    if (!best) continue;
    const raw = (line.unitPaise - best.pricePaise) * line.qty;
    options.push({ lineId: line.lineId, fromName: line.name, toItemId: best.id, toName: best.name, restaurantId: line.restaurantId, unitPaise: best.pricePaise, savingPaise: raw + pct(raw, taxPercent) });
  }
  options.sort((a, b) => b.savingPaise - a.savingPaise);
  const chosen: Swap[] = [];
  let saved = 0;
  for (const o of options) {
    if (saved >= overByPaise) break;
    chosen.push(o);
    saved += o.savingPaise;
  }
  return { swaps: chosen, resolves: saved >= overByPaise && overByPaise > 0, savedPaise: saved };
}

/** Apply swaps and return new lines (pure). */
export function applySwaps(lines: CartLine[], swaps: Swap[]): CartLine[] {
  const byLine = new Map(swaps.map((s) => [s.lineId, s]));
  return lines.map((l) => {
    const s = byLine.get(l.lineId);
    return s ? { ...l, itemId: s.toItemId, name: s.toName, unitPaise: s.unitPaise } : l;
  });
}

/** Re-price fees after swaps (tax tracks the subtotal; other fees are unchanged). */
export const repriceFees = (lines: CartLine[], f: Fees, taxPercent = FEE_ASSUMPTIONS.taxPercent): Fees => ({ ...f, taxesPaise: pct(subtotal(lines), taxPercent) });

export function evaluateBudgetGuard(input: BudgetInput): CheckResult {
  const { lines, fees, policy } = input;
  const alternatives: Alternative[] = [];
  const sub = subtotal(lines);
  const fin = sub + feesTotal(fees);
  const diagnostics: Record<string, unknown> = {
    subtotalPaise: sub, feesPaise: feesTotal(fees), finalPaise: fin, finalDisplay: formatINR(fin),
    fees: { taxes: formatINR(fees.taxesPaise), packaging: formatINR(fees.packagingPaise), delivery: formatINR(fees.deliveryPaise), platform: formatINR(fees.platformPaise) },
  };

  if (input.unavailable && input.unavailable.length > 0) {
    return { check: "money", status: "block", reason: `${input.unavailable.join(", ")} just became unavailable, so this price is no longer valid. Swap it and check again.`, diagnostics: { ...diagnostics, unavailable: input.unavailable }, alternatives: [{ kind: "cheaper_swap", label: "Pick an available substitute" }] };
  }
  if (lines.length === 0) {
    return { check: "money", status: "warn", reason: "Add items to see the true final price.", diagnostics, alternatives };
  }

  let status: Status = "pass";
  let reason = "";
  let overBy = 0;

  if (policy.kind === "personal") {
    const remaining = policy.limitPaise - policy.spentPaise;
    diagnostics.remainingPaise = remaining;
    if (fin > remaining) {
      status = "block"; overBy = fin - Math.max(0, remaining);
      reason = remaining <= 0 ? `Your budget is already used up; this order's final price is ${formatINR(fin)}.` : `Final price ${formatINR(fin)} (with fees) is ${formatINR(fin - remaining)} over your remaining ${formatINR(remaining)}.`;
    } else if (fin * 10 >= remaining * 9) {
      status = "warn"; reason = `Final price ${formatINR(fin)} uses almost all of your remaining ${formatINR(remaining)}.`;
    } else {
      reason = `Final price ${formatINR(fin)} fits your remaining ${formatINR(remaining)}.`;
    }
  } else {
    if (!Number.isInteger(policy.headcount) || policy.headcount <= 0) {
      return { check: "money", status: "block", reason: "Headcount must be a whole number above zero.", diagnostics, alternatives };
    }
    const perHead = ceilDiv(fin, policy.headcount);
    const totalOver = fin > policy.totalCapPaise;
    const headOver = perHead > policy.perHeadCapPaise;
    Object.assign(diagnostics, { perHeadPaise: perHead, perHeadDisplay: formatINR(perHead), totalCapPaise: policy.totalCapPaise, perHeadCapPaise: policy.perHeadCapPaise });
    if (totalOver || headOver) {
      status = "block";
      const allowed = Math.min(policy.totalCapPaise, policy.perHeadCapPaise * policy.headcount);
      overBy = fin - allowed;
      if (headOver && !totalOver) reason = `Per-head cost ${formatINR(perHead)} passes the ${formatINR(policy.perHeadCapPaise)} cap, even though the total ${formatINR(fin)} is within ${formatINR(policy.totalCapPaise)}.`;
      else if (totalOver && !headOver) reason = `Total ${formatINR(fin)} passes the ${formatINR(policy.totalCapPaise)} event budget, even though the per-head cost ${formatINR(perHead)} is within its cap.`;
      else reason = `Total ${formatINR(fin)} and per-head ${formatINR(perHead)} are both over the event caps.`;
    } else if (fin * 10 >= policy.totalCapPaise * 9 || perHead * 10 >= policy.perHeadCapPaise * 9) {
      status = "warn"; reason = `Within caps, but close: total ${formatINR(fin)} of ${formatINR(policy.totalCapPaise)}, ${formatINR(perHead)} per head of ${formatINR(policy.perHeadCapPaise)}.`;
    } else {
      reason = `Total ${formatINR(fin)} and ${formatINR(perHead)} per head are within the event caps.`;
    }
  }

  if (status !== "pass" && input.catalog && overBy > 0) {
    const { swaps, resolves, savedPaise } = suggestSwaps(lines, input.catalog, overBy);
    diagnostics.swaps = swaps;
    diagnostics.swapSavesPaise = savedPaise;
    if (swaps.length > 0) alternatives.push({ kind: "cheaper_swap", label: resolves ? `Swap ${swaps.length} item${swaps.length > 1 ? "s" : ""} to get under budget` : "Swaps help, but not enough on their own", detail: `Saves about ${formatINR(savedPaise)}.` });
    else { diagnostics.noSwapAvailable = true; alternatives.push({ kind: "cheaper_swap", label: "No cheaper swap is available within these restaurants", detail: "Remove items, reduce quantity, or raise the budget." }); }
  }
  return { check: "money", status, reason, diagnostics, alternatives };
}

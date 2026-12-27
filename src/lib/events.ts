import "server-only";
import { evaluateCampusRulebook, type RulebookResult } from "./rulebook";
import type { CatalogItem } from "./rulebook/budget";
import type { TimeLeg } from "./rulebook/time";
import type { RestaurantOption, Role } from "./types";
import type { Society, StoredEvent } from "./store";

export const toCatalog = (rs: RestaurantOption[]): CatalogItem[] => rs.flatMap((r) => r.menu.map((m) => ({ ...m, restaurantId: r.id })));

/** Items or restaurants that are gone or closed compared with the current catalogue. */
export function findUnavailable(lines: StoredEvent["lines"], rs: RestaurantOption[]): string[] {
  const out = new Set<string>();
  for (const l of lines) {
    const r = rs.find((x) => x.id === l.restaurantId);
    if (!r || !r.open) { out.add(r?.name ?? "A restaurant"); continue; }
    const item = r.menu.find((m) => m.id === l.itemId);
    if (!item || !item.available) out.add(l.name);
  }
  return [...out];
}

/** Run the full Campus Rulebook for an event at a given stage, using the event's own demo clock. */
export function evaluateEvent(ev: StoredEvent, society: Society, stage: "plan" | "place", actorRole: Role, rs: RestaurantOption[], realNowMs = Date.now()): RulebookResult {
  const nowMs = realNowMs + ev.clockOffsetMs;
  const slowest = ev.legs.reduce((a, b) => (b.prepMins + b.travelMins > a.prepMins + a.travelMins ? b : a), ev.legs[0] as TimeLeg);
  const faster = slowest
    ? rs.filter((r) => r.open && !ev.legs.some((l) => l.restaurantId === r.id)).map((r) => ({ restaurantId: r.id, name: r.name, totalMins: r.prepMins + r.travelMins }))
    : [];
  return evaluateCampusRulebook({
    permission: { stage, actorRole, action: "evaluate", totalPaise: ev.lines.reduce((n, l) => n + l.unitPaise * l.qty, 0) + ev.fees.taxesPaise + ev.fees.packagingPaise + ev.fees.deliveryPaise + ev.fees.platformPaise, autoApproveBelowPaise: society.autoApproveBelowPaise, eventStatus: ev.status },
    time: { nowMs, hostelBlockId: ev.brief.hostelBlockId, legs: ev.legs, bulk: true, ...(ev.brief.targetArrivalMs !== undefined ? { targetArrivalMs: ev.brief.targetArrivalMs } : {}), fasterOptions: faster },
    money: { lines: ev.lines, fees: ev.fees, policy: { kind: "event", totalCapPaise: ev.brief.totalCapPaise, perHeadCapPaise: ev.brief.perHeadCapPaise, headcount: ev.brief.headcount }, catalog: toCatalog(rs), unavailable: findUnavailable(ev.lines, rs) },
  });
}

import { CAMPUS, FEE_ASSUMPTIONS, getHostelBlock } from "../campus";
import type { Alternative, CheckResult, Status } from "../types";

export interface TimeLeg { restaurantId: string; restaurantName?: string; prepMins: number; travelMins: number }
export interface FasterOption { restaurantId: string; name: string; totalMins: number }
export interface TimeInput {
  nowMs: number;
  hostelBlockId: string;
  legs: TimeLeg[];
  bulk?: boolean;
  handoffBufferMins?: number;
  targetArrivalMs?: number;
  fasterOptions?: FasterOption[];
}

const MIN = 60_000;
const DAY = 86_400_000;

/** Cutoff instant (UTC ms) for the campus-local day that contains `nowMs`, shifted by `dayOffset` days. */
export function cutoffMs(nowMs: number, cutoffHHmm: string, dayOffset = 0, utcOffsetMinutes = CAMPUS.utcOffsetMinutes): number {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(cutoffHHmm);
  if (!m) throw new RangeError(`invalid cutoff "${cutoffHHmm}"`);
  const localNow = nowMs + utcOffsetMinutes * MIN;
  const dayStartLocal = Math.floor(localNow / DAY) * DAY;
  const cutoffLocal = dayStartLocal + (dayOffset * DAY) + Number(m[1]) * 3_600_000 + Number(m[2]) * MIN;
  return cutoffLocal - utcOffsetMinutes * MIN;
}

const fmtClock = (ms: number, off = CAMPUS.utcOffsetMinutes) => {
  const d = new Date(ms + off * MIN);
  const hh = d.getUTCHours();
  const mm = String(d.getUTCMinutes()).padStart(2, "0");
  const h12 = hh % 12 === 0 ? 12 : hh % 12;
  return `${h12}:${mm} ${hh < 12 ? "AM" : "PM"}`;
};

/** Gate-Aware Feasibility: now + prep + travel to gate + handoff buffer must land before the hostel block's cutoff. */
export function evaluateTimeFeasibility(input: TimeInput): CheckResult {
  const block = getHostelBlock(input.hostelBlockId);
  if (!block) {
    return { check: "time", status: "block", reason: "This hostel block has no cutoff configured, so delivery can't be promised.", diagnostics: { hostelBlockId: input.hostelBlockId }, alternatives: [] };
  }
  if (input.legs.length === 0) {
    return { check: "time", status: "warn", reason: "Add items before the gate time can be checked.", diagnostics: {}, alternatives: [] };
  }
  const buffer = input.handoffBufferMins ?? (input.bulk ? FEE_ASSUMPTIONS.bulkHandoffBufferMins : FEE_ASSUMPTIONS.handoffBufferMins);
  const cutoff = cutoffMs(input.nowMs, block.cutoff);
  const legs = input.legs.map((l) => {
    const totalMins = l.prepMins + l.travelMins;
    const arrivalMs = input.nowMs + totalMins * MIN;
    return { ...l, totalMins, arrivalMs, handoffDoneMs: arrivalMs + buffer * MIN };
  });
  const slowest = legs.reduce((a, b) => (b.totalMins > a.totalMins ? b : a));
  const marginMs = cutoff - slowest.handoffDoneMs;
  const orderByMs = cutoff - (slowest.totalMins + buffer) * MIN;
  const diagnostics: Record<string, unknown> = {
    hostelBlockId: block.id,
    cutoff: block.cutoff,
    handoffBufferMins: buffer,
    slowestLeg: slowest.restaurantName ?? slowest.restaurantId,
    marginMins: Math.floor(marginMs / MIN),
    minsToCutoff: Math.floor((cutoff - input.nowMs) / MIN),
    slowestTotalMins: slowest.totalMins,
    legs: legs.map((l) => ({ restaurant: l.restaurantName ?? l.restaurantId, totalMins: l.totalMins, makesCutoff: l.handoffDoneMs <= cutoff })),
  };

  const alternatives: Alternative[] = [];
  const nextDayCutoff = cutoffMs(input.nowMs, block.cutoff, 1);
  const nextDaySlot: Alternative = { kind: "next_day_slot", label: "Schedule for tomorrow", detail: `Deliver to the gate before ${block.cutoff} tomorrow (cutoff ${fmtClock(nextDayCutoff)}).` };
  const pickup: Alternative = { kind: "pickup", label: "Pick up instead", detail: "Collect from the restaurant so the gate cutoff doesn't apply." };
  const faster = (input.fasterOptions ?? []).filter((f) => f.totalMins < slowest.totalMins).sort((a, b) => a.totalMins - b.totalMins)[0];
  const fasterAlt: Alternative | null = faster ? { kind: "faster_restaurant", label: `Switch to ${faster.name}`, detail: `About ${faster.totalMins} min to the gate instead of ${slowest.totalMins}.` } : null;

  let status: Status;
  let reason: string;

  if (input.nowMs >= cutoff) {
    status = "block";
    reason = `The ${block.cutoff} cutoff for ${block.name} has already passed today, so a delivery can't reach the gate in time.`;
    alternatives.push(nextDaySlot, pickup);
  } else if (marginMs < 0) {
    status = "block";
    const late = Math.ceil(-marginMs / MIN);
    reason = `It would reach the gate about ${late} min after the ${block.cutoff} cutoff for ${block.name}${legs.length > 1 ? `, because ${diagnostics.slowestLeg} is the slowest part of the order` : ""}.`;
    if (fasterAlt) alternatives.push(fasterAlt);
    alternatives.push(nextDaySlot, pickup);
    alternatives.push({ kind: "mocked_recovery", label: "Automatic credit if a cutoff is missed (proposed)", detail: "If an order that looked feasible still misses the cutoff outside your control, a credit would be issued with no support chat. Simulated here; Swiggy MCP has no refund tool.", proposed: true });
  } else if (marginMs < FEE_ASSUMPTIONS.warnMarginMins * MIN) {
    status = "warn";
    reason = `Tight: only ${Math.floor(marginMs / MIN)} min to spare before the ${block.cutoff} cutoff for ${block.name}. Any delay could miss it.`;
    if (fasterAlt) alternatives.push(fasterAlt);
    alternatives.push({ kind: "earlier_slot", label: "Order earlier next time", detail: `To keep a safe margin, order by ${fmtClock(orderByMs)}.` });
  } else if (input.targetArrivalMs !== undefined && slowest.arrivalMs > input.targetArrivalMs) {
    status = "warn";
    reason = `It beats the cutoff, but is expected at the gate about ${Math.ceil((slowest.arrivalMs - input.targetArrivalMs) / MIN)} min after your ${fmtClock(input.targetArrivalMs)} target.`;
    if (fasterAlt) alternatives.push(fasterAlt);
  } else {
    status = "pass";
    reason = `Should reach the gate with ${Math.floor(marginMs / MIN)} min to spare before the ${block.cutoff} cutoff for ${block.name}.`;
  }
  diagnostics.orderBy = fmtClock(orderByMs);
  diagnostics.orderWithinMins = Math.max(0, Math.floor((orderByMs - input.nowMs) / MIN));
  return { check: "time", status, reason, diagnostics, alternatives };
}

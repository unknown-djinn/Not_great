import { z } from "zod";
import { DAYS, SLOTS } from "./mess/schema";

export const demoNow = z.string().datetime({ offset: true }).optional();

export const EvaluateBody = z.object({
  restaurantId: z.string().min(1).max(64),
  lines: z.array(z.object({ itemId: z.string().min(1).max(64), qty: z.number().int().min(1).max(50) }).strict()).min(1).max(20),
  budget: z.object({ limitRupees: z.number().min(0).max(100_000), spentRupees: z.number().min(0).max(100_000) }).strict(),
  nowIso: demoNow,
  applySwaps: z.boolean().optional(),
}).strict();

export const CreateEventBody = z.object({
  name: z.string().trim().min(2).max(80),
  headcount: z.number().int().min(1).max(2000),
  dietMix: z.object({ veg: z.number().min(0).max(2000), nonVeg: z.number().min(0).max(2000), jain: z.number().min(0).max(2000) }).strict(),
  totalCapRupees: z.number().min(1).max(5_000_000),
  perHeadCapRupees: z.number().min(1).max(100_000),
  targetArrivalIso: z.string().datetime({ offset: true }).optional(),
  hostelBlockId: z.string().max(16).optional(),
  nowIso: demoNow,
}).strict();

export const EventActionBody = z.object({
  action: z.enum(["submit", "approve", "request_changes", "reject", "pay"]),
  comment: z.string().max(280).optional(),
  split: z.array(z.number().int().min(0).max(100_000_000)).max(2000).optional(),
}).strict();

const slotRef = z.object({ day: z.enum(DAYS), slot: z.enum(SLOTS) }).strict();
export const PlanBody = z.object({
  diet: z.enum(["veg", "non-veg", "jain"]),
  weeklyBudgetRupees: z.number().min(0).max(100_000),
  skipped: z.array(slotRef).max(28),
  closed: z.array(slotRef).max(28),
  wantProtein: z.boolean(),
}).strict();

export const McpBody = z.object({
  args: z.record(z.unknown()).refine((o) => Object.keys(o).length <= 20 && JSON.stringify(o).length <= 4000, "arguments are too large"),
}).strict();

export const LoginBody = z.object({ personaId: z.string().min(1).max(40) }).strict();
export const TextMenuBody = z.object({ text: z.string().min(3).max(20_000) }).strict();

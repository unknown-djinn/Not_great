import { evaluateBudgetGuard, type BudgetInput } from "./budget";
import { evaluatePermission, type PermissionInput } from "./permission";
import { evaluateTimeFeasibility, type TimeInput } from "./time";
import type { CheckResult, Status } from "../types";

export interface RulebookInput {
  /** Omit `permission` for a personal order: no approval is needed. */
  permission?: PermissionInput;
  time: TimeInput;
  money: BudgetInput;
}
export interface RulebookResult { overall: Status; checks: CheckResult[]; traceId: string; evaluatedAt: string }

const RANK: Record<Status, number> = { pass: 0, warn: 1, block: 2 };
export const worst = (xs: Status[]): Status => xs.reduce<Status>((a, b) => (RANK[b] > RANK[a] ? b : a), "pass");

/** One engine, three checks: Permission, Time, Money. Overall = the worst of the three. */
export function evaluateCampusRulebook(input: RulebookInput, now = new Date()): RulebookResult {
  const permission: CheckResult = input.permission
    ? evaluatePermission(input.permission)
    : { check: "permission", status: "pass", reason: "Personal order: no approval needed.", diagnostics: {}, alternatives: [] };
  const checks = [permission, evaluateTimeFeasibility(input.time), evaluateBudgetGuard(input.money)];
  return { overall: worst(checks.map((c) => c.status)), checks, traceId: crypto.randomUUID(), evaluatedAt: now.toISOString() };
}

export * from "./budget";
export * from "./permission";
export * from "./time";
export * from "./approval";
export * from "./planner";

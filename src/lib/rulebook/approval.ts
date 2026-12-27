import type { Paise } from "../money";
import type { CheckResult, Role } from "../types";
import { evaluatePermission, type EventStatus } from "./permission";

export type ApprovalAction = "submit" | "approve" | "request_changes" | "reject";
export interface HistoryEntry { at: string; actorId: string; actorRole: Role; action: ApprovalAction; from: EventStatus; to: EventStatus; comment?: string }
export interface ApprovalSubject { status: EventStatus; totalPaise: Paise; autoApproveBelowPaise: Paise; history: HistoryEntry[] }

const TABLE: Record<ApprovalAction, { from: EventStatus[]; roles: Role[]; to: EventStatus; needsComment?: boolean }> = {
  submit: { from: ["draft", "changes_requested"], roles: ["member", "treasurer"], to: "pending_approval" },
  approve: { from: ["pending_approval"], roles: ["approver"], to: "approved" },
  request_changes: { from: ["pending_approval"], roles: ["approver"], to: "changes_requested", needsComment: true },
  reject: { from: ["pending_approval"], roles: ["approver"], to: "rejected", needsComment: true },
};

export type TransitionResult<T extends ApprovalSubject> = { ok: true; event: T; note?: string } | { ok: false; result: CheckResult };

const fail = (reason: string, diagnostics: Record<string, unknown> = {}): { ok: false; result: CheckResult } => ({ ok: false, result: { check: "permission", status: "block", reason, diagnostics, alternatives: [] } });

/** Pure transition: returns a new object. Caller must re-run Time and Money checks before `submit`. */
export function transition<T extends ApprovalSubject>(event: T, action: ApprovalAction, actor: { id: string; role: Role }, comment?: string, now = new Date()): TransitionResult<T> {
  const rule = TABLE[action];
  if (action !== "submit") {
    const p = evaluatePermission({ stage: "plan", actorRole: actor.role, action, totalPaise: event.totalPaise, autoApproveBelowPaise: event.autoApproveBelowPaise, eventStatus: event.status });
    if (p.status === "block") return { ok: false, result: p };
  }
  if (!rule.roles.includes(actor.role)) return fail(`A ${actor.role} can't ${action.replace("_", " ")} an event order.`, { action, role: actor.role });
  if (!rule.from.includes(event.status)) return fail(`Can't ${action.replace("_", " ")} an order that is "${event.status.replace("_", " ")}".`, { action, status: event.status });
  const trimmed = comment?.trim();
  if (rule.needsComment && (!trimmed || trimmed.length < 3)) return fail("Add a short comment so the team knows what to change.", { action });

  let to = rule.to;
  let note: string | undefined;
  if (action === "submit" && event.totalPaise < event.autoApproveBelowPaise) { to = "approved"; note = "Auto-approved: below the approval threshold."; }
  const entry: HistoryEntry = { at: now.toISOString(), actorId: actor.id, actorRole: actor.role, action, from: event.status, to, ...(trimmed ? { comment: trimmed.slice(0, 280) } : {}) };
  return { ok: true, event: { ...event, status: to, history: [...event.history, entry] }, ...(note ? { note } : {}) };
}

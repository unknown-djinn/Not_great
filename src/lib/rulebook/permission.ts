import { formatINR, sum, type Paise } from "../money";
import type { Alternative, CheckResult, Role } from "../types";

export type EventStatus = "draft" | "pending_approval" | "changes_requested" | "approved" | "rejected";
export type PermissionAction = "propose" | "approve" | "request_changes" | "reject" | "spend_wallet" | "evaluate";

export interface PermissionInput {
  stage: "plan" | "place";
  actorRole: Role;
  action: PermissionAction;
  totalPaise: Paise;
  autoApproveBelowPaise: Paise;
  eventStatus: EventStatus;
  wallet?: { balancePaise: Paise };
  split?: { memberSharesPaise: Paise[] };
}

const res = (status: CheckResult["status"], reason: string, diagnostics: Record<string, unknown> = {}, alternatives: Alternative[] = []): CheckResult => ({ check: "permission", status, reason, diagnostics, alternatives });

export function validateSplit(totalPaise: Paise, shares: Paise[]): { ok: boolean; diffPaise: Paise } {
  const diff = sum(shares) - totalPaise;
  return { ok: diff === 0 && shares.every((s) => Number.isInteger(s) && s >= 0), diffPaise: diff };
}

/** Permission (Society Desk): who may do what, and whether a sign-off is still needed. */
export function evaluatePermission(i: PermissionInput): CheckResult {
  const d = { actorRole: i.actorRole, action: i.action, eventStatus: i.eventStatus, totalPaise: i.totalPaise };
  switch (i.action) {
    case "propose":
      if (i.actorRole === "approver") return res("block", "Approvers can't propose orders they would also approve. Ask a member or the treasurer to propose it.", d);
      return res("pass", "Members and the treasurer can propose event orders.", d);
    case "approve":
    case "request_changes":
    case "reject":
      if (i.actorRole !== "approver") return res("block", `Only an approver can ${i.action.replace("_", " ")} an event order. Your role is ${i.actorRole}.`, d);
      if (i.eventStatus !== "pending_approval") return res("block", `This order is "${i.eventStatus.replace("_", " ")}", so it can't be ${i.action.replace("_", " ")}d right now.`, d);
      return res("pass", "Approver can act on this pending order.", d);
    case "spend_wallet": {
      if (i.actorRole !== "treasurer") return res("block", `Only the treasurer can spend from the society wallet. Your role is ${i.actorRole}.`, d);
      if (i.wallet && i.wallet.balancePaise < i.totalPaise) return res("block", `Wallet balance ${formatINR(i.wallet.balancePaise)} is ${formatINR(i.totalPaise - i.wallet.balancePaise)} short of ${formatINR(i.totalPaise)}.`, { ...d, balancePaise: i.wallet.balancePaise }, [{ kind: "top_up_wallet", label: "Top up the society wallet", proposed: true }]);
      if (i.split) {
        const v = validateSplit(i.totalPaise, i.split.memberSharesPaise);
        if (!v.ok) return res("block", `Member shares are ${formatINR(Math.abs(v.diffPaise))} ${v.diffPaise > 0 ? "above" : "below"} the order total. They must add up exactly.`, { ...d, diffPaise: v.diffPaise });
      }
      return res("pass", "Wallet can cover this order.", d);
    }
    case "evaluate": {
      if (i.totalPaise < i.autoApproveBelowPaise) return res("pass", `Auto-approved: below the ${formatINR(i.autoApproveBelowPaise)} threshold.`, { ...d, autoApprove: true });
      if (i.eventStatus === "approved") return res("pass", "Approved by the society approver.", d);
      if (i.eventStatus === "rejected") return res("block", "The approver rejected this order.", d);
      if (i.stage === "place") return res("block", `Needs approver sign-off before it can be placed (status: ${i.eventStatus.replace("_", " ")}).`, d, [{ kind: "request_approval", label: "Send for approval" }]);
      return res("warn", `Above the ${formatINR(i.autoApproveBelowPaise)} auto-approve limit: an approver must sign off before it can be placed.`, d, [{ kind: "request_approval", label: "Send for approval" }]);
    }
  }
}
